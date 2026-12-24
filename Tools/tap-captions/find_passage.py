"""Which ayah does a recitation start with? Tajweed-v2 (small, hears sounds) + a search of the whole Quran.

    python Tools/tap-captions/find_passage.py <audio or video> [from seconds]

The heard consonants are aligned (Smith-Waterman) with the consonants of all 114 surahs in one pass; the best place
wins only when it is clearly better than every other place, else no answer (the user picks the surah).
"""
import bisect
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "..", "aligner", "v3"), os.path.join(HERE, "..", "aligner")]
import align_v3  # noqa: E402
import run_v3  # noqa: E402
from tajweed_v2 import SR, TajweedV2  # noqa: E402

LISTEN = (12.0, 20.0, 30.0, 45.0)       # hear this much; a clear answer stops early
MATCH, MISS, GAP, NEAR = 1.0, -0.9, -0.7, 0.2
MIN_SCORE, MIN_LEAD = 10.0, 3.0         # consonants explained, and how many more than the second best place
CONSONANTS = "ءبتثجحخدذرزسشصضطظعغفقكلمنهوي"
SAME = {"ں": "ن", "۾": "م"}
CONFUSED = ["ءعه", "ذدزظض", "سصث", "تطد", "كقغخ", "حهخ", "نم"]
OPENER = "ءعذبللهمنششيطنررجم"
CODE = {c: k for k, c in enumerate(CONSONANTS)}
SCORE = np.full((len(CODE), len(CODE)), MISS, np.float32)
for group in CONFUSED:
    for a in group:
        for b in group:
            SCORE[CODE[a], CODE[b]] = NEAR
np.fill_diagonal(SCORE, MATCH)


def consonants(symbols):
    """[(symbol text, tag)] -> codes, tags. A held letter counts once."""
    codes, tags, last = [], [], None
    for text, tag in symbols:
        for ch in text:
            ch = SAME.get(ch, ch)
            if ch == last:
                continue
            last = ch
            if ch in CODE:
                codes.append(CODE[ch])
                tags.append(tag)
    return np.array(codes, np.int64), tags


def local_align(heard, ref):
    """Best local alignment ending at every reference position: score, heard start, heard end, ref start."""
    n = len(ref)
    h = np.zeros(n + 1, np.float32)
    hs = np.zeros(n + 1, np.int64)
    rs = np.arange(n + 1)
    best = np.zeros(n + 1, np.float32)
    info = np.zeros((3, n + 1), np.int64)
    slope = np.arange(n + 1, dtype=np.float32) * -GAP
    at = np.arange(n + 1)
    for i, c in enumerate(heard):
        diag = h[:-1] + SCORE[c][ref]
        up = h + GAP
        cur, chs, crs = up.copy(), hs.copy(), rs.copy()
        take = diag > cur[1:]
        cur[1:][take] = diag[take]
        chs[1:][take] = hs[:-1][take]
        crs[1:][take] = rs[:-1][take]
        dead = cur <= 0
        cur[dead] = 0
        run = np.maximum.accumulate(cur + slope)          # letters of the text that were not heard
        src = np.maximum.accumulate(np.where(cur + slope >= run, at, 0))
        left = run - slope
        take = left > cur + 1e-4
        cur = np.where(take, left, cur)
        chs = np.where(take, chs[src], chs)
        crs = np.where(take, crs[src], crs)
        dead = cur <= 0
        cur[dead] = 0
        chs[dead] = i + 1
        crs[dead] = at[dead]
        better = cur > best
        best[better] = cur[better]
        info[0][better] = chs[better]
        info[1][better] = i + 1
        info[2][better] = crs[better]
        h, hs, rs = cur, chs, crs
    return best, info


class Finder:
    def __init__(self, threads=4):
        self.toks = run_v3.load_tokens()
        self.model = TajweedV2(self.toks, threads)
        ref = align_v3.load_ref()
        symbols = []
        for (s, a), (_, units, _) in sorted(ref.items()):
            if a == 1 and s not in (1, 9):
                symbols += [(self.toks[t], (s, 0, w)) for t, w, _ in ref[(1, 1)][1]]
            symbols += [(self.toks[t], (s, a, w)) for t, w, g in units if not g & 0x80]
        self.ref, self.tags = consonants(symbols)
        # where each surah (its Bismillah included) starts, and where each word starts
        self.surah_at = {}
        self.word_at = []
        for k, tag in enumerate(self.tags):
            self.surah_at.setdefault(tag[0], k)
            self.word_at.append(self.word_at[-1] if k and self.tags[k - 1] == tag else k)
        self.opener = np.array([CODE[c] for c in OPENER if c in CODE])

    def search(self, heard):
        """heard codes -> dict(score, lead, first heard, start tag, end tag) or None."""
        if len(heard) < 6:
            return None
        best, info = local_align(heard, self.ref)
        e = int(best.argmax())
        i0, i1, j0 = (int(x) for x in info[:, e])
        away = best.copy()
        away[max(0, j0 - 40):e + 60] = 0
        # the tail of the same alignment decays after its end; anything starting inside it is not a rival
        away[(info[2] >= j0 - 5) & (info[2] < e)] = 0
        lead = float(best[e] - away.max())
        # a reciter repeats phrases: what was heard before the best stretch may be an earlier reading nearby
        lo, hi = max(self.surah_at[self.tags[min(j0, len(self.tags) - 1)][0]], j0 - 500), min(len(self.ref), e + 20)
        first, start = i0, j0
        while first >= 5:
            b2, n2 = local_align(heard[:first], self.ref[lo:hi])
            k = int(b2.argmax())
            if b2[k] < 4.5:
                break
            first, start = int(n2[0][k]), lo + int(n2[2][k])
        # only the tail of a word matched: the recitation starts with the word after it
        start = min(start, len(self.tags) - 1)
        stop = start
        while stop < len(self.tags) and self.tags[stop] == self.tags[start]:
            stop += 1
        if start > self.word_at[start] and stop - start < (stop - self.word_at[start]) / 2 and stop < len(self.tags):
            start = stop
        return {"score": float(best[e]), "lead": lead, "first": first, "start": self.tags[start],
                "end": self.tags[e - 1], "best_start": self.tags[j0]}

    def find(self, wave, log=None):
        """wave 16 kHz -> {"ok", surah, ayah, word, opener, time, ...}; ok False = not sure."""
        out = {"ok": False}
        for seconds in LISTEN:
            cut = wave[:int(seconds * SR)]
            chars = self.model.chars(cut)
            codes, times = consonants([(c[0], c[1]) for c in chars])
            r = self.search(codes)
            out = {"ok": False, "listened": round(len(cut) / SR, 1), "heard": "".join(c[0] for c in chars)}
            if r:
                out.update(score=round(r["score"], 1), lead=round(r["lead"], 1))
                s, a, w = r["start"]
                op = ""
                if r["first"] >= 5:
                    b, _ = local_align(codes[:r["first"]], self.opener)
                    if b.max() >= 6:
                        op = "auzubillah"
                if a == 0:
                    op, a, w = (op + " bismillah").strip(), 1, 0
                out.update(surah=s, ayah=a, word=w, opener=op, to=list(r["end"]), time=round(times[min(r["first"], len(times) - 1)], 2))
                out["ok"] = r["score"] >= MIN_SCORE and r["lead"] >= MIN_LEAD
            if out["ok"] or len(cut) == len(wave):
                break
        return out


def load(path, start=0.0, seconds=max(LISTEN)):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-ss", str(start), "-t", str(seconds), "-i", path, "-vn",
                          "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    out = None
    if "--json" in args:  # Unity Editor: python find_passage.py <media> <from s> --json <result file>
        k = args.index("--json")
        out = args[k + 1]
        del args[k:k + 2]
    start = float(args[1]) if len(args) > 1 else 0.0
    r = Finder().find(load(args[0], start))
    if out is None:
        print(r)
    else:
        import json
        with open(out, "w", encoding="utf-8") as f:  # the phone's StartFinder fields: ayah 0 = Bismillah, time = media time
            json.dump({"ok": bool(r["ok"]), "surah": int(r.get("surah", 0)), "ayah": 0 if "bismillah" in r.get("opener", "") else int(r.get("ayah", 0)),
                       "word": int(r.get("word", 0)), "auzubillah": "auzubillah" in r.get("opener", ""),
                       "time": round(start + r.get("time", 0.0), 3)}, f)
