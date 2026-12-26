"""Nano checker: listen to Nano's captions and explain the mistakes. Only this computer can open it. Python's own library is enough.
    double-click Start.bat, or: python serve.py [--no-browser]   -> http://127.0.0.1:8767/
Reads data/recordings.json + data/results/, writes checks/<id>.json (the user's marks with the result they judged)."""
import hashlib, http.server, json, os, re, shutil, subprocess, sys, threading, time, urllib.parse, urllib.request, webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]
PORT = int(os.environ.get("NANO_CHECKER_PORT", 8767)); CHECKS = Path(os.environ.get("NANO_CHECKER_CHECKS", HERE / "checks")); DATA = HERE / "data"
FILES = {"/": (HERE / "page.html", "text/html; charset=utf-8"), "/hafs.ttf": (ROOT / "Assets/AyahStudio/Quran/Resources/fonts/UthmanicHafs_V22.ttf", "font/ttf"),
         "/inter.ttf": (ROOT / "Assets/AyahStudio/UI/Fonts/Inter-Regular.ttf", "font/ttf"), "/inter-bold.ttf": (ROOT / "Assets/AyahStudio/UI/Fonts/Inter-SemiBold.ttf", "font/ttf"),
         "/logo.svg": (ROOT / "AssetSources/brand/AyahStudio-mark.svg", "image/svg+xml")}
KINDS = {"extra", "wrong", "missing", "repeat", "time", "stretch", "other"}
lock = threading.Lock(); cache = {}


def load(p):
    try: return json.loads(p.read_text(encoding="utf-8"))
    except FileNotFoundError: return None


def result(i):  # with a short name for this exact result: a later Nano run may differ from the one judged
    p = DATA / "results" / (i + ".json")
    try: b = p.read_bytes()
    except FileNotFoundError: return None
    return {**json.loads(b), "version": hashlib.sha256(b).hexdigest()[:12]}


def summary(i):  # for the list; read again only when the file changes
    p = DATA / "results" / (i + ".json")
    try: t = p.stat().st_mtime_ns
    except FileNotFoundError: return {"state": "waiting"}
    if cache.get(i, (0,))[0] != t:
        r = load(p)
        cache[i] = (t, {"state": "failed", "why": r["failed"]} if "failed" in r else {"state": "ok" if r["words"] else "empty", "words": len(r["words"]), "doubt": r["doubt"],
                        "look": sum("why" in w for w in r["words"]) + len(r["left"]), "agrees": r["agrees"]})
    return cache[i][1]


def checked(i):
    try: c = load(CHECKS / (i + ".json"))
    except ValueError: return {"broken": True}  # never overwritten: see post_check
    return c and {"marks": len(c["marks"]), "right": c["right"], "listened": c["listened"]}


def recordings():
    return [{**r, **summary(r["id"]), "check": checked(r["id"])} for r in load(DATA / "recordings.json") or []]


def write_check(i, c):
    CHECKS.mkdir(parents=True, exist_ok=True); part = CHECKS / (i + ".part")
    judged = json.dumps(c["judged"], ensure_ascii=False, separators=(",", ":")); head = json.dumps({k: v for k, v in c.items() if k != "judged"}, ensure_ascii=False, indent=1)
    with part.open("w", encoding="utf-8", newline="\n") as f:
        f.write(head[:-2] + ',\n "judged": ' + judged + "\n}\n"); f.flush(); os.fsync(f.fileno())
    for k in range(20):
        try: os.replace(part, CHECKS / (i + ".json")); return
        except PermissionError: time.sleep(.05)  # Windows: a virus scanner or the list is reading it
    raise OSError("the file is in use by another program")


def clean(m):
    """Only what the page may write; anything else is refused."""
    if not isinstance(m, dict) or m.get("kind") not in KINDS or not isinstance(m.get("at"), (int, float)): raise ValueError("mark")
    out = {"id": str(m.get("id", ""))[:40], "kind": m["kind"], "at": round(float(m["at"]), 2), "note": str(m.get("note", ""))[:20000]}
    for k in ("word", "left"):
        if m.get(k) is not None:
            w = m[k]; out[k] = {x: w[x] for x in ("index", "surah", "ayah", "word", "text", "start", "end") if x in w}
    for k in ("spoken", "language"):
        if m.get(k): out[k] = True if k == "spoken" else str(m[k])[:12]
    return out


class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def ok(self):  # other websites must not reach this server through the browser
        me = (f"127.0.0.1:{PORT}", f"localhost:{PORT}"); o = self.headers.get("Origin")
        if self.headers.get("Host") in me and (o is None or o.removeprefix("http://") in me): return True
        self.close_connection = True; self.send_error(403); return False

    def send(self, body, kind="application/json; charset=utf-8", code=200):
        if not isinstance(body, bytes): body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff"); self.end_headers(); self.wfile.write(body)

    def known(self, i):
        return i if re.fullmatch(r"[\w-]{1,80}", i or "") and any(r["id"] == i for r in load(DATA / "recordings.json") or []) else None

    def do_GET(self):
        if not self.ok(): return
        u = urllib.parse.urlsplit(self.path); q = dict(urllib.parse.parse_qsl(u.query))
        if u.path in FILES: p, kind = FILES[u.path]; return self.send(p.read_bytes(), kind)
        if u.path == "/ping": return self.send({"app": "nano-checker"})
        if u.path == "/list": return self.send({"recordings": recordings(), "skipped": load(DATA / "skipped.json") or [], "surahs": self.surahs()})
        if u.path == "/open" and (i := self.known(q.get("id"))):
            try: c = load(CHECKS / (i + ".json"))
            except ValueError: return self.send({"error": f"The saved check checks/{i}.json is damaged. It was left as it is; ask Claude to repair it."}, code=500)
            return self.send({"result": result(i), "check": c})
        m = re.fullmatch(r"/audio/([\w-]+\.opus)", u.path)
        if m and (p := HERE / "audio" / m[1]).is_file(): return self.media(p)
        self.send_error(404)

    @staticmethod
    def surahs():
        return [s["transliteration"] for s in load(ROOT / "Assets/AyahStudio/Quran/Resources/quran-uthmani.json")["surahs"]]

    def media(self, p):
        n = p.stat().st_size; m = re.match(r"bytes=(\d+)-(\d*)$", self.headers.get("Range", "")); a, b = 0, n - 1
        if m: a = int(m[1]); b = min(n - 1, int(m[2])) if m[2] else n - 1
        if a > b: return self.send_error(416)
        self.send_response(206 if m else 200); self.send_header("Content-Type", "audio/ogg"); self.send_header("Accept-Ranges", "bytes"); self.send_header("Content-Length", str(b - a + 1))
        if m: self.send_header("Content-Range", f"bytes {a}-{b}/{n}")
        self.end_headers()
        try:
            with p.open("rb") as f: f.seek(a); self.wfile.write(f.read(b - a + 1))
        except ConnectionError: pass  # the player skipped to another place

    def do_POST(self):
        if not self.ok(): return
        u = urllib.parse.urlsplit(self.path); q = dict(urllib.parse.parse_qsl(u.query)); n = int(self.headers.get("Content-Length") or 0)
        if not 0 <= n < 2_000_000: self.close_connection = True; return self.send({"error": "Too much text."}, code=413)
        raw = self.rfile.read(n); i = self.known(q.get("id"))
        if u.path == "/check" and i:
            try: b = json.loads(raw); marks = [clean(m) for m in b["marks"]]; right, listened, rev, version = bool(b["right"]), bool(b["listened"]), int(b["rev"]), str(b["version"])
            except (ValueError, KeyError, TypeError): return self.send({"error": "This could not be understood."}, code=400)
            if right and marks: return self.send({"error": "It cannot be all right and have mistakes."}, code=400)
            with lock:
                try: old = load(CHECKS / (i + ".json"))
                except ValueError: return self.send({"error": "The saved check of this recording is damaged and was left as it is."}, code=500)
                if rev != (old["rev"] if old else 0): return self.send({"error": "This recording was changed in another window. Reload this page to go on."}, code=409)
                judged = old["judged"] if old else result(i)
                if not judged or judged["version"] != version: return self.send({"error": "Nano's result changed meanwhile. Reload this page to go on."}, code=409)
                rec = next(r for r in load(DATA / "recordings.json") if r["id"] == i); now = time.strftime("%Y-%m-%d %H:%M:%S")
                try: write_check(i, {"id": i, "title": rec["title"], "holdout": rec["holdout"], "rev": rev + 1, "started": old["started"] if old else now, "saved": now, "right": right, "listened": listened, "marks": marks, "judged": judged})
                except OSError as e: return self.send({"error": f"The file could not be written: {e}"}, code=500)
            return self.send({"rev": rev + 1})
        if u.path == "/renew" and i:  # judge Nano's newer result; the older check is kept beside it
            with lock:
                f = CHECKS / (i + ".json")
                if f.exists(): to = CHECKS / "older"; to.mkdir(exist_ok=True); os.replace(f, to / f"{i}-{time.strftime('%Y%m%d-%H%M%S')}.json")
            return self.send({})
        self.send_error(404)

    def log_message(self, *a): pass


def show(url):
    """Chrome first (its speech recognition is the best tried one), then Edge, then whatever the computer uses."""
    if os.name == "nt":
        for part in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe"):
            for base in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData"):
                p = Path(os.environ.get(base, "C:\\")) / part
                if p.is_file(): subprocess.Popen([str(p), url]); return
    webbrowser.open(url)


if __name__ == "__main__":
    url = f"http://127.0.0.1:{PORT}/"; quiet = "--no-browser" in sys.argv
    try: srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H) if os.name != "nt" else None
    except OSError: srv = None
    if srv is None:
        try: running = json.loads(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url + "ping", timeout=1).read()).get("app") == "nano-checker"
        except Exception: running = False
        if running:
            print("The checker is already running: opening it."); quiet or show(url); sys.exit(0)
        if os.name != "nt": sys.exit(f"Another program uses port {PORT}.")
        http.server.ThreadingHTTPServer.allow_reuse_address = False  # Windows: two programs could share the port otherwise
        try: srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H)
        except OSError: sys.exit(f"Another program uses port {PORT}. Close it and try again.")
    print(f"Nano checker: {url}\nLeave this window open while you listen. Close it when you are done; everything is saved.", flush=True)
    if not quiet: threading.Timer(.5, show, [url]).start()
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
