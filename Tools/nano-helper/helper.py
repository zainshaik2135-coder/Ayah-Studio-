"""Nano helper: takes clients' new videos, makes the captions with Nano on this PC, gives them to Ayah Studio.
Logins and jobs: Firebase. Files: Backblaze (files.py); this program alone holds its key and hands out links.
    double-click Start.bat                    works until its window is closed, one video at a time
    Start.bat --storage [endpoint bucket]     once: asks for the Backblaze key and tries it
    Start.bat --setup you@example.com         once: makes this account the admin, lets the two websites send and read files, tries a browser's upload
    --once                                    does what waits, then stops (tests)
Keys lie at %LOCALAPPDATA%/AyahStudio/nano-helper (key.json, storage.json): never in the project folder."""
import datetime, json, os, queue, shutil, subprocess, sys, threading, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent; TOOLS = HERE.parent
HOME = Path(os.environ.get("NANO_HELPER_HOME") or Path(os.environ["LOCALAPPDATA"]) / "AyahStudio" / "nano-helper"); KEY = HOME / "key.json"; STORAGE = HOME / "storage.json"; WORK = HOME / "work"
sys.path[:0] = [str(HERE), str(TOOLS / "aligner" / "pc-nano"), str(TOOLS / "nano-checker" / "linux")]
import files as store  # noqa: E402
from near import Near  # noqa: E402
import serve  # noqa: E402  the same Nano as the test page
from run import doubts  # noqa: E402  the same doubt marks as the mistake checker
MAX_SECONDS = 301; KEEP = {"original": 3, "final": 30}  # days after the client approved, as portal/terms.html says
EMULATOR = bool(os.environ.get("FIRESTORE_EMULATOR_HOST"))


class Told(Exception):
    """A reason the admin can read."""


def connect():
    if EMULATOR:
        from google.auth.credentials import AnonymousCredentials
        from google.cloud import firestore as gf
        return gf.Client(project=os.environ.get("GCLOUD_PROJECT", "demo-ayah"), credentials=AnonymousCredentials()), None
    if not KEY.exists(): raise SystemExit(f"The Firebase key is missing. Put it here:\n  {KEY}")
    import firebase_admin
    from firebase_admin import auth, credentials, firestore
    firebase_admin.initialize_app(credentials.Certificate(str(KEY)))
    return firestore.client(), auth


def now(): return datetime.datetime.now(datetime.timezone.utc)


def server():
    from google.cloud import firestore as gf
    return gf.SERVER_TIMESTAMP


def where(q, field, op, v):
    from google.cloud import firestore as gf
    return q.where(filter=gf.FieldFilter(field, op, v))


def offline(e): return isinstance(e, (ConnectionError, TimeoutError)) or type(e).__module__.startswith(("google.api_core", "requests", "urllib3")) or type(e).__name__ in ("EndpointConnectionError", "ConnectTimeoutError", "ReadTimeoutError", "ConnectionClosedError")


def clean_assets():
    """Nano's word lists out of our own Quran text only."""
    d = HOME / "assets"
    if not (d / "v3_ref.bin").exists(): subprocess.run([sys.executable, str(TOOLS / "nano-checker" / "linux" / "make_assets.py"), str(d)], check=True, capture_output=True)
    return d


# ---------------------------------------------------------------- files on their way, beside Nano's work
def folder(d, job): return f"clients/{d['owner']}/{job}/"


class Desk:
    """Answers uploads within a second or two, also while Nano listens."""

    def __init__(self, db, files, near):
        self.near = near; self.db, self.files, self.todo, self.lock, self.used = db, files, queue.Queue(), threading.Lock(), files.used()

    def start(self):
        threading.Thread(target=self.beat, daemon=True).start(); threading.Thread(target=self.work, daemon=True).start()
        self.watch = self.asked().on_snapshot(lambda docs, *_: [self.todo.put(d.id) for d in docs])

    def asked(self): return where(self.db.collection("uploads"), "state", "in", ["asked", "done"])

    def beat(self):
        while True:
            try:
                self.db.document("status/helper").set({"seen": server()})
                for d in self.asked().stream(): self.todo.put(d.id)  # should the live connection have been lost
            except Exception as e: print("  no connection: " + str(e)[:120], flush=True)
            time.sleep(60)

    def work(self):
        while True:
            i = self.todo.get()
            for wait in (2, 10, 30, 0):
                try: self.answer(i); break
                except Exception as e: print(f"  upload {i[:6]}: {str(e)[:160]}", flush=True); time.sleep(wait)

    def answer(self, i):
        with self.lock:
            ref = self.db.collection("uploads").document(i); s = ref.get()
            if not s.exists: return
            u = s.to_dict(); jobs = self.db.collection("jobs").document(u["job"]); j = jobs.get(); first = u["kind"] == "original"
            if u["state"] not in ("asked", "done"): return
            if not j.exists or j.get("owner") != u["owner"] or (first and j.get("status") != "sending"): ref.update({"state": "refused", "why": "gone"}); return
            key = folder(u, u["job"]) + ("original" if first else f"final-{i}.mp4")
            if u["state"] == "asked":
                if self.used + u["size"] > store.LIMIT: ref.update({"state": "refused", "why": "full"}); print("THE STORAGE IS FULL: delete old jobs in Ayah Studio.", flush=True); return
                multi = u.get("multi") or self.files.begin(key, u["type"], None if first else urllib.parse.quote(u["name"]))
                ref.update({"state": "open", "multi": multi, "part": store.PART, "parts": self.files.parts(key, multi, u["size"]), "why": ""}); return
            if not self.files.finish(key, u["multi"], u["size"]): ref.update({"state": "refused", "why": "incomplete"}); return
            self.used += u["size"]; mine = jobs.collection("private").document("links")
            if first:
                mine.set({"original": key}, merge=True); jobs.update({"status": "uploaded", "updatedAt": server()})
            else:
                old = (mine.get().to_dict() or {}).get("final"); mine.set({"final": key}, merge=True); self.show(u["job"], u["owner"], key); jobs.update({"status": "sent", "updatedAt": server()})
                if old and old != key: self.files.wipe(old)
            ref.update({"state": "stored", "parts": []}); print(f"{time.strftime('%H:%M')} {'received' if first else 'sent to the client'}: {j.get('title')}", flush=True)

    def show(self, job, owner, key): self.db.collection("links").document(job).set({"owner": owner, "final": self.files.link(key), "until": now() + datetime.timedelta(days=store.DAYS)})

    def tidy(self):
        """New links before the old ones end; files whose time is over are deleted, as the client was told; so are deleted jobs."""
        for job in where(self.db.collection("jobs"), "status", "in", ["ready", "sent", "change", "approved", "erasing", "failed"]).stream():
            d = job.to_dict(); at = folder(d, job.id); mine = job.reference.collection("private").document("links"); k = mine.get().to_dict() or {}
            if d["status"] == "erasing": self.erase(job.id, at); continue
            if d["status"] == "approved":
                age = (now() - d["updatedAt"]).days
                for what, days in KEEP.items():
                    if age < days or not k.get(what): continue
                    for x in [k[what], *([k["work"]] if what == "original" and k.get("work") else [])]: self.files.wipe(x)
                    k[what] = None; mine.set({what: None, **({"work": None, "source": None} if what == "original" else {})}, merge=True); print(f"{d['title']}: {what} deleted, {days} days after approval", flush=True)
                    if what == "final": self.db.collection("links").document(job.id).set({"owner": d["owner"], "final": "", "gone": True})
            soon = now() + datetime.timedelta(days=3)
            if (k.get("work") or k.get("original")) and (not k.get("until") or k["until"] < soon): self.source(job.reference, k.get("work") or k["original"])
            l = self.db.collection("links").document(job.id).get().to_dict()
            if k.get("final") and (not l or l.get("until", now()) < soon): self.show(job.id, d["owner"], k["final"])
        for job in self.near.jobs():  # this PC's copies: only while the job is worked on
            j = self.db.collection("jobs").document(job).get()
            if not j.exists or j.get("status") == "approved": self.near.drop(job)
        for u in self.db.collection("uploads").stream():
            if not self.db.collection("jobs").document(u.get("job")).get().exists: self.files.wipe(folder(u.to_dict(), u.get("job"))); u.reference.delete()
        self.files.abandon("clients/", now() - datetime.timedelta(days=8)); self.used = self.files.used()

    def source(self, job, key): job.collection("private").document("links").set({"source": self.files.link(key), "until": now() + datetime.timedelta(days=store.DAYS)}, merge=True)

    def erase(self, job, at):
        self.files.wipe(at); self.near.drop(job); ref = self.db.collection("jobs").document(job)
        for d in ref.collection("private").stream(): d.reference.delete()
        for d in where(self.db.collection("uploads"), "job", "==", job).stream(): d.reference.delete()
        self.db.collection("links").document(job).delete(); ref.delete(); self.used = self.files.used(); print("a job and its files were deleted", flush=True)


# ---------------------------------------------------------------- Nano
def probe(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration,format_name:stream=codec_type,codec_name,pix_fmt:stream_disposition=attached_pic", "-of", "json", str(p)], capture_output=True, text=True)
    if r.returncode: raise Told("The file could not be read. It may be damaged, or not a video or sound.")
    d = json.loads(r.stdout); s = [x for x in d.get("streams", []) if not x.get("disposition", {}).get("attached_pic")]
    v = next((x for x in s if x["codec_type"] == "video"), None); a = next((x for x in s if x["codec_type"] == "audio"), None)
    if not a: raise Told("There is no sound in this file.")
    try: seconds = float(d["format"]["duration"])
    except (KeyError, ValueError): raise Told("The length of the file could not be found.")
    if seconds > MAX_SECONDS: raise Told(f"The file is {seconds / 60:.1f} minutes long, the limit is 5.")
    return v, a, d["format"]["format_name"]


def every_browser(v, a, box):
    if v: return any(x in box for x in ("mp4", "webm")) and v["codec_name"] in ("h264", "vp8", "vp9", "av1") and v.get("pix_fmt") in ("yuv420p", "yuvj420p") and a["codec_name"] in ("aac", "mp3", "opus", "vorbis")
    return a["codec_name"] in ("aac", "mp3", "opus", "vorbis", "flac") or a["codec_name"].startswith("pcm_")


def copy_for_browsers(src, to, v):
    cmd = ["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-map", "0:a:0"]
    if v: cmd += ["-map", "0:v:0", "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p"]
    r = subprocess.run(cmd + ["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", str(to)], capture_output=True, text=True)
    if r.returncode: raise Told("A copy for the editor could not be made: " + r.stderr.strip()[-300:])


def do(ref, d, desk):
    box = WORK / ref.id; shutil.rmtree(box, ignore_errors=True); box.mkdir(parents=True); mine = ref.collection("private"); good = None
    try:
        k = mine.document("links").get().to_dict() or {}; src = box / ("original" + (Path(d.get("fileName") or "").suffix.lower()[:6] or ".bin"))
        print("  getting the file", flush=True)
        try: desk.files.get(k["original"], str(src))
        except KeyError: raise Told("The client's file is not there. Ask them to send it again.")
        except Exception as e:
            if desk.files.missing(e): raise Told("The client's file is not there. Ask them to send it again.")
            raise
        desk.source(ref, k["original"]); v, a, kind = probe(src); work = not every_browser(v, a, kind); good = None if work else src
        if work:
            print("  making a copy for the editor", flush=True); key = folder(d, ref.id) + "work.mp4"
            copy_for_browsers(src, box / "work.mp4", v); desk.files.wipe(key); desk.files.put(str(box / "work.mp4"), key, "video/mp4"); desk.used += (box / "work.mp4").stat().st_size
            mine.document("links").set({"work": key}, merge=True); desk.source(ref, key); good = box / "work.mp4"
        serve.RES = box / "nano"; serve.ASSETS = clean_assets()
        print("  Nano is listening", flush=True)
        r = serve.align(box / "work.mp4" if work else src, [])
        if not r["words"]: raise Told("Nano did not recognise which ayahs these are. Open it without captions and tap the words.")
        doubts(r); keep = ("surah", "ayah", "word", "start", "end")
        words = [{**{x: w[x] for x in keep}, "doubt": any(x != "stretch" for x in w.get("why", []))} for w in r["words"]]  # stretches are not measured well enough yet
        mine.document("captions").set({"words": json.dumps(words)}); return work, words
    finally:
        if good: keep_near(ref, good, desk)
        shutil.rmtree(box, ignore_errors=True)


def keep_near(ref, path, desk):
    """The editor on this PC opens this copy. Should that not work, it takes the one at Backblaze: never a reason to fail."""
    try:
        if ref.get().exists: ref.collection("private").document("links").set({"near": desk.near.keep(ref.id, path)}, merge=True)
    except Exception as e: print("  no copy for the editor on this PC: " + str(e)[:160], flush=True)


def step(db, desk):
    """One waiting job. True = there was one."""
    jobs = db.collection("jobs"); mine = HOME / "current"  # begun when the window was closed: again
    first = mine.read_text().strip() if mine.exists() else ""
    job = jobs.document(first).get() if first else None
    if not (job and job.exists and job.get("status") == "captioning"):
        mine.unlink(missing_ok=True)
        job = next(iter(where(jobs, "status", "==", "uploaded").order_by("createdAt").limit(1).stream()), None)
    if not job: return False
    d = job.to_dict(); ref = job.reference; state = ref.collection("private").document("state")
    print(f"{time.strftime('%H:%M')} {d['title']}", flush=True)
    mine.write_text(job.id); ref.update({"status": "captioning", "updatedAt": server()}); t = time.time()
    try:
        work, words = do(ref, d, desk)
        state.set({"error": "", "took": round(time.time() - t), "words": len(words), "doubtful": sum(w["doubt"] for w in words)})
        ref.update({"status": "ready", "updatedAt": server(), "work": work}); print(f"  ready: {len(words)} words in {time.time() - t:.0f} s", flush=True)
    except Exception as e:
        if offline(e): raise  # tried again later
        if not ref.get().exists: mine.unlink(missing_ok=True); return True  # deleted meanwhile
        text = str(e) if isinstance(e, Told) else "Nano stopped: " + str(e)[-400:]
        state.set({"error": text}); ref.update({"status": "failed", "updatedAt": server()}); print("  FAILED: " + text, flush=True)
    mine.unlink(missing_ok=True)
    return True


def sites(portal=True):
    p = None if EMULATOR else json.loads(KEY.read_text(encoding="utf-8"))["project_id"]
    return [*([f"https://{p}.web.app", *([f"https://{p}-portal.web.app"] if portal else [])] if p else []), *filter(None, os.environ.get("NANO_ORIGINS", "").split(","))]


def setup(db, files, auth, email):
    if auth is None: raise SystemExit("Not with the emulator.")
    files.allow(sites()); browser_try(files, sites()[1]); print("Backblaze: the websites can send and read files.")
    try: u = auth.get_user_by_email(email)
    except auth.UserNotFoundError: raise SystemExit("Now sign in to Ayah Studio with this account once, then run this again.")
    if not u.email_verified: raise SystemExit("Open the link in the confirmation email first, then run this again.")
    db.collection("admins").document(u.uid).set({"email": email, "since": server()}); print(f"{email} is an admin now.")


def browser_try(files, origin):
    """Exactly what a browser does: asks if it may, sends a part, reads the file back."""
    key, body = "try/browser", os.urandom(1000); files.wipe(key); up = files.begin(key, "video/mp4"); url = files.parts(key, up, len(body))[0]
    def ask(method, data=None, **h): return urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers={"Origin": origin, **h}), timeout=30)
    for wait in (3, 10, 30, 0):  # new rules need a moment
        try:
            if ask("OPTIONS", **{"Access-Control-Request-Method": "PUT"}).headers.get("Access-Control-Allow-Origin") in (origin, "*"): break
        except OSError as e: last = e
        if not wait: raise SystemExit("Backblaze does not let the website send files yet. The key needs access to all buckets (Read and Write).")
        time.sleep(wait)
    ask("PUT", body, **{"Content-Type": "application/octet-stream"}).read()
    if not files.finish(key, up, len(body)) or urllib.request.urlopen(files.link(key), timeout=30).read() != body: raise SystemExit("The test file did not come back as it was sent.")
    files.wipe(key)


def main():
    HOME.mkdir(parents=True, exist_ok=True)
    if "--storage" in sys.argv: store.ask(STORAGE, *sys.argv[sys.argv.index("--storage") + 1:][:2]); return
    for x in ("ffmpeg", "ffprobe"):
        if not shutil.which(x): raise SystemExit(x + " is missing on this computer.")
    if not (serve.D / "pc-nano.jar").exists(): raise SystemExit("Nano is not built yet: run Tools/aligner/pc-nano/build.sh")
    files = store.load(STORAGE); db, auth = connect()
    if "--setup" in sys.argv: return setup(db, files, auth, sys.argv[sys.argv.index("--setup") + 1])
    once = "--once" in sys.argv; near = Near(HOME / "near", sites(portal=False)); desk = Desk(db, files, near); tidied = 0.0
    if not once: near.start(); desk.start()
    print("Nano helper is working. Leave this window open. Close it to stop; it goes on where it was.", flush=True)
    while True:
        try:
            if once:
                for d in desk.asked().stream(): desk.answer(d.id)
            if time.time() - tidied > 6 * 3600:
                with desk.lock: desk.tidy()
                tidied = time.time()
            for d in where(db.collection("jobs"), "status", "==", "erasing").stream():
                with desk.lock: desk.erase(d.id, folder(d.to_dict(), d.id))
            if step(db, desk): continue
        except Exception as e:  # no internet, Firebase or Backblaze away: not the job's fault
            print(f"{time.strftime('%H:%M')} no connection, trying again: {str(e)[:160]}", flush=True)
            if once: raise
            time.sleep(30); continue
        if once: return
        time.sleep(15)


if __name__ == "__main__":
    try: main()
    except KeyboardInterrupt: pass
