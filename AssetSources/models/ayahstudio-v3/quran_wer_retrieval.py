"""Phoneme model -> TEXT via nearest-Quran-ayah retrieval, then write {id,text} hyps for the
official score.py.  The model emits phonemes; we map each clip's predicted phoneme string
to the closest ayah phoneme string (rapidfuzz) in the deterministic text<->phoneme table and output
that ayah's text. This is a Quran-lexicon constraint (transparent; not free decoding).
"""
import sys, io, os, json, argparse
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from pathlib import Path
ROOT = "C:/Users/Anon/research/tarteel-asr"
sys.path.insert(0, ROOT + "/scripts")
from zipformer_rnnt_ctc_train import import_training_deps, build_model, build_context_profiles, kaldi_fbank_batch, load_tokenizer
from zipformer_rnnt_ctc_eval import greedy_ctc_decode
import torch, soundfile as sf, numpy as np
from rapidfuzz import process, distance

def fix(p): return p.replace("/mnt/c/", "C:/").replace("/mnt/C/", "C:/")
def read_wav(p):
    d, sr = sf.read(p, dtype="float32", always_2d=False)
    if d.ndim > 1: d = d.mean(1)
    return torch.from_numpy(np.ascontiguousarray(d))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", default=ROOT + "/data/benchmark/per_eval_manifest.jsonl")
    ap.add_argument("--checkpoint", default=ROOT + "/checkpoints/zipformer-phoneme-quran-finetune/quran_finetune_final.pt")
    ap.add_argument("--tokenizer", default=ROOT + "/data/zipformer_rnnt_ctc/tokenizer/phoneme_units.json")
    ap.add_argument("--chunk", type=int, default=24)
    ap.add_argument("--left-context-frames", type=int, default=256)
    ap.add_argument("--enc-batch", type=int, default=8)
    ap.add_argument("--out", default=ROOT + "/data/benchmark/hyps_finetune.jsonl")
    args = ap.parse_args()
    import_training_deps(Path(ROOT)); dev = "cuda" if torch.cuda.is_available() else "cpu"

    raw = json.load(open(ROOT + "/data/zipformer_rnnt_ctc/quran_text2phoneme.json", encoding="utf-8"))
    # candidate phoneme strings (spaceless, matching the model's space-free CTC output) -> text
    cand_ph, cand_tx = [], []
    for tx, ph in raw.items():
        cand_ph.append("".join(ph.split())); cand_tx.append(tx)
    print(f"retrieval DB: {len(cand_ph)} ayah candidates", flush=True)

    tok = load_tokenizer(args.tokenizer); blank_id = tok.get_piece_size(); vocab = blank_id + 1
    raw_units = json.load(open(args.tokenizer, encoding="utf-8"))
    units = sorted((u for u in raw_units if u != "<blank>"), key=lambda u: raw_units[u])
    id2piece = {i: u for i, u in enumerate(units)}
    profiles = build_context_profiles("1000:0.5,640:0.35,320:0.15")
    cf = sorted({p.zipformer_chunk_frames for p in profiles})
    model = build_model(vocab, blank_id, cf, args.left_context_frames).to(dev).eval()
    ck = torch.load(args.checkpoint, map_location=dev); model.load_state_dict(ck["model"])
    model.encoder.chunk_size = (args.chunk,); model.encoder.left_context_frames = (args.left_context_frames,)

    rows = [json.loads(l) for l in open(args.manifest, encoding="utf-8")]
    for r in rows: r["audio_filepath"] = fix(r["audio_filepath"])
    rows = [r for r in rows if os.path.exists(r["audio_filepath"])]
    print(f"clips: {len(rows)}", flush=True)

    hyps = {}
    with torch.inference_mode():
        for b0 in range(0, len(rows), args.enc_batch):
            bb = rows[b0:b0 + args.enc_batch]
            wavs = [read_wav(r["audio_filepath"]) for r in bb]
            lens = torch.tensor([w.numel() for w in wavs], dtype=torch.long)
            T = int(lens.max()); wp = torch.zeros(len(wavs), T, dtype=torch.float32)
            for k, w in enumerate(wavs): wp[k, :w.numel()] = w
            wp, lens = wp.to(dev), lens.to(dev)
            with torch.autocast(device_type=dev, enabled=False):
                feats, fl = kaldi_fbank_batch(wp, lens)
            fm = torch.arange(feats.shape[1], device=dev)[None, :] >= fl[:, None]
            feats = feats.masked_fill(fm.unsqueeze(-1), 0.0)
            enc, el = model.encode(feats, fl); ids = model.ctc_head(enc).argmax(-1).cpu(); el = el.cpu().tolist()
            for k, r in enumerate(bb):
                u = greedy_ctc_decode(ids[k, :int(el[k])].tolist(), blank_id)
                pred = "".join(id2piece[t] for t in u)
                m = process.extractOne(pred, cand_ph, scorer=distance.Levenshtein.distance)
                hyps[r["id"]] = cand_tx[m[2]] if m else ""
            if b0 % 160 == 0: print(f"  {b0+len(bb)}/{len(rows)}", flush=True)

    with open(args.out, "w", encoding="utf-8") as f:
        for k, v in hyps.items():
            f.write(json.dumps({"id": k, "text": v}, ensure_ascii=False) + "\n")
    print(f"WROTE {args.out} ({len(hyps)} hyps)", flush=True)

if __name__ == "__main__":
    main()
