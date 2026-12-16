"""FFprobe metadata extraction, audio extraction, and thumbnail generation."""

from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

from ..config import find_ffmpeg, find_ffprobe


def _parse_fps(rate_str: str | None) -> float:
    if not rate_str or rate_str == "0/0":
        return 30.0
    if "/" in rate_str:
        num, den = rate_str.split("/", 1)
        den_val = float(den)
        if den_val == 0:
            return 30.0
        val = float(num) / den_val
        return round(val, 3) if 1.0 <= val <= 240.0 else 30.0
    val = float(rate_str)
    return round(val, 3) if 1.0 <= val <= 240.0 else 30.0


def _aspect_label(width: int, height: int) -> str:
    if width <= 0 or height <= 0:
        return "16:9"
    g = math.gcd(width, height)
    rw, rh = width // g, height // g
    if rw <= 20 and rh <= 20:
        return f"{rw}:{rh}"
    ratio = width / height
    candidates = [
        (9 / 16, "9:16"),
        (16 / 9, "16:9"),
        (1.0, "1:1"),
        (4 / 5, "4:5"),
        (4 / 3, "4:3"),
        (3 / 4, "3:4"),
        (21 / 9, "21:9"),
    ]
    best = min(candidates, key=lambda c: abs(c[0] - ratio))
    return best[1]


def probe_video(video_path: Path) -> dict:
    """Return video metadata dict: width, height, fps, duration, aspectRatio, hasAudio."""
    ffprobe = find_ffprobe()
    cmd = [
        ffprobe,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(video_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    data = json.loads(res.stdout)

    streams = data.get("streams", [])
    fmt = data.get("format", {})

    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    if v_stream is None:
        raise ValueError("Uploaded file does not contain a video stream")

    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    width = int(v_stream.get("width", 0))
    height = int(v_stream.get("height", 0))

    # Account for rotation metadata on vertical phone videos if present.
    side_data = v_stream.get("side_data_list", []) or []
    rotation = 0
    for item in side_data:
        if "rotation" in item:
            rotation = abs(int(float(item["rotation"])))
    tags = v_stream.get("tags", {}) or {}
    if "rotate" in tags:
        rotation = abs(int(float(tags["rotate"])))
    if rotation in (90, 270):
        width, height = height, width

    fps = _parse_fps(v_stream.get("avg_frame_rate") or v_stream.get("r_frame_rate"))
    duration = float(v_stream.get("duration") or fmt.get("duration") or 0.0)
    if duration <= 0.0:
        raise ValueError("Could not determine video duration")

    return {
        "width": width,
        "height": height,
        "fps": fps,
        "duration": round(duration, 3),
        "aspectRatio": _aspect_label(width, height),
        "hasAudio": a_stream is not None,
    }


def extract_audio_tracks(
    video_path: Path, wav_out: Path, m4a_out: Path
) -> tuple[bool, bool]:
    """Extract mono 22050Hz WAV for beat detection and AAC M4A for muxing/preview."""
    ffmpeg = find_ffmpeg()
    wav_ok = False
    m4a_ok = False

    wav_cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "22050",
        "-sample_fmt",
        "s16",
        str(wav_out),
    ]
    r1 = subprocess.run(wav_cmd, capture_output=True)
    if r1.returncode == 0 and wav_out.exists() and wav_out.stat().st_size > 44:
        wav_ok = True

    m4a_cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        str(m4a_out),
    ]
    r2 = subprocess.run(m4a_cmd, capture_output=True)
    if r2.returncode == 0 and m4a_out.exists() and m4a_out.stat().st_size > 100:
        m4a_ok = True

    return wav_ok, m4a_ok


def extract_thumbnail(
    video_path: Path, timestamp: float, out_path: Path, max_width: int = 480
) -> bool:
    """Extract a JPEG frame thumbnail at the given timestamp."""
    ffmpeg = find_ffmpeg()
    cmd = [
        ffmpeg,
        "-y",
        "-ss",
        f"{max(0.0, timestamp):.3f}",
        "-i",
        str(video_path),
        "-frames:v",
        "1",
        "-vf",
        f"scale='min({max_width},iw)':-2",
        "-q:v",
        "3",
        str(out_path),
    ]
    res = subprocess.run(cmd, capture_output=True)
    return res.returncode == 0 and out_path.exists()
