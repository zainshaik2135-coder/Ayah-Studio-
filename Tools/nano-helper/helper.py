"""Nano helper: takes clients' new videos from Firebase, makes the captions with Nano on this PC, gives them to Ayah Studio.
    double-click Start.bat                    works until its window is closed, one video at a time
    Start.bat --setup you@example.com         once: makes this account the admin and lets the website read the files
    --once                                    does what waits, then stops (tests)
The key of the Firebase project lies at %LOCALAPPDATA%/AyahStudio/nano-helper/key.json: never in the project folder."""
import datetime, json, os, shutil, subprocess, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent; TOOLS = HERE.parent
HOME = Path(os.environ.get("NANO_HELPER_HOME") or Path(os.environ["LOCALAPPDATA"]) / "AyahStudio" / "nano-helper"); KEY = HOME / "key.json"; WORK = HOME / "work"
sys.path[:0] = [str(TOOLS / "aligner" / "pc-nano"), str(TOOLS / "nano-checker" / "linux")]
import serve  # noqa: E402  the same Nano as the test page
from run import doubts  # noqa: E402  the same doubt marks as the mistake checker
MAX_SECONDS = 301; KEEP = {"original": 30, "final.mp4": 90}  # days after the client approved, as portal/terms.html says
EMULATOR = bool(os.environ.get("FIRESTORE_EMULATOR_HOST"))


class Told(Exception):
    """A reason the admin can read."""


def connect():
    import firebase_admin
    from firebase_admin import credentials, firestore, storage
    if EMULATOR:
        from google.auth.credentials import AnonymousCredentials
        from google.cloud import firestore as gf, storage as gs
        p = os.environ.get("GCLOUD_PROJECT", "demo-ayah")
        return gf.Client(project=p, credentials=AnonymousCredentials()), gs.Client(project=p, credentials=AnonymousCredentials()).bucket(p + ".appspot.com"), None
    if not KEY.exists(): raise SystemExit(f"The key is missing. Put it here:\n  {KEY}")
    info = json.loads(KEY.read_text(encoding="utf-8")); name = os.environ.get("NANO_BUCKET") or info["project_id"] + ".firebasestorage.app"
    firebase_admin.initialize_app(credentials.Certificate(str(KEY)), {"storageBucket": name})
    from firebase_admin import auth
    return firestore.client(), storage.bucket(), auth


def now():
    return datetime.datetime.now(datetime.timezone.utc)


def clean_assets():
    """Nano's word lists out of our own Quran text only."""
    d = HOME / "assets"
    if not (d / "v3_ref.bin").exists(): subprocess.run([sys.executable, str(TOOLS / "nano-checker" / "linux" / "make_assets.py"), str(d)], check=True, capture_output=True)
    return d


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


def do(job, d, bucket):
    from google.cloud.exceptions import NotFound
    base = f"clients/{d['owner']}/{job.id}/"; box = WORK / job.id; shutil.rmtree(box, ignore_errors=True); box.mkdir(parents=True)
    try:
        src = box / ("original" + (Path(d.get("fileName") or "").suffix.lower()[:6] or ".bin"))
        print("  getting the file", flush=True)
        try: bucket.blob(base + "original").download_to_filename(str(src))
        except NotFound: raise Told("The client's file is not there. Ask them to send it again.")
        v, a, kind = probe(src); more = {"work": False}
        if not every_browser(v, a, kind):
            print("  making a copy for the editor", flush=True)
            copy_for_browsers(src, box / "work.mp4", v); bucket.blob(base + "work.mp4").upload_from_filename(str(box / "work.mp4"), content_type="video/mp4"); more["work"] = True
        serve.RES = box / "nano"; serve.ASSETS = clean_assets()
        print("  Nano is listening", flush=True)
        r = serve.align(box / "work.mp4" if more["work"] else src, [])
        if not r["words"]: raise Told("Nano did not recognise which ayahs these are. Open it without captions and tap the words.")
        doubts(r)
        for w in r["words"]: w["doubt"] = any(x != "stretch" for x in w.get("why", []))  # stretches are not measured well enough yet
        bucket.blob(base + "captions.json").upload_from_string(json.dumps(r, ensure_ascii=False), content_type="application/json")
        return more, r
    finally: shutil.rmtree(box, ignore_errors=True)


def step(db, bucket):
    """One waiting job. True = there was one."""
    from google.cloud import firestore as gf
    jobs = db.collection("jobs"); mine = HOME / "current"  # begun when the window was closed: again
    first = mine.read_text().strip() if mine.exists() else ""
    job = jobs.document(first).get() if first else None
    if not (job and job.exists and job.get("status") == "captioning"):
        mine.unlink(missing_ok=True)
        job = next(iter(jobs.where(filter=gf.FieldFilter("status", "==", "uploaded")).order_by("createdAt").limit(1).stream()), None)
    if not job: return False
    d = job.to_dict(); ref = jobs.document(job.id); state = ref.collection("private").document("state")
    print(f"{time.strftime('%H:%M')} {d['title']}", flush=True)
    HOME.mkdir(parents=True, exist_ok=True); mine.write_text(job.id); ref.update({"status": "captioning", "updatedAt": gf.SERVER_TIMESTAMP})
    t = time.time()
    try:
        more, r = do(job, d, bucket)
        state.set({"error": "", "took": round(time.time() - t), "words": len(r["words"]), "doubtful": sum(w["doubt"] for w in r["words"])})
        ref.update({"status": "ready", "updatedAt": gf.SERVER_TIMESTAMP, **more}); print(f"  ready: {len(r['words'])} words in {time.time() - t:.0f} s", flush=True)
    except (ConnectionError, TimeoutError): raise
    except Exception as e:
        if type(e).__module__.startswith(("google.api_core", "requests", "urllib3")): raise  # the internet: tried again later
        text = str(e) if isinstance(e, Told) else "Nano stopped: " + str(e)[-400:]
        state.set({"error": text}); ref.update({"status": "failed", "updatedAt": gf.SERVER_TIMESTAMP}); print("  FAILED: " + text, flush=True)
    mine.unlink(missing_ok=True)
    return True


def tidy(db, bucket):
    """Deletes files whose time is over, as the client was told."""
    from google.cloud import firestore as gf
    for job in db.collection("jobs").where(filter=gf.FieldFilter("status", "==", "approved")).stream():
        d = job.to_dict(); age = (now() - d["updatedAt"]).days; gone = d.get("gone") or []
        for f, days in KEEP.items():
            if age < days or f in gone: continue
            for x in ([f, "work.mp4", "captions.json"] if f == "original" else [f]):
                b = bucket.blob(f"clients/{d['owner']}/{job.id}/{x}")
                if b.exists(): b.delete()
            gone = gone + [f]; job.reference.update({"gone": gone}); print(f"{d['title']}: {f} deleted, {days} days after approval", flush=True)


def setup(db, bucket, auth, email):
    from google.cloud import firestore as gf
    if auth is None: raise SystemExit("Not with the emulator.")
    try: u = auth.get_user_by_email(email)
    except auth.UserNotFoundError: raise SystemExit("Sign in to Ayah Studio with this account first, then run this again.")
    if not u.email_verified: raise SystemExit("Open the link in the confirmation email first.")
    db.collection("admins").document(u.uid).set({"email": email, "since": gf.SERVER_TIMESTAMP})
    p = json.loads(KEY.read_text(encoding="utf-8"))["project_id"]
    bucket.cors = [{"origin": [f"https://{p}.web.app", f"https://{p}.firebaseapp.com", *filter(None, os.environ.get("NANO_ORIGINS", "").split(","))], "method": ["GET"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600}]; bucket.patch()
    print(f"{email} is an admin now.")


def main():
    for x in ("ffmpeg", "ffprobe"):
        if not shutil.which(x): raise SystemExit(x + " is missing on this computer.")
    if not (serve.D / "pc-nano.jar").exists(): raise SystemExit("Nano is not built yet: run Tools/aligner/pc-nano/build.sh")
    db, bucket, auth = connect()
    if "--setup" in sys.argv: return setup(db, bucket, auth, sys.argv[sys.argv.index("--setup") + 1])
    once = "--once" in sys.argv; tidied = 0.0
    print("Nano helper is working. Leave this window open. Close it to stop; it goes on where it was.", flush=True)
    while True:
        try:
            if time.time() - tidied > 86400: tidy(db, bucket); tidied = time.time()
            if step(db, bucket): continue
        except Exception as e:  # no internet, Firebase away: not the job's fault
            print(f"{time.strftime('%H:%M')} no connection, trying again: {str(e)[:160]}", flush=True)
            if once: raise
            time.sleep(30); continue
        if once: return
        time.sleep(15)


if __name__ == "__main__":
    try: main()
    except KeyboardInterrupt: pass
