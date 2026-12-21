"""Show every stage for one file: speech pieces, heard words, decoder moves.  python debug_one.py <audio>"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from qalign import acoustic as ac  # noqa: E402
from qalign import audio  # noqa: E402
from qalign.locate import TYPE_NAMES, locate  # noqa: E402
from qalign.quran import Quran  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
wave = audio.load(sys.argv[1])
A = ac.Acoustic()
lp = A.log_probs(wave)
heard = ac.greedy_words(lp, A.pieces)
print("pieces:", " ".join(f"{s / 100:.2f}-{e / 100:.2f}" for s, e in A.pieces))
q = Quran()
steps, cand = locate(q, [h[0] for h in heard])
for st in steps:
    hw = " + ".join(f"{heard[h][0]}@{heard[h][1] * 0.04:.2f}" for h in st.hyp)
    pos = ", ".join(q.describe(g) + " " + q.norm[g] for g in st.positions)
    sk = f"  (recovered {len(st.skipped)})" if st.skipped else ""
    print(f"  {TYPE_NAMES[st.kind]:<7} {hw:<34} -> {pos}  d={st.distance:.2f}{sk}")
