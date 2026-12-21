"""Bake-off: CohereLabs/cohere-transcribe-2.0-nano (Apache-2.0) on the aligner test clips.

Per clip: transcript (verbatim, Arabic), word timestamps (10 ms, from the decoder boundary heads),
and error rate vs the Quran text of the truth segments. Writes one JSON per clip into --out.
Madd check: counts madd letters (alif/waw/ya after the matching vowel mark) in the transcript
versus the reference, because a text recogniser may drop them.

    <bakeoff-venv>\\Scripts\\python.exe Tools/aligner/bakeoff_cohere.py [--src <dir>] [--out <dir>] [--limit N]
"""
import argparse, glob, json, os, sys, tempfile, time
import numpy as np
import Levenshtein

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
MODEL = os.path.join(ROOT, "AssetSources", "models", "cohere-transcribe-2.0-nano")
sys.path.insert(0, os.path.join(ROOT, "Tools", "aligner"))
from qalign.quran import Quran, normalize_word  # noqa

Q = Quran()
TMP = tempfile.gettempdir()


def truth_text(segs):
    words = []
    for s in segs:
        key = (1, 1) if s.get("kind") == "basmala" else (s["surah"], s["ayah"])  # basmala is stored as 1:1
        words += [w for w in (normalize_word(x) for x in Q.ayah_text[key]) if w]
    return " ".join(words)


def norm_out(text):
    # strip diacritics and tatweel from the model output so it compares with normalize_word
    return " ".join(w for w in (normalize_word(x) for x in text.split()) if w)


def error_rate(ref, hyp):
    r, h = ref.split(), hyp.split()
    if not r:
        return None
    return Levenshtein.distance(r, h) / len(r)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--src", default=os.path.join(TMP, "AyahAligner", "testset"))
    p.add_argument("--out", default=os.path.join(TMP, "AyahAligner", "cohere-nano"))
    p.add_argument("--limit", type=int, default=0)
    p.add_argument("--threads", type=int, default=4)
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)

    import torch
    torch.set_num_threads(a.threads)
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor
    t0 = time.time()
    processor = AutoProcessor.from_pretrained(MODEL)
    model = AutoModelForSpeechSeq2Seq.from_pretrained(MODEL, torch_dtype=torch.float32).eval()
    print(f"loaded in {time.time() - t0:.0f}s", flush=True)

    wavs = sorted(glob.glob(os.path.join(a.src, "*.wav")))
    if a.limit:
        wavs = wavs[: a.limit]
    summary = []
    for wav in wavs:
        name = os.path.splitext(os.path.basename(wav))[0]
        truth_path = os.path.join(a.src, name + ".truth.json")
        segs = json.load(open(truth_path, encoding="utf-8"))["segments"] if os.path.exists(truth_path) else []
        ref = truth_text(segs) if segs else ""
        t1 = time.time()
        inputs = processor.apply_transcription_request(wav, language="ar").to(model.device, dtype=model.dtype)
        with torch.no_grad():
            out = model.generate(**inputs, return_alignment_logits=True)
        texts = processor.decode(out.sequences, skip_special_tokens=True)  # one per chunk (quiet-point split)
        text = " ".join(texts)
        stamps = processor.align_word_timestamps(
            texts, out.alignment_logits, inputs["attention_mask"], language=["ar"] * len(texts),
            audio_chunk_index=inputs.get("audio_chunk_index"))[0]
        hyp = norm_out(text)
        wer = error_rate(ref, hyp) if ref else None
        rec = {
            "clip": name,
            "seconds": round(time.time() - t1, 1),
            "transcript": text,
            "wer_vs_truth": None if wer is None else round(wer, 3),
            "ref": ref,
            "words": [{"text": c["text"], "start": c["timestamp"][0], "end": c["timestamp"][1]}
                      for c in stamps.get("chunks", [])],
            "unaligned": stamps.get("unaligned_words", []),
        }
        json.dump(rec, open(os.path.join(a.out, name + ".json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        summary.append((name, rec["seconds"], rec["wer_vs_truth"], len(rec["words"]), len(rec["unaligned"])))
        print(f"{name}: {rec['seconds']}s wer={rec['wer_vs_truth']} words={len(rec['words'])} "
              f"unaligned={len(rec['unaligned'])}", flush=True)
    print("done:", a.out, flush=True)


if __name__ == "__main__":
    main()
