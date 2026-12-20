"""Forward-backward optical-flow affine camera & layer animation tracer."""

from __future__ import annotations

import math
from typing import Literal, Sequence

import cv2
import numpy as np

from ..models import AnimationSpec, AnimationType


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _fit_trajectory_delta(vals: list[float]) -> float:
    """Estimate smooth total change via least-squares linear fit over trajectory."""
    if len(vals) < 2:
        return 0.0
    if len(vals) <= 3:
        return float(vals[-1] - vals[0])
    x = np.linspace(0.0, 1.0, len(vals), dtype=np.float32)
    y = np.asarray(vals, dtype=np.float32)
    # Ordinary least squares slope over normalized t in [0, 1] gives robust total span.
    x_mean = float(x.mean())
    y_mean = float(y.mean())
    denom = float(np.sum((x - x_mean) ** 2))
    if denom < 1e-8:
        return float(vals[-1] - vals[0])
    slope = float(np.sum((x - x_mean) * (y - y_mean)) / denom)
    return slope


def _detect_easing(vals: list[float]) -> Literal["linear", "ease_in_out", "ease_out"]:
    """Classify easing curve from first-half vs second-half motion ratio."""
    if len(vals) < 5:
        return "ease_in_out"
    total = abs(vals[-1] - vals[0])
    if total < 1e-4:
        return "ease_in_out"
    mid_idx = len(vals) // 2
    first_half = abs(vals[mid_idx] - vals[0])
    ratio = first_half / total
    if ratio >= 0.66:
        return "ease_out"
    if 0.42 <= ratio <= 0.58:
        return "linear"
    return "ease_in_out"


def trace_shot_animation(frames_bgr: Sequence[np.ndarray], fps: float) -> AnimationSpec:
    """Trace zoom, pan, rotation, easing, and camera shake across a shot's interior frames."""
    n = len(frames_bgr)
    if n < 3:
        return AnimationSpec(type="static")

    trim = 1 if n >= 8 else 0
    if n >= 16:
        trim = 2
    sub = frames_bgr[trim : n - trim]
    if len(sub) < 3:
        sub = frames_bgr

    h, w = sub[0].shape[:2]
    cx, cy = w * 0.5, h * 0.5
    prev_gray = cv2.cvtColor(sub[0], cv2.COLOR_BGR2GRAY)

    cum_log_scale = 0.0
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
        criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 25, 0.02),
    )

    for idx in range(1, len(sub)):
        curr_gray = cv2.cvtColor(sub[idx], cv2.COLOR_BGR2GRAY)
        pts0 = cv2.goodFeaturesToTrack(
            prev_gray, maxCorners=220, qualityLevel=0.015, minDistance=10, blockSize=7
        )
        if pts0 is not None and len(pts0) >= 8:
            pts1, st_fwd, _ = cv2.calcOpticalFlowPyrLK(prev_gray, curr_gray, pts0, None, **lk_params)
            if pts1 is not None and st_fwd is not None:
                # Forward-backward consistency check removes false/drifting flow matches.
                pts0_back, st_bwd, _ = cv2.calcOpticalFlowPyrLK(curr_gray, prev_gray, pts1, None, **lk_params)
                fb_err = (
                    np.linalg.norm(pts0 - pts0_back, axis=2).ravel()
                    if pts0_back is not None
                    else np.full(len(pts0), 99.0)
                )
                mask = (
                    (st_fwd.ravel() == 1)
                    & (st_bwd.ravel() == 1 if st_bwd is not None else True)
                    & (fb_err < 1.6)
                )
                good0 = pts0[mask]
                good1 = pts1[mask]

                if len(good0) >= 6:
                    M, inliers = cv2.estimateAffinePartial2D(
                        good0, good1, method=cv2.RANSAC, ransacReprojThreshold=2.5
                    )
                    if M is not None and (inliers is None or int(inliers.sum()) >= 5):
                        a, b, tx = float(M[0, 0]), float(M[0, 1]), float(M[0, 2])
                        c, d, ty = float(M[1, 0]), float(M[1, 1]), float(M[1, 2])
                        step_scale = math.hypot(a, c)
                        step_rot = math.degrees(math.atan2(c, a))
                        new_cx = a * cx + b * cy + tx
                        new_cy = c * cx + d * cy + ty
                        step_dx = (new_cx - cx) / float(w)
                        step_dy = (new_cy - cy) / float(h)

                        if (
                            0.88 <= step_scale <= 1.14
                            and abs(step_dx) <= 0.14
                            and abs(step_dy) <= 0.14
                            and abs(step_rot) <= 10.0
                        ):
                            cum_log_scale += math.log(max(0.5, step_scale))
                            cum_dx += step_dx
                            cum_dy += step_dy
                            cum_rot += step_rot
                            step_dxs.append(step_dx)
                            step_dys.append(step_dy)

        scales.append(math.exp(cum_log_scale))
        dxs.append(cum_dx)
        dys.append(cum_dy)
        rots.append(cum_rot)
        prev_gray = curr_gray

    shake_intensity = 0.0
    if len(step_dxs) >= 5:
        sx = np.asarray(step_dxs, dtype=np.float32)
        sy = np.asarray(step_dys, dtype=np.float32)
        kernel = np.array([0.25, 0.5, 0.25], dtype=np.float32)
        smooth_x = np.convolve(sx, kernel, mode="same")
        smooth_y = np.convolve(sy, kernel, mode="same")
        jitter = np.sqrt((sx - smooth_x) ** 2 + (sy - smooth_y) ** 2)
        rms_jitter = float(np.sqrt(np.mean(jitter ** 2)))
        reversals_x = int(np.sum(np.diff(np.signbit(sx - np.mean(sx))) != 0))
        reversals_y = int(np.sum(np.diff(np.signbit(sy - np.mean(sy))) != 0))
        reversal_ratio = (reversals_x + reversals_y) / float(max(1, 2 * (len(sx) - 1)))

        if rms_jitter > 0.0036 and reversal_ratio >= 0.28:
            shake_intensity = round(_clamp((rms_jitter - 0.0028) / 0.017, 0.12, 0.90), 2)

    scale_delta = _fit_trajectory_delta(scales)
    total_dx = _fit_trajectory_delta(dxs)
    total_dy = _fit_trajectory_delta(dys)
    total_rot = _fit_trajectory_delta(rots)

    start_scale = 1.0
    end_scale = 1.0
    start_x = 0.0
    end_x = 0.0
    start_y = 0.0
    end_y = 0.0
    start_rot = 0.0
    end_rot = 0.0

    if abs(scale_delta) >= 0.032:
        clamped_delta = _clamp(scale_delta, -0.32, 0.38)
        if clamped_delta > 0:
            start_scale = 1.0
            end_scale = round(1.0 + clamped_delta, 3)
        else:
            start_scale = round(1.0 + abs(clamped_delta), 3)
            end_scale = 1.0

    if abs(total_dx) >= 0.025:
        shift_x = _clamp(total_dx, -0.18, 0.18)
        start_x = round(-shift_x * 0.5, 3)
        end_x = round(shift_x * 0.5, 3)

    if abs(total_dy) >= 0.025:
        shift_y = _clamp(total_dy, -0.18, 0.18)
        start_y = round(-shift_y * 0.5, 3)
        end_y = round(shift_y * 0.5, 3)

    if abs(total_rot) >= 2.0:
        rot_span = _clamp(total_rot, -15.0, 15.0)
        start_rot = round(-rot_span * 0.5, 2)
        end_rot = round(rot_span * 0.5, 2)

    needed_pad = (
        1.0
        + abs(end_x - start_x) * 1.15
        + abs(end_y - start_y) * 1.15
        + abs(end_rot - start_rot) * 0.012
        + shake_intensity * 0.12
    )
    if start_scale < needed_pad:
        start_scale = round(needed_pad, 3)
    if end_scale < needed_pad:
        end_scale = round(needed_pad, 3)

    has_zoom = abs(scale_delta) >= 0.032
    has_pan_x = abs(total_dx) >= 0.028
    has_pan_y = abs(total_dy) >= 0.028
    has_rot = abs(total_rot) >= 2.2

    anim_type: AnimationType = "static"
    easing: Literal["linear", "ease_in_out", "ease_out"] = "ease_in_out"
    if shake_intensity >= 0.25 and not has_zoom and not has_pan_x and not has_pan_y:
        anim_type = "shake"
    elif has_zoom and (has_pan_x or has_pan_y):
        anim_type = "ken_burns"
        easing = _detect_easing(scales)
    elif has_zoom:
        anim_type = "zoom_in" if scale_delta > 0 else "zoom_out"
        easing = _detect_easing(scales)
    elif has_pan_x and abs(total_dx) >= abs(total_dy):
        anim_type = "pan_right" if total_dx < 0 else "pan_left"
        easing = _detect_easing(dxs)
    elif has_pan_y:
        anim_type = "pan_down" if total_dy < 0 else "pan_up"
        easing = _detect_easing(dys)
    elif has_rot:
        anim_type = "rotate_cw" if total_rot > 0 else "rotate_ccw"
        easing = _detect_easing(rots)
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
        easing=easing,
    )
