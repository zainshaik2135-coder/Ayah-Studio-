"""The finder's view of the Quran: every consonant of all surahs with the word it belongs to, from the same reference as
Tools/tap-captions/find_passage.py. Called by assets.py; also holds the opener and the model's alphabet (JSON)."""
import json, struct, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]

def build(out):
    sys.path[:0] = [str(ROOT / 'Tools/aligner/v3'), str(ROOT / 'Tools/aligner'), str(ROOT / 'Tools/tap-captions')]
    import find_passage as F
    toks, ref, symbols = F.run_v3.load_tokens(), F.align_v3.load_ref(), []
    for (s, a), (_, units, _) in sorted(ref.items()):
        if a == 1 and s not in (1, 9): symbols += [(toks[t], (s, 0, w)) for t, w, _ in ref[(1, 1)][1]]
        symbols += [(toks[t], (s, a, w)) for t, w, g in units if not g & 0x80]
    codes, tags = F.consonants(symbols)
    out.parent.mkdir(parents=True, exist_ok=True)
    n = len(codes)  # columns: code u8, surah u8, ayah u16, word u16
    with open(out, 'wb') as f:
        f.write(struct.pack('<4sI', b'AYF1', n))
        f.write(struct.pack(f'<{n}H', *[t[1] for t in tags]) + struct.pack(f'<{n}H', *[t[2] for t in tags]))
        f.write(bytes(int(c) for c in codes) + bytes(t[0] for t in tags))
    meta = json.loads((ROOT / 'AssetSources/models/hisnlabs-tajweed-v2/config.json').read_text(encoding='utf-8'))
    out.with_name('phonemes.json').write_text(json.dumps(meta['phonemes'], ensure_ascii=False), encoding='utf-8')
    print('finder:', n, 'consonants')
