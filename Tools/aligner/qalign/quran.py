"""
The bundled Quran (Assets/AyahStudio/Quran/Resources/quran-uthmani.json) as one global sequence of
SPOKEN words, in the letters-only form the acoustic model writes.

Word indices match the app: 0-based index in the ayah text split on spaces (QuranScripts.HafsWords),
so ۞ / ۩ tokens keep their index but are not spoken and never enter the sequence.

Extra blocks before the mushaf: isti'adha, basmala (as an opener, not 1:1) and the closing
"sadaqa Allahu al-'Azim". They are recognised so they are not forced onto Quran words; isti'adha and
basmala become captions (the app has tokens for both), the closing formula is reported only.
"""
import json
import os
from collections import defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_JSON = os.path.normpath(os.path.join(HERE, "..", "..", "..", "Assets", "AyahStudio", "Quran", "Resources",
                                             "quran-uthmani.json"))
LETTERS = set("ءابتثجحخدذرزسشصضطظعغفقكلمنهوي")
_FOLD = {"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ٲ": "ا", "ٳ": "ا", "ى": "ي", "ئ": "ي", "ے": "ي", "ی": "ي",
         "ؤ": "و", "ة": "ه", "ک": "ك"}

KIND_QURAN, KIND_ISTIADHA, KIND_BASMALA, KIND_TASDIQ = 0, 1, 2, 3
KIND_NAMES = {KIND_QURAN: "quran", KIND_ISTIADHA: "istiadha", KIND_BASMALA: "basmala", KIND_TASDIQ: "tasdiq"}
SPECIALS = [
    (KIND_ISTIADHA, "أعوذ بالله من الشيطان الرجيم"),
    (KIND_BASMALA, "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ"),
    (KIND_TASDIQ, "صدق الله العظيم"),
]


def _is_mark(c):
    o = ord(c)
    return (0x064B <= o <= 0x065F or o == 0x0670 or 0x06D6 <= o <= 0x06ED or o in (0x0640, 0x200F, 0x06DE)
            or 0x0660 <= o <= 0x0669 or c.isdigit())


def normalize_word(word):
    """Same folding the model was trained with (quran_asr/text.py normalize_word)."""
    out = []
    for c in word:
        if _is_mark(c):
            continue
        c = _FOLD.get(c, c)
        if c in LETTERS:
            out.append(c)
    return "".join(out)


def skeleton(word):
    """Alif and hamza dropped: the letters most often spelled differently or misheard."""
    return word.replace("ا", "").replace("ء", "")


class Quran:
    def __init__(self, path=DEFAULT_JSON):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        kind, surah, ayah, word, norm, cont = [], [], [], [], [], []
        ayah_start, surah_start = [], []
        self.ayah_words = {}  # (s, a) -> total split-word count (incl. silent marks)
        self.ayah_text = {}   # (s, a) -> list of Uthmani words, app word index order (incl. ۞ / ۩)
        self.special_text = {k: txt.split() for k, txt in SPECIALS}
        self.surah_names = {}

        def add(k, s, a, w, n, continues, first_in_ayah, first_in_surah):
            kind.append(k), surah.append(s), ayah.append(a), word.append(w), norm.append(n)
            cont.append(continues), ayah_start.append(first_in_ayah), surah_start.append(first_in_surah)

        for k, txt in SPECIALS:
            for i, w in enumerate(txt.split()):
                add(k, 0, 0, i, normalize_word(w), i > 0, i == 0, i == 0)
        self.mushaf_start = len(norm)
        for s in data["surahs"]:
            sn = s["number"]
            self.surah_names[sn] = s["transliteration"]
            for a in s["ayahs"]:
                words = a["text"].split()
                self.ayah_words[(sn, a["ayah"])] = len(words)
                self.ayah_text[(sn, a["ayah"])] = words
                first = True
                for i, w in enumerate(words):
                    n = normalize_word(w)
                    if not n:
                        continue
                    add(KIND_QURAN, sn, a["ayah"], i, n, len(norm) > self.mushaf_start, first,
                        first and a["ayah"] == 1)
                    first = False
        self.kind = np.array(kind, dtype=np.int8)
        self.surah = np.array(surah, dtype=np.int16)
        self.ayah = np.array(ayah, dtype=np.int16)
        self.word = np.array(word, dtype=np.int16)
        self.norm = norm
        self.cont = np.array(cont, dtype=bool)  # g-1 -> g is the natural next word
        self.ayah_start = np.array(ayah_start, dtype=bool)
        self.surah_start = np.array(surah_start, dtype=bool)
        self.size = len(norm)
        self.skel = [skeleton(n) for n in norm]
        self.bigrams = defaultdict(list)
        self.unigrams = defaultdict(list)
        for g in range(self.size):
            self.unigrams[self.skel[g]].append(g)
            if g + 1 < self.size and self.cont[g + 1]:
                self.bigrams[(self.skel[g], self.skel[g + 1])].append(g)

    def text(self, g):
        """Uthmani text of the word at global position g."""
        k, w = int(self.kind[g]), int(self.word[g])
        if k != KIND_QURAN:
            return self.special_text[k][w]
        return self.ayah_text[(int(self.surah[g]), int(self.ayah[g]))][w]

    def describe(self, g):
        k = int(self.kind[g])
        if k != KIND_QURAN:
            return f"{KIND_NAMES[k]}#{int(self.word[g])}"
        return f"{int(self.surah[g])}:{int(self.ayah[g])}#{int(self.word[g])}"

    def ayah_range(self, s, a):
        """Global positions of the spoken words of ayah s:a."""
        idx = np.nonzero((self.surah == s) & (self.ayah == a) & (self.kind == KIND_QURAN))[0]
        return int(idx[0]), int(idx[-1]) + 1
