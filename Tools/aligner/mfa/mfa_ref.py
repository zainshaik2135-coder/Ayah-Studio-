"""Reference forced aligner for the MFA Quran Hafs GMM-HMM (phone/mfa_model.bin from build_assets.py), numpy only,
written so MfaAligner.kt can follow it line by line. Does what `mfa align ... --beam 40 --retry_beam 160` does for
one utterance with the speaker-independent model (final.alimdl), but with an exact Viterbi (no beam):

  features   Kaldi MFCC (13, 23 mel bins 20-7800 Hz, povey window, no energy, snip_edges false) on int16-scale
             samples -> CMVN (means, over the whole recording = one speaker) -> splice +-3 -> LDA 40
  graph      words in order, each with all its dictionary variants; optional silence before, between and after
             words (p 0.19); triphone context from the tree across word and silence boundaries
  scores     acoustic x 0.1; transitions as Kaldi compiles them (transition-scale 1, self-loop-scale 0.1)

    align(feats, words) -> list of (word index or -1 for silence, phone symbol, start frame, end frame)
"""
import math, os, struct
import numpy as np

SR = 16000
AC_SCALE, SELF_SCALE = 0.1, 0.1


# ------------------------------------------------------------------ model

class Model:
    def __init__(self, path):
        b = open(path, "rb").read()
        self.p = 0
        def i32():
            v = struct.unpack_from("<i", b, self.p)[0]; self.p += 4; return v
        def f32():
            v = struct.unpack_from("<f", b, self.p)[0]; self.p += 4; return v
        def f32a(n):
            v = np.frombuffer(b, "<f4", n, self.p).astype(np.float64); self.p += 4 * n; return v
        def s():
            n = i32(); v = b[self.p:self.p + n].decode("utf-8"); self.p += n; return v
        assert b[:4] == b"AYMF"; self.p = 4
        assert i32() == 1
        self.dim, self.mfcc_dim, self.splice = i32(), i32(), i32()
        r, c = i32(), i32()
        self.lda = f32a(r * c).reshape(r, c)
        n_ph = i32()
        self.phones = [s() for _ in range(n_ph)]
        self.phone_id = {p: k for k, p in enumerate(self.phones) if p}
        self.phone2idx = [i32() for _ in range(i32())]
        self.entries = []
        for _ in range(i32()):
            states = []
            for _ in range(i32()):
                pc = i32(); nt = i32()
                states.append((pc, [(i32(), f32()) for _ in range(nt)]))
            self.entries.append(states)
        self.trans = {}
        for _ in range(i32()):
            ph, hs, pdf, n = i32(), i32(), i32(), i32()
            self.trans[(ph, hs, pdf)] = f32a(n)
        self.N, self.P = i32(), i32()
        def emap():
            t = i32()
            if t == 0:
                return None
            if t == 1:
                return ("CE", i32())
            if t == 2:
                key = i32(); ys = frozenset(i32() for _ in range(i32()))
                return ("SE", key, ys, emap(), emap())
            key = i32(); n = i32()
            return ("TE", key, [emap() for _ in range(n)])
        self.tree = emap()
        self.pdfs = []
        for _ in range(i32()):
            g = i32()
            gc = f32a(g); mi = f32a(g * self.dim).reshape(g, self.dim); iv = f32a(g * self.dim).reshape(g, self.dim)
            self.pdfs.append((gc, mi, iv))
        assert i32() == 1
        self.sil_prob = f32()
        assert b[self.p:self.p + 4] == b"END!"

    def pdf_of(self, left, phone, right, pdf_class):
        node = self.tree
        ev = {0: left, 1: phone, 2: right, -1: pdf_class}
        while node is not None:
            if node[0] == "CE":
                return node[1]
            if node[0] == "SE":
                node = node[3] if ev[node[1]] in node[2] else node[4]
            else:
                v = ev[node[1]]
                node = node[2][v] if 0 <= v < len(node[2]) else None
        raise KeyError((left, phone, right, pdf_class))

    def loglik(self, pdf, X):
        gc, mi, iv = self.pdfs[pdf]
        a = gc[None] + X @ mi.T - 0.5 * (X * X) @ iv.T  # [T, G]
        m = a.max(1)
        return m + np.log(np.exp(a - m[:, None]).sum(1))


# ------------------------------------------------------------------ features (Kaldi MFCC)

def _mel_banks(num_bins=23, low=20.0, high=7800.0, nfft=512, sr=SR):
    mel = lambda f: 1127.0 * math.log(1.0 + f / 700.0)
    n = nfft // 2
    fft_bin_width = sr / nfft
    mlo, mhi = mel(low), mel(high)
    delta = (mhi - mlo) / (num_bins + 1)
    banks = np.zeros((num_bins, n))
    for b in range(num_bins):
        left, center, right = mlo + b * delta, mlo + (b + 1) * delta, mlo + (b + 2) * delta
        for i in range(n):
            m = mel(fft_bin_width * i)
            if left < m < right:
                banks[b, i] = (m - left) / (center - left) if m <= center else (right - m) / (right - center)
    return banks


def _dct(n_ceps=13, n_bins=23):
    d = np.zeros((n_ceps, n_bins))
    for k in range(n_ceps):
        for j in range(n_bins):
            d[k, j] = math.cos(math.pi / n_bins * (j + 0.5) * k)
        d[k] *= math.sqrt(2.0 / n_bins) if k > 0 else math.sqrt(1.0 / n_bins)
    return d


BANKS = _mel_banks()
DCT = _dct()
LIFTER = np.array([1.0 + 0.5 * 22 * math.sin(math.pi * i / 22) for i in range(13)])
WINDOW = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(400) / 399)) ** 0.85


def mfcc(wave):
    """wave: float samples in [-1, 1] at 16 kHz -> [T, 13] Kaldi MFCC (as MFA computes it on int16 audio)."""
    x = np.asarray(wave, np.float64) * 32768.0
    N = len(x)
    T = (N + 80) // 160
    idx = np.arange(T)[:, None] * 160 - 120 + np.arange(400)[None]
    idx = np.where(idx < 0, -idx - 1, idx)
    idx = np.where(idx >= N, 2 * N - 1 - idx, idx)
    fr = x[idx]
    fr = fr - fr.mean(1, keepdims=True)
    pre = fr.copy()
    pre[:, 1:] = fr[:, 1:] - 0.97 * fr[:, :-1]
    pre[:, 0] = fr[:, 0] - 0.97 * fr[:, 0]
    pre *= WINDOW
    spec = np.abs(np.fft.rfft(pre, 512)) ** 2  # [T, 257]
    mel = spec[:, :256] @ BANKS.T
    mel = np.log(np.maximum(mel, np.finfo(np.float32).eps))
    return (mel @ DCT.T) * LIFTER


def lda_feats(model, mf, cmvn_mean):
    x = mf - cmvn_mean
    T = len(x)
    c = model.splice
    pad = np.concatenate([np.repeat(x[:1], c, 0), x, np.repeat(x[-1:], c, 0)])
    sp = np.concatenate([pad[k:k + T] for k in range(2 * c + 1)], axis=1)  # [T, 91]
    return sp @ model.lda.T


# ------------------------------------------------------------------ graph + Viterbi

def build_graph(model, words):
    """words: list of variants (each a list of phone ids). Returns phone nodes, edges, start/end weights."""
    sil = model.phone_id["sil"]
    lp, lq = math.log(model.sil_prob), math.log(1.0 - model.sil_prob)
    nodes = []  # (phone, word index or -1)
    edges = {}  # (a, b) -> weight
    starts, ends = {}, {}
    firsts, lasts = [], []
    for wi, variants in enumerate(words):
        f, l = [], []
        for v in variants:
            prev = None
            for k, ph in enumerate(v):
                nodes.append((ph, wi, k))
                cur = len(nodes) - 1
                if prev is not None:
                    edges[(prev, cur)] = 0.0
                else:
                    f.append(cur)
                prev = cur
            l.append(prev)
        firsts.append(f); lasts.append(l)
    W = len(words)
    for j in range(W + 1):
        nodes.append((sil, -1, j))
        s = len(nodes) - 1
        left = lasts[j - 1] if j > 0 else None
        right = firsts[j] if j < W else None
        if left is None:
            starts[s] = lp
        else:
            for a in left:
                edges[(a, s)] = lp
        if right is None:
            ends[s] = 0.0
        else:
            for b in right:
                edges[(s, b)] = 0.0
        if left is None and right is not None:
            for b in right:
                starts[b] = lq
        elif right is None and left is not None:
            for a in left:
                ends[a] = lq
        elif left is not None and right is not None:
            for a in left:
                for b in right:
                    edges[(a, b)] = lq
    return nodes, edges, starts, ends


def align(model, feats, words):
    nodes, edges, starts, ends = build_graph(model, words)
    preds = {i: [] for i in range(len(nodes))}
    succs = {i: [] for i in range(len(nodes))}
    for (a, b), w in edges.items():
        preds[b].append((a, w)); succs[a].append((b, w))
    START, END = -1, -2
    # triphones: (pred node or START, node, succ node or END)
    tri, tri_id = [], {}
    for a in range(len(nodes)):
        ps = [p for p, _ in preds[a]] + ([START] if a in starts else [])
        ns = [n for n, _ in succs[a]] + ([END] if a in ends else [])
        for p in ps:
            for n in ns:
                tri_id[(p, a, n)] = len(tri); tri.append((p, a, n))
    ph = lambda k: 0 if k < 0 else nodes[k][0]
    # HMM states
    st_tri, st_k, st_pdf, st_self, st_exit = [], [], [], [], []
    first_state = []
    intra = []  # (src, dst, w)
    for t, (p, a, n) in enumerate(tri):
        phone = nodes[a][0]
        entry = model.entries[model.phone2idx[phone]]
        K = len([s for s in entry if s[0] >= 0])
        base = len(st_tri)
        first_state.append(base)
        for k in range(K):
            pdf = model.pdf_of(ph(p), phone, ph(n), entry[k][0])
            lps = model.trans[(phone, k, pdf)]
            dsts = [d for d, _ in entry[k][1]]
            p_self = math.exp(lps[dsts.index(k)]) if k in dsts else 0.0
            ex = -math.inf
            for j, d in enumerate(dsts):
                w = lps[j]
                if d == k:
                    w = SELF_SCALE * w
                elif p_self > 0:
                    w = w - math.log(1 - p_self) + SELF_SCALE * math.log(1 - p_self)
                if d == K:
                    ex = w
                elif d == k:
                    st_self_w = w
                else:
                    intra.append((base + k, base + d, w))
            st_tri.append(t); st_k.append(k); st_pdf.append(pdf)
            st_self.append(st_self_w if k in dsts else -math.inf)
            st_exit.append(ex)
    S = len(st_tri)
    last_state = first_state[1:] + [S]  # exclusive end of each triphone's states
    arcs = [[] for _ in range(S)]  # incoming (src, w)
    for s, d, w in intra:
        arcs[d].append((s, w))
    for s in range(S):
        if st_self[s] > -math.inf:
            arcs[s].append((s, st_self[s]))
    for t1, (p, a, n) in enumerate(tri):
        if n < 0:
            continue
        w_edge = next(w for b, w in succs[a] if b == n)
        for m in [x for x, _ in succs[n]] + ([END] if n in ends else []):
            t2 = tri_id[(a, n, m)]
            for k in range(first_state[t1], last_state[t1]):
                if st_exit[k] > -math.inf:
                    arcs[first_state[t2]].append((k, st_exit[k] + w_edge))
    start_w = np.full(S, -np.inf)
    for t, (p, a, n) in enumerate(tri):
        if p == START:
            start_w[first_state[t]] = starts[a]
    end_w = np.full(S, -np.inf)
    for t, (p, a, n) in enumerate(tri):
        if n == END:
            for k in range(first_state[t], last_state[t]):
                if st_exit[k] > -math.inf:
                    end_w[k] = st_exit[k] + ends[a]
    # acoustic scores
    T = len(feats)
    pdf_set = sorted(set(st_pdf))
    ll = {pdf: model.loglik(pdf, feats) for pdf in pdf_set}
    ac = np.stack([ll[p] for p in st_pdf], 1) * AC_SCALE  # [T, S]
    # Viterbi
    src = [np.array([x for x, _ in arcs[d]], np.int64) for d in range(S)]
    wts = [np.array([w for _, w in arcs[d]]) for d in range(S)]
    delta = start_w + ac[0]
    back = np.zeros((T, S), np.int32)
    for t in range(1, T):
        new = np.full(S, -np.inf)
        for d in range(S):
            if len(src[d]):
                c = delta[src[d]] + wts[d]
                j = int(np.argmax(c))
                new[d] = c[j]; back[t, d] = src[d][j]
        delta = new + ac[t]
    final = delta + end_w
    s = int(np.argmax(final))
    best = final[s]
    if not np.isfinite(best):
        return None, None
    path = np.zeros(T, np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = s
        s = back[t, s]
    # segments: a new phone starts where the triphone changes or the state goes back to 0 from an exit
    segs = []
    prev_tri, prev_k = None, None
    for t in range(T):
        s = path[t]; tr, k = st_tri[s], st_k[s]
        new_phone = tr != prev_tri or (k <= prev_k and not (k == prev_k and st_self[s] > -math.inf))
        if new_phone:
            a = tri[tr][1]
            segs.append([nodes[a][1], model.phones[nodes[a][0]], t, t + 1, nodes[a][2]])
        else:
            segs[-1][3] = t + 1
        prev_tri, prev_k = tr, k
    total_ll = float(sum(ll[st_pdf[path[t]]][t] for t in range(T)))
    return segs, total_ll / T


class Aligner:
    def __init__(self, phone_dir):
        self.model = Model(os.path.join(phone_dir, "mfa_model.bin"))
        self.dic = {}
        for line in open(os.path.join(phone_dir, "mfa_dict.txt"), encoding="utf-8"):
            w, p = line.rstrip("\n").split("\t")
            self.dic.setdefault(w, []).append([self.model.phone_id[x] for x in p.split()])
        self.ayahs = {}
        for line in open(os.path.join(phone_dir, "mfa_ayahs.txt"), encoding="utf-8"):
            key, words, wm = line.rstrip("\n").split("\t")
            s, a = map(int, key.split())
            self.ayahs[(s, a)] = (words.split(), list(map(int, wm.split())))
        self.rules = {}
        for line in open(os.path.join(phone_dir, "mfa_rules.txt"), encoding="utf-8"):
            s, a, w, sym, golden, rule = line.split()
            self.rules.setdefault((int(s), int(a), int(w)), []).append((sym, int(golden), rule))

    def align_words(self, wave_seg, mfa_words, cmvn_mean):
        mf = mfcc(wave_seg)
        feats = lda_feats(self.model, mf, cmvn_mean)
        return align(self.model, feats, [self.dic[w] for w in mfa_words])
