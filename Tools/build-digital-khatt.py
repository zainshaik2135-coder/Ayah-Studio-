"""The website's Digital Khatt scripts: every printed word of the Quran in the spelling these fonts were made for.

  python Tools/build-digital-khatt.py      (needs fonttools, brotli; dev-time only)

Sources (downloaded once to %LOCALAPPDATA%/AyahStudio/qul-fonts):
  fonts  static-cdn.tarteel.ai/qul/fonts/dk/*.otf (Quranic Universal Library; SIL OFL 1.1)
  text   github.com/DigitalKhatt/digitalkhatt.org (MIT): the mushaf line by line
Outputs: AssetSources/fonts/digital-khatt/*.otf, AssetSources/quran-scripts/dk-*.json (s, a, w, c, m as in Resources/scripts).
Every word must have the letters of the verified text's word at its place. Any mismatch aborts: nothing is guessed."""
import json, os, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'AyahStudio/qul-fonts'
FONTS, TEXTS = 'https://static-cdn.tarteel.ai/qul/fonts/dk/', 'https://raw.githubusercontent.com/DigitalKhatt/digitalkhatt.org/HEAD/ClientApp/src/app/services/'
SCRIPTS = {'dk-v2': ('DigitalKhattV2', 'quran_text_madina'), 'dk-v1': ('DigitalKhattQuranicV1', 'quran_text_old_madinah'), 'dk-indopak': ('DigitalKhattIndoPak', 'quran_text_indopak_15')}
END = '۝'
SAME = str.maketrans({'ک': 'ك', 'ڪ': 'ك', 'ی': 'ي', 'ى': 'ي', 'ھ': 'ه', 'ہ': 'ه', 'ۃ': 'ة'})


def get(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'curl/8.0'}), timeout=60).read())
    return path


def bones(t):
    return ''.join(c for c in t.translate(SAME) if re.match('[ب-غف-نه]', c)).replace('ة', 'ت')


def is_sign(t):
    return not re.search('[ء-غف-يٱ-ۓ]', t.replace('ـ', ''))


def printed(text, key):
    """The verified text's printed words: a sign that stands alone belongs to the word beside it."""
    w = [x for x in text.split() if x not in '۞۩']
    if key == (37, 130): w[2:4] = [w[2] + w[3]]
    return w


def words_of(chunk):
    out, lead = [], ''
    for t in chunk.split():
        if is_sign(t):
            if out: out[-1] += t if not t.startswith('۩') else ' ' + t
            else: lead += t + ' '
        else:
            out.append(lead + t); lead = ''
    return out


def fit(tokens, want):
    """How many printed words each token covers, or None. A word written as two pieces is one word again."""
    out, cover, j = [], [], 0
    i = 0
    while i < len(tokens):
        if j >= len(want): return None
        t = tokens[i]; i += 1
        if bones(t) == bones(want[j]): out.append(t); cover.append(1); j += 1; continue
        k, b = 1, bones(want[j])
        while j + k < len(want) and len(b) < len(bones(t)): b += bones(want[j + k]); k += 1
        if b == bones(t): out.append(t); cover.append(k); j += k; continue
        while i < len(tokens) and len(bones(t)) < len(bones(want[j])): t += tokens[i]; i += 1
        if bones(t) != bones(want[j]): return None
        out.append(t); cover.append(1); j += 1
    return (out, cover) if j == len(want) else None


def main():
    quran = json.load(open(ROOT / 'Assets/AyahStudio/Quran/Resources/quran-uthmani.json', encoding='utf-8'))
    ayahs = [((s['number'], a['ayah']), a['text']) for s in quran['surahs'] for a in s['ayahs']]
    for name, (font, text) in SCRIPTS.items():
        otf = get(FONTS + font + '.otf', RAW / f'{name}.otf')
        src = get(TEXTS + text + '.ts', RAW / f'{text}.ts').read_text(encoding='utf-8')
        lines = re.findall(r"'([^'\n]*[؀-ۿ][^'\n]*)'", src)
        opening = lines[1].split(END)[0].strip()
        # Surah names and the unnumbered basmalas between the surahs are not ayahs.
        body = ' '.join(l for i, l in enumerate(lines) if not l.startswith('سُورَةُ ') and (i == 1 or l.rstrip(END).strip() != opening))
        body = body.replace('\u202e٦\u08e2', '\u08e2')  # IndoPak counts the Fatiha differently: its "6" inside our 1:7; the stop sign stays
        parts = re.split(END + r'([٠-٩]*)([^\s]*)', body)
        chunks, marks, signs = parts[0::3], parts[1::3], parts[2::3]
        out, bad, at = [], [], 0
        for key, plain in ayahs:
            want = printed(plain, key)
            if at >= len(marks): sys.exit(f'{name} {key}: the text ends too early')
            tokens, sign = words_of(chunks[at]), signs[at]
            at += 1
            if name == 'dk-indopak' and key == (72, 16) and bones(''.join(tokens[:2])) == 'نل':
                tokens[:2] = [' '.join(tokens[:2])]; want[0] = 'نل'  # "wa an law", which the Madinah print writes as one word
            got = fit(tokens, want)
            if not got: bad.append((key, tokens, want)); continue
            number = str(key[1]).translate({48 + i: 0x660 + i for i in range(10)})
            if name != 'dk-indopak' and marks[at - 1] != number: bad.append((key, marks[at - 1], number))
            row = {'s': key[0], 'a': key[1], 'w': got[0], 'm': END + number, 'mp': 0}
            if sign and name == 'dk-indopak': row['m'] += sign
            if any(n > 1 for n in got[1]): row['c'] = got[1]
            out.append(row)
        extra = ' '.join(chunks[at:]).strip()
        print(name, len(out), 'ayahs', len(bad), 'wrong', 'left over:', extra[:60], sum('c' in r for r in out), 'with joined words')
        for b in bad[:6]: print('  ', b)
        if bad or extra or len(out) != 6236: 
            if '--look' in sys.argv: continue
            sys.exit('ABORT')
        cmap = __import__('fontTools.ttLib', fromlist=['TTFont']).TTFont(otf).getBestCmap()
        lost = {hex(ord(c)) for r in out for c in ''.join(r['w']) + r['m'] if c != ' ' and ord(c) not in cmap}
        print('   characters without a drawing:', lost or 'none')
        for p in ('AssetSources/fonts/digital-khatt', 'AssetSources/quran-scripts'): (ROOT / p).mkdir(parents=True, exist_ok=True)
        (ROOT / f'AssetSources/fonts/digital-khatt/{name}.otf').write_bytes(otf.read_bytes())
        (ROOT / f'AssetSources/quran-scripts/{name}.json').write_text(json.dumps({'script': name, 'ayahs': out}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__': main()
