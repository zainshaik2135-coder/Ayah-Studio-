"""AYS-2.0 training clips: the fine-tuning line's recordings, compositions and degradations (quran_asr.data /
compose / hard / audio), with two changes:

- labels are ASR-2.0's sound units (labels.Labeler) of the words heard, by word position, not letters;
- each item also returns the CLEAN clip (same composition, same speed, before any room/noise/crowd/music), which
  the teacher hears: AYS-2.0 learns to say from degraded audio what ASR-2.0 says from clean audio.

Manifest items whose word split differs from the unit map (3%: the letters-only text joins a few words) are used
as whole ayahs only (no stop/repeat compositions).
"""
import os
import sys

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from quran_asr import audio, compose, data as base_data, hard  # noqa: E402
from quran_asr.audio import SAMPLE_RATE  # noqa: E402


class Clips(base_data.Recitations):
    def __init__(self, items, data_dir, cfg, labeler, train=True, epoch=0):
        fixed = []
        for it in items:
            n = len(labeler.ref[(it["surah"], it["ayah"])])
            it = dict(it)
            it["keys"] = [(it["surah"], it["ayah"], k) for k in range(n)]
            if len(it["words"]) != n or (it.get("times") is not None and len(it["times"]) != n):
                it["times"] = None  # whole ayah only
                it["words"] = ["?"]
            fixed.append(it)
        super().__init__(fixed, data_dir, cfg, train, epoch)
        self.labeler = labeler

    @staticmethod
    def _keyed(it):
        """The item with words = word keys (compose slices and joins them like strings)."""
        k = dict(it)
        k["words"] = list(it["keys"])
        return k

    def __getitem__(self, k):
        it = self.items[k]
        if not self.train:
            w = self._load(it)
            return w, w, self.labeler.clip_units(it["keys"])
        rng = np.random.default_rng((self.cfg.train.seed, self.epoch, k))
        speed = audio.pick_speed(self.cfg.augment, rng)
        wave = self._load(it, speed)
        timed = self._keyed(it)
        if it.get("times") is not None and speed != 1.0:
            timed["times"] = [(a / speed, b / speed) for a, b in it["times"]]
        kind = compose.choose_kind(timed if it.get("times") is not None else {**timed, "times": None},
                                   k in self.next_of, rng, self.cfg.compose)
        following = []
        if kind == "multi":
            j = k
            for _ in range(int(rng.integers(1, 3))):
                j = self.next_of.get(j)
                if j is None:
                    break
                following.append((self._keyed(self.items[j]), self._load(self.items[j], speed)))
        clean, keys = compose.compose(kind, timed, wave, rng, self.cfg.compose, following)
        if len(clean) > self.cfg.compose.max_seconds * SAMPLE_RATE:
            clean, keys = wave, list(it["keys"])
        out = clean
        if rng.random() < self.cfg.hard.prob:
            out = hard.hard_augment(out, self.cfg.hard, rng, self._recent)
        if rng.random() < self.cfg.augment.prob:
            out = audio.augment(out, self.cfg.augment, rng)
        self._recent.append(wave)
        out = _same_length(out, len(clean))
        return out.astype(np.float32), clean.astype(np.float32), self.labeler.clip_units(keys)


def _same_length(x, n):
    if len(x) >= n:
        return x[:n]
    return np.concatenate([x, np.zeros(n - len(x), np.float32)])


def collate(batch):
    noisy = [torch.from_numpy(a) for a, _, _ in batch]
    clean = [torch.from_numpy(b) for _, b, _ in batch]
    labels = [torch.tensor(l, dtype=torch.long) for _, _, l in batch]
    return noisy, clean, labels
