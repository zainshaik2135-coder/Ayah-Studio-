"""
80-bin log-mel filterbank: the exact Kaldi recipe quran-asr-tiny was trained on
(AssetSources/models/quran-asr-tiny/code/quran_asr/features.py, ported from torch to numpy).
25 ms povey window, 10 ms shift, DC removal, pre-emphasis 0.97, 512-point FFT power spectrum,
mel 20..7600 Hz, log floored at float32 eps, no dither, edges reflected (snip_edges false).
The C# port must match this bit for bit (within float rounding).
"""
import math

import numpy as np

SAMPLE_RATE = 16000
NUM_BINS = 80
SHIFT = 160
LENGTH = 400
FFT = 512
EPS = np.finfo(np.float32).eps


def _mel(f):
    return 1127.0 * math.log(1.0 + f / 700.0)


def _mel_banks(low=20.0, high=SAMPLE_RATE / 2 - 400.0):
    bins = FFT // 2
    width = SAMPLE_RATE / FFT
    mel_low, mel_high = _mel(low), _mel(high)
    delta = (mel_high - mel_low) / (NUM_BINS + 1)
    banks = np.zeros((NUM_BINS, bins), dtype=np.float64)
    for b in range(NUM_BINS):
        left, center, right = mel_low + b * delta, mel_low + (b + 1) * delta, mel_low + (b + 2) * delta
        for i in range(bins):
            m = _mel(width * i)
            if left < m < right:
                banks[b, i] = (m - left) / (center - left) if m <= center else (right - m) / (right - center)
    return banks.astype(np.float32)


BANKS = _mel_banks()
WINDOW = np.power(0.5 - 0.5 * np.cos(2 * math.pi * np.arange(LENGTH, dtype=np.float64) / (LENGTH - 1)),
                  0.85).astype(np.float32)


def num_frames(num_samples):
    return (num_samples + SHIFT // 2) // SHIFT


def fbank(wave: np.ndarray, block=4000) -> np.ndarray:
    """wave: float32 mono 16 kHz in [-1, 1]. Returns [frames, 80] float32. Processed in blocks to cap memory."""
    n = wave.shape[0]
    t = num_frames(n)
    out = np.empty((t, NUM_BINS), dtype=np.float32)
    offs = np.arange(LENGTH)[None, :]
    for s in range(0, t, block):
        e = min(t, s + block)
        idx = np.arange(s, e)[:, None] * SHIFT + SHIFT // 2 - LENGTH // 2 + offs
        idx = np.where(idx < 0, -idx - 1, idx)
        idx = np.clip(np.where(idx >= n, 2 * n - 1 - idx, idx), 0, n - 1)
        frames = wave[idx].astype(np.float32)
        frames = frames - frames.mean(axis=1, keepdims=True)
        frames = np.concatenate([frames[:, :1] * (1 - 0.97), frames[:, 1:] - 0.97 * frames[:, :-1]], axis=1)
        frames = frames * WINDOW
        spec = np.fft.rfft(frames, n=FFT, axis=1)
        power = (spec.real ** 2 + spec.imag ** 2).astype(np.float32)
        mel = power[:, : FFT // 2] @ BANKS.T
        out[s:e] = np.log(np.maximum(mel, EPS))
    return out
