"""Reference pipeline for Cohere Transcribe 2 Nano on our own ONNX graphs (export_nano.py): numpy + onnxruntime
only, written so the Kotlin port (NanoModel.kt) can follow it line by line. No transformers at run time.

    features(wave)            normalized log-mel [T, 128] (processor without dither; only the valid frames)
    split_chunks(wave)        <=35 s pieces cut at the quietest 0.1 s of the last 5 s (as the processor)
    Nano(model_dir).transcribe(wave) -> {"text", "words": [(word, start, end)]}   times in seconds

Word times: CTC forced alignment of the transcript's alignment-tokenizer labels on the 80 ms head, then the word
boundary head places each start/end within 48 frames (10 ms) (processor._align_row / _time_words).
"""
import json, math, os, re, unicodedata
import numpy as np
import onnxruntime as ort

SR = 16000
HOP, NFFT, WIN = 160, 512, 400
LOG_GUARD, EPS = 2.0 ** -24, 1e-5
SUB = 8
WB_WINDOW, WB_PENALTY, WB_MIN = 48, 0.05, 6


def mel_filters(model_dir):
    path = os.path.join(model_dir, "onnx", "nano_mel.f32")
    if os.path.exists(path):
        return np.fromfile(path, np.float32).reshape(128, NFFT // 2 + 1)
    from transformers.audio_utils import mel_filter_bank
    m = mel_filter_bank(num_frequency_bins=NFFT // 2 + 1, num_mel_filters=128, min_frequency=0.0, max_frequency=SR / 2,
                        sampling_rate=SR, norm="slaney", mel_scale="slaney", dtype=np.float32).T  # [128, 257]
    m = np.ascontiguousarray(m, np.float32)
    m.tofile(path)
    return m


def features(wave, mel):
    x = np.asarray(wave, np.float64)
    x = np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]])
    n_valid = len(x) // HOP
    pad = np.pad(x, (NFFT // 2, NFFT // 2))
    n = np.arange(WIN)
    win = 0.5 - 0.5 * np.cos(2 * np.pi * n / (WIN - 1))  # hann, periodic=False
    w = np.zeros(NFFT); w[(NFFT - WIN) // 2:(NFFT - WIN) // 2 + WIN] = win
    idx = np.arange(n_valid)[:, None] * HOP + np.arange(NFFT)[None]
    spec = np.abs(np.fft.rfft(pad[idx] * w, NFFT)) ** 2  # [T, 257]
    m = np.log(spec @ mel.T.astype(np.float64) + LOG_GUARD)  # [T, 128]
    mean = m.mean(0)
    std = np.sqrt(((m - mean) ** 2).sum(0) / max(1, n_valid - 1))
    return ((m - mean) / (std + EPS)).astype(np.float32)


def split_chunks(wave, max_s=35.0, ctx_s=5.0, win=1600):
    size, ctx, total = int(max_s * SR), int(ctx_s * SR), len(wave)
    if total / SR <= max_s - ctx_s:
        return [(0, total)]
    out, i = [], 0
    while i < total:
        if i + size >= total:
            out.append((i, total)); break
        a, b = max(i, i + size - ctx), min(i + size, total)
        seg = wave[a:b]
        cut = (a + b) // 2
        if len(seg) > win:
            best = float("inf")
            for k in range(0, len(seg) - win, win):
                e = math.sqrt(float(np.mean(seg[k:k + win].astype(np.float64) ** 2)))
                if e < best:
                    best, cut = e, a + k
        cut = max(i + 1, min(cut, total))
        out.append((i, cut)); i = cut
    return [(s, e) for s, e in out if e > s]


class BPE:
    """SentencePiece-style BPE with byte fallback (HF tokenizers' BPE model), for the CTC labels of a word."""
    PUNCT = re.compile(r"[\u0000-\u001f\u007f-\u009f]")

    def __init__(self, path):
        d = json.load(open(path, encoding="utf-8"))
        m = d["model"]
        self.vocab = m["vocab"]
        merges = [tuple(x.split(" ")) if isinstance(x, str) else tuple(x) for x in m["merges"]]
        self.rank = {p: r for r, p in enumerate(merges)}

    @staticmethod
    def normalize(word):
        # alignment tokenizer normalizer: whitespace -> space, drop control/punctuation/symbols (no digits here),
        # strip, NFKC (precompiled charsmap), prepend the word-start marker, spaces -> marker
        s = unicodedata.normalize("NFKC", word).casefold()
        s = "".join(c for c in s if not unicodedata.category(c)[0] in "CPS")
        s = unicodedata.normalize("NFKC", s.strip())
        return "▁" + s.replace(" ", "▁")

    def encode(self, word):
        s = self.normalize(word)
        parts = []
        for c in s:
            if c in self.vocab:
                parts.append(c)
            else:
                parts += ["<0x%02X>" % b for b in c.encode("utf-8")]
        while len(parts) > 1:
            best, bi = None, -1
            for i in range(len(parts) - 1):
                r = self.rank.get((parts[i], parts[i + 1]))
                if r is not None and (best is None or r < best):
                    best, bi = r, i
            if bi < 0:
                break
            parts[bi:bi + 2] = [parts[bi] + parts[bi + 1]]
        return [self.vocab.get(p, 0) for p in parts]


def ctc_forced_align(logp, labels, blank):
    """Viterbi CTC alignment (torchaudio.functional.forced_align): best frame label path."""
    T = logp.shape[0]
    ext = [blank]
    for l in labels:
        ext += [l, blank]
    S = len(ext)
    neg = -1e30
    dp = np.full((T, S), neg)
    bp = np.zeros((T, S), np.int32)
    dp[0, 0] = logp[0, ext[0]]
    if S > 1:
        dp[0, 1] = logp[0, ext[1]]
    for t in range(1, T):
        for s in range(S):
            best, arg = dp[t - 1, s], s
            if s >= 1 and dp[t - 1, s - 1] > best:
                best, arg = dp[t - 1, s - 1], s - 1
            if s >= 2 and ext[s] != blank and ext[s] != ext[s - 2] and dp[t - 1, s - 2] > best:
                best, arg = dp[t - 1, s - 2], s - 2
            if best > neg / 2:
                dp[t, s] = best + logp[t, ext[s]]
                bp[t, s] = arg
    s = S - 1 if S == 1 or dp[T - 1, S - 1] >= dp[T - 1, S - 2] else S - 2
    path = [0] * T
    for t in range(T - 1, -1, -1):
        path[t] = ext[s]
        s = bp[t, s] if t > 0 else s
    return path


def ctc_forced_align_fast(logp, labels, blank):
    """Same as ctc_forced_align, vectorized over states."""
    T = logp.shape[0]
    ext = np.full(2 * len(labels) + 1, blank, np.int64)
    ext[1::2] = labels
    S = len(ext)
    neg = -1e30
    skip_ok = np.zeros(S, bool)
    skip_ok[2:] = (ext[2:] != blank) & (ext[2:] != ext[:-2])
    dp = np.full(S, neg)
    dp[0] = logp[0, ext[0]]
    if S > 1:
        dp[1] = logp[0, ext[1]]
    bps = np.zeros((T, S), np.int8)  # 0 stay, 1 from s-1, 2 from s-2
    for t in range(1, T):
        c0 = dp
        c1 = np.concatenate([[neg], dp[:-1]])
        c2 = np.where(skip_ok, np.concatenate([[neg, neg], dp[:-2]]), neg)
        stack = np.stack([c0, c1, c2])
        arg = np.argmax(stack, 0)  # ties -> stay first, as the loop above
        best = stack[arg, np.arange(S)]
        dp = np.where(best > neg / 2, best + logp[t, ext], neg)
        bps[t] = arg
    s = S - 1 if S == 1 or dp[S - 1] >= dp[S - 2] else S - 2
    path = np.zeros(T, np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = ext[s]
        if t > 0:
            s -= int(bps[t, s])
    return path.tolist()


def merge_spans(path, blank):
    """torchaudio.functional.merge_tokens: one (start, end) per run of the same non-blank label."""
    spans, t = [], 0
    while t < len(path):
        if path[t] == blank:
            t += 1; continue
        s = t
        while t + 1 < len(path) and path[t + 1] == path[s]:
            t += 1
        spans.append((s, t + 1)); t += 1
    return spans


def place_word_boundaries(start_scores, end_scores, anchors, window, penalty, min_duration):
    """Port of processor._place_word_boundaries."""
    if not anchors:
        return []
    num_positions = len(start_scores)
    unreachable = -1e18
    prev_start = prev_values = prev_best = prev_best_index = None
    back = []
    for boundary in range(2 * len(anchors)):
        anchor = anchors[boundary // 2][boundary % 2]
        low = int(max(0, math.floor(anchor - window)))
        high = int(min(num_positions - 1, math.ceil(anchor + window)))
        if low > high:
            return None
        positions = np.arange(low, high + 1)
        scores = (start_scores if boundary % 2 == 0 else end_scores)[low:high + 1] - penalty * np.abs(positions - anchor)
        if prev_values is None:
            values = scores
            back.append(None)
        else:
            gap = min_duration if boundary % 2 == 1 else 0
            latest = np.minimum(positions - gap, prev_start + len(prev_values) - 1) - prev_start
            reachable = latest >= 0
            latest = np.clip(latest, 0, None)
            best = np.where(reachable, prev_best[latest], unreachable)
            values = np.where(best > unreachable / 2, scores + best, unreachable)
            back.append((prev_start, np.where(reachable, prev_best_index[latest], 0)))
        if values.max() < unreachable / 2:
            return None
        prev_start, prev_values = low, values
        prev_best = np.maximum.accumulate(values)
        idx = np.arange(len(values))
        prev_best_index = np.maximum.accumulate(np.where(values >= prev_best, idx, 0))
    position = prev_start + int(np.argmax(prev_values))
    path = [position]
    window_start = prev_start
    for boundary in range(2 * len(anchors) - 1, 0, -1):
        start, index = back[boundary]
        position = start + int(index[position - window_start])
        window_start = start
        path.append(position)
    path.reverse()
    return [(path[2 * w], path[2 * w + 1]) for w in range(len(anchors))]


class Nano:
    def __init__(self, model_dir, enc="encoder.onnx", dec="decoder.onnx", threads=4):
        o = ort.SessionOptions(); o.intra_op_num_threads = threads
        d = os.path.join(model_dir, "onnx")
        self.enc = ort.InferenceSession(os.path.join(d, enc), o, providers=["CPUExecutionProvider"])
        self.dec = ort.InferenceSession(os.path.join(d, dec), o, providers=["CPUExecutionProvider"])
        self.cfg = json.load(open(os.path.join(d, "nano_config.json"), encoding="utf-8"))
        self.mel = mel_filters(model_dir)
        tok = json.load(open(os.path.join(model_dir, "tokenizer.json"), encoding="utf-8"))
        self.pieces = {i: p for p, i in tok["model"]["vocab"].items()}
        self.special = set()
        for a in tok["added_tokens"]:
            self.pieces[a["id"]] = a["content"]
            if a["special"]:
                self.special.add(a["id"])
        self.bpe = BPE(os.path.join(model_dir, "alignment_tokenizer", "tokenizer.json"))

    def decode_ids(self, ids):
        out, buf = [], bytearray()
        for i in ids:
            if i in self.special:
                continue
            p = self.pieces.get(i, "")
            if re.fullmatch(r"<0x[0-9A-F]{2}>", p):
                buf.append(int(p[3:5], 16)); continue
            if buf:
                out.append(buf.decode("utf-8", "replace")); buf = bytearray()
            out.append(p)
        if buf:
            out.append(buf.decode("utf-8", "replace"))
        return "".join(out).replace("▁", " ").strip()

    def greedy(self, ck, cv):
        L, kvh, hd = self.cfg["layers"], self.cfg["kv_heads"], self.cfg["head_dim"]
        pk = np.zeros((L, 1, kvh, 0, hd), np.float32); pv = pk.copy()
        ids = list(self.cfg["prompt_ids"])
        step = np.array([ids], np.int64)
        out = []
        for _ in range(self.cfg["max_tokens"]):
            logits, pk, pv = self.dec.run(None, {"ids": step, "past_k": pk, "past_v": pv, "cross_k": ck, "cross_v": cv})
            nxt = int(np.argmax(logits[0]))
            if nxt == self.cfg["eos_id"]:
                break
            out.append(nxt)
            step = np.array([[nxt]], np.int64)
        return out

    def piece(self, wave):
        feats = features(wave, self.mel)
        ck, cv, ctc, bound = self.enc.run(None, {"feats": feats[None]})
        ids = self.greedy(ck, cv)
        text = self.decode_ids(ids)
        words = self.time_words(text, ctc[0], bound[0], feats.shape[0])
        return text, words, ids

    def time_words(self, text, ctc, bound, n_spec):
        blank = self.cfg["ctc_blank"]
        words = []
        for w in unicodedata.normalize("NFKC", text).split():
            labels = [l for l in self.bpe.encode(w) if l != blank]
            words.append((w, labels))
        labels = [l for _, ls in words for l in ls]
        if not labels:
            return []
        repeats = sum(a == b for a, b in zip(labels, labels[1:]))
        nf = ctc.shape[0]
        split = next((p for p in (1, 2) if nf * p >= len(labels) + repeats), None)
        if split is None:
            return []
        lp = ctc.astype(np.float64)
        if split > 1:
            lp = np.repeat(lp, split, axis=0)
        path = ctc_forced_align_fast(lp, labels, blank)
        step = SUB // split
        spans = [(s * step, e * step) for s, e in merge_spans(path, blank)]
        it = iter(spans)
        wspans = []
        for w, ls in words:
            sp = [next(it) for _ in ls]
            if sp:
                wspans.append((w, sp[0][0], sp[-1][1]))
        hop = HOP / SR
        sc = np.concatenate([bound.astype(np.float64), bound[-1:].astype(np.float64)])
        b = place_word_boundaries(sc[:, 0], sc[:, 1], [(s, e) for _, s, e in wspans], WB_WINDOW, WB_PENALTY, WB_MIN)
        if b is None:
            return [(w, s * hop, min(e, n_spec) * hop) for w, s, e in wspans]
        return [(w, s * hop, e * hop) for (w, _, _), (s, e) in zip(wspans, b)]

    def transcribe(self, wave):
        texts, words = [], []
        for a, b in split_chunks(wave):
            text, ws, _ = self.piece(wave[a:b])
            off = a / SR
            if text:
                texts.append(text)
            words += [(w, round(off + s, 2), round(off + e, 2)) for w, s, e in ws]
        return {"text": " ".join(texts), "words": words}
