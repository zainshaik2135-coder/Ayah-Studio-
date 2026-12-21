"""
Audio clean-up before the model hears it (the user's audio is never changed: playback and export keep
the original; timings carry over because nothing here shifts time).

- normalize_level: quiet uploads raised (and very loud ones lowered) to the level the model trained at.
  Plain maths, cheap, always on.
- Cleaner: optional neural clean-up via sherpa-onnx (Apache-2.0, also on Android):
    spleeter  vocals/accompaniment split (Deezer, MIT): removes music, crowd, some echo tail
    gtcrn     speech denoiser (MIT, 0.5 MB)
    dpdfnet   speech denoiser (Ceva, Apache-2.0)
    uvr       UVR-MDX-NET vocal isolation: benchmark only (weights have no stated licence, ~0.2x realtime)
- dereverb: WPE (weighted prediction error) echo/reverb removal. Plain maths, no model; time-preserving.

VOICE (default everywhere): dereverb (echo/reverb out) -> level (voice up). spleeter (music) and gtcrn (noise) are opt-in:
they removed parts of the recitation on a live video.
"""
import os
import subprocess

import numpy as np

from .fbank import SAMPLE_RATE

MODELS = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "AssetSources", "models", "cleanup"))

TARGET_DB = -16.0     # loud-speech level (90th percentile of 10 ms frame RMS) the model's training audio sits at
MAX_GAIN_DB = 30.0    # never raise more than this (pure noise would become loud noise)
KNEE = 0.9            # samples above this are soft-limited, never hard-clipped
SEP_RATE = 44100      # separators work on 44.1 kHz stereo
VOICE = "dereverb+level"  # spleeter and gtcrn ate parts of the reciter (live video 3 went wrong): opt-in only
PRESETS = {"voice": VOICE, "none": ""}


def level_db(wave):
    """Loud-speech level: 90th percentile of 10 ms frame RMS, in dBFS."""
    n = len(wave) // 160
    if n == 0:
        return -120.0
    fr = wave[: n * 160].reshape(n, 160).astype(np.float64)
    db = 10 * np.log10(np.mean(fr ** 2, axis=1) + 1e-12)
    return float(np.percentile(db, 90))


def soft_limit(wave):
    a = np.abs(wave)
    over = a > KNEE
    if not over.any():
        return wave
    out = wave.copy()
    out[over] = np.sign(wave[over]) * (KNEE + (1 - KNEE) * np.tanh((a[over] - KNEE) / (1 - KNEE)))
    return out


def normalize_level(wave):
    """Gain to TARGET_DB (capped at +MAX_GAIN_DB), then soft-limit peaks. Returns (wave, gain_db)."""
    gain = min(MAX_GAIN_DB, TARGET_DB - level_db(wave))
    out = soft_limit((wave * 10 ** (gain / 20)).astype(np.float32))
    return out.astype(np.float32), round(gain, 1)


def dereverb(wave, taps=10, delay=3, iters=3, nfft=512, hop=128):
    """Single-channel WPE: per frequency, predict the late reverb from frames >= `delay` back and subtract it.
    32 ms window, 8 ms hop; `delay` keeps the direct sound and early reflections (voice body) intact."""
    n = len(wave)
    if n < nfft * 4:
        return wave
    win = np.hanning(nfft + 1)[:-1].astype(np.float32)
    pad = np.concatenate([np.zeros(nfft, np.float32), wave.astype(np.float32), np.zeros(nfft, np.float32)])
    frames = np.lib.stride_tricks.sliding_window_view(pad, nfft)[::hop]
    Y = np.fft.rfft(frames * win, axis=1).T          # [F, T]
    T = Y.shape[1]
    X = np.empty_like(Y)
    for f in range(Y.shape[0]):
        y = Y[f].astype(np.complex128)
        past = np.zeros((T, taps), np.complex128)
        for k in range(taps):
            s0 = delay + k
            past[s0:, k] = y[:-s0]
        x = y
        for _ in range(iters):
            p = np.abs(x) ** 2
            lam = np.maximum(p, 1e-4 * p.mean() + 1e-12)
            w = past.conj() / lam[:, None]
            R = w.T @ past
            R += np.eye(taps) * (1e-6 * np.real(np.trace(R)) / taps + 1e-12)
            g = np.linalg.solve(R, w.T @ y)
            x = y - past @ g
        X[f] = x
    out_frames = np.fft.irfft(X.T, n=nfft, axis=1).astype(np.float32) * win
    out = np.zeros(len(pad), np.float32)
    norm = np.zeros(len(pad), np.float32)
    for t in range(T):
        out[t * hop: t * hop + nfft] += out_frames[t]
        norm[t * hop: t * hop + nfft] += win ** 2
    out = out / np.maximum(norm, 1e-3)
    return out[nfft: nfft + n]


def load_stereo(path, rate=SEP_RATE):
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", "2", "-ar", str(rate), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).T.copy()


def resample(x, src, dst):
    from scipy.signal import resample_poly
    g = np.gcd(src, dst)
    return resample_poly(x, dst // g, src // g, axis=-1).astype(np.float32)


class Cleaner:
    """One clean-up step by name; __call__(path) -> float32 mono 16 kHz, same length/time as audio.load."""

    def __init__(self, name, threads=4):
        import sherpa_onnx as so
        self.name = name
        if name == "spleeter":
            d = os.path.join(MODELS, "sherpa-onnx-spleeter-2stems-int8")
            cfg = so.OfflineSourceSeparationModelConfig(
                spleeter=so.OfflineSourceSeparationSpleeterModelConfig(
                    vocals=os.path.join(d, "vocals.int8.onnx"), accompaniment=os.path.join(d, "accompaniment.int8.onnx")),
                num_threads=threads)
            self.sep = so.OfflineSourceSeparation(so.OfflineSourceSeparationConfig(model=cfg))
        elif name.startswith("uvr"):
            model = {"uvr": "UVR-MDX-NET-Voc_FT.onnx", "uvr-crowd": "UVR-MDX-NET_Crowd_HQ_1.onnx"}[name]
            cfg = so.OfflineSourceSeparationModelConfig(
                uvr=so.OfflineSourceSeparationUvrModelConfig(model=os.path.join(MODELS, model)), num_threads=threads)
            self.sep = so.OfflineSourceSeparation(so.OfflineSourceSeparationConfig(model=cfg))
        elif name in ("gtcrn", "dpdfnet"):
            mc = (so.OfflineSpeechDenoiserModelConfig(
                      gtcrn=so.OfflineSpeechDenoiserGtcrnModelConfig(model=os.path.join(MODELS, "gtcrn_simple.onnx")),
                      num_threads=threads) if name == "gtcrn" else
                  so.OfflineSpeechDenoiserModelConfig(
                      dpdfnet=so.OfflineSpeechDenoiserDpdfNetModelConfig(model=os.path.join(MODELS, "dpdfnet4.onnx")),
                      num_threads=threads))
            self.den = so.OfflineSpeechDenoiser(so.OfflineSpeechDenoiserConfig(model=mc))
        else:
            raise ValueError(name)

    def separate(self, stereo, rate=SEP_RATE):
        """stereo [2, n] at rate -> vocals mono 16 kHz. Stem 0 = vocals (checked on recordings)."""
        out = self.sep.process(rate, np.ascontiguousarray(stereo, dtype=np.float32))
        voc = np.asarray(out.stems[0].data, dtype=np.float32).mean(axis=0)
        return resample(voc, out.sample_rate, SAMPLE_RATE)

    def denoise(self, mono16):
        out = self.den.run(mono16, SAMPLE_RATE)
        y = np.asarray(out.samples, dtype=np.float32)
        return y if out.sample_rate == SAMPLE_RATE else resample(y, out.sample_rate, SAMPLE_RATE)

    def __call__(self, path=None, stereo=None, mono16=None):
        if hasattr(self, "sep"):
            if stereo is None:
                stereo = load_stereo(path) if mono16 is None else np.stack([resample(mono16, SAMPLE_RATE, SEP_RATE)] * 2)
            return self.separate(stereo)
        if mono16 is None:
            from . import audio
            mono16 = audio.load(path)
        return self.denoise(mono16)


def fit_length(x, n):
    """Separator/denoiser output padded or cut to the original sample count (time stays aligned)."""
    return x[:n] if len(x) >= n else np.concatenate([x, np.zeros(n - len(x), np.float32)])


class Chain:
    """'voice' (default) or e.g. 'spleeter+level' -> callable mono16 wave -> cleaned mono16 wave (same length).
    '' / 'none' = unchanged."""

    def __init__(self, spec=VOICE, threads=4):
        spec = PRESETS.get(spec, spec)
        self.steps = [s for s in spec.split("+") if s]
        self.cleaners = {s: Cleaner(s, threads) for s in self.steps if s not in ("level", "dereverb")}

    def __call__(self, wave, path=None):
        n = len(wave)
        for k, step in enumerate(self.steps):
            if step == "level":
                wave, _ = normalize_level(wave)
            elif step == "dereverb":
                wave = fit_length(dereverb(wave), n)
            elif k == 0 and path is not None and hasattr(self.cleaners[step], "sep"):
                wave = fit_length(self.cleaners[step](path=path), n)  # first step: separator gets the real stereo
            else:
                wave = fit_length(self.cleaners[step](mono16=wave), n)
        return wave


def write_wav(path, wave, rate=SAMPLE_RATE):
    import wave as wv
    pcm = (np.clip(wave, -1, 1) * 32767).astype("<i2")
    with wv.open(path, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes(pcm.tobytes())
