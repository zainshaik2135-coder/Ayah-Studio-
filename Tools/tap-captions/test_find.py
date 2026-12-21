"""Scores find_passage on recordings whose ayahs are known: user recordings in Downloads + the aligner's test sets."""
import glob, json, os, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import find_passage as F
sys.stdout.reconfigure(encoding="utf-8")
D = os.path.join(os.path.expanduser("~"), "Downloads")
KNOWN = [("001 Al-Fatiha*", 1), ("004 An-Nisa 75*", 4), ("025 Al-Furqan*", 25), ("075 Al-Qiyamah*", 75), ("*Old Man Surah Baq*", 2),
 ("*Al-Dossari Surah Al-Fatihah*", 1), ("*Al-Kahf - Hussein*", 18), ("*Surah As Sajdah*", 32), ("Surah Al Haqqah*Luhaidan..mp4", 69),
 ("Surah Dahr*", 76), ("surah duha*", 93), ("Surah Insaaaan*", 76), ("surah jinn*", 72), ("Surah Muddathir 48.mp3", 74), ("Surah Noon 4.mp3", 68),
 ("surah noon.mp4", 68), ("surah tagabhun*", 64), ("Surah Tahreem Upload*", 66), ("surah tawbah*", 9), ("Surah Yusuf verse 4-5*", 12),
 ("surah Zalzalah*", 99), ("*Zukhruf*68-70*", 43), ("WhatsApp Audio 2026-11-03*", 32)]
f = F.Finder()
right = wrong = unsure = 0
def show(name, want, r, took):
    global right, wrong, unsure
    got = (r.get("surah"), r.get("ayah"))
    good = got == want if isinstance(want, tuple) else got[0] == want
    if not r["ok"]: unsure += 1
    elif good: right += 1
    else: wrong += 1
    print(f"{'ok   ' if r['ok'] and good else 'WRONG' if r['ok'] else 'unsure'} {name[:44]:44s} want {want} got {got} w{r.get('word')} op[{r.get('opener')}] score {r.get('score')} lead {r.get('lead')} after {r.get('listened')} s, {took:.1f} s", flush=True)
for pat, surah in KNOWN:
    for p in sorted(glob.glob(os.path.join(D, pat)))[:1]:
        for start in (0, 25):
            w = F.load(p, start)
            if len(w) < 8 * F.SR: continue
            t = time.time(); r = f.find(w); show(f"@{start} " + os.path.basename(p), surah, r, time.time() - t)
T = os.path.join(tempfile.gettempdir(), "AyahAligner")
for kind in ("testset", "hard/echo", "hard/live"):
    print("--", kind)
    for tf in sorted(glob.glob(os.path.join(T, kind, "**", "*.truth.json"), recursive=True)):
        seg = [s for s in json.load(open(tf, encoding="utf-8"))["segments"] if s["kind"] == "quran"]
        w = F.load(tf.replace(".truth.json", ".wav")); t = time.time()
        r = f.find(w); show(os.path.basename(tf)[:-11], (seg[0]["surah"], seg[0]["ayah"]), r, time.time() - t)
print(f"right {right}, wrong {wrong}, unsure {unsure}")
