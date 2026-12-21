"""
Map the model's output to the exact Quran text, with full tashkeel.

The model writes bare Uthmani letters and can get a letter or a word wrong. Matching its output
against the Quran recovers the exact ayah (or span of ayahs) it heard, written correctly.

    pip install rapidfuzz
    python retrieve.py "قل هو الله احد الله الصمد"

    from retrieve import Quran
    quran = Quran()                       # downloads the Hafs Uthmani text once (~2 MB)
    m = quran.find("قل هو الله احد الله الصمد")
    m["ref"]    # '112:1-2'
    m["text"]   # 'قُلْ هُوَ ٱللَّهُ أَحَدٌ ٱللَّهُ ٱلصَّمَدُ'  (the recited words, with tashkeel)
    m["ayahs"]  # the full ayahs: [{'sura': 112, 'aya': 1, 'text': ...}, ...]
    m["score"]  # 0-100, how closely the output matched
"""
import bisect
import json
import os
import sys
import urllib.request

from rapidfuzz import fuzz, process

TEXT_URL = "https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/editions/ara-quranuthmanihaf.json"
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "quran_uthmani_hafs.json")

# The letters the model writes: harakat and Quranic marks dropped, letter variants folded.
_FOLD = {"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ٲ": "ا", "ٳ": "ا", "ى": "ي", "ئ": "ي", "ے": "ي", "ی": "ي",
         "ؤ": "و", "ة": "ه", "ک": "ك"}
_LETTERS = set("ءابتثجحخدذرزسشصضطظعغفقكلمنهوي")
_OPENING = ["بسم الله الرحمن الرحيم", "اعوذ بالله من الشيطن الرجيم", "اعوذ بالله من الشيطان الرجيم"]


def letters(word):
    return "".join(c for c in (_FOLD.get(ch, ch) for ch in word) if c in _LETTERS)


class Quran:
    def __init__(self, cache=CACHE):
        if not os.path.exists(cache):
            req = urllib.request.Request(TEXT_URL, headers={"User-Agent": "quran-asr"})
            with urllib.request.urlopen(req) as r, open(cache, "wb") as f:
                f.write(r.read())
        verses = json.load(open(cache, encoding="utf-8"))["quran"]
        self.ayah_text = {}
        self.words = []  # (sura, aya, word with tashkeel)
        self.first_word = {}  # (sura, aya) -> index of its first word
        index, self.starts = [], []
        pos = 0
        for v in verses:
            key = (v["chapter"], v["verse"])
            tokens = []
            for w in v["text"].split():
                if letters(w) in ("ا", "ي") and tokens:
                    tokens[-1] += w  # rejoin a word split after an open tanween
                else:
                    tokens.append(w)
            self.ayah_text[key] = " ".join(tokens)
            for w in v["text"].split():
                bare = letters(w)
                if not bare:
                    continue  # a pause mark
                if bare in ("ا", "ي") and self.words and self.words[-1][:2] == key:
                    # the source splits a word after an open tanween ("هُدࣰ ى"): join it back
                    s, a, prev = self.words[-1]
                    self.words[-1] = (s, a, prev + w)
                    index[-1] += bare
                    pos += len(bare)
                    continue
                self.first_word.setdefault(key, len(self.words))
                self.words.append((key[0], key[1], w))
                self.starts.append(pos)
                index.append(bare)
                pos += len(bare) + 1
        self.index = " ".join(index)
        self._openings = [letters_text(o) for o in _OPENING]
        # Whole ayahs, for clips that are exactly one ayah.
        self.last_word = {}
        for k, (s, a, _) in enumerate(self.words):
            self.last_word[(s, a)] = k
        self.keys = list(self.first_word)
        self._ayahs = [" ".join(index[self.first_word[k]:self.last_word[k] + 1]) for k in self.keys]

    def find(self, text, near=None):
        """
        The Quran span that best matches [text] (the model's output), or None. Some ayahs occur
        word for word in several places (e.g. 3:182 and 8:51); [near] = (sura, aya), such as the
        previous match or the page being read, picks the closest one.
        """
        heard = letters_text(text)
        for o in self._openings:  # the basmala / isti'adha said before reciting
            if heard.startswith(o + " ") and len(heard) > len(o) + 8:
                heard = heard[len(o) + 1:]
        if len(heard) < 3:
            return None
        m = fuzz.partial_ratio_alignment(heard, self.index)
        if near is not None and tuple(near) in self.first_word:
            w = self.first_word[tuple(near)]
            lo = self.starts[max(0, w - 300)]
            hi = self.starts[min(len(self.starts) - 1, w + 300)]
            local = fuzz.partial_ratio_alignment(heard, self.index[lo:hi])
            if local.score >= m.score - 5:  # repeated ayahs can differ by an alif in Uthmani spelling
                m = local
                m.dest_start += lo
                m.dest_end += lo
        start, end = m.dest_start, m.dest_end
        while start < end - 1 and self.index[start] == " ":
            start += 1  # an alignment starting on the space before a word belongs to that word
        while end - 1 > start and self.index[end - 1] == " ":
            end -= 1
        first = bisect.bisect_right(self.starts, start) - 1
        last = bisect.bisect_right(self.starts, end - 1) - 1
        score = m.score
        # A clip that is exactly one ayah: prefer the whole ayah (2:147 also occurs inside 10:94,
        # and short ayahs like 2:1 match inside many words).
        whole = self._whole_ayah(heard, near)
        if whole and whole[1] >= score - 3:
            key, score = whole
            first, last = self.first_word[key], self.last_word[key]
        span = self.words[first:last + 1]
        keys = sorted({(s, a) for s, a, _ in span})
        (s0, a0), (s1, a1) = keys[0], keys[-1]
        ref = f"{s0}:{a0}" if keys[0] == keys[-1] else f"{s0}:{a0}-{a1}" if s0 == s1 else f"{s0}:{a0}-{s1}:{a1}"
        return {
            "ref": ref,
            "score": round(score, 1),
            "text": " ".join(w for _, _, w in span),
            "span": [first, last],  # indices into quran.words of the first and last recited word
            "ayahs": [{"sura": s, "aya": a, "text": self.ayah_text[(s, a)]} for s, a in keys],
        }


    def _whole_ayah(self, heard, near):
        """(ayah key, score) of the ayah most similar to [heard] as a whole; near [near] on ties."""
        found = process.extract(heard, self._ayahs, scorer=fuzz.ratio, limit=20)
        if not found:
            return None
        top = found[0][1]
        close = [(i, s) for _, s, i in found if s >= top - (5 if near is not None else 0)]
        if near is not None and tuple(near) in self.first_word:
            target = self.keys.index(tuple(near))
            i, s = min(close, key=lambda c: abs(c[0] - target))
        else:
            i, s = min(close, key=lambda c: c[0])  # equal scores: the first in mushaf order
        return self.keys[i], s


def letters_text(text):
    return " ".join(w for w in (letters(x) for x in text.replace("▁", " ").split()) if w)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    match = Quran().find(" ".join(sys.argv[1:]))
    print(json.dumps(match, ensure_ascii=False, indent=1))
