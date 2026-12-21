"""Sound-unit labels for AYS-2.0: the same 250 units ASR-2.0 hears (tokens.txt), per Quran word, from the aligner's
word map v3_ref.bin (Tools/aligner/v3/build_wordmap.py; units of every ayah as recited, split per word, with
flags for sounds said only at a stop/start (OPTIONAL: ibtida hamza, waqf ه / long alif) or only when reading on
(WASL: tanween nun, merged nasal, silah)).

A clip is a sequence of word keys (surah, ayah, word index), maybe with jumps (a stop then going back). A word is
"after a stop" at the clip start and after a jump; "before a stop" at the clip end, before a jump and at an ayah
end (ayah ends are always stopped, as in ASR-2.0's own labels). Its units follow: OPTIONAL ones kept only at that stop, WASL ones only when reading on.
"""
import struct

OPTIONAL, WASL = 0x80, 0x40


def load_ref(path):
    """{(s, a): [[(tid, flags)] per word]} (Bismillah of surahs other than 1 and 9 is (1, 1))."""
    b = open(path, "rb").read()
    assert b[:4] == b"AYV4", "not a v3_ref.bin"
    (count,) = struct.unpack_from("<H", b, 4)
    o, ref = 6, {}
    for _ in range(count):
        s, a, nw = struct.unpack_from("<BHH", b, o)
        o += 5
        for _ in range(nw):
            o += 1 + b[o]
        (nu,) = struct.unpack_from("<H", b, o)
        o += 2
        words = [[] for _ in range(nw)]
        for k in range(nu):
            tid, wi, g = struct.unpack_from("<BHB", b, o + 4 * k)
            words[wi].append((tid, g & 0xC0))
        o += 4 * nu
        ref[(s, a)] = words
    return ref


VOWELS = "َُِ"  # fatha damma kasra


def load_tokens(path):
    toks = {}
    for line in open(path, encoding="utf-8"):
        sym, i = line.rstrip("\n").rsplit(" ", 1)
        toks[int(i)] = sym
    return toks


class Labeler:
    """ref: load_ref(v3_ref.bin); toks: load_tokens(tokens.txt)."""

    def __init__(self, ref, toks):
        self.ref, self.toks = ref, toks
        self.ids = {v: k for k, v in toks.items()}

    def word_units(self, units, after_stop, before_stop, ayah_end):
        out, waqf_ha = [], False
        for n, (tid, f) in enumerate(units):
            if n == 0 and f:
                # word start: ibtida hamza (OPTIONAL) and the ayah-opening hamza (flagged WASL: dropped when the
                # ayah is joined to the one before) are both said only after a stop
                if not after_stop:
                    continue
            elif f & OPTIONAL and not before_stop:
                continue
            elif f & WASL and before_stop:
                continue
            if f & OPTIONAL and self.toks[tid] == "ه":
                waqf_ha = True
            out.append(tid)
        if before_stop and not ayah_end and out:
            if waqf_ha and len(out) >= 2 and self.toks[out[-2]].startswith("ت"):
                del out[-2]  # taa marbuta at a stop: said as ه only
            last = self.toks[out[-1]]
            bare = last.rstrip(VOWELS)
            if bare != last and len(bare) == 1 and bare in self.ids:
                out[-1] = self.ids[bare]  # waqf: the final short vowel is not said (ayah ends already are)
        return out

    def clip_units(self, keys):
        """keys: [(s, a, k)] in recited order -> unit ids."""
        out = []
        for i, (s, a, k) in enumerate(keys):
            prev = keys[i - 1] if i else None
            nxt = keys[i + 1] if i + 1 < len(keys) else None
            nw = len(self.ref[(s, a)])
            after = prev is None or k == 0 or prev != (s, a, k - 1)  # ayah ends are stopped (as ASR-2.0's labels)
            end = k == nw - 1
            before = nxt is None or end or nxt != (s, a, k + 1)
            out += self.word_units(self.ref[(s, a)][k], after, before, end)
        return out

