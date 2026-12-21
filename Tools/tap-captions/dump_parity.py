"""Audio + find_passage results for the Kotlin port's test (aligner-unity StartFinderTest). Writes %TEMP%/AyahTapParity."""
import glob, json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import find_passage as F
OUT = os.path.join(tempfile.gettempdir(), "AyahTapParity")
os.makedirs(OUT, exist_ok=True)
D = os.path.join(os.path.expanduser("~"), "Downloads")
files = sorted(glob.glob(os.path.join(tempfile.gettempdir(), "AyahAligner", "testset", "*.wav")))
for pat in ("004 An-Nisa 75*", "025 Al-Furqan*", "075 Al-Qiyamah*", "Surah Yusuf verse 4-5*", "*Surah As Sajdah*", "Surah Dahr*", "surah Zalzalah*", "Surah Al Haqqah*Luhaidan..mp4"):
    files += sorted(glob.glob(os.path.join(D, pat)))[:1]
f, cases = F.Finder(), []
for n, p in enumerate(files):
    w = F.load(p)
    w.tofile(os.path.join(OUT, f"{n}.f32"))
    r = f.find(w)
    cases.append({"file": f"{n}.f32", "name": os.path.basename(p)[:40], **r})
json.dump(cases, open(os.path.join(OUT, "cases.json"), "w", encoding="utf-8"), ensure_ascii=False)
print(len(cases), "cases", sum(c["ok"] for c in cases), "sure")
