"""Checks of the MFA port: MFCC vs torchaudio's Kaldi-compatible mfcc, then forced alignment of the truth ayahs of
the test set (each ayah cut from its truth start/end with 0.3 s margins). Reports per-frame log-likelihood (training
average -54.8 with the speaker-adapted model), ayah coverage, and madd lengths in harakat (short vowels = unit).

    <bakeoff-venv>\\Scripts\\python.exe Tools/aligner/mfa/check_mfa.py [clip names...]
"""
import glob, json, os, sys, tempfile, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, ".."))
import mfa_ref  # noqa
from qalign import audio as qaudio  # noqa

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
PHONE = os.path.join(ROOT, "AssetSources", "models", "mfa-quran-hafs", "phone")
TEST = os.path.join(tempfile.gettempdir(), "AyahAligner", "testset")
SHORT = {"\u064e", "\u064f", "\u0650"}


def check_mfcc(wave):
    import torch, torchaudio
    ref = torchaudio.compliance.kaldi.mfcc(torch.tensor(wave * 32768.0, dtype=torch.float32)[None], sample_frequency=16000,
                                           num_mel_bins=23, num_ceps=13, low_freq=20, high_freq=7800, dither=0.0,
                                           snip_edges=False, use_energy=False, energy_floor=0.0).numpy()
    ours = mfa_ref.mfcc(wave)
    n = min(len(ref), len(ours))
    print(f"MFCC frames ours {len(ours)} torchaudio {len(ref)}; max abs diff {np.abs(ours[:n] - ref[:n]).max():.4f}")


MIN_FRAMES = 3  # a 3-state phone lasts at least 3 frames: vowels at that floor are clipped, not timed


def harakah_unit(all_segs):
    """One harakah = median short vowel (frames) over the whole recording, clipped vowels left out."""
    short = [(e - b) for segs in all_segs for w, p, b, e, _ in segs if p in SHORT and e - b > MIN_FRAMES]
    return float(np.median(short)) if short else 10.0


def madd_report(al, segs, s, a, mfa_words, unit):
    out = []
    for wi, w in enumerate(mfa_words):
        rules = al.rules.get((s, a, wi), [])
        ph = [(p, b, e) for ww, p, b, e, _ in segs if ww == wi]
        k = 0
        for sym, golden, rule in rules:
            if "Madd" not in rule or not sym.endswith("+"):
                continue
            while k < len(ph) and ph[k][0] != sym:
                k += 1
            if k == len(ph):
                break
            dur = ph[k][2] - ph[k][1]
            # the vowel before the long letter belongs to the madd
            if k > 0 and ph[k - 1][0] in SHORT:
                dur += ph[k - 1][2] - ph[k - 1][1]
            out.append((rule, golden, dur / unit))
            k += 1
    return unit, out


def main():
    al = mfa_ref.Aligner(PHONE)
    names = sys.argv[1:] or ["fatiha_clean", "baqarah_255_kursi", "ikhlas_repeat_ayah", "mulk_back_two_ayahs"]
    by_rule = {}
    for name in names:
        done = []
        wave = qaudio.load(os.path.join(TEST, name + ".wav"))
        if name == names[0]:
            check_mfcc(wave)
        segs_truth = json.load(open(os.path.join(TEST, name + ".truth.json"), encoding="utf-8"))["segments"]
        cmvn = mfa_ref.mfcc(wave).mean(0)
        for sg in segs_truth:
            if sg.get("kind") == "basmala":
                s, a = 1, 1
            else:
                s, a = sg["surah"], sg["ayah"]
            words, _ = al.ayahs[(s, a)]
            st, en = max(0.0, sg["start"] - 0.3), min(len(wave) / 16000, sg["end"] + 0.3)
            seg = wave[int(st * 16000):int(en * 16000)]
            t0 = time.time()
            segs, ll = al.align_words(seg, words, cmvn)
            dt = time.time() - t0
            if segs is None:
                print(f"{name} {s}:{a}: NO ALIGNMENT"); continue
            wsegs = [x for x in segs if x[0] >= 0]
            first, last = wsegs[0][2] / 100 + st, wsegs[-1][3] / 100 + st
            done.append((s, a, words, segs))
            print(f"{name} {s}:{a}: {len(words)} words, ll/frame {ll:.1f}, speech {first:.2f}-{last:.2f} "
                  f"(truth {sg['start']:.2f}-{sg['end']:.2f}), {dt:.1f}s")
        unit = harakah_unit([d[3] for d in done])
        print(f"{name}: harakah {unit * 10:.0f} ms")
        for s, a, words, segs in done:
            for r, g, c in madd_report(al, segs, s, a, words, unit)[1]:
                by_rule.setdefault((r, g), []).append(c)
    print("\nmadd length in harakat (measured / prescribed):")
    for (r, g), cs in sorted(by_rule.items()):
        print(f"  {r:24s} golden {g}: n={len(cs):3d} median {np.median(cs):.1f} (p25 {np.percentile(cs, 25):.1f}, "
              f"p75 {np.percentile(cs, 75):.1f})")


if __name__ == "__main__":
    main()
