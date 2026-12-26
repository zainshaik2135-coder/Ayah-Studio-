"""The checker as a private page on claude.ai: nothing runs on the user's PC.
    python cloud.py          builds ${NANO_DATA:-~/nano-data}/site from page.html, data/ and the sound; publish with the artifact tool
    python cloud.py regain   small copies of Wikimedia recordings Nano heard before copies were kept (archive.org, sha1-checked)
    python cloud.py checks <docs.json>   the user's checks, saved from the page's database -> checks/<id>.json, as serve.py writes them
Only added to, never reordered: a pack (sound) or a shard (results) that is published stays as it is. cloud.js = what differs from page.html + serve.py."""
import base64, hashlib, json, os, subprocess, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import collect, serve

APP = collect.APP; SITE = collect.DATA / "site"; WM = collect.RAW / "wikimedia-opus"; INDEX = SITE.parent / "site-index.json"
PACK = 2_500_000; SHARD = 400_000


def small(src, r):  # called by run.py before the big file goes
    WM.mkdir(parents=True, exist_ok=True); out = WM / (r["id"] + ".opus"); part = out.with_suffix(".part.opus")
    if not out.exists():
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-vn", "-map_metadata", "-1", "-ac", "1", "-c:a", "libopus", "-b:a", "24k", str(part)], check=True); os.replace(part, out)


def light(src, i):  # the page may hold 256 MB: its copy is smaller than ours (Wikimedia = long surahs, clean voice)
    out = collect.DATA / "site-sound" / (i + ".opus"); part = out.with_suffix(".part.opus"); out.parent.mkdir(parents=True, exist_ok=True)
    if not out.exists():
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-vn", "-map_metadata", "-1", "-ac", "1", "-c:a", "libopus", "-b:a", "12k" if i.startswith("wm-") else "16k", str(part)], check=True); os.replace(part, out)
    return out if out.stat().st_size < src.stat().st_size else src


def regain():
    same = json.loads((collect.DATA / "ia/mirror.json").read_text(encoding="utf-8")); byid = {"wm-" + hashlib.sha256(t.encode()).hexdigest()[:10]: v for t, v in same.items()}
    host = {"quran-murattal-aaqib-azeez-cc0": "ia800403.us.archive.org", "quran-murattal-aaqib-azeez-by-sa": "ia800909.us.archive.org"}
    for r in serve.load(serve.DATA / "recordings.json"):
        if not r.get("url") or not (serve.DATA / "results" / (r["id"] + ".json")).exists() or (WM / (r["id"] + ".opus")).exists(): continue
        v = byid.get(r["id"]); tmp = collect.DATA / "regain.mp3"
        if not v: print("NOT", r["id"], r["title"]); continue
        d = json.loads((collect.DATA / "ia" / (v[0] + ".json")).read_text(encoding="utf-8"))["dir"]
        ok = subprocess.run(["curl", "-fsS", "--retry", "3", "-m", "600", "-o", str(tmp), f"https://{host[v[0]]}{d}/{urllib.parse.quote(v[1])}"]).returncode == 0
        if ok and hashlib.sha1(tmp.read_bytes()).hexdigest() == v[2]: small(tmp, r); print(r["id"], r["title"], flush=True)
        else: print("NOT", r["id"], r["title"], flush=True)
        tmp.unlink(missing_ok=True)


def build():
    SITE.mkdir(parents=True, exist_ok=True); ix = serve.load(INDEX) or {"sound": {}, "results": {}, "packs": 0, "shards": 0}; recs = serve.recordings()
    new = [(r["id"], p) for r in sorted(recs, key=lambda r: (r["source"] == "wikimedia", -r.get("doubt", 0)))
           if r["id"] not in ix["sound"] and (p := APP / r["file"] if r.get("file") else WM / (r["id"] + ".opus")).exists()]
    with ThreadPoolExecutor(2) as pool: new = [(i, p.read_bytes()) for i, p in zip([i for i, _ in new], pool.map(lambda x: light(x[1], x[0]), new))]
    at = 0; buf = []
    def pack():
        nonlocal at, buf
        if buf: (SITE / f"sound-{ix['packs']:03}.ogg").write_bytes(b"".join(buf)); ix["packs"] += 1; at = 0; buf = []
    for i, b in new:  # sounds one after the other in one file; the page cuts them out again
        if at and at + len(b) > PACK: pack()
        ix["sound"][i] = [ix["packs"], at, len(b)]; buf.append(b); at += len(b)
    pack()
    lines = []; size = 0
    def shard():
        nonlocal lines, size
        if lines: (SITE / f"results-{ix['shards']:03}.json").write_text("[\n" + ",\n".join(lines) + "\n]\n", encoding="utf-8"); ix["shards"] += 1; lines = []; size = 0
    for r in recs:
        res = serve.result(r["id"])
        if not res or res["version"] in ix["results"].get(r["id"], {}): continue
        t = json.dumps(res, ensure_ascii=False, separators=(",", ":"))
        if size and size + len(t) > SHARD: shard()
        ix["results"].setdefault(r["id"], {})[res["version"]] = [ix["shards"], len(lines)]; lines.append(t); size += len(t)
    shard()
    out = []
    for r in recs:
        r.pop("check", None); r.pop("raw", None)
        if r["id"] in ix["results"]: r["results"] = ix["results"][r["id"]]; r["version"] = serve.result(r["id"])["version"]
        if r["id"] in ix["sound"]: r["sound"] = ix["sound"][r["id"]]
        if r.get("url"): r["changes"] = "converted to a small Opus copy"
        out.append(json.dumps(r, ensure_ascii=False, separators=(",", ":")))
    (SITE / "list.json").write_text("[\n" + ",\n".join(out) + "\n]\n", encoding="utf-8")
    (SITE / "surahs.json").write_text(json.dumps(serve.H.surahs(), ensure_ascii=False), encoding="utf-8")
    page = (APP / "page.html").read_text(encoding="utf-8")
    def put(a, b):
        nonlocal page
        if page.count(a) != 1: raise SystemExit(f"page.html changed, cloud.py must follow: {page.count(a)}x {a}")
        page = page.replace(a, b)
    for f in ("inter.ttf", "inter-bold.ttf", "hafs.ttf"): (SITE / f).write_bytes(serve.FILES["/" + f][0].read_bytes()); put(f"url(/{f})", f"url({f})")
    logo = "data:image/svg+xml;base64," + base64.b64encode(serve.FILES["/logo.svg"][0].read_bytes()).decode(); page = page.replace('"/logo.svg"', f'"{logo}"')
    put("<title>Nano checker</title>", '<title>Nano checker</title><meta name="claude:search" content="A tool to listen to Quran recordings with the captions a speech model made, word by word, and to mark and explain its mistakes by voice or typing. Dark page: a list of recordings on the left, player, Arabic words and mistake buttons on the right.">')
    put("async function get(u,o){", "async function get(u,o){return CLOUD(u,o);")
    put("a.src=r.file?'/'+r.file:r.url;", "sound(r,()=>my===opening);")
    put("a.play().catch(", "soundReady.then(()=>a.play()).catch(")
    put("fetch('/check?id='+rec.id,{method:'POST',keepalive:true,", "CLOUD('/check?id='+rec.id,{method:'POST',")
    put("rec.file?'The sound of this recording could not be played.':'The sound could not be fetched from Wikimedia. Is the internet connected?'", "'The sound of this recording could not be played.'")
    put("if(!store.get('told'))", "if(false)")  # Claude asks by itself, and must be started straight from the click
    put("<script>\nconst $=", "<script>\n" + (Path(__file__).parent / "cloud.js").read_text(encoding="utf-8") + "</script>\n<script>\nconst $=")
    (SITE / "index.html").write_text(page, encoding="utf-8", newline="\n"); INDEX.write_text(json.dumps(ix), encoding="utf-8")
    n = sum(1 for r in recs if r["id"] in ix["results"]); print(f"{n} heard, {len(ix['sound'])} with sound, heard without sound: {[r['id'] for r in recs if r['id'] in ix['results'] and r['id'] not in ix['sound']]}")
    print(f"{ix['packs']} packs, {ix['shards']} shards, {sum(f.stat().st_size for f in SITE.iterdir()) / 1e6:.0f} MB")


def checks(p):
    ix = serve.load(INDEX)
    for line in Path(p).read_text(encoding="utf-8").splitlines():
        if not line.startswith("{") or "data" not in (d := json.loads(line)) or "marks" not in d["data"]: continue
        c = d["data"]; i = d["id"].split("/")[-1]
        if i.startswith("own-"): judged = {**json.loads((SITE.parent / "videos" / f"{i}-{c['version']}.json").read_text(encoding="utf-8")), "version": c["version"]}  # videos.py; gone with the container: db_list videoresults
        else: s, k = ix["results"][i][c["version"]]; judged = json.loads((SITE / f"results-{s:03}.json").read_text(encoding="utf-8"))[k]
        serve.write_check(i, {"id": i, **{x: c[x] for x in ("title", "holdout", "rev", "started", "saved", "right", "listened")}, "marks": [serve.clean(m) for m in c["marks"]], "judged": judged}); print(i, len(c["marks"]))


if __name__ == "__main__": {"regain": regain, "checks": lambda: checks(sys.argv[2])}.get(sys.argv[1] if len(sys.argv) > 1 else "", build)()
