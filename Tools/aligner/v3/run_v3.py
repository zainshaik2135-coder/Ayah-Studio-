"""Ayah Studio v3 speech model (streaming CTC) on a file, the way the Android app will run it.

    python Tools/aligner/v3/run_v3.py <audio> [--model v3|v3.1]

Kaldi fbank (qalign.fbank, sherpa-onnx defaults) -> chunks of T=61 frames, stride 48 -> ONNX with
97 carried caches -> log_probs (12 frames of 40 ms per chunk) -> greedy CTC with timings.
"""
import argparse
import json
import os
import sys
import time

import numpy as np
import onnxruntime as ort

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from qalign import audio, fbank  # noqa: E402

MODEL_DIR = os.path.join(HERE, "..", "..", "..", "AssetSources", "models", "ayahstudio-v3")
FRAME_SEC = 0.04
BLANK = 250


def load_tokens():
    toks = {}
    for line in open(os.path.join(MODEL_DIR, "tokens.txt"), encoding="utf-8"):
        sym, i = line.rstrip("\n").rsplit(" ", 1)
        toks[int(i)] = sym
    return toks


class V3:
    def __init__(self, which="v3", threads=4):
        if which.endswith(".onnx"):  # any model with ASR-2.0's interface (e.g. AYS-2.0: Tools/training/ays2)
            path = which
        else:
            path = os.path.join(MODEL_DIR, "ayahstudio_v3.int8.onnx" if which == "v3" else "ayahstudio_v3.1.int8.onnx")
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        self.s = ort.InferenceSession(path, so, providers=["CPUExecutionProvider"])
        meta = self.s.get_modelmeta().custom_metadata_map
        self.T = int(meta["T"])
        self.shift = int(meta["decode_chunk_len"])
        self.inputs = self.s.get_inputs()
        self.out_names = [o.name for o in self.s.get_outputs()]

    def init_states(self):
        st = {}
        for i in self.inputs:
            if i.name == "x":
                continue
            shape = [1 if not isinstance(d, int) else d for d in i.shape]
            st[i.name] = np.zeros(shape, dtype=np.int64 if "int64" in i.type else np.float32)
        return st

    def log_probs(self, wave):
        """wave float32 16 kHz -> [frames, 251] log-probs."""
        wave = np.concatenate([wave, np.zeros(int(0.8 * 16000), np.float32)])  # tail padding, as sherpa
        feats = fbank.fbank(wave)
        n = feats.shape[0]
        st = self.init_states()
        outs = []
        pos = 0
        while pos + self.T <= n or pos == 0:
            x = feats[pos:pos + self.T]
            if x.shape[0] < self.T:
                x = np.concatenate([x, np.full((self.T - x.shape[0], 80), np.log(fbank.EPS), np.float32)])
            feed = {"x": x[None]}
            feed.update(st)
            res = self.s.run(None, feed)
            outs.append(res[0][0])
            for name, val in zip(self.out_names[1:], res[1:]):
                st[name[4:]] = val  # new_xxx -> xxx
            pos += self.shift
        return np.concatenate(outs)


def load_model(which="v3", threads=4):
    """v3 / v3.1 / <path.onnx> (ASR-2.0 interface), or tajweed-v2 (HisnLabs, Apache-2.0: tajweed_v2.py)."""
    if which == "tajweed-v2":
        from tajweed_v2 import TajweedV2
        return TajweedV2(load_tokens(), threads, os.environ.get("V3_TAJWEED_ONNX"))  # a fine-tuned copy
    return V3(which, threads)


def units_of(model, wave, toks):
    """Heard v3 tokens with times for a stretch of audio, from either kind of model."""
    if hasattr(model, "units"):
        return model.units(wave)
    return greedy(model.log_probs(wave), toks)


def greedy(lp, toks):
    best = lp.argmax(1)
    out, prev = [], -1
    for f, u in enumerate(best):
        if u != prev and u != BLANK:
            out.append({"id": int(u), "ph": toks[int(u)], "start": f * FRAME_SEC, "end": (f + 1) * FRAME_SEC,
                        "p": float(np.exp(lp[f, u]))})
        elif u == prev and u != BLANK:
            out[-1]["end"] = (f + 1) * FRAME_SEC
        prev = u
    return out


HOLE_SEC = float(os.environ.get("V3_HOLE", "0.8"))   # a voiced gap this long with nothing heard is heard again
LEADS = (3.0, 1.0, 0.3)  # the window starts this far before the gap; the lead hearing the most inside wins.
                         # A long lead gives a fresh start context, but if it holds the first reading of a
                         # repeat the model skips the second one (heard only with a short lead).
WINDOW_AFTER = 0.3
DEDUPE_SEC = 0.3


# The model steps through audio in 40 ms frames and what it hears depends on where those frames fall: 10 or
# 30 ms later it can go deaf through a whole repeated word (Furqan 25:28 on the phone). Each gap is heard
# again at these start offsets too, the hearing with most units wins.
SHIFTS = tuple(float(x) for x in os.environ.get("V3_SHIFTS", "0").split(","))


def recover_holes(model, wave, heard, toks):
    """The streaming model can lose words after a long held note (it stays silent until the next phrase).
    Every gap >= HOLE_SEC between heard units is played to the model again on its own (fresh state), and
    the units it hears inside the gap are added. Returns the merged list, sorted by time."""
    sr = 16000
    dur = len(wave) / sr
    edges = [-1.0] + [h["start"] for h in heard] + [dur]
    ends = [0.0] + [h["end"] for h in heard] + [dur]
    added = []
    for k in range(len(edges) - 1):
        gap_lo, gap_hi = ends[k], edges[k + 1]
        if gap_hi - gap_lo < HOLE_SEC:
            continue
        b = min(dur, gap_hi + WINDOW_AFTER)
        best = []
        for lead, shift in [(l, sh) for l in LEADS for sh in SHIFTS]:
            a = max(0.0, gap_lo - lead + shift)
            if b - a < 1.0:
                continue
            got = []
            for h in units_of(model, wave[int(a * sr):int(b * sr)], toks):
                st = h["start"] + a
                if gap_lo <= st < gap_hi:
                    got.append(dict(h, start=st, end=h["end"] + a))
            if len(got) > len(best):
                best = got
        added += best
    merged = sorted(heard + added, key=lambda h: h["start"])
    out = []
    for h in merged:
        if out and out[-1]["id"] == h["id"] and h["start"] - out[-1]["end"] < DEDUPE_SEC:
            out[-1]["end"] = max(out[-1]["end"], h["end"])
            continue
        out.append(h)
    return out


PAUSE_DB = 22.0       # a frame this far below the loud-speech level is quiet
PAUSE_SEC = 0.30      # quiet this long = a pause the audio is cut at
MAX_PIECE = 14.0      # a piece longer than this is cut at its quietest 0.2 s
PAD_SEC = 0.25        # each piece is heard with this much audio either side


def pauses(wave):
    """Pieces (start, end) seconds cut at the reciter's pauses, from the audio level alone."""
    sr, hop = 16000, 320  # 20 ms
    n = len(wave) // hop
    if n == 0:
        return [(0.0, len(wave) / sr)]
    fr = wave[: n * hop].reshape(n, hop).astype(np.float64)
    db = 10 * np.log10(np.mean(fr ** 2, axis=1) + 1e-12)
    quiet = db < np.percentile(db, 90) - PAUSE_DB
    need = int(PAUSE_SEC / 0.02)
    cuts, k = [], 0
    while k < n:
        if quiet[k]:
            j = k
            while j < n and quiet[j]:
                j += 1
            if j - k >= need and k > 0 and j < n:
                cuts.append((k + j) / 2 * 0.02)
            k = j
        else:
            k += 1
    edges = [0.0] + cuts + [len(wave) / sr]
    pieces = []
    for a, b in zip(edges, edges[1:]):
        stack = [(a, b)]
        while stack:
            x, y = stack.pop()
            if y - x <= MAX_PIECE:
                pieces.append((x, y))
                continue
            lo, hi = int((x + 2) / 0.02), int((y - 2) / 0.02)
            win = np.convolve(db[lo:hi], np.ones(10) / 10, mode="same")
            c = (lo + int(np.argmin(win))) * 0.02
            stack += [(c, y), (x, c)]
    return sorted(pieces)


def hear_pieces(model, wave, toks):
    """Each pause-piece heard on its own (fresh model state), like the Quranic Universal Aligner."""
    sr = 16000
    dur = len(wave) / sr
    out = []
    for a, b in pauses(wave):
        x0, x1 = max(0.0, a - PAD_SEC), min(dur, b + PAD_SEC)
        for h in units_of(model, wave[int(x0 * sr):int(x1 * sr)], toks):
            st = h["start"] + x0
            if a <= st < b:
                out.append(dict(h, start=st, end=h["end"] + x0))
    return out


FRAME = 0.02         # level frames for pauses / held sounds
PAUSE_MIN = float(os.environ.get("V3_PAUSE_MIN", "0.20"))     # this much quiet between two heard sounds = the reciter stopped (a stop, not a madd)
VOWEL_CHARS = set("اوۥۦيَُِ")


DIP_DB = 5.0         # a stop = level this far below the recitation around it (reverb/music never go silent)
DIP_CONTEXT = 1.5    # seconds either side that define "the recitation around it"


def quiet_mask(wave):
    """Per 20 ms frame: True where the reciter is not sounding: PAUSE_DB below the file's loud-speech level, or
    DIP_DB below the loud level of the surrounding +-DIP_CONTEXT s (100 ms smoothed)."""
    hop = int(FRAME * 16000)
    n = len(wave) // hop
    if n == 0:
        return np.zeros(0, bool)
    fr = wave[: n * hop].reshape(n, hop).astype(np.float64)
    db = 10 * np.log10(np.mean(fr ** 2, axis=1) + 1e-12)
    db = np.convolve(db, np.ones(5) / 5, mode="same")
    k = int(DIP_CONTEXT / FRAME)
    # local loud level: 80th percentile of a sliding window, computed on a 0.1 s grid
    step = 5
    grid = np.array([np.percentile(db[max(0, i - k):i + k + 1], 80) for i in range(0, n, step)])
    local = np.repeat(grid, step)[:n]
    return (db < np.percentile(db, 90) - PAUSE_DB) | (db < local - DIP_DB)


def quiet_between(quiet, a, b):
    """Seconds of quiet audio between times a and b."""
    i, j = max(0, int(a / FRAME)), min(len(quiet), int(b / FRAME))
    return float(quiet[i:j].sum()) * FRAME if j > i else 0.0


def merge_held(heard, toks, quiet):
    """A long madd is marked twice by CTC (when it starts and when it ends): two same-vowel units in a row with
    no pause between are one held sound."""
    out = []
    for h in heard:
        p = out[-1] if out else None
        if (p and set(toks[p["id"]]) <= VOWEL_CHARS and set(toks[h["id"]]) <= VOWEL_CHARS
                and toks[p["id"]].strip("َُِ")[:1] == toks[h["id"]].strip("َُِ")[:1]
                and quiet_between(quiet, p["end"], h["start"]) < PAUSE_MIN):
            p["end"] = max(p["end"], h["end"])
            continue
        out.append(dict(h))
    return merge_ghunna(out, toks, pause_before(out, quiet))


GHUNNA_LETTERS = "نم"


def merge_ghunna(heard, toks, gaps):
    """A mushaddad nun/meem (نّ مّ: ghunna 2 counts) is heard as a held nasal with no vowel (ننن) and then its
    release (نَ): with no stop between they are one sound, the reference's ننننَ (phone, Tajweed-v2: إِنَّ held
    1.6 s heard as ننن + نَ; the matcher spent them on two words). gaps[i] = quiet s before heard[i]."""
    ids = {v: k for k, v in toks.items()}
    out, out_gap = [], []
    for h, g in zip(heard, gaps):
        p = out[-1] if out else None
        if p is not None and g < PAUSE_MIN:
            a, b = toks[p["id"]], toks[h["id"]]
            hb = "".join(ch for ch in b if ch not in "َُِ")
            if (len(a) >= 2 and len(set(a)) == 1 and a[0] in GHUNNA_LETTERS and hb and set(hb) == {a[0]}
                    and len(hb) < len(b)):
                for n in (4, 3, 2):
                    m = ids.get(a[0] * n + b[len(hb):])
                    if m is not None:
                        p["id"], p["end"] = m, max(p["end"], h["end"])
                        break
                else:
                    m = None
                if m is not None:
                    continue
        out.append(dict(h))
        out_gap.append(g)
    return out


def pause_before(heard, quiet):
    """[seconds] per heard unit: how long the reciter was quiet right before it (a stop: restarting is normal)."""
    return [quiet_between(quiet, heard[i - 1]["end"], heard[i]["start"]) if i > 0 else 0.0
            for i in range(len(heard))]


def voiced_until(quiet, t, limit):
    """From time t, the time the voice stops (first quiet frame), at most limit: a held madd keeps sounding
    after its CTC mark."""
    i, j = max(0, int(t / FRAME)), min(len(quiet), int(limit / FRAME))
    while i < j and not quiet[i]:
        i += 1
    return max(t, min(limit, i * FRAME))


def hear(model, wave, toks, holes=True):
    mode = os.environ.get("V3_HEAR", "holes" if holes else "stream")
    if mode == "pieces":
        return hear_pieces(model, wave, toks)
    g = units_of(model, wave, toks)
    return recover_holes(model, wave, g, toks) if mode == "holes" else g


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("--model", default="v3")
    a = ap.parse_args()
    toks = load_tokens()
    m = V3(a.model)
    w = audio.load(a.audio)
    t0 = time.time()
    lp = m.log_probs(w)
    dt = time.time() - t0
    g = greedy(lp, toks)
    print("".join(x["ph"] for x in g))
    print(f"\n{len(w)/16000:.1f}s audio, {lp.shape[0]} frames, {dt:.1f}s ({len(w)/16000/dt:.1f}x realtime)")
    json.dump(g[:50], sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
