"""Whisper 80-bin log-mel, as Tajweed-v2 hears it (same as Tools/aligner/v3/tajweed_v2.py and the app's WhisperMel.kt).

Every clip is heard with LEAD_SEC of silence either side (its training clips started and ended in silence; the
aligner pads the same way). log_mel_np = numpy reference; batch_mel = the same on the GPU for a batch of waves,
with the per-clip "max - 8" floor taken over each clip's own frames only.
"""
import numpy as np
import torch

SR, N_FFT, HOP, N_MELS = 16000, 400, 160, 80
LEAD_SEC = 0.4
MAX_MEL = 3000  # Whisper encoder: 1500 positions after the stride-2 conv


def mel_filters():
    """Slaney mel filterbank [80, 201], as librosa / Whisper."""
    fftfreqs = np.fft.rfftfreq(n=N_FFT, d=1.0 / SR)
    mels = np.linspace(0.0, 45.245640471924965, N_MELS + 2)
    f_sp = 200.0 / 3
    freqs = f_sp * mels
    min_log_hz, min_log_mel, logstep = 1000.0, 1000.0 / f_sp, np.log(6.4) / 27.0
    log_t = mels >= min_log_mel
    freqs[log_t] = min_log_hz * np.exp(logstep * (mels[log_t] - min_log_mel))
    fdiff = np.diff(freqs)
    ramps = freqs.reshape(-1, 1) - fftfreqs.reshape(1, -1)
    lower = -ramps[:-2] / fdiff[:-1, None]
    upper = ramps[2:] / fdiff[1:, None]
    w = np.maximum(0, np.minimum(lower, upper))
    w *= (2.0 / (freqs[2:N_MELS + 2] - freqs[:N_MELS]))[:, None]
    return w.astype(np.float32)


_MEL = mel_filters()
_WIN = np.hanning(N_FFT + 1)[:-1].astype(np.float32)


def pad_lead(wave):
    z = np.zeros(int(LEAD_SEC * SR), np.float32)
    return np.concatenate([z, wave.astype(np.float32), z])


def log_mel_np(wave):
    """float32 16 kHz -> [80, len // 160] (the last STFT frame dropped)."""
    x = np.pad(wave.astype(np.float32), (N_FFT // 2, N_FFT // 2), mode="reflect")
    n = 1 + (len(x) - N_FFT) // HOP
    frames = np.lib.stride_tricks.as_strided(x, (n, N_FFT), (HOP * x.strides[0], x.strides[0])) * _WIN
    power = (np.abs(np.fft.rfft(frames, axis=-1)) ** 2).astype(np.float32)[:-1]
    spec = np.log10(np.maximum(_MEL @ power.T, 1e-10))
    spec = np.maximum(spec, spec.max() - 8.0)
    return ((spec + 4.0) / 4.0).astype(np.float32)


_TORCH = {}


def batch_mel(waves, device):
    """[1-D float tensors] (no lead yet) -> mel [B, 80, T] (T even, <= MAX_MEL), mel lengths [B].
    Padding frames hold each clip's floor value."""
    key = str(device)
    if key not in _TORCH:
        _TORCH[key] = (torch.from_numpy(_MEL).to(device), torch.hann_window(N_FFT, periodic=True, device=device))
    fb, win = _TORCH[key]
    lead = torch.zeros(int(LEAD_SEC * SR), device=device)
    mels, lens = [], []
    for w in waves:
        x = torch.cat([lead, w.to(device).float(), lead])
        st = torch.stft(x, N_FFT, HOP, window=win, center=True, pad_mode="reflect", return_complex=True)
        power = st.abs().pow(2)[:, :-1]
        spec = torch.log10(torch.clamp(fb @ power, min=1e-10))
        spec = torch.maximum(spec, spec.max() - 8.0)
        m = (spec + 4.0) / 4.0
        m = m[:, : min(MAX_MEL, m.shape[1] // 2 * 2)]
        mels.append(m)
        lens.append(m.shape[1])
    T = max(lens)
    out = torch.stack([F_pad(m, T) for m in mels])
    return out, torch.tensor(lens, device=device)


def F_pad(m, T):
    if m.shape[1] == T:
        return m
    return torch.cat([m, m.min().expand(m.shape[0], T - m.shape[1])], dim=1)


def spec_augment(mel, lens, cfg, gen):
    """In place: freq / time masks (filled with the clip's floor)."""
    B, Fq, T = mel.shape
    for b in range(B):
        floor = mel[b].min()
        for _ in range(cfg.freq_masks):
            w = int(torch.randint(0, cfg.freq_mask_max + 1, (1,), generator=gen))
            f0 = int(torch.randint(0, max(1, Fq - w), (1,), generator=gen))
            mel[b, f0:f0 + w, :] = floor
        n = int(lens[b])
        for _ in range(cfg.time_masks):
            w = int(torch.randint(0, cfg.time_mask_max + 1, (1,), generator=gen))
            t0 = int(torch.randint(0, max(1, n - w), (1,), generator=gen))
            mel[b, :, t0:t0 + w] = floor
    return mel
