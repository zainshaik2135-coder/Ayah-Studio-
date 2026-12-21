"""
Step 3: export for the aligner.

    python export.py --config config.yaml

<state_dir>/ckpt/latest.pt -> <state_dir>/export/model.int8.onnx (+ model.onnx fp32, tokens.txt, report.json).
Same interface as the shipped model (inputs x [N,T,80] + x_lens, outputs log_probs + log_probs_len; int8
MatMul weights), so Tools/aligner (Python and browser) loads it unchanged. Checks on validation clips that
onnxruntime int8 hears what PyTorch hears before calling the export good.
"""
import copy
import json
import os
import sys

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from quran_asr import config, data, features, model as model_mod, recover, text  # noqa: E402


class Exportable(torch.nn.Module):
    def __init__(self, net):
        super().__init__()
        self.model = net  # attribute name keeps the tensor names "model.*" (recover.py reads them back)

    def forward(self, x, x_lens):
        log_probs, lens = self.model(x, x_lens)
        return log_probs, lens.to(torch.int64)


def export_onnx(net, path):
    import onnx

    x = torch.randn(1, 600, features.NUM_BINS)
    x_lens = torch.tensor([600], dtype=torch.int64)
    torch.onnx.export(Exportable(net), (x, x_lens), path, opset_version=17, dynamo=False,
                      input_names=["x", "x_lens"], output_names=["log_probs", "log_probs_len"],
                      dynamic_axes={"x": {0: "N", 1: "T"}, "x_lens": {0: "N"}, "log_probs": {0: "N", 1: "T_out"},
                                    "log_probs_len": {0: "N"}})
    m = onnx.load(path)
    for k, v in {"model_type": "zipformer2_ctc", "vocab_size": str(len(text.VOCAB)), "subsampling_factor": "4",
                 "comment": "Quran recitation, Arabic letters without harakat; fine-tuned for repeats, halls, crowds"}.items():
        e = m.metadata_props.add()
        e.key, e.value = k, v
    onnx.save(m, path)


def main():
    args = config.parser(__doc__).parse_args()
    cfg = config.load(args.config, args.set)
    ck = torch.load(os.path.join(cfg.paths.state_dir, "ckpt", "latest.pt"), map_location="cpu", weights_only=False)
    net = model_mod.QuranCTC(len(text.VOCAB), dropout=0.1, **recover.SHIPPED_SHAPE)
    net.load_state_dict(ck["model"])
    model_mod.use_plain_attention(net).eval()
    out = os.path.join(cfg.paths.state_dir, "export")
    os.makedirs(out, exist_ok=True)
    fp32, int8 = os.path.join(out, "model.onnx"), os.path.join(out, "model.int8.onnx")
    export_onnx(copy.deepcopy(net), fp32)  # tracing alters the module it exports: keep ours for the parity check
    from onnxruntime.quantization import QuantType, quantize_dynamic

    quantize_dynamic(fp32, int8, op_types_to_quantize=["MatMul"], weight_type=QuantType.QInt8)
    text.write_tokens(os.path.join(out, "tokens.txt"))

    import onnxruntime as ort

    sess = ort.InferenceSession(int8, providers=["CPUExecutionProvider"])
    valid = data.read_manifest(os.path.join(cfg.paths.state_dir, "valid.jsonl"))
    clips = valid[:: max(1, len(valid) // cfg.export.parity_clips)][: cfg.export.parity_clips]
    ds = data.Recitations(clips, cfg.paths.data_dir, cfg, train=False)
    agree = frames = 0
    errs = {"pytorch": [0, 0], "onnx_int8": [0, 0]}
    for k in range(len(ds)):
        wave, ids = ds[k]
        feats = features.fbank(torch.from_numpy(wave))
        with torch.no_grad():
            lp, lens = net(feats[None], torch.tensor([feats.shape[0]]))
        lo, ln = sess.run(None, {"x": feats[None].numpy(), "x_lens": np.array([feats.shape[0]], np.int64)})
        a, b = lp[0].numpy().argmax(1), lo[0, : int(ln[0])].argmax(1)
        agree += int((a[: len(b)] == b[: len(a)]).sum())
        frames += min(len(a), len(b))
        ref = text.decode(ids).replace(" ", "")
        for name, hyp in (("pytorch", text.decode(model_mod.greedy_decode(lp, lens)[0])),
                          ("onnx_int8", text.decode(model_mod.greedy_decode(torch.from_numpy(lo), torch.from_numpy(ln))[0]))):
            errs[name][0] += text.edit_distance(hyp.replace(" ", ""), ref)
            errs[name][1] += len(ref)
    report = {"step": ck["step"], "size_mb": round(os.path.getsize(int8) / 1e6, 1), "frame_agreement": round(agree / max(1, frames), 4),
              "letter_error": {k: round(v[0] / max(1, v[1]) * 100, 2) for k, v in errs.items()}, "clips": len(clips)}
    with open(os.path.join(out, "report.json"), "w") as f:
        json.dump(report, f, indent=1)
    print("export:", json.dumps(report), flush=True)
    ok = report["frame_agreement"] >= 0.97 and report["letter_error"]["onnx_int8"] <= report["letter_error"]["pytorch"] + 2.0
    print("export OK" if ok else "WARNING: the int8 model hears noticeably differently from PyTorch", flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
