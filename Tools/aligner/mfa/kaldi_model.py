"""Minimal readers for the Kaldi binary files of an MFA 3 GMM-HMM acoustic model (Quran-Lab/mfa-quran-hafs):
final.alimdl / final.mdl (TransitionModel + AmDiagGmm), tree (ContextDependency) and lda.mat (Matrix).
No Kaldi needed. Formats follow Kaldi's Write() methods (binary mode, "\\0B" header).
"""
import struct
import numpy as np


class Reader:
    def __init__(self, path):
        self.b = open(path, "rb").read()
        assert self.b[:2] == b"\0B", f"{path}: not a Kaldi binary file"
        self.p = 2

    def token(self):
        e = self.b.index(b" ", self.p)
        t = self.b[self.p:e].decode()
        self.p = e + 1
        return t

    def expect(self, t):
        got = self.token()
        assert got == t, f"expected {t}, got {got} at {self.p}"

    def peek_token(self):
        e = self.b.index(b" ", self.p)
        return self.b[self.p:e].decode(errors="replace")

    def int32(self):
        # size byte 4 = signed int32, -4 (252) = unsigned 32-bit (Kaldi writes the sign of the type)
        sz = self.b[self.p]
        assert sz in (4, 252), f"int32 size byte {sz} at {self.p}"
        v = struct.unpack_from("<i" if sz == 4 else "<I", self.b, self.p + 1)[0]
        self.p += 5
        return v

    def float32(self):
        assert self.b[self.p] == 4
        v = struct.unpack_from("<f", self.b, self.p + 1)[0]
        self.p += 5
        return v

    def int_vector(self):
        assert self.b[self.p] == 4
        n = struct.unpack_from("<i", self.b, self.p + 1)[0]
        v = np.frombuffer(self.b, "<i4", n, self.p + 5).copy()
        self.p += 5 + 4 * n
        return v

    def vector(self):
        t = self.token()
        assert t in ("FV", "DV"), t
        n = self.int32()
        dt, sz = ("<f4", 4) if t == "FV" else ("<f8", 8)
        v = np.frombuffer(self.b, dt, n, self.p).astype(np.float64)
        self.p += sz * n
        return v

    def matrix(self):
        t = self.token()
        assert t in ("FM", "DM"), t
        r, c = self.int32(), self.int32()
        dt, sz = ("<f4", 4) if t == "FM" else ("<f8", 8)
        m = np.frombuffer(self.b, dt, r * c, self.p).reshape(r, c).astype(np.float64)
        self.p += sz * r * c
        return m


def read_topology(r):
    r.expect("<Topology>")
    phones = r.int_vector()
    phone2idx = r.int_vector()
    n = r.int32()
    is_hmm = True
    if n == -1:  # extended format with self-loop pdf classes
        is_hmm = False
        n = r.int32()
    entries = []
    for _ in range(n):
        ns = r.int32()
        states = []
        for _ in range(ns):
            fpc = r.int32()
            spc = r.int32() if not is_hmm else fpc
            nt = r.int32()
            trans = [(r.int32(), r.float32()) for _ in range(nt)]
            states.append({"forward_pdf_class": fpc, "self_loop_pdf_class": spc, "trans": trans})
        entries.append(states)
    r.expect("</Topology>")
    return {"phones": phones.tolist(), "phone2idx": phone2idx.tolist(), "entries": entries, "is_hmm": is_hmm}


def read_model(path):
    """TransitionModel + AmDiagGmm."""
    r = Reader(path)
    r.expect("<TransitionModel>")
    topo = read_topology(r)
    tag = r.token()
    assert tag in ("<Triples>", "<Tuples>"), tag
    n = r.int32()
    tuples = []
    for _ in range(n):
        ph, hs, fp = r.int32(), r.int32(), r.int32()
        sp = r.int32() if tag == "<Tuples>" else fp
        tuples.append((ph, hs, fp, sp))
    r.expect("</Triples>" if tag == "<Triples>" else "</Tuples>")
    r.expect("<LogProbs>")
    log_probs = r.vector()
    r.expect("</LogProbs>")
    r.expect("</TransitionModel>")
    r.expect("<DIMENSION>")
    dim = r.int32()
    r.expect("<NUMPDFS>")
    npdf = r.int32()
    pdfs = []
    for _ in range(npdf):
        t0 = r.token(); assert t0 in ("<DiagGMMBegin>", "<DiagGMM>"), t0
        g = {}
        while True:
            t = r.token()
            if t in ("<DiagGMMEnd>", "</DiagGMM>"):
                break
            if t == "<GCONSTS>":
                g["gconsts"] = r.vector()
            elif t == "<WEIGHTS>":
                g["weights"] = r.vector()
            elif t == "<MEANS_INVVARS>":
                g["means_invvars"] = r.matrix()
            elif t == "<INV_VARS>":
                g["inv_vars"] = r.matrix()
            else:
                raise ValueError(t)
        pdfs.append(g)
    # transition ids: per tuple, one per transition out of its hmm state, numbered from 1 in tuple order
    trans_logp = []
    tid = 1
    for (ph, hs, fp, sp) in tuples:
        entry = topo["entries"][topo["phone2idx"][ph]]
        nt = len(entry[hs]["trans"])
        trans_logp.append(log_probs[tid:tid + nt].copy())
        tid += nt
    assert tid == len(log_probs), (tid, len(log_probs))
    return {"topo": topo, "tuples": tuples, "trans_logp": trans_logp, "dim": dim, "pdfs": pdfs}


def read_event_map(r):
    t = r.token()
    if t == "NULL":
        return None
    if t == "CE":
        return ("CE", r.int32())
    if t == "SE":
        key = r.int32()
        yes = set(r.int_vector().tolist())
        r.expect("{")
        y = read_event_map(r)
        n = read_event_map(r)
        r.expect("}")
        return ("SE", key, yes, y, n)
    if t == "TE":
        key = r.int32()
        size = r.int32()
        r.expect("(")
        table = [read_event_map(r) for _ in range(size)]
        r.expect(")")
        return ("TE", key, table)
    raise ValueError(t)


def read_tree(path):
    r = Reader(path)
    r.expect("ContextDependency")
    N, P = r.int32(), r.int32()
    r.expect("ToPdf")
    emap = read_event_map(r)
    r.expect("EndContextDependency")
    return {"N": N, "P": P, "map": emap}


def tree_lookup(node, event):
    """event: dict key -> value (0..N-1 phones in context positions, -1 pdf class). Returns pdf id or None."""
    while node is not None:
        if node[0] == "CE":
            return node[1]
        if node[0] == "SE":
            node = node[3] if event[node[1]] in node[2] else node[4]
        else:
            v = event[node[1]]
            node = node[2][v] if 0 <= v < len(node[2]) else None
    return None


def read_matrix(path):
    return Reader(path).matrix()
