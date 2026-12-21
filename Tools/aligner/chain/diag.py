import json, sys
name = sys.argv[1]
het = json.load(open(f"{sys.argv[2]}/hetchyy/{name}.json", encoding="utf-8"))
ch = json.load(open(f"{sys.argv[2]}/chain/{name}.voice.json", encoding="utf-8"))
nano = json.load(open(f"{sys.argv[2]}/nano/{name}.json", encoding="utf-8"))
H = sorted(((w["location"], w["start"] + s["time_from"]) for s in het["segments"] for w in s.get("words", [])), key=lambda x: x[1])
C = {(f'{w["surah"]}:{w["ayah"]}:{w["word"]}', round(w["startMs"]/1000,2)) for w in ch["words"]}
seen = {}; out = []
for loc, s in H:
    seen[loc] = seen.get(loc, 0) + 1
    if seen[loc] == 1: continue
    if any(l == loc and abs(t - s) <= 1.5 for l, t in C): continue
    near = [(w[0], w[1]) for w in nano["words"] if abs(w[1] - s) <= 2.5]
    out.append((loc, round(s, 2), near))
for o in out: print(o)
print("missed repeats:", len(out))
