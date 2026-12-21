"""
Local server for the in-browser aligner (Tools/aligner/web). Nothing leaves this machine: it binds to
127.0.0.1, and the model runs inside the browser on the files you add.

    python Tools/aligner/web/serve.py            # opens http://127.0.0.1:8765/
    python Tools/aligner/web/serve.py --no-open --port 9000

Serves web/ plus the model, the bundled Quran text and the Hafs font from the project. Sends the
cross-origin isolation headers the browser needs before the model may use several CPU threads.
"""
import argparse
import json
import http.server
import os
import socketserver
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
SHIPPED = os.path.join(ROOT, "AssetSources", "models", "quran-asr-tiny", "model.int8.onnx")
# Fine-tuned models fetched by Tools/training/kaggle/drive.py: runs/<n>/state/export/model.int8.onnx
RUNS = os.path.join(os.environ.get("LOCALAPPDATA", ""), "AyahStudio", "training-state", "runs")
ROUTES = {
    "/model/model.int8.onnx": SHIPPED,
    "/model/shipped.onnx": SHIPPED,
    "/quran.json": os.path.join(ROOT, "Assets", "AyahStudio", "Quran", "Resources", "quran-uthmani.json"),
    "/hafs.ttf": os.path.join(ROOT, "Assets", "AyahStudio", "Quran", "Resources", "fonts", "UthmanicHafs_V22.ttf"),
}
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
         ".wasm": "application/wasm", ".json": "application/json; charset=utf-8", ".onnx": "application/octet-stream",
         ".ttf": "font/ttf", ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8"}


def models():
    """[{name, label, path}]: the shipped model, then every fetched fine-tuning run (newest first)."""
    out = [{"name": "shipped", "label": "Shipped model", "path": SHIPPED}]
    if os.path.isdir(RUNS):
        for n in sorted((d for d in os.listdir(RUNS) if d.isdigit()), key=int, reverse=True):
            path = os.path.join(RUNS, n, "state", "export", "model.int8.onnx")
            if not os.path.exists(path):
                continue
            step = ""
            try:
                with open(os.path.join(RUNS, n, "state", "export", "report.json")) as f:
                    step = f", step {json.load(f)['step']}"
            except (OSError, ValueError, KeyError):
                pass
            out.append({"name": f"run{n}", "label": f"Fine-tuned run {n}{step}", "path": path})
    # The newest fine-tuned run is the page's default (user, 2026-12-05); the shipped model stays pickable.
    (out[1] if len(out) > 1 else out[0])["default"] = True
    return out


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=HERE, **kw)

    def translate_path(self, path):
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean in ROUTES:
            return ROUTES[clean]
        if clean.startswith("/model/") and clean.endswith(".onnx"):
            hit = next((m["path"] for m in models() if m["name"] == clean[len("/model/"):-len(".onnx")]), None)
            return hit or os.path.join(HERE, "__missing__")
        if clean.endswith(".py"):  # never serve the server itself or other scripts
            return os.path.join(HERE, "__missing__")
        return super().translate_path(path)

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/models.json":
            body = json.dumps([{"name": m["name"], "label": m["label"] + (" (default)" if m.get("default") else ""),
                               "default": bool(m.get("default"))} for m in models()]).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def guess_type(self, path):
        return TYPES.get(os.path.splitext(path)[1].lower(), "application/octet-stream")  # Windows registry MIME types are unreliable

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--no-open", action="store_true")
    args = p.parse_args()
    for path in ROUTES.values():
        if not os.path.exists(path):
            raise SystemExit("missing " + path)
    port = args.port
    for _ in range(20):
        try:
            httpd = Server(("127.0.0.1", port), Handler)
            break
        except OSError:
            port += 1
    else:
        raise SystemExit("no free port")
    url = f"http://127.0.0.1:{port}/"
    print("Aligner page:", url, "(Ctrl+C to stop)")
    if not args.no_open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
