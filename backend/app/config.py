"""Application configuration, environment detection, and binary discovery."""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent
IS_VERCEL = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))

# On Vercel containers, writable local storage must use /tmp.
_DEFAULT_DATA_DIR = (
    str(Path(tempfile.gettempdir()) / "vtm_data")
    if IS_VERCEL
    else str(BASE_DIR / "data")
)
DATA_DIR = Path(os.getenv("VTM_DATA_DIR", _DEFAULT_DATA_DIR)).resolve()
PROJECTS_DIR = DATA_DIR / "projects"
FRONTEND_DIST_DIR = Path(
    os.getenv("VTM_FRONTEND_DIST", str(PROJECT_ROOT / "frontend" / "dist"))
).resolve()

PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

# Analysis & rendering limits tuned for 2 GB Vercel Fluid Compute containers as well as local dev.
ANALYSIS_MAX_WIDTH = int(os.getenv("VTM_ANALYSIS_MAX_WIDTH", "480"))
MAX_UPLOAD_MB = int(os.getenv("VTM_MAX_UPLOAD_MB", "150"))
DEFAULT_EXPORT_MAX_WIDTH = int(os.getenv("VTM_EXPORT_MAX_WIDTH", "1080"))


def is_blob_configured() -> bool:
    """Return True when Vercel Blob credentials are present in the environment."""
    return bool(
        os.getenv("BLOB_READ_WRITE_TOKEN")
        or os.getenv("VERCEL_BLOB_READ_WRITE_TOKEN")
        or os.getenv("BLOB_STORE_ID")
    )


def find_ffmpeg() -> str:
    """Locate the ffmpeg executable."""
    env_bin = os.getenv("FFMPEG_BIN")
    if env_bin:
        return env_bin
    found = shutil.which("ffmpeg")
    if found:
        return found
    raise RuntimeError("ffmpeg binary not found in PATH or FFMPEG_BIN")


def find_ffprobe() -> str:
    """Locate the ffprobe executable."""
    env_bin = os.getenv("FFPROBE_BIN")
    if env_bin:
        return env_bin
    found = shutil.which("ffprobe")
    if found:
        return found
    raise RuntimeError("ffprobe binary not found in PATH or FFPROBE_BIN")
