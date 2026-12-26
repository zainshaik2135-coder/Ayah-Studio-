"""Nano hears what the user added: a video on the claude.ai page, or any sound / video attached in the chat (the page's storage takes no audio). None of it goes into git.
    python videos.py <videos.jsonl> <id> <part file> [<part file> ...]
videos.jsonl = db_list of "videos" (as_file); part files = read_asset of its asset, in order. Writes ~/nano-data/videos/<id>/*.json and prints the db_write_files entries that put the captions on the page.
    python videos.py chat <file> <title>       also makes own-<x>.ogg: publish that file to the page FIRST, and remove it when the user deletes the recording (no videos/<id> any more)."""
import datetime, hashlib, json, subprocess, sys, time
from pathlib import Path

import run

BOX = run.RAW.parent / "videos"; PART = 60_000  # letters; a document holds 256 KB


def main():
    if sys.argv[1] == "chat":
        src = Path(sys.argv[2]); i = f"own-{int(time.time()):x}"; doc = None; out = BOX / i; out.mkdir(parents=True, exist_ok=True)
    else:
        i = sys.argv[2]; doc = next(d for l in Path(sys.argv[1]).read_text(encoding="utf-8").splitlines() if l.startswith("{") and (d := json.loads(l)).get("id", "").split("/")[-1] == i)
        out = BOX / i; out.mkdir(parents=True, exist_ok=True); src = out / "video"; src.write_bytes(b"".join(Path(p).read_bytes() for p in sys.argv[3:]))
        if src.stat().st_size != doc["data"]["bytes"]: raise SystemExit(f"{src.stat().st_size} bytes instead of {doc['data']['bytes']}: a part is missing")
    run.TMP.mkdir(parents=True, exist_ok=True)
    pcm, tmp, heard = run.TMP / "own.f32", run.TMP / "own.json", run.TMP / "own.heard"; nano = run.Nano()
    for x in (pcm, tmp, heard): x.unlink(missing_ok=True)
    try:
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-vn", *run.like_phone(src), "-ac", "1", "-ar", "16000", "-f", "f32le", str(pcm)], check=True, capture_output=True)
        if pcm.stat().st_size < 6400: raise RuntimeError("no sound in the video")
        nano([pcm, tmp, run.M / "cohere-transcribe-2.0-nano/phone", run.M / "mfa-quran-hafs/phone", run.H / "assets", heard]); res = json.loads(tmp.read_text(encoding="utf-8")); run.judge({}, res)
    except subprocess.CalledProcessError: res = {"failed": "There is no sound in this video, or it could not be read."}
    except Exception as e: res = {"failed": str(e)[-300:]}
    finally: nano.stop()
    t = json.dumps(res, ensure_ascii=False, separators=(",", ":")); n = hashlib.sha256(t.encode()).hexdigest()[:12]; (BOX / f"{i}-{n}.json").write_text(t, encoding="utf-8")
    bits = [t[k:k + PART] for k in range(0, len(t), PART)]; files = []
    for k, b in enumerate(bits): p = out / f"part-{k}.json"; p.write_text(json.dumps({"json": b, "parts": len(bits)}, ensure_ascii=False), encoding="utf-8"); files.append({"op": "set", "path": f"videoresults/{i}-{n}-{k}", "file_path": str(p)})
    head = {"version": n, "state": "failed", "why": res["failed"]} if "failed" in res else {"version": n, "state": "ok" if res["words"] else "empty", "words": len(res["words"]), "doubt": res["doubt"], "look": sum("why" in w for w in res["words"]) + len(res["left"]), "agrees": None, "seconds": round(res["audioMs"] / 1000, 1)}
    if not doc:
        ogg = out / f"{i}.ogg"; subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-vn", "-map_metadata", "-1", "-ac", "1", "-c:a", "libopus", "-b:a", "24k", str(ogg)], check=True)
        head = {"title": sys.argv[3], "ogg": ogg.name, "bytes": ogg.stat().st_size, "seconds": 0, "added": f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S}", **head}; print("publish first:", ogg)
    p = out / "video.json"; p.write_text(json.dumps(head, ensure_ascii=False), encoding="utf-8"); files.append({"op": "update", "path": f"videos/{i}", "file_path": str(p), "ifVersion": doc["version"]} if doc else {"op": "set", "path": f"videos/{i}", "file_path": str(p)})
    print(head, "|", "found", res.get("found")); print(json.dumps(files))


if __name__ == "__main__": main()
