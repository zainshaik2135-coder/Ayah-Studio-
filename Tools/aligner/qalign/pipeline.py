"""
audio -> log-probs -> heard words -> Quran positions (locate) -> runs -> forced alignment -> captions.

A RUN is one uninterrupted stretch of reading. Every repeat, going back, jump or opener starts a new
run, so a repeated word/ayah gets its own timed occurrence (the app allows a word to be captioned
any number of times).
"""
import time
from dataclasses import dataclass, field

import numpy as np
from rapidfuzz.distance import Levenshtein

from . import acoustic as ac
from .ctc import HEARD, blank_or_space, force_align
from .locate import (T_BACK, T_INS, T_JUMP, T_MERGE, T_OPENER, T_REPEAT, T_SKIP, T_SPLIT, T_START, TYPE_NAMES,
                     locate)
from .quran import KIND_NAMES, KIND_QURAN, Quran
from .vad import frame_db

KIND_BY_NAME = {v: k for k, v in KIND_NAMES.items()}

NEW_RUN = {T_START, T_JUMP, T_REPEAT, T_BACK, T_OPENER}
EXTEND = 150           # frames (6 s): a run's alignment window may reach this far into unclaimed audio
                       # (a held madd can hide a word's last letters seconds after the heard part)
PAUSE = 0.30           # seconds of silence that ends a caption phrase
LOW_CONFIDENCE = 0.5   # a word below this is weak
LOW_SEGMENT = 0.6      # a caption whose mean word confidence is below this is flagged
MAX_WEAK_SHARE = 0.25  # ... or whose weak words exceed this share
LEAD = 0.08            # every word: the model fires a little after the sound starts
LEAD_PER_UNHEARD = 0.2 # after a pause: per leading letter the model did not hear
MAX_LEAD = 0.6
PAUSE_BEFORE = 0.2     # a word this far after the previous sound starts "after a pause"
PAUSE_AFTER = 0.3      # a word this far before the next sound may be extended
MAX_TAIL = 5.0         # a held madd at a pause lasts at most this long past the last heard letter (6-count madd at a slow pace)
TAIL_MARGIN = 0.3      # an extended word still ends this long before the next sound
SPLIT_SILENCE = 0.25   # a silence this long inside a word's span ...
FRAGMENT = 0.45        # ... cuts off a piece shorter than this on its far side
FLAT_DB = 8.0          # recording louder/quieter spread below this = no usable loudness
BELOW_WORD_DB = 12.0   # the voice counts as still going while within this of the word's own level
UNRECOGNISED_LETTER_COST = 0.3  # choosing between cuttings: a heard letter left unexplained
REHEAR_BELOW = 0.5     # a word this weak (or recovered, or unrecognised speech) is re-heard on its own
SPLIT_PAUSE_FRAMES = 10  # a re-heard spot is also heard as two halves around a letter-less stretch this long (0.4 s)
REHEAR_DISTANCE = 0.35 # ... and so is a word matched this loosely (a misheard word glued from pieces)
REHEAR_MAX = 8.0       # seconds: a re-hear region (weak spot + its neighbours) longer than this is trimmed ...
REHEAR_KEEP = 2.0      # ... to this much on each side of the weak spot
TAIL_GAP = 0.4         # unrecognised scrap starting this soon after a word ...
TAIL_LETTERS = 4       # ... with at most this many letters, half of them in the word = the word's echoing tail
WEAK_RUN_WORDS = 2     # a run this short ...
WEAK_RUN_MEAN = 0.4    # ... with mean confidence below this is not shown (it becomes unrecognised speech)
STOP_WORDS = 2         # before a go-back, up to this many next words may have been said (and misheard) before the stop
STOP_GAIN = 3.0        # ... kept when the audio fits that much better (path log-probability) with them than without,
STOP_HEARD = 0.25      # ... or when the model fired most of their letters (median letter probability) ...
STOP_LOSS = -10.0      # ... and the fit is at worst this much poorer (a held, unheard last letter costs ~5)


@dataclass
class Item:
    g: int
    hyp: list
    distance: float
    recovered: bool = False


@dataclass
class Run:
    move: int
    items: list = field(default_factory=list)


def build_runs(steps):
    runs, unmatched = [], []
    for st in steps:
        if st.kind == T_INS:
            unmatched.append(st.hyp[0])
            continue
        move = st.entry if st.kind in (T_MERGE, T_SPLIT) else st.kind
        if not runs or move in NEW_RUN:
            runs.append(Run(move))
        run = runs[-1]
        if st.kind == T_SKIP:
            run.items += [Item(g, [], 1.0, recovered=True) for g in st.skipped]
        if st.kind == T_MERGE:
            run.items += [Item(g, st.hyp, st.distance) for g in st.positions]
        else:
            run.items.append(Item(st.positions[0], st.hyp, st.distance))
    return runs, unmatched


def _sec(frame):
    return round(max(0.0, frame * ac.FRAME_SECONDS), 3)


def _occurrences(q, norms):
    """Global start positions where this exact word sequence occurs (Quran only)."""
    from .quran import skeleton
    if len(norms) == 1:
        pool = q.unigrams.get(skeleton(norms[0]), [])
    else:
        pool = q.bigrams.get((skeleton(norms[0]), skeleton(norms[1])), [])
    out = []
    for g in pool:
        if q.kind[g] != KIND_QURAN or g + len(norms) > q.size:
            continue
        if all(q.norm[g + k] == norms[k] and (k == 0 or q.cont[g + k]) for k in range(len(norms))):
            out.append(g)
    return out


def refine_boundaries(words, unrecognised, db):
    """
    The model fires late in a sound: a word's first heard letter comes after the word began (an
    unheard "إِ" of "إِنَّ"), and its last heard letter comes long before a held madd ends. Words
    after a pause start a little earlier (more for each unheard leading letter); words before a
    pause last while the sound stays at the word's own level. Never into a neighbour.
    """
    spans = sorted([("w", i, w["start"], w["end"]) for i, w in enumerate(words)]
                   + [("u", i, u["start"], u["end"]) for i, u in enumerate(unrecognised)], key=lambda x: x[2])
    n10 = len(db)
    floor, loud = (float(np.percentile(db, 8)), float(np.percentile(db, 92))) if n10 else (-80.0, -80.0)
    flat = loud - floor < FLAT_DB  # no usable loudness (steady background): hold until the next word

    def voiced(t, lv):
        if flat:
            return True
        return db[t] > max(lv - BELOW_WORD_DB, floor + 0.35 * (loud - floor))

    def level(a, b):
        lo, hi = int(a * 100), max(int(a * 100) + 1, int(b * 100))
        return float(np.median(db[lo:min(hi, n10)])) if lo < n10 else -80.0

    # A word never spans a silence to grab a short fragment on the other side: forced alignment can
    # hand the next word's first sound to the previous word when both are spelled with the same
    # letter (عَنۡهَآ | إِنَّا). Clear-floor recordings only.
    if not flat and n10:
        quiet = db <= floor + 0.35 * (loud - floor)
        for k, (kind, i, st, en) in enumerate(spans):
            if kind != "w":
                continue
            a, b = int(st * 100), min(n10, int(en * 100))
            best, j = None, a
            while j < b:
                if not quiet[j]:
                    j += 1
                    continue
                r = j
                while r < b and quiet[r]:
                    r += 1
                if r - j >= SPLIT_SILENCE * 100 and (best is None or r - j > best[1] - best[0]):
                    best = (j, r)
                j = r
            if best:
                before, after = best[0] / 100 - st, en - best[1] / 100
                if after <= FRAGMENT and after < before:
                    spans[k] = (kind, i, st, best[0] / 100)
                elif before <= FRAGMENT and before < after:
                    spans[k] = (kind, i, best[1] / 100, en)
                words[i]["start"], words[i]["end"] = spans[k][2], spans[k][3]
        spans.sort(key=lambda x: x[2])

    # starts first (bounded by the original end of whatever came before)
    for k, (kind, i, st, en) in enumerate(spans):
        if kind != "w":
            continue
        w = words[i]
        prev_end = max((sp[3] for sp in spans[:k]), default=0.0)
        lead = LEAD + (LEAD_PER_UNHEARD * w["_lead_unheard"] if st - prev_end >= PAUSE_BEFORE else 0.0)
        new = max(st - min(lead, MAX_LEAD), prev_end + 0.02, 0.0)
        if st - prev_end >= PAUSE_BEFORE and n10 and not flat:
            # Clear noise floor: the word starts where the voice rises out of the pause.
            lv, t = level(st, en), int(st * 100)
            lowest = max(st - MAX_LEAD, prev_end + 0.02, 0.0)
            while t > 0 and (t - 1) / 100 >= lowest and voiced(t - 1, lv):
                t -= 1
            new = max(lowest, t / 100 - 0.02)
        w["start"] = round(min(new, st), 3)
    # then ends, bounded by the (new) start of whatever comes next
    starts = sorted([(words[i]["start"] if kind == "w" else st) for kind, i, st, _ in spans])
    for kind, i, st, en in spans:
        if kind != "w":
            continue
        w = words[i]
        nxt = min((x for x in starts if x > w["start"] + 1e-6), default=None)
        limit = (nxt - TAIL_MARGIN) if nxt is not None else en + MAX_TAIL
        if nxt is not None and nxt - en < PAUSE_AFTER:
            continue
        lv, t = level(w["start"], en), int(en * 100)
        stop = min(limit, en + MAX_TAIL)
        while t < n10 and t / 100 < stop and voiced(t, lv):
            t += 1
        w["end"] = round(max(en, min(t / 100, stop)), 3)
    for w in words:
        w.pop("_lead_unheard", None)


def absorb_tails(words, unrecognised):
    """
    A held last letter echoing in a room is heard as a short scrap right after the word ("لاقر" after
    "النار"). Such a scrap extends the word instead of standing as unrecognised speech that would also
    block the word's tail. Returns the unrecognised spans that remain.
    """
    order = sorted([(w["start"], "w", i) for i, w in enumerate(words)] + [(u["start"], "u", i) for i, u in enumerate(unrecognised)])
    keep = []
    for k, (_, kind, i) in enumerate(order):
        if kind != "u":
            continue
        u = unrecognised[i]
        letters = u["heard"].replace(" ", "")
        prev = next((order[j] for j in range(k - 1, -1, -1)), None)
        if prev and prev[1] == "w" and len(letters) <= TAIL_LETTERS:
            w = words[prev[2]]
            shared = sum(1 for c in letters if c in w["letters"])
            if 0 <= u["start"] - w["end"] <= TAIL_GAP and shared * 2 >= len(letters):
                w["end"] = max(w["end"], u["end"])
                continue
        keep.append(u)
    return keep


def drop_weak_runs(words, runs, unrecognised):
    """A 1-2 word run the model barely heard is more likely noise or echo than a real go-back."""
    if len(runs) < 2:
        return words, runs, unrecognised
    weak = set()
    for r in runs:
        ws = [w for w in words if w["run"] == r["run"]]
        if len(ws) <= WEAK_RUN_WORDS and np.mean([w["confidence"] for w in ws]) < WEAK_RUN_MEAN:
            weak.add(r["run"])
            heard = " ".join(w["heard"] for w in ws if w["heard"])
            if heard:
                unrecognised.append({"start": min(w["start"] for w in ws), "end": max(w["end"] for w in ws), "heard": heard})
    if not weak:
        return words, runs, unrecognised
    unrecognised.sort(key=lambda u: u["start"])
    return [w for w in words if w["run"] not in weak], [r for r in runs if r["run"] not in weak], unrecognised


def weak_regions(res):
    """
    Re-hear regions as output frames (a, b, window_a, window_b): the model hears the window (the weak
    word or unrecognised speech plus its neighbouring words) and only [a, b) is replaced: from the end of
    the previous item to the start of the next, so words that were heard well are never touched.
    """
    items = sorted([(w["start"], w["end"], w["recovered"] or w["confidence"] < REHEAR_BELOW
                     or w.get("distance", 0) >= REHEAR_DISTANCE) for w in res["words"]]
                   + [(u["start"], u["end"], True) for u in res["unrecognised"]])
    regions = []
    for k, (st, en, weak) in enumerate(items):
        if not weak:
            continue
        prev, nxt = (items[k - 1] if k > 0 else None), (items[k + 1] if k + 1 < len(items) else None)
        a = min(st, prev[1]) if prev else max(0.0, st - 1.0)
        b = max(en, nxt[0]) if nxt else en + 1.0
        wa = prev[0] if prev else max(0.0, st - 1.0)
        wb = nxt[1] if nxt else en + 1.0
        if wb - wa > REHEAR_MAX:
            wa, wb = max(wa, st - REHEAR_KEEP), min(wb, en + REHEAR_KEEP)
            a, b = max(a, wa), min(b, wb)
        f = lambda x: int(round(x / ac.FRAME_SECONDS))
        r = (f(a), f(b), f(wa), f(wb))
        if regions and r[0] <= regions[-1][1] + 2:  # cores touch (or nearly): one region, never spliced edge to edge
            p = regions[-1]
            r = (p[0], max(p[1], r[1]), min(p[2], r[2]), max(p[3], r[3]))
            regions[-1] = r
        else:
            regions.append(r)
    return regions


def cut_pieces(pieces, regions):
    """Speech pieces also cut at re-heard region edges, so no word is glued across a splice."""
    cuts = sorted({x * ac.SUB for a, b, *_ in regions for x in (a, b)})
    out = []
    for s, e in pieces:
        inner = [c for c in cuts if s < c < e]
        bounds = [s] + inner + [e]
        out += [(x, y) for x, y in zip(bounds[:-1], bounds[1:]) if y > x]
    return out


def local_quality(res, region):
    """quality() of the words / unrecognised speech whose middle lies in an output-frame region."""
    a, b = region[0] * ac.FRAME_SECONDS, region[1] * ac.FRAME_SECONDS
    inside = lambda x: a <= (x["start"] + x["end"]) / 2 < b
    # a word barely heard is no better than unrecognised speech: mapping noise onto words is not progress
    words = sum(w["confidence"] if w["confidence"] >= LOW_CONFIDENCE / 2 else -UNRECOGNISED_LETTER_COST * len(w["letters"])
                for w in res["words"] if not w["recovered"] and inside(w))
    junk = sum(len(u["heard"].replace(" ", "")) for u in res["unrecognised"] if inside(u))
    return words - UNRECOGNISED_LETTER_COST * junk


def quality(res):
    """How well a result explains the audio: confident matched words, minus unrecognised letters."""
    words = sum(w["confidence"] for w in res["words"] if not w["recovered"])
    junk = sum(len(u["heard"]) for u in res["unrecognised"])
    return words - UNRECOGNISED_LETTER_COST * junk


class Aligner:
    def __init__(self, model_path=ac.DEFAULT_MODEL, quran_path=None, threads=2):
        self.acoustic = ac.Acoustic(model_path, threads)
        self.quran = Quran(quran_path) if quran_path else Quran()

    def align_wave(self, wave):
        """Align with each cutting of the audio; keep the result that explains the audio best."""
        t0 = time.perf_counter()
        options = self.acoustic.segmentations(wave)
        acoustic_s = round(time.perf_counter() - t0, 3)
        results = [self._align(wave, lp, pieces) for pieces, lp in options]
        best = max(range(len(results)), key=lambda k: quality(results[k]))
        res = results[best]
        name = self.acoustic.names[best]
        scores = [round(quality(r), 2) for r in results]
        # Weak spots heard again on their own, through a few windows (how well the model hears a spot
        # depends on what is around it). Per spot the window whose letters best match the Quran words
        # expected there wins; the spot then keeps it only if the spot itself is explained better.
        regions = weak_regions(res)
        kept = []
        if regions:
            pieces, lp = options[best]
            reheard = lp.copy()
            for region in regions:
                core = self._best_hearing(lp, region, res)
                if core is not None:
                    reheard[region[0]:region[1]] = core
            again = self._align(wave, reheard, cut_pieces(pieces, regions))
            kept = [r for r in regions if local_quality(again, r) > local_quality(res, r)]
            if kept:
                mixed = lp.copy()
                for a, b, _, _ in kept:
                    mixed[a:b] = reheard[a:b]
                final = again if len(kept) == len(regions) else self._align(wave, mixed, cut_pieces(pieces, kept))
                scores.append(round(quality(final), 2))
                if quality(final) > quality(res):
                    res, name = final, name + "+reheard"
                else:
                    kept = []
        res["timing"]["acoustic_s"] = acoustic_s
        res["timing"]["total_s"] = round(time.perf_counter() - t0, 3)
        res["segmentation"] = name
        res["segmentation_quality"] = scores
        res["reheard_regions"] = [len(kept), len(regions)]
        return res

    def _best_hearing(self, lp, region, res):
        """The re-heard core [a, b) of a region from the best of a few windows, or None if none beats lp."""
        a, b, wa, wb = region
        q = self.quran
        t0, t1 = wa * ac.FRAME_SECONDS - 1.0, wb * ac.FRAME_SECONDS + 1.0
        near = [w["g"] for w in res["words"] if t0 <= w["start"] <= t1]
        if not near:
            return None
        expected = {q.norm[g] for g in range(max(0, min(near) - 3), min(q.size, max(near) + 4))}

        def match(core):
            score = 0.0
            for letters, *_ in ac.greedy_words(core):
                d = min(Levenshtein.normalized_distance(letters, e) for e in expected)
                score += len(letters) * (1.0 - 2.0 * min(d, 0.75))
            return score

        def heard_core(w0, w1, c0, c1):
            g0, sub = self.acoustic.hear(w0, w1)
            lo, hi = c0 - g0, c1 - g0
            return sub[lo:hi] if lo >= 0 and hi <= sub.shape[0] else None

        options = [heard_core(w0, w1, a, b) for w0, w1 in sorted({(wa, wb), (a, b), (wa, b), (a, wb)})]
        # The model mishears a window that spans a pause (it was trained on single phrases): also hear
        # the two sides of the longest letter-less stretch inside the spot separately.
        letters = np.isin(lp[a:b].argmax(axis=1), [ac.BLANK, ac.WORD], invert=True)
        gap, j = None, 0
        while j < len(letters):
            if letters[j]:
                j += 1
                continue
            k = j
            while k < len(letters) and not letters[k]:
                k += 1
            if j > 0 and k < len(letters) and k - j >= SPLIT_PAUSE_FRAMES and (gap is None or k - j > gap[1] - gap[0]):
                gap = (j, k)
            j = k
        if gap:
            cut = a + (gap[0] + gap[1]) // 2
            left, right = heard_core(wa, cut, a, cut), heard_core(cut, wb, cut, b)
            if left is not None and right is not None:
                options.append(np.concatenate([left, right]))
        best, best_score = None, match(lp[a:b])
        for core in options:
            if core is None:
                continue
            sc = match(core)
            if sc > best_score + 1e-6:
                best, best_score = core, sc
        return best

    def _align(self, wave, lp, pieces):
        q = self.quran
        timing = {}
        heard = ac.greedy_words(lp, pieces)
        t1 = time.perf_counter()
        steps, cand = locate(q, [w[0] for w in heard])
        timing["locate_s"] = round(time.perf_counter() - t1, 3)
        timing["search_positions"] = int(len(cand))
        runs, unmatched = build_runs(steps)
        if getattr(self, "debug", False):
            self.trace = [(TYPE_NAMES[st.kind], TYPE_NAMES[st.entry] if st.entry >= 0 else "",
                           [(heard[h][0], round(heard[h][1] * ac.FRAME_SECONDS, 2)) for h in st.hyp],
                           [q.describe(g) for g in st.positions], round(st.distance, 2)) for st in steps]
        lpm = blank_or_space(lp)
        t2 = time.perf_counter()

        extents = []
        for r in runs:
            frames = [(heard[h][1], heard[h][2]) for it in r.items for h in it.hyp]
            extents.append((min(f[0] for f in frames), max(f[1] for f in frames)) if frames else None)
        # Audio claimed by other runs or by unrecognised speech bounds each run's alignment window.
        claimed = [(ri, e) for ri, e in enumerate(extents) if e] + [(-1, (heard[h][1], heard[h][2])) for h in unmatched]
        words, run_out = [], []
        for ri, r in enumerate(runs):
            lo, hi = extents[ri] if extents[ri] else (0, lp.shape[0])
            prev_hi = max((e[1] for o, e in claimed if o != ri and e[1] <= hi and e[0] < lo), default=0)
            next_lo = min((e[0] for o, e in claimed if o != ri and e[0] >= lo and e[1] > hi), default=lp.shape[0])
            a = max(lo - EXTEND, prev_hi if prev_hi <= lo else (lo + prev_hi) // 2, 0)
            b = min(hi + EXTEND, next_lo if next_lo >= hi else (hi + next_lo) // 2, lp.shape[0])
            norms = [q.norm[it.g] for it in r.items]
            fa = force_align(lpm[a:b], norms)
            run_words = []
            for k, it in enumerate(r.items):
                if fa is not None:
                    f0, f1, letter_p = fa[k]
                    f0, f1 = f0 + a, f1 + a
                    post = float(np.median(letter_p))  # one unspoken rasm letter must not sink the word
                    lead_unheard = int(np.argmax(letter_p >= HEARD)) if (letter_p >= HEARD).any() else 0
                else:  # region too short for the letters: keep greedy times
                    hs = it.hyp or (r.items[k - 1].hyp if k > 0 else [])
                    f0 = min(heard[h][1] for h in hs) if hs else a
                    f1 = max(heard[h][2] for h in hs) if hs else b
                    post = float(np.mean([heard[h][3] for h in hs])) if hs else 0.0
                    lead_unheard = 0
                sim = 0.5 if it.recovered else 1.0 - 0.5 * it.distance
                conf = round(post * sim, 3)
                g = it.g
                kind = int(q.kind[g])
                w = {"run": ri, "kind": KIND_NAMES[kind], "surah": int(q.surah[g]), "ayah": int(q.ayah[g]),
                     "word": int(q.word[g]), "text": q.text(g), "letters": q.norm[g], "start": _sec(f0), "end": _sec(f1),
                     "confidence": conf, "heard": " ".join(heard[h][0] for h in it.hyp),
                     "recovered": it.recovered, "low_confidence": conf < LOW_CONFIDENCE, "g": g,
                     "distance": round(float(it.distance), 3),
                     "_lead_unheard": lead_unheard}
                run_words.append(w)
            words += run_words
            occ = _occurrences(q, norms) if run_words[0]["kind"] == "quran" else []
            run_out.append({"run": ri, "move": TYPE_NAMES[r.move], "kind": run_words[0]["kind"],
                            "from": q.describe(r.items[0].g), "to": q.describe(r.items[-1].g),
                            "start": run_words[0]["start"], "end": run_words[-1]["end"], "words": len(run_words),
                            "occurrences": len(occ),
                            "alternatives": [q.describe(g) for g in occ if g != r.items[0].g][:12]})
        # A run is ambiguous when its exact words occur elsewhere too and nothing else in the
        # recording comes from the same surah to settle it.
        for ro in run_out:
            others = {w["surah"] for w in words if w["run"] != ro["run"] and w["kind"] == "quran"}
            first = next(w for w in words if w["run"] == ro["run"])
            ro["ambiguous"] = ro["occurrences"] > 1 and first["surah"] not in others
        unrecognised = [{"start": _sec(heard[h][1]), "end": _sec(heard[h][2]), "heard": heard[h][0]} for h in unmatched]
        words = self._recover_stop_words(words, runs, run_out, lpm)
        words, run_out, unrecognised = drop_weak_runs(words, run_out, unrecognised)
        unrecognised = absorb_tails(words, unrecognised)
        refine_boundaries(words, unrecognised, frame_db(wave))
        timing["align_s"] = round(time.perf_counter() - t2, 3)

        result = {
            "duration": round(len(wave) / 16000, 3),
            "heard": " ".join(w[0] for w in heard),
            "runs": run_out,
            "words": words,
            "ayahs": self._segments(words, split_pauses=False),
            "phrases": self._segments(words, split_pauses=True),
            "unrecognised": unrecognised,
            "timing": timing,
        }
        return result

    def _recover_stop_words(self, words, runs, run_out, lpm):
        """
        A reciter who stops and goes back ("yaquluna ya laytana | yaquluna ya laytana ata'na") often
        stops on a held word the model mishears, so the decoder glues it to the word before or to the
        restart, and the first reading of that word is lost. Before every go-back, the audio from the
        run's last word to the restart is force-aligned with and without the next 1-2 Quran words, as
        heard in the recording and as heard alone (the model hears a stop's stretch better on its own);
        the words are added only when the model really fired their letters.
        """
        q = self.quran
        f = lambda sec: int(round(sec / ac.FRAME_SECONDS))
        out = []
        for ri, ro in enumerate(run_out):
            ws = [w for w in words if w["run"] == ri]
            nxt = [w for w in words if w["run"] == ri + 1]
            out += ws
            if not ws or not nxt or runs[ri + 1].move not in (T_BACK, T_REPEAT) or ws[-1]["kind"] != "quran":
                continue
            last = ws[-1]
            a, b = f(last["start"]), f(nxt[0]["start"])
            if b - a < 2:
                continue
            hearings = [lpm[a:b]]
            if getattr(self.acoustic, "feats", None) is not None:
                g0, sub = self.acoustic.hear(a, b)
                if g0 <= a and sub.shape[0] >= b - g0:
                    hearings.append(blank_or_space(sub[a - g0:b - g0]))
            g = last["g"]
            best = None
            for hi, lpx in enumerate(hearings):
                base_fa, base = force_align(lpx, [last["letters"]], with_score=True)
                if base_fa is None:
                    continue
                ext = [last["letters"]]
                for k in range(1, STOP_WORDS + 1):
                    g2 = g + k
                    if g2 >= q.size or not q.cont[g2] or q.kind[g2] != KIND_QURAN:
                        break
                    ext.append(q.norm[g2])
                    fa, sc = force_align(lpx, ext, with_score=True)
                    if fa is None:
                        break
                    med = min(float(np.median(fa[j][2])) for j in range(1, len(ext)))
                    gain = sc - base
                    if getattr(self, "debug", False):
                        print(f"    try run {ri} {q.describe(g)} +{k} hearing {hi}: gain {gain:.1f} median {med:.2f}")
                    if ((med >= STOP_HEARD and gain > STOP_LOSS) or (med >= HEARD and gain > STOP_GAIN))                             and (best is None or (k, med) > (len(best[2]), best[1])):
                        best = (fa, med, list(range(g + 1, g2 + 1)))
            if best is None:
                continue
            fa, med, gs = best
            last["start"], last["end"] = _sec(fa[0][0] + a), _sec(fa[0][1] + a)
            for j, g2 in enumerate(gs, start=1):
                f0, f1, letter_p = fa[j]
                post = float(np.median(letter_p))
                conf = round(post * 0.75, 3)  # found by fit, not by the decoder: never shown as fully sure
                out.append({"run": ri, "kind": "quran", "surah": int(q.surah[g2]), "ayah": int(q.ayah[g2]),
                            "word": int(q.word[g2]), "text": q.text(g2), "letters": q.norm[g2],
                            "start": _sec(f0 + a), "end": _sec(f1 + a), "confidence": conf, "heard": "",
                            "recovered": False, "stop_word": True, "low_confidence": conf < LOW_CONFIDENCE, "g": g2,
                            "distance": 0.0,
                            "_lead_unheard": int(np.argmax(letter_p >= HEARD)) if (letter_p >= HEARD).any() else 0})
            ro["to"], ro["end"], ro["words"] = q.describe(gs[-1]), out[-1]["end"], ro["words"] + len(gs)
            if getattr(self, "debug", False):
                print(f"  stop-word: run {ri} +{[q.describe(x) for x in gs]} median {med:.2f}")
        return out

    def _segments(self, words, split_pauses):
        """Captions: consecutive words of one run and one ayah (and, for phrases, no long pause)."""
        q = self.quran
        segs, cur = [], None
        for w in words:
            new = (cur is None or w["run"] != cur["run"] or w["surah"] != cur["surah"]
                   or w["ayah"] != cur["ayah"] or w["kind"] != cur["kind"]
                   or (split_pauses and w["start"] - cur["end"] >= PAUSE))
            if new:
                cur = {"run": w["run"], "kind": w["kind"], "surah": w["surah"], "ayah": w["ayah"],
                       "firstWord": w["word"], "lastWord": w["word"], "start": w["start"], "end": w["end"],
                       "_confs": [w["confidence"]], "_g0": w["g"], "_g1": w["g"]}
                segs.append(cur)
            else:
                cur["lastWord"], cur["end"], cur["_g1"] = w["word"], w["end"], w["g"]
                cur["_confs"].append(w["confidence"])
        for s in segs:
            g0, g1 = s.pop("_g0"), s.pop("_g1")
            if s["kind"] == "quran":
                # Silent ۞ / ۩ tokens at the ayah edges belong to the caption too.
                if q.ayah_start[g0]:
                    s["firstWord"] = 0
                if g1 + 1 >= q.size or q.ayah[g1 + 1] != s["ayah"] or q.surah[g1 + 1] != s["surah"]:
                    s["lastWord"] = q.ayah_words[(s["surah"], s["ayah"])] - 1
            confs = s.pop("_confs")
            s["confidence"] = round(float(np.mean(confs)), 3)
            weak = sum(1 for c in confs if c < LOW_CONFIDENCE) / len(confs)
            s["low_confidence"] = s["confidence"] < LOW_SEGMENT or weak > MAX_WEAK_SHARE
            if s["kind"] == "quran":
                s["text"] = " ".join(q.ayah_text[(s["surah"], s["ayah"])][s["firstWord"]:s["lastWord"] + 1])
                s["surahName"] = q.surah_names[s["surah"]]
            else:
                s["text"] = " ".join(q.special_text[KIND_BY_NAME[s["kind"]]])
        return segs
