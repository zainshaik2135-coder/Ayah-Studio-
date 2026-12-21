"""ASR-2.0 (the teacher) as a PyTorch module, rebuilt from its own int8 ONNX, so it can label every training clip
on the GPU while AYS-2.0 learns (AYS-2.0 itself starts from random weights; it never loads these).

How: AYS-2.0's network exported through the same icefall exporter gives a graph identical to ASR-2.0's
(10,461 nodes, same initializer names, even the anonymous onnx::MatMul_N ones). Exporting a copy with unique
random weights tells which PyTorch tensor each ONNX initializer is (by value, maybe transposed). ASR-2.0's int8
MatMul weights are dequantized ((q - zero_point) * scale); its activations then run in float, not uint8.

    python teacher.py <asr2.int8.onnx> <out.pt>      # build once (CPU, ~2 min), checks parity on noise
"""
import copy
import os
import sys
import tempfile

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import net  # noqa: E402
sys.path.insert(0, os.path.join(HERE, "zipformer2"))
import export_onnx_streaming_ctc as ex  # noqa: E402
from scaling_converter import convert_scaled_to_non_scaled  # noqa: E402


def converted_net():
    m = net.Net().eval()
    convert_scaled_to_non_scaled(m, inplace=True)
    return m


def onnx_wrapper(m):
    return ex.OnnxModel(encoder=m.encoder, encoder_embed=m.encoder_embed, ctc_output=m.ctc_output)


def _tensors(model_proto):
    """All float tensors of a graph: initializers and Constant nodes (the exporter folds some params there)."""
    from onnx import numpy_helper
    out = {t.name: numpy_helper.to_array(t) for t in model_proto.graph.initializer}
    for n in model_proto.graph.node:
        if n.op_type == "Constant":
            for a in n.attribute:
                if a.name == "value":
                    out[n.output[0]] = numpy_helper.to_array(a.t)
    return out


def _candidates(v):
    """Forms a parameter takes in the exported graph: (transform, array)."""
    c = [(("id",), v)]
    if v.ndim == 2:
        c.append((("T",), v.T))
    if v.ndim == 3 and v.shape[0] == 2:
        c += [(("idx", 0), v[0]), (("idx", 1), v[1])]
    if v.ndim <= 1:
        c.append((("exp",), np.exp(v)))
        if v.ndim == 1 and v.size <= 8:
            e = np.exp(v - v.max())
            c.append((("softmax",), e / e.sum()))
    return c


def name_map():
    """ONNX tensor name -> (state_dict key of the OnnxModel wrapper, transform). Found by exporting a copy with
    unique random weights and matching every float tensor of the graph against the forms each param takes."""
    import onnx
    torch.manual_seed(0)
    m = converted_net()
    with torch.no_grad():
        for k, (_, p) in enumerate(m.named_parameters()):
            p.copy_(torch.randn_like(p) * 0.05 + 0.001 * (k + 1) + 0.1)
    om = onnx_wrapper(m)
    sd = {k: v.detach().cpu().numpy() for k, v in om.named_parameters()}
    cls = type(m.encoder)
    fwd = cls.forward
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, "probe.onnx")
        try:
            ex.export_streaming_ctc_model_onnx(om, f, opset_version=13)
        finally:
            cls.forward = fwd  # the exporter patches the class
        tensors = _tensors(onnx.load(f))
    index = {}
    for k, v in sd.items():
        for tf, a in _candidates(v.astype(np.float32)):
            index.setdefault(a.size, []).append((k, tf, a.reshape(-1)))
    out = {}
    for name, arr in tensors.items():
        if arr.dtype != np.float32 or arr.size == 0:
            continue
        flat = arr.reshape(-1)
        for k, tf, a in index.get(arr.size, []):
            if np.allclose(flat, a, rtol=1e-5, atol=1e-7):
                out[name] = (k, tf)
                break
    covered = {k for k, _ in out.values()}
    return out, sorted(set(sd) - covered), sd


def build(asr2_onnx):
    """-> (teacher Net, report). The teacher is the converted (inference-only) Zipformer: eval mode only."""
    import onnx
    nm, uncovered, shapes = name_map()
    t = _tensors(onnx.load(asr2_onnx))
    vals = {}
    for name, (key, tf) in nm.items():
        src = name.replace("ctc_output.1.", "ctc_output.head.")  # only name that differs (ASR-2.0's head)
        if src + "_quantized" in t:
            w = (t[src + "_quantized"].astype(np.float32) - t[src + "_zero_point"].astype(np.float32))                 * t[src + "_scale"].astype(np.float32)
        elif src in t and t[src].dtype == np.float32:
            w = t[src]
        else:
            continue
        shape = shapes[key].shape
        cur = vals.setdefault(key, np.full(shape, np.nan, np.float32))
        if tf[0] == "id":
            cur[...] = w.reshape(shape)
        elif tf[0] == "T":
            cur[...] = w.reshape(shape[::-1]).T
        elif tf[0] == "idx":
            cur[tf[1]] = w.reshape(shape[1:])
        elif tf[0] == "exp":
            cur[...] = np.log(w.reshape(shape))
        elif tf[0] == "softmax":
            cur[...] = np.log(np.maximum(w.reshape(shape), 1e-30))
    m = converted_net()
    om = onnx_wrapper(m)
    own = om.state_dict()
    ok = {k: torch.from_numpy(v) for k, v in vals.items() if not np.isnan(v).any()}
    om.load_state_dict({**own, **ok})
    params = [k for k, _ in om.named_parameters()]
    return m, {"params": len(params), "loaded": len(ok), "not_loaded": [k for k in params if k not in ok],
               "uncovered_in_probe": uncovered}


def load(pt, device="cpu"):
    m = converted_net()
    m.load_state_dict(torch.load(pt, map_location="cpu"))
    return m.to(device).eval().requires_grad_(False)


if __name__ == "__main__":
    m, rep = build(sys.argv[1])
    print({k: (v if not isinstance(v, list) else len(v)) for k, v in rep.items()})
    print("not loaded:", rep["not_loaded"][:30])
    torch.save(m.state_dict(), sys.argv[2])
    print("saved", sys.argv[2])
