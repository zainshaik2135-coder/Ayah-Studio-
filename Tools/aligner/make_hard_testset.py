"""
Harder copies of the test set (make_testset.py first), same answer keys, for judging clean-up (qalign/clean.py):

  quiet  -30 dB (phone far away; below the model's training gain range of -12..+6 dB)
  echo   big hall: 2.2 s reverb (training saw at most 0.8 s) + slap echoes at 220/440/660 ms
  live   echo + babble-like crowd noise at 5 dB SNR

    python Tools/aligner/make_hard_testset.py [--src <testset>] [--out <dir>]
    python Tools/aligner/evaluate.py --dir <dir>/echo --clean spleeter+level
"""
import argparse
import glob
import os
import shutil
import tempfile
import zlib

import numpy as np
from scipy.signal import oaconvolve, butter, sosfilt

SR = 16000


def hall(rng, rt60=2.2):
    n = int(SR * rt60 * 1.1)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-6.9 * t / rt60) * 0.35
    ir[: int(0.01 * SR)] = 0
    ir[0] = 1.0
    for k, d in enumerate((0.22, 0.44, 0.66)):  # slap echoes off far walls
        ir[int(d * SR)] += 0.55 ** (k + 1)
    return (ir / np.sqrt(np.sum(ir ** 2))).astype(np.float32)


def crowd(n, rng):
    """Babble-ish: band-passed noise with a slow random loudness, like a murmuring crowd."""
    x = rng.standard_normal(n)
    x = sosfilt(butter(4, [250, 3000], "band", fs=SR, output="sos"), x)
    env = np.repeat(rng.uniform(0.4, 1.0, n // 1600 + 1), 1600)[:n]
    env = np.convolve(env, np.ones(800) / 800, mode="same")
    return (x * env).astype(np.float32)


def write(path, wave):
    import wave as wv
    pcm = (np.clip(wave, -1, 1) * 32767).astype("<i2")
    with wv.open(path, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(pcm.tobytes())


def peak_norm(x):
    return (x / (np.abs(x).max() + 1e-9) * 0.89).astype(np.float32)


def main():
    base = os.path.join(tempfile.gettempdir(), "AyahAligner")
    p = argparse.ArgumentParser()
    p.add_argument("--src", default=os.path.join(base, "testset"))
    p.add_argument("--out", default=os.path.join(base, "hard"))
    args = p.parse_args()
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from qalign import audio
    for kind in ("quiet", "echo", "live"):
        os.makedirs(os.path.join(args.out, kind), exist_ok=True)
    for wav in sorted(glob.glob(os.path.join(args.src, "*.wav"))):
        name = os.path.basename(wav)[:-4]
        rng = np.random.default_rng(zlib.crc32(name.encode()))
        x = audio.load(wav)
        echo = peak_norm(oaconvolve(x, hall(rng))[: len(x)])
        noise = crowd(len(x), rng)
        snr = 5.0
        live = echo + noise * np.sqrt(np.mean(echo ** 2) / (np.mean(noise ** 2) * 10 ** (snr / 10)))
        for kind, y in (("quiet", x * 10 ** (-30 / 20)), ("echo", echo), ("live", peak_norm(live))):
            write(os.path.join(args.out, kind, name + ".wav"), y)
            shutil.copy(os.path.join(args.src, name + ".truth.json"), os.path.join(args.out, kind))
        print(name)


if __name__ == "__main__":
    main()
