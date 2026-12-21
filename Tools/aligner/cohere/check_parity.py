"""Parity of nano_ref (our ONNX graphs) with transformers' outputs (bakeoff_cohere.py JSONs), and of our BPE with the
alignment tokenizer on every Quran word. Also scores a quantized variant: --enc/--dec pick the graphs.

    <bakeoff-venv>\\Scripts\\python.exe Tools/aligner/cohere/check_parity.py [--enc encoder.onnx --dec decoder.onnx]
"""
import argparse, glob, json, os, sys, tempfile, time
import numpy as np
import Levenshtein

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, ".."))
import nano_ref  # noqa
from qalign import audio as qaudio  # noqa
from qalign.quran import Quran, normalize_word  # noqa

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
MODEL = os.path.join(ROOT, "AssetSources", "models", "cohere-transcribe-2.0-nano")
TMP = tempfile.gettempdir()


def check_bpe():
    from transformers import AutoTokenizer
    hf = AutoTokenizer.from_pretrained(os.path.join(MODEL, "alignment_tokenizer"))
    ours = nano_ref.BPE(os.path.join(MODEL, "alignment_tokenizer", "tokenizer.json"))
    q = Quran()
    words = sorted({w for ws in q.ayah_text.values() for w in ws})
    # also the plain (undiacritized) forms the model writes
    words += sorted({normalize_word(w) for w in words if normalize_word(w)})
    bad = 0
    for w in words:
        import unicodedata
        a = hf.encode(unicodedata.normalize("NFKC", w).casefold(), add_special_tokens=False)
        b = ours.encode(w)
        if a != b:
            bad += 1
            if bad <= 5:
                print("BPE mismatch", w, a, b)
    print(f"BPE: {len(words) - bad}/{len(words)} words identical")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--enc", default="encoder.onnx")
    p.add_argument("--dec", default="decoder.onnx")
    p.add_argument("--src", default=os.path.join(TMP, "AyahAligner", "testset"))
    p.add_argument("--ref", default=os.path.join(TMP, "AyahAligner", "cohere-nano"))
    p.add_argument("--bpe", action="store_true")
    p.add_argument("--out", default="")
    a = p.parse_args()
    if a.bpe:
        check_bpe()
    nano = nano_ref.Nano(MODEL, a.enc, a.dec)
    same = 0; n = 0; dts = []; wers = []; t_all = 0.0
    results = {}
    for wav in sorted(glob.glob(os.path.join(a.src, "*.wav"))):
        name = os.path.splitext(os.path.basename(wav))[0]
        ref = json.load(open(os.path.join(a.ref, name + ".json"), encoding="utf-8"))
        wave = qaudio.load(wav)
        t0 = time.time()
        r = nano.transcribe(wave)
        t_all += time.time() - t0
        n += 1
        ok = r["text"].split() == ref["transcript"].split()
        same += ok
        hyp = " ".join(x for x in (normalize_word(w) for w in r["text"].split()) if x)
        rw, hw = ref["ref"].split(), hyp.split()
        wer = Levenshtein.distance(rw, hw) / len(rw)
        wers.append(wer)
        if ok:
            for (w1, s1, e1), x in zip(r["words"], ref["words"]):
                dts += [abs(s1 - x["start"]), abs(e1 - x["end"])]
        results[name] = r
        print(f"{name:28s} same_text={ok} wer={wer:.3f} (transformers {ref['wer_vs_truth']})", flush=True)
        if not ok:
            print("   ours:", r["text"][:160]); print("   ref :", ref["transcript"][:160])
    dts = np.array(dts) if dts else np.zeros(1)
    print(f"\n{a.enc} + {a.dec}: identical text {same}/{n}; mean WER {np.mean(wers):.4f}; "
          f"word-time diff median {np.median(dts)*1000:.0f} ms, p95 {np.percentile(dts,95)*1000:.0f} ms, "
          f"max {dts.max()*1000:.0f} ms; {t_all:.0f} s total")
    if a.out:
        json.dump(results, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
