"""
Where in the Quran is each heard word?  Viterbi over Quran word positions.

Input: the words greedy CTC heard (letters only, often slightly wrong).
State: the Quran position (global spoken-word index) the reciter is at after each heard word.
Moves (cost = how unusual):
  next      g-1 -> g                    0       normal reading, also across ayahs / into the next surah
  repeat    g   -> g                    REPEAT  the same word again
  back      g+d -> g  (d = 1..MAX_BACK)  BACK    stop and go back a few words (common at waqf)
  skip      g-1-s -> g (s = 1..MAX_SKIP) SKIP + SKIP_PER_WORD*s   model missed words (recovered by forced alignment)
  jump      anywhere -> g               JUMP - prior(g)   new place (prior favours ayah/surah starts)
  start     nothing yet -> g            START - prior(g)
  opener    end of isti'adha/basmala -> surah/ayah start   cheap
  insert    stay                        INSERT  heard word is not Quran (noise, a cough, a dua)
  merge     one heard word = 2-3 Quran words (model dropped the word separator)
  split     2-3 heard words = one Quran word (a long madd/pause inside a word)
Emission: normalized Levenshtein distance between heard letters and Quran letters, times EMIT.

Only regions the heard words point at are searched (bigram anchors), so the state space is a few
thousand positions, not 77k.
"""
from dataclasses import dataclass, field

import numpy as np
from rapidfuzz import process
from rapidfuzz.distance import Levenshtein

from .quran import KIND_BASMALA, KIND_ISTIADHA, Quran, skeleton

EMIT = 4.0
INSERT = 3.0
REPEAT = 2.0
BACK = 2.5
BACK_PER_WORD = 0.02
MAX_BACK = 40
SKIP = 1.5
SKIP_PER_WORD = 0.35
MAX_SKIP = 30
JUMP = 9.0
START = 4.0
OPENER_TO_SURAH = 0.5
OPENER_TO_AYAH = 1.5
GROUP = 0.5          # per extra word in a merge / split
MAX_GROUP = 3
MAX_GROUP_DIST = 0.45
MIN_BACK_PART = 2    # letters in the first heard piece of a split word entered by a repeat / go-back
GROUP_EMIT = 1.25     # an imperfect merge/split costs more than an imperfect single match
BUCKET = 32
MAX_BUCKETS = 48

T_INS, T_NEXT, T_REPEAT, T_BACK, T_SKIP, T_JUMP, T_MERGE, T_SPLIT, T_START, T_OPENER = range(10)
TYPE_NAMES = ["insert", "next", "repeat", "back", "skip", "jump", "merge", "split", "start", "opener"]
INF = np.float32(1e9)


@dataclass
class Step:
    hyp: list            # heard word indices consumed (1 or 2; 2 for split)
    kind: int            # T_* move that produced this step
    positions: list = field(default_factory=list)  # global Quran positions matched (0, 1 or 2 for merge)
    skipped: list = field(default_factory=list)    # positions jumped over by a skip (recovered words)
    distance: float = 0.0                           # normalized letter distance of the match
    entry: int = -1      # merge / split only: how the group was entered (T_NEXT, T_START, T_JUMP, T_REPEAT, T_BACK)


def candidates(q: Quran, hyp_norm):
    """Global positions worth searching: specials + buckets the heard bigrams vote for."""
    hs = [skeleton(w) for w in hyp_norm]
    votes = {}
    for i in range(len(hs) - 1):
        hits = q.bigrams.get((hs[i], hs[i + 1]))
        if hits and len(hits) <= 60:
            w = 1.0 / len(hits)
            for g in hits:
                votes[g // BUCKET] = votes.get(g // BUCKET, 0.0) + w
    for h in hs:
        hits = q.unigrams.get(h)
        if hits and len(h) >= 4 and len(hits) <= 3:
            for g in hits:
                votes[g // BUCKET] = votes.get(g // BUCKET, 0.0) + 0.5 / len(hits)
    if len(hyp_norm) <= 40 or not votes:
        # Few words or nothing anchored: fuzzy-search each word over the whole mushaf.
        d = process.cdist(hyp_norm, q.norm, scorer=Levenshtein.normalized_distance, workers=-1)
        for i in range(d.shape[0]):
            best = np.argsort(d[i])[:40]
            for g in best:
                if d[i, g] <= 0.34:
                    votes[g // BUCKET] = votes.get(g // BUCKET, 0.0) + 0.2
    top = sorted(votes, key=votes.get, reverse=True)[:MAX_BUCKETS]
    pos = set(range(q.mushaf_start))
    for b in top:
        for nb in range(b - 2, b + 3):
            lo, hi = max(q.mushaf_start, nb * BUCKET), min(q.size, (nb + 1) * BUCKET)
            pos.update(range(lo, hi))
    return np.array(sorted(pos), dtype=np.int64)


def locate(q: Quran, hyp_norm):
    """hyp_norm: heard words (normalized letters). Returns (steps, candidate positions)."""
    n = len(hyp_norm)
    if n == 0:
        return [], np.zeros(0, dtype=np.int64)
    cand = candidates(q, hyp_norm)
    m_count = len(cand)
    none = m_count  # the "nothing matched yet" state
    words = [q.norm[g] for g in cand]
    contig = np.zeros(m_count, dtype=bool)
    contig[1:] = (cand[1:] == cand[:-1] + 1) & q.cont[cand[1:]]
    chain = np.cumsum(~contig)  # same chain id = uninterrupted reading order
    prior = np.where(q.surah_start[cand], 2.0, np.where(q.ayah_start[cand], 1.5, 0.0)).astype(np.float32)
    special_start = (q.kind[cand] != 0) & q.ayah_start[cand]
    prior[special_start] = 3.0
    opener_end = np.zeros(m_count, dtype=bool)
    for k in (KIND_ISTIADHA, KIND_BASMALA):
        idx = np.nonzero(q.kind[cand] == k)[0]
        if len(idx):
            opener_end[idx[-1]] = True
    opener_target = np.full(m_count, INF, dtype=np.float32)
    opener_target[q.ayah_start[cand]] = OPENER_TO_AYAH
    opener_target[q.surah_start[cand]] = OPENER_TO_SURAH
    opener_target[special_start] = OPENER_TO_SURAH  # isti'adha -> basmala

    def cd(queries, choices):
        if not queries:
            return np.zeros((0, len(choices)), dtype=np.float32)
        return process.cdist(queries, choices, scorer=Levenshtein.normalized_distance, workers=-1).astype(np.float32)

    next_ok = np.zeros(m_count, dtype=bool)
    next_ok[1:] = contig[1:]
    dist = cd(hyp_norm, words)
    # merge k: one heard word = Quran words m-k+1 .. m ; split k: heard words i-k+1 .. i = Quran word m
    merge_d, merge_ok, split_d = {}, {}, {}
    for k in range(2, MAX_GROUP + 1):
        ok = np.zeros(m_count, dtype=bool)
        ok[k - 1:] = np.all([next_ok[j:m_count - (k - 1) + j] for j in range(1, k)], axis=0)
        merge_ok[k] = ok
        joined_q = ["".join(words[m - k + 1:m + 1]) if ok[m] else "\x00" for m in range(m_count)]
        merge_d[k] = cd(hyp_norm, joined_q)
        split_d[k] = cd(["".join(hyp_norm[i - k + 1:i + 1]) for i in range(k - 1, n)], words)
        # a merge / split must explain the letters, not swallow unrelated words
        merge_d[k][merge_d[k] > MAX_GROUP_DIST] = INF
        split_d[k][split_d[k] > MAX_GROUP_DIST] = INF

    btype = np.zeros((n, m_count + 1), dtype=np.int8)
    bprev = np.zeros((n, m_count + 1), dtype=np.int32)
    bgroup = np.ones((n, m_count + 1), dtype=np.int8)
    history = []  # cost arrays after each heard word (history[-k] = after word i-k)
    prev = np.full(m_count + 1, INF, dtype=np.float32)
    prev[none] = 0.0
    start_costs = prev.copy()
    ar = np.arange(m_count, dtype=np.int32)

    def entry(base, target_prior_shift, allow_back=True):
        """Best way to enter position m - shift from cost array base: next, jump or start. -> (cost, src)."""
        pm_ = base[:m_count]
        sh = target_prior_shift
        enter = np.full(m_count, INF, dtype=np.float32)
        src = np.full(m_count, none, dtype=np.int32)
        if m_count > sh + 1:
            enter[sh + 1:] = np.where(next_ok[1:m_count - sh], pm_[:m_count - sh - 1], INF)
            src[sh + 1:] = ar[:m_count - sh - 1]
        jb_ = int(np.argmin(pm_))
        pr = np.full(m_count, INF, dtype=np.float32)
        pr[sh:] = prior[:m_count - sh]
        jumped = pm_[jb_] + JUMP - pr
        use = jumped < enter
        enter, src = np.where(use, jumped, enter), np.where(use, jb_, src)
        started = base[none] + START - pr
        use = started < enter
        enter, src = np.where(use, started, enter), np.where(use, none, src)
        if not allow_back:
            return enter, src
        # repeat / go back into the group (a reciter restarting a word the model split or merged)
        rep_ = np.full(m_count, INF, dtype=np.float32)
        rep_[sh:] = pm_[:m_count - sh] + REPEAT
        use = rep_ < enter
        enter, src = np.where(use, rep_, enter), np.where(use, ar - sh, src)
        for d in range(1, MAX_BACK + 1):
            c = np.full(m_count, INF, dtype=np.float32)  # c[t]: from t + d back to t
            ok = chain[d:] == chain[:-d]
            c[:-d] = np.where(ok, pm_[d:], INF)
            c = c + BACK + BACK_PER_WORD * d - 0.5 * q.ayah_start[cand]
            cm = np.full(m_count, INF, dtype=np.float32)
            cm[sh:] = c[:m_count - sh]
            use = cm < enter
            enter, src = np.where(use, cm, enter), np.where(use, ar - sh + d, src)
        return enter, src

    for i in range(n):
        e = EMIT * dist[i]
        cur = prev + INSERT
        bt = np.full(m_count + 1, T_INS, dtype=np.int8)
        bp = np.arange(m_count + 1, dtype=np.int32)
        bg = np.ones(m_count + 1, dtype=np.int8)

        def take(cand_cost, kind, src, group=1):
            better = cand_cost < cur[:m_count]
            if better.any():
                cur[:m_count] = np.where(better, cand_cost, cur[:m_count])
                bt[:m_count] = np.where(better, kind, bt[:m_count])
                bp[:m_count] = np.where(better, src, bp[:m_count])
                bg[:m_count] = np.where(better, group, bg[:m_count])

        pm = prev[:m_count]
        # next
        c = np.full(m_count, INF, dtype=np.float32)
        c[1:] = np.where(next_ok[1:], pm[:-1], INF)
        take(c + e, T_NEXT, ar - 1)
        # repeat
        take(pm + REPEAT + e, T_REPEAT, ar)
        # back
        for d in range(1, MAX_BACK + 1):
            c = np.full(m_count, INF, dtype=np.float32)
            ok = chain[d:] == chain[:-d]
            c[:-d] = np.where(ok, pm[d:], INF)
            take(c + BACK + BACK_PER_WORD * d - 0.5 * q.ayah_start[cand] + e, T_BACK, ar + d)
        # skip
        for s in range(1, MAX_SKIP + 1):
            k = s + 1
            c = np.full(m_count, INF, dtype=np.float32)
            ok = chain[k:] == chain[:-k]
            c[k:] = np.where(ok, pm[:-k], INF)
            take(c + SKIP + SKIP_PER_WORD * s + e, T_SKIP, ar - k)
        # jump / start / opener
        jb = int(np.argmin(pm))
        take(np.float32(pm[jb] + JUMP) - prior + e, T_JUMP, np.full(m_count, jb, dtype=np.int32))
        take(np.float32(prev[none] + START) - prior + e, T_START, np.full(m_count, none, dtype=np.int32))
        if opener_end.any():
            oe = np.nonzero(opener_end)[0]
            ob = int(oe[np.argmin(pm[oe])])
            take(pm[ob] + opener_target + e, T_OPENER, np.full(m_count, ob, dtype=np.int32))
        for k in range(2, MAX_GROUP + 1):
            # merge: enter the first of the k Quran words (m-k+1) from prev
            enter, src = entry(prev, k - 1)
            take(np.where(merge_ok[k], enter, INF) + GROUP_EMIT * EMIT * merge_d[k][i] + GROUP * (k - 1), T_MERGE, src, k)
            # split: the k heard words started after word i-k
            if i >= k - 1:
                base = history[i - k] if i - k >= 0 else start_costs
                # a go-back into a split word needs more than one heard letter to start it
                enter, src = entry(base, 0, allow_back=len(hyp_norm[i - k + 1]) >= MIN_BACK_PART)
                take(enter + GROUP_EMIT * EMIT * split_d[k][i - k + 1] + GROUP * (k - 1), T_SPLIT, src, k)
        btype[i], bprev[i], bgroup[i] = bt, bp, bg
        history.append(cur)
        prev = cur

    def entry_kind(first, src):
        if src == none:
            return T_START
        if src == first - 1 and next_ok[first]:
            return T_NEXT
        if src == first:
            return T_REPEAT
        if src > first and chain[src] == chain[first]:
            return T_BACK
        return T_JUMP

    # backtrack
    steps = []
    m = int(np.argmin(prev))
    i = n - 1
    while i >= 0:
        kind, src, k = int(btype[i, m]), int(bprev[i, m]), int(bgroup[i, m])
        if kind == T_INS:
            steps.append(Step([i], T_INS))
            i -= 1
            continue
        g = int(cand[m])
        if kind == T_MERGE:
            steps.append(Step([i], T_MERGE, [int(x) for x in cand[m - k + 1:m + 1]],
                              distance=float(merge_d[k][i, m]), entry=entry_kind(m - k + 1, src)))
            i -= 1
        elif kind == T_SPLIT:
            steps.append(Step(list(range(i - k + 1, i + 1)), T_SPLIT, [g], distance=float(split_d[k][i - k + 1, m]),
                              entry=entry_kind(m, src)))
            i -= k
        else:
            st = Step([i], kind, [g], distance=float(dist[i, m]))
            if kind == T_SKIP:
                st.skipped = [int(x) for x in cand[src + 1:m]]
            steps.append(st)
            i -= 1
        m = src
    steps.reverse()
    return steps, cand
