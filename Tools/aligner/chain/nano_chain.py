"""PC version of the phone's Nano chain (ASR-2.0 app, Nano + clean audio): clean-up -> Cohere Nano words ->
Quran word matching (WordMatcher.kt port) -> word occurrences. MFA letter refinement is NOT here yet.

    python nano_chain.py <wav16k> <out.json> [surah ayah surah ayah]  (default range: whole wav's reference = given range)
"""
import json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, os.path.join(HERE, "..", "cohere"))
import nano_ref
from qalign import audio as qaudio
from qalign.clean import Chain, VOICE
from qalign.quran import Quran

MODEL = r"C:\Users\cyber\OneDrive\Ayah Studio unity\AssetSources\models\cohere-transcribe-2.0-nano"
FRAME_MS = 20
LONG_PAUSE_MS = 500
HOLD_MAX_MS = 8000
PAUSE_DB, DIP_DB, DIP_CONTEXT_FRAMES = 22.0, 5.0, 75
BAD = 0.5
INS, DEL, SUB = 1.0, 1.0, 2.0
JUMP = float(os.environ.get("JUMP", 0.5)); JUMP_BACK_PAUSE = float(os.environ.get("JBP", 0.3)); JUMP_PAUSE_BACK = 2.0

DROP_LETTERS = set("ـاٱآۥۦ")


def is_mark(c):  # every Quranic mark (U+0656/U+0657/U+065E were missing: Nano writes no marks)
    return "ً" <= c <= "ٟ" or c == "ٰ" or "ۖ" <= c <= "ۭ"


def skeleton(w):
    out = []
    for c in w:
        if is_mark(c) or c in DROP_LETTERS or c.isspace():
            continue
        out.append({"أ": "ء", "إ": "ء", "ؤ": "ء", "ئ": "ء", "ى": "ي", "ة": "ه"}.get(c, c))
    return "".join(out)


def merge_ok(merged, a, b):  # a merge must fit better than either part alone (WordMatcher.mergeOk)
    return merged <= 0.2 or merged < min(a, b)


CONFUSABLE = {('د', 'ذ'), ('ذ', 'د'), ('ه', 'ء'), ('ء', 'ه'), ('خ', 'ه'), ('ه', 'خ'), ('ف', 'ظ'), ('ظ', 'ف'), ('ت', 'ه'), ('ه', 'ت')}
CONF_COST = 0.5  # WordMatcher.CONF_COST


def distance(a, b):  # WordMatcher.distance (confusable letters cost CONF_COST)
    if a == b:
        return 0.0
    if not a or not b:
        return 1.0
    prev = [float(k) for k in range(len(b) + 1)]
    for i in range(1, len(a) + 1):
        cur = [float(i)] + [0.0] * len(b)
        for j in range(1, len(b) + 1):
            sub = 0.0 if a[i - 1] == b[j - 1] else (CONF_COST if (a[i - 1], b[j - 1]) in CONFUSABLE else 1.0)
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + sub)
        prev = cur
    return prev[len(b)] / max(len(a), len(b))


class Level:
    """Port of Level.kt: quiet frames (22 dB below the file's p90, or 5 dB below the local 80th pct)."""

    def __init__(self, wave):
        hop = 320  # 20 ms at 16 kHz
        n = len(wave) // hop
        fr = wave[: n * hop].reshape(n, hop).astype(np.float64)
        raw = 10 * np.log10(np.mean(fr * fr, axis=1) + 1e-12)
        db = np.array([raw[max(0, f - 2):min(n, f + 3)].mean() for f in range(n)])
        p90 = np.percentile(db, 90) if n else 0.0
        step = 5
        grid = []
        for g in range((n + step - 1) // step):
            i = g * step
            seg = db[max(0, i - DIP_CONTEXT_FRAMES):min(n, i + DIP_CONTEXT_FRAMES + 1)]
            grid.append(np.percentile(seg, 80) if len(seg) else 0.0)
        self.quiet = np.array([db[f] < p90 - PAUSE_DB or db[f] < grid[f // step] - DIP_DB for f in range(n)], bool)

    def quiet_ms(self, a, b):
        i = max(0, a // FRAME_MS); j = min(len(self.quiet), b // FRAME_MS)
        return int(sum(self.quiet[i:j])) * FRAME_MS if j > i else 0

    def voiced_until(self, t, limit):
        i = max(0, t // FRAME_MS); j = min(len(self.quiet), limit // FRAME_MS)
        while i < j and not self.quiet[i]:
            i += 1
        return max(t, min(limit, i * FRAME_MS))


def reference(quran, s1, a1, s2, a2):
    """Uthmani words of the range, in order: [(surah, ayah, word_no, text)]."""
    out = []
    s, a = s1, a1
    while (s, a) <= (s2, a2):
        for k, w in enumerate(quran.ayah_text.get((s, a), [])):
            out.append((s, a, k + 1, w))
        a += 1
        if (s, a) not in quran.ayah_text:
            s, a = s + 1, 1
            if s > 114:
                break
    return out


NEAR_BACK, NEAR_FWD, JUMP_FAR, BACK_STEP, FWD_STEP = 40, 10, 3.0, 0.02, 0.1  # WordMatcher: far jumps need proof


def run(hyp, ref, pauses):
    """WordMatcher.run: returns passes of (h1, h2, r1, r2, d) matched pairs."""
    h = [skeleton(t) for t, _, _ in hyp]
    r = [skeleton(x[3]) for x in ref]
    nH, m = len(h), len(r)
    if nH == 0 or m == 0:
        return []
    INF = float("inf")
    cost = [[INF] * (m + 1) for _ in range(nH + 1)]
    bt = [[0] * (m + 1) for _ in range(nH + 1)]
    jump_src = [[0] * (m + 1) for _ in range(nH + 1)]
    for j in range(m + 1):
        cost[0][j] = 0.0

    def relax(i, j, c, code):
        if c < cost[i][j]:
            cost[i][j] = c; bt[i][j] = code

    for i in range(1, nH + 1):
        for j in range(m + 1):
            relax(i, j, cost[i - 1][j] + INS, 2)
            if j >= 1:
                relax(i, j, cost[i - 1][j - 1] + SUB * distance(h[i - 1], r[j - 1]), 1)
            if j >= 1 and i >= 2 and merge_ok(distance(h[i - 2] + h[i - 1], r[j - 1]), distance(h[i - 2], r[j - 1]), distance(h[i - 1], r[j - 1])):
                relax(i, j, cost[i - 2][j - 1] + SUB * distance(h[i - 2] + h[i - 1], r[j - 1]) + 0.1, 5)
            if j >= 2 and merge_ok(distance(h[i - 1], r[j - 2] + r[j - 1]), distance(h[i - 1], r[j - 2]), distance(h[i - 1], r[j - 1])):
                relax(i, j, cost[i - 1][j - 2] + SUB * distance(h[i - 1], r[j - 2] + r[j - 1]) + 0.1, 6)
        src = 0
        for j in range(m + 1):
            if cost[i][j] < cost[i][src]:
                src = j
        snap = cost[i][:]
        q = pauses[i] if i < nH else 0
        for j in range(m + 1):
            back = JUMP_BACK_PAUSE if q >= LONG_PAUSE_MS else JUMP
            if i < nH and j < m and distance(h[i], r[j]) <= 0.35: back = min(back, 0.2)  # WordMatcher RESTART_MATCH
            best, frm = snap[src] + JUMP_FAR, src
            for s in range(max(0, j - NEAR_FWD), min(m, j + NEAR_BACK) + 1):
                c = snap[s] + (back + BACK_STEP * (s - j) if j <= s else JUMP + FWD_STEP * (j - s))
                if c < best:
                    best, frm = c, s
            if best < cost[i][j]:
                relax(i, j, best, 4); jump_src[i][j] = frm
        for j in range(1, m + 1):
            relax(i, j, cost[i][j - 1] + DEL, 3)
    j = min(range(m + 1), key=lambda k: (cost[nH][k], k))
    i = nH
    passes, cur = [], []
    while i > 0:
        code = bt[i][j]
        if code == 1:
            cur.append((i - 1, i - 1, j - 1, j - 1, distance(h[i - 1], r[j - 1]))); i -= 1; j -= 1
        elif code == 5:
            cur.append((i - 2, i - 1, j - 1, j - 1, distance(h[i - 2] + h[i - 1], r[j - 1]))); i -= 2; j -= 1
        elif code == 6:
            cur.append((i - 1, i - 1, j - 2, j - 1, distance(h[i - 1], r[j - 2] + r[j - 1]))); i -= 1; j -= 2
        elif code == 2:
            i -= 1
        elif code == 3:
            j -= 1
        elif code == 4:
            if cur:
                passes.append(cur); cur = []
            j = jump_src[i][j]
        else:
            break
    if cur:
        passes.append(cur)
    for p in passes:
        p.reverse()
    passes.reverse()
    return passes


def occurrences(passes, hyp, ref, level):
    out = []
    starts = [min(hyp[p[0]][1] for p in ps if p[4] <= BAD) for ps in passes if any(p[4] <= BAD for p in ps)]
    for ps0 in passes:
        ps = [p for p in ps0 if p[4] <= BAD]
        if not ps:
            continue
        times = {}
        for h1, h2, r1, r2, d in ps:
            a = hyp[h1][1]; b = hyp[h2][2]
            if r1 == r2:
                times[r1] = (a, b)
            else:
                l1 = max(1, len(skeleton(ref[r1][3]))); l2 = max(1, len(skeleton(ref[r2][3])))
                mid = a + (b - a) * l1 // (l1 + l2)
                times[r1] = (a, mid); times[r2] = (mid, b)
        lo, hi = min(times), max(times)
        row = []
        for k in range(lo, hi + 1):
            if k in times:
                row.append({"k": k, "s": times[k][0], "e": times[k][1], "est": False})
            else:
                row.append({"k": k, "s": -1, "e": -1, "est": True})
        for x in range(len(row)):
            if row[x]["s"] < 0:
                prev_end = row[x - 1]["e"]
                nxt = next(y["s"] for y in row[x + 1:] if y["s"] >= 0)
                row[x]["s"] = prev_end; row[x]["e"] = max(prev_end, nxt)
        for x in range(len(row)):
            limit = row[x + 1]["s"] if x + 1 < len(row) else min([row[x]["e"] + HOLD_MAX_MS] + [t for t in starts if t >= row[x]["e"]])
            row[x]["e"] = max(row[x]["e"], level.voiced_until(row[x]["e"], limit))
        out.extend(row)
    out.sort(key=lambda o: o["s"])
    return out


def relisten(nano, wave, level, hyp):
    """NanoModel.relisten: hear voiced gaps again (audio ending at the gap's end); keep only words also written nearby."""
    found = []
    for i in range(len(hyp) - 1):
        a, b = hyp[i][2], hyp[i + 1][1]
        if b - a - level.quiet_ms(a, b) < 2500:
            continue
        c = [j for j in range(i + 1) if a - 10000 <= hyp[j][1] <= a - 3000]
        j = max(c, key=lambda j: hyp[j][1] - (hyp[j - 1][2] if j else 0)) if c else max(0, i - 1)
        s = max(0, hyp[j][1] - 150)
        near = [skeleton(x[0]) for x in hyp[max(0, i - 7):i + 9]]
        for t, x, y in nano.piece(wave[s * 16:(b - 50) * 16])[1]:
            x, y, k = int(x * 1000) + s, int(y * 1000) + s, skeleton(t)
            if x < a + 400 and distance(k, skeleton(hyp[i][0])) <= 0.2:
                continue  # still holding the same word
            if a - 100 <= x < b - 300 and len(k) >= 2 and min(distance(k, n) for n in near) <= 0.2:
                found.append((t, x, y))
    return sorted(hyp + found, key=lambda w: w[1])


def main():
    wav, out_path = sys.argv[1], sys.argv[2]
    s1, a1, s2, a2 = (int(v) for v in sys.argv[3:7])
    quran = Quran()
    wave = qaudio.load(wav)
    preset = os.environ.get("CLEAN", "voice")
    cleaned = wave if preset == "none" else Chain(preset)(wave)
    nano = nano_ref.Nano(MODEL, "encoder.w8b32.onnx", "decoder.w4b32.onnx")
    res = nano.transcribe(cleaned)
    hyp = [(w[0], int(round(w[1] * 1000)), int(round(w[2] * 1000))) for w in res["words"]]
    ref = reference(quran, s1, a1, s2, a2)
    level = Level(cleaned)
    hyp = relisten(nano, cleaned, level, hyp)
    pauses = [0] + [level.quiet_ms(hyp[i - 1][2], hyp[i][1]) for i in range(1, len(hyp))]
    passes = run(hyp, ref, pauses)
    occ = occurrences(passes, hyp, ref, level)
    result = {
        "range": f"{s1}:{a1}-{s2}:{a2}", "clean": True, "mfa": False, "nanoText": res["text"],
        "nanoWords": [{"text": t, "startMs": s, "endMs": e} for t, s, e in hyp],
        "words": [{"surah": ref[o["k"]][0], "ayah": ref[o["k"]][1], "word": ref[o["k"]][2], "text": ref[o["k"]][3],
                   "startMs": o["s"], "endMs": o["e"], "estimated": o["est"]} for o in occ],
    }
    json.dump(result, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{os.path.basename(wav)}: {len(hyp)} Nano words, {len(ref)} reference words, {len(result['words'])} matched, passes {len(passes)}")


if __name__ == "__main__":
    main()
