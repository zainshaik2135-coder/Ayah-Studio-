"""Compare matcher cost sets on the test set + repeat clips (model run once per clip, cached in memory).

    python Tools/aligner/v3/tune_costs.py <repeat clips dir>

Per cost set: mean |ayah start/end error| on the test set, words captioned twice there (false repeats; the
test set has none), and whether each repeat clip shows the restarted words a second time.
"""
import glob
import json
import os
import sys
import tempfile
from collections import Counter

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import align_v3 as A  # noqa: E402
import run_v3  # noqa: E402
from qalign import audio  # noqa: E402

# (INS, JUMP, JUMP_PAUSE, SUB_FAR, DIP_DB); other costs fixed in align_v3
SETS = {"chosen": (2.0, 4.0, 2.0, 1.6, 5.0, 2.0, 4.0)} if os.environ.get("V3_ONE") else {
    "chosen": (2.0, 4.0, 2.0, 1.6, 5.0, 2.0, 4.0),
}
USER = os.path.join(tempfile.gettempdir(), "claude", "s", "719653240153", "scratchpad", "push")
# user's phone videos: (file, from, to, [(label, word (s, a, w), time from, time to, expected count)])
USER_CHECKS = [
    ("10-haqqah-luhaidan.mp4", (69, 28), (69, 34), [("haqqah khudhuu x4", (69, 30, 1), 7, 25, 4),
                                                    ("haqqah faghulluhu x2", (69, 30, 2), 7, 25, 2),
                                                    ("haqqah no early thumma", (69, 31, 1), 7, 29.5, 0)]),
    ("04-furqan-luhaidan.mp3", (25, 23), (25, 29), [("furqan yawaylata x2", (25, 28, 1), 120, 135, 2),
                                                    ("furqan no early laytani", (25, 28, 2), 120, 130.9, 0)]),
    ("09-sajdah-dosari.mp4", (32, 12), (32, 12), [("sajdah farjina x2", (32, 12, 12), 33, 37, 2),
                                                  ("sajdah no early na'mal", (32, 12, 13), 30, 36.9, 0)]),
    ("02-luqman-live.mp4", (31, 33), (31, 33), [("luqman yaghurrannakum x2", (31, 33, 28), 45, 55, 2)]),
    ("12-tahrim.mp4", (66, 8), (66, 8), [("tahrim tubu x2", (66, 8, 4), 0, 20, 2)]),
]


def truth_range(t):
    segs = [s for s in t["segments"] if s["kind"] == "quran"]
    return (segs[0]["surah"], segs[0]["ayah"]), (segs[-1]["surah"], segs[-1]["ayah"]), segs


def main():
    rep_dir = sys.argv[1]
    toks = run_v3.load_tokens()
    model = run_v3.load_model(os.environ.get("V3_MODEL", "v3"))  # V3_MODEL=<path.onnx> scores another model (AYS-2.0)
    ref, quran = A.load_ref(), A.load_quran()
    clips = []
    tdir = os.environ.get("V3_TESTSET", os.path.join(tempfile.gettempdir(), "AyahAligner", "testset"))
    for k, tf in enumerate(sorted(glob.glob(os.path.join(tdir, "*.truth.json")))):
        if os.environ.get("V3_HALF") and k % 2 != int(os.environ["V3_HALF"]):
            continue  # score on every other clip only (habits learned on the other half)
        t = json.load(open(tf, encoding="utf-8"))
        st, en, segs = truth_range(t)
        if en < st:
            continue  # jumps between surahs: not one From/To range
        wav = tf.replace(".truth.json", ".wav")
        clips.append(("test", os.path.basename(wav), wav, st, en, segs))
    for wav in sorted(glob.glob(os.path.join(rep_dir, "repeat*.wav"))):
        clips.append(("repeat", os.path.basename(wav), wav, (66, 8), (66, 8), None))
    if not os.environ.get("V3_NO_USER"):
        for f, st, en, checks in USER_CHECKS:
            if os.path.exists(os.path.join(USER, f)):
                clips.append(("user", f, os.path.join(USER, f), st, en, checks))
    heard, waves = {}, {}
    for kind, name, wav, st, en, segs in clips:
        waves[name] = audio.load(wav)
        cache = os.path.join(tempfile.gettempdir(), "AyahAligner", "v3-heard-cache",
                             f"{name}-h{run_v3.HOLE_SEC}-{os.path.basename(os.environ.get('V3_MODEL', ''))}{os.path.basename(os.environ.get('V3_TAJWEED_ONNX', ''))}{__import__('hashlib').md5(os.path.abspath(wav).encode()).hexdigest()[:10]}-{os.path.getsize(wav)}.json")
        if os.path.exists(cache):
            heard[name] = json.load(open(cache, encoding="utf-8"))
        else:
            heard[name] = run_v3.hear(model, waves[name], toks, holes=os.environ.get("V3_HOLES", "1") == "1")
            os.makedirs(os.path.dirname(cache), exist_ok=True)
            json.dump(heard[name], open(cache, "w", encoding="utf-8"))
        print("heard", name, len(heard[name]), flush=True)
    for label, (ins, jump, jump_pause, sub_far, dip, short, near) in SETS.items():
        A.INS, A.JUMP, A.JUMP_PAUSE, A.SUB_FAR, run_v3.DIP_DB, A.JUMP_SHORT = ins, jump, jump_pause, sub_far, dip, short
        A.JUMP_NEAR = near
        matcher = A.Matcher(toks, A.load_habits())
        errs, dupes, rep, fails, passed, total = [], 0, [], [], 0, 0
        for kind, name, wav, st, en, segs in clips:
            quiet = run_v3.quiet_mask(waves[name])
            hyp = run_v3.merge_held(heard[name], toks, quiet)
            ids, uw, starts, words = A.build_reference(ref, quran, st, en)
            path = matcher.run(np.array([h["id"] for h in hyp]), ids, starts, A.build_reference.flags,
                               run_v3.pause_before(hyp, quiet), A.ayah_starts(uw, words))
            occ = A.occurrences(path, hyp, uw, words, quiet, matcher, ids, A.build_reference.flags)
            if kind == "user" and os.environ.get("V3_DROP"):
                hyp = [h for k, h in enumerate(hyp) if k % int(os.environ["V3_DROP"]) != 3]
                path = matcher.run(np.array([h["id"] for h in hyp]), ids, starts, A.build_reference.flags,
                                   run_v3.pause_before(hyp, quiet), A.ayah_starts(uw, words))
                occ = A.occurrences(path, hyp, uw, words, quiet, matcher, ids, A.build_reference.flags)
            if kind == "user":
                for lab, wkey, t0, t1, want in segs:
                    n = sum(1 for wi, s0, *_ in occ if (words[wi][0], words[wi][1], words[wi][2] + 1) == wkey and t0 <= s0 < t1)
                    total += 1
                    if n == want:
                        passed += 1
                    else:
                        fails.append(f"{lab}:{n}")
                continue
            if kind == "test":
                c = Counter(wi for wi, *_ in occ)
                want = Counter((g["surah"], g["ayah"]) for g in segs)
                expected = sum((n - 1) * len(quran[k]) for k, n in want.items() if n > 1)
                dupes += sum(v - 1 for v in c.values() if v > 1) - expected
                for seg in segs:
                    got = [(s, e) for wi, s, e, _ in occ if words[wi][:2] == (seg["surah"], seg["ayah"])]
                    if got:
                        errs.append(abs(min(g[0] for g in got) - seg["start"]))
                        errs.append(abs(max(g[1] for g in got) - seg["end"]))
                    else:
                        errs.append(30.0)
            else:
                k4 = sum(1 for wi, *_ in occ if words[wi][:3] == (66, 8, 3))
                rep.append(f"{name}:{k4}x")
        print(f"{label:30s} ayah err {np.mean(errs):5.2f}s  extra repeats {dupes:+4d}  {' '.join(rep)}  "
              f"user checks {passed}/{total} {' '.join(fails)}", flush=True)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
