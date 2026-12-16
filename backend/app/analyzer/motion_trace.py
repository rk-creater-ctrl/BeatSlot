"""Optical-flow affine camera & layer animation tracer (zoom, pan, rotation, shake)."""

from __future__ import annotations

import math
from typing import Sequence

import cv2
import numpy as np

from ..models import AnimationSpec, AnimationType


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def trace_shot_animation(frames_bgr: Sequence[np.ndarray], fps: float) -> AnimationSpec:
    """Trace zoom, pan, rotation, and camera shake across a shot's interior frames."""
    n = len(frames_bgr)
    if n < 3:
        return AnimationSpec(type="static")

    # Skip outer edge frames if shot is long enough so transition blurs don't skew motion.
    trim = 1 if n >= 8 else 0
    if n >= 16:
        trim = 2
    sub = frames_bgr[trim : n - trim]
    if len(sub) < 3:
        sub = frames_bgr

    h, w = sub[0].shape[:2]
    cx, cy = w * 0.5, h * 0.5

    prev_gray = cv2.cvtColor(sub[0], cv2.COLOR_BGR2GRAY)

    cum_scale = 1.0
    cum_dx = 0.0
    cum_dy = 0.0
    cum_rot = 0.0

    scales = [1.0]
    dxs = [0.0]
    dys = [0.0]
    rots = [0.0]
    step_dxs: list[float] = []
    step_dys: list[float] = []

    lk_params = dict(
        winSize=(21, 21),
        maxLevel=3,
        criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 20, 0.03),
    )

    for idx in range(1, len(sub)):
        curr_gray = cv2.cvtColor(sub[idx], cv2.COLOR_BGR2GRAY)
        pts0 = cv2.goodFeaturesToTrack(
            prev_gray, maxCorners=140, qualityLevel=0.02, minDistance=12, blockSize=7
        )
        if pts0 is not None and len(pts0) >= 8:
            pts1, status, _ = cv2.calcOpticalFlowPyrLK(prev_gray, curr_gray, pts0, None, **lk_params)
            if pts1 is not None and status is not None:
                good0 = pts0[status.ravel() == 1]
                good1 = pts1[status.ravel() == 1]
                if len(good0) >= 6:
                    M, inliers = cv2.estimateAffinePartial2D(
                        good0, good1, method=cv2.RANSAC, ransacReprojThreshold=3.0
                    )
                    if M is not None and (inliers is None or int(inliers.sum()) >= 5):
                        a, b, tx = float(M[0, 0]), float(M[0, 1]), float(M[0, 2])
                        c, d, ty = float(M[1, 0]), float(M[1, 1]), float(M[1, 2])
                        step_scale = math.hypot(a, c)
                        step_rot = math.degrees(math.atan2(c, a))
                        # Motion of frame center in normalized units.
                        new_cx = a * cx + b * cy + tx
                        new_cy = c * cx + d * cy + ty
                        step_dx = (new_cx - cx) / float(w)
                        step_dy = (new_cy - cy) / float(h)

                        # Guard against outlier flow spikes.
                        if (
                            0.88 <= step_scale <= 1.14
                            and abs(step_dx) <= 0.14
                            and abs(step_dy) <= 0.14
                            and abs(step_rot) <= 10.0
                        ):
                            cum_scale *= step_scale
                            cum_dx += step_dx
                            cum_dy += step_dy
                            cum_rot += step_rot
                            step_dxs.append(step_dx)
                            step_dys.append(step_dy)

        scales.append(cum_scale)
        dxs.append(cum_dx)
        dys.append(cum_dy)
        rots.append(cum_rot)
        prev_gray = curr_gray

    # Measure high-frequency oscillatory shake from sign reversals & residual jitter.
    shake_intensity = 0.0
    if len(step_dxs) >= 5:
        sx = np.asarray(step_dxs, dtype=np.float32)
        sy = np.asarray(step_dys, dtype=np.float32)
        # High-pass filter: difference from local 3-sample average.
        kernel = np.array([0.25, 0.5, 0.25], dtype=np.float32)
        smooth_x = np.convolve(sx, kernel, mode="same")
        smooth_y = np.convolve(sy, kernel, mode="same")
        jitter = np.sqrt((sx - smooth_x) ** 2 + (sy - smooth_y) ** 2)
        rms_jitter = float(np.sqrt(np.mean(jitter ** 2)))
        # Sign reversals confirm oscillatory shake rather than smooth pan.
        reversals_x = int(np.sum(np.diff(np.signbit(sx - np.mean(sx))) != 0))
        reversals_y = int(np.sum(np.diff(np.signbit(sy - np.mean(sy))) != 0))
        reversal_ratio = (reversals_x + reversals_y) / float(max(1, 2 * (len(sx) - 1)))

        if rms_jitter > 0.0038 and reversal_ratio >= 0.30:
            shake_intensity = round(_clamp((rms_jitter - 0.003) / 0.018, 0.12, 0.88), 2)

    total_scale = float(scales[-1])
    total_dx = float(dxs[-1])
    total_dy = float(dys[-1])
    total_rot = float(rots[-1])

    # Convert observed motion into safe, aesthetic AnimationSpec keyframes.
    # For zoom-out, start zoomed in so edges stay covered; for pan, center the travel around 0.
    start_scale = 1.0
    end_scale = 1.0
    start_x = 0.0
    end_x = 0.0
    start_y = 0.0
    end_y = 0.0
    start_rot = 0.0
    end_rot = 0.0

    scale_delta = total_scale - 1.0
    if abs(scale_delta) >= 0.035:
        clamped_delta = _clamp(scale_delta, -0.30, 0.35)
        if clamped_delta > 0:
            start_scale = 1.0
            end_scale = round(1.0 + clamped_delta, 3)
        else:
            start_scale = round(1.0 + abs(clamped_delta), 3)
            end_scale = 1.0

    if abs(total_dx) >= 0.028:
        shift_x = _clamp(total_dx, -0.16, 0.16)
        start_x = round(-shift_x * 0.5, 3)
        end_x = round(shift_x * 0.5, 3)

    if abs(total_dy) >= 0.028:
        shift_y = _clamp(total_dy, -0.16, 0.16)
        start_y = round(-shift_y * 0.5, 3)
        end_y = round(shift_y * 0.5, 3)

    if abs(total_rot) >= 2.2:
        rot_span = _clamp(total_rot, -14.0, 14.0)
        start_rot = round(-rot_span * 0.5, 2)
        end_rot = round(rot_span * 0.5, 2)

    # Ensure sufficient zoom padding whenever pan, rotation, or shake is active so borders never expose black.
    needed_pad = 1.0 + abs(end_x - start_x) * 1.15 + abs(end_y - start_y) * 1.15 + abs(end_rot - start_rot) * 0.012 + shake_intensity * 0.12
    if start_scale < needed_pad:
        start_scale = round(needed_pad, 3)
    if end_scale < needed_pad:
        end_scale = round(needed_pad, 3)

    # Determine dominant AnimationType label.
    has_zoom = abs(scale_delta) >= 0.035
    has_pan_x = abs(total_dx) >= 0.03
    has_pan_y = abs(total_dy) >= 0.03
    has_rot = abs(total_rot) >= 2.5

    anim_type: AnimationType = "static"
    if shake_intensity >= 0.25 and not has_zoom and not has_pan_x and not has_pan_y:
        anim_type = "shake"
    elif has_zoom and (has_pan_x or has_pan_y):
        anim_type = "ken_burns"
    elif has_zoom:
        anim_type = "zoom_in" if scale_delta > 0 else "zoom_out"
    elif has_pan_x and abs(total_dx) >= abs(total_dy):
        anim_type = "pan_right" if total_dx < 0 else "pan_left"
    elif has_pan_y:
        anim_type = "pan_down" if total_dy < 0 else "pan_up"
    elif has_rot:
        anim_type = "rotate_cw" if total_rot > 0 else "rotate_ccw"
    elif shake_intensity > 0.0:
        anim_type = "shake"

    return AnimationSpec(
        type=anim_type,
        startScale=start_scale,
        endScale=end_scale,
        startX=start_x,
        endX=end_x,
        startY=start_y,
        endY=end_y,
        startRotation=start_rot,
        endRotation=end_rot,
        shakeIntensity=shake_intensity,
        shakeFrequency=round(min(18.0, max(8.0, fps * 0.4)), 1),
        easing="ease_in_out",
    )
