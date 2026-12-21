"""Weight-only quantization of the Nano ONNX graphs (export_nano.py), into <model>/onnx/:

  <graph>.w<bits>b<block>.onnx   MatMul -> MatMulNBits, Gather -> GatherBlockQuantized (com.microsoft), block-wise
                                 symmetric weights; activations stay fp32 (accuracy_level 1).

Dynamic int8 (quantize_dynamic) is NOT used: it quantizes activations per tensor, and this conformer's activation
outliers turn the transcript into garbage (encoder) or change words (decoder). check_parity.py scores a variant.

    <bakeoff-venv>\\Scripts\\python.exe Tools/aligner/cohere/quantize_nano.py <bits> <block> [encoder|decoder|both]
"""
import os, sys
import onnx

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
D = os.path.join(ROOT, "AssetSources", "models", "cohere-transcribe-2.0-nano", "onnx")


def weight_only(name, bits, block, accuracy=1):
    from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer, DefaultWeightOnlyQuantConfig
    src = os.path.join(D, name + ".onnx")
    dst = os.path.join(D, f"{name}.w{bits}b{block}.onnx")
    model = onnx.load(src)
    cfg = DefaultWeightOnlyQuantConfig(block_size=block, is_symmetric=True, accuracy_level=accuracy, bits=bits,
                                       op_types_to_quantize=("MatMul", "Gather"),
                                       quant_axes=(("MatMul", 0), ("Gather", 1)))
    q = MatMulNBitsQuantizer(model, algo_config=cfg)
    q.process()
    m = q.model.model
    # the quantizer bumps the default domain to 21; the graph still uses opset-17 nodes (ReduceMean axes attribute),
    # and the new nodes are com.microsoft contrib ops, so the default domain goes back to 17
    for o in m.opset_import:
        if o.domain in ("", "ai.onnx"):
            o.version = 17
    onnx.save(m, dst)
    left = [n.op_type for n in m.graph.node if n.op_type in ("MatMul", "Gather", "Gemm", "Conv")]
    print(f"{name}: {os.path.getsize(src) / 1e6:.0f} MB -> {os.path.getsize(dst) / 1e6:.0f} MB "
          f"({len(left)} float MatMul/Gather/Gemm/Conv nodes left)", flush=True)
    return dst


if __name__ == "__main__":
    bits, block = int(sys.argv[1]), int(sys.argv[2])
    which = sys.argv[3] if len(sys.argv) > 3 else "both"
    for n in ("encoder", "decoder"):
        if which in (n, "both"):
            weight_only(n, bits, block)
