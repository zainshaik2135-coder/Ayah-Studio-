"""The website's riwayat: each reading's own printed words and ayah numbers, laid on the verified (Hafs) text's word places.

  python Tools/build-riwayat.py      (needs fonttools; dev-time only)

Sources (downloaded once to %LOCALAPPDATA%/AyahStudio/qul-fonts):
  ws/*       github.com/quran-ws/quran-text at PIN (CC BY 4.0, no credit needed in a product): the King Fahd Complex's texts and
             fonts, every word with a number shared by all riwayat
  riwayat/*  github.com/thetruetruth/quran-data-kfgqpc: the Complex's older packages. Qunbul comes from here (his words are placed
             through al-Bazzi, the other narrator of Ibn Kathir); the others are compared with it, letter by letter
Outputs: AssetSources/quran-scripts/rw-*.json, AssetSources/fonts/riwayat/*.ttf (unchanged files).
A row is one Hafs ayah: w = printed words, c = how many of our printed words each covers, m = the ayah number at its end ('' = this
reading does not stop there), e = [[k, number]] = it ends an ayah after word k instead. Anything that does not fit aborts."""
import json, os, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'AyahStudio/qul-fonts'
PIN = (RAW / 'ws/SHA').read_text().strip() if (RAW / 'ws/SHA').exists() else 'HEAD'
WS = f'https://raw.githubusercontent.com/quran-ws/quran-text/{PIN}/data/'
KF = 'https://raw.githubusercontent.com/thetruetruth/quran-data-kfgqpc/HEAD/'
ALL = { # ours: (font, the same reading in the older package)
    'warsh': ('UthmanicWarsh-v-3.0', 'warsh/data/warshData_v10.json'), 'qalun': ('UthmanicQaloun-v-3.0', 'qaloon/data/QaloonData_v10.json'),
    'duri': ('UthmanicDouri-V20', 'doori/data/DooriData_v09.json'), 'susi': ('UthmanicSousi-v-3.0', 'soosi/data/SoosiData09.json'),
    'shubah': ('UthmanicShubah-v-3.0', 'shouba/data/ShoubaData08.json'), 'bazzi': ('UthmanicBazzi-v-3.0', 'bazzi/data/BazziData_v07.json'),
}
SAME = str.maketrans({'ک': 'ك', 'ڪ': 'ك', 'ی': 'ي', 'ى': 'ي', 'ے': 'ي', 'ھ': 'ه', 'ہ': 'ه', 'ۃ': 'ة', 'ڧ': 'ق', 'ڢ': 'ف', 'ࢼ': 'ق', 'ࢻ': 'ف', 'ࢽ': 'ن', 'ں': 'ن'})


def get(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'curl/8.0'}), timeout=90).read())
    return path


load = lambda p: json.loads(p.read_text(encoding='utf-8'))
bones = lambda t: ''.join(c for c in t.translate(SAME) if re.match('[ب-غف-نه]', c)).replace('ة', 'ت')
arabic = lambda n: str(n).translate({48 + i: 0x660 + i for i in range(10)})


def numbers(d):
    """The shared number(s) of every word."""
    missing, joined = set(d['numbering']['missing']), {x['position']: x['numbers'] for x in d['numbering']['written_joined']}
    out, n = [], 1
    for i in range(len(d['words'])):
        while n in missing: n += 1
        out.append(joined.get(i, [n]))
        n = out[-1][-1] + 1
    if n - 1 != d['numbering']['total']: sys.exit(f"{d['mushaf']['key']}: the word numbers do not add up")
    return out


def dressed(d):
    """The words with the signs this print puts at them."""
    w, before, after = d['words'], {}, {}
    for i, kind in d['marks']:
        t = d['mark_types'][kind]
        side = before if t['side'] == 'before' else after
        side[i] = side.get(i, '') + t['sign']
    return [(before[i] + '\u00a0' if i in before else '') + x + after.get(i, '') for i, x in enumerate(w)]


def ends(d):
    """Word index -> the number of the ayah that ends with it. An uncounted basmala has none."""
    starts, out, k = d['ayah_starts'], {}, 0
    for s in d['surahs']:
        for a in range(1, s['ayah_count'] + 1):
            out[(starts[k + 1] if k + 1 < len(starts) else len(d['words'])) - 1] = a
            k += 1
    if k != len(starts): sys.exit(f"{d['mushaf']['key']}: ayah counts do not add up")
    return out


def lay(name, places, tokens, stops):
    """places: per Hafs ayah, per printed word of ours, its shared numbers. tokens: (numbers, text). stops: token index -> ayah number."""
    rows, at = [], 0
    owner = {n: (r, k) for r, (_, ws) in enumerate(places) for k, ns in enumerate(ws) for n in ns}
    byrow = [[] for _ in places]
    for i, (ns, text) in enumerate(tokens):
        spots = sorted({owner[n] for n in ns if n in owner})
        byrow[spots[0][0] if spots else owner[next(n for n in range(ns[0] + 1, ns[0] + 9) if n in owner)][0]].append((spots, text, i))
        if len({r for r, _ in spots}) > 1: sys.exit(f'{name}: a word over two ayahs at {ns}')
    for r, ((s, a), ws) in enumerate(places):
        out = [] # [first, last, text, end]
        lead = ''
        for spots, text, i in byrow[r]:
            end = stops.get(i)
            if not spots: # a word Hafs does not have goes with the next one
                if end: sys.exit(f'{name} {s}:{a}: an ayah ends at an extra word')
                lead += text + ' '; continue
            lo, hi = spots[0][1], spots[-1][1]
            if out and out[-1][1] >= lo: # one word of ours, two of theirs
                if out[-1][3]: sys.exit(f'{name} {s}:{a}: an ayah ends inside a word')
                out[-1][1] = max(hi, out[-1][1]); out[-1][2] += ' ' + lead + text; out[-1][3] = end
            else: out.append([lo, hi, lead + text, end])
            lead = ''
        if lead or not out: sys.exit(f'{name} {s}:{a}: words left over')
        # A word of ours that this reading does not have stands under the word before it.
        out[0][0] = 0
        for x, y in zip(out, out[1:]): x[1] = y[0] - 1
        out[-1][1] = len(ws) - 1
        cover = [y - x + 1 for x, y, _, _ in out]
        if sum(cover) != len(ws) or min(cover) < 1: sys.exit(f'{name} {s}:{a}: the words do not fit')
        row = {'s': s, 'a': a, 'w': [t for _, _, t, _ in out], 'm': arabic(out[-1][3]) if out[-1][3] else '', 'mp': 0}
        if max(cover) > 1: row['c'] = cover
        mid = [[k, arabic(x[3])] for k, x in enumerate(out[:-1]) if x[3]]
        if mid: row['e'] = mid
        rows.append(row)
    return rows


def save(name, rows, font):
    from fontTools.ttLib import TTFont
    cmap = TTFont(font).getBestCmap()
    if '-v-3' in font.name: # the 2026 fonts draw the ring from its own sign, the older ones ring every number by themselves
        for r in rows:
            r['m'] = r['m'] and '۝' + r['m']
            if 'e' in r: r['e'] = [[k, '۝' + n] for k, n in r['e']]
    lost = {hex(ord(c)) for r in rows for t in r['w'] + [r['m']] for c in t if c not in ' \u00a0' and ord(c) not in cmap}
    if lost: sys.exit(f'{name}: the font lacks {lost}')
    for p in ('AssetSources/fonts/riwayat', 'AssetSources/quran-scripts'): (ROOT / p).mkdir(parents=True, exist_ok=True)
    (ROOT / f'AssetSources/fonts/riwayat/rw-{name}.ttf').write_bytes(font.read_bytes())
    (ROOT / f'AssetSources/quran-scripts/rw-{name}.json').write_text(json.dumps({'script': 'rw-' + name, 'ayahs': rows}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    n = sum(bool(r['m']) + len(r.get('e', [])) for r in rows)
    print(f"{name}: {len(rows)} rows, {n} ayahs of its own, {sum('e' in r for r in rows)} with a stop inside, {sum(not r['m'] for r in rows)} without one at the end, {sum('c' in r for r in rows)} with a word over two")
    return n


def words_kf(path):
    """The older package: per ayah (surah, number, words)."""
    out = []
    for x in load(path):
        t = re.sub('[\u00a0 ]*[٠-٩]+\\s*$', '', x['aya_text'].strip()).replace('۞\u00a0', '۞').replace('۞ ', '۞')
        out.append((int(x['sura_no']), int(x['aya_no']), [w.replace('۞', '۞\u00a0') for w in t.split()]))
    return out


def main():
    quran = load(ROOT / 'Assets/AyahStudio/Quran/Resources/quran-uthmani.json')
    hafs = load(get(WS + 'mushaf/hafs.json', RAW / 'ws/hafs.json'))
    num, starts, places, k = numbers(hafs), hafs['ayah_starts'] + [len(hafs['words'])], [], 0
    for s in quran['surahs']:
        for a in s['ayahs']:
            key, ours = (s['number'], a['ayah']), [w for w in a['text'].split() if w not in '۞۩']
            theirs = [([num[i]] if isinstance(num[i], int) else num[i], hafs['words'][i]) for i in range(starts[k], starts[k + 1])]
            k += 1
            if key == (37, 130): # il yasin: one printed word of ours, two of theirs
                ours[2:4] = [ours[2] + ours[3]]
                if len(theirs) == 4: theirs[2:4] = [(theirs[2][0] + theirs[3][0], theirs[2][1] + theirs[3][1])]
            if key == (15, 7): theirs[:1] = [(theirs[0][0], w) for w in ours[:2]] # law ma: two of ours, one of theirs
            if len(ours) != len(theirs) or any(bones(x) != bones(w) for x, (_, w) in zip(ours, theirs)): sys.exit(f'{key}: our text and the shared words differ: {ours} {theirs}')
            places.append((key, [n for n, _ in theirs]))
    done = {}
    for name, (font, older) in ALL.items():
        d = load(get(WS + f'mushaf/{name}.json', RAW / f'ws/{name}.json'))
        text, stops = dressed(d), ends(d)
        rows = lay(name, places, list(zip(numbers(d), text)), stops)
        if save(name, rows, get(WS + f'fonts/{font}.ttf', RAW / f'ws/{font}.ttf')) != d['counting']['ayah_count']: sys.exit(f'{name}: an ayah number was lost')
        # The Complex's older package must have the same ayahs with the same letters.
        own, cur, surah = [], [], 0
        for i, w in enumerate(d['words']):
            while surah < 114 and i >= d['surah_starts'][surah]: surah += 1
            cur.append(w)
            if i in stops: own.append((surah, stops[i], bones(''.join(cur)))); cur = []
            elif not d['counting']['basmalah_counted'] and i == 3: cur = []
        file = {'qalun': 'qaloon', 'duri': 'doori', 'susi': 'soosi', 'shubah': 'shouba'}.get(name, name)
        old = [(s, a, bones(''.join(w))) for s, a, w in words_kf(get(KF + older, RAW / f'riwayat/{file}.json'))]
        a, b = {x[:2]: x[2] for x in own}, {x[:2]: x[2] for x in old}
        other = {q for q in set(a) | set(b) if a.get(q) != b.get(q)}
        # Known: a small nun written as a letter (12:110, 21:87); as-Susi's 2026 release stops at 67:9 and one word later at 71:26.
        known = {'warsh': {(12, 110), (21, 87)}, 'qalun': {(12, 110), (21, 87)}, 'susi': {(67, n) for n in range(9, 32)} | {(71, 26), (71, 27)}}.get(name, set())
        if other - known: sys.exit(f'{name}: the older package differs at {sorted(other - known)[:9]}')
        for s in (67, 71):
            if ''.join(x[2] for x in own if x[0] == s) != ''.join(x[2] for x in old if x[0] == s): sys.exit(f'{name}: surah {s} differs')
        done[name] = (d, numbers(d), stops)
    # Qunbul: word by word beside al-Bazzi.
    d, num, stops = done['bazzi']
    mine = words_kf(get(KF + 'qumbul/data/QumbulData_v07.json', RAW / 'riwayat/qumbul.json'))
    tokens, ts, first, odd = [], {}, 0, []
    for (s, a, w), last in zip(mine, sorted(stops)):
        there = list(range(first, last + 1)); first = last + 1
        if stops[last] != a: sys.exit(f'qunbul {s}:{a}: other ayah count than al-Bazzi')
        if len(w) == len(there):
            groups = [num[i] for i in there]
            odd += [(s, a, x, d['words'][i]) for x, i in zip(w, there) if bones(x) != bones(d['words'][i])]
        else: # a word written as one here and as two there: the letters tell which
            groups, i, k = [], 0, 0
            while k < len(w):
                x, g = bones(w[k]), list(num[there[i]]); y = bones(d['words'][there[i]])
                while len(y) < len(x): i += 1; y += bones(d['words'][there[i]]); g += num[there[i]]
                groups.append(g)
                while len(x) < len(y): k += 1; x += bones(w[k]); groups.append(list(g))
                if x != y: sys.exit(f'qunbul {s}:{a}: {w[k]} is not {d["words"][there[i]]}')
                i += 1; k += 1
            if i != len(there): sys.exit(f'qunbul {s}:{a}: words left over')
        tokens += list(zip(groups, w)); ts[len(tokens) - 1] = a
    # The two places where he reads another word than al-Bazzi (nun for ya, ya for ta).
    if [x[:2] for x in odd] != [(30, 40), (46, 11)]: sys.exit(f'qunbul: other words than expected {odd}')
    save('qunbul', lay('qunbul', places, tokens, ts), get(KF + 'qumbul/font/qumbul.7.ttf', RAW / 'riwayat/qumbul.ttf'))


if __name__ == '__main__': main()
