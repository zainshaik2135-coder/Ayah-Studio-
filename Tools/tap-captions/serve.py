"""Tap-captioning prototype: local server for web/index.html. Nothing leaves this machine (127.0.0.1 only).

    python Tools/tap-captions/serve.py [--no-open] [--port 8775]

The browser plays the file itself; the server gets a copy for the waveform and for the passage finder.
GET /quran.json, fonts; POST /media?name= -> {id, duration, peaks, rate, gaps}; GET /find?id=&from=;
POST /take?name= -> takes/<name>.json (the recorded taps, to study reaction times later).
"""
import argparse
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import tempfile
import threading
import time
import traceback
import urllib.parse
import uuid
import webbrowser

import numpy as np

import find_passage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
ASSETS = os.path.join(ROOT, "Assets", "AyahStudio")
STORE = os.path.join(tempfile.gettempdir(), "AyahTapCaptions")
TAKES = os.path.join(HERE, "takes")
ROUTES = {
    "/": (os.path.join(HERE, "web", "index.html"), "text/html; charset=utf-8"),
    "/tap.js": (os.path.join(HERE, "web", "tap.js"), "text/javascript; charset=utf-8"),
    "/quran.json": (os.path.join(ASSETS, "Quran", "Resources", "quran-uthmani.json"), "application/json; charset=utf-8"),
    "/hafs.ttf": (os.path.join(ASSETS, "Quran", "Resources", "fonts", "UthmanicHafs_V22.ttf"), "font/ttf"),
    "/inter.ttf": (os.path.join(ASSETS, "UI", "Fonts", "Inter-Regular.ttf"), "font/ttf"),
    "/inter-semibold.ttf": (os.path.join(ASSETS, "UI", "Fonts", "Inter-SemiBold.ttf"), "font/ttf"),
}
RATE = 100          # waveform peaks per second
MAX_BYTES = 4 << 30
_finder, _lock = None, threading.Lock()


def finder():
    global _finder
    with _lock:
        if _finder is None:
            _finder = find_passage.Finder()
        return _finder


def peaks(path):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
                         check=True, capture_output=True).stdout
    x = np.abs(np.frombuffer(raw, np.int16).astype(np.float32)) / 32768
    hop = 8000 // RATE
    return x[:len(x) // hop * hop].reshape(-1, hop).max(axis=1)


def silences(p):
    """Port of Editor/ManualCaptions/SpeechGaps.Find (keep in step)."""
    n = len(p)
    if n < 2:
        return []
    half = max(1, round(0.02 * RATE))
    raw = 20 * np.log10(p + 1e-6)
    total = np.concatenate([[0], np.cumsum(raw, dtype=np.float64)])
    at = np.arange(n)
    lo, hi = np.maximum(0, at - half), np.minimum(n, at + half + 1)
    db = (total[hi] - total[lo]) / (hi - lo)

    def percentile(v, q):
        return np.sort(v)[min(len(v) - 1, int(len(v) * q))]

    around, step = round(1.5 * RATE), max(1, round(0.1 * RATE))
    local = np.array([percentile(db[max(0, i - around):i + around + 1], 0.8) for i in range(0, n, step)])
    quiet = (db < percentile(db, 0.9) - 22) | (db < np.repeat(local, step)[:n] - 12)
    edge = np.flatnonzero(np.diff(np.concatenate([[0], quiet.astype(np.int8), [0]])))
    return [[a / RATE, b / RATE] for a, b in zip(edge[::2].tolist(), edge[1::2].tolist()) if (b - a) / RATE >= 0.3]


def media_path(mid):
    if not re.fullmatch(r"[0-9a-f]{32}", mid or ""):
        raise ValueError("unknown file")
    path = os.path.join(STORE, mid)
    if not os.path.exists(path):
        raise ValueError("unknown file")
    return path


class Handler(http.server.BaseHTTPRequestHandler):
    def send(self, code, body, kind="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        """Only this page may call: other sites in the same browser are refused."""
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        return host.split(":")[0] in ("127.0.0.1", "localhost") and origin in (None, "http://" + host)

    def run(self, work):
        if not self.local():
            self.close_connection = True
            return self.send(403, {"error": "refused"})
        url = urllib.parse.urlsplit(self.path)
        try:
            work(url.path, dict(urllib.parse.parse_qsl(url.query)))
        except (ConnectionError, BrokenPipeError):
            self.close_connection = True
        except Exception as e:
            traceback.print_exc()
            self.close_connection = True
            known = isinstance(e, ValueError)
            self.send(400 if known else 500, {"error": str(e) if known else "This file could not be read."})

    def do_GET(self):
        self.run(self.get)

    def do_POST(self):
        self.run(self.post)

    def get(self, path, q):
        if path in ROUTES:
            file, kind = ROUTES[path]
            with open(file, "rb") as f:
                return self.send(200, f.read(), kind)
        if path == "/find":
            file, start = media_path(q.get("id")), max(0.0, float(q.get("from", 0)))
            t = time.time()
            wave = find_passage.load(file, start)
            f = finder()
            with _lock:
                r = f.find(wave)
            if "time" in r:
                r["time"] = round(r["time"] + start, 2)
            r["took"] = round(time.time() - t, 1)
            return self.send(200, r)
        self.send(404, {"error": "not found"})

    def post(self, path, q):
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size <= MAX_BYTES:
            raise ValueError("The file is empty or too large.")
        if path == "/media":
            mid = uuid.uuid4().hex
            file = os.path.join(STORE, mid)
            with open(file, "wb") as f:
                while size:
                    part = self.rfile.read(min(size, 1 << 20))
                    if not part:
                        raise ConnectionError("upload stopped")
                    f.write(part)
                    size -= len(part)
            try:
                p = peaks(file)
            except subprocess.CalledProcessError:
                raise ValueError("No sound could be read from this file.")
            if len(p) < RATE:
                raise ValueError("This file has no sound.")
            return self.send(200, {"id": mid, "duration": len(p) / RATE, "rate": RATE,
                                   "peaks": [round(float(v), 3) for v in p], "gaps": silences(p)})
        if path == "/take":
            if size > 8 << 20:
                raise ValueError("too large")
            take = json.loads(self.rfile.read(size))
            name = re.sub(r"[^\w\- ]+", "_", os.path.splitext(q.get("name", "take"))[0])[:60].strip() or "take"
            name += time.strftime("-%m%d-%H%M%S") + ".json"
            os.makedirs(TAKES, exist_ok=True)
            with open(os.path.join(TAKES, name), "w", encoding="utf-8") as f:
                json.dump(take, f, ensure_ascii=False, indent=1)
            return self.send(200, {"file": name})
        self.send(404, {"error": "not found"})

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8775)
    p.add_argument("--no-open", action="store_true")
    args = p.parse_args()
    for file, _ in ROUTES.values():
        if not os.path.exists(file):
            raise SystemExit("missing " + file)
    try:
        httpd = Server(("127.0.0.1", args.port), Handler)
    except OSError:
        raise SystemExit(f"port {args.port} is in use: is the page already running at http://127.0.0.1:{args.port}/ ?")
    shutil.rmtree(STORE, ignore_errors=True)
    os.makedirs(STORE, exist_ok=True)
    threading.Thread(target=finder, daemon=True).start()
    url = f"http://127.0.0.1:{args.port}/"
    print("Tap captions:", url, "(Ctrl+C to stop)", flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
