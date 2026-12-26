"""Nano over every recording of data/recordings.json, resumable: one result file each, written as soon as it is done.
    python run.py [events|crowd|wikimedia] [--limit N] [--retry-failed] [--minutes N]      after build.sh and collect.py
A recording that fails gets a result with "failed": it stays in the list. One job at a time, low priority."""
import argparse, difflib, fcntl, json, os, re, statistics, subprocess, sys, time, unicodedata, urllib.request
from pathlib import Path

from cloud import small
from collect import web

HERE = Path(__file__).resolve().parent; APP = HERE.parent; ROOT = APP.parents[1]
H = Path(os.environ.get("NANO_HOME", Path.home() / ".cache/ayah-nano")); RAW = Path(os.environ.get("NANO_DATA", Path.home() / "nano-data")) / "audio"; TMP = H / "tmp"
M = ROOT / "AssetSources/models"; RES = APP / "data/results"


def like_phone(p):  # serve.py of pc-nano: Android starts HE-AAC 962 samples before ffmpeg does
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=profile", "-of", "csv=p=0", str(p)], capture_output=True, text=True)
    return ["-af", "atrim=start_sample=962,asetpts=N/SR/TB"] if r.stdout.strip().startswith("HE-AAC") else []


class Nano:
    p = None

    def start(self):
        cp = os.pathsep.join([str(H / "pc-nano.jar")] + [str(x) for x in (H / "lib").glob("*.jar")])
        self.p = subprocess.Popen(["nice", "-n", "10", "java", "-Xmx5g", "-cp", cp, "com.ayahstudio.aligner.pc.Batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  text=True, encoding="utf-8", env={**os.environ, "ORT_DISABLE_TELEMETRY": "1", "JAVA_TOOL_OPTIONS": "-Dfile.encoding=UTF-8"}); self.n = 0

    def __call__(self, args):
        if self.p is None or self.p.poll() is not None or self.n >= 100: self.stop(); self.start()  # a fresh one now and then: memory
        self.n += 1; self.p.stdin.write("\t".join(map(str, args)) + "\n"); self.p.stdin.flush()
        for line in self.p.stdout:
            if line.startswith("DONE"): return
            if line.startswith("FAIL "): self.stop(); raise RuntimeError(line[5:].strip())
        raise RuntimeError("Nano stopped by itself (memory?)")

    def stop(self):
        if self.p: self.p.stdin.close(); self.p.wait(); self.p = None


FOLD = {"ٱ": "ا", "أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ؤ": "و", "ئ": "ي", "ة": "ه", "ء": ""}


def plain(s):
    return "".join(FOLD.get(c, c) for c in s if unicodedata.category(c) == "Lo")


def close(a, b):  # alifs are written differently in the mushaf and by Nano
    a, b = plain(a).replace("ا", "") or "ا", plain(b).replace("ا", "") or "ا"
    return difflib.SequenceMatcher(None, a, b, False).ratio()


def doubts(r):
    """Marks what is worth a listen, from Nano's own output only: "why" on a caption word, "left" = words Nano wrote that no caption holds."""
    nano, words = r["nanoWords"], r["words"]; used = set()
    for w in words:
        why = []; near = [k for k, n in enumerate(nano) if n["start"] < w["end"] + .25 and n["end"] > w["start"] - .25]
        if near:
            best = max(near, key=lambda k: close(w["text"], nano[k]["w"])); s = close(w["text"], nano[best]["w"])
            joined = close(w["text"], "".join(nano[k]["w"] for k in near)); used |= {best} if s >= .5 else set()
            if max(s, joined) < .6: why.append("heard:" + nano[best]["w"])
        elif not w["stopWord"]: why.append("silent")
        if w["estimated"]: why.append("guessed")
        if w["stopWord"]: why.append("added")
        if w["end"] - w["start"] < .12: why.append("short")
        for m in w["madds"]:
            if (m["golden"] >= 4 and m["harakat"] < m["golden"] * .3) or m["harakat"] > max(8, m["golden"] * 2): why.append("stretch"); break
        if why: w["why"] = why
    left = []
    for k, n in enumerate(nano):
        if k in used or any(w["start"] < n["end"] - .05 and w["end"] > n["start"] + .05 for w in words): continue
        left.append(n)
    r["left"] = left; bad = sum(1 for w in words if "why" in w) + len(left)
    r["doubt"] = round(1.0 if not words else bad / (len(words) + len(left)), 3)


def found(words):
    """The ayahs that got captions (the finder's own ranges are one ayah wider at each side on purpose)."""
    out = {}
    for w in words:
        if w["ayah"] > 0: out.setdefault(w["surah"], []).append(w["ayah"])
    return [{"surah": s, "from": min(a), "to": max(a)} for s, a in out.items()]


def compare(known, got):
    """What the source says against what the finder found."""
    if not known: return None
    if not got: return "nothing found"
    if {k["surah"] for k in known} != {g["surah"] for g in got}: return "other surah"
    for k in known:
        if "from" not in k: continue
        gs = [g for g in got if g["surah"] == k["surah"]]
        if min(g["from"] for g in gs) != k["from"] or max(g["to"] for g in gs) != k["to"]: return "other ayahs"
    return "same"


def judge(rec, res):
    for w in res["words"]: w.pop("why", None)
    doubts(res); res["found"] = found(res["words"]); res["agrees"] = compare(rec.get("known"), res["found"])


def write(out, res):
    part = out.with_suffix(".part"); part.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"); os.replace(part, out)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("sources", nargs="*"); ap.add_argument("--limit", type=int); ap.add_argument("--minutes", type=float); ap.add_argument("--retry-failed", action="store_true"); ap.add_argument("--longest", type=float, help="leave out what is longer than this many seconds"); ap.add_argument("--fetched", action="store_true", help="only Wikimedia files that collect.py fetch has already brought"); ap.add_argument("--drop", action="store_true", help="delete a Wikimedia file once Nano has heard it"); ap.add_argument("--ids"); ap.add_argument("--marks", action="store_true", help="only work out the doubt marks again, without Nano")
    a = ap.parse_args(); RES.mkdir(parents=True, exist_ok=True); TMP.mkdir(parents=True, exist_ok=True); gate = open(TMP / "lock", "w"); fcntl.flock(gate, fcntl.LOCK_EX | fcntl.LOCK_NB); nano = Nano(); t0 = time.time(); done = audio = 0; spent = 0.0
    todo = [r for r in json.loads((APP / "data/recordings.json").read_text(encoding="utf-8")) if not a.sources or r["source"] in a.sources]
    if a.longest: todo = [r for r in todo if r["seconds"] <= a.longest]
    if a.marks:
        for r in todo:
            f = RES / (r["id"] + ".json")
            if f.exists() and "failed" not in (res := json.loads(f.read_text(encoding="utf-8"))): judge(r, res); write(f, res)
        return
    if a.ids: todo = [r for r in todo if r["id"] in a.ids.split(",")]
    for r in todo:
        out = RES / (r["id"] + ".json")
        if out.exists() and not (a.retry_failed and "failed" in json.loads(out.read_text(encoding="utf-8"))): continue
        if a.fetched and not (RAW / r["raw"]).exists(): continue
        if (a.limit and done >= a.limit) or (a.minutes and time.time() - t0 > a.minutes * 60): break
        pcm, tmp, heard = TMP / "a.f32", TMP / "a.json", TMP / "a.heard"; t = time.time(); src = RAW / r["raw"]
        for x in (pcm, tmp, heard): x.unlink(missing_ok=True)
        try:
            if r.get("url"): web(r["url"], src)
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-vn", *like_phone(src), "-ac", "1", "-ar", "16000", "-f", "f32le", str(pcm)], check=True, capture_output=True)
            if pcm.stat().st_size < 6400: raise RuntimeError("no sound in the file")
            nano([pcm, tmp, M / "cohere-transcribe-2.0-nano/phone", M / "mfa-quran-hafs/phone", H / "assets", heard])
            res = json.loads(tmp.read_text(encoding="utf-8"))
            if abs(res["audioMs"] / 1000 - r["seconds"]) > 2 + r["seconds"] * .02: raise RuntimeError(f"heard {res['audioMs'] / 1000:.0f} s, but the recording has {r['seconds']:.0f} s")
            judge(r, res)
        except subprocess.CalledProcessError as e: res = {"failed": "The sound file could not be read: " + e.stderr.decode(errors="replace").strip()[-200:]}
        except Exception as e: res = {"failed": str(e)[-300:]}
        took = time.time() - t; res["tookSeconds"] = round(took, 1)
        write(out, res)
        if r.get("url") and "failed" not in res: small(src, r)
        if a.drop and r.get("url"): src.unlink(missing_ok=True)
        done += 1; audio += r["seconds"]; spent += took
        print(f"{r['id']} {r['seconds']:.0f} s in {took:.0f} s | {res.get('failed') or str(len(res['words'])) + ' words, ' + str(res['agrees']) + ', doubt ' + str(res['doubt'])}", flush=True)
    nano.stop(); print(f"{done} recordings, {audio / 60:.1f} min of sound in {spent / 60:.1f} min ({audio / max(spent, .1):.1f}x)")


if __name__ == "__main__": main()
