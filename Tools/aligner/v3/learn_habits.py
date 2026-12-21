"""Learn a hearing model's habits: which letters / short vowels it swaps and which it drops.

    V3_MODEL=tajweed-v2 python Tools/aligner/v3/learn_habits.py [set dir ...] [--write habits.json]

Needs the heard units cached by tune_costs.py (run it first with the same V3_MODEL). For every ayah of every
truth clip, the units heard inside the ayah's true time are lined up with the ayah's expected units (plain edit
distance, no jumps, the matcher's own costs). Counts: expected letter -> heard letter, expected vowel -> heard
vowel (same letter), expected letter -> nothing heard. Prints the habits; --write saves them for
align_v3.Matcher (V3_HABITS=<file>).
"""
import argparse
import glob
import hashlib
import json
import os
import sys
import tempfile
from collections import Counter, defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import align_v3 as A  # noqa: E402
import run_v3  # noqa: E402
from qalign import audio  # noqa: E402

SLACK = 0.15       # heard units this far outside the ayah's true time still belong to it
MIN_COUNT = 3      # a habit needs this many sightings
MIN_RATE = 0.04    # ... and this share of the expected letter's sightings


def cache_path(wav):
    name = os.path.basename(wav)
    return os.path.join(tempfile.gettempdir(), "AyahAligner", "v3-heard-cache",
                        f"{name}-h{run_v3.HOLE_SEC}-{os.path.basename(os.environ.get('V3_MODEL', ''))}"
                        f"{hashlib.md5(os.path.abspath(wav).encode()).hexdigest()[:10]}-{os.path.getsize(wav)}.json")


def edit_pairs(hyp, ref_ids, m):
    """Edit-distance alignment -> [(ref index or None, hyp index or None)]."""
    N, M = len(hyp), len(ref_ids)
    D = np.zeros((N + 1, M + 1), np.float32)
    D[1:, 0] = np.arange(1, N + 1) * A.INS
    D[0, 1:] = np.cumsum(m.del_cost[ref_ids])
    for i in range(1, N + 1):
        h = hyp[i - 1]
        for j in range(1, M + 1):
            D[i, j] = min(D[i - 1, j - 1] + m.cost[h, ref_ids[j - 1]], D[i - 1, j] + A.INS,
                          D[i, j - 1] + m.del_cost[ref_ids[j - 1]])
    out, i, j = [], N, M
    while i or j:
        if i and j and np.isclose(D[i, j], D[i - 1, j - 1] + m.cost[hyp[i - 1], ref_ids[j - 1]]):
            out.append((j - 1, i - 1))
            i, j = i - 1, j - 1
        elif i and np.isclose(D[i, j], D[i - 1, j] + A.INS):
            out.append((None, i - 1))
            i -= 1
        else:
            out.append((j - 1, None))
            j -= 1
    return out[::-1]


def vowel_of(sym):
    mk = A.marks(sym)
    return mk[-1:] if mk else ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sets", nargs="*")
    ap.add_argument("--write")
    ap.add_argument("--half", type=int, choices=(0, 1), help="learn from every other clip only (cross-check)")
    a = ap.parse_args()
    root = os.path.join(tempfile.gettempdir(), "AyahAligner")
    sets = a.sets or [os.path.join(root, s) for s in ("testset", "hard/echo", "hard/live")]
    toks = run_v3.load_tokens()
    m = A.Matcher(toks)
    ref = A.load_ref()
    letters, vowels, dropped, seen, vseen = defaultdict(Counter), defaultdict(Counter), Counter(), Counter(), Counter()
    clips = 0
    for d in sets:
        for k, tf in enumerate(sorted(glob.glob(os.path.join(d, "*.truth.json")))):
            if a.half is not None and k % 2 != a.half:
                continue
            wav = tf.replace(".truth.json", ".wav")
            cp = cache_path(wav)
            if not os.path.exists(cp):
                print("not heard yet (run tune_costs):", wav)
                continue
            clips += 1
            quiet = run_v3.quiet_mask(audio.load(wav))
            heard = run_v3.merge_held(json.load(open(cp, encoding="utf-8")), toks, quiet)
            for seg in json.load(open(tf, encoding="utf-8"))["segments"]:
                if seg["kind"] != "quran" or (seg["surah"], seg["ayah"]) not in ref:
                    continue
                ref_ids = np.array([u[0] for u in ref[(seg["surah"], seg["ayah"])][1]], np.int64)
                hyp = [h["id"] for h in heard if seg["start"] - SLACK <= h["start"] < seg["end"] + SLACK]
                for j, i in edit_pairs(hyp, ref_ids, m):
                    if j is None:
                        continue
                    r = toks[int(ref_ids[j])]
                    rl = A.letter_of(r)
                    seen[rl] += 1
                    if i is None:
                        dropped[rl] += 1
                        continue
                    h = toks[int(hyp[i])]
                    hl = A.letter_of(h)
                    letters[rl][hl] += 1
                    if hl == rl and vowel_of(r):
                        vseen[vowel_of(r)] += 1
                        vowels[vowel_of(r)][vowel_of(h)] += 1
    print(f"{clips} clips")
    swaps = []
    for rl, c in letters.items():
        for hl, n in c.items():
            if hl != rl and n >= MIN_COUNT and n / seen[rl] >= MIN_RATE:
                swaps.append((rl, hl, n, n / seen[rl], A.near_letters(rl, hl)))
    swaps.sort(key=lambda x: -x[3])
    print("letter swaps (expected -> heard, count, rate, already confusable):")
    for rl, hl, n, r, near in swaps:
        print(f"  {rl} -> {hl}  {n:4d}  {r:5.1%}  {'yes' if near else 'NO'}")
    print("short vowel swaps (same letter):")
    vs = []
    for rv, c in vowels.items():
        for hv, n in c.items():
            if hv != rv and n >= MIN_COUNT and n / vseen[rv] >= MIN_RATE:
                vs.append((rv, hv, n, n / vseen[rv]))
                print(f"  {rv or '-'} -> {hv or '-'}  {n:4d}  {n / vseen[rv]:5.1%}")
    print("letters often not heard:")
    drops = []
    for rl, n in sorted(dropped.items(), key=lambda x: -x[1] / seen[x[0]]):
        if n >= MIN_COUNT and n / seen[rl] >= 0.15:
            drops.append((rl, n, n / seen[rl]))
            print(f"  {rl}  {n:4d}/{seen[rl]:4d}  {n / seen[rl]:5.1%}")
    if a.write:
        json.dump({"model": os.environ.get("V3_MODEL", ""), "clips": clips,
                   "swaps": [[rl, hl, round(r, 3)] for rl, hl, n, r, _ in swaps],
                   "vowels": [[rv, hv, round(r, 3)] for rv, hv, n, r in vs],
                   "drops": [[rl, round(r, 3)] for rl, n, r in drops]},
                  open(a.write, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print("wrote", a.write)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
