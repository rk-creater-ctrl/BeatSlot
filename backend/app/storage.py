"""Unified persistence layer supporting local filesystem and Vercel Blob."""

from __future__ import annotations

import json
import mimetypes
import os
import shutil
import tempfile
from pathlib import Path
from typing import Literal, Optional

from fastapi import HTTPException

from .config import PROJECTS_DIR, is_blob_configured
from .models import VideoTemplate

_CACHED_BLOB_ACCESS: Optional[Literal["public", "private"]] = None


def blob_prefix(project_id: str) -> str:
    return f"vtm/{project_id}"


def blob_pathname(project_id: str, rel_path: str) -> str:
    clean = rel_path.lstrip("/")
    return f"vtm/{project_id}/{clean}"


def get_blob_access() -> Literal["public", "private"]:
    """Determine whether the connected Vercel Blob store is public or private."""
    global _CACHED_BLOB_ACCESS
    env_access = os.getenv("VTM_BLOB_ACCESS", "").strip().lower()
    if env_access in ("public", "private"):
        return env_access  # type: ignore[return-value]
    if _CACHED_BLOB_ACCESS is not None:
        return _CACHED_BLOB_ACCESS

    from vercel.blob import BlobAccessError, sync as blob

    try:
        blob.put_blob(
            "vtm/.access_probe.txt",
            b"ok",
            access="public",
            allow_overwrite=True,
            cache_control_max_age=60,
        )
        _CACHED_BLOB_ACCESS = "public"
    except BlobAccessError:
        _CACHED_BLOB_ACCESS = "private"
    return _CACHED_BLOB_ACCESS


def create_workdir(project_id: str) -> Path:
    """Return a writable working directory for analysis/rendering."""
    if is_blob_configured():
        d = Path(tempfile.gettempdir()) / "vtm_work" / project_id
        d.mkdir(parents=True, exist_ok=True)
        return d
    d = PROJECTS_DIR / project_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def cleanup_workdir(project_id: str, workdir: Path) -> None:
    """Clean temporary scratch files when running in stateless Blob mode."""
    if is_blob_configured() and workdir.exists():
        shutil.rmtree(workdir, ignore_errors=True)


def save_template(template: VideoTemplate) -> None:
    payload = template.model_dump_json(indent=2)
    if is_blob_configured():
        from vercel.blob import sync as blob

        blob.put_blob(
            blob_pathname(template.projectId, "template.json"),
            payload.encode("utf-8"),
            access=get_blob_access(),
            content_type="application/json",
            allow_overwrite=True,
            cache_control_max_age=0,
        )
        return

    p = PROJECTS_DIR / template.projectId / "template.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(payload, encoding="utf-8")


def load_template(project_id: str) -> VideoTemplate:
    if is_blob_configured():
        from vercel.blob import BlobNotFoundError, sync as blob

        try:
            res = blob.get_blob(
                blob_pathname(project_id, "template.json"),
                access=get_blob_access(),
            )
            return VideoTemplate.model_validate_json(res.body.decode("utf-8"))
        except BlobNotFoundError:
            raise HTTPException(status_code=404, detail="Template project not found")

    p = PROJECTS_DIR / project_id / "template.json"
    if not p.exists():
        raise HTTPException(status_code=404, detail="Template project not found")
    return VideoTemplate.model_validate_json(p.read_text(encoding="utf-8"))


def list_projects() -> list[dict]:
    items: list[dict] = []
    if is_blob_configured():
        from vercel.blob import sync as blob

        access = get_blob_access()
        for entry in blob.query_blobs(prefix="vtm/"):
            if entry.pathname.endswith("/template.json"):
                try:
                    res = blob.get_blob(entry.pathname, access=access)
                    data = json.loads(res.body.decode("utf-8"))
                    slots = data.get("slots", [])
                    items.append(
                        {
                            "projectId": data["projectId"],
                            "name": data["name"],
                            "createdAt": data.get("createdAt", ""),
                            "duration": data.get("meta", {}).get("duration", 0),
                            "aspectRatio": data.get("meta", {}).get("aspectRatio", "9:16"),
                            "slotCount": len(slots),
                            "replacedCount": sum(1 for s in slots if s.get("replacement")),
                            "thumbnailUrl": slots[0]["thumbnailUrl"] if slots else None,
                        }
                    )
                except Exception:
                    continue
        items.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
        return items[:20]

    if not PROJECTS_DIR.exists():
        return items
    for pdir in PROJECTS_DIR.iterdir():
        tp = pdir / "template.json"
        if pdir.is_dir() and tp.exists():
            try:
                data = json.loads(tp.read_text(encoding="utf-8"))
                slots = data.get("slots", [])
                items.append(
                    {
                        "projectId": data["projectId"],
                        "name": data["name"],
                        "createdAt": data.get("createdAt", ""),
                        "duration": data.get("meta", {}).get("duration", 0),
                        "aspectRatio": data.get("meta", {}).get("aspectRatio", "9:16"),
                        "slotCount": len(slots),
                        "replacedCount": sum(1 for s in slots if s.get("replacement")),
                        "thumbnailUrl": slots[0]["thumbnailUrl"] if slots else None,
                    }
                )
            except Exception:
                continue
    items.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
    return items[:20]


def delete_project(project_id: str) -> None:
    if is_blob_configured():
        from vercel.blob import sync as blob

        urls = [entry.url for entry in blob.query_blobs(prefix=f"{blob_prefix(project_id)}/")]
        if not urls:
            raise HTTPException(status_code=404, detail="Project not found")
        for i in range(0, len(urls), 500):
            blob.delete_blob(urls[i : i + 500])
        return

    pdir = (PROJECTS_DIR / project_id).resolve()
    if not str(pdir).startswith(str(PROJECTS_DIR.resolve())) or not pdir.exists():
        raise HTTPException(status_code=404, detail="Project not found")
    shutil.rmtree(pdir, ignore_errors=True)


def store_file(project_id: str, rel_path: str, local_path: Path, cache_max_age: Optional[int] = None) -> str:
    """Persist a generated/uploaded local file and return its serving URL (API path or Blob URL)."""
    if is_blob_configured():
        from vercel.blob import sync as blob

        ctype, _ = mimetypes.guess_type(str(local_path))
        size = local_path.stat().st_size
        access = get_blob_access()
        with open(local_path, "rb") as fh:
            res = blob.put_blob(
                blob_pathname(project_id, rel_path),
                fh,
                access=access,
                content_length=size,
                content_type=ctype or "application/octet-stream",
                allow_overwrite=True,
                cache_control_max_age=cache_max_age,
            )
        # Public blobs can be served straight from Vercel Blob CDN; private blobs stream via API route.
        if access == "public":
            return res.url
        return f"/api/projects/{project_id}/files/{rel_path.lstrip('/')}"

    dest = PROJECTS_DIR / project_id / rel_path
    dest.parent.mkdir(parents=True, exist_ok=True)
    if local_path.resolve() != dest.resolve():
        shutil.copy2(local_path, dest)
    return f"/api/projects/{project_id}/files/{rel_path.lstrip('/')}"


def download_to_path(target: str, dest_path: Path) -> Path:
    """Download a Blob URL or pathname into dest_path."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if is_blob_configured():
        from vercel.blob import sync as blob

        with blob.stream_blob(target, access=get_blob_access()) as stream:
            with open(dest_path, "wb") as out:
                for chunk in stream:
                    out.write(chunk)
        return dest_path

    raise RuntimeError("download_to_path called without Blob configured")


def sync_analysis_artifacts_to_blob(project_id: str, workdir: Path, template: VideoTemplate) -> VideoTemplate:
    """Upload generated thumbnails, audio, source video (if local), and template to Vercel Blob."""
    if not is_blob_configured():
        save_template(template)
        return template

    # Upload thumbnails
    for slot in template.slots:
        thumb_rel = f"thumbnails/slot_{slot.index + 1}.jpg"
        thumb_local = workdir / thumb_rel
        if thumb_local.exists():
            slot.thumbnailUrl = store_file(project_id, thumb_rel, thumb_local)

    # Upload extracted reference audio
    ref_audio = workdir / "reference_audio.m4a"
    if ref_audio.exists():
        template.meta.audioUrl = store_file(project_id, "reference_audio.m4a", ref_audio)

    # If source video wasn't uploaded straight to Blob (e.g. demo Reel), upload it now
    if template.sourceBlobUrl:
        if get_blob_access() == "public":
            template.sourceVideoUrl = template.sourceBlobUrl
    else:
        for cand in workdir.glob("source.*"):
            if cand.is_file():
                url = store_file(project_id, cand.name, cand)
                template.sourceBlobUrl = url
                template.sourceVideoUrl = url
                break

    save_template(template)
    return template
