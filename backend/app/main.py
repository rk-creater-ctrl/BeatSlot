"""FastAPI server supporting BeatSlot studio editing, overlays, song export, quality presets, and Vercel Blob."""

from __future__ import annotations

import json
import mimetypes
import os
import queue
import subprocess
import threading
import uuid
from pathlib import Path
from typing import Iterator, Literal, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .analyzer import analyze_video_to_template
from .analyzer.pipeline import _build_slot_labels
from .config import (
    FRONTEND_DIST_DIR,
    MAX_UPLOAD_MB,
    PROJECTS_DIR,
    find_ffmpeg,
    is_blob_configured,
)
from .demo_generator import generate_sample_reel
from .models import (
    AddSlotRequest,
    AnalyzeBlobRequest,
    QualityPreset,
    RegisterAudioBlobRequest,
    RegisterBulkSlotBlobsRequest,
    RenderRequest,
    ReorderSlotsRequest,
    SlotOverridePatch,
    SlotReplacement,
    SlotSpec,
    SplitAtRequest,
    TemplateEffectClipsPatch,
    TemplateOverlaysPatch,
    TemplateStatePatch,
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

app = FastAPI(title="BeatSlot — Video Template Maker API", version="2.1.0")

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


def _reflow_slots(template: VideoTemplate) -> VideoTemplate:
    """Recompute slot indices, startTime, endTime, and total meta.duration without clearing effectClips."""
    cursor = 0.0
    has_fx_track = bool(template.effectClips)
    for idx, sl in enumerate(template.slots):
        dur = max(0.25, round(sl.duration, 3))
        sl.index = idx
        sl.duration = dur
        sl.startTime = round(cursor, 3)
        cursor += dur
        sl.endTime = round(cursor, 3)
        if not has_fx_track:
            sl.detectedLabels = _build_slot_labels(sl)
    template.meta.duration = round(max(0.25, cursor), 3)
    return template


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
        serving_url = (
            item.blobUrl
            if access == "public"
            else f"/api/projects/{project_id}/blob-proxy?target={item.blobUrl}"
        )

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
    if patch.fitMode is not None:
        slot.fitMode = patch.fitMode
    if patch.speed is not None:
        slot.speed = max(0.25, min(3.0, patch.speed))
    if patch.flipX is not None:
        slot.flipX = patch.flipX
    if patch.trimStart is not None and slot.replacement is not None:
        slot.replacement.trimStart = max(0.0, patch.trimStart)
    if patch.duration is not None:
        slot.duration = max(0.25, min(30.0, patch.duration))

    _reflow_slots(template)
    save_template(template)
    return template


@app.post("/api/projects/{project_id}/slots/{slot_id}/apply-all", response_model=VideoTemplate)
def apply_slot_style_to_all(project_id: str, slot_id: str) -> VideoTemplate:
    """Copy the selected slot's animation, fitMode, and effects to every slot."""
    template = load_template(project_id)
    src = next((s for s in template.slots if s.id == slot_id), None)
    if src is None:
        raise HTTPException(status_code=404, detail="Slot not found")
    for sl in template.slots:
        sl.animation = src.animation.model_copy(deep=True)
        sl.effects = src.effects.model_copy(deep=True)
        sl.fitMode = src.fitMode
        sl.detectedLabels = _build_slot_labels(sl)
    save_template(template)
    return template


def _perform_split(template: VideoTemplate, idx: int, left_dur: float) -> VideoTemplate:
    sl = template.slots[idx]
    if sl.duration < 0.5:
        raise HTTPException(status_code=400, detail="Slot is too short to split (minimum 0.5s)")
    left_dur = max(0.25, min(sl.duration - 0.25, round(left_dur, 3)))
    right_dur = round(sl.duration - left_dur, 3)

    base_src_start = sl.sourceStartTime if sl.sourceStartTime is not None else sl.startTime
    sl.sourceStartTime = base_src_start
    sl.duration = left_dur

    right_rep = sl.replacement.model_copy(deep=True) if sl.replacement else None
    if right_rep is not None and right_rep.mediaType == "video":
        right_rep.trimStart = round(right_rep.trimStart + left_dur * sl.speed, 3)

    new_slot = SlotSpec(
        id=f"slot_{uuid.uuid4().hex[:6]}",
        index=idx + 1,
        startTime=0.0,
        endTime=0.0,
        duration=right_dur,
        sourceStartTime=round(base_src_start + left_dur * sl.speed, 3),
        thumbnailUrl=sl.thumbnailUrl,
        fitMode=sl.fitMode,
        speed=sl.speed,
        flipX=sl.flipX,
        animation=sl.animation.model_copy(deep=True),
        transitionIn=sl.transitionIn.model_copy(deep=True),
        effects=sl.effects.model_copy(deep=True),
        replacement=right_rep,
    )
    template.slots.insert(idx + 1, new_slot)
    _reflow_slots(template)
    save_template(template)
    return template


@app.post("/api/projects/{project_id}/slots/{slot_id}/split", response_model=VideoTemplate)
def split_slot(project_id: str, slot_id: str) -> VideoTemplate:
    template = load_template(project_id)
    idx = next((i for i, s in enumerate(template.slots) if s.id == slot_id), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Slot not found")
    return _perform_split(template, idx, template.slots[idx].duration * 0.5)


@app.post("/api/projects/{project_id}/slots/split-at", response_model=VideoTemplate)
def split_slot_at_time(project_id: str, req: SplitAtRequest) -> VideoTemplate:
    """Split the scene/slot containing `req.time` right at the playhead."""
    template = load_template(project_id)
    t = req.time
    idx = next(
        (i for i, s in enumerate(template.slots) if s.startTime <= t < s.endTime),
        len(template.slots) - 1,
    )
    if idx < 0:
        raise HTTPException(status_code=400, detail="No slots to split")
    sl = template.slots[idx]
    offset = t - sl.startTime
    # If playhead is too close to the edge, split cleanly in the middle of that slot.
    if offset < 0.25 or (sl.duration - offset) < 0.25:
        offset = sl.duration * 0.5
    return _perform_split(template, idx, offset)


@app.post("/api/projects/{project_id}/slots/add", response_model=VideoTemplate)
def add_slot(project_id: str, req: AddSlotRequest) -> VideoTemplate:
    """Insert a new scene/slot after `afterSlotId` (or at the end)."""
    template = load_template(project_id)
    insert_idx = len(template.slots)
    ref_slot = template.slots[-1] if template.slots else None
    if req.afterSlotId:
        found = next((i for i, s in enumerate(template.slots) if s.id == req.afterSlotId), None)
        if found is not None:
            insert_idx = found + 1
            ref_slot = template.slots[found]

    dur = max(0.3, min(15.0, round(req.duration, 3)))
    new_slot = SlotSpec(
        id=f"slot_{uuid.uuid4().hex[:6]}",
        index=insert_idx,
        startTime=0.0,
        endTime=0.0,
        duration=dur,
        sourceStartTime=ref_slot.sourceStartTime if ref_slot else 0.0,
        thumbnailUrl=ref_slot.thumbnailUrl if ref_slot else "",
        fitMode="cover",
        speed=1.0,
    )
    template.slots.insert(insert_idx, new_slot)
    _reflow_slots(template)
    save_template(template)
    return template


@app.post("/api/projects/{project_id}/slots/{slot_id}/duplicate", response_model=VideoTemplate)
def duplicate_slot(project_id: str, slot_id: str) -> VideoTemplate:
    template = load_template(project_id)
    idx = next((i for i, s in enumerate(template.slots) if s.id == slot_id), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Slot not found")
    sl = template.slots[idx]
    dup = sl.model_copy(deep=True)
    dup.id = f"slot_{uuid.uuid4().hex[:6]}"
    template.slots.insert(idx + 1, dup)
    _reflow_slots(template)
    save_template(template)
    return template


@app.delete("/api/projects/{project_id}/slots/{slot_id}", response_model=VideoTemplate)
def delete_slot(project_id: str, slot_id: str) -> VideoTemplate:
    template = load_template(project_id)
    if len(template.slots) <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete the last remaining slot")
    before = len(template.slots)
    template.slots = [s for s in template.slots if s.id != slot_id]
    if len(template.slots) == before:
        raise HTTPException(status_code=404, detail="Slot not found")
    _reflow_slots(template)
    save_template(template)
    return template


@app.post("/api/projects/{project_id}/slots/reorder", response_model=VideoTemplate)
def reorder_slots(project_id: str, req: ReorderSlotsRequest) -> VideoTemplate:
    template = load_template(project_id)
    by_id = {s.id: s for s in template.slots}
    reordered = [by_id[sid] for sid in req.slotIds if sid in by_id]
    remaining = [s for s in template.slots if s.id not in set(req.slotIds)]
    template.slots = reordered + remaining
    _reflow_slots(template)
    save_template(template)
    return template


@app.put("/api/projects/{project_id}/state", response_model=VideoTemplate)
def sync_template_state(project_id: str, req: TemplateStatePatch) -> VideoTemplate:
    """Atomically restore/sync slots, effectClips, and overlays (used by Undo/Redo)."""
    template = load_template(project_id)
    template.slots = req.slots
    template.effectClips = req.effectClips
    template.overlays = req.overlays
    _reflow_slots(template)
    save_template(template)
    return template


@app.put("/api/projects/{project_id}/effect-clips", response_model=VideoTemplate)
def update_effect_clips(project_id: str, req: TemplateEffectClipsPatch) -> VideoTemplate:
    """Update Track 2 independent animation & effect clips without touching media slots."""
    template = load_template(project_id)
    template.effectClips = req.effectClips
    save_template(template)
    return template


@app.put("/api/projects/{project_id}/overlays", response_model=VideoTemplate)
def update_overlays(project_id: str, req: TemplateOverlaysPatch) -> VideoTemplate:
    template = load_template(project_id)
    template.overlays = req.overlays
    save_template(template)
    return template


@app.post("/api/projects/{project_id}/overlays/upload-image")
async def upload_overlay_image(project_id: str, file: UploadFile = File(...)) -> dict:
    load_template(project_id)
    media_type = _classify_media_type(file.filename or "", file.content_type)
    if media_type != "image":
        raise HTTPException(status_code=400, detail="Overlay sticker must be an image file")
    ext = Path(file.filename or "sticker.png").suffix.lower() or ".png"
    saved_name = _safe_filename(file.filename or f"overlay{ext}", ext)
    workdir = create_workdir(project_id)
    try:
        dest = workdir / "uploads" / saved_name
        await _save_upload(file, dest)
        url = store_file(project_id, f"uploads/{saved_name}", dest)
        return {
            "filename": saved_name,
            "url": url,
            "blobUrl": url if is_blob_configured() else None,
        }
    finally:
        cleanup_workdir(project_id, workdir)


@app.post("/api/projects/{project_id}/overlays/register-image-blob")
def register_overlay_image_blob(project_id: str, req: RegisterAudioBlobRequest) -> dict:
    load_template(project_id)
    ext = Path(req.filename or "sticker.png").suffix.lower() or ".png"
    if ext not in IMAGE_EXTS:
        raise HTTPException(status_code=400, detail="Overlay sticker must be an image file")
    saved_name = _safe_filename(req.filename, ext)
    serving_url = (
        req.blobUrl
        if (is_blob_configured() and get_blob_access() == "public")
        else f"/api/projects/{project_id}/blob-proxy?target={req.blobUrl}"
    )
    return {
        "filename": saved_name,
        "url": serving_url,
        "blobUrl": req.blobUrl,
    }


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


@app.get("/api/projects/{project_id}/download-audio")
def download_project_song(
    project_id: str,
    format: Literal["mp3", "m4a", "wav"] = Query("mp3"),
):
    """Extract and download the reference video's song/audio track in MP3, M4A, or WAV."""
    template = load_template(project_id)
    if not template.meta.hasAudio:
        raise HTTPException(status_code=404, detail="Reference video has no audio track")

    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in template.name)[:40] or "video"
    out_filename = f"{safe_name}_song.{format}"
    media_type = {
        "mp3": "audio/mpeg",
        "m4a": "audio/mp4",
        "wav": "audio/wav",
    }[format]

    workdir = create_workdir(project_id)
    try:
        src_m4a = workdir / "reference_audio.m4a"
        if is_blob_configured():
            download_to_path(blob_pathname(project_id, "reference_audio.m4a"), src_m4a)
        elif not src_m4a.exists():
            raise HTTPException(status_code=404, detail="Extracted audio file missing")

        if format == "m4a":
            data = src_m4a.read_bytes()
        else:
            out_audio = workdir / f"song_export.{format}"
            ffmpeg = find_ffmpeg()
            codec_args = (
                ["-c:a", "libmp3lame", "-q:a", "2"]
                if format == "mp3"
                else ["-c:a", "pcm_s16le"]
            )
            cmd = [ffmpeg, "-y", "-i", str(src_m4a), *codec_args, str(out_audio)]
            res = subprocess.run(cmd, capture_output=True)
            if res.returncode != 0 or not out_audio.exists():
                raise HTTPException(status_code=500, detail="Audio conversion failed")
            data = out_audio.read_bytes()

        return StreamingResponse(
            iter([data]),
            media_type=media_type,
            headers={"Content-Disposition": f'attachment; filename="{out_filename}"'},
        )
    finally:
        cleanup_workdir(project_id, workdir)


@app.post("/api/projects/{project_id}/render")
def start_render(project_id: str, req: RenderRequest) -> StreamingResponse:
    template = load_template(project_id)
    workdir = create_workdir(project_id)
    quality: QualityPreset = req.quality

    def work(emit) -> None:
        try:
            emit({"status": "running", "progress": 3, "message": f"Preparing {quality} render"})
            blob_on = is_blob_configured()
            needs_source = any(s.replacement is None for s in template.slots)
            source_video = workdir / "source.mp4"

            if blob_on:
                if needs_source:
                    src_target = template.sourceBlobUrl or blob_pathname(project_id, "source.mp4")
                    download_to_path(src_target, source_video)
                for slot in template.slots:
                    if slot.replacement is not None:
                        target = slot.replacement.blobUrl or blob_pathname(
                            project_id, f"uploads/{slot.replacement.filename}"
                        )
                        download_to_path(target, workdir / "uploads" / slot.replacement.filename)
                for ov in template.overlays:
                    if ov.kind == "image" and ov.filename and (ov.imageBlobUrl or ov.imageUrl):
                        target = ov.imageBlobUrl or blob_pathname(project_id, f"uploads/{ov.filename}")
                        download_to_path(target, workdir / "uploads" / ov.filename)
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
                if needs_source:
                    source_video = _find_local_source_video(workdir)

            out_name = f"rendered_{quality}.mp4"
            out_mp4 = workdir / out_name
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

            emit({"status": "running", "progress": 97, "message": f"Publishing {quality} MP4"})
            if blob_on:
                store_file(project_id, out_name, out_mp4, cache_max_age=60)
            download_url = f"/api/projects/{project_id}/download?quality={quality}"
            emit(
                {
                    "status": "done",
                    "progress": 100,
                    "quality": quality,
                    "message": f"{quality} export ready",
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
    if access == "public":
        try:
            head = blob.head_blob(pathname_or_url)
            target_url = head.download_url if download_filename else head.url
            return RedirectResponse(url=target_url, status_code=307)
        except BlobNotFoundError:
            raise HTTPException(status_code=404, detail="File not found")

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
def download_rendered_mp4(
    project_id: str,
    quality: QualityPreset = Query("1080p"),
):
    template = load_template(project_id)
    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in template.name)[:40] or "beatslot"
    filename = f"{safe_name}_{quality}.mp4"
    target_rel = f"rendered_{quality}.mp4"

    if is_blob_configured():
        try:
            return _stream_blob_response(
                blob_pathname(project_id, target_rel),
                media_type="video/mp4",
                download_filename=filename,
            )
        except HTTPException:
            return _stream_blob_response(
                blob_pathname(project_id, "rendered_output.mp4"),
                media_type="video/mp4",
                download_filename=filename,
            )

    mp4_path = PROJECTS_DIR / project_id / target_rel
    if not mp4_path.exists():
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
