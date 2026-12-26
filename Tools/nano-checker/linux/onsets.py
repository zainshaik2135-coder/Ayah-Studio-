"""Timing check without anyone's ear: a word after a silence starts when the voice comes back, a word before a silence ends when it goes.
    python onsets.py <results folder> [n recordings]     seconds: caption minus voice (+ = caption late)"""
import json, subprocess, sys
import numpy as np
import run, cloud

F = run.Path(sys.argv[1]); N = int(sys.argv[2]) if len(sys.argv) > 2 else 40; S = []; E = []; worst = []
for r in json.loads((run.APP / "data/recordings.json").read_text(encoding="utf-8")):
    p = F / (r["id"] + ".json"); src = next((x for x in (run.RAW / r["raw"], cloud.WM / (r["id"] + ".opus")) if x.exists()), None)
    if r["holdout"] or r["source"] not in ("events", "wikimedia") or r["seconds"] > 400 or not p.exists() or not src: continue
    if N <= 0: break
    N -= 1; b = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(src), "-ac", "1", "-ar", "16000", "-af", "highpass=f=90", "-f", "f32le", "-"], capture_output=True).stdout
    x = np.frombuffer(b, np.float32); n = len(x) // 160; db = 10 * np.log10((x[:n * 160].reshape(n, 160) ** 2).mean(1) + 1e-10); hi = np.percentile(db, 90); lo = np.percentile(db, 5)
    if hi - lo < 30: continue  # noise or echo: silence cannot be told
    on = np.convolve(db > lo + .4 * (hi - lo), np.ones(5) / 5, "same") > .5; w = [v for v in json.loads(p.read_text(encoding="utf-8")).get("words", []) if v["end"] > v["start"]]
    # silences of 0.35 s or more
    k = 0; sil = []
    while k < n:
        if on[k]: k += 1; continue
        e = k
        while e < n and not on[e]: e += 1
        if e - k >= 35 and k > 0 and e < n: sil.append((k / 100, e / 100))
        k = e
    for a, z in sil:
        s = [v for v in w if a - .3 < v["start"] < z + 1.2]
        if s: v = min(s, key=lambda v: abs(v["start"] - z)); S.append(v["start"] - z); worst.append((abs(v["start"] - z), "start", r["id"], v["text"], round(v["start"], 2), round(z, 2)))
        s = [v for v in w if a - 1.2 < v["end"] < z + .3]
        if s: v = min(s, key=lambda v: abs(v["end"] - a)); E.append(v["end"] - a); worst.append((abs(v["end"] - a), "end", r["id"], v["text"], round(v["end"], 2), round(a, 2)))
for n, v in (("starts", np.array(S)), ("ends", np.array(E))): print(f"{n}: {len(v)} | median {np.median(v):+.2f} | 10-90% {np.percentile(v, 10):+.2f} {np.percentile(v, 90):+.2f} | off by >0.15 s {100 * np.mean(abs(v) > .15):.0f}%, >0.3 s {100 * np.mean(abs(v) > .3):.1f}%, >0.5 s {100 * np.mean(abs(v) > .5):.1f}%")
for x in sorted(worst, reverse=True)[:14]: print("  ", *x[1:])
