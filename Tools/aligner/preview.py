"""
Watch aligner captions on top of recitations, to judge them by ear. ONE page holds every recording;
a switcher at the top changes between them (each keeps its own timeline, captions and review).

    python Tools/aligner/preview.py <video-or-audio> [more...]       align, add to the page, open it
    python Tools/aligner/preview.py <media> --json captions.json       add with existing aligner output
    python Tools/aligner/preview.py --fresh <media...>                 start the page over
    python Tools/aligner/preview.py                                    just reopen the page

Output: %TEMP%/AyahAligner/preview/preview.html (or --out) plus one JSON per recording and
recordings.json (the list). The page embeds the Hafs font and captions; media is linked from where
it is, never copied. In the page: captions appear word by word as recited; ✓/✗ per caption, F flags
a moment, "Export review JSON" saves your verdicts (they also persist in the browser).
"""
import argparse
import base64
import json
import os
import re
import sys
import tempfile
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

FONT = HERE.parents[1] / "Assets" / "AyahStudio" / "Quran" / "Resources" / "fonts" / "UthmanicHafs_V22.ttf"
TEMPLATE = HERE / "preview_template.html"


def js_literal(value):
    """JSON safe to embed inside a <script> element."""
    return json.dumps(value, ensure_ascii=False).replace("</", "<\\/")


def build_page(items, out_path):
    """items: [{"name", "media" (path), "json" (path)}] -> one self-contained page."""
    embedded = []
    for it in items:
        data = json.loads(Path(it["json"]).read_text(encoding="utf-8")) if it.get("json") else None
        embedded.append({"name": it["name"], "url": Path(it["media"]).resolve().as_uri(), "data": data})
    html = TEMPLATE.read_text(encoding="utf-8")
    html = (html.replace("__FONT_B64__", base64.b64encode(FONT.read_bytes()).decode("ascii"))
            .replace("__ITEMS_JSON__", js_literal(embedded)))
    out_path.write_text(html, encoding="utf-8")
    return out_path


def safe_name(name, n=40):
    stem = re.sub(r"[^\w\-]+", "_", Path(name).stem, flags=re.UNICODE).strip("_") or "recitation"
    return stem[:n]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("media", nargs="*")
    p.add_argument("--json", help="existing aligner JSON (only with one media file)")
    p.add_argument("--out", default=os.path.join(tempfile.gettempdir(), "AyahAligner", "preview"))
    p.add_argument("--fresh", action="store_true", help="forget earlier recordings")
    p.add_argument("--no-open", action="store_true")
    p.add_argument("--clean", default="voice", help="clean-up chain the model hears, e.g. spleeter+level (qalign/clean.py); "
                   "the page still plays the original; the cleaned audio is saved next to the JSON")
    args = p.parse_args()
    if args.json and len(args.media) != 1:
        p.error("--json goes with exactly one media file")
    sys.stdout.reconfigure(encoding="utf-8")
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    listing = out_dir / "recordings.json"
    items = [] if args.fresh or not listing.exists() else json.loads(listing.read_text(encoding="utf-8"))
    items = [it for it in items if Path(it["media"]).exists()]
    aligner = chain = None
    tag = f" [clean {args.clean}]" if args.clean else ""
    for media in args.media:
        media = str(Path(media).resolve())
        if args.json:
            data = json.loads(Path(args.json).read_text(encoding="utf-8"))
        else:
            if aligner is None:
                from qalign import audio, clean
                from qalign.pipeline import Aligner
                aligner, chain = Aligner(), clean.Chain(args.clean)
            print(f"aligning {Path(media).name}{tag} ...")
            wave = chain(audio.load(media), path=media)
            data = aligner.align_wave(wave)
            data["clean"] = args.clean
        # re-aligning replaces the old entry (one per media + clean-up)
        items = [it for it in items if (it["media"], it.get("clean", "")) != (media, args.clean)]
        json_path = out_dir / f"{len(items) + 1:02d}_{safe_name(media)}{'_' + safe_name(args.clean) if args.clean else ''}.json"
        if args.clean and not args.json:
            clean.write_wav(str(json_path.with_suffix(".cleaned.wav")), wave)
        json_path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        items.append({"name": Path(media).name + tag, "media": media, "json": str(json_path), "clean": args.clean})
        caps = ", ".join(f"{s['surah']}:{s['ayah']}" if s["kind"] == "quran" else s["kind"] for s in data["ayahs"])
        print(f"  {len(data['ayahs'])} captions ({caps})")
    listing.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
    page = build_page(items, out_dir / "preview.html")
    print(f"{len(items)} recording(s) -> {page}")
    if not args.no_open:
        webbrowser.open(page.as_uri())


if __name__ == "__main__":
    main()
