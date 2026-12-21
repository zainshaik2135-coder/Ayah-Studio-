"""Replay the Kotlin WordMatcher on a saved phone run (last-alignment.json nanoWords), against the full Quran text.
Pauses = gaps between Nano words (approximation: the phone's quiet mask is not saved).

    python match_replay.py <last-alignment.json> <surah> <ayah_from> <ayah_to>   (env CONF=0|1 confusion table)
Prints matched pairs (hyp index, written word, Quran word, distance) and the count.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
from qalign.quran import Quran

INS, DEL, SUB, BAD = 1.0, 1.0, 2.0, 0.5
JUMP, JBP, LONG = 0.5, 0.3, 500
RM, RMD = 0.2, 0.35            # restart onto a matching word (WordMatcher.RESTART_MATCH)
DROP_LETTERS = set("ـاٱآۥۦ")
# confusable letter pairs (Nano writes one for the other): substitution costs CONF_COST instead of 1
CONFUSABLE = [("د", "ذ"), ("ه", "ء"), ("خ", "ه"), ("ف", "ظ"), ("ت", "ه")]
CONF_COST = 0.5
CONF = set()
if os.environ.get("CONF", "0") == "1":
    for a, b in CONFUSABLE:
        CONF.add((a, b)); CONF.add((b, a))

def is_mark(c):
    return "\u064b" <= c <= "\u065f" or c == "\u0670" or "\u06d6" <= c <= "\u06ed"

def skel(w):
    return "".join({"أ": "ء", "إ": "ء", "ؤ": "ء", "ئ": "ء", "ى": "ي", "ة": "ه"}.get(c, c)
                   for c in w if not is_mark(c) and c not in DROP_LETTERS and not c.isspace())

def dist(a, b):
    if a == b: return 0.0
    if not a or not b: return 1.0
    prev = [float(k) for k in range(len(b) + 1)]
    for i in range(1, len(a) + 1):
        cur = [float(i)] + [0.0] * len(b)
        for j in range(1, len(b) + 1):
            s = 0.0 if a[i-1] == b[j-1] else (CONF_COST if (a[i-1], b[j-1]) in CONF else 1.0)
            cur[j] = min(prev[j] + 1, cur[j-1] + 1, prev[j-1] + s)
        prev = cur
    return prev[len(b)] / max(len(a), len(b))

def merge_ok(merged, a, b):
    return merged <= 0.2 or merged < min(a, b)

def run(hyp, ref, pauses):
    h = [skel(t) for t, _, _ in hyp]; r = [skel(x[2]) for x in ref]
    nH, m = len(h), len(r)
    INF = float("inf")
    cost = [[INF] * (m + 1) for _ in range(nH + 1)]; bt = [[0] * (m + 1) for _ in range(nH + 1)]
    js = [0] * (nH + 1)
    for j in range(m + 1): cost[0][j] = 0.0
    def relax(i, j, c, code):
        if c < cost[i][j]: cost[i][j] = c; bt[i][j] = code
    for i in range(1, nH + 1):
        for j in range(m + 1):
            relax(i, j, cost[i-1][j] + INS, 2)
            if j >= 1: relax(i, j, cost[i-1][j-1] + SUB * dist(h[i-1], r[j-1]), 1)
            if j >= 1 and i >= 2 and merge_ok(dist(h[i-2]+h[i-1], r[j-1]), dist(h[i-2], r[j-1]), dist(h[i-1], r[j-1])):
                relax(i, j, cost[i-2][j-1] + SUB * dist(h[i-2]+h[i-1], r[j-1]) + 0.1, 5)
            if j >= 2 and merge_ok(dist(h[i-1], r[j-2]+r[j-1]), dist(h[i-1], r[j-2]), dist(h[i-1], r[j-1])):
                relax(i, j, cost[i-1][j-2] + SUB * dist(h[i-1], r[j-2]+r[j-1]) + 0.1, 6)
        src = min(range(m + 1), key=lambda k: (cost[i][k], k)); js[i] = src
        q = pauses[i] if i < nH else 0
        for j in range(m + 1):
            c = JBP if (j <= src and q >= LONG) else JUMP
            if j <= src and i < nH and j < m and dist(h[i], r[j]) <= RMD: c = min(c, RM)
            relax(i, j, cost[i][src] + c, 4)
        for j in range(1, m + 1): relax(i, j, cost[i][j-1] + DEL, 3)
    j = min(range(m + 1), key=lambda k: (cost[nH][k], k)); i = nH; passes = []; cur = []
    while i > 0:
        c = bt[i][j]
        if c == 1: cur.append((i-1, i-1, j-1, j-1, dist(h[i-1], r[j-1]))); i -= 1; j -= 1
        elif c == 5: cur.append((i-2, i-1, j-1, j-1, dist(h[i-2]+h[i-1], r[j-1]))); i -= 2; j -= 1
        elif c == 6: cur.append((i-1, i-1, j-2, j-1, dist(h[i-1], r[j-2]+r[j-1]))); i -= 1; j -= 2
        elif c == 2: i -= 1
        elif c == 3: j -= 1
        elif c == 4:
            if cur: passes.append(cur); cur = []
            j = js[i]
        else: break
    if cur: passes.append(cur)
    for p in passes: p.reverse()
    passes.reverse()
    return passes

def main():
    path, surah, a1, a2 = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
    d = json.load(open(path, encoding="utf-8"))
    hyp = [(x["w"], int(x["start"] * 1000), int(x["end"] * 1000)) for x in d["nanoWords"]]
    q = Quran()
    ref = []
    for a in range(a1, a2 + 1):
        for k, w in enumerate(q.ayah_text.get((surah, a), [])):
            ref.append((surah, a, w, k + 1))
    pauses = [0] + [max(0, hyp[i][1] - hyp[i-1][2]) for i in range(1, len(hyp))]
    passes = run(hyp, ref, pauses)
    n = 0
    for p in passes:
        for h1, h2, r1, r2, dd in p:
            if dd <= BAD:
                n += 1
                print("pair", round(hyp[h1][1] / 1000, 2), hyp[h1][0], "->", ref[r1][2], round(dd, 2))
    print("MATCHED", n)

if __name__ == "__main__":
    main()
