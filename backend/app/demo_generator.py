"""Synthetic beat-synced sample Reel generator for instant testing and live demos."""

from __future__ import annotations

import math
import subprocess
import wave
from pathlib import Path

import cv2
import numpy as np

from .config import find_ffmpeg


def _generate_beat_wav(wav_path: Path, duration: float, bpm: float = 120.0) -> None:
    sr = 22050
    n_samples = int(duration * sr)
    t = np.arange(n_samples, dtype=np.float32) / sr
    beat_period = 60.0 / bpm

    # Kick drum + soft synth pad at every beat.
    audio = np.zeros(n_samples, dtype=np.float32)
    beat_idx = 0
    while beat_idx * beat_period < duration:
        bt = beat_idx * beat_period
        start_s = int(bt * sr)
        hit_len = min(int(0.28 * sr), n_samples - start_s)
        if hit_len > 0:
            lt = np.arange(hit_len, dtype=np.float32) / sr
            freq = 120.0 * np.exp(-lt * 18.0) + 48.0
            kick = np.sin(2.0 * math.pi * freq * lt) * np.exp(-lt * 12.0) * 0.75
            # Hi-hat accent on off-beats / every 2nd beat
            hat = (
                np.random.default_rng(beat_idx).normal(0.0, 0.15, hit_len).astype(np.float32)
                * np.exp(-lt * 32.0)
            )
            audio[start_s : start_s + hit_len] += kick + hat
        beat_idx += 1

    # Subtle harmonic chord bed.
    pad = 0.10 * np.sin(2.0 * math.pi * 220.0 * t) + 0.08 * np.sin(2.0 * math.pi * 277.18 * t)
    audio = np.clip(audio + pad, -0.95, 0.95)
    pcm = (audio * 32767.0).astype(np.int16)

    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


def _draw_textured_scene(w: int, h: int, palette: tuple[tuple[int, int, int], tuple[int, int, int]], seed: int) -> np.ndarray:
    """Create a rich textured synthetic scene so optical flow has plenty of trackable corners."""
    rng = np.random.default_rng(seed)
    y_grad = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
    c1 = np.array(palette[0], dtype=np.float32)[None, None, :]
    c2 = np.array(palette[1], dtype=np.float32)[None, None, :]
    canvas = np.clip(c1 * (1.0 - y_grad) + c2 * y_grad, 0, 255).astype(np.uint8)

    # Geometric landmarks & grid texture for crisp feature tracking.
    for _ in range(28):
        cx = int(rng.integers(int(w * 0.1), int(w * 0.9)))
        cy = int(rng.integers(int(h * 0.1), int(h * 0.9)))
        rad = int(rng.integers(14, 58))
        col = tuple(int(v) for v in rng.integers(50, 245, size=3))
        cv2.circle(canvas, (cx, cy), rad, col, -1, lineType=cv2.LINE_AA)
        cv2.circle(canvas, (cx, cy), max(4, rad // 2), (245, 245, 245), 2, lineType=cv2.LINE_AA)

    for _ in range(14):
        x1, y1 = int(rng.integers(0, w)), int(rng.integers(0, h))
        x2, y2 = int(rng.integers(0, w)), int(rng.integers(0, h))
        col = tuple(int(v) for v in rng.integers(80, 255, size=3))
        cv2.rectangle(canvas, (min(x1, x2), min(y1, y2)), (max(x1, x2), max(y1, y2)), col, 2)

    return canvas


def generate_sample_reel(output_mp4: Path) -> Path:
    """Generate a 4-shot, 6.0-second 540x960 beat-synced sample Reel with distinct animations & transitions."""
    ffmpeg = find_ffmpeg()
    w, h = 540, 960
    fps = 30.0
    duration = 6.0
    total_frames = int(duration * fps)  # 180 frames; cuts at 1.5s, 3.0s, 4.5s (120 BPM)

    scenes = [
        _draw_textured_scene(w, h, ((25, 40, 110), (95, 160, 245)), seed=11),   # Cool blue
        _draw_textured_scene(w, h, ((45, 95, 210), (70, 200, 255)), seed=22),   # Warm amber/orange
        _draw_textured_scene(w, h, ((90, 30, 120), (210, 90, 190)), seed=33),   # Magenta/violet
        _draw_textured_scene(w, h, ((35, 115, 70), (140, 230, 180)), seed=44),  # Emerald
    ]

    wav_tmp = output_mp4.with_suffix(".tmp.wav")
    vid_tmp = output_mp4.with_suffix(".tmp.mp4")
    _generate_beat_wav(wav_tmp, duration=duration, bpm=120.0)

    cmd = [
        ffmpeg,
        "-y",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s",
        f"{w}x{h}",
        "-r",
        f"{fps}",
        "-i",
        "-",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        str(vid_tmp),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    assert proc.stdin is not None

    for f_idx in range(total_frames):
        t = f_idx / fps
        slot = min(3, int(t // 1.5))
        local_t = t - slot * 1.5
        prog = local_t / 1.5
        base = scenes[slot]

        if slot == 0:
            # Zoom In
            scale = 1.0 + 0.20 * prog
            dx, dy = 0.0, 0.0
        elif slot == 1:
            # Pan Right + subtle zoom
            scale = 1.15
            dx = -0.09 * (prog - 0.5) * 2.0
            dy = 0.0
        elif slot == 2:
            # Zoom Out + camera shake
            scale = 1.24 - 0.16 * prog
            dx = math.sin(t * 28.0) * 0.015
            dy = math.cos(t * 24.0) * 0.015
        else:
            # Ken Burns pan + zoom
            scale = 1.04 + 0.16 * prog
            dx = 0.06 * (prog - 0.5)
            dy = -0.05 * (prog - 0.5)

        M = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), 0.0, scale)
        M[0, 2] += dx * w
        M[1, 2] += dy * h
        frame = cv2.warpAffine(base, M, (w, h), borderMode=cv2.BORDER_REFLECT_101)

        # White flash around t = 1.5s
        if abs(t - 1.5) <= 0.10:
            flash = 1.0 - abs(t - 1.5) / 0.10
            white = np.full_like(frame, 255)
            frame = cv2.addWeighted(frame, 1.0 - flash * 0.92, white, flash * 0.92, 0.0)

        # Dip to black around t = 3.0s
        if abs(t - 3.0) <= 0.14:
            dark = 1.0 - abs(t - 3.0) / 0.14
            frame = cv2.convertScaleAbs(frame, alpha=max(0.02, 1.0 - dark), beta=0)

        # RGB glitch around t = 4.5s
        if abs(t - 4.5) <= 0.12:
            shift = 12
            glitched = frame.copy()
            glitched[:, shift:, 2] = frame[:, :-shift, 2]
            glitched[:, :-shift, 0] = frame[:, shift:, 0]
            frame = glitched

        proc.stdin.write(frame.tobytes())

    proc.stdin.close()
    stderr = proc.stderr.read() if proc.stderr else b""
    if proc.wait() != 0:
        raise RuntimeError(f"Demo video encode failed: {stderr.decode(errors='ignore')}")

    mux_cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(vid_tmp),
        "-i",
        str(wav_tmp),
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-shortest",
        "-movflags",
        "+faststart",
        str(output_mp4),
    ]
    res = subprocess.run(mux_cmd, capture_output=True)
    wav_tmp.unlink(missing_ok=True)
    vid_tmp.unlink(missing_ok=True)
    if res.returncode != 0:
        raise RuntimeError(f"Demo mux failed: {res.stderr.decode(errors='ignore')}")
    return output_mp4
