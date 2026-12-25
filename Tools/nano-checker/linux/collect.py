"""Builds data/recordings.json (what the checker lists) and the small audio copies, from freely licensed sources only.
    python collect.py events|crowd|wikimedia...     needs: pip install pyarrow, ffmpeg. Raw files: ${NANO_DATA:-~/nano-data}
Running it again keeps the entries of the other sources. Licences are checked per file; what is skipped is listed in data/skipped.json."""
import collections, hashlib, json, os, re, subprocess, sys, unicodedata, urllib.parse, urllib.request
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


def save(name, value):
    p = APP / "data" / name; t = p.with_suffix(".part"); t.write_text(json.dumps(value, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"); os.replace(t, p)


def tidy():  # audio copies of recordings that are no longer listed
    keep = {Path(r["file"]).name for r in json.loads((APP / "data/recordings.json").read_text(encoding="utf-8")) if r.get("file")}
    for p in (APP / "audio").glob("*.opus"):
        if p.name not in keep: p.unlink()


if __name__ == "__main__":
    for src in sys.argv[1:]:
        new, skipped = {"events": events, "crowd": crowd}[src]()
        for r in new: r["holdout"] = holdout(r["id"])
        assert len({r["id"] for r in new}) == len(new)
        f = APP / "data/recordings.json"; old = json.loads(f.read_text(encoding="utf-8")) if f.exists() else []
        save("recordings.json", [r for r in old if r["source"] != src] + new)
        f = APP / "data/skipped.json"; old = json.loads(f.read_text(encoding="utf-8")) if f.exists() else []
        save("skipped.json", [s for s in old if s.get("source") != src] + [{"source": src, **s} for s in skipped])
        print(src, len(new), "recordings,", round(sum(r["seconds"] for r in new) / 60), "min; held out", sum(r["holdout"] for r in new), "| countries", len({r.get("country") for r in new}))
    tidy()
