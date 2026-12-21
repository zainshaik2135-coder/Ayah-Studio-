"""Learn a hearing model's habits on REAL recitations, with another model's word timings as the answer key.

    python Tools/aligner/v3/learn_from_teacher.py <media>=<S:A-S:A> ... [--student tajweed-v2] [--teacher v3.1]
                                                  [--write habits.json]

The teacher (ASR-2.0 = v3.1: 9/9 user checks) is aligned by the matcher; for each word it heard well, the
student's units inside the word's time are lined up with the word's expected units. Counts expected -> heard
for: letters (any vowel), vowel marks (same letter), long vowels (madd unit -> madd unit), letters not heard.
Only the counts ship (habits json for align_v3.Matcher, V3_HABITS); the teacher model never does.
Keep the videos the user checks are scored on (tune_costs USER_CHECKS) OUT of the learning set.
"""
import argparse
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
import learn_habits as L  # noqa: E402
import run_v3  # noqa: E402
from qalign import audio  # noqa: E402

TEACHER_GOOD = 0.6   # a teacher word counts as an answer only if this share of its units matched well
MIN_COUNT, MIN_RATE = 4, 0.05
LEAD = float(os.environ.get("TEACH_LEAD", "0.3"))  # the student fires up to this much before the teacher's word start
TAIL = float(os.environ.get("TEACH_TAIL", "0.05"))


def heard(model_name, path, wave, toks, models):
    cache = os.path.join(tempfile.gettempdir(), "AyahAligner", "v3-heard-cache",
                         f"{os.path.basename(path)}-h{run_v3.HOLE_SEC}-{model_name}"
                         f"{hashlib.md5(os.path.abspath(path).encode()).hexdigest()[:10]}-{os.path.getsize(path)}.json")
    if os.path.exists(cache):
        return json.load(open(cache, encoding="utf-8"))
    if model_name not in models:
        models[model_name] = run_v3.load_model(model_name)
    h = run_v3.hear(models[model_name], wave, toks)
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    json.dump(h, open(cache, "w", encoding="utf-8"))
    return h


def vowel_key(sym):
    """Long-vowel unit -> its vowel letter (اااا -> ا, ۥۥ -> ۥ), else ''."""
    b = A.base(sym)
    return b if b and len(b) == 1 and b in A.VOWEL_UNITS and not A.marks(sym) else ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("media", nargs="+")
    ap.add_argument("--student", default="tajweed-v2")
    ap.add_argument("--teacher", default="v3.1")
    ap.add_argument("--write")
    a = ap.parse_args()
    toks = run_v3.load_tokens()
    m = A.Matcher(toks)
    ref, quran = A.load_ref(), A.load_quran()
    models = {}
    letters, vowels, madd, dropped, seen, vseen, mseen = (defaultdict(Counter), defaultdict(Counter),
                                                          defaultdict(Counter), Counter(), Counter(), Counter(),
                                                          Counter())
    words_used = 0
    for item in a.media:
        path, rng = item.rsplit("=", 1)
        s0, s1 = rng.split("-")
        st, en = tuple(int(x) for x in s0.split(":")), tuple(int(x) for x in s1.split(":"))
        wave = audio.load(path)
        quiet = run_v3.quiet_mask(wave)
        teach = run_v3.merge_held(heard(a.teacher, path, wave, toks, models), toks, quiet)
        stud = run_v3.merge_held(heard(a.student, path, wave, toks, models), toks, quiet)
        ids, uw, starts, words = A.build_reference(ref, quran, st, en)
        flags = A.build_reference.flags
        path_t = m.run(np.array([h["id"] for h in teach]), ids, starts, flags, run_v3.pause_before(teach, quiet),
                       A.ayah_starts(uw, words))
        good, total = Counter(), Counter()
        for p in path_t:
            if p is not None:
                i, j = p
                total[uw[j]] += 1
                good[uw[j]] += m.cost[teach[i]["id"], ids[j]] <= A.SUB_NEAR
        occ = A.occurrences(path_t, teach, uw, words, None, m, ids, flags, run_v3.pause_before(teach, quiet))
        units_of = defaultdict(list)
        for j, w in enumerate(uw):
            units_of[w].append(j)
        n = 0
        for wi, ws, we, est in occ:
            if est or total[wi] == 0 or good[wi] < TEACHER_GOOD * len(units_of[wi]):
                continue
            exp = np.array([ids[j] for j in units_of[wi] if not flags[j] & A.OPTIONAL], np.int64)
            hyp = [h["id"] for h in stud if ws - LEAD <= h["start"] < we + TAIL]
            n += 1
            for jj, ii in L.edit_pairs(hyp, exp, m):
                if jj is None:
                    continue
                r = toks[int(exp[jj])]
                rl, rv = A.letter_of(r), vowel_key(r)
                if rv:
                    mseen[rv] += 1
                    if ii is not None and vowel_key(toks[int(hyp[ii])]):
                        madd[rv][vowel_key(toks[int(hyp[ii])])] += 1
                seen[rl] += 1
                if ii is None:
                    dropped[rl] += 1
                    continue
                h = toks[int(hyp[ii])]
                letters[rl][A.letter_of(h)] += 1
                if A.letter_of(h) == rl and L.vowel_of(r):
                    vseen[L.vowel_of(r)] += 1
                    vowels[L.vowel_of(r)][L.vowel_of(h)] += 1
        words_used += n
        print(f"{os.path.basename(path)}: {n} words with a clear answer", flush=True)
    print(f"{words_used} words")

    def table(title, counts, seen_c, skip_same=True):
        rows = []
        for e, c in counts.items():
            for h, k in c.items():
                if (h != e or not skip_same) and k >= MIN_COUNT and k / seen_c[e] >= MIN_RATE:
                    rows.append((e, h, k, k / seen_c[e]))
        rows.sort(key=lambda x: -x[3])
        print(title)
        for e, h, k, r in rows:
            print(f"  {e or '-'} -> {h or '-'}  {k:4d}/{seen_c[e]:<4d} {r:5.1%}"
                  f"{'' if not e or not h or A.near_letters(e, h) else '  (new)'}")
        return rows
    sw = table("letter swaps (expected -> heard):", letters, seen)
    vw = table("short vowel swaps (same letter):", vowels, vseen)
    mw = table("long vowel swaps (madd -> madd):", madd, mseen)
    print("letters often not heard:")
    drops = []
    for rl, k in sorted(dropped.items(), key=lambda x: -x[1] / seen[x[0]]):
        if k >= MIN_COUNT and k / seen[rl] >= 0.15:
            drops.append((rl, k / seen[rl]))
            print(f"  {rl}  {k:4d}/{seen[rl]:4d}  {k / seen[rl]:5.1%}")
    if a.write:
        json.dump({"model": a.student, "teacher": a.teacher, "words": words_used,
                   "swaps": [[e, h, round(r, 3)] for e, h, k, r in sw if e and h],
                   "vowels": [[e, h, round(r, 3)] for e, h, k, r in vw],
                   "madd": [[e, h, round(r, 3)] for e, h, k, r in mw],
                   "drops": [[e, round(r, 3)] for e, r in drops]},
                  open(a.write, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print("wrote", a.write)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
