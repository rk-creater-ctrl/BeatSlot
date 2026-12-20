"""Color grading, vignette, letterbox, beat-pulse, glitch, and boundary transition tracer."""

from __future__ import annotations

from typing import Sequence

import cv2
import numpy as np

from ..models import ColorGradeSpec, EffectsSpec, TransitionSpec, TransitionType


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _rgb_split_score(bgr: np.ndarray) -> float:
    """Estimate horizontal RGB channel separation (chromatic aberration / glitch)."""
    b, _, r = cv2.split(bgr)
    b_f = b.astype(np.float32)
    r_f = r.astype(np.float32)
    # Compare direct vs horizontally shifted R-B difference; true glitch shows shifted alignment.
    diff_0 = float(np.mean(np.abs(r_f - b_f)))
    shift = max(2, bgr.shape[1] // 60)
    diff_l = float(np.mean(np.abs(r_f[:, shift:] - b_f[:, :-shift])))
    diff_r = float(np.mean(np.abs(r_f[:, :-shift] - b_f[:, shift:])))
    best_shifted = min(diff_l, diff_r)
    # If shifting horizontally noticeably lowers R-B difference, RGB split is present.
    if diff_0 > 8.0 and (diff_0 - best_shifted) / diff_0 > 0.14:
        return float(_clamp((diff_0 - best_shifted) / 25.0, 0.15, 1.0))
    return 0.0


def analyze_transition(
    frames_before: Sequence[np.ndarray],
    frames_after: Sequence[np.ndarray],
    fps: float,
) -> TransitionSpec:
    """Classify the transition occurring between the end of slot A and start of slot B."""
    if not frames_before or not frames_after:
        return TransitionSpec(type="cut", duration=0.0)

    boundary = list(frames_before[-4:]) + list(frames_after[:4])
    lumas = [float(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).mean()) / 255.0 for f in boundary]

    # Interior reference lumas (away from immediate cut frame).
    ref_luma_a = float(cv2.cvtColor(frames_before[0], cv2.COLOR_BGR2GRAY).mean()) / 255.0
    ref_luma_b = float(cv2.cvtColor(frames_after[-1], cv2.COLOR_BGR2GRAY).mean()) / 255.0
    baseline_luma = max(ref_luma_a, ref_luma_b)

    mid_slice = lumas[max(0, len(frames_before[-4:]) - 2) : len(frames_before[-4:]) + 2]
    peak_luma = max(mid_slice) if mid_slice else max(lumas)
    min_luma = min(mid_slice) if mid_slice else min(lumas)

    # 1. White flash transition.
    if peak_luma > 0.84 and (peak_luma - baseline_luma) > 0.22:
        dur = round(_clamp(6.0 / max(10.0, fps), 0.18, 0.40), 2)
        return TransitionSpec(type="flash_white", duration=dur)

    # 2. Dip to black / fade transition.
    if min_luma < 0.08 and min(ref_luma_a, ref_luma_b) > 0.16:
        dur = round(_clamp(10.0 / max(10.0, fps), 0.28, 0.65), 2)
        return TransitionSpec(type="fade_black", duration=dur)

    # 3. Glitch / RGB split burst near cut.
    glitch_scores = [_rgb_split_score(f) for f in boundary[max(0, len(boundary) // 2 - 2) : len(boundary) // 2 + 2]]
    if glitch_scores and max(glitch_scores) > 0.32:
        dur = round(_clamp(7.0 / max(10.0, fps), 0.20, 0.45), 2)
        return TransitionSpec(type="glitch", duration=dur)

    # 4. Directional slide / whip-pan via dense optical flow at boundary.
    a_last = cv2.cvtColor(frames_before[-1], cv2.COLOR_BGR2GRAY)
    b_first = cv2.cvtColor(frames_after[0], cv2.COLOR_BGR2GRAY)
    if len(frames_before) >= 2:
        a_prev = cv2.cvtColor(frames_before[-2], cv2.COLOR_BGR2GRAY)
        flow = cv2.calcOpticalFlowFarneback(a_prev, a_last, None, 0.5, 2, 11, 2, 5, 1.1, 0)
        vx = float(np.median(flow[..., 0]))
        vy = float(np.median(flow[..., 1]))
        h, w = a_last.shape[:2]
        norm_vx = vx / float(max(1, w))
        norm_vy = vy / float(max(1, h))
        speed = (norm_vx ** 2 + norm_vy ** 2) ** 0.5
        if speed > 0.045:
            dur = round(_clamp(8.0 / max(10.0, fps), 0.22, 0.45), 2)
            if speed > 0.09:
                return TransitionSpec(type="whip_pan", duration=dur)
            if abs(norm_vx) >= abs(norm_vy):
                t_type: TransitionType = "slide_left" if norm_vx < 0 else "slide_right"
            else:
                t_type = "slide_up" if norm_vy < 0 else "slide_down"
            return TransitionSpec(type=t_type, duration=dur)

        # 4b. Radial zoom burst right before cut -> zoom_in transition.
        pts0 = cv2.goodFeaturesToTrack(a_prev, maxCorners=80, qualityLevel=0.02, minDistance=10)
        if pts0 is not None and len(pts0) >= 8:
            pts1, st, _ = cv2.calcOpticalFlowPyrLK(a_prev, a_last, pts0, None)
            if pts1 is not None and st is not None:
                g0, g1 = pts0[st.ravel() == 1], pts1[st.ravel() == 1]
                if len(g0) >= 6:
                    M, _ = cv2.estimateAffinePartial2D(g0, g1, method=cv2.RANSAC, ransacReprojThreshold=3.0)
                    if M is not None:
                        step_scale = float((M[0, 0] ** 2 + M[1, 0] ** 2) ** 0.5)
                        if step_scale > 1.045:
                            dur = round(_clamp(8.0 / max(10.0, fps), 0.22, 0.45), 2)
                            return TransitionSpec(type="zoom_in", duration=dur)

    # 5. Crossfade / dissolve check: does a frame right on the cut match a linear blend of A and B?
    if len(frames_before) >= 3 and len(frames_after) >= 3:
        a_ref = frames_before[0].astype(np.float32)
        b_ref = frames_after[-1].astype(np.float32)
        mid = frames_after[0].astype(np.float32)
        # Optimal alpha minimizing ||mid - (alpha*A + (1-alpha)*B)||
        diff_ab = a_ref - b_ref
        denom = float(np.sum(diff_ab * diff_ab))
        if denom > 1e-3:
            alpha = float(np.sum((mid - b_ref) * diff_ab) / denom)
            if 0.18 <= alpha <= 0.82:
                blend = alpha * a_ref + (1.0 - alpha) * b_ref
                err = float(np.mean(np.abs(mid - blend))) / 255.0
                ab_dist = float(np.mean(np.abs(a_ref - b_ref))) / 255.0
                if ab_dist > 0.08 and err < ab_dist * 0.45:
                    dur = round(_clamp(12.0 / max(10.0, fps), 0.30, 0.70), 2)
                    return TransitionSpec(type="crossfade", duration=dur)

    return TransitionSpec(type="cut", duration=0.0)


def analyze_slot_effects(
    frames_bgr: Sequence[np.ndarray],
    beats: list[float],
    start_time: float,
    end_time: float,
    fps: float,
) -> EffectsSpec:
    """Extract color grade, vignette, letterbox, glitch, and beat-pulse characteristics."""
    if not frames_bgr:
        return EffectsSpec()

    # Sample up to 6 representative interior frames.
    step = max(1, len(frames_bgr) // 6)
    samples = frames_bgr[::step][:6]

    luma_means: list[float] = []
    luma_stds: list[float] = []
    sats: list[float] = []
    warmths: list[float] = []
    vignettes: list[float] = []
    glitches: list[float] = []
    letterboxes: list[float] = []

    for f in samples:
        h, w = f.shape[:2]
        hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV).astype(np.float32)
        gray = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0

        luma_means.append(float(gray.mean()))
        luma_stds.append(float(gray.std()))
        sats.append(float(hsv[..., 1].mean()) / 255.0)

        b_m, g_m, r_m = [float(f[..., c].mean()) / 255.0 for c in range(3)]
        warmths.append(r_m - b_m)

        # Vignette: compare center 40% box vs four 15% corners.
        ch0, ch1 = int(h * 0.30), int(h * 0.70)
        cw0, cw1 = int(w * 0.30), int(w * 0.70)
        center_l = float(gray[ch0:ch1, cw0:cw1].mean())
        kh, kw = max(2, int(h * 0.15)), max(2, int(w * 0.15))
        corners = [
            float(gray[:kh, :kw].mean()),
            float(gray[:kh, -kw:].mean()),
            float(gray[-kh:, :kw].mean()),
            float(gray[-kh:, -kw:].mean()),
        ]
        corner_l = sum(corners) / 4.0
        if center_l > 0.15:
            vig = _clamp((center_l - corner_l) / center_l, 0.0, 1.0)
            vignettes.append(vig)

        glitches.append(_rgb_split_score(f))

        # Letterbox detection: check pure-black horizontal bars at top & bottom.
        row_means = gray.mean(axis=1)
        top_bars = 0
        for r in row_means[: int(h * 0.25)]:
            if r < 0.03:
                top_bars += 1
            else:
                break
        bot_bars = 0
        for r in row_means[::-1][: int(h * 0.25)]:
            if r < 0.03:
                bot_bars += 1
            else:
                break
        if top_bars >= 4 and bot_bars >= 4 and abs(top_bars - bot_bars) <= max(4, int(h * 0.04)):
            letterboxes.append(round((top_bars + bot_bars) / float(h), 3))
        else:
            letterboxes.append(0.0)

    avg_luma = float(np.median(luma_means))
    avg_std = float(np.median(luma_stds))
    avg_sat = float(np.median(sats))
    avg_warm = float(np.median(warmths))
    avg_vig = float(np.median(vignettes)) if vignettes else 0.0
    max_glitch = float(max(glitches)) if glitches else 0.0
    lb_ratio = float(np.median(letterboxes))

    # Map measured image statistics to subtle, faithful correction deltas around neutral.
    brightness = 0.0
    if avg_luma < 0.34:
        brightness = round(_clamp((avg_luma - 0.34) * 0.45, -0.22, 0.0), 3)
    elif avg_luma > 0.64:
        brightness = round(_clamp((avg_luma - 0.64) * 0.45, 0.0, 0.22), 3)

    contrast = 1.0
    if avg_std > 0.27:
        contrast = round(_clamp(1.0 + (avg_std - 0.27) * 1.6, 1.0, 1.38), 2)
    elif avg_std < 0.16:
        contrast = round(_clamp(1.0 - (0.16 - avg_std) * 1.4, 0.75, 1.0), 2)

    saturation = 1.0
    if avg_sat > 0.46:
        saturation = round(_clamp(1.0 + (avg_sat - 0.46) * 1.4, 1.0, 1.45), 2)
    elif avg_sat < 0.20:
        saturation = round(_clamp(avg_sat / 0.24, 0.15, 0.92), 2)

    warmth = 0.0
    if abs(avg_warm) > 0.07:
        warmth = round(_clamp(avg_warm * 1.8, -0.55, 0.55), 2)

    vignette = round(avg_vig, 2) if avg_vig > 0.24 else 0.0
    glitch_val = round(max_glitch, 2) if max_glitch > 0.28 else 0.0

    # Beat pulse detection: check luminance spikes near beats inside this slot.
    beat_pulse = 0.0
    slot_beats = [b for b in beats if start_time + 0.08 < b < end_time - 0.08]
    if slot_beats and len(frames_bgr) >= 6:
        all_lumas = [float(cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY).mean()) / 255.0 for fr in frames_bgr]
        luma_arr = np.asarray(all_lumas, dtype=np.float32)
        if float(np.std(luma_arr)) > 0.025:
            slot_dur = max(0.1, end_time - start_time)
            near_beat_peaks = 0
            for b in slot_beats:
                rel_idx = int(round(((b - start_time) / slot_dur) * (len(luma_arr) - 1)))
                lo = max(0, rel_idx - 2)
                hi = min(len(luma_arr), rel_idx + 3)
                if float(np.max(luma_arr[lo:hi]) - np.median(luma_arr)) > 0.05:
                    near_beat_peaks += 1
            if near_beat_peaks >= 1:
                beat_pulse = round(_clamp(0.25 + 0.15 * near_beat_peaks, 0.25, 0.75), 2)

    return EffectsSpec(
        colorGrade=ColorGradeSpec(
            brightness=brightness,
            contrast=contrast,
            saturation=saturation,
            warmth=warmth,
            vignette=vignette,
        ),
        beatPulse=beat_pulse,
        glitchIntensity=glitch_val,
        motionBlur=0.0,
        letterboxRatio=lb_ratio if lb_ratio >= 0.05 else 0.0,
    )
