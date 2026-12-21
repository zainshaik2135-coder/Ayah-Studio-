"""Export AYS-2.0 as a streaming CTC ONNX with ASR-2.0's exact interface (icefall's exporter: x [N, 61, 80] +
98 cached states -> log_probs [N, 12, 251] + new states), then int8 (dynamic, MatMul only, as ASR-2.0).

    python export.py <checkpoint.pt | random> <out_dir> [--name ays2]
"""
import argparse
import logging
import os
import sys

import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import net  # noqa: E402
sys.path.insert(0, os.path.join(HERE, "zipformer2"))
import export_onnx_streaming_ctc as ex  # noqa: E402
from scaling_converter import convert_scaled_to_non_scaled  # noqa: E402


def export(model, out_dir, name="ays2"):
    os.makedirs(out_dir, exist_ok=True)
    model = model.eval()
    model.encoder.chunk_size = (net.CHUNK,)
    model.encoder.left_context_frames = (net.LEFT,)
    convert_scaled_to_non_scaled(model, inplace=True)  # as ASR-2.0 was exported
    om = ex.OnnxModel(encoder=model.encoder, encoder_embed=model.encoder_embed, ctc_output=model.ctc_output)
    fp32 = os.path.join(out_dir, f"{name}.onnx")
    ex.export_streaming_ctc_model_onnx(om, fp32, opset_version=13)
    from onnxruntime.quantization import QuantType, quantize_dynamic
    int8 = os.path.join(out_dir, f"{name}.int8.onnx")
    quantize_dynamic(fp32, int8, weight_type=QuantType.QInt8, op_types_to_quantize=["MatMul"])
    return fp32, int8


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ckpt", help="checkpoint .pt, or \"random\"")
    ap.add_argument("out_dir")
    ap.add_argument("--name", default="ays2")
    a = ap.parse_args()
    logging.basicConfig(level=logging.WARNING)
    m = net.Net()
    if a.ckpt != "random":
        m.load_state_dict(torch.load(a.ckpt, map_location="cpu")["model"])
    for f in export(m, a.out_dir, a.name):
        print(f, os.path.getsize(f) // 1_000_000, "MB")


if __name__ == "__main__":
    main()
