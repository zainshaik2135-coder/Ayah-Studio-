"""Compositions: the label must be exactly the words in the audio, in order.  python -m unittest discover -s tests"""
import os
import sys
import types
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from quran_asr import compose  # noqa: E402
from quran_asr.audio import SAMPLE_RATE  # noqa: E402

CFG = types.SimpleNamespace(no_pause_prob=0.0, max_back_words=4,
                            weights=types.SimpleNamespace(plain=1, multi=1, back=1, repeat=1, restart=1))


def tone_item(n_words=5):
    """Word k = a tone at its own pitch for 0.4 s, 0.2 s silence between words: the audio says which words it holds."""
    words, times, parts, t = [], [], [], 0.0
    for k in range(n_words):
        parts.append(np.zeros(int(0.2 * SAMPLE_RATE), np.float32))
        t += 0.2
        x = np.arange(int(0.4 * SAMPLE_RATE)) / SAMPLE_RATE
        parts.append((0.5 * np.sin(2 * np.pi * (300 + 100 * k) * x)).astype(np.float32))
        words.append("ابتثج"[k] * 2)
        times.append((t, t + 0.4))
        t += 0.4
    parts.append(np.zeros(int(0.2 * SAMPLE_RATE), np.float32))
    return {"words": words, "times": times}, np.concatenate(parts)


def heard_words(wave):
    """Which word each loud stretch is, from its pitch."""
    out, n, hop = [], len(wave), int(0.05 * SAMPLE_RATE)
    loud = [float(np.abs(wave[i:i + hop]).max()) > 0.1 for i in range(0, n, hop)]
    i = 0
    while i < len(loud):
        if not loud[i]:
            i += 1
            continue
        j = i
        while j < len(loud) and loud[j]:
            j += 1
        seg = wave[i * hop: j * hop]
        f = np.argmax(np.abs(np.fft.rfft(seg))) * SAMPLE_RATE / len(seg)
        out.append(int(round((f - 300) / 100)))
        i = j
    return out


class ComposeTest(unittest.TestCase):
    def test_label_matches_audio(self):
        item, wave = tone_item()
        for seed in range(40):
            for kind in ("back", "repeat", "restart"):
                rng = np.random.default_rng(seed)
                out, words = compose.compose(kind, item, wave, rng, CFG)
                expect = [item["words"].index(w) for w in words]
                self.assertEqual(heard_words(out), expect, f"{kind} seed {seed}")

    def test_back_and_repeat_hold_a_repeat(self):
        item, wave = tone_item()
        for seed in range(20):
            for kind in ("back", "repeat", "restart"):
                _, words = compose.compose(kind, item, wave, np.random.default_rng(seed), CFG)
                self.assertGreater(len(words), len(item["words"]), kind)

    def test_multi_joins_in_order(self):
        a, wa = tone_item(3)
        b = {"words": ["سس", "شش"], "times": [(0.2, 0.6), (0.8, 1.2)]}
        out, words = compose.compose("multi", a, wa, np.random.default_rng(0), CFG, [(b, wa[: int(1.4 * SAMPLE_RATE)])])
        self.assertEqual(words, a["words"] + b["words"])
        self.assertGreater(len(out), len(wa))


if __name__ == "__main__":
    unittest.main()
