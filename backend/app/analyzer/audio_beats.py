"""Pure NumPy audio onset, BPM, and beat timestamp detector."""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np


def _read_mono_wav(wav_path: Path) -> tuple[np.ndarray, int]:
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    if sampwidth == 2:
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sampwidth == 1:
        samples = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0

    if n_channels > 1:
        samples = samples.reshape(-1, n_channels).mean(axis=1)
    return samples, sr


def detect_beats(wav_path: Path) -> tuple[float, list[float]]:
    """Detect BPM and beat timestamps (seconds) from a mono WAV file."""
    if not wav_path.exists():
        return 0.0, []

    samples, sr = _read_mono_wav(wav_path)
    if len(samples) < sr * 0.8:
        return 0.0, []

    # Short-time FFT spectral flux onset envelope.
    win_size = 1024
    hop_size = 512
    n_windows = (len(samples) - win_size) // hop_size
    if n_windows < 8:
        return 0.0, []

    hann = np.hanning(win_size).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(samples, win_size)[::hop_size][:n_windows]
    spec = np.abs(np.fft.rfft(frames * hann, axis=1))
    # Log-compressed magnitude emphasizes percussive transients.
    log_spec = np.log1p(10.0 * spec)
    flux = np.maximum(0.0, np.diff(log_spec, axis=0, prepend=log_spec[:1])).sum(axis=1)

    # Also blend broadband RMS energy derivative so bass drops contribute clearly.
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-8)
    rms_flux = np.maximum(0.0, np.diff(rms, prepend=rms[:1]))
    if flux.max() > 0:
        flux = flux / flux.max()
    if rms_flux.max() > 0:
        rms_flux = rms_flux / rms_flux.max()
    onset = 0.65 * flux + 0.35 * rms_flux

    # Normalize against moving mean so quiet and loud sections both detect beats.
    kernel_len = max(5, int(round(0.4 * sr / hop_size)))
    local_mean = np.convolve(onset, np.ones(kernel_len) / kernel_len, mode="same")
    strength = np.maximum(0.0, onset - local_mean * 0.9)

    if strength.max() < 1e-5:
        return 0.0, []

    # Autocorrelation for tempo estimation (65..175 BPM).
    env_rate = sr / hop_size
    ac = np.correlate(strength - strength.mean(), strength - strength.mean(), mode="full")
    ac = ac[len(ac) // 2 :]

    min_lag = max(1, int(round(env_rate * 60.0 / 175.0)))
    max_lag = min(len(ac) - 1, int(round(env_rate * 60.0 / 65.0)))
    if max_lag <= min_lag:
        return 120.0, []

    lag_window = ac[min_lag : max_lag + 1]
    best_lag = int(np.argmax(lag_window)) + min_lag
    bpm = 60.0 * env_rate / best_lag

    # Fold extreme tempos into standard social-edit range (85..165 BPM).
    while bpm < 80.0:
        bpm *= 2.0
    while bpm > 165.0:
        bpm /= 2.0
    bpm = round(float(bpm), 1)

    # Adaptive peak picking with minimum spacing based on BPM.
    min_beat_dist = max(4, int(round(env_rate * (60.0 / bpm) * 0.62)))
    threshold = float(np.mean(strength) + 0.75 * np.std(strength))

    beats: list[float] = []
    last_idx = -min_beat_dist
    for i in range(1, len(strength) - 1):
        if (
            strength[i] >= threshold
            and strength[i] >= strength[i - 1]
            and strength[i] >= strength[i + 1]
        ):
            if i - last_idx >= min_beat_dist:
                beats.append(round(float(i * hop_size / sr), 3))
                last_idx = i
            elif beats and strength[i] > strength[last_idx]:
                beats[-1] = round(float(i * hop_size / sr), 3)
                last_idx = i

    return bpm, beats
