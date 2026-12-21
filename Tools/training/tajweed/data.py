"""Training clips for the Tajweed-v2 fine-tune: AYS-2.0's clips (ays2/data.py: the fine-tuning line's recordings,
stop / go back / repeat / restart / multi-ayah compositions, hall / PA / crowd / music / phone degradations, plus
the CLEAN clip) with labels in Tajweed-v2's alphabet.

Labels: ays2/labels.Labeler gives ASR-2.0's sound units of the words heard (waqf / ibtida forms at cuts); each unit
is a run of Tajweed-v2 symbols (same quran-transcript alphabet: every one of the 250 units splits into its 42 symbols,
e.g. اااا = four ا, a madd's length), so the label = the units' symbols in order.
"""
import importlib.util
import os

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
TRAINING = os.path.dirname(HERE)


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


ays2_labels = _load("ays2_labels", os.path.join(TRAINING, "ays2", "labels.py"))
import sys  # noqa: E402
sys.path.insert(0, TRAINING)
ays2_data = _load("ays2_data", os.path.join(TRAINING, "ays2", "data.py"))

PHONEMES = ['ء', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك',
            'ل', 'م', 'ن', 'ه', 'و', 'ي', 'ا', 'ۦ', 'ۥ', 'َ', 'ُ', 'ِ', '۪', 'ـ', 'ٲ', 'ڇ', 'ں', '۾', 'ۜ', 'ؙ']  # id = index + 1


class SymbolLabeler(ays2_labels.Labeler):
    def __init__(self, ref, toks):
        super().__init__(ref, toks)
        idx = {c: i + 1 for i, c in enumerate(PHONEMES)}
        self.unit_syms = {tid: [idx[c] for c in sym] for tid, sym in toks.items() if sym != "<blank>"}

    def clip_units(self, keys):
        out = []
        for tid in super().clip_units(keys):
            out += self.unit_syms[tid]
        return out


def labeler(ref_bin, tokens):
    return SymbolLabeler(ays2_labels.load_ref(ref_bin), ays2_labels.load_tokens(tokens))


Clips = ays2_data.Clips
collate = ays2_data.collate
same_length = ays2_data._same_length
