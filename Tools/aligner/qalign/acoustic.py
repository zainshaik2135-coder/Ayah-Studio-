"""
quran-asr-tiny (Conformer-CTC, MIT) via onnxruntime: features -> per-frame log-probabilities over
31 tokens (blank, 29 letters, word separator). One output frame = 4 input frames = 40 ms.
Long audio runs in overlapping windows so memory stays flat (attention is quadratic in length).
"""
import os

import numpy as np
import onnxruntime as ort

from . import fbank as fb

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_MODEL = os.path.normpath(os.path.join(HERE, "..", "..", "..", "AssetSources", "models", "quran-asr-tiny",
                                              "model.int8.onnx"))
FRAME_SECONDS = 0.04
HOLE_FRAMES = 25      # 1.0 s inside speech with no letter heard -> re-hear it alone
HOLE_CONTEXT = 8      # 0.32 s of context either side when re-hearing
HOLE_DEPTH = 3        # a stretch left letter-less by a re-hearing is heard again alone, this many times at most
SUB = 4
BLANK = 0
WORD = 30
LETTERS = "ءابتثجحخدذرزسشصضطظعغفقكلمنهوي"
VOCAB = ["<blk>"] + list(LETTERS) + ["▁"]
TOKEN_ID = {t: i for i, t in enumerate(VOCAB)}


def _holes(lp, a, b, min_len):
    """Letter-less stretches [j, k) of at least min_len output frames inside [a, b)."""
    letters = np.isin(lp[a:b].argmax(axis=1), [BLANK, WORD], invert=True)
    out, j, n = [], 0, b - a
    while j < n:
        if letters[j]:
            j += 1
            continue
        k = j
        while k < n and not letters[k]:
            k += 1
        if k - j >= min_len:
            out.append((a + j, a + k))
        j = k
    return out


def frame_time(j):
    """Centre of output frame j, seconds."""
    return (SUB * j + 1.5) * 0.01


class Acoustic:
    def __init__(self, model_path=DEFAULT_MODEL, threads=2):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        self.session = ort.InferenceSession(model_path, opts, providers=["CPUExecutionProvider"])

    def _run(self, feats):
        lp, ln = self.session.run(None, {"x": feats[None], "x_lens": np.array([feats.shape[0]], dtype=np.int64)})
        return lp[0, : int(ln[0])]

    def log_probs(self, wave, pieces=None, pad_frames=16):
        """
        wave float32 16 kHz -> [T_out, 31] log-probs for the whole clip. The model runs once per
        speech piece (vad.speech_pieces, cut at pauses) plus a little context; frames between
        pieces are pure blank.
        """
        from .vad import frame_db, pieces_from_model, speech_pieces
        feats = fb.fbank(wave)
        if pieces is not None:
            self.pieces = pieces
            return self._pass(feats, pieces, pad_frames)
        # Pass 1: cut at loudness pauses. Pass 2: re-cut where the model itself heard no letters
        # (robust to music / echo / noise that hide loudness pauses), and run again.
        coarse = speech_pieces(wave)
        first = self._pass(feats, coarse, pad_frames)
        letters = np.isin(first.argmax(axis=1), [BLANK, WORD], invert=True)
        self.pieces = pieces_from_model(letters, frame_db(wave), coarse)
        return self._pass(feats, self.pieces, pad_frames)

    def segmentations(self, wave, pad_frames=16):
        """
        Both cuttings: [(pieces, log_probs)] for loudness pauses, plus the model-pause re-cut when it
        differs. The pipeline keeps whichever explains the audio better.
        """
        from .vad import frame_db, pieces_from_model, speech_pieces
        feats = fb.fbank(wave)
        self.feats = feats  # kept for rehear()
        coarse = speech_pieces(wave)
        first = self._pass(feats, coarse, pad_frames)
        out = [(coarse, self.fill_holes(feats, first, coarse))]
        letters = np.isin(first.argmax(axis=1), [BLANK, WORD], invert=True)
        recut = pieces_from_model(letters, frame_db(wave), coarse)
        self.names = ["loudness"]
        if recut != coarse:
            out.append((recut, self.fill_holes(feats, self._pass(feats, recut, pad_frames), recut)))
            self.names.append("model-pauses")
        return out

    def fill_holes(self, feats, lp, pieces, min_hole=HOLE_FRAMES, context=HOLE_CONTEXT, min_letters=3):
        """
        Inside speech, a stretch of >= min_hole frames with no letter is usually a phrase the model
        dropped because its window held two phrases (e.g. a reciter's repeat with no pause before it).
        Re-hear each such stretch on its own (plus a little context) and splice in what it hears.
        A re-heard stretch can still hold both readings of a repeat ("ya waylata | ya waylata"): the model
        then keeps one and leaves a new letter-less stretch, which is heard again alone (up to HOLE_DEPTH).
        """
        out = lp.copy()
        n_out = lp.shape[0]
        stack = [(j, k, 0) for ps, pe in pieces
                 for j, k in _holes(lp, ps // SUB, min(n_out, (pe + SUB - 1) // SUB), min_hole)]
        while stack:
            j, k, depth = stack.pop()
            ws = max(0, (j - context) * SUB)
            we = min(feats.shape[0], (k + context) * SUB)
            if we - ws < 16:
                continue
            sub = self._run(feats[ws:we])
            g0 = ws // SUB
            lo, hi = j - g0, min(sub.shape[0], k - g0)
            if hi <= lo:
                continue
            seg = sub[lo:hi]
            if np.isin(seg.argmax(axis=1), [BLANK, WORD], invert=True).sum() < min_letters:
                continue
            out[j:j + (hi - lo)] = seg
            if depth < HOLE_DEPTH:
                stack += [(j + x, j + y, depth + 1) for x, y in _holes(seg, 0, hi - lo, min_hole) if y - x < k - j]
        return out

    def hear(self, wa, wb, context=HOLE_CONTEXT):
        """
        Hear output frames [wa, wb) on their own (plus a little context), using the features of the last
        segmentations() call. Returns (first_frame, log_probs) in the recording's frame numbering.
        In echo / room noise the model often mishears a word inside a long piece but hears it when the
        stretch around it is played alone.
        """
        ws = max(0, (wa - context) * SUB)
        we = min(self.feats.shape[0], (wb + context) * SUB)
        if we - ws < 16:
            return ws // SUB, np.zeros((0, len(VOCAB)), dtype=np.float32)
        return ws // SUB, self._run(self.feats[ws:we])

    def _pass(self, feats, pieces, pad_frames):
        t = feats.shape[0]
        total_out = (t + SUB - 1) // SUB
        out = np.full((total_out, len(VOCAB)), -1e4, dtype=np.float32)
        out[:, BLANK] = 0.0
        for s, e in pieces:
            ws = max(0, s - pad_frames) // SUB * SUB
            we = min(t, e + pad_frames)
            if we - ws < 16:
                continue
            lp = self._run(feats[ws:we])
            g0 = ws // SUB
            keep_lo, keep_hi = s // SUB, min(total_out, (e + SUB - 1) // SUB)
            lo, hi = keep_lo - g0, min(lp.shape[0], keep_hi - g0)
            if hi > lo:
                out[keep_lo:keep_lo + (hi - lo)] = lp[lo:hi]
        return out


WORD_GAP_FRAMES = 20  # 0.8 s of blank always ends a word (shorter gaps occur inside held madd letters)


def greedy_words(lp, pieces=None):
    """
    Greedy CTC -> list of (letters, first_frame, last_frame_exclusive, mean_posterior).
    A word also ends at a speech-piece edge (pieces on the 10 ms grid) and after a long blank.
    """
    best = lp.argmax(axis=1)
    post = np.exp(lp.max(axis=1))
    piece_of = np.zeros(len(best), dtype=np.int32)
    for k, (s, _) in enumerate(pieces or []):
        piece_of[s // SUB:] = k
    words, cur, start, last, probs = [], [], None, None, []
    prev = BLANK
    for j, tok in enumerate(best):
        if cur and tok not in (BLANK, WORD) and (piece_of[j] != piece_of[last] or j - last > WORD_GAP_FRAMES):
            words.append(("".join(cur), start, last + 1, float(np.mean(probs))))
            cur, start, probs = [], None, []
            prev = BLANK
        if tok != prev and tok != BLANK:
            if tok == WORD:
                if cur:
                    words.append(("".join(cur), start, last + 1, float(np.mean(probs))))
                cur, start, probs = [], None, []
            else:
                if start is None:
                    start = j
                cur.append(VOCAB[tok])
                probs.append(post[j])
                last = j
        elif tok == prev and tok not in (BLANK, WORD) and cur:
            last = j
        prev = tok
    if cur:
        words.append(("".join(cur), start, last + 1, float(np.mean(probs))))
    return words
