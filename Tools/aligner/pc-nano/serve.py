"""Test page for Nano on the PC, with the phone app's own code (build.sh first). Only this computer can open it.
    python Tools/aligner/pc-nano/serve.py   -> http://127.0.0.1:8766/
Recordings, results: %LOCALAPPDATA%/AyahStudio/nano-test. One job at a time; the model's memory is freed after each."""
import hashlib, http.server, json, os, re, shutil, subprocess, threading, time, urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[2]
D = Path(os.environ["LOCALAPPDATA"]) / "AyahStudio" / "nano-test"
REC, RES = D / "recordings", D / "results"
REV = ROOT / "Tools/aligner/reviews/nano"  # the user's own checks by ear = the answers Nano is measured against
JAVA = r"C:\Program Files\Unity\Hub\Editor\6000.0.85f2\Editor\Data\PlaybackEngines\AndroidPlayer\OpenJDK\bin\java.exe"
M = ROOT / "AssetSources/models"; NANO = M / "cohere-transcribe-2.0-nano/phone"; MFA = M / "mfa-quran-hafs/phone"
ASSETS = ROOT / "Tools/v3-aligner-app/app/src/main/assets"
RESOURCES = ROOT / "Assets/AyahStudio/Quran/Resources"
KINDS = {".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
         ".aac": "audio/aac", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav", ".flac": "audio/flac"}
job = {"running": False}; lock = threading.Lock(); PORT = 8766


def key(p):  # results belong to one file as it is now
    s = p.stat(); return re.sub(r"[^\w.-]", "_", p.name) + "-" + hashlib.sha1(f"{p.name}|{s.st_size}".encode()).hexdigest()[:8]


def like_phone(p):
    """Android's decoder starts HE-AAC 962 samples (its SBR delay, 22 ms) before ffmpeg's; Nano writes other words for such a shift."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=profile", "-of", "csv=p=0", str(p)], capture_output=True, text=True)
    return ["-af", "atrim=start_sample=962,asetpts=N/SR/TB"] if r.stdout.strip().startswith("HE-AAC") else []


def review(p):
    f = REV / (key(p) + ".json")
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None


def align(p, rng):
    """rng: [] or [surah, from, to]. Returns the result; also used by check.py."""
    RES.mkdir(parents=True, exist_ok=True)
    k = key(p); pcm, tmp, out = RES / (k + ".f32"), RES / (k + ".tmp"), RES / (k + ".json")
    try:
        job.update(stage="Reading audio", part=0)
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(p), "-vn", *like_phone(p), "-ac", "1", "-ar", "16000", "-f", "f32le", str(pcm)], check=True, capture_output=True)
        cp = os.pathsep.join([str(D / "pc-nano.jar")] + [str(x) for x in (D / "lib").glob("*.jar")])
        pr = subprocess.Popen([JAVA, "-Xmx900m", "-Dfile.encoding=UTF-8", "-cp", cp, "com.ayahstudio.aligner.pc.PcNanoKt", str(pcm), str(tmp), str(NANO), str(MFA), str(ASSETS),
                               str(RES / (k + ".heard"))] + [str(v) for v in rng], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
                              env={**os.environ, "ORT_DISABLE_TELEMETRY": "1"})
        tail = []
        for line in pr.stdout:
            if line.startswith("P "):
                s, f = line[2:].rsplit("|", 1); job.update(stage=s, part=float(f))
            else: tail = (tail + [line.strip()])[-6:]
        if pr.wait(): raise RuntimeError(" ".join(tail) or "Nano stopped (not enough memory?)")
        os.replace(tmp, out)
        return json.loads(out.read_text(encoding="utf-8"))
    finally:
        for x in (pcm, tmp): x.unlink(missing_ok=True)


def work(p, rng):
    try: align(p, rng); job.update(error="")
    except subprocess.CalledProcessError as e: job.update(error="This file could not be read: " + e.stderr.decode(errors="replace")[-200:])
    except Exception as e: job.update(error=str(e)[-400:])
    finally: job.update(running=False)


class H(http.server.BaseHTTPRequestHandler):
    def ok(self):  # other websites must not reach this server through the browser
        me = (f"127.0.0.1:{PORT}", f"localhost:{PORT}"); o = self.headers.get("Origin")
        if self.headers.get("Host") in me and (o is None or o.removeprefix("http://") in me): return True
        self.send_error(403); return False

    def send(self, body, kind="application/json; charset=utf-8", code=200):
        if not isinstance(body, bytes): body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(body)

    def rec(self, name):
        p = REC / Path(name).name
        return p if p.suffix.lower() in KINDS and p.is_file() else None

    def do_GET(self):
        if not self.ok(): return
        u = urllib.parse.urlsplit(self.path); q = dict(urllib.parse.parse_qsl(u.query))
        if u.path == "/": return self.send((HERE / "page.html").read_bytes(), "text/html; charset=utf-8")
        if u.path == "/hafs.ttf": return self.send((RESOURCES / "fonts/UthmanicHafs_V22.ttf").read_bytes(), "font/ttf")
        if u.path == "/surahs":
            s = json.loads((RESOURCES / "quran-uthmani.json").read_text(encoding="utf-8"))["surahs"]
            return self.send([[x["number"], x["transliteration"], x["ayahCount"]] for x in s])
        if u.path == "/list": return self.send([{"name": p.name, "done": (RES / (key(p) + ".json")).exists(), "checked": bool((review(p) or {}).get("checked"))} for p in sorted(REC.iterdir()) if p.suffix.lower() in KINDS])
        if u.path == "/status": return self.send(job)
        p = self.rec(q.get("name", ""))
        if u.path == "/result" and p:
            f = RES / (key(p) + ".json"); return self.send(f.read_bytes() if f.exists() else b"null")
        if u.path == "/review" and p: return self.send(review(p))
        if u.path == "/media" and p: return self.media(p)
        self.send_error(404)

    def media(self, p):
        n = p.stat().st_size; m = re.match(r"bytes=(\d+)-(\d*)$", self.headers.get("Range", "")); a, b = 0, n - 1
        if m: a = int(m[1]); b = min(n - 1, int(m[2])) if m[2] else n - 1
        if a > b: return self.send_error(416)
        self.send_response(206 if m else 200); self.send_header("Content-Type", KINDS[p.suffix.lower()]); self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(b - a + 1))
        if m: self.send_header("Content-Range", f"bytes {a}-{b}/{n}")
        self.end_headers()
        try:
            with p.open("rb") as f:
                f.seek(a); left = b - a + 1
                while left > 0 and (c := f.read(min(1 << 16, left))): self.wfile.write(c); left -= len(c)
        except ConnectionError: pass  # the player skipped to another place

    def do_POST(self):
        if not self.ok(): return
        u = urllib.parse.urlsplit(self.path); q = dict(urllib.parse.parse_qsl(u.query)); n = int(self.headers.get("Content-Length") or 0)
        if u.path == "/upload":
            p = Path(re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", q.get("name", "")))
            if p.suffix.lower() not in KINDS or not n: return self.send({"error": "This kind of file is not supported."}, code=400)
            to, i = REC / p.name, 2
            while to.exists(): to = REC / f"{p.stem} ({i}){p.suffix}"; i += 1
            part = to.with_name(to.name + ".part")
            with part.open("wb") as f:
                while n > 0 and (c := self.rfile.read(min(1 << 16, n))): f.write(c); n -= len(c)
            if n: part.unlink(); return
            part.replace(to); return self.send({"name": to.name})
        if u.path == "/review" and (p := self.rec(q.get("name", ""))) and 0 < n < 1_000_000:
            b = json.loads(self.rfile.read(n)); f = RES / (key(p) + ".json")
            if not f.exists() or not isinstance(b.get("marks"), list): return self.send({"error": "Nothing to check yet."}, code=400)
            r = json.loads(f.read_text(encoding="utf-8")); REV.mkdir(parents=True, exist_ok=True); part = REV / (key(p) + ".part")
            # what was judged is kept with the verdict: a later Nano run may differ
            part.write_text(json.dumps({"name": p.name, "saved": time.strftime("%Y-%m-%d %H:%M"), "checked": bool(b.get("checked")), "marks": b["marks"],
                                        "judged": {k: r[k] for k in ("ranges", "words", "nanoWords")}}, ensure_ascii=False, indent=1), encoding="utf-8")
            part.replace(REV / (key(p) + ".json")); return self.send({})
        if u.path == "/run" and (p := self.rec(q.get("name", ""))):
            rng = [int(v) for v in q["range"].split(",")] if re.fullmatch(r"\d+,\d+,\d+", q.get("range", "")) else []
            with lock:
                if job["running"]: return self.send({"error": "Another recording is being heard."}, code=409)
                job.clear(); job.update(running=True, name=p.name, stage="Starting", part=0, error="")
            threading.Thread(target=work, args=(p, rng), daemon=True).start(); return self.send({})
        self.send_error(404)

    def log_message(self, *a): pass


if __name__ == "__main__":
    if not (D / "pc-nano.jar").exists(): raise SystemExit("Run build.sh first")
    if not shutil.which("ffmpeg"): raise SystemExit("ffmpeg is missing")
    REC.mkdir(parents=True, exist_ok=True); RES.mkdir(parents=True, exist_ok=True)
    print(f"Nano test page: http://127.0.0.1:{PORT}/", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
