"""Rebuilt Tajweed-v2 (net.build) vs its ONNX on real audio: same frames, same greedy symbols?

    python tajweed/parity.py <model-fp32.onnx> <audio> [<audio> ...] [--onnx2 other.onnx]

Prints per clip: max |log-prob| difference, share of frames with the same best symbol, symbol sequences equal.
--onnx2 compares the PyTorch net against another ONNX (e.g. our export) instead of the source.
"""
import argparse
import os
import sys

import numpy as np
import onnxruntime as ort
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import features  # noqa: E402
import net as net_mod  # noqa: E402

sys.path.insert(0, os.path.join(HERE, "..", "..", "aligner"))
from qalign import audio  # noqa: E402


def collapse(best):
    out, prev = [], 0
    for k in best:
        if k and k != prev:
            out.append(int(k))
        prev = k
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("onnx")
    ap.add_argument("audio", nargs="+")
    ap.add_argument("--onnx2")
    ap.add_argument("--seconds", type=float, default=20.0)
    a = ap.parse_args()
    net, rep = net_mod.build(a.onnx)
    print(f"rebuilt: {rep['loaded']}/{rep['params']} tensors")
    sess = ort.InferenceSession(a.onnx2 or a.onnx, providers=["CPUExecutionProvider"])
    ok = True
    for p in a.audio:
        w = audio.load(p)[: int(a.seconds * 16000)]
        mel = features.log_mel_np(features.pad_lead(w))
        mel = mel[:, : mel.shape[1] // 2 * 2]
        ref = sess.run(None, {"mel": mel[None], "riwaya": np.array([0], np.int64)})[0][0]
        with torch.no_grad():
            lp, _ = net(torch.from_numpy(mel)[None])
        lp = lp[0].numpy()
        n = min(len(ref), len(lp))
        same = float(np.mean(ref[:n].argmax(1) == lp[:n].argmax(1)))
        seq = collapse(ref[:n].argmax(1)) == collapse(lp[:n].argmax(1))
        print(f"{os.path.basename(p)}: frames {n}, max diff {np.abs(ref[:n] - lp[:n]).max():.4f}, "
              f"same best {same:.2%}, same symbols {seq}")
        ok &= same > 0.98
    print("PARITY OK" if ok else "PARITY FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
