"""
Align a recitation to the Quran.

    python Tools/aligner/align.py recitation.mp3 [--json out.json] [--threads 2] [--clean spleeter+level]

Prints runs (repeats / jumps start a new run) and ayah captions; --json writes everything
(words, phrases, ayahs, unrecognised speech, timing).
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from qalign import audio, clean  # noqa: E402
from qalign.pipeline import Aligner  # noqa: E402


def fmt(t):
    return f"{int(t // 60)}:{t % 60:05.2f}"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("audio")
    p.add_argument("--json")
    p.add_argument("--threads", type=int, default=2)
    p.add_argument("--model", help="acoustic model .onnx (default: the shipped AssetSources/models/quran-asr-tiny)")
    p.add_argument("--clean", default="voice", help="clean-up chain the model hears, e.g. spleeter+level (qalign/clean.py)")
    args = p.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    t0 = time.perf_counter()
    aligner = Aligner(args.model, threads=args.threads) if args.model else Aligner(threads=args.threads)
    load_s = time.perf_counter() - t0
    wave = audio.load(args.audio)
    t1 = time.perf_counter()
    wave = clean.Chain(args.clean)(wave, path=args.audio)
    clean_s = time.perf_counter() - t1
    res = aligner.align_wave(wave)
    res["timing"]["clean_s"] = round(clean_s, 3)
    res["timing"]["total_s"] = round(time.perf_counter() - t1, 3)
    res["timing"]["load_model_and_quran_s"] = round(load_s, 3)
    print(f"audio {fmt(res['duration'])}  |  " + "  ".join(f"{k}={v}" for k, v in res["timing"].items()))
    print(f"cutting: {res['segmentation']}  (quality loudness/model-pauses: {res['segmentation_quality']})")
    print("\nRUNS")
    for r in res["runs"]:
        amb = f"  AMBIGUOUS, also at {', '.join(r['alternatives'][:6])}" if r["ambiguous"] else ""
        print(f"  [{r['run']:>2}] {fmt(r['start'])}-{fmt(r['end'])}  {r['move']:<7} {r['kind']:<8} "
              f"{r['from']} .. {r['to']}  ({r['words']} words){amb}")
    print("\nAYAH CAPTIONS")
    for s in res["ayahs"]:
        flag = "  LOW CONFIDENCE" if s["low_confidence"] else ""
        where = f"{s['surah']}:{s['ayah']} w{s['firstWord']}-{s['lastWord']}" if s["kind"] == "quran" else s["kind"]
        print(f"  {fmt(s['start'])}-{fmt(s['end'])}  {where:<18} conf {s['confidence']:.2f}{flag}")
    if res["unrecognised"]:
        print("\nUNRECOGNISED SPEECH")
        for u in res["unrecognised"]:
            print(f"  {fmt(u['start'])}-{fmt(u['end'])}  heard '{u['heard']}'")
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, indent=1)
        print("\nwrote", args.json)


if __name__ == "__main__":
    main()
