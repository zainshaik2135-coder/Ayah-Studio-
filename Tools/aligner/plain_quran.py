"""The Quran in the plain spelling Nano writes (no marks, long alifs written out), from our own verified text: lets Nano write again with only the Quran allowed (NanoModel.quranOnly).
    python Tools/aligner/plain_quran.py [reference.json]     -> v3-aligner-app/app/src/main/assets/quran-plain.txt, one ayah a line, 6,236 lines
Only ever used to listen: every caption shows the verified text, never this one. A reference ({"SSSAAA": text}) only prints what differs."""
import collections, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]; OUT = ROOT / "Tools/v3-aligner-app/app/src/main/assets/quran-plain.txt"; D = "\u0001"  # D = the small alif
RULES = [("ـٔ", "ئ"), ("ٱ", "ا"), ("ىٰ", "ى" + D), ("وٰة", "اة"), ("وٰ", "و" + D), ("ۧ", "ي"), ("ٰ", D), (r"[أإ]\u0653", "\u0003"), ("آ", "ا"), (r"ء(?=[\u064b-\u065f]*ا)", "\u0002"), (r"[\u064b-\u065f\u06d6-\u06e4\u06e7-\u06ed\u0640]", ""), ("[ۥۦ]", ""),
         ("\u0002ا|\u0003", "آ"), ("يحي$", "يحيي"), (f"ى{D}(?=[ا-ي])", "ا"), (f"ى{D}", "ى"),
         (f"ذ{D}ل", "ذل"), (f"ه{D}(?=[ذؤ])", "ه"), (f"ل{D}كن", "لكن"), (f"ل{D}ه(?=$|ا$|ك|ي|ن|ين$|ه)", "له"), (f"رحم{D}ن", "رحمن"), (f"أول{D}ئك", "أولئك"), (f"أولو{D}?ا$", "أولو"), (f"ط{D}ه$", "طه"), (f"سم{D}و{D}ت", "سماوات"), (D, "ا"),
         ("اليل", "الليل"), ("الليلا", "الليل"), ("القرآن", "القرآن"), ("(?<=[زطف])ءون", "ئون"), ("سئل", "سأل"), ("اا", "ا"), ("داود", "داوود"), ("إسراءيل", "إسرائيل"), ("أرءي", "أرأي"), ("^أءذ", "أإذ"), ("^أءن", "أإن"), ("بئاي", "بآي")]


def plain(w):
    for a, b in RULES: w = re.sub(a, b, w)
    return w


def ayahs():
    q = json.loads((ROOT / "Assets/AyahStudio/Quran/Resources/quran-uthmani.json").read_text(encoding="utf-8"))
    return [((s["number"], a["ayah"]), " ".join(plain(w) for w in re.sub(r"(?<![\u0621-\u06ff])([وف]?َ?)يَٰٓ(?=[\u0621-\u06ff])", r"\1يَا ", a["text"]).split() if re.search("[\u0621-\u064a\u0671]", w))) for s in q["surahs"] for a in s["ayahs"]]


if __name__ == "__main__":
    out = ayahs(); assert len(out) == 6236; OUT.write_text("\n".join(t for _, t in out) + "\n", encoding="utf-8", newline="\n")
    if len(sys.argv) > 1:
        ref = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")); n = ok = split = 0; bad = collections.Counter()
        for (s, a), t in out:
            x, y = t.split(), ref[f"{s:03}{a:03}"].split(); split += len(x) != len(y)
            if len(x) == len(y):
                for p, r in zip(x, y): n += 1; ok += p == r; bad[p, r] += p != r
        print(f"{ok} of {n} words the same, {split} ayahs with other word breaks"); [print(v, *k) for k, v in bad.most_common(45) if v]
