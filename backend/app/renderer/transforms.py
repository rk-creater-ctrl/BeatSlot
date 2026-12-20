"""Sub-pixel frame transforms, animations, fit modes, beat-pulse, glitch, and color grading."""

from __future__ import annotations

import math
from functools import lru_cache

import cv2
import numpy as np

from ..models import AnimationSpec, EffectsSpec


def ease_progress(t: float, mode: str) -> float:
    t = max(0.0, min(1.0, t))
    if mode == "linear":
        return t
    if mode == "ease_out":
        return 1.0 - (1.0 - t) ** 3
    if t < 0.5:
        return 4.0 * t * t * t
    return 1.0 - ((-2.0 * t + 2.0) ** 3) / 2.0


def fit_cover(frame_bgr: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    """Scale and center-crop frame to cover target_w x target_h without distortion."""
    h, w = frame_bgr.shape[:2]
    if w == target_w and h == target_h:
        return frame_bgr
    scale = max(target_w / float(w), target_h / float(h))
    new_w = max(target_w, int(math.ceil(w * scale)))
    new_h = max(target_h, int(math.ceil(h * scale)))
    interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
    resized = cv2.resize(frame_bgr, (new_w, new_h), interpolation=interp)
    x0 = max(0, (new_w - target_w) // 2)
    y0 = max(0, (new_h - target_h) // 2)
    return resized[y0 : y0 + target_h, x0 : x0 + target_w].copy()


def fit_media(
    frame_bgr: np.ndarray,
    target_w: int,
    target_h: int,
    fit_mode: str = "cover",
    flip_x: bool = False,
) -> np.ndarray:
    """Fit media into target_w x target_h using cover crop or contain-with-blurred-background."""
    src = cv2.flip(frame_bgr, 1) if flip_x else frame_bgr
    if fit_mode != "contain_blur":
        return fit_cover(src, target_w, target_h)

    bg = fit_cover(src, target_w, target_h)
    k = max(15, (min(target_w, target_h) // 16) | 1)
    bg = cv2.GaussianBlur(bg, (k, k), 0)
    bg = cv2.convertScaleAbs(bg, alpha=0.65, beta=0)

    h, w = src.shape[:2]
    scale = min(target_w / float(w), target_h / float(h))
    fg_w = max(2, min(target_w, int(round(w * scale))))
    fg_h = max(2, min(target_h, int(round(h * scale))))
    interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
    fg = cv2.resize(src, (fg_w, fg_h), interpolation=interp)

    x0 = (target_w - fg_w) // 2
    y0 = (target_h - fg_h) // 2
    bg[y0 : y0 + fg_h, x0 : x0 + fg_w] = fg
    return bg


@lru_cache(maxsize=8)
def _vignette_mask(w: int, h: int) -> np.ndarray:
    y = np.linspace(-1.0, 1.0, h, dtype=np.float32)[:, None]
    x = np.linspace(-1.0, 1.0, w, dtype=np.float32)[None, :]
    r2 = np.clip((x * x + y * y) * 0.5, 0.0, 1.0)
    return r2[..., None]


def _beat_envelope(time_sec: float, beats: list[float]) -> float:
    if not beats:
        return 0.0
    best = 0.0
    for b in beats:
        dt = time_sec - b
        if 0.0 <= dt <= 0.18:
            val = math.exp(-dt * 18.0)
            if val > best:
                best = val
    return best


def apply_animation(
    frame_bgr: np.ndarray,
    anim: AnimationSpec,
    progress: float,
    time_sec: float,
    beats: list[float],
    beat_pulse: float = 0.0,
) -> np.ndarray:
    """Apply zoom, bounce_zoom, pan, rotation, camera shake, and beat-pulse zoom."""
    h, w = frame_bgr.shape[:2]
    p = ease_progress(progress, anim.easing)

    if anim.type == "bounce_zoom":
        # Snappy punch-in early then smooth settle.
        peak = max(anim.startScale, anim.endScale, 1.20)
        if progress < 0.25:
            scale = 1.0 + (peak - 1.0) * math.sin((progress / 0.25) * math.pi * 0.5)
        else:
            tail = (progress - 0.25) / 0.75
            scale = peak - (peak - max(1.0, anim.endScale)) * ease_progress(tail, "ease_out")
    else:
        scale = anim.startScale + (anim.endScale - anim.startScale) * p

    dx = anim.startX + (anim.endX - anim.startX) * p
    dy = anim.startY + (anim.endY - anim.startY) * p
    angle = anim.startRotation + (anim.endRotation - anim.startRotation) * p

    if anim.shakeIntensity > 0.01:
        freq = max(4.0, anim.shakeFrequency)
        amp = anim.shakeIntensity * 0.025
        sx = (
            math.sin(time_sec * freq * 2.0 * math.pi) * 0.65
            + math.sin(time_sec * freq * 3.7 * math.pi + 1.1) * 0.35
        )
        sy = (
            math.cos(time_sec * freq * 2.3 * math.pi + 0.5) * 0.65
            + math.sin(time_sec * freq * 4.1 * math.pi + 2.2) * 0.35
        )
        sr = math.sin(time_sec * freq * 1.7 * math.pi + 0.8)
        dx += sx * amp
        dy += sy * amp
        angle += sr * anim.shakeIntensity * 1.6
        scale = max(scale, 1.0 + anim.shakeIntensity * 0.09)

    if beat_pulse > 0.05 and beats:
        pulse = _beat_envelope(time_sec, beats) * beat_pulse
        scale += pulse * 0.06

    if (
        abs(scale - 1.0) < 1e-4
        and abs(dx) < 1e-4
        and abs(dy) < 1e-4
        and abs(angle) < 1e-3
    ):
        return frame_bgr

    M = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), -angle, scale)
    M[0, 2] += dx * w
    M[1, 2] += dy * h
    return cv2.warpAffine(
        frame_bgr,
        M,
        (w, h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REFLECT_101,
    )


def apply_glitch_effect(frame_bgr: np.ndarray, intensity: float, time_sec: float) -> np.ndarray:
    if intensity <= 0.05:
        return frame_bgr
    h, w = frame_bgr.shape[:2]
    gate = abs(math.sin(time_sec * 19.0) * math.cos(time_sec * 7.3))
    if gate < 0.25:
        return frame_bgr

    shift = max(2, int(round(w * 0.018 * intensity * gate)))
    out = frame_bgr.copy()
    if shift < w:
        out[:, shift:, 2] = frame_bgr[:, :-shift, 2]
        out[:, :-shift, 0] = frame_bgr[:, shift:, 0]

    for k in range(3):
        band_y = int(((math.sin(time_sec * 31.0 + k * 2.1) * 0.5 + 0.5) * 0.85) * h)
        band_h = max(4, min(h - band_y, int(h * 0.03)))
        band_dx = int(round(math.cos(time_sec * 47.0 + k) * shift * 2.2))
        if band_dx != 0 and band_h > 0:
            out[band_y : band_y + band_h] = np.roll(
                out[band_y : band_y + band_h], band_dx, axis=1
            )
    return out


def apply_effects(
    frame_bgr: np.ndarray,
    effects: EffectsSpec,
    time_sec: float,
    beats: list[float],
) -> np.ndarray:
    """Apply parametric color grade, beat flash, vignette, glitch, and letterbox."""
    cg = effects.colorGrade
    needs_float = (
        abs(cg.brightness) > 0.01
        or abs(cg.contrast - 1.0) > 0.02
        or abs(cg.saturation - 1.0) > 0.02
        or abs(cg.warmth) > 0.02
        or cg.vignette > 0.05
        or effects.beatPulse > 0.05
    )

    out = frame_bgr
    if effects.glitchIntensity > 0.15:
        out = apply_glitch_effect(out, effects.glitchIntensity, time_sec)

    if needs_float:
        img = out.astype(np.float32) / 255.0
        beat_boost = _beat_envelope(time_sec, beats) * effects.beatPulse * 0.08 if beats else 0.0
        if abs(cg.contrast - 1.0) > 0.02:
            img = (img - 0.5) * cg.contrast + 0.5
        if abs(cg.brightness) > 0.01 or beat_boost > 0.005:
            img = img + cg.brightness + beat_boost

        if abs(cg.warmth) > 0.02:
            img[..., 2] += cg.warmth * 0.09
            img[..., 0] -= cg.warmth * 0.09

        if abs(cg.saturation - 1.0) > 0.02:
            luma = (0.114 * img[..., 0] + 0.587 * img[..., 1] + 0.299 * img[..., 2])[..., None]
            img = luma + (img - luma) * cg.saturation

        if cg.vignette > 0.05:
            h, w = img.shape[:2]
            mask = _vignette_mask(w, h)
            img = img * (1.0 - mask * (cg.vignette * 0.72))

        out = np.clip(img * 255.0, 0, 255).astype(np.uint8)

    if effects.letterboxRatio > 0.04:
        h, _ = out.shape[:2]
        bar = max(1, int(round(h * effects.letterboxRatio * 0.5)))
        if bar * 2 < h:
            if out is frame_bgr:
                out = out.copy()
            out[:bar, :] = 0
            out[-bar:, :] = 0

    return out
