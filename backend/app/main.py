"""FastAPI server supporting local disk mode and stateless Vercel Container + Blob mode."""

from __future__ import annotations

import json
import mimetypes
import os
import queue
import threading
import uuid
from pathlib import Path
from typing import Iterator, Literal, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .analyzer import analyze_video_to_template
from .config import (
    FRONTEND_DIST_DIR,
    MAX_UPLOAD_MB,
    PROJECTS_DIR,
    find_ffmpeg,
    is_blob_configured,
)
from .demo_generator import generate_sample_reel
from .models import (
    AnalyzeBlobRequest,
    RegisterAudioBlobRequest,
    RegisterBulkSlotBlobsRequest,
    RenderRequest,
    SlotOverridePatch,
    SlotReplacement,
    VideoTemplate,
)
from .renderer import render_template_to_mp4
from .storage import (
    blob_pathname,
    cleanup_workdir,
    create_workdir,
    delete_project,
    download_to_path,
    get_blob_access,
    list_projects,
    load_template,
    save_template,
    store_file,
    sync_analysis_artifacts_to_blob,
)

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
VIDEO_EXTS = {".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg"}

app = FastAPI(title="BeatSlot — Video Template Maker API", version="2.0.0")

cors_origins_env = os.getenv("VTM_CORS_ORIGINS", "*").strip()
cors_origins = (
    ["*"]
    if cors_origins_env == "*"
    else [o.strip() for o in cors_origins_env.split(",") if o.strip()]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=cors_origins != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _safe_filename(raw_name: str, fallback_ext: str) -> str:
    stem = Path(raw_name).stem or "media"
    clean_stem = "".join(c if c.isalnum() or c in "-_" else "_" for c in stem)[:40]
    ext = Path(raw_name).suffix.lower() or fallback_ext
    return f"{clean_stem}_{uuid.uuid4().hex[:8]}{ext}"


def _classify_media_type(filename: str, content_type: Optional[str]) -> Literal["image", "video"]:
    ext = Path(filename).suffix.lower()
    if ext in IMAGE_EXTS:
        return "image"
    if ext in VIDEO_EXTS:
        return "video"
    if content_type:
        if content_type.startswith("image/"):
            return "image"
        if content_type.startswith("video/"):
            return "video"
    raise HTTPException(status_code=400, detail=f"Unsupported media file type: {filename}")


async def _save_upload(upload: UploadFile, dest_path: Path) -> int:
    max_bytes = MAX_UPLOAD_MB * 1024 * 1024
    total = 0
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    with open(dest_path, "wb") as out:
        while True:
            chunk = await upload.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                out.close()
                dest_path.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"File exceeds {MAX_UPLOAD_MB} MB upload limit",
                )
            out.write(chunk)
    return total


def _stream_ndjson_task(worker_fn) -> StreamingResponse:
    """Run worker_fn(emit) in a thread while streaming NDJSON progress events + heartbeats."""
    q: queue.Queue[Optional[dict]] = queue.Queue()

    def emit(payload: dict) -> None:
        q.put(payload)

    def runner() -> None:
        try:
            worker_fn(emit)
        except Exception as exc:
            q.put({"status": "error", "error": str(exc), "message": str(exc)})
        finally:
            q.put(None)

    thread = threading.Thread(target=runner, daemon=True)
    thread.start()

    def event_iter() -> Iterator[bytes]:
        while True:
            try:
                item = q.get(timeout=5.0)
            except queue.Empty:
                yield (json.dumps({"heartbeat": True}) + "\n").encode("utf-8")
                continue
            if item is None:
                break
            yield (json.dumps(item) + "\n").encode("utf-8")
        thread.join(timeout=2.0)

    return StreamingResponse(
        event_iter(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


def _find_local_source_video(project_dir: Path) -> Path:
    for ext in VIDEO_EXTS:
        cand = project_dir / f"source{ext}"
        if cand.exists():
            return cand
    matches = list(project_dir.glob("source.*"))
    if matches:
        return matches[0]
    raise HTTPException(status_code=404, detail="Reference source video missing")


@app.get("/api/health")
def health() -> dict:
    ffmpeg_ok = True
    try:
        find_ffmpeg()
    except RuntimeError:
        ffmpeg_ok = False
    blob_on = is_blob_configured()
    return {
        "status": "ok",
        "ffmpeg": ffmpeg_ok,
        "blobEnabled": blob_on,
        "blobAccess": get_blob_access() if blob_on else None,
    }


@app.post("/api/projects/analyze")
async def analyze_uploaded_video(
    file: UploadFile = File(...),
    name: Optional[str] = Form(None),
) -> StreamingResponse:
    """Local/small upload analysis endpoint streaming NDJSON progress."""
    ext = Path(file.filename or "video.mp4").suffix.lower() or ".mp4"
    if ext not in VIDEO_EXTS and not (file.content_type or "").startswith("video/"):
        raise HTTPException(
            status_code=400, detail="Please upload a valid video file (.mp4, .mov, .webm)"
        )

    project_id = uuid.uuid4().hex[:12]
    workdir = create_workdir(project_id)
    source_path = workdir / f"source{ext}"
    await _save_upload(file, source_path)
    template_name = (name or "").strip() or Path(file.filename or "Untitled Template").stem

    def work(emit) -> None:
        try:
            emit({"status": "running", "progress": 4, "message": "Starting offline CV analyzer"})
            template = analyze_video_to_template(
                project_id=project_id,
                project_dir=workdir,
                video_path=source_path,
                template_name=template_name,
                progress_cb=lambda pct, msg: emit(
                    {"status": "running", "progress": min(95, pct), "message": msg}
                ),
            )
            emit({"status": "running", "progress": 97, "message": "Saving template assets"})
            template = sync_analysis_artifacts_to_blob(project_id, workdir, template)
            emit(
                {
                    "status": "done",
                    "progress": 100,
                    "message": "Template extracted",
                    "projectId": project_id,
                    "template": template.model_dump(),
                }
            )
        finally:
            cleanup_workdir(project_id, workdir)

    return _stream_ndjson_task(work)


@app.post("/api/projects/analyze-blob")
def analyze_blob_video(req: AnalyzeBlobRequest) -> StreamingResponse:
    """Vercel Blob analysis endpoint: downloads client-uploaded Blob video and streams progress."""
    if not is_blob_configured():
        raise HTTPException(status_code=400, detail="Vercel Blob is not configured")

    ext = Path(req.filename or "video.mp4").suffix.lower() or ".mp4"
    project_id = uuid.uuid4().hex[:12]
    workdir = create_workdir(project_id)
    source_path = workdir / f"source{ext}"
    template_name = (req.name or "").strip() or Path(req.filename or "Untitled Template").stem

    def work(emit) -> None:
        try:
            emit({"status": "running", "progress": 5, "message": "Fetching uploaded video from Blob"})
            download_to_path(req.blobUrl, source_path)
            template = analyze_video_to_template(
                project_id=project_id,
                project_dir=workdir,
                video_path=source_path,
                template_name=template_name,
                progress_cb=lambda pct, msg: emit(
                    {"status": "running", "progress": min(94, pct), "message": msg}
                ),
            )
            template.sourceBlobUrl = req.blobUrl
            if get_blob_access() == "public":
                template.sourceVideoUrl = req.blobUrl
            else:
                # Copy/store under deterministic pathname for private streaming
                store_file(project_id, source_path.name, source_path)

            emit({"status": "running", "progress": 96, "message": "Saving template & thumbnails"})
            template = sync_analysis_artifacts_to_blob(project_id, workdir, template)
            emit(
                {
                    "status": "done",
                    "progress": 100,
                    "message": "Template extracted",
                    "projectId": project_id,
                    "template": template.model_dump(),
                }
            )
        finally:
            cleanup_workdir(project_id, workdir)

    return _stream_ndjson_task(work)


@app.post("/api/projects/demo")
def create_demo_project() -> StreamingResponse:
    """Generate a beat-synced sample Reel, trace it, and stream NDJSON progress."""
    project_id = uuid.uuid4().hex[:12]
    workdir = create_workdir(project_id)
    source_path = workdir / "source.mp4"

    def work(emit) -> None:
        try:
            emit({"status": "running", "progress": 4, "message": "Generating beat-synced sample Reel"})
            generate_sample_reel(source_path)
            template = analyze_video_to_template(
                project_id=project_id,
                project_dir=workdir,
                video_path=source_path,
                template_name="Beat-Synced Sample Reel",
                progress_cb=lambda pct, msg: emit(
                    {"status": "running", "progress": min(94, pct), "message": msg}
                ),
            )
            emit({"status": "running", "progress": 96, "message": "Saving template assets"})
            template = sync_analysis_artifacts_to_blob(project_id, workdir, template)
            emit(
                {
                    "status": "done",
                    "progress": 100,
                    "message": "Template extracted",
                    "projectId": project_id,
                    "template": template.model_dump(),
                }
            )
        finally:
            cleanup_workdir(project_id, workdir)

    return _stream_ndjson_task(work)


@app.get("/api/projects")
def api_list_projects() -> list[dict]:
    return list_projects()


@app.get("/api/projects/{project_id}", response_model=VideoTemplate)
def get_project(project_id: str) -> VideoTemplate:
    return load_template(project_id)


@app.delete("/api/projects/{project_id}")
def api_delete_project(project_id: str) -> dict:
    delete_project(project_id)
    return {"deleted": project_id}


@app.post("/api/projects/{project_id}/slots/{slot_id}/media", response_model=VideoTemplate)
async def upload_slot_media(
    project_id: str,
    slot_id: str,
    file: UploadFile = File(...),
    trimStart: float = Form(0.0),
) -> VideoTemplate:
    template = load_template(project_id)
    slot = next((s for s in template.slots if s.id == slot_id), None)
    if slot is None:
        raise HTTPException(status_code=404, detail="Slot not found")

    media_type = _classify_media_type(file.filename or "", file.content_type)
    fallback_ext = ".jpg" if media_type == "image" else ".mp4"
    saved_name = _safe_filename(file.filename or f"{slot_id}{fallback_ext}", fallback_ext)

    workdir = create_workdir(project_id)
    try:
        dest = workdir / "uploads" / saved_name
        await _save_upload(file, dest)
        serving_url = store_file(project_id, f"uploads/{saved_name}", dest)
        slot.replacement = SlotReplacement(
            filename=saved_name,
            mediaType=media_type,
            url=serving_url,
            blobUrl=serving_url if is_blob_configured() else None,
            trimStart=max(0.0, trimStart),
        )
        save_template(template)
        return template
    finally:
        cleanup_workdir(project_id, workdir)


@app.post("/api/projects/{project_id}/slots/bulk-media", response_model=VideoTemplate)
async def upload_bulk_slot_media(
    project_id: str,
    files: list[UploadFile] = File(...),
) -> VideoTemplate:
    template = load_template(project_id)
    if not template.slots:
        raise HTTPException(status_code=400, detail="Template has no slots")

    workdir = create_workdir(project_id)
    try:
        for idx, upload in enumerate(files):
            if idx >= len(template.slots):
                break
            media_type = _classify_media_type(upload.filename or "", upload.content_type)
            fallback_ext = ".jpg" if media_type == "image" else ".mp4"
            saved_name = _safe_filename(upload.filename or f"bulk_{idx}{fallback_ext}", fallback_ext)
            dest = workdir / "uploads" / saved_name
            await _save_upload(upload, dest)
            serving_url = store_file(project_id, f"uploads/{saved_name}", dest)
            template.slots[idx].replacement = SlotReplacement(
                filename=saved_name,
                mediaType=media_type,
                url=serving_url,
                blobUrl=serving_url if is_blob_configured() else None,
                trimStart=0.0,
            )

        save_template(template)
        return template
    finally:
        cleanup_workdir(project_id, workdir)


@app.post("/api/projects/{project_id}/slots/register-blobs", response_model=VideoTemplate)
def register_slot_blobs(project_id: str, req: RegisterBulkSlotBlobsRequest) -> VideoTemplate:
    """Register one or more replacement photos/videos already uploaded directly to Vercel Blob."""
    template = load_template(project_id)
    access = get_blob_access() if is_blob_configured() else "public"

    for idx, item in enumerate(req.items):
        if item.slotId:
            slot = next((s for s in template.slots if s.id == item.slotId), None)
            if slot is None:
                raise HTTPException(status_code=404, detail=f"Slot not found: {item.slotId}")
        else:
            if idx >= len(template.slots):
                break
            slot = template.slots[idx]

        media_type = _classify_media_type(item.filename, item.contentType)
        fallback_ext = ".jpg" if media_type == "image" else ".mp4"
        saved_name = _safe_filename(item.filename, fallback_ext)

        if access == "public":
            serving_url = item.blobUrl
        else:
            # Store deterministic reference via API proxy pointing at blobUrl
            serving_url = f"/api/projects/{project_id}/blob-proxy?target={item.blobUrl}"

        slot.replacement = SlotReplacement(
            filename=saved_name,
            mediaType=media_type,
            url=serving_url,
            blobUrl=item.blobUrl,
            trimStart=max(0.0, item.trimStart),
        )

    save_template(template)
    return template


@app.delete("/api/projects/{project_id}/slots/{slot_id}/media", response_model=VideoTemplate)
def clear_slot_media(project_id: str, slot_id: str) -> VideoTemplate:
    template = load_template(project_id)
    slot = next((s for s in template.slots if s.id == slot_id), None)
    if slot is None:
        raise HTTPException(status_code=404, detail="Slot not found")
    slot.replacement = None
    save_template(template)
    return template


@app.patch("/api/projects/{project_id}/slots/{slot_id}", response_model=VideoTemplate)
def patch_slot(project_id: str, slot_id: str, patch: SlotOverridePatch) -> VideoTemplate:
    template = load_template(project_id)
    slot = next((s for s in template.slots if s.id == slot_id), None)
    if slot is None:
        raise HTTPException(status_code=404, detail="Slot not found")
    if patch.animation is not None:
        slot.animation = patch.animation
    if patch.transitionIn is not None:
        slot.transitionIn = patch.transitionIn
    if patch.effects is not None:
        slot.effects = patch.effects
    save_template(template)
    return template


@app.post("/api/projects/{project_id}/audio")
async def upload_custom_audio(project_id: str, file: UploadFile = File(...)) -> dict:
    template = load_template(project_id)
    ext = Path(file.filename or "audio.mp3").suffix.lower()
    if ext not in AUDIO_EXTS and not (file.content_type or "").startswith("audio/"):
        raise HTTPException(status_code=400, detail="Unsupported audio file type")
    saved_name = _safe_filename(file.filename or "custom_audio.mp3", ext or ".mp3")
    workdir = create_workdir(project_id)
    try:
        dest = workdir / "uploads" / saved_name
        await _save_upload(file, dest)
        url = store_file(project_id, f"uploads/{saved_name}", dest)
        template.customAudioUrl = url
        template.customAudioBlobUrl = url if is_blob_configured() else None
        save_template(template)
        return {"filename": saved_name, "url": url}
    finally:
        cleanup_workdir(project_id, workdir)


@app.post("/api/projects/{project_id}/audio/register-blob")
def register_custom_audio_blob(project_id: str, req: RegisterAudioBlobRequest) -> dict:
    template = load_template(project_id)
    ext = Path(req.filename or "audio.mp3").suffix.lower()
    if ext not in AUDIO_EXTS:
        raise HTTPException(status_code=400, detail="Unsupported audio file type")
    saved_name = _safe_filename(req.filename, ext or ".mp3")
    template.customAudioBlobUrl = req.blobUrl
    template.customAudioUrl = (
        req.blobUrl
        if (is_blob_configured() and get_blob_access() == "public")
        else f"/api/projects/{project_id}/blob-proxy?target={req.blobUrl}"
    )
    save_template(template)
    return {"filename": saved_name, "url": template.customAudioUrl}


@app.post("/api/projects/{project_id}/render")
def start_render(project_id: str, req: RenderRequest) -> StreamingResponse:
    """Render template with replaced slots to MP4 and stream NDJSON progress."""
    template = load_template(project_id)
    workdir = create_workdir(project_id)

    def work(emit) -> None:
        try:
            emit({"status": "running", "progress": 3, "message": "Preparing media assets"})
            blob_on = is_blob_configured()

            # Ensure source video exists locally if any slot is unreplaced
            needs_source = any(s.replacement is None for s in template.slots)
            source_video = workdir / "source.mp4"
            if blob_on:
                if needs_source:
                    src_target = template.sourceBlobUrl or blob_pathname(project_id, "source.mp4")
                    download_to_path(src_target, source_video)
                # Download replacement media for replaced slots
                for slot in template.slots:
                    if slot.replacement is not None:
                        target = slot.replacement.blobUrl or blob_pathname(
                            project_id, f"uploads/{slot.replacement.filename}"
                        )
                        download_to_path(target, workdir / "uploads" / slot.replacement.filename)
                # Download audio if needed
                if req.audioMode == "reference" and template.meta.hasAudio:
                    download_to_path(
                        blob_pathname(project_id, "reference_audio.m4a"),
                        workdir / "reference_audio.m4a",
                    )
                elif req.audioMode == "custom" and template.customAudioBlobUrl and req.customAudioFilename:
                    download_to_path(
                        template.customAudioBlobUrl,
                        workdir / "uploads" / req.customAudioFilename,
                    )
            else:
                source_video = _find_local_source_video(workdir)

            out_mp4 = workdir / "rendered_output.mp4"
            render_template_to_mp4(
                template=template,
                project_dir=workdir,
                source_video_path=source_video,
                output_mp4_path=out_mp4,
                req=req,
                progress_cb=lambda pct, msg: emit(
                    {"status": "running", "progress": min(95, pct), "message": msg}
                ),
            )

            emit({"status": "running", "progress": 97, "message": "Publishing rendered MP4"})
            if blob_on:
                store_file(project_id, "rendered_output.mp4", out_mp4, cache_max_age=60)
            download_url = f"/api/projects/{project_id}/download"
            emit(
                {
                    "status": "done",
                    "progress": 100,
                    "message": "Render complete",
                    "downloadUrl": download_url,
                }
            )
        finally:
            cleanup_workdir(project_id, workdir)

    return _stream_ndjson_task(work)


def _stream_blob_response(
    pathname_or_url: str,
    media_type: str,
    download_filename: Optional[str] = None,
):
    from vercel.blob import BlobNotFoundError, sync as blob

    access = get_blob_access()
    if access == "public" and not download_filename:
        try:
            head = blob.head_blob(pathname_or_url)
            return RedirectResponse(url=head.url, status_code=307)
        except BlobNotFoundError:
            raise HTTPException(status_code=404, detail="File not found")

    if access == "public" and download_filename:
        try:
            head = blob.head_blob(pathname_or_url)
            return RedirectResponse(url=head.download_url, status_code=307)
        except BlobNotFoundError:
            raise HTTPException(status_code=404, detail="File not found")

    # Private store: stream directly (streaming responses are exempt from 4.5 MB cap).
    headers = {}
    if download_filename:
        headers["Content-Disposition"] = f'attachment; filename="{download_filename}"'

    def chunk_gen() -> Iterator[bytes]:
        with blob.stream_blob(pathname_or_url, access="private") as dl:
            for chunk in dl:
                yield chunk

    return StreamingResponse(chunk_gen(), media_type=media_type, headers=headers)


@app.get("/api/projects/{project_id}/blob-proxy")
def proxy_private_blob(project_id: str, target: str):
    if not is_blob_configured() or not target.startswith("https://"):
        raise HTTPException(status_code=404, detail="Blob not found")
    ctype, _ = mimetypes.guess_type(target.split("?")[0])
    return _stream_blob_response(target, media_type=ctype or "application/octet-stream")


@app.get("/api/projects/{project_id}/download")
def download_rendered_mp4(project_id: str):
    template = load_template(project_id)
    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in template.name)[:40] or "template"
    filename = f"{safe_name}_remake.mp4"

    if is_blob_configured():
        return _stream_blob_response(
            blob_pathname(project_id, "rendered_output.mp4"),
            media_type="video/mp4",
            download_filename=filename,
        )

    mp4_path = PROJECTS_DIR / project_id / "rendered_output.mp4"
    if not mp4_path.exists():
        raise HTTPException(status_code=404, detail="Rendered video not found; run export first")
    return FileResponse(path=mp4_path, media_type="video/mp4", filename=filename)


@app.get("/api/projects/{project_id}/files/{file_path:path}")
def serve_project_file(project_id: str, file_path: str):
    if is_blob_configured():
        ctype, _ = mimetypes.guess_type(file_path)
        return _stream_blob_response(
            blob_pathname(project_id, file_path),
            media_type=ctype or "application/octet-stream",
        )

    project_root = (PROJECTS_DIR / project_id).resolve()
    target = (project_root / file_path).resolve()
    if not str(target).startswith(str(project_root)) or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=target)


# Serve built React frontend when running in single-server mode.
if FRONTEND_DIST_DIR.exists() and (FRONTEND_DIST_DIR / "index.html").exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        if str(candidate).startswith(str(FRONTEND_DIST_DIR)) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST_DIR / "index.html")
