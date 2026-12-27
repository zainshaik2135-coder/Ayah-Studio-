# The ornate brackets of the Ayah number and Ayah brackets sections, brought into one small font of one size.
#   python web/tools/brackets.py <QPC2BSML.ttf> <Scheherazade.ttf>
# Every pair: U+E000 + 2n = the left one "(", U+E001 + 2n = the right one ")". Upright box: 1000 units high, middle at 350.
# Sources: AssetSources/fonts/brackets/README.md (three OFL fonts; nine pairs of the King Fahd Complex's QCF2BSML, NOT cleared, like the page fonts).
import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
ROOT = Path(__file__).resolve().parents[2]
TR = ROOT / 'Assets/AyahStudio/Quran/Resources/fonts/translation'
bsml, sil = sys.argv[1:3]
PAIRS = [(TR / 'urdu-Regular.ttf', '\ufd3e\ufd3f'), (sil, '\ufd3e\ufd3f'), (TR / 'arabic-Regular.ttf', '\ufd3e\ufd3f')] + [(bsml, p) for p in ('LM', 'NO', 'PQ', 'RS', 'TU', 'VW', 'XY', 'Z:', '()')]
glyphs, widths, cmap, order = {'.notdef': TTGlyphPen(None).glyph()}, {'.notdef': (500, 0)}, {}, ['.notdef']
for n, (path, pair) in enumerate(PAIRS):
    f = TTFont(path); s = f.getGlyphSet(); c = f.getBestCmap()
    for side, ch in enumerate(pair):
        name = f'b{n}{"lr"[side]}'; g = s[c[ord(ch)]]; b = BoundsPen(s); g.draw(b); x0, y0, x1, y1 = b.bounds; k = 1000 / (y1 - y0)
        rec = DecomposingRecordingPen(s); g.draw(rec)
        pen = TTGlyphPen(None); rec.replay(TransformPen(Cu2QuPen(pen, 0.8), (k, 0, 0, k, 20 - x0 * k, -150 - y0 * k)))
        glyphs[name] = pen.glyph(); widths[name] = (round((x1 - x0) * k) + 40, 20); order.append(name); cmap[0xE000 + n * 2 + side] = name
        print(name, Path(path).name, repr(ch), round((x1 - x0) * k))
fb = FontBuilder(1000, isTTF=True); fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs); fb.setupHorizontalMetrics(widths); fb.setupHorizontalHeader(ascent=850, descent=-150); fb.setupNameTable({'familyName': 'Ayah Brackets', 'styleName': 'Regular'}); fb.setupOS2(sTypoAscender=850, sTypoDescender=-150, usWinAscent=850, usWinDescent=150); fb.setupPost()
out = ROOT / 'AssetSources/fonts/brackets/ayah-brackets.ttf'; out.parent.mkdir(parents=True, exist_ok=True); fb.save(out); print(out.stat().st_size)
