"""
Training clips built from aligned single-ayah recordings, to teach what real recitations do and the
shipped model never heard (it trained on one clean ayah per clip, so it drops one copy of a repeat):

    plain    one ayah as recorded
    multi    2-3 consecutive ayahs of the same reciter, joined with a pause (or none)
    back     stop after word i, go back to word j (i-4 <= j <= i) and carry on: "... yaquluna ya laytana | ya laytana ata'na"
    repeat   the same word said twice ("ya waylata | ya waylata")
    restart  stop after word i and start the ayah again from its first word

Cuts fall on word boundaries from the forced alignment (prepare.py), with a little of the
neighbouring silence kept so no letter is clipped. The label is exactly the words heard, in order.
"""
import numpy as np

from .audio import SAMPLE_RATE

KINDS = ("plain", "multi", "back", "repeat", "restart")
LEAD = 0.06       # seconds kept before a word's first heard letter
TAIL = 0.12       # seconds kept after a word's last heard letter (held madd endings are timed short)


def _gap(rng, cfg):
    """Pause between pieces: none at all (the hardest case), short, or a breath."""
    r = rng.random()
    if r < cfg.no_pause_prob:
        return 0.0
    return float(rng.uniform(0.08, 0.4) if r < cfg.no_pause_prob + 0.45 else rng.uniform(0.4, 1.2))


def _cut_end(item, i, dur):
    """Sample index just after word i (into the silence that follows, never into word i+1)."""
    t = item["times"][i][1] + TAIL
    if i + 1 < len(item["times"]):
        t = min(t, (item["times"][i][1] + item["times"][i + 1][0]) / 2 + 0.02)
    return int(min(dur, t) * SAMPLE_RATE)


def _cut_start(item, j):
    """Sample index just before word j (never into word j-1)."""
    t = item["times"][j][0] - LEAD
    if j > 0:
        t = max(t, (item["times"][j - 1][1] + item["times"][j][0]) / 2 - 0.02)
    return int(max(0.0, t) * SAMPLE_RATE)


def _join(pieces, gaps, rng):
    """Concatenate wave pieces with pauses of quiet room tone (the augmentation adds the room later)."""
    out = []
    for k, p in enumerate(pieces):
        if k:
            n = int(gaps[k - 1] * SAMPLE_RATE)
            if n:
                out.append((rng.standard_normal(n) * 1e-4).astype(np.float32))
        out.append(p)
    return np.concatenate(out).astype(np.float32)


def choose_kind(item, has_next, rng, cfg):
    """A composition this item supports, drawn with the configured weights."""
    weights = dict(cfg.weights.__dict__) if hasattr(cfg.weights, "__dict__") else dict(cfg.weights)
    timed = item.get("times") is not None and len(item["words"]) >= 2
    if not timed:
        for k in ("back", "repeat", "restart"):
            weights[k] = 0.0
    if not has_next:
        weights["multi"] = 0.0
    names = [k for k in KINDS if weights.get(k, 0) > 0]
    p = np.array([weights[k] for k in names], dtype=np.float64)
    return names[int(rng.choice(len(names), p=p / p.sum()))]


def compose(kind, item, wave, rng, cfg, following=()):
    """
    item: manifest entry (words = letter strings, times = [(start, end)] seconds per word).
    wave: its audio at 16 kHz. following: [(item, wave)] of the next ayahs of the same reciter (for multi).
    Returns (wave, words) with words the letters-only label in recited order.
    """
    words, dur = item["words"], len(wave) / SAMPLE_RATE
    if kind == "plain":
        return wave, list(words)
    if kind == "multi":
        pieces, label = [wave], list(words)
        for it, w in following:
            pieces.append(w)
            label += it["words"]
        return _join(pieces, [_gap(rng, cfg) for _ in pieces[1:]], rng), label
    n = len(words)
    if kind == "repeat":
        i = int(rng.integers(0, n))
        a, b = _cut_start(item, i), _cut_end(item, i, dur)
        head, word, rest = wave[:b], wave[a:b], wave[b:]
        return _join([head, np.concatenate([word, rest])], [_gap(rng, cfg)], rng), words[: i + 1] + words[i:]
    i = int(rng.integers(0, n - 1))  # stop after word i (never the last word: then nothing is repeated)
    if kind == "restart":
        j = 0
    else:  # back
        j = int(rng.integers(max(0, i - cfg.max_back_words + 1), i + 1))
    first, second = wave[: _cut_end(item, i, dur)], wave[_cut_start(item, j):]
    return _join([first, second], [_gap(rng, cfg)], rng), words[: i + 1] + words[j:]
