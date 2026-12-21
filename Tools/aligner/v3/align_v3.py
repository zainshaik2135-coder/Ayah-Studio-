"""Word timings from V3: greedy sound units matched to the expected units of an ayah range.

    python Tools/aligner/v3/align_v3.py <audio> <from S:A> <to S:A> [--truth file.truth.json]

Matcher: dynamic programming over (heard unit, expected unit) with substitution / insertion / deletion and a
jump to any word start (a repeat, a skip, a restart) for a fixed price. The path gives every pass over a word
its first and last heard unit: one caption per recited occurrence. Bismillah (1:1 units) is expected before
each surah other than 1 and 9. The Kotlin port in the aligner app follows this file line for line.
"""
import argparse
import json
import os
import struct
import sys
import unicodedata

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import run_v3  # noqa: E402
from qalign import audio  # noqa: E402

REF = os.path.join(HERE, "..", "..", "v3-aligner-app", "app", "src", "main", "assets", "v3_ref.bin")
QURAN = os.path.join(HERE, "..", "..", "..", "Assets", "AyahStudio", "Quran", "Resources", "quran-uthmani.json")

INS, DEL, DEL_VOWEL, SUB, SUB_NEAR, JUMP = [float(x) for x in os.environ.get("V3_COSTS", "2.0,1.0,0.6,1.0,0.4,4.0").split(",")]
HARAKAT = set("ًٌٍَُِّْ")
VOWEL_UNITS = set("اوۥۦي")


def load_ref(path=REF):
    """{(s, a): (word count, [(token, word, letter)], [[letter-group char lengths] per word])}"""
    b = open(path, "rb").read()
    assert b[:4] == b"AYV4"
    (count,) = struct.unpack_from("<H", b, 4)
    o, ref = 6, {}
    for _ in range(count):
        s, a, nw = struct.unpack_from("<BHH", b, o)
        o += 5
        groups = []
        for _ in range(nw):
            ng = b[o]
            groups.append(list(b[o + 1:o + 1 + ng]))
            o += 1 + ng
        (nu,) = struct.unpack_from("<H", b, o)
        o += 2
        units = [struct.unpack_from("<BHB", b, o + 4 * k) for k in range(nu)]
        o += 4 * nu
        ref[(s, a)] = (nw, units, groups)
    return ref


SUB_LEN = float(os.environ.get("V3_SUB_LEN", "0.15"))  # same sound held longer/shorter (madd, ghunna length)
DEL_OPTIONAL, DEL_WASL = 0.05, 0.3
JUMP_PAUSE = float(os.environ.get("V3_JUMP_PAUSE", "2.0"))  # restart right after a stop: reciters stop
# on any word and repeat any word, any number of times
JUMP_SHORT = float(os.environ.get("V3_JUMP_SHORT", "2.0"))  # restart after a short stop (PAUSE_MIN..LONG_PAUSE):
LONG_PAUSE = float(os.environ.get("V3_LONG_PAUSE", "0.5"))  # crowd/hall noise makes short dips too, so after a
NEAR_WORDS = int(os.environ.get("V3_NEAR_WORDS", "3"))      # short stop only a restart this many words back is cheap
JUMP_NEAR = float(os.environ.get("V3_JUMP_NEAR", "4.0"))  # restart of the same word / NEAR_BACK words back with NO
NEAR_BACK = int(os.environ.get("V3_NEAR_BACK", "1"))       # pause: the most common repeat, often with no audible stop
IDGHAM_RELEASE = 0.12  # idgham ghunna on the NEXT word's doubled letter (وووَ): the held nasal is the previous
# word's nun; the next word starts only this long before the merged sound ends (phone: عَن وَلَدِهِۦ)
HOLD_MAX = 8.0  # a word's time runs on while the voice keeps sounding (madd), at most this long  # stop/start-only sounds; read-on-only sounds
OPTIONAL, WASL = 0x80, 0x40


def marks(sym):
    return "".join(ch for ch in sym if ch in HARAKAT)


def base(sym):
    """Letter skeleton of a unit: harakat dropped, repeats collapsed (اااا -> ا)."""
    out = ""
    for ch in sym:
        if ch in HARAKAT:
            continue
        if not out or out[-1] != ch:
            out += ch
    return out


# letters a recogniser confuses (similar place/manner); swapping them costs SUB_NEAR, other letters SUB
CONFUSABLE = ["دذضظز", "ذزظ", "سصثز", "تط", "قكغخ", "هحخ", "ءعا", "بم", "نں۾م", "لر", "ضل", "سش", "وۥ", "يۦ"]  # ض is
# a lateral letter: the model hears it as ل/لل (phone: يُضَٰعَفۡ restart heard للَ اا عَ)
SUB_FAR = float(os.environ.get("V3_SUB_FAR", "1.6"))  # truly different sound: drifting through several of
# them into the next word must cost more than a restart (single-word repeats were lost to drift)
REPEAT_MIN = float(os.environ.get("V3_REPEAT_MIN", "0.6"))  # a re-reading of words already shown needs this
# share of its heard sounds matching well (exact/near), else it is noise the matcher fitted (crowd, hall)
EDGE_MIN = float(os.environ.get("V3_EDGE_MIN", "0.5"))  # a word ending a reading needs this share
# of its sounds heard, else it was guessed from what usually follows: dropped. A sound matched only through a
# confusable letter counts EDGE_NEAR (phone: a held ـاارُ re-heard as رُ made a never-said لَا)
EDGE_NEAR = float(os.environ.get("V3_EDGE_NEAR", "0.75"))
EDGE_ALONE = float(os.environ.get("V3_EDGE_ALONE", "0.25"))  # a word the reciter STARTED after a stop is no
# habit guess: kept at this share (phone, Tajweed-v2: خُذُوهُ read alone heard تُ ذ م, dropped; خ is often missed)


def letter_of(sym):
    b = base(sym)
    return b[:1]


def idgham_unit(sym):
    """A word-initial doubled letter carrying a ghunna merged from the previous word (وووَ, ممم, ييي, ننن)."""
    b = "".join(ch for ch in sym if ch not in HARAKAT)
    return len(b) >= 3 and len(set(b)) == 1 and b[0] in "ينمو"


def near_letters(a, b):
    return any(a in g and b in g for g in CONFUSABLE)


HABIT_STRONG = float(os.environ.get("V3_HABIT_STRONG", "0.25"))  # heard as another letter this often: costs
HABIT_WEAK = float(os.environ.get("V3_HABIT_WEAK", "0.08"))      # like the same letter / like a confusable
HABIT_DROP = float(os.environ.get("V3_HABIT_DROP", "0.30"))      # missed this often: skipping it costs DEL_HABIT
DEL_HABIT = float(os.environ.get("V3_DEL_HABIT", "0.6"))


def load_habits(path=None):
    path = path or os.environ.get("V3_HABITS")
    return json.load(open(path, encoding="utf-8")) if path else None


class Matcher:
    def __init__(self, toks, habits=None):
        self.toks = toks
        n = max(toks) + 1
        bases = [base(toks.get(i, "")) for i in range(n)]
        self.cost = np.ones((n, n), np.float32) * SUB
        for i in range(n):
            for j in range(n):
                if i == j:
                    self.cost[i, j] = 0
                elif bases[i] and bases[i] == bases[j]:
                    a, b = toks.get(i, ""), toks.get(j, "")
                    self.cost[i, j] = SUB_LEN if marks(a) == marks(b) else SUB_NEAR
                elif bases[i] and bases[j] and near_letters(letter_of(toks.get(i, "")), letter_of(toks.get(j, ""))):
                    self.cost[i, j] = SUB_NEAR + 0.2
                else:
                    self.cost[i, j] = SUB_FAR
        self.del_cost = np.array([DEL_VOWEL if bases[i] and set(bases[i]) <= VOWEL_UNITS else DEL
                                  for i in range(n)], np.float32)
        if habits:
            self.apply_habits(habits, bases)

    def apply_habits(self, habits, bases):
        """A hearing model's learned habits (learn_from_teacher.py / learn_habits.py): an expected letter or
        long vowel it often hears as another becomes cheap ONE way (cost[heard, expected]), also with a habitual
        short-vowel swap; a letter it often misses costs less to skip."""
        lead = [letter_of(self.toks.get(i, "")) if bases[i] else "" for i in range(len(bases))]
        by_letter = {}
        for i, ch in enumerate(lead):
            if ch:
                by_letter.setdefault(ch, []).append(i)
        tier = lambda rate: SUB_NEAR if rate >= HABIT_STRONG else SUB_NEAR + 0.2 if rate >= HABIT_WEAK else None
        vowel_habit = {(e, h) for e, h, r in habits.get("vowels", []) if r >= HABIT_WEAK}
        last_mark = lambda s: marks(s)[-1:]
        for rl, hl, rate in habits.get("swaps", []):
            c = tier(rate)
            if c is None:
                continue
            for j in by_letter.get(rl, []):      # expected
                for i in by_letter.get(hl, []):  # heard
                    hs, es = self.toks.get(i, ""), self.toks.get(j, "")
                    ok_marks = marks(hs) == marks(es) or (last_mark(es), last_mark(hs)) in vowel_habit
                    self.cost[i, j] = min(self.cost[i, j], c if ok_marks else max(c, SUB_NEAR + 0.2))
        long_v = lambda s: base(s) if len(base(s)) == 1 and base(s) in VOWEL_UNITS and not marks(s) else ""
        for ev, hv, rate in habits.get("madd", []):  # a long vowel heard as another (ـُو heard ـا)
            c = tier(rate)
            if c is None:
                continue
            for j, sj in self.toks.items():
                if long_v(sj) == ev:
                    for i, si in self.toks.items():
                        if long_v(si) == hv:
                            self.cost[i, j] = min(self.cost[i, j], c)
        for rl, rate in habits.get("drops", []):
            if rate >= HABIT_DROP:
                for j in by_letter.get(rl, []):
                    self.del_cost[j] = min(self.del_cost[j], DEL_HABIT)

    def run(self, hyp_ids, ref_ids, word_start, flags=None, pauses=None, ayah_word=None):
        """hyp_ids [N], ref_ids [M], word_start bool [M], flags [M] (OPTIONAL / WASL per unit), ayah_word [M]
        (word number of the first word of each unit's ayah). Returns list of (hyp i, ref j) matched pairs in
        order, with None entries marking a jump."""
        N, M = len(hyp_ids), len(ref_ids)
        bt = np.zeros((N + 1, M + 1), np.uint8)  # 0 start, 1 diag, 2 ins (up), 3 del (left), 4 jump
        jump_src = np.zeros(N + 1, np.int64)
        dcost = self.del_cost[ref_ids].copy()
        widx = np.cumsum(word_start) - 1  # word number of each reference unit
        if flags is not None:
            flags = np.asarray(flags)
            dcost[(flags & WASL) > 0] = np.minimum(dcost[(flags & WASL) > 0], DEL_WASL)
            dcost[(flags & OPTIONAL) > 0] = DEL_OPTIONAL
        ws = np.concatenate([word_start, [False]])
        prev = np.full(M + 1, np.inf, np.float32)
        prev[ws] = 0.0  # start at any word start
        prev[M] = np.inf
        bt[0, ws] = 0
        # deletions within row 0
        for j in range(1, M + 1):
            if prev[j - 1] + dcost[j - 1] < prev[j]:
                prev[j] = prev[j - 1] + dcost[j - 1]
                bt[0, j] = 3
        for i in range(1, N + 1):
            h = hyp_ids[i - 1]
            cur = np.full(M + 1, np.inf, np.float32)
            diag = prev[:-1] + self.cost[h, ref_ids]
            up = prev + INS
            cur[1:] = diag
            bt[i, 1:] = 1
            better = up < cur
            cur[better] = up[better]
            bt[i, better] = 2
            # jump to any word start from the row's best
            jsrc = int(np.argmin(cur))
            q = pauses[i] if pauses is not None and i < N else 0.0  # quiet s between heard sound i-1 and i
            # after a stop a RESTART (back to this or an earlier word) is cheap; skipping ahead never is
            jcost = np.full(M + 1, JUMP, np.float32)
            if q >= LONG_PAUSE:
                jcost[: jsrc + 1] = JUMP_PAUSE
            elif q >= run_v3.PAUSE_MIN:
                back = NEAR_WORDS
                if ayah_word is not None and os.environ.get("V3_AYAH_RESTART", "1") == "1":  # or back to the start of the ayah being read: the usual restart
                    back = max(back, widx[min(jsrc, M - 1)] - ayah_word[min(jsrc, M - 1)])
                lo = np.searchsorted(widx, max(0, widx[min(jsrc, M - 1)] - back))
                jcost[lo: jsrc + 1] = JUMP_SHORT
            lo = np.searchsorted(widx, max(0, widx[min(jsrc, M - 1)] - NEAR_BACK))
            jcost[lo: jsrc + 1] = np.minimum(jcost[lo: jsrc + 1], JUMP_NEAR)
            jumped = cur[jsrc] + jcost
            take = ws & (jumped < cur)
            cur[take] = jumped[take]
            bt[i, take] = 4
            jump_src[i] = jsrc
            # deletions (left to right)
            for j in range(1, M + 1):
                c = cur[j - 1] + dcost[j - 1]
                if c < cur[j]:
                    cur[j] = c
                    bt[i, j] = 3
            prev = cur
        # end anywhere
        j = int(np.argmin(prev))
        i = N
        path = []
        while i > 0 or bt[i, j] == 3:
            b = bt[i, j]
            if b == 1:
                path.append((i - 1, j - 1))
                i, j = i - 1, j - 1
            elif b == 2:
                i -= 1
            elif b == 3:
                j -= 1
            elif b == 4:
                path.append(None)
                j = int(jump_src[i])
            else:
                break
        path.reverse()
        return path


def build_reference(ref, quran, start, end):
    """Expected units from start (S, A) to end (S, A), with Bismillah before each surah start (not 1, 9).
    Returns ref_ids, unit_word (index into words), word_start flags, words [(surah, ayah, word, text)]."""
    ids, uw, words = [], [], []
    ul, uf, groups = [], [], []
    s, a = start

    def add(rs, ra, key):
        nw, units, g = ref[key]
        base_w = len(words)
        for k in range(nw):
            words.append((rs, ra, k, quran[key][k]))
            groups.append(g[k])
        for tid, wi, gi in units:
            ids.append(tid)
            uw.append(base_w + wi)
            ul.append(gi & 0x3F)
            uf.append(gi & 0xC0)

    while (s, a) <= end:
        if a == 1 and s not in (1, 9):
            add(s, 0, (1, 1))
        add(s, a, (s, a))
        a += 1
        if (s, a) not in ref:
            s, a = s + 1, 1
            if s > 114:
                break
    starts = [k == 0 or uw[k] != uw[k - 1] for k in range(len(uw))]
    build_reference.letters = (ul, groups)
    build_reference.flags = np.array(uf, np.int64)  # per unit letter index, per word letter-group lengths
    return np.array(ids, np.int64), uw, np.array(starts, bool), words


def ayah_starts(uw, words):
    """Per reference unit: word number of the first word of its ayah (Bismillah counts as its own ayah)."""
    first, out = {}, []
    for w in uw:
        key = words[w][:2]
        first.setdefault(key, w)
        out.append(first[key])
    return np.array(out, np.int64)


def occurrences(path, hyp, uw, words, quiet=None, matcher=None, ref_ids=None, flags=None, pauses=None):
    """Path -> one entry per recited occurrence of a word: (word index, start s, end s, estimated).
    With matcher/ref_ids/flags: a word at the end of a reading (pass) with less than EDGE_MIN of its
    sounds heard is dropped: the model and the matcher both lean on what usually follows, and a reciter who
    stops after a word must not see the next one."""
    passes, cur = [], []
    for p in path:
        if p is None:
            if cur:
                passes.append(cur)
            cur = []
        else:
            cur.append(p)
    if cur:
        passes.append(cur)
    passes = shift_repeats(passes, uw, words)
    occ = []
    if pauses is None and quiet is not None:
        pauses = run_v3.pause_before(hyp, quiet)
    if matcher is not None:
        need = {}
        for j, w in enumerate(uw):
            if not flags[j] & OPTIONAL:
                need[w] = need.get(w, 0) + 1
        trimmed, shown = [], set()
        for ps in passes:
            good, edge = {}, {}
            for i, j in ps:
                c = matcher.cost[int(hyp[i]["id"]), int(ref_ids[j])]
                if c <= SUB_NEAR + 0.2:
                    good[uw[j]] = good.get(uw[j], 0) + 1
                    edge[uw[j]] = edge.get(uw[j], 0) + (1 if c <= SUB_NEAR else EDGE_NEAR)
            if ps and shown & {uw[j] for _, j in ps} and sum(good.values()) < REPEAT_MIN * len(ps):
                continue
            ws = sorted({uw[j] for _, j in ps})
            first = {}
            for i, j in ps:
                first.setdefault(uw[j], i)
            ok = lambda w: (edge.get(w, 0) >= EDGE_MIN * max(1, need.get(w, 1))
                            or (pauses is not None and w in first and pauses[first[w]] >= run_v3.PAUSE_MIN
                                and edge.get(w, 0) >= EDGE_ALONE * max(1, need.get(w, 1))))
            while len(ws) > 1 and not ok(ws[-1]):
                ws.pop()  # only the END of a reading: the next word guessed from habit; a restart's first
                # word may be heard weakly (echo) and is kept
            if ws:
                trimmed.append([(i, j) for i, j in ps if ws[0] <= uw[j] <= ws[-1]])
                shown |= set(range(ws[0], ws[-1] + 1))
        passes = trimmed
    starts_all = sorted(hyp[i]["start"] for ps in passes for i, _ in ps)  # only MATCHED sounds end a held
    # word: a stray unmatched madd piece (phone, Tajweed-v2: held تُوبُوٓا۟ heard ۥۥۥۥ then ۦ) cut the caption mid-madd
    for ps in passes:
        spans = {}
        for i, j in ps:
            w = uw[j]
            st, en = hyp[i]["start"], hyp[i]["end"]
            if w in spans:
                spans[w] = (min(spans[w][0], st), max(spans[w][1], en))
            else:
                spans[w] = (st, en)
        if not spans:
            continue
        if ref_ids is not None:
            for i, j in ps:  # idgham ghunna: the held merged sound belongs to the previous word's nun
                w = uw[j]
                if (j > 0 and uw[j - 1] == w - 1 and w - 1 in spans and spans[w][0] == hyp[i]["start"]
                        and idgham_unit(matcher.toks.get(int(ref_ids[j]), ""))):
                    b = max(hyp[i]["start"], hyp[i]["end"] - IDGHAM_RELEASE)
                    spans[w - 1] = (spans[w - 1][0], max(spans[w - 1][1], b))
                    spans[w] = (b, spans[w][1])
        lo, hi = min(spans), max(spans)
        row = []
        for w in range(lo, hi + 1):
            row.append([w, *spans[w], False] if w in spans else [w, None, None, True])
        # words passed but not heard: share the gap between neighbours
        for k, r in enumerate(row):
            if r[1] is None:
                prev_end = row[k - 1][2] if k else None
                nxt = next((x[1] for x in row[k + 1:] if x[1] is not None), prev_end)
                r[1] = prev_end if prev_end is not None else nxt
                r[2] = nxt if nxt is not None else r[1]
        # a word ends where the next one starts (captions hold through pauses inside a pass)
        for k in range(len(row)):
            nxt = row[k + 1][1] if k + 1 < len(row) else row[k][2] + HOLD_MAX
            later = [t for t in starts_all if t >= row[k][2] - 1e-6]  # never past the next heard sound
            if later:
                nxt = min(nxt, max(row[k][2], later[0]))
            if quiet is not None:
                row[k][2] = max(row[k][2], run_v3.voiced_until(quiet, row[k][2], min(nxt, row[k][2] + HOLD_MAX)))
            elif k + 1 < len(row):
                row[k][2] = max(row[k][2], min(nxt, row[k][2] + 0.6))
        occ.extend(tuple(r) for r in row)
    occ.sort(key=lambda r: r[1])
    return occ


def shift_repeats(passes, uw, words):
    """A restart after words whose text also stands just before the restart target is labelled as that
    restart: "A B C | A B C D" with the second C equal to the first one... The matcher ties between reading on
    into the identical next word and then jumping back, and jumping back at once: both cost one jump. The
    words read just before the jump move into the restart (same sounds, same times, only the word lit)."""
    first = {}
    for j, w in enumerate(uw):
        first.setdefault(w, j)
    out = [list(p) for p in passes]
    for k in range(len(out) - 1):
        a, b = out[k], out[k + 1]
        if not a or not b:
            continue
        last, target = uw[a[-1][1]], uw[b[0][1]]
        if target > last:
            continue  # a skip ahead, not a restart
        n = 0
        while (target - 1 - n >= 0 and last - n > target - 1 - n and words[last - n][3] == words[target - 1 - n][3]
               and first.get(last - n + 1, len(uw)) - first[last - n] == first.get(target - n, len(uw)) - first[target - 1 - n]):
            n += 1
        if n == 0:
            continue
        moved = [(i, first[target - 1 - (last - uw[j])] + j - first[uw[j]]) for i, j in a if uw[j] > last - n]
        if len(moved) == len(a):
            continue  # keep the earlier reading: nothing before it to stand alone
        out[k] = [(i, j) for i, j in a if uw[j] <= last - n]
        out[k + 1] = moved + b
    return out


def letter_times(path, hyp, uw, ul, groups, occ):
    """Per occurrence: [(start, end)] per letter group. A letter's time = its heard units; a silent letter
    sits at the boundary between its neighbours (zero length)."""
    passes, cur = [], []
    for p in path:
        if p is None:
            passes.append(cur); cur = []
        else:
            cur.append(p)
    passes.append(cur)
    spans = {}
    for pi, ps in enumerate(passes):
        for i, j in ps:
            key = (pi, uw[j], ul[j])
            st, en = hyp[i]["start"], hyp[i]["end"]
            spans[key] = (min(spans[key][0], st), max(spans[key][1], en)) if key in spans else (st, en)
    out = []
    for wi, st, en, est in occ:
        pis = [pi for (pi, w, _) in spans if w == wi and any(abs(spans[(pi, w, g)][0] - st) < 1e-6 or
                                                            spans[(pi, w, g)][0] >= st - 1e-6 for g in range(len(groups[wi])) if (pi, w, g) in spans)]
        pi = min(pis, key=lambda p: abs(min(v[0] for (q, w, g), v in spans.items() if q == p and w == wi) - st)) if pis else None
        lt = [spans.get((pi, wi, g)) for g in range(len(groups[wi]))]
        # fill silent letters, keep order
        prev = st
        for g in range(len(lt)):
            if lt[g] is None:
                nxt = next((x[0] for x in lt[g + 1:] if x is not None), en)
                lt[g] = (prev, prev if nxt >= prev else prev)
            prev = max(prev, lt[g][1])
        out.append(lt)
    return out


def load_quran():
    q = json.load(open(QURAN, encoding="utf-8"))
    return {(s["number"], a["ayah"]): a["text"].split() for s in q["surahs"] for a in s["ayahs"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("start")
    ap.add_argument("end")
    ap.add_argument("--truth")
    ap.add_argument("--model", default="v3")
    a = ap.parse_args()
    sa = tuple(int(x) for x in a.start.split(":"))
    ea = tuple(int(x) for x in a.end.split(":"))
    toks = run_v3.load_tokens()
    m = run_v3.load_model(a.model)
    w = audio.load(a.audio)
    hyp = run_v3.hear(m, w, toks, holes=os.environ.get("V3_HOLES", "1") == "1")
    quiet = run_v3.quiet_mask(w)
    hyp = run_v3.merge_held(hyp, toks, quiet)
    ref, quran = load_ref(), load_quran()
    ids, uw, starts, words = build_reference(ref, quran, sa, ea)
    matcher = Matcher(toks, load_habits())
    path = matcher.run(np.array([h["id"] for h in hyp]), ids, starts, build_reference.flags,
                       run_v3.pause_before(hyp, quiet), ayah_starts(uw, words))
    occ = occurrences(path, hyp, uw, words, quiet, matcher, ids, build_reference.flags)
    ul, groups = build_reference.letters
    lts = letter_times(path, hyp, uw, ul, groups, occ)
    for (wi, st, en, est), lt in zip(occ, lts):
        s, ay, k, text = words[wi]
        print(f"{st:7.2f}-{en:7.2f} {s}:{ay}:{k + 1:<3} {'~' if est else ' '} {text}")
        if os.environ.get("V3_LETTERS"):
            pos = 0
            parts = []
            for n, (a0, a1) in zip(groups[wi], lt):
                parts.append(f"{text[pos:pos + n]}[{a0:.2f}-{a1:.2f}]")
                pos += n
            print("              " + " ".join(parts))
    if a.truth:
        truth = json.load(open(a.truth, encoding="utf-8"))
        print("\nayah  truth start/end    aligned start/end")
        for seg in truth["segments"]:
            if seg["kind"] != "quran":
                continue
            got = [(st, en) for wi, st, en, _ in occ if words[wi][0] == seg["surah"] and words[wi][1] == seg["ayah"]]
            if got:
                print(f"{seg['surah']}:{seg['ayah']:<4} {seg['start']:7.2f} {seg['end']:7.2f}    "
                      f"{min(g[0] for g in got):7.2f} {max(g[1] for g in got):7.2f}")
            else:
                print(f"{seg['surah']}:{seg['ayah']:<4} {seg['start']:7.2f} {seg['end']:7.2f}    MISSING")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
