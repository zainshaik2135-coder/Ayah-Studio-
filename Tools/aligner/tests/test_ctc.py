"""Forced alignment and greedy decoding on synthetic log-probs."""
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from qalign.acoustic import BLANK, TOKEN_ID, VOCAB, WORD, greedy_words  # noqa: E402
from qalign.ctc import blank_or_space, force_align  # noqa: E402


def synth(frames):
    """frames: list of token symbols (one per frame) -> confident log-probs."""
    lp = np.full((len(frames), len(VOCAB)), np.log(1e-4), dtype=np.float32)
    for t, sym in enumerate(frames):
        lp[t, TOKEN_ID.get(sym, BLANK) if sym != "_" else BLANK] = np.log(0.99)
    return lp


class CtcTest(unittest.TestCase):
    def test_word_boundaries(self):
        # "قل" frames 2-4, separator, "هو" frames 8-10
        frames = list("__ققل_▁_ههو__")
        lp = blank_or_space(synth(frames))
        out = force_align(lp, ["قل", "هو"])
        self.assertEqual((out[0][0], out[0][1]), (2, 5))
        self.assertEqual((out[1][0], out[1][1]), (8, 11))
        self.assertTrue(all(p > 0.9 for p in out[0][2]))

    def test_double_letter_needs_blank(self):
        frames = list("_ل_ل_ه_")  # "لله"
        out = force_align(blank_or_space(synth(frames)), ["لله"])
        self.assertEqual((out[0][0], out[0][1]), (1, 6))

    def test_too_short(self):
        self.assertIsNone(force_align(blank_or_space(synth(list("_ل_"))), ["الله"]))

    def test_unheard_letter_does_not_stretch_timing(self):
        # ق never heard; ل heard at frame 20: the word must start near 20, not at frame 0.
        frames = ["_"] * 20 + ["ل", "ل"] + ["_"] * 3
        out = force_align(blank_or_space(synth(frames)), ["قل"])
        self.assertGreaterEqual(out[0][0], 19)

    def test_greedy_breaks_words_at_pieces(self):
        frames = list("_الحكيم__") + list("انك_")  # no separator between the two words
        lp = synth(frames)
        joined = greedy_words(lp)
        self.assertEqual([w[0] for w in joined], ["الحكيمانك"])
        pieces = [(0, 9 * 4), (9 * 4, 13 * 4)]  # 10 ms grid; piece 2 starts at output frame 9
        split = greedy_words(lp, pieces)
        self.assertEqual([w[0] for w in split], ["الحكيم", "انك"])

    def test_separator_token(self):
        self.assertEqual(VOCAB[WORD], "▁")


if __name__ == "__main__":
    unittest.main()
