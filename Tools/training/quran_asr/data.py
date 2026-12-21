"""
Manifest (one JSON line per aligned ayah recording) and the training dataset: each item becomes a
composition (compose.py), then the original phone/room degradations and/or the new hard ones (hard.py).
Waves only: features are computed on the GPU in train.py.
"""
import json
import math
import os
from collections import deque

import numpy as np
import torch

from . import audio, compose, hard, text
from .audio import SAMPLE_RATE


def read_manifest(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def write_manifest(path, items):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    os.replace(tmp, path)


def label_ids(words):
    return text.encode(" ".join(words))


class Recitations(torch.utils.data.Dataset):
    """
    items: manifest entries; data_dir: where <reciter>/SSSAAA.mp3 live. Each __getitem__ draws a fresh
    composition and degradation (seeded by epoch, index), so every epoch hears new variants.
    train=False: the plain ayah, no degradation (validation).
    """

    def __init__(self, items, data_dir, cfg, train=True, epoch=0):
        self.items, self.data_dir, self.cfg, self.train, self.epoch = items, data_dir, cfg, train, epoch
        self.next_of = {}
        index = {(it["reciter"], it["surah"], it["ayah"]): k for k, it in enumerate(items)}
        for k, it in enumerate(items):
            nxt = index.get((it["reciter"], it["surah"], it["ayah"] + 1))
            if nxt is not None:
                self.next_of[k] = nxt
        self._recent = deque(maxlen=8)  # per worker: other recitations for crowd murmur

    def __len__(self):
        return len(self.items)

    def _load(self, it, speed=1.0):
        return audio.load(os.path.join(self.data_dir, it["reciter"], it["file"]), speed=speed)

    def __getitem__(self, k):
        it = self.items[k]
        if not self.train:
            return self._load(it), label_ids(it["words"])
        rng = np.random.default_rng((self.cfg.train.seed, self.epoch, k))
        speed = audio.pick_speed(self.cfg.augment, rng)
        wave = self._load(it, speed)
        timed = dict(it)
        if it.get("times") is not None and speed != 1.0:  # speed perturbation stretches time
            timed["times"] = [(a / speed, b / speed) for a, b in it["times"]]
        kind = compose.choose_kind(timed, k in self.next_of, rng, self.cfg.compose)
        following = []
        if kind == "multi":
            j = k
            for _ in range(int(rng.integers(1, 3))):
                j = self.next_of.get(j)
                if j is None:
                    break
                following.append((self.items[j], self._load(self.items[j], speed)))
        out, words = compose.compose(kind, timed, wave, rng, self.cfg.compose, following)
        if len(out) > self.cfg.compose.max_seconds * SAMPLE_RATE:
            out, words = wave, list(it["words"])
        if rng.random() < self.cfg.hard.prob:
            out = hard.hard_augment(out, self.cfg.hard, rng, self._recent)
        if rng.random() < self.cfg.augment.prob:
            out = audio.augment(out, self.cfg.augment, rng)
        self._recent.append(wave)
        return out.astype(np.float32), label_ids(words)


def collate(batch):
    waves = [torch.from_numpy(w) for w, _ in batch]
    labels = [torch.tensor(l, dtype=torch.long) for _, l in batch]
    return waves, labels


class DurationBatches(torch.utils.data.Sampler):
    """
    Batches of similar length up to max_seconds of padded audio, shuffled per epoch; split across
    DDP ranks (each rank takes every world-th batch). Compositions run longer than their source
    ayah, so the length used is the source duration times a safety factor.
    """

    def __init__(self, items, max_seconds, seed, rank=0, world=1, expand=1.8):
        self.durs = np.array([it["duration"] for it in items]) * expand
        self.max_seconds, self.seed, self.rank, self.world = max_seconds, seed, rank, world
        self.epoch = 0

    def set_epoch(self, epoch):
        self.epoch = epoch

    def _batches(self):
        rng = np.random.default_rng((self.seed, self.epoch))
        order = np.argsort(self.durs + rng.uniform(0, 2.0, len(self.durs)))  # sort with jitter: batches vary per epoch
        batches, cur, longest = [], [], 0.0
        for i in order:
            d = min(self.durs[i], 40.0)
            if cur and max(longest, d) * (len(cur) + 1) > self.max_seconds:
                batches.append(cur)
                cur, longest = [], 0.0
            cur.append(int(i))
            longest = max(longest, d)
        if cur:
            batches.append(cur)
        rng.shuffle(batches)
        n = len(batches) // self.world * self.world  # every rank gets the same number of steps
        return batches[self.rank:n:self.world]

    def __iter__(self):
        return iter(self._batches())

    def __len__(self):
        return math.ceil(len(self._batches()))
