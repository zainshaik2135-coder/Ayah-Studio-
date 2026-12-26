"""The changed chain (NANO_HOME, default ~/.cache/ayah-dev) on words Nano already heard: everything after the model, for quick comparisons.
    python replay.py <out folder> [crowd|events|wikimedia] [--longest S] [--holdout]     then score.py <out folder>
--model = hear again with the changed model code too (slow)."""
import argparse, json, os, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault("NANO_HOME", str(Path.home() / ".cache/ayah-dev"))
import run, cloud

ap = argparse.ArgumentParser(); ap.add_argument("out"); ap.add_argument("sources", nargs="*"); ap.add_argument("--longest", type=float, default=1e9); ap.add_argument("--holdout", action="store_true"); ap.add_argument("--all", action="store_true", help="every recording: the results the checker gets"); ap.add_argument("--model", action="store_true"); ap.add_argument("--jobs", type=int, default=3); ap.add_argument("--ids", nargs="*"); a = ap.parse_args()
OUT = Path(a.out); OUT.mkdir(parents=True, exist_ok=True); local = threading.local(); made = []; TMP = run.H / "tmp" / OUT.name; TMP.mkdir(parents=True, exist_ok=True)


def one(r):
    if not hasattr(local, "nano"): local.nano = run.Nano(); made.append(local.nano)
    src = next((p for p in (run.RAW / r["raw"], cloud.WM / (r["id"] + ".opus")) if p.exists()), None); base = run.RES / (r["id"] + ".json")
    if not src or not base.exists() or (OUT / base.name).exists(): return
    pcm, tmp, heard = (TMP / (r["id"] + x) for x in (".f32", ".json", ".heard")); old = json.loads(base.read_text(encoding="utf-8"))
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-vn", *run.like_phone(src), "-ac", "1", "-ar", "16000", "-f", "f32le", str(pcm)], check=True)
    if a.model: heard.unlink(missing_ok=True)
    else: heard.write_text(json.dumps([[w["w"], round(w["start"] * 1000), round(w["end"] * 1000)] for w in old["nanoWords"]], ensure_ascii=False), encoding="utf-8")
    t = time.time()
    try: local.nano([pcm, tmp, run.M / "cohere-transcribe-2.0-nano/phone", run.M / "mfa-quran-hafs/phone", run.H / "assets", heard]); res = json.loads(tmp.read_text(encoding="utf-8")); run.judge(r, res)
    except Exception as e: res = {"failed": str(e)[-300:]}
    for p in (pcm, tmp, heard): p.unlink(missing_ok=True)
    res["tookSeconds"] = round(time.time() - t, 1); run.write(OUT / base.name, res)


todo = [r for r in json.loads((run.APP / "data/recordings.json").read_text(encoding="utf-8")) if (a.all or r["holdout"] == a.holdout and r["source"] != "archive") and (not a.sources or r["source"] in a.sources) and r["seconds"] <= a.longest and (not a.ids or r["id"] in a.ids)]
t = time.time()
with ThreadPoolExecutor(a.jobs) as ex: list(ex.map(one, todo))
for n in made: n.stop()
print(f"{len(list(OUT.glob('*.json')))} results, {time.time() - t:.0f} s")
