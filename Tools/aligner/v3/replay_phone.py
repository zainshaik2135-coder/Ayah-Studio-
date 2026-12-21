"""Re-run the matcher on what the PHONE heard (aligner app alignment-<file>.json: heard units + quiet before).

    python Tools/aligner/v3/replay_phone.py <alignment-*.json> [--from 40] [--to 60]

No audio and no model: the phone's own heard units go through align_v3's matcher + occurrences, so a matcher
fix can be checked against a phone result exactly. Word ends use the 0.6 s fallback (no level data).
"""
import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import align_v3  # noqa: E402
import run_v3  # noqa: E402


def replay(path):
    d = json.load(open(path, encoding="utf-8"))
    toks = run_v3.load_tokens()
    ids = {v: k for k, v in toks.items()}
    hyp = [{"id": ids[h["ph"]], "start": h["start"], "end": h["end"]} for h in d["heard"]]
    pauses = [h.get("quietBefore", 0.0) for h in d["heard"]]
    if os.environ.get("V3_REPLAY_GHUNNA", "1") == "1":  # phone builds before 0.13 did not merge ghunna
        keep = run_v3.merge_ghunna([dict(h, k=k) for k, h in enumerate(hyp)], toks, pauses)
        pauses = [pauses[h["k"]] for h in keep]
        hyp = keep
    a, b = d["range"].split("-")
    sa, ea = tuple(int(x) for x in a.split(":")), tuple(int(x) for x in b.split(":"))
    ref, quran = align_v3.load_ref(), align_v3.load_quran()
    rids, uw, starts, words = align_v3.build_reference(ref, quran, sa, ea)
    flags = align_v3.build_reference.flags
    m = align_v3.Matcher(toks, align_v3.load_habits())
    p = m.run(np.array([h["id"] for h in hyp]), rids, starts, flags, pauses, align_v3.ayah_starts(uw, words))
    occ = align_v3.occurrences(p, hyp, uw, words, None, m, rids, flags, pauses)
    return d, occ, words


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("json")
    ap.add_argument("--from", dest="t0", type=float, default=0.0)
    ap.add_argument("--to", dest="t1", type=float, default=1e9)
    a = ap.parse_args()
    d, occ, words = replay(a.json)
    for wi, st, en, est in occ:
        if a.t0 <= st <= a.t1:
            s, ay, k, text = words[wi]
            print(f"{st:7.2f}-{en:7.2f} {s}:{ay}:{k + 1:<3} {'~' if est else ' '} {text}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
