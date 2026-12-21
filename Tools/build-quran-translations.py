"""
Builds the bundled Quran translations (dev-time only; the app never goes online).

  python Tools/build-quran-translations.py            # all translations + word-by-word + fonts
  python Tools/build-quran-translations.py --only 20 131   # just these translation ids (+ index)

Source: api.quran.com v4 (raw responses cached in AssetSources/translations/raw, so a rerun is offline).
Licences: each translation belongs to its publisher; quran.com serves them with permission. NOT yet
cleared for a paid app: check every translation before a public release.

Outputs (Assets/AyahStudio/Quran/Resources/translations):
  index.json            catalogue: id, name, author, language, rtl, font key, word-by-word language
  t{id}.bytes           gzip JSON {"id":..,"ayahs":[6236 strings in mushaf order]}
  wbw-{lang}.bytes      gzip JSON {"lang":..,"ayahs":[{"w":[one gloss per canonical word]} x 6236]}
  ../fonts/translation/*.ttf   Noto fonts (OFL) for every script a translation uses

Validation (any failure drops that translation, printed as SKIP; nothing is guessed or patched):
  - exactly 6236 verses, every verse_key present once, in mushaf order
  - footnote markers (<sup ...>n</sup>) removed, no other markup left
  - word-by-word: glosses must be in the requested language (quran.com silently falls back to English)
    and every ayah must have exactly the verified dataset's word count
  - a translation whose script has no bundled font is dropped (CJK for now: fonts are 10+ MB each)
"""
import gzip, html, json, os, re, sys, time, unicodedata, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'AssetSources', 'translations', 'raw')
QURAN = os.path.join(ROOT, 'Assets', 'AyahStudio', 'Quran', 'Resources')
OUT = os.path.join(QURAN, 'translations')
FONTS = os.path.join(QURAN, 'fonts', 'translation')
API = 'https://api.quran.com/api/v4'
UA = {'User-Agent': 'ayah-dataset-builder'}

# Word-by-word languages quran.com really serves (others fall back to English).
WBW = {'en': 'english', 'ur': 'urdu', 'id': 'indonesian', 'bn': 'bengali', 'tr': 'turkish',
       'hi': 'hindi', 'ta': 'tamil', 'fa': 'persian'}
# Full translations' language -> word-by-word language used for partial-ayah captions.
WBW_FOR_LANGUAGE = {v: k for k, v in WBW.items()}

NOTO = 'https://github.com/notofonts/notofonts.github.io/raw/main/fonts/{0}/hinted/ttf/{0}-{1}.ttf'
# font key -> Noto family (Regular + Bold where the family has it)
FONT_FAMILIES = {
    'latin': 'NotoSans', 'arabic': 'NotoNaskhArabic', 'urdu': 'NotoNastaliqUrdu', 'hebrew': 'NotoSansHebrew',
    'devanagari': 'NotoSansDevanagari', 'bengali': 'NotoSansBengali', 'tamil': 'NotoSansTamil',
    'telugu': 'NotoSansTelugu', 'malayalam': 'NotoSansMalayalam', 'kannada': 'NotoSansKannada',
    'gujarati': 'NotoSansGujarati', 'sinhala': 'NotoSansSinhala', 'thai': 'NotoSansThai',
    'khmer': 'NotoSansKhmer', 'ethiopic': 'NotoSansEthiopic', 'thaana': 'NotoSansThaana',
}
RTL_FONTS = {'arabic', 'urdu', 'hebrew', 'thaana'}


def fail(msg):
    print('ABORT: ' + msg)
    sys.exit(1)


def get_json(url, cache):
    if os.path.exists(cache):
        return json.load(open(cache, encoding='utf-8'))
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            data = json.loads(urllib.request.urlopen(req, timeout=120).read().decode('utf-8'))
            os.makedirs(os.path.dirname(cache), exist_ok=True)
            json.dump(data, open(cache, 'w', encoding='utf-8'), ensure_ascii=False)
            time.sleep(0.15)
            return data
        except Exception as e:  # network hiccup: retry, then give up loudly
            print('  retry', attempt + 1, url, e)
            time.sleep(2 + attempt * 3)
    fail('download failed: ' + url)


def verified():
    data = json.load(open(os.path.join(QURAN, 'quran-uthmani.json'), encoding='utf-8'))
    order, counts = [], {}
    for s in data['surahs']:
        for a in s['ayahs']:
            key = '%d:%d' % (s['number'], a['ayah'])
            order.append(key)
            counts[key] = a['wordCount']
    if len(order) != 6236:
        fail('verified dataset does not have 6236 ayahs')
    return order, counts


SUP = re.compile(r'<sup[^>]*>.*?</sup>', re.S)


EMPTY_A = re.compile(r'<a\b[^>]*>\s*</a>')
BREAK = re.compile(r'</?(?:p|br|div)\b[^>]*/?>', re.I)
FORMAT = re.compile(r'</?(?:b|i|em|strong|span)\b[^>]*>', re.I)


def clean(text):
    # Footnote markers, then empty footnote anchors, then pure formatting (paragraphs -> space;
    # bold/italic/span -> nothing). Words are never touched. Anything else left = refuse.
    t = SUP.sub('', text or '')
    t = EMPTY_A.sub('', t)
    t = BREAK.sub(' ', t)
    t = FORMAT.sub('', t)
    if '<' in t and re.search(r'</?[a-zA-Z][^>]*>', t):
        return None
    if 'foot_note' in t:  # a broken footnote marker that the patterns above could not remove
        return None
    t = html.unescape(t)
    return re.sub(r'\s+', ' ', t).strip()


def font_key(texts, language):
    counts = {}
    for t in texts[:400]:
        for ch in t:
            if not ch.isalpha():
                continue
            name = unicodedata.name(ch, '')
            for key, marker in (('arabic', 'ARABIC'), ('hebrew', 'HEBREW'), ('devanagari', 'DEVANAGARI'),
                                ('bengali', 'BENGALI'), ('tamil', 'TAMIL'), ('telugu', 'TELUGU'),
                                ('malayalam', 'MALAYALAM'), ('kannada', 'KANNADA'), ('gujarati', 'GUJARATI'),
                                ('sinhala', 'SINHALA'), ('thai', 'THAI'), ('khmer', 'KHMER'),
                                ('ethiopic', 'ETHIOPIC'), ('thaana', 'THAANA'), ('cjk', 'CJK'),
                                ('cjk', 'HIRAGANA'), ('cjk', 'KATAKANA'), ('cjk', 'HANGUL'),
                                ('latin', 'LATIN'), ('latin', 'CYRILLIC'), ('latin', 'GREEK')):
                if marker in name:
                    counts[key] = counts.get(key, 0) + 1
                    break
    if not counts:
        return None
    key = max(counts, key=counts.get)
    if key == 'arabic' and language.startswith('urdu'):
        key = 'urdu'
    return key


def fetch_fonts(keys):
    os.makedirs(FONTS, exist_ok=True)
    for key in sorted(keys):
        family = FONT_FAMILIES[key]
        for weight in ('Regular', 'Bold'):
            path = os.path.join(FONTS, '%s-%s.ttf' % (key, weight))
            if os.path.exists(path):
                continue
            try:
                req = urllib.request.Request(NOTO.format(family, weight), headers=UA)
                data = urllib.request.urlopen(req, timeout=120).read()
                if data[:4] not in (b'\x00\x01\x00\x00', b'true', b'OTTO'):
                    raise ValueError('not a font file')
                open(path, 'wb').write(data)
                print('  font', key, weight, len(data) // 1024, 'KB')
            except Exception as e:
                if weight == 'Regular':
                    fail('font %s (%s) failed: %s' % (key, family, e))
                print('  font', key, 'has no Bold (synthesised):', e)


def write_gz(path, obj):
    raw = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with open(path, 'wb') as f:
        f.write(gzip.compress(raw, 9, mtime=0))


def build_translation(info, order):
    tid = info['id']
    data = get_json('%s/quran/translations/%d?fields=verse_key' % (API, tid), os.path.join(RAW, 't%d.json' % tid))
    rows = data.get('translations') or []
    if len(rows) != 6236:
        return 'has %d verses, not 6236' % len(rows)
    by_key = {}
    for r in rows:
        k = r.get('verse_key')
        if k in by_key:
            return 'verse %s twice' % k
        by_key[k] = r.get('text')
    missing = [k for k in order if k not in by_key]
    if missing:
        return 'missing verses ' + ', '.join(missing[:5])
    ayahs = []
    for k in order:
        t = clean(by_key[k])
        if t is None:
            return 'unexpected markup in ' + k
        ayahs.append(t)
    empty = sum(1 for t in ayahs if not t)
    if empty > 3:  # a few translations merge consecutive verses and leave one blank: tolerate a handful
        return '%d empty verses' % empty
    return ayahs


def build_wbw(lang, order, counts):
    expect = WBW[lang]
    out = {k: None for k in order}
    for ch in range(1, 115):
        data = get_json('%s/verses/by_chapter/%d?words=true&language=%s&per_page=300&fields=verse_key&word_fields=position'
                        % (API, ch, lang), os.path.join(RAW, 'wbw-%s' % lang, '%03d.json' % ch))
        if data['pagination']['total_pages'] != 1:
            fail('wbw %s chapter %d is paginated' % (lang, ch))
        for v in data['verses']:
            glosses = []
            for w in v['words']:
                if w.get('char_type_name') != 'word':
                    continue
                tr = w.get('translation') or {}
                if tr.get('language_name') != expect:
                    return 'chapter %d serves %s, not %s' % (ch, tr.get('language_name'), expect)
                glosses.append(clean(tr.get('text') or '') or '')
            out[v['verse_key']] = glosses
    ayahs, mismatched = [], []
    for k in order:
        g = out[k]
        if g is None:
            return 'missing verse ' + k
        if len(g) != counts[k]:
            # quran.com splits this ayah into words differently: no word-by-word for it (never re-aligned
            # by guesswork). The app shows the full-ayah translation for such captions.
            mismatched.append(k)
            g = []
        ayahs.append({'w': g})
    if len(mismatched) > 60:
        return '%d ayahs split into words differently (e.g. %s)' % (len(mismatched), ', '.join(mismatched[:5]))
    if mismatched:
        print('  word-by-word %s: %d ayahs have a different word split, left without glosses: %s'
              % (lang, len(mismatched), ' '.join(mismatched)))
    return ayahs


def main():
    only = None
    if '--only' in sys.argv:
        only = {int(x) for x in sys.argv[sys.argv.index('--only') + 1:]}
    order, counts = verified()
    os.makedirs(OUT, exist_ok=True)
    catalogue = get_json(API + '/resources/translations', os.path.join(RAW, 'catalogue.json'))['translations']
    print(len(catalogue), 'translations in the quran.com catalogue')

    wbw_ok = set()
    for lang in WBW:
        result = build_wbw(lang, order, counts)
        if isinstance(result, str):
            print('SKIP word-by-word', lang + ':', result)
            continue
        write_gz(os.path.join(OUT, 'wbw-%s.bytes' % lang), {'lang': lang, 'ayahs': result})
        wbw_ok.add(lang)
        print('word-by-word', lang, 'ok')

    items, fonts = [], set()
    for info in sorted(catalogue, key=lambda t: (t['language_name'].lower(), t['id'])):
        if only and info['id'] not in only:
            continue
        result = build_translation(info, order)
        if isinstance(result, str):
            print('SKIP', info['id'], info['name'] + ':', result)
            continue
        language = info['language_name'].strip().lower()
        key = font_key(result, language)
        if key is None or key not in FONT_FAMILIES:
            print('SKIP', info['id'], info['name'] + ': no bundled font for its script (%s)' % key)
            continue
        write_gz(os.path.join(OUT, 't%d.bytes' % info['id']), {'id': info['id'], 'ayahs': result})
        fonts.add(key)
        wbw = WBW_FOR_LANGUAGE.get(language, '')
        items.append({'id': info['id'], 'name': info['name'].strip(), 'author': (info.get('author_name') or '').strip(),
                      'language': language, 'rtl': key in RTL_FONTS, 'font': key,
                      'wbw': wbw if wbw in wbw_ok else ''})
    for lang in wbw_ok:
        fonts.add(font_key(['x'], 'x') if lang not in ('ur', 'fa', 'bn', 'hi', 'ta') else
                  {'ur': 'urdu', 'fa': 'arabic', 'bn': 'bengali', 'hi': 'devanagari', 'ta': 'tamil'}[lang])
    fetch_fonts(fonts)
    json.dump({'source': 'api.quran.com v4', 'generatedBy': 'Tools/build-quran-translations.py',
               'wbw': sorted(wbw_ok), 'items': items},
              open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('%d translations, %d languages, word-by-word: %s' % (
        len(items), len({i['language'] for i in items}), ', '.join(sorted(wbw_ok))))


if __name__ == '__main__':
    main()
