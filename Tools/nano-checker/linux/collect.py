"""Builds data/recordings.json (what the checker lists) and the small audio copies, from freely licensed sources only.
    python collect.py events|crowd|archive|wikimedia...     needs: pip install pyarrow, ffmpeg. Raw files: ${NANO_DATA:-~/nano-data}
Running it again keeps the entries of the other sources. Licences are checked per file; what is skipped is listed in data/skipped.json."""
import collections, hashlib, html, json, os, re, subprocess, sys, time, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

APP = Path(__file__).resolve().parents[1]; ROOT = APP.parents[1]
DATA = Path(os.environ.get("NANO_DATA", Path.home() / "nano-data")); RAW = DATA / "audio"
SURAHS = json.loads((ROOT / "Assets/AyahStudio/Quran/Resources/quran-uthmani.json").read_text(encoding="utf-8"))["surahs"]
HF = "https://huggingface.co/datasets/"


def holdout(i):  # a fixed third: depends on the id alone, so it never moves when recordings are added
    return int(hashlib.sha256(("holdout-1|" + i).encode()).hexdigest(), 16) % 3 == 0


def seconds(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)], capture_output=True, text=True)
    return round(float(r.stdout.strip() or 0), 2)


def opus(src, i):  # small copy the checker can play; 16 kHz speech needs no more
    out = APP / "audio" / (i + ".opus")
    if not out.exists():
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(src), "-vn", "-map_metadata", "-1", "-ac", "1", "-c:a", "libopus", "-b:a", "24k", str(out)], check=True)
    return "audio/" + out.name


def fetch(repo, name):
    p = DATA / "src" / (repo.replace("/", "_") + "_" + name.replace("/", "_")); p.parent.mkdir(parents=True, exist_ok=True)
    if not p.exists(): subprocess.run(["curl", "-fsSL", "--retry", "3", "-o", str(p) + ".part", f"{HF}{repo}/resolve/main/{name}"], check=True); os.replace(str(p) + ".part", p)
    return p


def events():
    import pyarrow.parquet as pq
    repo = "nurlingo/quran-recitation-events"; info = {}; todo = []
    for s in ("test", "train"):
        for l in fetch(repo, f"data/{s}.jsonl").read_text(encoding="utf-8").splitlines():
            j = json.loads(l); info[j["case_id"]] = [u["ayah_id"] for u in j["units"] if u["ayah_id"]]
    (RAW / "events").mkdir(parents=True, exist_ok=True)
    for s in ("test", "train"):
        for r in pq.read_table(fetch(repo, f"audio/{s}.parquet")).to_pylist():
            p = RAW / "events" / (r["case_id"] + ".flac"); p.exists() or p.write_bytes(r["audio"]["bytes"]); todo.append((r["case_id"], r["reciter"], p))

    def one(t):
        c, who, p = t; i = "events-" + c; ay = sorted({(int(a[:3]), int(a[3:])) for a in info[c]}); su = sorted({s for s, _ in ay})
        known = [{"surah": s, "from": min(a for x, a in ay if x == s), "to": max(a for x, a in ay if x == s)} for s in su]
        return {"id": i, "source": "events", "title": ", ".join(f"{SURAHS[k['surah'] - 1]['transliteration']} {k['from']}" + (f"–{k['to']}" if k["to"] != k["from"] else "") for k in known) or c, "reciter": f"Reciter {who[1:]}, {c}", "seconds": seconds(p), "file": opus(p, i),
                "raw": f"events/{p.name}", "page": HF + repo, "licence": "CC BY 4.0", "licenceUrl": "https://creativecommons.org/licenses/by/4.0/",
                "credit": "nurlingo, “What Counts as a Mistake? Quran recitation transcript events” (Hugging Face)", "changes": "converted to a small Opus copy", "known": known}
    with ThreadPoolExecutor(4) as ex: return list(ex.map(one, todo)), []


NAMES = {"Al-Faatihah": 1, "Ayat al-Kursi": 2, "Al-Baqarah": 2, "Ayat Ramadan": 2, "Al-Kauthar": 108, "Al-Asr": 103, "Quraish": 106}  # the set's spellings


def plain(s):
    s = unicodedata.normalize("NFD", s.replace("ٱ", "ا").replace("ٰ", "ا").replace("ى", "ي"))
    s = "".join(c for c in s if "ء" <= c <= "ي" and c != "ـ")
    return re.sub("[اأإآءؤئويى]", "", s)  # spelling differs between the texts: compare the firm letters


def surah_no(name):
    if name in NAMES: return NAMES[name]
    k = lambda s: re.sub(r"[^a-z]", "", re.sub(r"^(al|an|as|at|ash|ad|az|ar)[- ]", "", s.lower())).replace("aa", "a").replace("ee", "i").replace("oo", "u").replace("h", "").replace("t", "").replace("o", "u")
    hit = [s["number"] for s in SURAHS if k(s["transliteration"]) == k(name)]
    return hit[0] if len(hit) == 1 else None


def crowd():
    """One clip each from as many people as possible, countries taken in turn. Prayers that are not Quran, clips the set itself calls
    unrelated, and clips whose person is not given are left out."""
    import pyarrow.parquet as pq
    repo = "RetaSy/quranic_audio_dataset"; people = collections.defaultdict(list); why = collections.Counter(); files = [fetch(repo, f"data/train-0000{k}-of-00003.parquet") for k in range(3)]
    for k, f in enumerate(files):
        pf = pq.ParquetFile(f); rows = pf.read(columns=[c for c in pf.schema_arrow.names if c not in ("audio", "annotation_metadata")]).to_pylist()
        for n, r in enumerate(rows):
            s = surah_no(r["Surah"] or "")
            if not s: why["a prayer or a name that is not a surah: " + str(r["Surah"])] += 1; continue
            if r["final_label"] in ("not_related_quran",): why["the set itself says it is not Quran"] += 1; continue
            if not r["reciter_country"] or r["reciter_id"] in (None, "Unknown"): why["person or country not given"] += 1; continue
            if not 2500 <= r["duration_ms"] <= 60000: why["shorter than 2.5 s or longer than 60 s"] += 1; continue
            people[r["reciter_id"]].append({**r, "surah": s, "at": (k, n)})
    rnd = lambda x: hashlib.sha256(("crowd-1|" + str(x)).encode()).hexdigest(); by = collections.defaultdict(list)
    for who, rs in people.items():
        # not everybody's Fatihah: prefer another surah and a longer clip where the person has one
        rs.sort(key=lambda r: (r["surah"] == 1, r["duration_ms"] < 5000, rnd(r["at"]))); by[rs[0]["reciter_country"]].append(rs[0]); why["another clip of a person already taken"] += len(rs) - 1
    for v in by.values(): v.sort(key=lambda r: rnd(r["at"]))
    order = []
    while any(by.values()):
        for c in sorted(by):
            if by[c]: order.append(by[c].pop(0))
    want = {r["at"]: (n, r) for n, r in enumerate(order)}; (RAW / "crowd").mkdir(parents=True, exist_ok=True); out = {}
    for k, f in enumerate(files):
        n = 0
        for b in pq.ParquetFile(f).iter_batches(columns=["audio"], batch_size=64):
            for a in b.column(0).to_pylist():
                if (k, n) in want:
                    i = "crowd-" + hashlib.sha256((a["path"] or f"{k}-{n}").encode()).hexdigest()[:10]; p = RAW / "crowd" / (i + ".wav"); p.exists() or p.write_bytes(a["bytes"]); out[want[(k, n)][0]] = (i, a["path"], p)
                n += 1

    def one(n):
        i, name, p = out[n]; r = order[n]; key = plain(r["Aya"] or ""); ay = SURAHS[r["surah"] - 1]["ayahs"]
        hit = [a["ayah"] for a in ay if plain(a["text"]) == key]; sex = r["reciter_gender"] if r["reciter_gender"] in ("male", "female") else None
        return {"id": i, "source": "crowd", "title": SURAHS[r["surah"] - 1]["transliteration"] + (f" {hit[0]}" if len(hit) == 1 else ""), "country": None if r["reciter_country"] == "Unknown" else r["reciter_country"], "reciter": "Volunteer" + (f", {sex}" if sex else ""),
                "seconds": seconds(p), "file": opus(p, i), "raw": f"crowd/{p.name}", "original": name, "setLabel": r["final_label"], "page": HF + repo, "licence": "CC BY 4.0", "licenceUrl": "https://creativecommons.org/licenses/by/4.0/",
                "credit": "Salameh, Al Mdfaa, Askarbekuly, Mazzara: “Quranic Audio Dataset: Crowdsourced and Labeled Recitation from Non-Arabic Speakers”, 2024", "changes": "converted to a small Opus copy",
                "known": [{"surah": r["surah"], **({"from": hit[0], "to": hit[0]} if len(hit) == 1 else {})}]}
    with ThreadPoolExecutor(4) as ex: got = list(ex.map(one, range(len(order))))
    why["the sound itself is shorter than 2 s, whatever its data says"] = sum(r["seconds"] < 2 for r in got); got = [r for r in got if r["seconds"] >= 2]
    return got, [{"what": f"{repo}: {v} clips", "why": k} for k, v in why.most_common()]


def surah_of(title):
    """Wikimedia names: "Chapter 74, Al-Mursalat (Murattal) v2 - ...". One number there is wrong: the name decides when both are known."""
    m = re.match(r"(?:File:)?Chapter (\d+)[.,]? (?:Surah )?(.+?) \(", title)
    return (surah_no(m[2]) or int(m[1])) if m and 1 <= int(m[1]) <= 114 else None


def web(url, to):  # Wikimedia asks for a slow pace: one at a time, and wait as long as it says
    if to.exists(): return
    for _ in range(30):
        r = subprocess.run(["curl", "-sSL", "-m", "1500", "-A", "recitation-checker/1.0 (generic script)", "-D", str(to) + ".head", "-o", str(to) + ".part", url], capture_output=True, text=True); h = Path(str(to) + ".head").read_text(errors="replace") if r.returncode == 0 else ""
        code = re.findall(r"^HTTP/\S+ (\d+)", h, re.M)[-1:]; n = re.findall(r"(?im)^content-length: (\d+)", h)[-1:]
        if code == ["200"] and (not n or os.path.getsize(str(to) + ".part") == int(n[0])): os.replace(str(to) + ".part", to); os.remove(str(to) + ".head"); return
        w = re.findall(r"(?im)^retry-after: (\d+)", h); time.sleep((int(w[0]) if w else 30) + 2)  # never sooner than it says
    raise RuntimeError(f"{url}: could not be fetched")


CC = {"CC0": "https://creativecommons.org/publicdomain/zero/1.0/"}


def wikimedia():
    """info.json = imageinfo with extmetadata of every candidate file (title -> data), saved from the Commons API."""
    info = json.loads((DATA / "wm/info.json").read_text(encoding="utf-8")); out, skipped = [], []; (RAW / "wikimedia").mkdir(parents=True, exist_ok=True); text = lambda s: html.unescape(re.sub("<[^>]+>", "", s or "")).strip()
    for t, x in info.items():
        m = {k: v["value"] for k, v in x["extmetadata"].items()}; lic = m.get("LicenseShortName", ""); own = "own work" in text(m.get("Credit")).lower(); page = x["descriptionurl"]
        if not re.fullmatch(r"CC0|CC BY(-SA)? [\d.]+( [a-z]+)?", lic): skipped.append({"what": t, "page": page, "why": f"licence: {lic or 'none given'}"}); continue
        if not own: skipped.append({"what": t, "page": page, "why": f"not the uploader's own work (source given: {text(m.get('Credit'))[:80] or 'none'})"}); continue
        if t in NOT_RECITATION: skipped.append({"what": t, "page": page, "why": NOT_RECITATION[t]}); continue
        d = text(m.get("ImageDescription")); s = surah_of(t); who = re.search(r"by (Aaqib Azeez)", d); i = "wm-" + hashlib.sha256(t.encode()).hexdigest()[:10]; style = "mujawwad" if "mujawwad" in t.lower() else "murattal" if "murattal" in t.lower() else None
        no = re.match(r"File:Chapter (\d+)", t); note = f"The file's name says chapter {no[1]}, but that is not the number of the surah it names." if s and no and int(no[1]) != s else None
        v2 = " v2" if " v2" in t else ""
        out.append({"id": i, "source": "wikimedia", "title": (SURAHS[s - 1]["transliteration"] if s else re.sub(r"^File:|\.\w+$", "", t)) + (f", {style}{v2}" if style else v2), "reciter": who[1] if who else f"Not stated (uploader {x['user']})",
                    "seconds": round(x.get("duration") or 0, 2), "url": x["url"].split("?")[0], "raw": f"wikimedia/{i}{Path(urllib.parse.unquote(urllib.parse.urlsplit(x['url']).path)).suffix.lower()}", "page": page, "licence": lic, "licenceUrl": CC.get(lic) or m.get("LicenseUrl"),
                    "credit": f"{text(m.get('Artist'))}, Wikimedia Commons, “{t[5:]}”", "description": d[:400], **({"note": note} if note else {}), "known": [{"surah": s}] if s else None})
        v = re.match(r"File:Verses? (\d+)(?:-(\d+))?, (.+?) (?:\(|-)", t)  # "Verse 34, An-Nisa - ..."
        if v and (s := surah_no(v[3]) or {"Al-Baqara": 2, "Al-Hashr": 59, "al-Kahf": 18}.get(v[3])): out[-1].update(title=f"{SURAHS[s - 1]['transliteration']} {v[1]}" + (f"–{v[2]}" if v[2] else ""), known=[{"surah": s, "from": int(v[1]), "to": int(v[2] or v[1])}])
    # short ones first: they are the first Nano hears, and the first the user can check
    return sorted(out, key=lambda r: (not 40 <= r["seconds"] <= 240, r["seconds"])), skipped


NOT_RECITATION = {}
ARCHIVE = {  # looked at one by one: who made the recording, and may they license it
    "ImamSayid": "The imam uploaded his own prayers himself.", "surah-": "The mosque uploaded a recitation at its own meeting.", "aporee_8034_9802": "The sound recordist's own recording inside the mosque."}
ARCHIVE_KNOWN = {"surah-naba-qari-akhtar-ziya": [{"surah": 78}], "surah-hashar-mudassir-laqa-ul-hafeez-17-11-2024": [{"surah": 59}], "surah-hashar-qari-ibrahim-meer-muhammadi-17-11-2024": [{"surah": 59}],
                 "surah-ibraheem-27-31-qari-akhtar-ziya-07-12-2025": [{"surah": 14, "from": 27, "to": 31}]}
ARCHIVE_WHO = {"surah-naba-qari-akhtar-ziya": "Akhtar Ziya", "surah-hashar-mudassir-laqa-ul-hafeez-17-11-2024": "Mudassir Laqa ul Hafeez", "surah-hashar-qari-ibrahim-meer-muhammadi-17-11-2024": "Ibrahim Meer Muhammadi",
               "surah-ibraheem-27-31-qari-akhtar-ziya-07-12-2025": "Akhtar Ziya", "aporee_8034_9802": "Not stated (inside Sultanahmet Mosque)"}


def archive():
    out, skipped = [], [{"what": w, "why": y} for w, y in ARCHIVE_SKIPPED]
    for f in sorted((DATA / "ia").glob("*.json")):
        k = f.stem; why = next((v for p, v in ARCHIVE.items() if k.startswith(p)), None)
        if not why: continue
        if k == "ImamSayidAlFatiha01": skipped.append({"what": k, "page": "https://archive.org/details/" + k, "why": "a talk in English about Al-Fatihah, not a recitation"}); continue
        m = json.loads(f.read_text(encoding="utf-8"))["metadata"]; p = RAW / "archive" / (k + ".mp3"); lic = re.search(r"licenses/(by(?:-sa)?)/([\d.]+)/", m.get("licenseurl", "")); page = "https://archive.org/details/" + k
        if not lic: skipped.append({"what": k, "page": page, "why": "licence: " + m.get("licenseurl", "none")}); continue
        if not p.exists(): skipped.append({"what": k, "page": page, "why": "could not be downloaded here (its file server is not reachable from the cloud computer)"}); continue
        i = "ia-" + k[:60]; s = ARCHIVE_KNOWN.get(k)
        title = SURAHS[s[0]["surah"] - 1]["transliteration"] + (f" {s[0]['from']}–{s[0]['to']}" if "from" in s[0] else "") + ", live" if s else m["title"]
        if n := re.search(r"Taraveeh ?(\d\d)(\d\d)$", title): title = f"Taraweeh, night {int(n[1])}, part {int(n[2])}"
        out.append({"id": i, "source": "archive", "title": title, "reciter": ARCHIVE_WHO.get(k, "Imam Sayid"), "seconds": seconds(p), "file": opus(p, i), "raw": f"archive/{p.name}", "page": page, "licence": f"CC {lic[1].upper()} {lic[2]}", "licenceUrl": m["licenseurl"].replace("http:", "https:"),
                    "credit": f"{m['creator'].rstrip('.')}, “{m['title']}”, archive.org", "changes": "converted to a small Opus copy, same licence", "description": why, "known": s})
    return out, skipped


ARCHIVE_SKIPPED = [
    ("Imam Sayid, about 170 further recordings (archive.org)", "their licence forbids commercial use (CC BY-NC-SA)"),
    ("Makkah and Madinah Taraweeh, Mishary Alafasy CDs, Saad al-Ghamdi, Muammar ZA, Ali Basfar, Nasser al-Qatami, Mustafa Ismail and similar (archive.org)", "uploaded by somebody else than the reciter or the broadcaster: the licence given there is worth nothing"),
    ("Dhikr Al-Huda app recordings (archive.org)", "an app's collection of famous reciters, no sign that it owns them"),
    ("ICR Ramadan 1446 Taraweeh, uploader Asim Javed (archive.org)", "a visitor's recordings; whether the reciters agreed is not shown, and the page details could not be read"),
    ("quran-murattal-atcovi, quran-murattal-aaqib-azeez-by-sa (archive.org)", "copies of the Wikimedia recordings"),
    ("Marrakesh souk and Cairo domino player (radio aporee)", "a radio or a record playing in the background: not the recordist's to license"),
    ("Fes Koran school, Mali 'Turbo Quran' and others (radio aporee)", "only a 'public domain mark', which is not a licence"),
    ("Dr. Mohammad Adam, surahs with Urdu (archive.org)", "readings from somebody else's book with translation; reciter not stated"),
    ("freesound.org", "the site refuses automatic access")]


def save(name, value):
    p = APP / "data" / name; t = p.with_suffix(".part"); t.write_text(json.dumps(value, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"); os.replace(t, p)


def fetch_wikimedia(longest=0):
    """Only the downloads, shortest first, so that Nano need not wait for them."""
    for r in json.loads((APP / "data/recordings.json").read_text(encoding="utf-8")):
        if r["source"] == "wikimedia" and (not longest or r["seconds"] <= longest) and not (APP / "data/results" / (r["id"] + ".json")).exists():
            web(r["url"], RAW / r["raw"]); print(r["id"], r["title"], flush=True); time.sleep(3)


def mirror(longest=0):
    """ia/mirror.json: Wikimedia file -> [archive.org item, file, sha1], only byte-identical ones. Used when Wikimedia limits downloads; the checker still plays Wikimedia's own."""
    same = json.loads((DATA / "ia/mirror.json").read_text(encoding="utf-8")); byid = {"wm-" + hashlib.sha256(t.encode()).hexdigest()[:10]: v for t, v in same.items()}; host = {"quran-murattal-aaqib-azeez-cc0": "ia800403.us.archive.org", "quran-murattal-aaqib-azeez-by-sa": "ia800909.us.archive.org"}
    for r in json.loads((APP / "data/recordings.json").read_text(encoding="utf-8")):
        to = RAW / r["raw"]; v = byid.get(r["id"])
        if not v or longest and r["seconds"] > longest or to.exists() or (APP / "data/results" / (r["id"] + ".json")).exists(): continue
        while len(list((RAW / "wikimedia").glob("*"))) > 40: time.sleep(20)  # disk: Nano deletes what it has heard
        d = json.loads((DATA / "ia" / (v[0] + ".json")).read_text(encoding="utf-8"))["dir"]; part = Path(str(to) + ".mirror")
        ok = subprocess.run(["curl", "-fsS", "--retry", "3", "-C", "-", "-m", "3000", "-o", str(part), f"https://{host[v[0]]}{d}/{urllib.parse.quote(v[1])}"]).returncode == 0
        if ok and hashlib.sha1(part.read_bytes()).hexdigest() == v[2]: os.replace(part, to); print(r["id"], r["title"], flush=True)
        else: part.unlink(missing_ok=True); print("NOT", r["id"], r["title"], flush=True)


def tidy():  # audio copies of recordings that are no longer listed
    keep = {Path(r["file"]).name for r in json.loads((APP / "data/recordings.json").read_text(encoding="utf-8")) if r.get("file")}
    for p in (APP / "audio").glob("*.opus"):
        if p.name not in keep: p.unlink()


if __name__ == "__main__":
    if sys.argv[1:2] == ["mirror"]: mirror(float(sys.argv[2]) if sys.argv[2:] else 0); sys.exit()
    if sys.argv[1:2] == ["fetch"]: fetch_wikimedia(float(sys.argv[2]) if sys.argv[2:] else 0); sys.exit()
    for src in sys.argv[1:]:
        new, skipped = {"events": events, "crowd": crowd, "wikimedia": wikimedia, "archive": archive}[src]()
        for r in new: r["holdout"] = holdout(r["id"])
        assert len({r["id"] for r in new}) == len(new)
        f = APP / "data/recordings.json"; old = json.loads(f.read_text(encoding="utf-8")) if f.exists() else []
        save("recordings.json", sorted([r for r in old if r["source"] != src] + new, key=lambda r: ("wikimedia", "events", "archive", "crowd").index(r["source"])))
        f = APP / "data/skipped.json"; old = json.loads(f.read_text(encoding="utf-8")) if f.exists() else []
        save("skipped.json", [s for s in old if s.get("source") != src] + [{"source": src, **s} for s in skipped])
        print(src, len(new), "recordings,", round(sum(r["seconds"] for r in new) / 60), "min; held out", sum(r["holdout"] for r in new), "| countries", len({r.get("country") for r in new}))
    tidy()
