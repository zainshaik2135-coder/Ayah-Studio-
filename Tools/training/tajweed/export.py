"""Export the fine-tuned Tajweed-v2 with the original's exact ONNX interface (mel [b, 80, t] float + riwaya [b] int64
-> logprobs [b, t/2, 43]), then int8 (dynamic, MatMul weights, like the shipped model-int8.onnx). Drop-in for the
aligner app (assets/tajweed_v2.onnx) and Tools/aligner/v3/tajweed_v2.py (TajweedV2(toks, path=...)).

    python tajweed/export.py <checkpoint.pt | original> <out_dir> [--init tajweed-v2.fp32.onnx] [--name tajweed-ft]
"""
import argparse
import os
import sys

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import net as net_mod  # noqa: E402


class Exported(torch.nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, mel, riwaya):
        return self.net(mel, None, riwaya)[0]


def export(net, out_dir, name):
    os.makedirs(out_dir, exist_ok=True)
    fp32 = os.path.join(out_dir, f"{name}.fp32.onnx")
    m = Exported(net.eval().float())
    mel = torch.randn(1, 80, 400)
    torch.onnx.export(m, (mel, torch.zeros(1, dtype=torch.long)), fp32, input_names=["mel", "riwaya"],
                      output_names=["logprobs"], opset_version=17, dynamo=False,
                      dynamic_axes={"mel": {0: "b", 2: "t"}, "riwaya": {0: "b"}, "logprobs": {0: "b", 1: "f"}})
    from onnxruntime.quantization import QuantType, quantize_dynamic
    int8 = os.path.join(out_dir, f"{name}.int8.onnx")
    quantize_dynamic(fp32, int8, weight_type=QuantType.QInt8, op_types_to_quantize=["MatMul"])
    return fp32, int8


def check(net, path, seconds=(3.0, 11.0)):
    """Share of frames where the ONNX's best symbol equals PyTorch's, on noise-like mels of a few lengths."""
    import onnxruntime as ort
    s = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
    rng = np.random.default_rng(0)
    same = []
    for sec in seconds:
        t = int(sec * 100) // 2 * 2
        mel = (rng.standard_normal((1, 80, t)) * 0.3).astype(np.float32)
        a = s.run(None, {"mel": mel, "riwaya": np.zeros(1, np.int64)})[0][0]
        with torch.no_grad():
            b = net(torch.from_numpy(mel))[0][0].numpy()
        same.append(float(np.mean(a.argmax(1) == b.argmax(1))))
    return min(same)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ckpt", help='checkpoint .pt, or "original"')
    ap.add_argument("out_dir")
    ap.add_argument("--init", default="tajweed-v2.fp32.onnx")
    ap.add_argument("--name", default="tajweed-ft")
    a = ap.parse_args()
    net, _ = net_mod.build(a.init)
    if a.ckpt != "original":
        net.load_state_dict(torch.load(a.ckpt, map_location="cpu", weights_only=False)["model"])
    fp32, int8 = export(net, a.out_dir, a.name)
    print(f"{fp32} {os.path.getsize(fp32) // 1_000_000} MB, same frames {check(net, fp32):.2%}")
    print(f"{int8} {os.path.getsize(int8) // 1_000_000} MB, same frames {check(net, int8):.2%}")


if __name__ == "__main__":
    main()
