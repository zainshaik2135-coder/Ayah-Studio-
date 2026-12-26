"""The clients' files that still lie on this PC, for the editor in this PC's browser: saves a download from Backblaze.
Only this computer can ask (127.0.0.1), only for Ayah Studio's own site, only with the job's password (it stands in the job's
private links, which only the admin can read). Anything else is refused and the editor takes the file from Backblaze."""
import os, re, secrets, shutil, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8768; ROOM = 5_000_000_000  # so much stays free on the disk
NAME = re.compile(r"[A-Za-z0-9_-]{1,80}\.[0-9a-f]{32}")


class Server(ThreadingHTTPServer):
    daemon_threads = True; allow_reuse_address = False  # on Windows True would let two programs share the port


class Near:
    def __init__(self, box, origins, port=PORT): self.box, self.origins, self.port = box, set(origins), port; box.mkdir(parents=True, exist_ok=True)

    def keep(self, job, path):
        """Moves the file here; what the editor needs to ask for it. None = no room."""
        self.drop(job); size = path.stat().st_size
        if shutil.disk_usage(self.box).free < ROOM: return None
        name = f"{job}.{secrets.token_hex(16)}"; os.replace(path, self.box / name)
        return {"url": f"http://127.0.0.1:{self.port}/{name}", "size": size}

    def drop(self, job):
        for f in self.box.glob(job + ".*"):
            try: f.unlink()
            except PermissionError: pass  # being read now: the next tidying takes it

    def jobs(self): return {f.name.split(".")[0] for f in self.box.iterdir()}

    def start(self):
        near = self

        class Answer(BaseHTTPRequestHandler):
            def log_message(self, *_): pass

            def allowed(self): return self.headers.get("Host") == f"127.0.0.1:{near.port}" and self.headers.get("Origin") in near.origins

            def head(self, code, **h):
                self.send_response(code)
                if self.allowed(): self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
                for k, v in {"Vary": "Origin", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", **h}.items(): self.send_header(k.replace("_", "-"), str(v))
                self.end_headers()

            def do_OPTIONS(self):
                if not self.allowed(): return self.head(403, Content_Length=0)
                self.head(204, Access_Control_Allow_Methods="GET", Access_Control_Allow_Private_Network="true")

            def do_GET(self):
                name = self.path[1:]; f = near.box / name
                if not self.allowed(): return self.head(403, Content_Length=0)
                if not NAME.fullmatch(name) or not f.is_file(): return self.head(404, Content_Length=0)
                with open(f, "rb") as src:
                    self.head(200, Content_Type="application/octet-stream", Content_Length=os.fstat(src.fileno()).st_size)
                    try: shutil.copyfileobj(src, self.wfile, 1 << 20)
                    except ConnectionError: pass

        try: s = Server(("127.0.0.1", self.port), Answer)
        except OSError: print("  the editor will take files from Backblaze: another program uses port " + str(self.port), flush=True); return None
        threading.Thread(target=s.serve_forever, daemon=True).start(); return s
