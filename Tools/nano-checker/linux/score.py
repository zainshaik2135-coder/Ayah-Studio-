"""How good are Nano's captions? Letters wrong per 100, against what the source says (never against another aligner).
    python score.py [results folder] [--worst N] [--holdout] [--against folder]
wikimedia  the whole surah of the Quran text is recited: firm truth (a repeat counts as extra letters)
events     a second recognizer's transcript (gpt-4o-mini-transcribe, published with the recordings): a second opinion with its own mistakes, but it writes repeats
crowd      one ayah was asked of each person; people also stop early or read another one: only 'nothing found' and the ayah found are counted
The set-aside third (holdout) is left out: tune on the rest; --holdout only to confirm a finished change."""
import argparse, collections, json
from pathlib import Path

import collect

APP = collect.APP; DROP = "ـاٱآۥۦ"; SAME = {"أ": "", "إ": "", "ؤ": "", "ئ": "", "ء": "", "ى": "ي", "ة": "ه"}


def skel(s): return "".join(SAME.get(c, c) for c in s if not ("\u064b" <= c <= "\u065f" or c == "\u0670" or "\u06d6" <= c <= "\u06ed" or c in DROP or c.isspace()))


def ops(a, b):  # letters: missing from b, extra in b, changed
    n = len(b); prev = [(j, 0, j, 0) for j in range(n + 1)]
    for i, x in enumerate(a, 1):
        cur = [(i, i, 0, 0)]
        for j, y in enumerate(b, 1):
            d, u, l = prev[j - 1], prev[j], cur[j - 1]
            if x == y: cur.append(d); continue
            cur.append(min((u[0] + 1, u[1] + 1, u[2], u[3]), (l[0] + 1, l[1], l[2] + 1, l[3]), (d[0] + 1, d[1], d[2], d[3] + 1)))
        prev = cur
    return prev[n]


def truths():
    t = {}
    for s in ("test", "train"):
        for l in (collect.DATA / f"src/nurlingo_quran-recitation-events_data_{s}.jsonl").read_text(encoding="utf-8").splitlines():
            c = json.loads(l); t["events-" + c["case_id"]] = skel(c["transcript"])
    bis = "".join(collect.SURAHS[0]["verses"][0]["text"].split()) if "verses" in collect.SURAHS[0] else None
    return t, bis


def surah(n):
    s = collect.SURAHS[n - 1]; v = s.get("verses") or s.get("ayahs"); w = [x["text"] if isinstance(x, dict) else x for x in v]
    f = collect.SURAHS[0].get("verses") or collect.SURAHS[0].get("ayahs"); b = f[0]["text"] if isinstance(f[0], dict) else f[0]
    return skel(("" if n in (1, 9) else b) + "".join(w))


def score(folder, holdout=False, only=None):
    tr, _ = truths(); rows = []
    for r in json.loads((APP / "data/recordings.json").read_text(encoding="utf-8")):
        p = Path(folder) / (r["id"] + ".json")
        if r["holdout"] != holdout or r["source"] == "archive" or not p.exists() or only and r["source"] not in only: continue
        x = json.loads(p.read_text(encoding="utf-8")); words = x.get("words", []); got = skel("".join(w["text"] for w in words if w["ayah"] != -1)); raw = skel("".join(n["w"] for n in x.get("nanoWords", [])))
        full = skel("".join(w["text"] for w in words))
        if r["source"] == "events": want = tr[r["id"]]; got = full
        elif r["source"] == "wikimedia":
            want = surah(r["known"][0]["surah"])
            if r["seconds"] > 600: continue  # too long for this simple comparison
        else: rows.append((r, None, None, x)); continue
        rows.append((r, (len(want), *ops(want, got)), (len(want), *ops(want, raw)), x))
    return rows


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("folder", nargs="?", default=str(APP / "data/results")); ap.add_argument("--worst", type=int, default=0); ap.add_argument("--holdout", action="store_true"); ap.add_argument("--only", nargs="*"); a = ap.parse_args()
    rows = score(a.folder, a.holdout, a.only); by = collections.defaultdict(list)
    for x in rows: by[x[0]["source"]].append(x)
    for s, v in by.items():
        if s == "crowd":
            c = collections.Counter(collect_agree(r, x) for r, _, _, x in v); print(f"crowd      {len(v)} clips: {dict(c)}"); continue
        for name, k in (("captions", 1), ("raw Nano", 2)):
            n = sum(x[k][0] for x in v); e, m, i, sb = (sum(x[k][q] for x in v) for q in (1, 2, 3, 4)); print(f"{s:10} {name} {len(v)} recordings: {100 * e / n:.2f} wrong per 100 letters (missing {100 * m / n:.2f}, extra {100 * i / n:.2f}, changed {100 * sb / n:.2f})")
        for r, c, w, _ in sorted(v, key=lambda x: -x[1][1])[:a.worst]: print(f"   {r['id']} {r['title']} {r['seconds']:.0f} s: of {c[0]}: {c[1:]}, raw {w[1:]}")


def collect_agree(r, x):
    from run import compare, found
    return "failed" if "failed" in x else compare(r.get("known"), found(x["words"])) or "no source"


if __name__ == "__main__": main()
