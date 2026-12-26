"""PC against the phone: the same recording and ayahs, compared with the result the phone app saved.
    python check.py <part of the file name>...     (phone results: %LOCALAPPDATA%/AyahStudio/nano-test/phone-results)"""
import json, statistics, sys, time
import serve
sys.stdout.reconfigure(encoding="utf-8")
for part in sys.argv[1:]:
    f = next((serve.D / "phone-results").glob(f"alignment-*{part}*.json")); ph = json.loads(f.read_text(encoding="utf-8"))
    media = serve.REC / f.name[len("alignment-"):-len(".json")]
    a, b = ph["range"].split("-"); s, x = map(int, a.split(":")); s2, y = map(int, b.split(":"))
    if ph["model"] != "Nano" or s != s2 or not (ph["clean"] and ph["mfa"]): print(f"{media.name}: skipped, phone used {ph['model']} clean={ph['clean']} mfa={ph['mfa']} {ph['range']}"); continue
    t = time.time(); pc = serve.align(media, [s, x, y]); t = time.time() - t
    nw = [w["w"] for w in ph["nanoWords"]], [w["w"] for w in pc["nanoWords"]]
    k = lambda w: (w["surah"], w["ayah"], w["word"])
    P, C = [k(w) for w in ph["words"]], [k(w) for w in pc["words"]]
    print(f"{media.name} {ph['range']}: {pc['audioMs']/1000:.0f} s audio, {t:.0f} s here | Nano text same: {nw[0] == nw[1]} ({len(nw[0])}/{len(nw[1])}) | word order same: {P == C} ({len(P)}/{len(C)})")
    if nw[0] != nw[1] or P != C:
        import difflib
        for n, u, v in (("nano", *nw), ("words", P, C)):
            for op, i, j, g, h in difflib.SequenceMatcher(None, u, v, False).get_opcodes():
                if op != "equal": print("  ", n, "phone", u[i:j], "| pc", v[g:h])
    if P == C:
        d = [abs(p[e] - c[e]) for p, c in zip(ph["words"], pc["words"]) for e in ("start", "end")]
        print(f"   times: median difference {statistics.median(d)*1000:.0f} ms, largest {max(d)*1000:.0f} ms")
