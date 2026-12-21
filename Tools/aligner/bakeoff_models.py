"""Quick bake-off: quran-asr-tiny (original, our run 1) vs HisnLabs Tajweed-v2 on the aligner test sets.
Per ayah (truth boundaries known): error rate vs the model's own reference script, a half-ayah cut
(does the model invent the rest from memory?), and ayah-boundary placement by forced alignment.
"""
import glob, json, os, sys, tempfile, time
import numpy as np, onnxruntime as ort, Levenshtein

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
sys.path.insert(0, os.path.join(ROOT, "Tools", "aligner"))
TJ = os.path.join(ROOT, "AssetSources", "models", "hisnlabs-tajweed-v2")
sys.path.insert(0, TJ)
from qalign import audio, acoustic as ac, ctc  # noqa
from qalign.quran import Quran, normalize_word  # noqa
import imam  # noqa
from quran_transcript import Aya  # noqa
from faster_whisper.feature_extractor import FeatureExtractor  # noqa

SR = 16000
Q = Quran()


class Tiny:
    step = 0.04
    def __init__(self, name, path):
        self.name, self.a = name, ac.Acoustic(path, threads=2)
    def ref(self, s, a):
        return [x for x in (normalize_word(w) for w in Q.ayah_text[(s, a)]) if x]
    def ids(self, words):
        return [ac.TOKEN_ID[c] for w in words for c in w]
    def lp(self, wave):
        return ctc.blank_or_space(self.a.log_probs(wave))  # separator folded into blank
    def time(self, j):
        return ac.frame_time(j)


class Tajweed:
    step = 0.02
    LEAD = int(SR * 0.4)
    def __init__(self):
        self.name = "tajweed-v2"
        meta = json.load(open(os.path.join(TJ, "config.json"), encoding="utf-8"))
        self.ph = meta["phonemes"]
        self.pid = {p: i + 1 for i, p in enumerate(self.ph)}
        o = ort.SessionOptions(); o.intra_op_num_threads = 2
        self.s = ort.InferenceSession(os.path.join(TJ, "onnx", "model-int8.onnx"), o, providers=["CPUExecutionProvider"])
        self.fe = FeatureExtractor(feature_size=80)
        self.cache = {}
    def ref(self, s, a):
        if (s, a) not in self.cache:
            self.cache[(s, a)] = imam.expected(Aya(s, a).get().uthmani.split(" ")).phonemes.replace(" ", "")
        return [self.cache[(s, a)]]
    def ids(self, words):
        return [self.pid[c] for w in words for c in w if c in self.pid]
    def _run(self, x):
        x = np.concatenate([np.zeros(self.LEAD, np.float32), x, np.zeros(self.LEAD, np.float32)])
        mel = self.fe(x, padding=0)
        mel = mel[:, : min(3000, mel.shape[1] // 2 * 2)]
        lp = self.s.run(None, {"mel": mel[None].astype(np.float32), "riwaya": np.array([0], np.int64)})[0][0]
        lead = int(round(0.4 / self.step))
        n = int(len(x) / SR / self.step) - 2 * lead
        return lp[lead:lead + n]
    def lp(self, wave):
        n = max(1, int(np.ceil(len(wave) / (28 * SR))))  # whisper encoder: at most 30 s per call
        bounds = np.linspace(0, len(wave), n + 1).astype(int)
        # each chunk an even number of 20 ms frames so concatenation keeps time
        out = []
        for a, b in zip(bounds, bounds[1:]):
            out.append(self._run(wave[a:b]))
        return np.concatenate(out)
    def time(self, j):
        return (j + 0.5) * self.step


def greedy(lp):
    ids = lp.argmax(-1)
    out, prev = [], 0
    for i in ids:
        if i != prev and i != 0:
            out.append(int(i))
        prev = i
    return out


def align(lp, toks):
    """CTC Viterbi: first and last frame of every token, or None."""
    S = [0]
    for t in toks:
        S += [t, 0]
    S = np.array(S); T, L = lp.shape[0], len(S)
    if T < len(toks) or not toks:
        return None
    NEG = -1e9
    skip = np.zeros(L, bool); skip[2:] = (S[2:] != 0) & (S[2:] != S[:-2])
    e = lp[:, S]
    al = np.full(L, NEG, np.float32); al[0], al[1] = e[0, 0], e[0, 1]
    back = np.zeros((T, L), np.int8)
    for t in range(1, T):
        one = np.concatenate([[NEG], al[:-1]]); two = np.where(skip, np.concatenate([[NEG, NEG], al[:-2]]), NEG)
        st = np.stack([al, one, two]); c = st.argmax(0)
        al = st[c, np.arange(L)] + e[t]; back[t] = c
    s = L - 1 if al[L - 1] >= al[L - 2] else L - 2
    first, last = [None] * len(toks), [None] * len(toks)
    for t in range(T - 1, -1, -1):
        if s % 2 == 1:
            k = s // 2; first[k] = t
            if last[k] is None: last[k] = t
        s -= int(back[t, s])
    return first, last


def main():
    models = [Tiny("tiny-orig", os.path.join(ROOT, "AssetSources", "models", "quran-asr-tiny", "model.int8.onnx")),
              Tiny("tiny-run1", os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "training-state", "runs", "1",
                                             "state", "export", "model.int8.onnx")),
              Tajweed()]
    base = os.path.join(tempfile.gettempdir(), "AyahAligner")
    rows = []
    for setname in ["testset", "hard/echo", "hard/live"]:
        for tf in sorted(glob.glob(os.path.join(base, setname, "*.truth.json"))):
            t = json.load(open(tf, encoding="utf-8"))
            wave = audio.load(tf.replace(".truth.json", ".wav"))
            segs = t["segments"]
            for m in models:
                st = {"err": 0, "ref": 0, "half_hyp": 0, "half_ref": 0, "bnd": [], "sec": 0.0, "dur": 0.0}
                for i, g in enumerate(segs):
                    if g["kind"] != "quran":
                        continue
                    x = wave[int(g["start"] * SR):int(g["end"] * SR)]
                    ref = m.ids(m.ref(g["surah"], g["ayah"]))
                    t0 = time.perf_counter(); lp = m.lp(x); st["sec"] += time.perf_counter() - t0; st["dur"] += len(x) / SR
                    hyp = greedy(lp)
                    st["err"] += Levenshtein.distance(hyp, ref); st["ref"] += len(ref)
                    if g["end"] - g["start"] >= 4:  # first half only: an honest model hears about half the script
                        h = greedy(m.lp(x[: len(x) // 2]))
                        st["half_hyp"] += len(h); st["half_ref"] += len(ref)
                    # boundary with the next ayah
                    if i + 1 < len(segs) and segs[i + 1]["kind"] == "quran" and segs[i + 1]["end"] - g["start"] <= 45:
                        n = segs[i + 1]
                        a0, b0 = g["start"], n["end"]
                        lp2 = m.lp(wave[int(a0 * SR):int(b0 * SR)])
                        r1, r2 = ref, m.ids(m.ref(n["surah"], n["ayah"]))
                        res = align(lp2, r1 + r2)
                        if res:
                            first, last = res
                            end1 = a0 + m.time(last[len(r1) - 1]) + m.step / 2
                            beg2 = a0 + m.time(first[len(r1)]) - m.step / 2
                            truth = n["start"]
                            miss = 0.0 if end1 - 0.05 <= truth <= beg2 + 0.05 else min(abs(truth - end1), abs(truth - beg2))
                            st["bnd"].append(miss)
                rows.append((setname, os.path.basename(tf)[:-11], m.name, st))
                print(f"{setname:10} {os.path.basename(tf)[:-11]:28} {m.name:10} err {100*st['err']/max(1,st['ref']):5.1f}%"
                      f"  half {st['half_hyp']/max(1,st['half_ref']):.2f}  bnd {np.mean(st['bnd']) if st['bnd'] else float('nan'):.2f}s"
                      f"  x{st['dur']/max(1e-9,st['sec']):.0f} rt", flush=True)
    print("\n=== summary ===")
    print(f"{'set':10} {'model':10} {'error':>7} {'half-cut':>9} {'bnd mean':>9} {'bnd<=0.3s':>10} {'speed':>7}")
    for setname in ["testset", "hard/echo", "hard/live"]:
        for m in models:
            rs = [r[3] for r in rows if r[0] == setname and r[2] == m.name]
            err = sum(r["err"] for r in rs) / max(1, sum(r["ref"] for r in rs))
            half = sum(r["half_hyp"] for r in rs) / max(1, sum(r["half_ref"] for r in rs))
            b = [x for r in rs for x in r["bnd"]]
            spd = sum(r["dur"] for r in rs) / max(1e-9, sum(r["sec"] for r in rs))
            print(f"{setname:10} {m.name:10} {100*err:6.1f}% {half:9.2f} {np.mean(b) if b else float('nan'):8.2f}s"
                  f" {100*np.mean(np.array(b) <= 0.3) if b else float('nan'):9.0f}% {spd:6.0f}x")


if __name__ == "__main__":
    main()
