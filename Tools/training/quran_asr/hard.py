"""
Degradations the shipped model never trained on, taken from where the aligner fails (Tools/aligner hard/live
set and user flags): mosque/hall reverb of 1-3 s, slap-back echoes from loudspeakers, crowd murmur,
music or nasheed-like beds, and PA-system colouring. All synthetic or built from the training audio
itself (crowd = other reciters, quietly), so no extra dataset or licence is involved.

Applied on top of quran_asr.audio.augment (the original phone/room degradations).
"""
import math

import numpy as np
from scipy import signal

from .audio import SAMPLE_RATE


def hall_impulse(rt60, rng):
    """Large-room response: direct sound, a few discrete early reflections (walls, dome), then a dense
    exponentially decaying tail that rolls off highs over time (air absorption)."""
    n = int(SAMPLE_RATE * min(3.5, rt60 * 1.1))
    t = np.arange(n) / SAMPLE_RATE
    tail = rng.standard_normal(n).astype(np.float32) * np.exp(-6.9 * t / rt60).astype(np.float32)
    tail[: int(0.012 * SAMPLE_RATE)] = 0
    # air absorption: the late tail is darker than the early one
    dark = signal.sosfilt(signal.butter(2, 2500, "low", fs=SAMPLE_RATE, output="sos"), tail).astype(np.float32)
    mix = np.clip(t / max(0.3, rt60 * 0.5), 0, 1).astype(np.float32)
    ir = (tail * (1 - mix) + dark * mix) * rng.uniform(0.25, 0.6)
    for _ in range(int(rng.integers(2, 7))):
        d = int(rng.uniform(0.008, 0.08) * SAMPLE_RATE)
        if d < n:
            ir[d] += rng.uniform(0.2, 0.6) * rng.choice([-1, 1])
    ir[0] = 1.0
    return ir / np.sqrt(np.sum(ir ** 2))


def slap_echo(wave, rng):
    """1-3 delayed copies (80-450 ms) of the signal: loudspeakers far apart, or a hard back wall."""
    out = wave.copy()
    for _ in range(int(rng.integers(1, 4))):
        d = int(rng.uniform(0.08, 0.45) * SAMPLE_RATE)
        if d >= len(wave):
            continue
        g = rng.uniform(0.15, 0.55)
        echo = np.zeros_like(wave)
        echo[d:] = wave[:-d] * g
        if rng.random() < 0.6:  # far copies are duller
            echo = signal.sosfilt(signal.butter(2, rng.uniform(1500, 5000), "low", fs=SAMPLE_RATE, output="sos"), echo)
        out = out + echo.astype(np.float32)
    return out.astype(np.float32)


def pa_colour(wave, rng):
    """Mosque PA: band-limited horn speaker, a resonance, and soft overdrive."""
    lo, hi = rng.uniform(150, 450), rng.uniform(3000, 6000)
    wave = signal.sosfilt(signal.butter(2, [lo, hi], "band", fs=SAMPLE_RATE, output="sos"), wave)
    f0 = rng.uniform(700, 2500)
    b, a = signal.iirpeak(f0, rng.uniform(2, 6), fs=SAMPLE_RATE)
    wave = wave + rng.uniform(0.2, 0.6) * signal.lfilter(b, a, wave)
    drive = rng.uniform(1.0, 4.0)
    peak = np.max(np.abs(wave)) + 1e-9
    wave = np.tanh(drive * wave / peak) / np.tanh(drive) * peak
    return wave.astype(np.float32)


def crowd(n, others, rng):
    """Murmur from 3-10 other recordings played quietly at random offsets, smeared by the room."""
    out = np.zeros(n, np.float32)
    if not others:
        return out
    for _ in range(int(rng.integers(3, 11))):
        src = others[int(rng.integers(len(others)))]
        if len(src) < SAMPLE_RATE:
            continue
        start = int(rng.integers(0, max(1, len(src) - n))) if len(src) > n else 0
        piece = np.resize(src[start:start + n], n)
        shift = int(rng.integers(0, n))
        out += np.roll(piece, shift) * rng.uniform(0.3, 1.0)
    out = signal.sosfilt(signal.butter(2, rng.uniform(1200, 3500), "low", fs=SAMPLE_RATE, output="sos"), out)
    return out.astype(np.float32)


def tonal_bed(n, rng):
    """Music-like bed: a few slowly gliding harmonic tones (drone / nasheed humming) with a soft pulse."""
    t = np.arange(n) / SAMPLE_RATE
    out = np.zeros(n, np.float32)
    for _ in range(int(rng.integers(1, 4))):
        f = rng.uniform(80, 400) * np.exp(0.03 * np.sin(2 * math.pi * rng.uniform(0.05, 0.4) * t + rng.uniform(0, 6.3)))
        phase = 2 * math.pi * np.cumsum(f) / SAMPLE_RATE
        tone = sum(np.sin(k * phase) / k ** rng.uniform(0.8, 1.6) for k in range(1, 7))
        out += (tone * rng.uniform(0.3, 1.0)).astype(np.float32)
    if rng.random() < 0.5:  # daf-like pulse
        bpm = rng.uniform(60, 140)
        env = np.exp(-((t * bpm / 60) % 1.0) * rng.uniform(8, 20)).astype(np.float32)
        out += rng.standard_normal(n).astype(np.float32) * env * 0.8
    return out


def mix_at_snr(wave, noise, snr_db):
    p_s = float(np.mean(wave ** 2)) + 1e-9
    p_n = float(np.mean(noise ** 2)) + 1e-9
    return (wave + noise * math.sqrt(p_s / (p_n * 10 ** (snr_db / 10)))).astype(np.float32)


def hard_augment(wave, cfg, rng, others=()):
    """
    cfg: the `hard` section of the config (probabilities and ranges). others: a few other training
    waves for crowd murmur. Returns float32, peak-normalised when it would clip.
    """
    if rng.random() < cfg.hall_prob:
        ir = hall_impulse(rng.uniform(*cfg.hall_rt60), rng)
        wet = signal.oaconvolve(wave, ir)[: len(wave)].astype(np.float32)
        dry = rng.uniform(*cfg.hall_dry)  # a close mic keeps some direct sound; a phone at the back keeps little
        wave = dry * wave + (1 - dry) * wet
    if rng.random() < cfg.slap_prob:
        wave = slap_echo(wave, rng)
    if rng.random() < cfg.pa_prob:
        wave = pa_colour(wave, rng)
    if rng.random() < cfg.crowd_prob:
        wave = mix_at_snr(wave, crowd(len(wave), list(others), rng), rng.uniform(*cfg.crowd_snr_db))
    if rng.random() < cfg.music_prob:
        wave = mix_at_snr(wave, tonal_bed(len(wave), rng), rng.uniform(*cfg.music_snr_db))
    peak = float(np.max(np.abs(wave))) + 1e-9
    return (wave / peak * 0.95).astype(np.float32) if peak > 1.0 else wave.astype(np.float32)
