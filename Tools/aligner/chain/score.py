"""Score a chain JSON against hetchyy: for each matched word, |start - hetchyy start| of the same Quran location
(nearest occurrence). Reports words matched, median/p90 start error, share within 0.3 s."""
import json, sys, statistics
chain = json.load(open(sys.argv[1], encoding="utf-8"))
het = json.load(open(sys.argv[2], encoding="utf-8"))
hl = {}
for seg in het["segments"]:
    for w in seg["words"]:
        hl.setdefault(w["location"], []).append(w["start"] + seg["time_from"])
errs = []; miss = 0
for w in chain["words"]:
    loc = f'{w["surah"]}:{w["ayah"]}:{w["word"]}'
    if loc not in hl:
        miss += 1; continue
    t = w["startMs"] / 1000
    errs.append(min(abs(t - x) for x in hl[loc]))
n = len(errs)
if n:
    within = sum(e <= 0.3 for e in errs) / n
    print(f"matched {len(chain['words'])} (hetchyy-known {n}, not in hetchyy {miss}) | median {statistics.median(errs):.2f}s p90 {sorted(errs)[int(0.9*(n-1))]:.2f}s within0.3s {within:.0%}")
else:
    print("no comparable words")
