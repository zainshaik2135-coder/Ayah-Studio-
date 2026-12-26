"""The decoder for the browser: there onnxruntime unpacks the 4-bit weights again for every token (0.2 s each). Same numbers, unpacked once:
writes decoder.onnx without weights (they stay in the user's own decoder.onnx) + recipe.json = where each weight lies in that file. engine.js follows it.
    python decoder.py <decoder.onnx> <out dir>      needs the onnx package"""
import json, sys
from pathlib import Path

import onnx
from onnx import TensorProto, numpy_helper

src, out = Path(sys.argv[1]), Path(sys.argv[2]); raw = src.read_bytes(); m = onnx.load(src); g = m.graph; init = {i.name: i for i in g.initializer}; recipe = []; size = 0; new = []; gone = set()


def at(name):
    b = init[name].raw_data or numpy_helper.to_array(init[name]).tobytes(); p = raw.find(b); assert len(b) > 64 and p >= 0, name; return p  # the same bytes twice (tied weights): either is right


def outside(name, kind, dims, n, **how):
    global size
    t = TensorProto(name=name, data_type=kind, dims=dims, data_location=TensorProto.EXTERNAL)
    for k, v in (("location", "weights"), ("offset", size), ("length", n)): t.external_data.add(key=k, value=str(v))
    recipe.append({"to": size, "bytes": n, **how}); size += (n + 63) // 64 * 64; new.append(t)


for node in g.node:
    if node.op_type == "MatMulNBits":
        a = {x.name: x.i for x in node.attribute}; K, N = a["K"], a["N"]; assert a["bits"] == 4 and a["block_size"] == 32 and K % 32 == 0
        b, s = node.input[1:3]; z = node.input[3] if len(node.input) > 3 and node.input[3] else None; w = b + "_f32"
        if w not in {t.name for t in new}: outside(w, TensorProto.FLOAT, [K, N], K * N * 4, K=K, N=N, q=at(b), scale=at(s), **({"zero": at(z)} if z else {}))
        gone |= {b, s, z}; new_in = [node.input[0], w]; node.op_type = "MatMul"; node.domain = ""; del node.attribute[:], node.input[:]; node.input.extend(new_in)
keep = [i for i in g.initializer if i.name not in gone]
for i in list(keep):
    if len(i.raw_data) > 1 << 20: outside(i.name, i.data_type, list(i.dims), len(i.raw_data), copy=at(i.name)); keep.remove(i)
del g.initializer[:]; g.initializer.extend(keep + new); out.mkdir(parents=True, exist_ok=True)
(out / "decoder.onnx").write_bytes(m.SerializeToString()); (out / "recipe.json").write_text(json.dumps({"source": len(raw), "size": size, "parts": recipe})); print(len(recipe), "weights", size // 1_000_000, "MB unpacked,", (out / "decoder.onnx").stat().st_size, "bytes of graph")
