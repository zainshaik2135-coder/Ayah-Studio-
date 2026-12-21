"""
Build recitations with KNOWN answers from EveryAyah per-ayah recordings (public, everyayah.com).
Reciters are ones quran-asr-tiny never trained on. Each scenario concatenates ayah files (with a
short silence) and records where every ayah occurrence starts and ends.

    python Tools/aligner/make_testset.py [--out <dir>]     (default %TEMP%/AyahAligner/testset)

Writes <name>.wav and <name>.truth.json ({"segments": [{"surah","ayah","start","end","kind"}]}).
"""
import argparse
import json
import os
import subprocess
import tempfile
import urllib.request

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 16000
GAP = 0.35
RECITERS = ["Hani_Rifai_64kbps", "Ibrahim_Akhdar_32kbps"]

# (name, reciter index, items, noise_snr_db). Item = (surah, ayah) or "basmala" (EveryAyah 001001).
SCENARIOS = [
    ("fatiha_clean", 0, [(1, a) for a in range(1, 8)], None),
    ("ikhlas_repeat_ayah", 1, ["basmala", (112, 1), (112, 2), (112, 2), (112, 3), (112, 4)], None),
    ("falaq_nas_cross_surah", 0, ["basmala", *[(113, a) for a in range(1, 6)], "basmala",
                                  *[(114, a) for a in range(1, 7)]], None),
    ("rahman_refrain_only", 0, [(55, 13)], None),
    ("rahman_with_context", 1, [(55, a) for a in range(10, 17)], None),
    ("mulk_back_two_ayahs", 0, [(67, 1), (67, 2), (67, 3), (67, 2), (67, 3), (67, 4)], None),
    ("baqarah_255_kursi", 1, [(2, 255)], None),
    ("baqarah_282_long", 0, [(2, 282)], None),
    ("fatiha_noisy_10db", 1, [(1, a) for a in range(1, 8)], 10.0),
    ("jump_between_surahs", 0, [(36, 1), (36, 2), (36, 3), (18, 10), (18, 11)], None),
]


def fetch(cache, reciter, s, a):
    os.makedirs(os.path.join(cache, reciter), exist_ok=True)
    path = os.path.join(cache, reciter, f"{s:03d}{a:03d}.mp3")
    if not os.path.exists(path):
        url = f"https://everyayah.com/data/{reciter}/{s:03d}{a:03d}.mp3"
        req = urllib.request.Request(url, headers={"User-Agent": "quran-aligner-test/0.1"})
        with urllib.request.urlopen(req, timeout=60) as r, open(path + ".part", "wb") as f:
            f.write(r.read())
        os.replace(path + ".part", path)
    return path


def decode(path):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR),
                          "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def write_wav(path, wave):
    pcm = (np.clip(wave, -1, 1) * 32767).astype("<i2")
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-",
                    path], input=pcm.tobytes(), check=True)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", default=os.path.join(tempfile.gettempdir(), "AyahAligner", "testset"))
    args = p.parse_args()
    cache = os.path.join(os.path.dirname(args.out), "everyayah-cache")
    os.makedirs(args.out, exist_ok=True)
    rng = np.random.default_rng(7)
    for name, ri, items, snr in SCENARIOS:
        reciter = RECITERS[ri]
        parts, segs, t = [], [], 0.0
        gap = np.zeros(int(GAP * SR), dtype=np.float32)
        for it in items:
            s, a = (1, 1) if it == "basmala" else it
            w = decode(fetch(cache, reciter, s, a))
            parts += [w, gap]
            segs.append({"kind": "basmala" if it == "basmala" else "quran", "surah": 0 if it == "basmala" else s,
                         "ayah": 0 if it == "basmala" else a, "start": round(t, 3),
                         "end": round(t + len(w) / SR, 3)})
            t += (len(w) + len(gap)) / SR
        wave = np.concatenate(parts)
        if snr is not None:
            noise = rng.standard_normal(len(wave)).astype(np.float32)
            sig_p = np.mean(wave ** 2)
            noise *= np.sqrt(sig_p / (10 ** (snr / 10)) / np.mean(noise ** 2))
            wave = wave + noise
        write_wav(os.path.join(args.out, name + ".wav"), wave)
        with open(os.path.join(args.out, name + ".truth.json"), "w", encoding="utf-8") as f:
            json.dump({"reciter": reciter, "noise_snr_db": snr, "segments": segs}, f, indent=1)
        print(f"{name:<24} {t:7.1f} s  {reciter}")
    print("testset in", args.out)


if __name__ == "__main__":
    main()
