"""Expected V3 sound units of every ayah, each tagged with the bundled (QPC Hafs) word and letter it belongs to.

    python Tools/aligner/v3/build_wordmap.py [--out <file>]

V3's ordered_quran_phonemes.json joins words that are pronounced together (idgham, wasl), so its word list
does not match the mushaf words. Each phoneme letter is mapped to a written word by aligning the two consonant
skeletons (edit distance, vowel/hamza letters cheap to swap), and through that to its letter group: a base
letter with the marks on it (harakat, shadda, sukun, madd sign, small waw/ya). A madd unit lands on the letter
that carries the madd; a merged sound (idgham, iqlab) on the letter written; a silent letter (alif wasl, the
alif after waw al-jama'a) gets no unit and is timed from its neighbours in the app. Text never comes from the
model data: only unit ids, word and letter indexes, and letter-group lengths of the bundled text.

Output (little endian): magic 'AYV4', u16 ayah count, then per ayah in mushaf order:
  u8 surah, u16 ayah, u16 word count,
  per word: u8 letter-group count, then u8 char length of each group (over the bundled text, not normalized),
  u16 unit count, units: u8 token id, u16 word index, u8 letter-group index (bits 0-5) + flags:
    bit 7 OPTIONAL: said only when the reciter stops or restarts here (ibtida hamza on alif wasl, waqf ه
          for ة, waqf long alif for tanween fath); skipping it is nearly free;
    bit 6 WASL: said only when reading on into the next word (tanween nun, ikhfa/iqlab/idgham nasal at the
          word end, the ayah-opening hamza of alif wasl when the ayah is joined to the one before);
          skipping it is cheap.
"""
import argparse
import json
import os
import struct
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
MODEL_DIR = os.path.join(ROOT, "AssetSources", "models", "ayahstudio-v3")
QURAN = os.path.join(ROOT, "Assets", "AyahStudio", "Quran", "Resources", "quran-uthmani.json")

LETTERS = set("ءابتثجحخدذرزسشصضطظعغفقكلمنهوي")
VOWELISH = set("اويء")
TEXT_MAP = {"ٱ": "ا", "أ": "ء", "إ": "ء", "آ": "ء", "ؤ": "ء", "ئ": "ء", "ى": "ا", "ة": "ت", "ٰ": "ا",
            "ۥ": "و", "ۦ": "ي", "ـ": ""}
PH_MAP = {"ۦ": "ي", "ۥ": "و", "ڇ": "ب",  # ڇ: qalqalah-marked letter in the phonetic script
          "ں": "ن", "۾": "ن"}  # ikhfa nasal and iqlab meem-sound: on the written noon they come from


def load_tokens():
    toks = {}
    for line in open(os.path.join(MODEL_DIR, "tokens.txt"), encoding="utf-8"):
        sym, i = line.rstrip("\n").rsplit(" ", 1)
        toks[sym] = int(i)
    return toks


def letter_groups(word):
    """Char ranges [(a, b)] of a word's letter groups: a group starts at each letter or symbol (Lo, So); marks
    (Mn) and small waw/ya/tatweel (Lm) stay with the letter before them."""
    starts = [i for i, ch in enumerate(word) if unicodedata.category(ch) in ("Lo", "So") or i == 0]
    return [(a, b) for a, b in zip(starts, starts[1:] + [len(word)])]


SILENT_MARK = "ْ۠"    # QPC: round sukun / upright rectangular zero = a letter never pronounced
PRONOUNCED_SUKUN = "ۡ"
MADD_LETTERS = set("اويى")
MARK_LETTERS = {"ٰ": "ا", "ۥ": "و", "ۦ": "ي"}  # dagger alif, small waw/ya: a madd written as a mark


def text_elements(base, marks):
    """Skeleton letters of one letter group with the price of hearing nothing for each (deletion cost).
    Silent in Hafs (no sound to find): alif wasl, a letter with the round sukun, a bare lam (al- before a sun
    letter, the first lam of Allah). A bare madd letter is the lengthening of the vowel before it: cheap."""
    out = []
    ch = TEXT_MAP.get(base, base)
    if ch in LETTERS:
        bare = not any(m for m in marks if m not in "ـ")
        if base == "ٱ" or any(m in SILENT_MARK for m in marks) or (ch == "ل" and bare):
            cost = 0.15
        elif bare or ch in VOWELISH:
            cost = 0.5
        else:
            cost = 1.0
        out.append((ch, cost))
    for m in marks:
        if m in MARK_LETTERS:
            out.append((MARK_LETTERS[m], 0.5))
    return out


def skeleton(s, mapping, nfc=True):
    """-> list of (letter, source index in s). Immediate repeats collapsed."""
    out = []
    prev_i = -2
    for i, ch in enumerate(unicodedata.normalize("NFC", s) if nfc else s):
        ch = mapping.get(ch, ch)
        if not ch or ch not in LETTERS:
            continue
        if out and out[-1][0] == ch and prev_i == i - 1:
            prev_i = i
            continue  # immediate repeat (madd, shadda run): one letter; a vowel between keeps both
        out.append((ch, i))
        prev_i = i
    return out


def sub_cost(a, b):
    if a == b:
        return 0.0
    if a in VOWELISH and b in VOWELISH:
        return 0.4
    return 1.0


def align(text_sk, ph_sk):
    """Edit-distance alignment. Returns for each ph letter index the text letter index (or -1)."""
    n, m = len(text_sk), len(ph_sk)
    INF = 1e9
    d = [[INF] * (m + 1) for _ in range(n + 1)]
    bt = [[0] * (m + 1) for _ in range(n + 1)]
    d[0][0] = 0
    for i in range(n + 1):
        for j in range(m + 1):
            if i == 0 and j == 0:
                continue
            best, b = INF, 0
            if i and j:
                c = d[i - 1][j - 1] + sub_cost(text_sk[i - 1][0], ph_sk[j - 1][0])
                if c < best:
                    best, b = c, 1
            if i:
                c = d[i - 1][j] + text_sk[i - 1][1]
                if c < best:
                    best, b = c, 2
            if j:
                c = d[i][j - 1] + (0.5 if ph_sk[j - 1][0] in VOWELISH else 1.0)
                if c < best:
                    best, b = c, 3
            d[i][j], bt[i][j] = best, b
    res = [-1] * m
    i, j = n, m
    while i or j:
        b = bt[i][j]
        if b == 1:
            res[j - 1] = i - 1
            i, j = i - 1, j - 1
        elif b == 2:
            i -= 1
        else:
            j -= 1
    return res


def tokenize(word, toks, maxlen):
    """Greedy longest match -> list of (token id, start char, end char)."""
    out, i = [], 0
    while i < len(word):
        for ln in range(maxlen, 0, -1):
            piece = word[i:i + ln]
            if piece in toks:
                out.append((toks[piece], i, i + ln))
                i += ln
                break
        else:
            raise ValueError(f"cannot tokenize {word!r} at {i}")
    return out


def build_ayah(text_words, ph_words, toks, maxlen):
    # text skeleton with word index per letter
    t_sk, t_word = [], []
    for wi, w in enumerate(text_words):
        for gi, (a, b) in enumerate(letter_groups(w)):
            for ch, cost in text_elements(w[a], w[a + 1:b]):
                t_sk.append((ch, cost))
                t_word.append((wi, gi))
    # phoneme string with unit list, skeleton letters pointing into the string
    ph = " ".join(ph_words)
    units = []
    pos = 0
    for w in ph_words:
        for tid, a, b in tokenize(w, toks, maxlen):
            units.append((tid, pos + a, pos + b))
        pos += len(w) + 1
    p_sk = skeleton(ph, PH_MAP)
    m = align(t_sk, p_sk)
    # word index per phoneme char position
    char_word = {}
    for k, (ch, src) in enumerate(p_sk):
        if m[k] >= 0:
            char_word[src] = t_word[m[k]]
    # each unit: the (word, letter) of the first mapped char inside it; an unwritten sound (tanween nun, a
    # joined long vowel) belongs to the letter before it, or to the first letter at the ayah start
    out, last = [], None
    pending = []
    for tid, a, b in units:
        wi = next((char_word[c] for c in range(a, b) if c in char_word), None)
        if wi is None:
            if last is None:
                pending.append(tid)
            else:
                out.append((tid, last))
            continue
        if last is not None and wi < last:
            wi = last  # never go backwards
        for p in pending:
            out.append((p, wi))
        pending = []
        out.append((tid, wi))
        last = wi
    for p in pending:
        out.append((p, (0, 0)))
    if len(text_words) == 1 and len({w for _, (w, _) in out}) > 1:
        out = [(t, (0, g)) for t, (_, g) in out]
    return [(t, w, g) for t, (w, g) in out]


OPTIONAL, WASL = 0x80, 0x40
# QPC Hafs: U+064B-064D tanween said clearly (izhar); U+0657 / U+065E / U+0656 the staggered forms (fath /
# damm / kasr) written before a merge (idgham, ikhfa); U+06E2 / U+06ED small meem = iqlab
TANWEEN = set("ًٌٍٖٗٞ")
TANWEEN_FATH = set("ًٗ")


def stop_and_start(words, units, toks):
    """Adds the sounds a reciter makes when stopping on or starting from a word (waqf / ibtida) and flags
    the sounds that exist only when reading on (wasl). units: [(tid, word, group)] -> [(tid, word, byte)]."""
    hamzas = (toks["ءَ"], toks["ءُ"], toks["ءِ"])
    toks_inv = {v: k for k, v in toks.items()}
    bare_n = toks["ن"]
    merge = {toks[t] for t in ("ںںں", "۾۾۾", "ننن", "ممم")}
    units = list(units)
    # a tanween nun the skeleton alignment put on the next word goes back to the tanween word
    for k in range(1, len(units)):
        tid, w, g = units[k]
        pw = units[k - 1][1]
        if tid == bare_n and g == 0 and w == pw + 1 and TANWEEN & set(words[pw]) and words[w][0] != "ن":
            units[k] = (tid, pw, len(letter_groups(words[pw])) - 1)
    by_word = {}
    for k, (_, w, _) in enumerate(units):
        by_word.setdefault(w, []).append(k)
    out = []
    for wi, word in enumerate(words):
        ks = by_word.get(wi, [])
        groups = letter_groups(word)
        last_g = len(groups) - 1
        tanween = bool(TANWEEN & set(word))
        # ibtida: alif wasl said as hamza + vowel (al- -> fatha; else the third letter's vowel: damma -> damma)
        if word[0] == "ٱ" and len(groups) > 1 and not (ks and units[ks[0]][0] in hamzas):
            if word[groups[1][0]] == "ل":
                v = "ءَ"
            else:
                third = word[groups[2][0]:groups[2][1]] if len(groups) > 2 else ""
                v = "ءُ" if "ُ" in third else "ءِ"
            out.append((toks[v], wi, OPTIONAL))
        last = word[groups[last_g][0]:groups[last_g][1]]
        silah = last[0] == "ه" and ("ۥ" in last or "ۦ" in last)
        stop_letter = None
        for n, k in enumerate(ks):
            tid, _, g = units[k]
            flag = 0
            if n == 0 and word[0] == "ٱ" and tid in hamzas:
                flag = WASL  # ayah-opening hamza: not said when joined to the ayah before
            elif tanween and g >= last_g - 1 and (tid == bare_n or tid in merge):
                flag = WASL  # tanween nun, or its merge into the next word
            elif g == last_g and silah and toks_inv[tid].strip("َُِ") and set(toks_inv[tid]) <= set("ۥۦوي"):
                flag = WASL  # silah: the pronoun ha's long vowel, dropped at a stop
            elif not tanween and n == len(ks) - 1 and tid in merge:
                flag = WASL  # noon/meem sakin merged into the next word (ikhfa, iqlab, idgham)
                stop_letter = word[groups[g][0]]
            out.append((tid, wi, g | flag))
        # waqf
        letters = [c for c in word if unicodedata.category(c) == "Lo"]
        if stop_letter in ("ن", "م"):
            out.append((toks[stop_letter], wi, last_g | OPTIONAL))
        if letters[-1:] == ["ة"]:
            out.append((toks["ه"], wi, last_g | OPTIONAL))  # taa marbuta -> ha
        elif TANWEEN_FATH & set(word):
            out.append((toks["اا"], wi, last_g | OPTIONAL))  # tanween fath -> long alif
        elif (last[0] == "ا" and any(m in SILENT_MARK for m in last) and last_g > 0
              and "َ" in word[groups[last_g - 1][0]:groups[last_g - 1][1]]):
            out.append((toks["اا"], wi, last_g | OPTIONAL))  # أَنَا۠, سَلَٰسِلَاْ: alif said only at a stop
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(ROOT, "Tools", "v3-aligner-app", "app", "src", "main",
                                                     "assets", "v3_ref.bin"))
    a = ap.parse_args()
    toks = load_tokens()
    maxlen = max(len(t) for t in toks)
    ph = json.load(open(os.path.join(MODEL_DIR, "ordered_quran_phonemes.json"), encoding="utf-8"))
    q = json.load(open(QURAN, encoding="utf-8"))
    blob = bytearray(b"AYV4")
    letters_total = letters_hit = n_opt = n_wasl = 0
    count = sum(len(s["ayahs"]) for s in q["surahs"])
    blob += struct.pack("<H", count)
    empty_words = 0
    total_words = 0
    worst = []
    for s in q["surahs"]:
        for ay in s["ayahs"]:
            words = ay["text"].split()
            key = f"{s['number']}:{ay['ayah']}"
            units = build_ayah(words, ph[key]["aya_phonemes_list"], toks, maxlen)
            assert all(len(letter_groups(w)) < 64 for w in words)
            units = stop_and_start(words, units, toks)
            covered = {w for _, w, _ in units}
            miss = len(words) - len(covered)
            empty_words += miss
            total_words += len(words)
            if miss:
                worst.append((miss, key))
            blob += struct.pack("<BHH", s["number"], ay["ayah"], len(words))
            for w in words:
                g = letter_groups(w)
                blob += struct.pack("<B", len(g)) + bytes(b - a for a, b in g)
                letters_total += len(g)
            letters_hit += len({(w, g & 0x3F) for _, w, g in units if not g & OPTIONAL})
            n_opt += sum(1 for *_, g in units if g & OPTIONAL)
            n_wasl += sum(1 for *_, g in units if g & WASL)
            blob += struct.pack("<H", len(units))
            for tid, wi, gi in units:
                blob += struct.pack("<BHB", tid, wi, gi)
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    open(a.out, "wb").write(blob)
    worst.sort(reverse=True)
    print(f"{count} ayahs, {total_words} words, {empty_words} words with no sound unit "
          f"({100 * empty_words / total_words:.2f}%); worst {worst[:10]}")
    print(f"{letters_total} letter groups, {letters_hit} with a sound unit "
          f"({100 * letters_hit / letters_total:.1f}%; the rest are silent letters, timed from neighbours)")
    print(f"{n_opt} optional stop/start sounds added, {n_wasl} read-on-only sounds flagged")
    print(f"wrote {a.out} ({len(blob) / 1e6:.2f} MB)")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
