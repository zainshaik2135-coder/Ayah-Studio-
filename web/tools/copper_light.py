"""Ayah Copper: a light cut with small capitals, made from Copperplate CC Bold (SIL OFL 1.1, The Cowboy Collective).
Every outline is drawn in by the same amount and brought back to its height. For devices without Copperplate Gothic Light.
    python web/tools/copper_light.py            # AssetSources/fonts/copper/CopperplateCC-Bold.ttf -> AyahCopper-Light.ttf
"""
from pathlib import Path
import pathops
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
HERE = Path(__file__).resolve().parents[2] / 'AssetSources/fonts/copper'
f = TTFont(HERE / 'CopperplateCC-Bold.ttf'); gs, cmap = f.getGlyphSet(), f.getBestCmap(); cap = f['glyf'][cmap[ord('H')]].yMax
small = {n for c, n in cmap.items() if chr(c).islower()} - {n for c, n in cmap.items() if not chr(c).islower()}
marks = {cmap[ord(c)] for c in '.,;:\u2018\u2019\u201c\u201d\'"' if ord(c) in cmap}; new = {}
for name in f.getGlyphOrder():
    k = .83 if name in small else 1; thin = 38 * k ** .55 / k   # small capitals keep nearly the weight of the large ones
    if name in marks: thin = 14
    pen = DecomposingRecordingPen(gs); gs[name].draw(pen); p = pathops.Path(); pen.replay(p.getPen(glyphSet=None)); p.simplify(fix_winding=True)
    edge = pathops.Path(p); edge.stroke(thin * 2, pathops.LineCap.BUTT_CAP, pathops.LineJoin.MITER_JOIN, 4)
    q = pathops.op(p, edge, pathops.PathOp.DIFFERENCE) if list(p.segments) else p
    if list(p.segments) and not list(q.segments): q = p                # a hairline: leave it
    s = cap / (cap - 2 * thin) * k; g = TTGlyphPen(None); wide = f['hmtx'][name][0]
    q.draw(TransformPen(Cu2QuPen(g, 1, reverse_direction=False), (s, 0, 0, s, wide * k / 2 - wide / 2 * s, -thin * s)))
    new[name] = (g.glyph(), round(wide * (.68 if name == cmap[32] else k)))
for n, (g, w) in new.items(): f['glyf'][n] = g; g.recalcBounds(f['glyf']); f['hmtx'][n] = (w, getattr(g, 'xMin', 0) or 0)
for t in ('fpgm', 'prep', 'cvt ', 'gasp', 'GPOS', 'kern', 'DSIG'): 
    if t in f: del f[t]
for r in f['name'].names:
    if r.nameID in (1, 3, 4, 16): r.string = 'Ayah Copper Light'
    if r.nameID == 6: r.string = 'AyahCopper-Light'
    if r.nameID in (2, 17): r.string = 'Regular'
f['OS/2'].usWeightClass = 300; f.save(HERE / 'AyahCopper-Light.ttf'); print('AyahCopper-Light.ttf', len(new), 'glyphs')
