"""
Builds the extra Quran caption scripts (dev-time only; the app never goes online).

  python Tools/build-quran-scripts.py

Outputs (Assets/AyahStudio/Quran/Resources):
  scripts/qpc-v1.json, scripts/qpc-v2.json   per-word page glyphs + page numbers, ayah-end glyph
  scripts/indopak.json                       per-word IndoPak text, ayah-end token
  fonts/qpc-v1/p{n}.ttf, fonts/qpc-v2/p{n}.ttf  QUL page fonts, hinting stripped (outlines untouched)
  fonts/IndoPakNastaleeq.ttf                 QUL IndoPak Nastaleeq (Hanafi, waqf lazim) font

Sources:
  QPC V1/V2 glyph codes + 15-line page maps: AssetSources/*.zip (QUL)
  QPC page fonts: AssetSources/Quran/downloads/page-fonts-v1|v2 (QUL static CDN)
  IndoPak words: api.quran.com v4 (cached in AssetSources/indopak-quran-com.json)
  IndoPak font: static-cdn.tarteel.ai/qul/fonts/nastaleeq/Hanafi/normal-v4.2.2/with-waqf-lazmi/font.ttf

Every script must have EXACTLY the verified dataset's word count for every ayah (same canonical
word positions as Hafs), plus one ayah-end marker. Any mismatch aborts: nothing is guessed.
"""
import json, os, sqlite3, sys, tempfile, time, urllib.request, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'AssetSources')
DL = os.path.join(SRC, 'Quran', 'downloads')
OUT = os.path.join(ROOT, 'Assets', 'AyahStudio', 'Quran', 'Resources')
HAFS = os.path.join(OUT, 'quran-uthmani.json')
INDOPAK_CACHE = os.path.join(SRC, 'indopak-quran-com.json')
INDOPAK_FONT = 'https://static-cdn.tarteel.ai/qul/fonts/nastaleeq/Hanafi/normal-v4.2.2/with-waqf-lazmi/font.ttf'


def fail(msg):
    print('ABORT: ' + msg)
    sys.exit(1)


def hafs_counts():
    data = json.load(open(HAFS, encoding='utf-8'))
    counts = {}
    for s in data['surahs']:
        for a in s['ayahs']:
            counts[(s['number'], a['ayah'])] = a['wordCount']
    if len(counts) != 6236:
        fail('verified dataset does not have 6236 ayahs')
    return counts


def read_zip(name):
    zf = zipfile.ZipFile(os.path.join(SRC, name))
    return zf.read(zf.infolist()[0].filename)


def page_map(db_zip):
    path = os.path.join(tempfile.gettempdir(), 'ayah-' + db_zip.replace('.zip', ''))
    open(path, 'wb').write(read_zip(db_zip))
    con = sqlite3.connect(path)
    pages = {}
    for page, first, last in con.execute(
            "select page_number, first_word_id, last_word_id from pages where line_type='ayah'"):
        if first == '' or last == '':
            continue
        for wid in range(int(first), int(last) + 1):
            pages[wid] = page
    con.close()
    return pages


def build_glyph_script(name, glyph_zip, db_zip, counts):
    words = json.loads(read_zip(glyph_zip))
    pages = page_map(db_zip)
    by_ayah = {}
    for w in words.values():
        key = (int(w['surah']), int(w['ayah']))
        by_ayah.setdefault(key, []).append((int(w['word']), w['id'], w['text']))
    ayahs = []
    for key in sorted(counts):
        lst = sorted(by_ayah.get(key, []))
        if len(lst) != counts[key] + 1:
            fail(f'{name} {key}: {len(lst)} glyphs, expected {counts[key]} words + 1 marker')
        for i, (pos, _, _) in enumerate(lst):
            if pos != i + 1:
                fail(f'{name} {key}: word numbering broken')
        missing = [wid for _, wid, _ in lst if wid not in pages]
        if missing:
            fail(f'{name} {key}: no page for word ids {missing[:3]}')
        ayahs.append({
            's': key[0], 'a': key[1],
            'w': [t for _, _, t in lst[:-1]],
            'p': [pages[wid] for _, wid, _ in lst[:-1]],
            'm': lst[-1][2], 'mp': pages[lst[-1][1]],
        })
    return {'script': name, 'ayahs': ayahs}


def fetch_indopak():
    if os.path.exists(INDOPAK_CACHE):
        return json.load(open(INDOPAK_CACHE, encoding='utf-8'))
    out = {}
    for chapter in range(1, 115):
        page = 1
        while True:
            url = (f'https://api.quran.com/api/v4/verses/by_chapter/{chapter}?words=true'
                   f'&word_fields=text_indopak&per_page=50&page={page}')
            req = urllib.request.Request(url, headers={'User-Agent': 'quran-caption-dataset-builder'})
            data = json.loads(urllib.request.urlopen(req, timeout=60).read())
            for v in data['verses']:
                out[v['verse_key']] = [[w['position'], w['char_type_name'], w.get('text_indopak')] for w in v['words']]
            nxt = data['pagination'].get('next_page')
            if not nxt:
                break
            page = nxt
            time.sleep(0.15)
        print(f'  indopak chapter {chapter} done')
    json.dump(out, open(INDOPAK_CACHE, 'w', encoding='utf-8'), ensure_ascii=False)
    return out


def has_letter(part):
    # A real word has Arabic letters; waqf/pause signs (incl. the font's private-use marks) do not.
    return any(0x0620 <= ord(ch) <= 0x064A or 0x066E <= ord(ch) <= 0x06D3 or 0x06FA <= ord(ch) <= 0x06FF
               for ch in part)


SKELETON = {'ٱ': 'ا', 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ى': 'ي', 'ی': 'ي', 'ۀ': 'ه', 'ة': 'ه', 'ک': 'ك', 'ئ': 'ي', 'ؤ': 'و'}


def skeleton(text):
    out = []
    for ch in text:
        ch = SKELETON.get(ch, ch)
        # Consonants only: scripts differ in written long vowels (alef vs dagger alef, waw, ya).
        if (0x0621 <= ord(ch) <= 0x064A or ch in 'ٹپچڈڑژکگںھہیے') and ch not in 'اويـ':
            out.append(ch)
    return ''.join(out)


def align_by_letters(tokens, words, key):
    # Each token covers the consecutive canonical words whose letters spell it. Never guesses:
    # any token that cannot be spelt exactly by whole words aborts the build.
    cover, j = [], 0
    for tok in tokens:
        target, acc, n = skeleton(tok), '', 0
        while j < len(words) and len(acc) < len(target):
            acc += skeleton(words[j]); j += 1; n += 1
        if acc != target or n == 0:
            fail(f'indopak {key}: token {tok!r} does not match canonical words')
        cover.append(n)
    if j != len(words):
        fail(f'indopak {key}: tokens cover {j} of {len(words)} words')
    return cover


INVISIBLE = dict.fromkeys(map(ord, '​‌‍‎‏﻿'), None)
WIDE_SPACES = dict.fromkeys(map(ord, '             '), ' ')


def clean_indopak(token):
    # quran.com tokens carry zero-width chars, RLMs and EN/EM spaces (no glyph in the font: they
    # fall back to wide spaces) and put a space before waqf signs. Signs attach to their word;
    # a genuine space between two letter parts ("وَ يُقِيۡمُوۡنَ") stays as one plain space.
    parts = token.translate(INVISIBLE).translate(WIDE_SPACES).split()
    out = []
    for part in parts:
        if out and not has_letter(part):
            out[-1] += part
        else:
            out.append(part)
    return ' '.join(out)


NON_JOINING = set('اأإآٱدذرزژڈڑوؤۏۄۅۆۇۈۉۊۋةۀ')


def join_single_word(token):
    # A token that is ONE canonical word but was split after a letter that never joins left
    # ("ذٰ لِكُمۡ", "وَ يُقِيۡمُوۡنَ") is printed as one word: drop that space. Spaces after a joining
    # letter, or before/after a sign, are kept.
    parts = token.split(' ')
    out = parts[0]
    for part in parts[1:]:
        letters = [ch for ch in out if has_letter(ch) and ch != 'ٰ']  # superscript alef is a mark
        if letters and letters[-1] in NON_JOINING and has_letter(part[:1] or ' '):
            out += part
        else:
            out += ' ' + part
    return out


def build_indopak(counts):
    raw = fetch_indopak()
    hafs_words = {}
    for s in json.load(open(HAFS, encoding='utf-8'))['surahs']:
        for a in s['ayahs']:
            hafs_words[(s['number'], a['ayah'])] = a['text'].split()
    ayahs = []
    for key in sorted(counts):
        words = raw.get(f'{key[0]}:{key[1]}')
        if words is None:
            fail(f'indopak {key}: missing')
        text = [[w[0], w[1], clean_indopak(w[2] or '')] for w in words if w[1] == 'word']
        ends = [[w[0], w[1], clean_indopak(w[2] or '')] for w in words if w[1] == 'end']
        if any(not w[2] for w in text):
            fail(f'indopak {key}: empty word')
        # A few IndoPak tokens join two canonical words with a space ("بَعۡدَ مَا"): such a
        # token covers both. The covered total must equal the verified word count exactly.
        if len(text) == counts[key]:
            cover = [1] * len(text)
        else:
            cover = align_by_letters([w[2] for w in text], hafs_words[key], key)
        if sum(cover) != counts[key] or len(ends) != 1:
            fail(f'indopak {key}: covers {sum(cover)} words / {len(ends)} markers, expected {counts[key]} / 1')
        tokens = [join_single_word(w[2]) if n == 1 else w[2] for w, n in zip(text, cover)]
        ayahs.append({'s': key[0], 'a': key[1], 'w': tokens, 'p': [], 'c': cover,
                      'm': ends[0][2] or '', 'mp': 0})
    return {'script': 'indopak', 'ayahs': ayahs}


def strip_fonts(src_dir, dst_dir):
    from fontTools.ttLib import TTFont
    from fontTools import subset
    os.makedirs(dst_dir, exist_ok=True)
    for n in range(1, 605):
        src = os.path.join(src_dir, f'p{n}.ttf')
        dst = os.path.join(dst_dir, f'p{n}.ttf')
        if not os.path.exists(src):
            fail('missing page font ' + src)
        if os.path.exists(dst):
            continue
        opts = subset.Options()
        opts.hinting = False
        opts.layout_features = ['*']
        opts.name_IDs = ['*']
        opts.notdef_outline = True
        opts.glyph_names = False
        font = TTFont(src)
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=font.getBestCmap().keys())
        sub.subset(font)
        font.save(dst)
    print('  fonts ->', dst_dir)


def main():
    counts = hafs_counts()
    os.makedirs(os.path.join(OUT, 'scripts'), exist_ok=True)
    for name, gz, db in [('qpc-v1', 'qpc-v1-glyph-codes-wbw.json.zip', 'qpc-v1-15-lines.db.zip'),
                         ('qpc-v2', 'qpc-v2.json.zip', 'qpc-v2-15-lines.db.zip')]:
        data = build_glyph_script(name, gz, db, counts)
        json.dump(data, open(os.path.join(OUT, 'scripts', name + '.json'), 'w', encoding='utf-8'),
                  ensure_ascii=False, separators=(',', ':'))
        print(f'{name}: {len(data["ayahs"])} ayahs')
    data = build_indopak(counts)
    json.dump(data, open(os.path.join(OUT, 'scripts', 'indopak.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(f'indopak: {len(data["ayahs"])} ayahs')

    strip_fonts(os.path.join(DL, 'page-fonts-v1'), os.path.join(ROOT, 'AssetSources', 'page-fonts', 'qpc-v1'))
    strip_fonts(os.path.join(DL, 'page-fonts-v2'), os.path.join(ROOT, 'AssetSources', 'page-fonts', 'qpc-v2'))
    indopak_dst = os.path.join(OUT, 'fonts', 'IndoPakNastaleeq.ttf')
    if not os.path.exists(indopak_dst):
        local = os.path.join(DL, 'indopak', 'IndoPakNastaleeq-Hanafi-v4.2.2.ttf')
        os.makedirs(os.path.dirname(local), exist_ok=True)
        if not os.path.exists(local):
            req = urllib.request.Request(INDOPAK_FONT, headers={'User-Agent': 'curl/8.0'})
            open(local, 'wb').write(urllib.request.urlopen(req, timeout=60).read())
        open(indopak_dst, 'wb').write(open(local, 'rb').read())
    print('done')


if __name__ == '__main__':
    main()
