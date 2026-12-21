"""Occurrence-level score against hetchyy. Every hetchyy word occurrence (repeats included) is paired one-to-one
with a chain occurrence of the same Quran location within WIN seconds of its start. Reports:
  recall: hetchyy occurrences the chain found; missed = not found; repeats/first = split by occurrence index
  extra: chain occurrences with no hetchyy partner; timing: median/p90 |start error| of paired words."""
import json, sys, statistics
WIN = 1.5
chain = json.load(open(sys.argv[1], encoding="utf-8"))
het = json.load(open(sys.argv[2], encoding="utf-8"))
H = []
for seg in het["segments"]:
    for w in seg.get("words", []):
        H.append((w["location"], w["start"] + seg["time_from"], w["end"] + seg["time_from"]))
H.sort(key=lambda x: x[1])
C = [(f'{w["surah"]}:{w["ayah"]}:{w["word"]}', w["startMs"] / 1000, w["endMs"] / 1000) for w in chain["words"]]
used = set(); pairs = []; missed = []
seen = {}
for loc, s, e in H:
    seen[loc] = seen.get(loc, 0) + 1
    kind = "first" if seen[loc] == 1 else "repeat"
    best = None
    for i, (cl, cs, ce) in enumerate(C):
        if i in used or cl != loc: continue
        d = abs(cs - s)
        if d <= WIN and (best is None or d < best[0]): best = (d, i)
    if best:
        used.add(best[1]); pairs.append((kind, loc, best[0]))
    else:
        missed.append((kind, loc, round(s, 2)))
extra = [(C[i][0], round(C[i][1], 2)) for i in range(len(C)) if i not in used]
n = len(H)
errs = [p[2] for p in pairs]
def pct(k):
    sub = [p for p in pairs if p[0] == k]; return f"{len(sub)}/{sum(1 for h in H if seen and True)}"
fr = sum(1 for m in missed if m[0] == "first"); rr = sum(1 for m in missed if m[0] == "repeat")
ht_first = len({h[0] for h in H}); ht_rep = n - ht_first
p_first = sum(1 for p in pairs if p[0] == "first"); p_rep = len(pairs) - p_first
med = statistics.median(errs) if errs else float("nan")
p90 = sorted(errs)[int(0.9 * (len(errs) - 1))] if errs else float("nan")
print(f"hetchyy occ {n} (first {ht_first}, repeat {ht_rep}) | found {len(pairs)} = first {p_first}, repeat {p_rep} | "
      f"missed {len(missed)} (first {fr}, repeat {rr}) | extra {len(extra)} | time err median {med:.2f}s p90 {p90:.2f}s")
if "-v" in sys.argv:
    print("  missed:", missed[:12]); print("  extra:", extra[:12])
