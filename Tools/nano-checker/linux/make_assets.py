"""What Quran.kt loads beside the Quran text, WITHOUT anything from ASR-2.0's package: an AYV4 file with zero sound units and
only the letter-group lengths of our own bundled text, and a dummy token list. Nano matches words, so it needs no sound units.
    python make_assets.py <out dir>"""
import json, shutil, struct, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "Tools/aligner/v3"))
from build_wordmap import letter_groups  # noqa: E402  (importing it reads no model file)

QURAN = ROOT / "Assets/AyahStudio/Quran/Resources/quran-uthmani.json"


def main(out):
    out.mkdir(parents=True, exist_ok=True)
    surahs = json.loads(QURAN.read_text(encoding="utf-8"))["surahs"]
    b = bytearray(b"AYV4") + struct.pack("<H", sum(len(s["ayahs"]) for s in surahs))
    for s in surahs:
        for a in s["ayahs"]:
            words = a["text"].split()
            b += struct.pack("<BHH", s["number"], a["ayah"], len(words))
            for w in words:
                g = letter_groups(w); b += struct.pack("<B", len(g)) + bytes(y - x for x, y in g)
            b += struct.pack("<H", 0)
    (out / "v3_ref.bin").write_bytes(b)
    (out / "tokens.txt").write_text("- 0\n", encoding="utf-8")
    shutil.copyfile(QURAN, out / "quran-uthmani.json"); shutil.copyfile(ROOT / "Tools/v3-aligner-app/app/src/main/assets/quran-plain.txt", out / "quran-plain.txt")
    print(f"{out}: {len(b)} bytes, no sound units")


if __name__ == "__main__": main(Path(sys.argv[1]))
