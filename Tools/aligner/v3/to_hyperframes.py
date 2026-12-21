"""Our aligner (ASR-2.0 hears, our matcher finds the Quran words) -> a HyperFrames transcript.

    python Tools/aligner/v3/to_hyperframes.py <media> <from S:A> <to S:A> <out.json> [--phrases phrases.json]

out.json = HyperFrames' normalized word array ([{id, text, start, end}], what `hyperframes transcribe` writes), one
entry per recited occurrence (a repeated word appears again), text from the bundled Quran. Each word also carries
surah/ayah/word and its letters' start times (extra keys HyperFrames ignores).
--phrases: caption groups, broken where the reciter pauses (>= PAUSE s), jumps back, or at MAX_WORDS.
"""
import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import align_v3 as A  # noqa: E402
import run_v3  # noqa: E402
from qalign import audio  # noqa: E402

PAUSE = 0.35
MAX_WORDS = 6


def align(media, start, end, model="v3_1"):
    toks = run_v3.load_tokens()
    m = run_v3.load_model(model)
    w = audio.load(media)
    hyp = run_v3.hear(m, w, toks)
    quiet = run_v3.quiet_mask(w)
    hyp = run_v3.merge_held(hyp, toks, quiet)
    ref, quran = A.load_ref(), A.load_quran()
    ids, uw, starts, words = A.build_reference(ref, quran, start, end)
    matcher = A.Matcher(toks)
    path = matcher.run(np.array([h["id"] for h in hyp]), ids, starts, A.build_reference.flags,
                       run_v3.pause_before(hyp, quiet), A.ayah_starts(uw, words))
    occ = A.occurrences(path, hyp, uw, words, quiet, matcher, ids, A.build_reference.flags)
    ul, groups = A.build_reference.letters
    lts = A.letter_times(path, hyp, uw, ul, groups, occ)
    out = []
    for k, ((wi, st, en, est), lt) in enumerate(zip(occ, lts)):
        s, ay, wk, text = words[wi]
        out.append({"id": f"w{k}", "text": text, "start": round(float(st), 3), "end": round(float(en), 3),
                    "surah": s, "ayah": ay, "word": wk + 1, "estimated": bool(est),
                    "letters": [round(float(a), 3) for a, _ in lt]})
    return out


def phrases(words):
    groups, cur = [], []
    for w in words:
        if cur:
            p = cur[-1]
            back = (w["surah"], w["ayah"], w["word"]) <= (p["surah"], p["ayah"], p["word"])
            if w["start"] - p["end"] >= PAUSE or back or len(cur) >= MAX_WORDS or w["ayah"] != p["ayah"]:
                groups.append(cur)
                cur = []
        cur.append(w)
    if cur:
        groups.append(cur)
    return [{"start": g[0]["start"], "end": g[-1]["end"], "words": [w["id"] for w in g]} for g in groups]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("media")
    ap.add_argument("start")
    ap.add_argument("end")
    ap.add_argument("out")
    ap.add_argument("--phrases")
    a = ap.parse_args()
    sa = tuple(int(x) for x in a.start.split(":"))
    ea = tuple(int(x) for x in a.end.split(":"))
    words = align(a.media, sa, ea)
    json.dump(words, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{len(words)} words -> {a.out}")
    if a.phrases:
        ph = phrases(words)
        json.dump(ph, open(a.phrases, "w", encoding="utf-8"), indent=1)
        print(f"{len(ph)} phrases -> {a.phrases}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
