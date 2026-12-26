"""python fast.py <out folder> [--holdout] [sources]: finder + matcher of NANO_HOME (default ~/.cache/ayah-dev) over the saved words, then score.py <out folder>."""
import json, os, subprocess, sys
from pathlib import Path
H = Path(os.environ.get("NANO_HOME", Path.home() / ".cache/ayah-dev")); APP = Path(__file__).resolve().parents[1]; hold = "--holdout" in sys.argv; src = [x for x in sys.argv[2:] if x[0] != "-"]
ids = [r["id"] for r in json.loads((APP / "data/recordings.json").read_text(encoding="utf-8")) if r["holdout"] == hold and (not src or r["source"] in src) and (APP / "data/results" / (r["id"] + ".json")).exists()]
subprocess.run(["java", "-Xmx4g", "-cp", ":".join([str(H / "pc-nano.jar")] + [str(x) for x in (H / "lib").glob("*.jar")]), "com.ayahstudio.aligner.pc.Fast", str(H / "assets"), str(APP / "data/results"), sys.argv[1], *ids], check=True, stderr=subprocess.DEVNULL)
