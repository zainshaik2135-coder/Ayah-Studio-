"""
Run the aligner on every test recitation (make_testset.py) and score it against the known answer.

    python Tools/aligner/evaluate.py [--dir <testset>] [--threads 2]

Per recitation:
  ayahs    predicted ayah sequence (repeats included) vs truth, as matched / truth count
  extra    predicted ayah captions that are not in the truth
  start/end  how far each caption edge is inside its truth span (truth = the ayah FILE, which
           includes the reciter's leading/trailing silence, so small positive values are right;
           negative = caption spills outside the ayah)
  ambiguous / low   flags raised
"""
import argparse
import difflib
import glob
import json
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from qalign import audio, clean  # noqa: E402
from qalign.pipeline import Aligner  # noqa: E402


def label(s):
    return "basmala" if s["kind"] == "basmala" else ("istiadha" if s["kind"] == "istiadha"
                                                    else f"{s['surah']}:{s['ayah']}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--dir", default=os.path.join(tempfile.gettempdir(), "AyahAligner", "testset"))
    p.add_argument("--threads", type=int, default=2)
    p.add_argument("--model", help="acoustic model .onnx (default: the shipped AssetSources/models/quran-asr-tiny)")
    p.add_argument("--clean", default="voice", help="clean-up chain before the model, e.g. level, spleeter+level (qalign/clean.py)")
    args = p.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    aligner = Aligner(args.model, threads=args.threads) if args.model else Aligner(threads=args.threads)
    chain = clean.Chain(args.clean)
    tot = {"truth": 0, "hit": 0, "extra": 0, "audio": 0.0, "proc": 0.0, "edge_out": 0, "edges": 0}
    print(f"{'recitation':<24}{'ayahs':>8}{'extra':>6}{'start in':>18}{'end in':>18}{'amb':>5}{'low':>5}{'x realtime':>11}")
    for truth_path in sorted(glob.glob(os.path.join(args.dir, "*.truth.json"))):
        name = os.path.basename(truth_path)[: -len(".truth.json")]
        truth = json.load(open(truth_path, encoding="utf-8"))["segments"]
        wave = audio.load(os.path.join(args.dir, name + ".wav"))
        t0 = time.perf_counter()
        wave = chain(wave)
        res = aligner.align_wave(wave)
        proc = time.perf_counter() - t0
        pred = [s for s in res["ayahs"] if s["kind"] != "tasdiq"]
        # one caption per ayah occurrence: merge consecutive same-ayah pieces of one run
        a, b = [label(s) for s in truth], [label(s) for s in pred]
        sm = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
        hit, starts, ends = 0, [], []
        for blk in sm.get_matching_blocks():
            for k in range(blk.size):
                t, pr = truth[blk.a + k], pred[blk.b + k]
                hit += 1
                starts.append(pr["start"] - t["start"])
                ends.append(t["end"] - pr["end"])
        extra = len(pred) - hit
        out = sum(1 for v in starts + ends if v < -0.25)
        amb = sum(1 for r in res["runs"] if r["ambiguous"])
        low = sum(1 for s in pred if s["low_confidence"])
        fmt = lambda v: f"{min(v):+.2f}..{max(v):+.2f}" if v else "-"  # noqa: E731
        print(f"{name:<24}{hit:>4}/{len(truth):<3}{extra:>6}{fmt(starts):>18}{fmt(ends):>18}{amb:>5}{low:>5}"
              f"{res['duration'] / proc:>10.0f}x")
        if hit < len(truth) or extra:
            print(f"    truth: {' '.join(a)}\n    got:   {' '.join(b)}")
        tot["truth"] += len(truth)
        tot["hit"] += hit
        tot["extra"] += extra
        tot["audio"] += res["duration"]
        tot["proc"] += proc
        tot["edge_out"] += out
        tot["edges"] += len(starts) + len(ends)
    print(f"\nTOTAL ayah occurrences found {tot['hit']}/{tot['truth']}, extra {tot['extra']}, "
          f"edges spilling >0.25 s outside {tot['edge_out']}/{tot['edges']}, "
          f"{tot['audio']:.0f} s audio in {tot['proc']:.1f} s ({tot['audio'] / tot['proc']:.0f}x realtime, "
          f"{args.threads} threads, clean-up {args.clean or 'none'} included)")


if __name__ == "__main__":
    main()
