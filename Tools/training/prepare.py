"""
Step 1: recordings + labels + word timings.

    python prepare.py --config config.yaml [--set data.surahs=[1,67]]

- Downloads a random selection of single-ayah recordings per reciter from everyayah.com (resumable;
  stops at data.hours_per_reciter, estimated from the bitrate in the folder name).
- Labels each with its words from the app's bundled Quran (Tools/aligner/qalign/quran.py: the same
  letters-only spelling the aligner decodes), never from any other text.
- Times every word by forced alignment with the shipped model (the same CTC Viterbi the aligner uses),
  so compose.py can cut at word boundaries. A recording whose letters do not fit its label (fit below
  data.min_fit, e.g. an extra basmala or a damaged file) is dropped.
- Writes <state_dir>/manifest.jsonl and valid.jsonl. A later run with the manifest present only
  re-downloads its files (Kaggle's disk is empty at every run).
"""
import concurrent.futures as cf
import os
import re
import sys
import time
import urllib.request
import zlib

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "aligner"))

from quran_asr import audio, config, data, features, recover  # noqa: E402

SKIP_AYAH_ONE = True  # most reciters say the basmala inside ayah 1 of every surah (not in its text): skipped


def quran_words(json_path):
    """{(surah, ayah): [letters-only words]} from the bundled Quran, as the aligner spells them."""
    from qalign.quran import KIND_QURAN, Quran

    q = Quran(json_path) if json_path else Quran()
    out = {}
    for g in range(q.size):
        if q.kind[g] == KIND_QURAN:
            out.setdefault((int(q.surah[g]), int(q.ayah[g])), []).append(q.norm[g])
    return out


def eligible(words, surahs):
    keep = []
    for (s, a), w in words.items():
        if surahs != "all" and s not in surahs:
            continue
        if SKIP_AYAH_ONE and a == 1 and s not in (1, 9):
            continue
        keep.append((s, a))
    return sorted(keep)


def fetch(url, path, tries=4):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return os.path.getsize(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "quran-asr-training"})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
            tmp = path + ".part"
            with open(tmp, "wb") as f:
                f.write(body)
            os.replace(tmp, path)
            return len(body)
        except Exception:
            if k == tries - 1:
                return 0
            time.sleep(1.5 * (k + 1))
    return 0


def kbps(reciter):
    m = re.search(r"(\d+)kbps", reciter)
    return int(m.group(1)) if m else 64


def download(cfg, ayahs):
    """{reciter: [(surah, ayah)]} actually downloaded, up to the hour budget per reciter."""
    got = {}
    bytes_per_hour = lambda r: kbps(r) * 1000 / 8 * 3600
    with cf.ThreadPoolExecutor(cfg.data.download_workers) as pool:
        for r in cfg.data.reciters:
            order = list(ayahs)
            np.random.default_rng(zlib.crc32(r.encode())).shuffle(order)
            budget, total, done, k = cfg.data.hours_per_reciter * bytes_per_hour(r), 0, [], 0
            while total < budget and k < len(order):
                chunk = order[k:k + 96]
                k += len(chunk)
                urls = [(f"{cfg.data.base_url}/{r}/{s:03d}{a:03d}.mp3",
                         os.path.join(cfg.paths.data_dir, r, f"{s:03d}{a:03d}.mp3"), (s, a)) for s, a in chunk]
                for (u, p, sa), n in zip(urls, pool.map(lambda x: fetch(x[0], x[1]), urls)):
                    if n:
                        total += n
                        done.append(sa)
            got[r] = done
            print(f"  {r}: {len(done)} ayahs, ~{total / bytes_per_hour(r):.1f} h", flush=True)
    return got


def redownload(cfg, items):
    jobs = [(f"{cfg.data.base_url}/{it['reciter']}/{it['file']}", os.path.join(cfg.paths.data_dir, it["reciter"], it["file"]))
            for it in items]
    with cf.ThreadPoolExecutor(cfg.data.download_workers) as pool:
        sizes = list(pool.map(lambda x: fetch(*x), jobs))
    missing = sum(1 for n in sizes if not n)
    print(f"  {len(jobs) - missing}/{len(jobs)} recordings present", flush=True)
    return [it for it, n in zip(items, sizes) if n]


def align_all(cfg, todo, words, device):
    """Manifest entries with word times; badly fitting recordings dropped."""
    from qalign.ctc import blank_or_space, force_align

    net = recover.model_from_onnx(cfg.paths.init_onnx).to(device).eval()

    def load(job):  # decoding (soundfile/soxr) releases the GIL: threads keep the GPU busy
        r, s, a = job
        try:
            return audio.load(os.path.join(cfg.paths.data_dir, r, f"{s:03d}{a:03d}.mp3"))
        except Exception:
            return None

    def decoded(jobs, ahead=32):  # in order, at most `ahead` waves decoded ahead of the GPU (memory stays flat)
        with cf.ThreadPoolExecutor(max(1, os.cpu_count() or 2)) as pool:
            window = [pool.submit(load, j) for j in jobs[:ahead]]
            for k in range(len(jobs)):
                if k + ahead < len(jobs):
                    window.append(pool.submit(load, jobs[k + ahead]))
                yield window.pop(0).result()

    out, dropped, t0 = [], 0, time.time()
    for n, ((r, s, a), wave) in enumerate(zip(todo, decoded(todo))):
        if wave is None:
            dropped += 1
            continue
        dur = len(wave) / audio.SAMPLE_RATE
        if dur > cfg.data.max_seconds or dur < 0.5:
            dropped += 1
            continue
        with torch.no_grad():
            feats = features.fbank(torch.from_numpy(wave).to(device))
            lp, _ = net(feats[None], torch.tensor([feats.shape[0]], device=device))
        lp = blank_or_space(lp[0].float().cpu().numpy())
        w = words[(s, a)]
        fa = force_align(lp, w)
        if fa is None:
            dropped += 1
            continue
        fit = float(np.mean([np.median(p) for _, _, p in fa]))
        if fit < cfg.data.min_fit:
            dropped += 1
            continue
        out.append({"reciter": r, "file": f"{s:03d}{a:03d}.mp3", "surah": s, "ayah": a, "duration": round(dur, 3),
                    "words": w, "times": [(round(f0 * 0.04, 3), round(f1 * 0.04, 3)) for f0, f1, _ in fa],
                    "fit": round(fit, 3)})
        if (n + 1) % 500 == 0:
            print(f"  aligned {n + 1}/{len(todo)} ({time.time() - t0:.0f} s, {dropped} dropped)", flush=True)
    print(f"  aligned {len(out)}, dropped {dropped} (unreadable, too long, or label did not fit)", flush=True)
    return out


def main():
    args = config.parser(__doc__).parse_args()
    cfg = config.load(args.config, args.set)
    os.makedirs(cfg.paths.state_dir, exist_ok=True)
    manifest = os.path.join(cfg.paths.state_dir, "manifest.jsonl")
    valid = os.path.join(cfg.paths.state_dir, "valid.jsonl")
    if os.path.exists(manifest) and os.path.exists(valid):
        print("manifest present: fetching its recordings", flush=True)
        for p in (manifest, valid):
            data.write_manifest(p, redownload(cfg, data.read_manifest(p)))
        return 0
    words = quran_words(getattr(cfg.paths, "quran_json", None))
    ayahs = eligible(words, cfg.data.surahs)
    print(f"{len(ayahs)} eligible ayahs; downloading up to {cfg.data.hours_per_reciter} h per reciter", flush=True)
    got = download(cfg, ayahs)
    todo = [(r, s, a) for r, lst in got.items() for s, a in lst]
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"aligning {len(todo)} recordings on {device}", flush=True)
    items = align_all(cfg, todo, words, device)
    is_valid = lambda it: zlib.crc32(f"{it['reciter']}/{it['file']}".encode()) % 10000 < cfg.data.valid_fraction * 10000
    data.write_manifest(manifest, [it for it in items if not is_valid(it)])
    data.write_manifest(valid, [it for it in items if is_valid(it)])
    hours = sum(it["duration"] for it in items) / 3600
    print(f"manifest: {len(items)} recordings, {hours:.1f} h ({sum(map(is_valid, items))} for validation)", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
