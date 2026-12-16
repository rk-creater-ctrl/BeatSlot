"""Multi-signal shot/scene boundary detector for cuts, flashes, fades, and dissolves."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


@dataclass
class DetectedShot:
    index: int
    start_frame: int
    end_frame: int
    start_time: float
    end_time: float
    duration: float
    cut_confidence: float


def _resize_frame(frame: np.ndarray, max_width: int) -> np.ndarray:
    h, w = frame.shape[:2]
    if w <= max_width:
        return frame
    scale = max_width / float(w)
    new_h = max(2, int(round(h * scale)) // 2 * 2)
    return cv2.resize(frame, (max_width, new_h), interpolation=cv2.INTER_AREA)


def _hsv_hist(bgr: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [24, 16], [0, 180, 0, 256])
    cv2.normalize(hist, hist, alpha=1.0, norm_type=cv2.NORM_L1)
    return hist


def _edge_map(gray: np.ndarray) -> np.ndarray:
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    mag = cv2.magnitude(gx, gy)
    mx = float(mag.max())
    if mx > 1e-6:
        mag /= mx
    return mag


def detect_shots(
    video_path: Path,
    fps: float,
    duration: float,
    beats: list[float],
    max_width: int = 384,
) -> tuple[list[DetectedShot], bool]:
    """Scan video frames once and return detected media slots + beatSynced flag."""
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Failed to open video for scene detection: {video_path}")

    hist_diffs: list[float] = [0.0]
    mads: list[float] = [0.0]
    edge_diffs: list[float] = [0.0]
    mean_lumas: list[float] = []

    prev_hist = None
    prev_gray = None
    prev_edge = None
    frame_count = 0

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            small = _resize_frame(frame, max_width)
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
            hist = _hsv_hist(small)
            edge = _edge_map(gray)
            mean_lumas.append(float(gray.mean()))

            if prev_hist is not None:
                h_diff = float(cv2.compareHist(prev_hist, hist, cv2.HISTCMP_BHATTACHARYYA))
                mad = float(np.mean(np.abs(gray - prev_gray)))
                e_diff = float(np.mean(np.abs(edge - prev_edge)))
                hist_diffs.append(h_diff)
                mads.append(mad)
                edge_diffs.append(e_diff)

            prev_hist = hist
            prev_gray = gray
            prev_edge = edge
            frame_count += 1
    finally:
        cap.release()

    if frame_count < 2:
        return [
            DetectedShot(
                index=0,
                start_frame=0,
                end_frame=max(1, frame_count),
                start_time=0.0,
                end_time=round(duration, 3),
                duration=round(duration, 3),
                cut_confidence=1.0,
            )
        ], False

    effective_fps = frame_count / duration if duration > 0 else fps
    h_arr = np.asarray(hist_diffs, dtype=np.float32)
    m_arr = np.asarray(mads, dtype=np.float32)
    e_arr = np.asarray(edge_diffs, dtype=np.float32)
    luma_arr = np.asarray(mean_lumas, dtype=np.float32)

    score = 0.52 * h_arr + 0.28 * m_arr + 0.20 * e_arr

    # Also detect dip-to-black / white-flash trough/peak boundaries when transition spans frames.
    min_shot_frames = max(4, int(round(0.32 * effective_fps)))
    win = max(6, int(round(0.45 * effective_fps)))

    raw_cuts: list[tuple[int, float]] = []
    for i in range(2, frame_count - 2):
        left_start = max(0, i - win)
        right_end = min(frame_count, i + win + 1)
        neighbors = np.concatenate([score[left_start : max(left_start, i - 2)], score[min(right_end, i + 3) : right_end]])
        baseline = float(np.median(neighbors)) if len(neighbors) > 0 else 0.05

        thresh = max(0.22, baseline * 2.3 + 0.09)
        is_peak = score[i] >= score[i - 1] and score[i] >= score[i + 1]
        is_cut = is_peak and score[i] > thresh and (h_arr[i] > 0.15 or score[i] > 0.36)

        # Catch gentle crossfade / dip-to-black if luma hits a deep minimum with scene change across it.
        if not is_cut and luma_arr[i] < 0.06 and luma_arr[i] <= luma_arr[i - 1] and luma_arr[i] <= luma_arr[i + 1]:
            if i - 3 >= 0 and i + 3 < frame_count and abs(float(luma_arr[i + 3]) - float(luma_arr[i])) > 0.08:
                is_cut = True

        if is_cut:
            if raw_cuts and (i - raw_cuts[-1][0]) < min_shot_frames:
                # Keep whichever peak inside the transition window is stronger.
                if score[i] > raw_cuts[-1][1]:
                    raw_cuts[-1] = (i, float(score[i]))
            else:
                raw_cuts.append((i, float(score[i])))

    # Filter trailing tiny fragment shorter than min_shot_frames.
    if raw_cuts and (frame_count - raw_cuts[-1][0]) < min_shot_frames:
        raw_cuts.pop()

    # Convert frame indices to timestamps and check beat alignment.
    cut_times = [round(idx / effective_fps, 3) for idx, _ in raw_cuts]
    cut_scores = [conf for _, conf in raw_cuts]

    beat_synced = False
    if beats and cut_times:
        snapped = 0
        for idx_c, ct in enumerate(cut_times):
            nearest = min(beats, key=lambda b: abs(b - ct))
            if abs(nearest - ct) <= 0.11:
                cut_times[idx_c] = round(nearest, 3)
                snapped += 1
        if snapped >= 2 and (snapped / len(cut_times)) >= 0.4:
            beat_synced = True

    boundaries = [0.0] + cut_times + [round(duration, 3)]
    # Ensure strictly monotonic boundaries with >= 0.25s slots.
    clean_boundaries: list[float] = [0.0]
    clean_confs: list[float] = [1.0]
    for k in range(1, len(boundaries) - 1):
        t = boundaries[k]
        if t - clean_boundaries[-1] >= 0.25 and (duration - t) >= 0.25:
            clean_boundaries.append(t)
            clean_confs.append(cut_scores[k - 1] if k - 1 < len(cut_scores) else 0.7)
    clean_boundaries.append(round(duration, 3))

    shots: list[DetectedShot] = []
    for idx in range(len(clean_boundaries) - 1):
        st = clean_boundaries[idx]
        et = clean_boundaries[idx + 1]
        sf = max(0, min(frame_count - 1, int(round(st * effective_fps))))
        ef = max(sf + 1, min(frame_count, int(round(et * effective_fps))))
        shots.append(
            DetectedShot(
                index=idx,
                start_frame=sf,
                end_frame=ef,
                start_time=round(st, 3),
                end_time=round(et, 3),
                duration=round(et - st, 3),
                cut_confidence=round(min(1.0, clean_confs[idx]), 3),
            )
        )

    return shots, beat_synced
