"""Matcher-only test on cached Nano output (no audio needed). Scores against hetchyy like score2.py."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import nano_chain as nc
from qalign.quran import Quran
W = r"C:\Users\cyber\AppData\Local\Temp\claude\s\067707271235\scratchpad"
q = Quran()
class NoLevel:
    def voiced_until(self, t, limit): return limit
def rng(name):
    import glob
    p = glob.glob(os.path.join(W, "phone", f"alignment-{name}.*json"))[0]
    return json.load(open(p, encoding="utf-8"))["range"]
def run(name):
    a, b = rng(name).split("-")
    s1, a1 = map(int, a.split(":")); s2, a2 = map(int, b.split(":"))
    nano = json.load(open(os.path.join(W, "nano", f"{name}.json"), encoding="utf-8"))
    hyp = [(w[0], int(round(w[1] * 1000)), int(round(w[2] * 1000))) for w in nano["words"]]
    ref = nc.reference(q, s1, a1, s2, a2)
    passes = nc.run(hyp, ref, [0] * len(hyp))
    occ = nc.occurrences(passes, hyp, ref, NoLevel())
    chain = {"words": [{"surah": ref[o["k"]][0], "ayah": ref[o["k"]][1], "word": ref[o["k"]][2],
                        "startMs": o["s"], "endMs": o["e"]} for o in occ]}
    return chain
if __name__ == "__main__":
    out = {}
    for name in sys.argv[1:]:
        c = run(name)
        p = os.path.join(W, "jumptest", f"{name}.{os.environ.get('JUMP','3')}.json")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        json.dump(c, open(p, "w", encoding="utf-8"))
        print(name, "JUMP", os.environ.get("JUMP", "3"), "words", len(c["words"]))
