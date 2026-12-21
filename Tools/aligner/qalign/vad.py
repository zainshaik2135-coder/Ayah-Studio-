"""
Cut a recitation into speech pieces at its pauses (breath / waqf).

quran-asr-tiny was trained on single-ayah clips: given a window holding several phrases it drops
whole phrases. Reciters pause between phrases, so each piece between pauses is roughly what the
model saw in training. Energy-based, adaptive to the recording's own noise floor.
"""
import numpy as np

HOP = 160            # 10 ms at 16 kHz (same grid as the features)
MIN_PAUSE = 0.18     # seconds of quiet that counts as a pause
MIN_PIECE = 0.25     # shorter speech pieces join their neighbour
MAX_PIECE = 12.0     # longer pieces are cut at their quietest moment
FLOOR_DB = -80.0
BELOW_LOUD_DB = 30.0  # anything this far under the loud parts is a pause, whatever the floor


def frame_db(wave):
    n = len(wave) // HOP
    if n == 0:
        return np.zeros(0, dtype=np.float32)
    frames = wave[: n * HOP].reshape(n, HOP).astype(np.float64)
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
    db = np.maximum(20 * np.log10(rms), FLOOR_DB)  # digital silence must not drag the floor down
    k = 5  # 50 ms smoothing
    return np.convolve(db, np.ones(k) / k, mode="same").astype(np.float32)


def _split_long(db, s, e, max_frames):
    """Cut [s, e) at the quietest frame away from the edges until every piece fits."""
    if e - s <= max_frames:
        return [(s, e)]
    lo, hi = s + max_frames // 3, e - max_frames // 3
    if hi <= lo:
        lo, hi = s + 1, e - 1
    cut = lo + int(np.argmin(db[lo:hi]))
    return _split_long(db, s, cut, max_frames) + _split_long(db, cut, e, max_frames)


def speech_pieces(wave, sr=16000):
    """Returns [(start_frame, end_frame)] on the 10 ms grid, speech only, in order."""
    db = frame_db(wave)
    if len(db) == 0:
        return []
    floor, loud = np.percentile(db, 8), np.percentile(db, 92)
    if loud - floor < 6:  # almost flat: no usable pauses, treat as one piece
        return _split_long(db, 0, len(db), int(MAX_PIECE * 100))
    thr = max(floor + 0.30 * (loud - floor), loud - BELOW_LOUD_DB)
    speech = db > thr
    pieces, i, n = [], 0, len(db)
    while i < n:
        if not speech[i]:
            i += 1
            continue
        j = i
        while j < n:
            if speech[j]:
                j += 1
                continue
            k = j
            while k < n and not speech[k]:
                k += 1
            if k - j >= MIN_PAUSE * 100 or k >= n:
                break
            j = k
        pieces.append((i, j))
        i = j
    merged = []
    for s, e in pieces:
        if merged and (e - s < MIN_PIECE * 100 or merged[-1][1] - merged[-1][0] < MIN_PIECE * 100) \
                and s - merged[-1][1] < 0.6 * 100:
            merged[-1] = (merged[-1][0], e)
        else:
            merged.append((s, e))
    out = []
    for s, e in merged:
        out += _split_long(db, s, e, int(MAX_PIECE * 100))
    return out


MODEL_PAUSE = 12     # output frames (0.48 s) with no letter = a pause, as the model hears it
RECUT_ABOVE = 6.0    # only pass-1 pieces longer than this are re-cut (loudness found no pause there);
                     # shorter ones keep their loudness cuts, which never split a held madd


def pieces_from_model(letter_frames, db, pieces, sub=4):
    """
    Second-pass cut: split the pass-1 pieces wherever the model heard no letter for MODEL_PAUSE
    frames, at the quietest moment of that stretch. Works under music, echo and room noise where
    loudness pauses vanish; keeps pass-1 coverage, so audio the model missed is still re-heard.
    letter_frames: bool per output frame (40 ms). Pieces on the 10 ms grid.
    """
    n_out = len(letter_frames)
    out = []
    for ps, pe in pieces:
        if pe - ps <= RECUT_ABOVE * 100:
            out.append((ps, pe))
            continue
        a, b = ps // sub, min(n_out, (pe + sub - 1) // sub)
        cuts = []
        j = a
        while j < b:
            if letter_frames[j]:
                j += 1
                continue
            k = j
            while k < b and not letter_frames[k]:
                k += 1
            if k - j >= MODEL_PAUSE and j > a and k < b:  # interior pause only
                lo, hi = j * sub, min(pe, k * sub)
                cuts.append(lo + int(np.argmin(db[lo:hi])))
            j = k
        bounds = [ps] + cuts + [pe]
        for s_, e_ in zip(bounds[:-1], bounds[1:]):
            if e_ - s_ > 0:
                out += _split_long(db, s_, e_, int(MAX_PIECE * 100))
    return out
