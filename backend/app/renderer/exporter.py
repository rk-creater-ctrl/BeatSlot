"""Streaming frame-by-frame renderer supporting fit modes, speeds, quality presets, and overlays."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Callable, Optional

import cv2
import numpy as np

from ..config import DEFAULT_EXPORT_MAX_WIDTH, find_ffmpeg
from ..models import QualityPreset, RenderRequest, SlotSpec, VideoTemplate
from .overlays import OverlayCompositor
from .transforms import apply_animation, apply_effects, fit_media
from .transitions import blend_transition

_QUALITY_SHORT_SIDE: dict[QualityPreset, int] = {
    "360p": 360,
    "480p": 480,
    "720p": 720,
    "1080p": 1080,
}


class _SlotMediaSource:
    """Provides fitted BGR frames at a local slot timestamp, supporting speed and fitMode."""

    def __init__(
        self,
        media_path: Path,
        media_type: str,
        target_w: int,
        target_h: int,
        fit_mode: str = "cover",
        flip_x: bool = False,
        speed: float = 1.0,
        trim_start: float = 0.0,
        fallback_start: float = 0.0,
    ) -> None:
        self.media_path = media_path
        self.media_type = media_type
        self.target_w = target_w
        self.target_h = target_h
        self.fit_mode = fit_mode
        self.flip_x = flip_x
        self.speed = max(0.25, min(3.0, speed))
        self.trim_start = trim_start
        self.fallback_start = fallback_start
        self._cached_image: Optional[np.ndarray] = None
        self._cap: Optional[cv2.VideoCapture] = None
        self._src_fps: float = 30.0
        self._src_frames: int = 0
        self._last_frame_idx: int = -1
        self._last_frame: Optional[np.ndarray] = None

        if media_type == "image":
            img = cv2.imread(str(media_path), cv2.IMREAD_COLOR)
            if img is None:
                raise RuntimeError(f"Failed to read replacement image: {media_path}")
            self._cached_image = fit_media(img, target_w, target_h, fit_mode=fit_mode, flip_x=flip_x)
        else:
            cap = cv2.VideoCapture(str(media_path))
            if not cap.isOpened():
                raise RuntimeError(f"Failed to open replacement video: {media_path}")
            self._cap = cap
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
            self._src_fps = fps if 1.0 <= fps <= 240.0 else 30.0
            self._src_frames = max(1, int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 1))

    def get_frame(self, local_t: float) -> np.ndarray:
        if self._cached_image is not None:
            return self._cached_image

        assert self._cap is not None
        offset_t = max(0.0, self.fallback_start + self.trim_start + local_t * self.speed)
        target_idx = int(round(offset_t * self._src_fps))
        if self._src_frames > 0:
            target_idx = target_idx % self._src_frames

        if target_idx == self._last_frame_idx and self._last_frame is not None:
            return self._last_frame

        if target_idx != self._last_frame_idx + 1:
            self._cap.set(cv2.CAP_PROP_POS_FRAMES, target_idx)

        ok, frame = self._cap.read()
        if not ok or frame is None:
            self._cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ok, frame = self._cap.read()
        if not ok or frame is None:
            if self._last_frame is not None:
                return self._last_frame
            return np.zeros((self.target_h, self.target_w, 3), dtype=np.uint8)

        fitted = fit_media(frame, self.target_w, self.target_h, fit_mode=self.fit_mode, flip_x=self.flip_x)
        self._last_frame_idx = target_idx
        self._last_frame = fitted
        return fitted

    def close(self) -> None:
        if self._cap is not None:
            self._cap.release()
            self._cap = None
        self._cached_image = None
        self._last_frame = None


def _resolve_slot_source(
    slot: SlotSpec,
    project_dir: Path,
    source_video_path: Path,
    target_w: int,
    target_h: int,
) -> _SlotMediaSource:
    if slot.replacement is not None:
        rep_path = project_dir / "uploads" / slot.replacement.filename
        if rep_path.exists():
            return _SlotMediaSource(
                media_path=rep_path,
                media_type=slot.replacement.mediaType,
                target_w=target_w,
                target_h=target_h,
                fit_mode=slot.fitMode,
                flip_x=slot.flipX,
                speed=slot.speed,
                trim_start=slot.replacement.trimStart,
                fallback_start=0.0,
            )

    return _SlotMediaSource(
        media_path=source_video_path,
        media_type="video",
        target_w=target_w,
        target_h=target_h,
        fit_mode=slot.fitMode,
        flip_x=slot.flipX,
        speed=slot.speed,
        trim_start=0.0,
        fallback_start=slot.sourceStartTime if slot.sourceStartTime is not None else slot.startTime,
    )


def compute_export_dimensions(
    src_w: int,
    src_h: int,
    quality: QualityPreset = "1080p",
    max_width: Optional[int] = None,
) -> tuple[int, int]:
    """Compute even output width/height matching target quality (360p, 480p, 720p, 1080p)."""
    if max_width is not None:
        # Legacy explicit maxWidth override
        if src_w <= max_width and src_h <= max_width * 2:
            w, h = src_w, src_h
        else:
            scale = max_width / float(src_w)
            w = max_width
            h = int(round(src_h * scale))
    else:
        short_target = _QUALITY_SHORT_SIDE.get(quality, 1080)
        if src_w <= src_h:
            # Portrait or square: short side is width
            w = short_target
            h = int(round((src_h * (short_target / float(max(1, src_w)))) / 2.0)) * 2
        else:
            # Landscape: short side is height
            h = short_target
            w = int(round((src_w * (short_target / float(max(1, src_h)))) / 2.0)) * 2

    w = max(2, (w // 2) * 2)
    h = max(2, (h // 2) * 2)
    return w, h


def _effective_slot(slot: SlotSpec, req: RenderRequest) -> SlotSpec:
    patch = req.slotOverrides.get(slot.id)
    if not patch:
        return slot
    return slot.model_copy(
        update={
            "animation": patch.animation or slot.animation,
            "transitionIn": patch.transitionIn or slot.transitionIn,
            "effects": patch.effects or slot.effects,
            "fitMode": patch.fitMode or slot.fitMode,
            "speed": patch.speed if patch.speed is not None else slot.speed,
            "flipX": patch.flipX if patch.flipX is not None else slot.flipX,
        }
    )


def render_template_to_mp4(
    template: VideoTemplate,
    project_dir: Path,
    source_video_path: Path,
    output_mp4_path: Path,
    req: RenderRequest,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> Path:
    """Render all template slots, transitions, overlays, and audio to an MP4 file."""

    def report(pct: int, msg: str) -> None:
        if progress_cb:
            progress_cb(pct, msg)

    ffmpeg = find_ffmpeg()
    target_w, target_h = compute_export_dimensions(
        template.meta.width,
        template.meta.height,
        quality=req.quality,
        max_width=req.maxWidth,
    )
    fps = min(60.0, max(12.0, template.meta.fps))
    eff_slots = [_effective_slot(s, req) for s in template.slots]
    if not eff_slots:
        raise ValueError("Template contains no slots to render")

    duration = max(template.meta.duration, eff_slots[-1].endTime)
    total_frames = max(1, int(round(duration * fps)))
    beats = template.meta.beats

    sources = [
        _resolve_slot_source(s, project_dir, source_video_path, target_w, target_h)
        for s in eff_slots
    ]
    overlay_compositor = OverlayCompositor(
        template.overlays,
        project_dir=project_dir,
        target_w=target_w,
        target_h=target_h,
    )

    video_only_path = project_dir / "_render_video_only.mp4"
    encode_cmd = [
        ffmpeg,
        "-y",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s",
        f"{target_w}x{target_h}",
        "-r",
        f"{fps:.3f}",
        "-i",
        "-",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(video_only_path),
    ]

    proc = subprocess.Popen(
        encode_cmd,
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )

    def render_slot_frame(idx: int, global_t: float) -> np.ndarray:
        sl = eff_slots[idx]
        local_t = max(0.0, global_t - sl.startTime)
        raw = sources[idx].get_frame(local_t)

        # Evaluate independent Track 2 Animation/Effect clips active at global_t.
        active_fx = [
            fx for fx in (template.effectClips or []) if fx.startTime <= global_t <= fx.endTime
        ]
        if active_fx:
            out_f = raw
            for fx in active_fx:
                fx_prog = (global_t - fx.startTime) / max(0.05, fx.endTime - fx.startTime)
                out_f = apply_animation(
                    out_f,
                    fx.animation,
                    progress=fx_prog,
                    time_sec=global_t,
                    beats=beats,
                    beat_pulse=fx.effects.beatPulse,
                )
                out_f = apply_effects(out_f, fx.effects, time_sec=global_t, beats=beats)
            return out_f

        # Fallback to slot-level animation/effects for legacy templates.
        prog = local_t / max(0.05, sl.duration)
        anim_f = apply_animation(
            raw,
            sl.animation,
            progress=prog,
            time_sec=global_t,
            beats=beats,
            beat_pulse=sl.effects.beatPulse,
        )
        return apply_effects(anim_f, sl.effects, time_sec=global_t, beats=beats)

    report(10, f"Rendering {target_w}x{target_h} ({req.quality})")
    slot_idx = 0
    try:
        assert proc.stdin is not None
        for f_idx in range(total_frames):
            t = f_idx / fps

            while slot_idx < len(eff_slots) - 1 and t >= eff_slots[slot_idx].endTime:
                slot_idx += 1

            curr_slot = eff_slots[slot_idx]
            frame_out: Optional[np.ndarray] = None

            if slot_idx > 0 and curr_slot.transitionIn.type != "cut" and curr_slot.transitionIn.duration > 0.02:
                half_dur = min(
                    curr_slot.transitionIn.duration * 0.5,
                    curr_slot.duration * 0.35,
                    eff_slots[slot_idx - 1].duration * 0.35,
                )
                cut_t = curr_slot.startTime
                if cut_t <= t <= cut_t + half_dur and half_dur > 0.01:
                    alpha = 0.5 + ((t - cut_t) / (2.0 * half_dur))
                    fa = render_slot_frame(slot_idx - 1, t)
                    fb = render_slot_frame(slot_idx, t)
                    frame_out = blend_transition(fa, fb, curr_slot.transitionIn, alpha, time_sec=t)

            if frame_out is None and slot_idx < len(eff_slots) - 1:
                next_slot = eff_slots[slot_idx + 1]
                if next_slot.transitionIn.type != "cut" and next_slot.transitionIn.duration > 0.02:
                    half_dur = min(
                        next_slot.transitionIn.duration * 0.5,
                        curr_slot.duration * 0.35,
                        next_slot.duration * 0.35,
                    )
                    cut_t = next_slot.startTime
                    if cut_t - half_dur <= t < cut_t and half_dur > 0.01:
                        alpha = (t - (cut_t - half_dur)) / (2.0 * half_dur)
                        fa = render_slot_frame(slot_idx, t)
                        fb = render_slot_frame(slot_idx + 1, t)
                        frame_out = blend_transition(fa, fb, next_slot.transitionIn, alpha, time_sec=t)

            if frame_out is None and slot_idx == 0 and curr_slot.transitionIn.type == "fade_black":
                fd = min(curr_slot.transitionIn.duration, curr_slot.duration * 0.4)
                if t < fd and fd > 0.02:
                    fb = render_slot_frame(0, t)
                    frame_out = cv2.convertScaleAbs(fb, alpha=t / fd, beta=0)

            if frame_out is None:
                frame_out = render_slot_frame(slot_idx, t)

            # Composite global text, sticker, and filter overlays.
            frame_out = overlay_compositor.apply(frame_out, time_sec=t)
            proc.stdin.write(frame_out.tobytes())

            if f_idx % max(1, total_frames // 20) == 0:
                pct = 10 + int(75 * (f_idx / float(total_frames)))
                report(pct, f"Encoding frame {f_idx + 1}/{total_frames}")

        proc.stdin.close()
        stderr_bytes = proc.stderr.read() if proc.stderr else b""
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg video encoding failed: {stderr_bytes.decode(errors='ignore')}")
    finally:
        for src in sources:
            src.close()

    report(90, "Muxing audio track")
    audio_path: Optional[Path] = None
    if req.audioMode == "reference":
        ref_audio = project_dir / "reference_audio.m4a"
        if ref_audio.exists():
            audio_path = ref_audio
    elif req.audioMode == "custom" and req.customAudioFilename:
        cand = project_dir / "uploads" / req.customAudioFilename
        if cand.exists():
            audio_path = cand

    if audio_path is not None:
        mux_cmd = [
            ffmpeg,
            "-y",
            "-i",
            str(video_only_path),
            "-i",
            str(audio_path),
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            "-movflags",
            "+faststart",
            str(output_mp4_path),
        ]
        res = subprocess.run(mux_cmd, capture_output=True)
        if res.returncode != 0:
            raise RuntimeError(f"Audio mux failed: {res.stderr.decode(errors='ignore')}")
        video_only_path.unlink(missing_ok=True)
    else:
        video_only_path.replace(output_mp4_path)

    report(100, "MP4 export ready")
    return output_mp4_path
