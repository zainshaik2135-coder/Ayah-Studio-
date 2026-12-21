"""Tajweed-v2 (HisnLabs, Apache-2.0) as a drop-in hearing model for the v3 matcher.

    python Tools/aligner/v3/tajweed_v2.py <audio>       # prints what it heard, as v3 tokens

Tajweed-v2 writes the same phonetic script as v3 (quran-transcript alphabet, 42 symbols) one symbol per CTC
unit, 20 ms frames, at most 30 s per call (Whisper encoder). Its symbols are regrouped into v3's token pieces
(greedy longest match, never across a gap) so v3_ref.bin, the matcher and the app's matching code stay as they
are. Long audio is heard in pause-pieces (run_v3.pauses), each padded with 0.4 s of silence like its training
clips. Features = Whisper's 80-bin log-mel (numpy port of faster-whisper's FeatureExtractor, no 30 s padding).
"""
import json
import os
import sys

import numpy as np
import onnxruntime as ort

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
MODEL_DIR = os.path.join(ROOT, "AssetSources", "models", "hisnlabs-tajweed-v2")
SR = 16000
N_FFT, HOP, N_MELS = 400, 160, 80
FRAME_SEC = 0.02
LEAD_SEC = 0.4          # the training clips start and end with silence
MAX_CALL_SEC = 28.0     # Whisper encoder: at most 3000 mel frames (30 s) per call
TOKEN_GAP = 0.3         # two symbols further apart than this never join into one v3 token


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


def log_mel(wave):
    """float32 16 kHz -> [80, frames] Whisper log-mel (frames = len // 160, the last STFT frame dropped)."""
    x = np.pad(wave.astype(np.float32), (N_FFT // 2, N_FFT // 2), mode="reflect")
    n = 1 + (len(x) - N_FFT) // HOP
    frames = np.lib.stride_tricks.as_strided(x, (n, N_FFT), (HOP * x.strides[0], x.strides[0])) * _WIN
    power = (np.abs(np.fft.rfft(frames, axis=-1)) ** 2).astype(np.float32)[:-1]  # [frames, 201]
    spec = np.log10(np.maximum(_MEL @ power.T, 1e-10))
    spec = np.maximum(spec, spec.max() - 8.0)
    return ((spec + 4.0) / 4.0).astype(np.float32)


class TajweedV2:
    name = "tajweed-v2"

    def __init__(self, toks, threads=4, path=None):
        """toks: v3 {id: symbol} (run_v3.load_tokens())."""
        meta = json.load(open(os.path.join(MODEL_DIR, "config.json"), encoding="utf-8"))
        self.phonemes = meta["phonemes"]  # CTC id k (1..42) = phonemes[k-1]; 0 = blank
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        self.s = ort.InferenceSession(path or os.path.join(MODEL_DIR, "onnx", "model-int8.onnx"), so,
                                      providers=["CPUExecutionProvider"])
        self.tok_id = {sym: i for i, sym in toks.items() if sym != "<blank>"}
        self.maxlen = max(len(s) for s in self.tok_id)

    def log_probs(self, wave):
        """One call (<= 28 s) -> [frames, 43] log-probs, frame j covers [j*0.02, (j+1)*0.02) of wave."""
        lead = int(LEAD_SEC * SR)
        x = np.concatenate([np.zeros(lead, np.float32), wave.astype(np.float32), np.zeros(lead, np.float32)])
        mel = log_mel(x)
        mel = mel[:, : min(3000, mel.shape[1] // 2 * 2)]
        lp = self.s.run(None, {"mel": mel[None], "riwaya": np.array([0], np.int64)})[0][0]
        skip = int(round(LEAD_SEC / FRAME_SEC))
        n = int(len(wave) / SR / FRAME_SEC)
        return lp[skip:skip + n]

    def chars(self, wave):
        """Greedy CTC symbols [(symbol, start s, end s, p)] for audio of any length."""
        dur = len(wave) / SR
        if dur <= MAX_CALL_SEC:
            spans = [(0.0, dur, 0.0, dur)]
        else:
            import run_v3
            pad = run_v3.PAD_SEC
            spans = [(max(0.0, a - pad), min(dur, b + pad), a, b) for a, b in run_v3.pauses(wave)]
        out = []
        for x0, x1, keep0, keep1 in spans:
            lp = self.log_probs(wave[int(x0 * SR):int(x1 * SR)])
            best = lp.argmax(1)
            prev = 0
            for f, k in enumerate(best):
                t = x0 + f * FRAME_SEC
                if k != 0 and k != prev and keep0 <= t < keep1:
                    out.append([self.phonemes[k - 1], t, t + FRAME_SEC, float(np.exp(lp[f, k]))])
                elif k != 0 and k == prev and out and keep0 <= t < keep1:
                    out[-1][2] = t + FRAME_SEC
                prev = k
        return out

    def units(self, wave):
        """Heard v3 tokens [{id, ph, start, end, p}]: the symbols regrouped greedily into v3's pieces."""
        cs = self.chars(wave)
        out, i = [], 0
        while i < len(cs):
            for ln in range(min(self.maxlen, len(cs) - i), 0, -1):
                group = cs[i:i + ln]
                if any(group[k + 1][1] - group[k][2] > TOKEN_GAP for k in range(ln - 1)):
                    continue
                sym = "".join(c[0] for c in group)
                if sym in self.tok_id:
                    out.append({"id": self.tok_id[sym], "ph": sym, "start": group[0][1], "end": group[-1][2],
                                "p": float(np.mean([c[3] for c in group]))})
                    i += ln
                    break
            else:
                i += 1  # a symbol v3 has no token for (none expected: same alphabet)
        return out


def main():
    sys.path.insert(0, HERE)
    sys.path.insert(0, os.path.dirname(HERE))
    import run_v3
    from qalign import audio
    toks = run_v3.load_tokens()
    m = TajweedV2(toks)
    w = audio.load(sys.argv[1])
    u = m.units(w)
    print(" ".join(x["ph"] for x in u))
    print(f"{len(u)} units over {len(w) / SR:.1f} s")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
