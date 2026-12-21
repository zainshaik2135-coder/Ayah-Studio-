"""
Rebuild the PyTorch weights of a QuranCTC model from its int8 ONNX export, so training can continue
from the model the aligner ships (fine-tuning) instead of starting from scratch.

The exporter kept PyTorch names for every tensor it stored as-is. What it changed:
- Linear weights became int8 MatMulInteger inputs (onnx::MatMul_N_quantized + _scale + _zero_point,
  stored [in, out]); the Add right after names the layer through its bias (model.<layer>.bias).
- BatchNorm running_var was folded into a constant rsqrt(var + eps) (onnx::Mul_N) that feeds the
  multiply with <norm>.weight.
The rebuilt model matches the ONNX output on ~99.7% of frames (argmax); the rest is int8 rounding.
"""
import numpy as np
import torch

from . import model as model_mod
from . import text

# The shipped model (AssetSources/models/quran-asr-tiny): d_model 320, 6 layers, 5 heads, ~16M parameters.
SHIPPED_SHAPE = dict(d_model=320, num_layers=6, num_heads=5, ff_mult=4, conv_kernel=31, subsampling_channels=256)
BN_EPS = 1e-5


def state_dict_from_onnx(onnx_path):
    import onnx
    from onnx import numpy_helper

    m = onnx.load(onnx_path)
    init = {t.name: numpy_helper.to_array(t) for t in m.graph.initializer}
    consumers = {}
    for n in m.graph.node:
        for i in n.input:
            consumers.setdefault(i, []).append(n)

    def downstream(name, depth):
        found, frontier = [], [name]
        for _ in range(depth):
            nxt = []
            for f in frontier:
                for n in consumers.get(f, []):
                    found.append(n)
                    nxt += list(n.output)
            frontier = nxt
        return found

    def bias_after(output, depth):
        for n in downstream(output, depth):
            if n.op_type == "Add":
                for i in n.input:
                    if i.startswith("model.") and i.endswith(".bias"):
                        return i
        return None

    sd = {k[len("model."):]: torch.from_numpy(v.copy()) for k, v in init.items() if k.startswith("model.")}
    for n in m.graph.node:
        if n.op_type == "MatMulInteger":
            q_name = n.input[1]
            base = q_name[: -len("_quantized")]
            w = (init[q_name].astype(np.float32) - init[base + "_zero_point"].astype(np.float32)) * init[base + "_scale"].astype(np.float32)
        elif n.op_type == "MatMul" and n.input[1] in init and not n.input[1].startswith("model."):
            w = init[n.input[1]].astype(np.float32)
        else:
            continue
        bias = bias_after(n.output[0], 4)
        if bias is None:
            raise ValueError(f"no bias after {n.name}: cannot tell which layer it is")
        sd[bias[len("model."):-len(".bias")] + ".weight"] = torch.from_numpy(np.ascontiguousarray(w.T))
    for k, v in init.items():
        if not k.startswith("onnx::Mul_"):
            continue
        for n in downstream(k, 4):
            norm = next((i for i in n.input if i.startswith("model.") and i.endswith("norm.weight")), None)
            if norm:
                var = 1.0 / v.astype(np.float64).reshape(-1) ** 2 - BN_EPS
                sd[norm[len("model."):-len(".weight")] + ".running_var"] = torch.from_numpy(var.astype(np.float32))
                break
    return sd


def model_from_onnx(onnx_path, dropout=0.1):
    """A QuranCTC with the shipped weights loaded; raises if any tensor is missing or misshapen."""
    net = model_mod.QuranCTC(len(text.VOCAB), dropout=dropout, **SHIPPED_SHAPE)
    ref = net.state_dict()
    sd = state_dict_from_onnx(onnx_path)
    missing = [k for k in ref if k not in sd and not k.endswith("num_batches_tracked")]
    extra = [k for k in sd if k not in ref]
    bad = [k for k in ref if k in sd and tuple(ref[k].shape) != tuple(sd[k].shape)]
    if missing or extra or bad:
        raise ValueError(f"ONNX does not match the model: missing {missing[:5]}, extra {extra[:5]}, shape {bad[:5]}")
    net.load_state_dict({**ref, **sd})
    return net
