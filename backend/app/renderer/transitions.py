"""Boundary transition compositors matching traced TransitionSpec."""

from __future__ import annotations

import cv2
import numpy as np

from ..models import TransitionSpec
from .transforms import apply_glitch_effect, ease_progress


def blend_transition(
    frame_a: np.ndarray,
    frame_b: np.ndarray,
    trans: TransitionSpec,
    alpha: float,
    time_sec: float = 0.0,
) -> np.ndarray:
    """Blend frame_a -> frame_b for alpha in [0.0, 1.0]."""
    alpha = max(0.0, min(1.0, alpha))
    t_type = trans.type

    if t_type == "cut":
        return frame_b if alpha >= 0.5 else frame_a

    if t_type == "crossfade":
        return cv2.addWeighted(frame_a, 1.0 - alpha, frame_b, alpha, 0.0)

    if t_type == "flash_white":
        base = frame_a if alpha < 0.5 else frame_b
        # Peaks at 1.0 when alpha == 0.5.
        flash = 1.0 - abs(alpha - 0.5) * 2.0
        flash = max(0.0, min(1.0, flash ** 0.75))
        white = np.full_like(base, 255)
        return cv2.addWeighted(base, 1.0 - flash, white, flash, 0.0)

    if t_type == "fade_black":
        base = frame_a if alpha < 0.5 else frame_b
        dark = 1.0 - abs(alpha - 0.5) * 2.0
        dark = max(0.0, min(1.0, dark))
        return cv2.convertScaleAbs(base, alpha=1.0 - dark, beta=0)

    if t_type in ("slide_left", "slide_right", "slide_up", "slide_down", "whip_pan"):
        h, w = frame_a.shape[:2]
        e = ease_progress(alpha, "ease_in_out")
        out = np.empty_like(frame_a)

        direction = t_type
        if direction == "whip_pan":
            direction = "slide_left"

        if direction == "slide_left":
            split = max(0, min(w, int(round((1.0 - e) * w))))
            if split > 0:
                out[:, :split] = frame_a[:, w - split :]
            if split < w:
                out[:, split:] = frame_b[:, : w - split]
        elif direction == "slide_right":
            split = max(0, min(w, int(round(e * w))))
            if split > 0:
                out[:, :split] = frame_b[:, w - split :]
            if split < w:
                out[:, split:] = frame_a[:, : w - split]
        elif direction == "slide_up":
            split = max(0, min(h, int(round((1.0 - e) * h))))
            if split > 0:
                out[:split, :] = frame_a[h - split :, :]
            if split < h:
                out[split:, :] = frame_b[: h - split, :]
        else:  # slide_down
            split = max(0, min(h, int(round(e * h))))
            if split > 0:
                out[:split, :] = frame_b[h - split :, :]
            if split < h:
                out[split:, :] = frame_a[: h - split, :]

        if t_type == "whip_pan":
            blur_strength = max(1, int(round((1.0 - abs(alpha - 0.5) * 2.0) * 18)))
            if blur_strength >= 3:
                k = blur_strength | 1
                out = cv2.blur(out, (k, 1))
        return out

    if t_type == "zoom_in":
        h, w = frame_a.shape[:2]
        e = ease_progress(alpha, "ease_in_out")
        if alpha < 0.5:
            scale = 1.0 + e * 0.45
            M = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), 0.0, scale)
            return cv2.warpAffine(frame_a, M, (w, h), borderMode=cv2.BORDER_REFLECT_101)
        scale = 1.25 - (e - 0.5) * 0.5
        M = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), 0.0, max(1.0, scale))
        zoomed_b = cv2.warpAffine(frame_b, M, (w, h), borderMode=cv2.BORDER_REFLECT_101)
        return zoomed_b

    if t_type == "glitch":
        base = frame_a if alpha < 0.5 else frame_b
        burst = 1.0 - abs(alpha - 0.5) * 2.0
        return apply_glitch_effect(base, max(0.35, burst), time_sec)

    return frame_b if alpha >= 0.5 else frame_a
