"""Phone assets for the MFA (Quran-Lab/mfa-quran-hafs, Apache-2.0 card) forced aligner, into
AssetSources/models/mfa-quran-hafs/phone/:

  mfa_model.bin   AYMF v1: LDA, topology, transition log-probs, tree, diagonal GMMs (from final.alimdl, the
                  speaker-independent alignment model: no fMLLR needed). Read by MfaModel.kt and mfa_ref.py.
  mfa_dict.txt    the pronunciation dictionary (word \\t phones), as shipped
  mfa_ayahs.txt   per ayah: "s a<TAB>mfa words (space separated)<TAB>QPC word -> first MFA word index list"
                  (the dictionary is keyed by quran_transcript's Uthmani spelling, the app shows QPC Hafs)
  mfa_rules.txt   per tajweed rule phone: "s a i word base len golden rule" (rule_index.jsonl, golden set)

    <bakeoff-venv>\\Scripts\\python.exe Tools/aligner/mfa/build_assets.py
"""
import json, os, re, struct, sys, unicodedata
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kaldi_model as km  # noqa

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
SRC = os.path.join(ROOT, "AssetSources", "models", "mfa-quran-hafs")
MODEL = os.path.join(SRC, "extracted", "model")
OUT = os.path.join(SRC, "phone")
APP_QURAN = os.path.join(ROOT, "Tools", "v3-aligner-app", "app", "src", "main", "assets", "quran-uthmani.json")
CACHE = os.path.join(SRC, "uthmani_cache.json")


def write_model(path):
    m = km.read_model(os.path.join(MODEL, "final.alimdl"))
    tree = km.read_tree(os.path.join(MODEL, "tree"))
    lda = km.read_matrix(os.path.join(MODEL, "lda.mat"))
    meta = json.load(open(os.path.join(MODEL, "meta.json"), encoding="utf-8"))
    phones = {int(l.split()[1]): l.split()[0] for l in open(os.path.join(MODEL, "phones.txt"), encoding="utf-8") if l.strip()}
    b = bytearray()
    i32 = lambda v: b.extend(struct.pack("<i", int(v)))
    f32 = lambda v: b.extend(struct.pack("<f", float(v)))
    f32a = lambda a: b.extend(np.asarray(a, "<f4").tobytes())
    def s(t):
        e = t.encode("utf-8"); i32(len(e)); b.extend(e)
    b.extend(b"AYMF"); i32(1)
    i32(m["dim"]); i32(13); i32(3)          # feature dim, mfcc dim, splice context
    i32(lda.shape[0]); i32(lda.shape[1]); f32a(lda)
    n_ph = max(phones) + 1
    i32(n_ph)
    for k in range(n_ph):
        s(phones.get(k, ""))
    topo = m["topo"]
    i32(len(topo["phone2idx"]))
    for v in topo["phone2idx"]:
        i32(v)
    i32(len(topo["entries"]))
    for e in topo["entries"]:
        i32(len(e))
        for st in e:
            i32(st["forward_pdf_class"]); i32(len(st["trans"]))
            for d, p in st["trans"]:
                i32(d); f32(p)
    i32(len(m["tuples"]))
    for (ph, hs, fp, sp), lp in zip(m["tuples"], m["trans_logp"]):
        i32(ph); i32(hs); i32(fp); i32(len(lp)); f32a(lp)
    def emap(node):
        if node is None:
            i32(0)
        elif node[0] == "CE":
            i32(1); i32(node[1])
        elif node[0] == "SE":
            i32(2); i32(node[1]); ys = sorted(node[2]); i32(len(ys))
            for y in ys:
                i32(y)
            emap(node[3]); emap(node[4])
        else:
            i32(3); i32(node[1]); i32(len(node[2]))
            for c in node[2]:
                emap(c)
    i32(tree["N"]); i32(tree["P"]); emap(tree["map"])
    i32(len(m["pdfs"]))
    for g in m["pdfs"]:
        i32(len(g["gconsts"]))
        f32a(g["gconsts"]); f32a(g["means_invvars"]); f32a(g["inv_vars"])
    i32(1); f32(meta.get("silence_probability", 0.19))
    b.extend(b"END!")
    open(path, "wb").write(b)
    print(f"mfa_model.bin {len(b) / 1e6:.1f} MB: dim {m['dim']}, {len(m['pdfs'])} pdfs, "
          f"{sum(len(g['gconsts']) for g in m['pdfs'])} gaussians")


ARABIC_LETTERS = set(chr(c) for c in range(0x0621, 0x064B)) | {"\u0671"}
FOLD = {"\u0671": "\u0627", "\u0623": "\u0627", "\u0625": "\u0627", "\u0622": "\u0627", "\u0649": "\u064A"}


def skeleton(w):
    return "".join(FOLD.get(c, c) for c in w if c in ARABIC_LETTERS)


def word_map(qpc, mfa):
    """For each QPC word, the index of the MFA word it starts in (monotone alignment of letter skeletons)."""
    if len(qpc) == len(mfa):
        return list(range(len(qpc)))
    qs = [skeleton(w) for w in qpc]
    ms = [skeleton(w) for w in mfa]
    # characters of the whole ayah: map QPC word starts to MFA words by cumulative skeleton position
    mpos = []
    for j, w in enumerate(ms):
        mpos += [j] * len(w)
    out, c = [], 0
    qall, mall = "".join(qs), "".join(ms)
    if qall != mall:
        # fall back: proportional position
        for k in range(len(qpc)):
            out.append(min(len(mfa) - 1, round(k * len(mfa) / len(qpc))))
        return out
    for w in qs:
        out.append(mpos[min(c, len(mpos) - 1)])
        c += len(w)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    write_model(os.path.join(OUT, "mfa_model.bin"))
    import shutil
    shutil.copy(os.path.join(SRC, "quran_hafs.dict"), os.path.join(OUT, "mfa_dict.txt"))
    app = json.load(open(APP_QURAN, encoding="utf-8"))
    if os.path.exists(CACHE):
        uth = json.load(open(CACHE, encoding="utf-8"))
    else:
        from quran_transcript import Aya
        uth = {}
        for su in app["surahs"]:
            for a in su["ayahs"]:
                uth[f"{su['number']}:{a['ayah']}"] = Aya(su["number"], a["ayah"]).get().uthmani
        json.dump(uth, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
    dic = {}
    for line in open(os.path.join(SRC, "quran_hafs.dict"), encoding="utf-8"):
        w, p = line.rstrip("\n").split("\t")
        dic.setdefault(w, []).append(p.split())
    lines, fallback = [], 0
    for su in app["surahs"]:
        for a in su["ayahs"]:
            key = f"{su['number']}:{a['ayah']}"
            mfa = uth[key].split()
            qpc = a["text"].split()
            wm = word_map(qpc, mfa)
            if len(qpc) != len(mfa) and "".join(skeleton(w) for w in qpc) != "".join(skeleton(w) for w in mfa):
                fallback += 1
            lines.append(f"{su['number']} {a['ayah']}\t{' '.join(mfa)}\t{' '.join(map(str, wm))}")
    open(os.path.join(OUT, "mfa_ayahs.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print(f"mfa_ayahs.txt: {len(lines)} ayahs; word maps by skeleton, {fallback} proportional fallbacks")
    # rules: rule_index counts phones of the ayah read in connection (first word in its starting form, the rest
    # in wasl) and numbers words from 0. The aligner picks each word's variant itself, so the phone keeps only its
    # word and its symbol; the phone app matches the rule phones of a word, in order, to the aligned phones of that
    # word with the same symbol. Checked here on the connected reading (first word: its first variant; others:
    # the variant without the starting hamza when there is one).
    rules, ok, total = [], 0, 0
    for line in open(os.path.join(SRC, "rule_index.jsonl"), encoding="utf-8"):
        r = json.loads(line)
        s, a = r["surah"], r["ayah"]
        words = uth[f"{s}:{a}"].split()
        chosen = []
        for k, w in enumerate(words):
            vs = dic[w]
            v = vs[0]
            if k > 0 and vs[0][:1] == ["ء"]:
                v = next((x for x in vs[1:] if x[:1] != ["ء"]), vs[0])
            chosen.append(v)
        cursor = [0] * len(words)
        for p in r["phones"]:
            if p.get("golden_len") is None:
                continue
            total += 1
            wi = p["word"]
            want = p["base"] + ("+" if p["len"] >= 2 and p["base"] not in "َُِ" else "")
            if wi < len(words):
                ph = chosen[wi]
                k = cursor[wi]
                while k < len(ph) and ph[k] != want:
                    k += 1
                if k < len(ph):
                    ok += 1; cursor[wi] = k + 1
            rules.append(f"{s} {a} {wi} {want} {p['golden_len']} {p['rule']}")
    open(os.path.join(OUT, "mfa_rules.txt"), "w", encoding="utf-8").write("\n".join(rules) + "\n")
    print(f"mfa_rules.txt: {len(rules)} rule phones (s a word0 symbol golden rule); "
          f"{ok}/{total} found in order in their word's connected-reading phones")
    for f in sorted(os.listdir(OUT)):
        print(f"  {f}: {os.path.getsize(os.path.join(OUT, f)) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
