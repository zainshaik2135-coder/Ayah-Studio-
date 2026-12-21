"""
Decoder tests on synthetic heard words (no audio). Each case is a recitation behaviour the aligner
must handle; the C# port must pass the same cases.

    python -m unittest discover -s Tools/aligner/tests -v
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from qalign.locate import (T_BACK, T_INS, T_JUMP, T_MERGE, T_NEXT, T_OPENER, T_REPEAT, T_SKIP,  # noqa: E402
                           T_SPLIT, locate)
from qalign.pipeline import _occurrences, build_runs  # noqa: E402
from qalign.quran import KIND_BASMALA, KIND_ISTIADHA, Quran  # noqa: E402

Q = Quran()


def words(s, a, first=0, last=None):
    """Spoken (normalized) words of ayah s:a, from spoken index first to last (inclusive)."""
    g0, g1 = Q.ayah_range(s, a)
    seq = [Q.norm[g] for g in range(g0, g1)]
    return seq[first: None if last is None else last + 1]


def where(steps):
    """Flat list of (surah, ayah, word, kind) for every matched position."""
    out = []
    for st in steps:
        for g in st.positions:
            out.append((int(Q.surah[g]), int(Q.ayah[g]), int(Q.word[g]), int(Q.kind[g])))
    return out


def ayahs(steps):
    return [(s, a) for s, a, _, k in where(steps) if k == 0]


class LocateTest(unittest.TestCase):
    def test_plain_fatiha(self):
        heard = sum((words(1, a) for a in range(1, 8)), [])
        steps, _ = locate(Q, heard)
        self.assertEqual(len(where(steps)), len(heard))
        self.assertEqual(sorted(set(ayahs(steps))), [(1, a) for a in range(1, 8)])
        self.assertTrue(all(st.kind == T_NEXT for st in steps[1:]))

    def test_word_repeated(self):
        w = words(112, 1)  # قل هو الله احد
        heard = w[:3] + [w[2]] + w[3:]
        steps, _ = locate(Q, heard)
        self.assertEqual([st.kind for st in steps].count(T_REPEAT), 1)
        self.assertEqual(len(where(steps)), len(heard))

    def test_back_a_few_words(self):
        w = words(67, 1)
        heard = w[:6] + w[3:]
        steps, _ = locate(Q, heard)
        backs = [st for st in steps if st.kind == T_BACK]
        self.assertEqual(len(backs), 1)
        self.assertEqual(Q.norm[backs[0].positions[0]], w[3])
        runs, _ = build_runs(steps)
        self.assertEqual(len(runs), 2)

    def test_ayah_repeated(self):
        heard = words(112, 1) + words(112, 2) + words(112, 2) + words(112, 3)
        steps, _ = locate(Q, heard)
        self.assertEqual(ayahs(steps).count((112, 2)), 2 * len(words(112, 2)))
        runs, _ = build_runs(steps)
        self.assertEqual(len(runs), 2)

    def test_missed_words_recovered(self):
        w = words(67, 2)
        heard = w[:3] + w[5:]
        steps, _ = locate(Q, heard)
        skips = [st for st in steps if st.kind == T_SKIP]
        self.assertEqual(len(skips), 1)
        self.assertEqual([Q.norm[g] for g in skips[0].skipped], w[3:5])

    def test_jump_between_surahs(self):
        heard = words(36, 2) + words(36, 3) + words(18, 10)
        steps, _ = locate(Q, heard)
        self.assertIn(T_JUMP, [st.kind for st in steps])
        self.assertEqual(sorted(set(ayahs(steps))), [(18, 10), (36, 2), (36, 3)])

    def test_merged_words(self):
        w = words(2, 255)
        heard = w[:4] + [w[4] + w[5]] + w[6:12]
        steps, _ = locate(Q, heard)
        merges = [st for st in steps if st.kind == T_MERGE]
        self.assertEqual(len(merges), 1)
        self.assertEqual([Q.norm[g] for g in merges[0].positions], w[4:6])

    def test_split_word(self):
        w = words(2, 282)
        long_word = w[4]  # تداينتم
        heard = w[:4] + [long_word[:4], long_word[4:]] + w[5:12]
        steps, _ = locate(Q, heard)
        splits = [st for st in steps if st.kind == T_SPLIT]
        self.assertEqual(len(splits), 1)
        self.assertEqual(Q.norm[splits[0].positions[0]], long_word)

    def test_istiadha_basmala_then_surah(self):
        istiadha = [Q.norm[g] for g in range(Q.size) if Q.kind[g] == KIND_ISTIADHA]
        basmala = [Q.norm[g] for g in range(Q.size) if Q.kind[g] == KIND_BASMALA]
        heard = istiadha + basmala + words(2, 1) + words(2, 2)
        steps, _ = locate(Q, heard)
        kinds = [k for *_, k in where(steps)]
        self.assertEqual(kinds[:len(istiadha)], [KIND_ISTIADHA] * len(istiadha))
        self.assertEqual(kinds[len(istiadha):len(istiadha) + len(basmala)], [KIND_BASMALA] * len(basmala))
        self.assertIn(T_OPENER, [st.kind for st in steps])
        self.assertEqual(sorted(set(ayahs(steps))), [(2, 1), (2, 2)])

    def test_fatiha_basmala_is_ayah_one(self):
        heard = words(1, 1) + words(1, 2)
        steps, _ = locate(Q, heard)
        self.assertEqual(sorted(set(ayahs(steps))), [(1, 1), (1, 2)])

    def test_misheard_letters(self):
        w = words(18, 10)
        heard = list(w)
        heard[2] = heard[2][:-1]            # dropped letter
        heard[5] = "ت" + heard[5][1:]        # wrong letter
        steps, _ = locate(Q, heard)
        self.assertEqual(sorted(set(ayahs(steps))), [(18, 10)])
        self.assertEqual(len(where(steps)), len(w))

    def test_noise_word_inserted(self):
        w = words(67, 1)
        heard = w[:4] + ["ززززز"] + w[4:]
        steps, _ = locate(Q, heard)
        self.assertEqual([st.kind for st in steps].count(T_INS), 1)
        self.assertEqual(len(where(steps)), len(w))

    def test_refrain_alone_has_many_occurrences(self):
        refrain = words(55, 13)
        steps, _ = locate(Q, refrain)
        self.assertEqual(len(set(ayahs(steps))), 1)
        self.assertEqual(len(_occurrences(Q, refrain)), 31)


if __name__ == "__main__":
    unittest.main()
