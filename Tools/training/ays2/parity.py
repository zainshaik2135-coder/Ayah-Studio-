"""Compare a PyTorch model (the rebuilt teacher, or AYS-2.0) with an ONNX model on real audio: per-frame argmax
agreement and the greedy sound sequence.

    python parity.py <teacher.pt | ays2 checkpoint> <model.onnx> <wav...>
"""
import os
import sys

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "..", "aligner"))
sys.path.insert(0, os.path.join(HERE, "..", "..", "aligner", "v3"))
import teacher  # noqa: E402
from qalign import audio, fbank  # noqa: E402
import run_v3  # noqa: E402


class Onnx(run_v3.V3):
    def __init__(self, path, threads=4):
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        self.s = ort.InferenceSession(path, so, providers=["CPUExecutionProvider"])
        meta = self.s.get_modelmeta().custom_metadata_map
        self.T, self.shift = int(meta["T"]), int(meta["decode_chunk_len"])
        self.inputs = self.s.get_inputs()
        self.out_names = [o.name for o in self.s.get_outputs()]


def torch_log_probs(m, wave):
    wave = np.concatenate([wave, np.zeros(int(0.8 * 16000), np.float32)])
    f = torch.from_numpy(fbank.fbank(wave))[None]
    with torch.no_grad():
        lp, _ = m(f, torch.tensor([f.shape[1]]))
    return lp[0].numpy()


def collapse(best):
    out, prev = [], -1
    for u in best:
        if u != prev and u != 250:
            out.append(int(u))
        prev = u
    return out


def main():
    m = teacher.load(sys.argv[1])
    o = Onnx(sys.argv[2])
    import difflib
    for wav in sys.argv[3:]:
        w = audio.load(wav)
        a = o.log_probs(w)
        b = torch_log_probs(m, w)
        n = min(len(a), len(b))
        agree = float(np.mean(a[:n].argmax(1) == b[:n].argmax(1)))
        sa, sb = collapse(a[:n].argmax(1)), collapse(b[:n].argmax(1))
        seq = difflib.SequenceMatcher(a=sa, b=sb, autojunk=False).ratio()
        print(f"{os.path.basename(wav)}: frames {len(a)}/{len(b)} argmax agree {agree:.4f} units {len(sa)}/{len(sb)} "
              f"sequence match {seq:.4f}")


if __name__ == "__main__":
    main()
