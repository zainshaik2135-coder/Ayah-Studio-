"""Phone files for NanoModel.kt, into <model>/phone/ (pushed to the aligner app with adb, see push_models.ps1):

  encoder.onnx, decoder.onnx   the chosen quantized graphs (argument: variant, e.g. w8b32)
  nano_config.json             prompt ids, eos, CTC blank, decoder cache shape
  nano_mel.f32                 [128 x 257] Slaney mel filters (little-endian float32)
  nano_vocab.txt               decoder vocabulary: "id<TAB>special(0/1)<TAB>piece", pieces with \\t \\n escaped
  ctc_vocab.txt                alignment-tokenizer vocabulary: "piece<TAB>id"
  ctc_merges.txt               its BPE merges in rank order: "left<TAB>right"
  LICENSE_NOTE.txt             Apache-2.0 provenance of the weights

    <bakeoff-venv>\\Scripts\\python.exe Tools/aligner/cohere/export_phone_files.py w8b32
"""
import json, os, shutil, sys

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
MODEL = os.path.join(ROOT, "AssetSources", "models", "cohere-transcribe-2.0-nano")


def esc(s):
    return s.replace("\\", "\\\\").replace("\t", "\\t").replace("\n", "\\n").replace("\r", "\\r")


def main():
    # default = the pair that kept quality (check_parity.py): 8-bit encoder (word times), 4-bit decoder (text)
    enc_v = sys.argv[1] if len(sys.argv) > 1 else "w8b32"
    dec_v = sys.argv[2] if len(sys.argv) > 2 else "w4b32"
    variant = f"encoder {enc_v}, decoder {dec_v}"
    src, out = os.path.join(MODEL, "onnx"), os.path.join(MODEL, "phone")
    os.makedirs(out, exist_ok=True)
    for g, v in (("encoder", enc_v), ("decoder", dec_v)):
        shutil.copy(os.path.join(src, f"{g}.{v}.onnx"), os.path.join(out, f"{g}.onnx"))
    for f in ("nano_config.json", "nano_mel.f32"):
        shutil.copy(os.path.join(src, f), os.path.join(out, f))
    tok = json.load(open(os.path.join(MODEL, "tokenizer.json"), encoding="utf-8"))
    rows = {i: (0, p) for p, i in tok["model"]["vocab"].items()}
    for a in tok["added_tokens"]:
        rows[a["id"]] = (1 if a["special"] else 0, a["content"])
    with open(os.path.join(out, "nano_vocab.txt"), "w", encoding="utf-8", newline="\n") as f:
        for i in sorted(rows):
            f.write(f"{i}\t{rows[i][0]}\t{esc(rows[i][1])}\n")
    al = json.load(open(os.path.join(MODEL, "alignment_tokenizer", "tokenizer.json"), encoding="utf-8"))
    with open(os.path.join(out, "ctc_vocab.txt"), "w", encoding="utf-8", newline="\n") as f:
        for p, i in sorted(al["model"]["vocab"].items(), key=lambda x: x[1]):
            f.write(f"{esc(p)}\t{i}\n")
    with open(os.path.join(out, "ctc_merges.txt"), "w", encoding="utf-8", newline="\n") as f:
        for m in al["model"]["merges"]:
            a, b = m.split(" ") if isinstance(m, str) else m
            f.write(f"{esc(a)}\t{esc(b)}\n")
    open(os.path.join(out, "LICENSE_NOTE.txt"), "w", encoding="utf-8").write(
        f"Cohere Transcribe 2 Nano (CohereLabs/cohere-transcribe-2.0-nano), Apache-2.0.\n"
        f"Converted to ONNX and weight-only quantized ({variant}) by Tools/aligner/cohere.\n")
    for f in sorted(os.listdir(out)):
        print(f"{f}: {os.path.getsize(os.path.join(out, f)) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
