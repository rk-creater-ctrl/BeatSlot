"""End-to-end video tracing pipeline: video file -> structured VideoTemplate JSON."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional

import cv2
import numpy as np

from ..config import ANALYSIS_MAX_WIDTH
from ..models import (
    AnimationSpec,
    EffectClipSpec,
    EffectsSpec,
    SlotSpec,
    TransitionSpec,
    VideoMeta,
    VideoTemplate,
)
from .audio_beats import detect_beats
from .effects_trace import analyze_slot_effects, analyze_transition
from .motion_trace import trace_shot_animation
from .scene_detect import DetectedShot, detect_shots
from .video_probe import extract_audio_tracks, extract_thumbnail, probe_video


def _read_shot_frames(
    video_path: Path,
    start_frame: int,
    end_frame: int,
    max_width: int,
    max_samples: int = 36,
) -> list[np.ndarray]:
    """Read evenly sampled BGR frames for [start_frame, end_frame) without holding whole video in RAM."""
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return []
    total = max(1, end_frame - start_frame)
    step = max(1, total // max_samples)
    frames: list[np.ndarray] = []
    try:
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)
        idx = start_frame
        while idx < end_frame:
            ok, frame = cap.read()
            if not ok:
                break
            if (idx - start_frame) % step == 0:
                h, w = frame.shape[:2]
                if w > max_width:
                    scale = max_width / float(w)
                    nh = max(2, int(round(h * scale)) // 2 * 2)
                    frame = cv2.resize(frame, (max_width, nh), interpolation=cv2.INTER_AREA)
                frames.append(frame)
            idx += 1
    finally:
        cap.release()
    return frames


def _build_effect_labels(anim: AnimationSpec, effects: EffectsSpec, trans_in: Optional[TransitionSpec] = None) -> list[str]:
    labels: list[str] = []
    if anim.type != "static":
        pretty = anim.type.replace("_", " ").title()
        if anim.type in ("zoom_in", "zoom_out", "ken_burns"):
            labels.append(f"{pretty} ({anim.startScale:.2f}x→{anim.endScale:.2f}x)")
        else:
            labels.append(pretty)
    if anim.shakeIntensity >= 0.15 and anim.type != "shake":
        labels.append("Camera Shake")
    if trans_in is not None and trans_in.type != "cut":
        labels.append(f"{trans_in.type.replace('_', ' ').title()} In")
    cg = effects.colorGrade
    if cg.warmth >= 0.12:
        labels.append("Warm Tone")
    elif cg.warmth <= -0.12:
        labels.append("Cool Tone")
    if cg.saturation <= 0.65:
        labels.append("Desaturated")
    elif cg.saturation >= 1.18:
        labels.append("Vivid")
    if cg.contrast >= 1.12:
        labels.append("High Contrast")
    if cg.vignette >= 0.25:
        labels.append("Vignette")
    if effects.beatPulse >= 0.2:
        labels.append("Beat Pulse")
    if effects.glitchIntensity >= 0.28:
        labels.append("Glitch RGB")
    if effects.letterboxRatio >= 0.05:
        labels.append("Letterbox")
    if not labels:
        labels.append("Static Hold")
    return labels


def _build_slot_labels(slot: SlotSpec) -> list[str]:
    return _build_effect_labels(slot.animation, slot.effects, slot.transitionIn)


def analyze_video_to_template(
    project_id: str,
    project_dir: Path,
    video_path: Path,
    template_name: str,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> VideoTemplate:
    """Analyze reference video offline and build a reusable VideoTemplate."""

    def report(pct: int, msg: str) -> None:
        if progress_cb:
            progress_cb(pct, msg)

    report(8, "Reading video streams and metadata")
    meta_raw = probe_video(video_path)
    fps = float(meta_raw["fps"])
    duration = float(meta_raw["duration"])

    thumbs_dir = project_dir / "thumbnails"
    thumbs_dir.mkdir(parents=True, exist_ok=True)

    bpm = 0.0
    beats: list[float] = []
    audio_url: Optional[str] = None

    if meta_raw["hasAudio"]:
        report(18, "Extracting audio and detecting music beats")
        wav_path = project_dir / "audio_analysis.wav"
        m4a_path = project_dir / "reference_audio.m4a"
        wav_ok, m4a_ok = extract_audio_tracks(video_path, wav_path, m4a_path)
        if wav_ok:
            bpm, beats = detect_beats(wav_path)
            wav_path.unlink(missing_ok=True)
        if m4a_ok:
            audio_url = f"/api/projects/{project_id}/files/reference_audio.m4a"

    report(35, "Detecting scene cuts and media slot boundaries")
    shots: list[DetectedShot]
    shots, beat_synced = detect_shots(
        video_path=video_path,
        fps=fps,
        duration=duration,
        beats=beats,
        max_width=min(384, ANALYSIS_MAX_WIDTH),
    )

    slots: list[SlotSpec] = []
    effect_clips: list[EffectClipSpec] = []
    prev_tail_frames: list[np.ndarray] = []
    total_shots = max(1, len(shots))

    for i, shot in enumerate(shots):
        pct = 45 + int(45 * (i / total_shots))
        report(pct, f"Tracing animations & effects for slot {i + 1}/{total_shots}")

        frames = _read_shot_frames(
            video_path,
            shot.start_frame,
            shot.end_frame,
            max_width=ANALYSIS_MAX_WIDTH,
            max_samples=32,
        )

        # Boundary frames (exact full-rate edge frames) for transition classification.
        edge_head = _read_shot_frames(
            video_path,
            shot.start_frame,
            min(shot.end_frame, shot.start_frame + 6),
            max_width=320,
            max_samples=6,
        )
        edge_tail = _read_shot_frames(
            video_path,
            max(shot.start_frame, shot.end_frame - 6),
            shot.end_frame,
            max_width=320,
            max_samples=6,
        )

        anim = trace_shot_animation(frames, fps=fps)
        effects: EffectsSpec = analyze_slot_effects(
            frames, beats=beats, start_time=shot.start_time, end_time=shot.end_time, fps=fps
        )

        trans_in = TransitionSpec(type="cut", duration=0.0)
        if i > 0 and prev_tail_frames and edge_head:
            trans_in = analyze_transition(prev_tail_frames, edge_head, fps=fps)
            # Propagate transitionOut onto previous slot for symmetry.
            slots[-1].transitionOut = trans_in

        # Check fade-in from black on slot 0.
        if i == 0 and edge_head:
            first_luma = float(cv2.cvtColor(edge_head[0], cv2.COLOR_BGR2GRAY).mean()) / 255.0
            mid_luma = (
                float(cv2.cvtColor(frames[len(frames) // 2], cv2.COLOR_BGR2GRAY).mean()) / 255.0
                if frames
                else first_luma
            )
            if first_luma < 0.08 and mid_luma > 0.18:
                trans_in = TransitionSpec(type="fade_black", duration=0.35)

        thumb_name = f"slot_{i + 1}.jpg"
        thumb_path = thumbs_dir / thumb_name
        mid_time = (shot.start_time + shot.end_time) * 0.5
        extract_thumbnail(video_path, mid_time, thumb_path, max_width=480)

        labels = _build_effect_labels(anim, effects, trans_in)
        slot = SlotSpec(
            id=f"slot_{i + 1}",
            index=i,
            startTime=shot.start_time,
            endTime=shot.end_time,
            duration=shot.duration,
            sourceStartTime=shot.start_time,
            thumbnailUrl=f"/api/projects/{project_id}/files/thumbnails/{thumb_name}",
            transitionIn=trans_in,
            transitionOut=TransitionSpec(type="cut", duration=0.0),
            detectedLabels=labels,
        )
        slots.append(slot)

        fx_labels = _build_effect_labels(anim, effects, None)
        effect_clips.append(
            EffectClipSpec(
                id=f"fx_{i + 1}",
                label=" • ".join(fx_labels[:2]),
                startTime=shot.start_time,
                endTime=shot.end_time,
                animation=anim,
                effects=effects,
            )
        )
        prev_tail_frames = edge_tail

    # Summary tags across template.
    tag_counts: dict[str, int] = {}
    for s in slots:
        for lbl in s.detectedLabels:
            base = lbl.split(" (")[0]
            tag_counts[base] = tag_counts.get(base, 0) + 1
    summary_tags = [k for k, _ in sorted(tag_counts.items(), key=lambda kv: -kv[1])[:6]]
    if beat_synced and bpm > 0:
        summary_tags.insert(0, f"Beat-Synced ({int(round(bpm))} BPM)")

    source_ext = video_path.suffix.lower() or ".mp4"
    template = VideoTemplate(
        projectId=project_id,
        name=template_name,
        sourceVideoUrl=f"/api/projects/{project_id}/files/source{source_ext}",
        createdAt=datetime.now(timezone.utc).isoformat(),
        meta=VideoMeta(
            width=int(meta_raw["width"]),
            height=int(meta_raw["height"]),
            fps=fps,
            duration=duration,
            aspectRatio=str(meta_raw["aspectRatio"]),
            hasAudio=bool(meta_raw["hasAudio"]),
            audioUrl=audio_url,
            bpm=bpm,
            beats=beats,
            beatSynced=beat_synced,
        ),
        slots=slots,
        effectClips=effect_clips,
        summaryTags=summary_tags,
    )

    report(100, "Template extraction complete")
    return template
