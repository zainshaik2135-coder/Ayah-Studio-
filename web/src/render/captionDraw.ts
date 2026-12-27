// Lays out and draws one caption (Arabic and translation) and the project's elements on 2D canvases. The ONE path for
// preview and export: everything is a part of the canvas size, so both show the same picture. Rules from the app's
// CaptionOverlay, WordLooks and ElementsView.
import { onWall, paperOf, wallAxis, wallRadius, type Curve, type Paper } from '../rules/curve.ts';
import { CapKind, type Caption, type Placement, type ProjectDocument, type ProjectElement } from '../model/document.ts';
import { effectivePlacement, timed, wordCount, wordEdges, wordEnds } from '../rules/captions.ts';
import { FOLLOW_MOVE, filmOf, lookAt, planOf, type Film, type Look, type Plan } from '../rules/follow.ts';
import { ALIGN, AY_PLACE, AY_WHEN, BASMALA, BRACKETS, CAPS, NUM_PLACE, POSITION, SIGN, ayahNumber, fontKey, look, resolveStyle, trNumber, type Values } from '../rules/style.ts';
import { isMoved, placeOf, thingPose } from '../rules/moves.ts';
import { projectEnd } from '../rules/timeline.ts';
import { ELEMENT_LABEL, elementShows, surahOf, wordLang } from '../rules/effects.ts';
import { WAVE, edges, wayOf, type Edge, type Said } from '../rules/wave.ts';
import { light, shade } from './waveDraw.ts';
import { Motions, tokens, translationStarts, wordsOfTokens, type Motion, type Pose, type Side } from '../rules/motion.ts';
import { BRACKET_FONT, COMMON, NUMBERS, fontReady, fonts, gapEm, nameFont, nameText, quran, scriptOf, translationFont, type Run } from '../quran/quran.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface Rect { x: number; y: number; w: number; h: number }
interface Piece { text: string; font: string; size: number; x: number; y: number; w: number; h: number; base: number; gapL: number; gapR: number; line: number; colour: string; marker: boolean; /** Where the letters begin (brackets come before them). */ tx: number; orns: Orn[]; alpha: number }
/** A bracket: its glyph, size, left edge and base line in the block. */
interface Orn { text: string; size: number; x: number; base: number }
/** The brackets of an item: pair, size and space (px at full size), up (px). */
interface Wrap { left: string; right: string; size: number; gap: number; up: number; /** Middle over the base line. */ mid: number }
interface Block { /** Everything it draws, with what stands apart from it. */ reach: Rect; /** Brackets around all of it, and a number at a place of its own. */ sides: Orn[]; free: Piece | null; rect: Rect; pieces: Piece[]; size: number; opacity: number; style: Values; rtl: boolean; spacing: number }
export interface Layout { ar: Block; tr: Block | null; canvas: [number, number]; placement: Placement; starts: number[]; /** How each drawn word is said (Glow wave). */ said: Said[]; trStarts: number[]; motions: Motions; caption: Caption; /** The camera that follows the words; `says` = what the words of each stop mean. */ follow: Plan | null; says: (Block | null)[]; under: Under[]; /** The drawn words on the canvas. */ seen: { x: number; y: number; w: number; h: number }[] }

const probe = new OffscreenCanvas(8, 8).getContext('2d')!;
const SPACING = 'letterSpacing' in probe;
const fontOf = (family: string, px: number, italic = false): string => `${italic ? 'italic ' : ''}${px}px "${family}"`;
const segmenter = 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;

interface Item { text: string; font: string; size: number; gap: number; marker: boolean; glued: boolean; wrap?: Wrap; /** Begins a line of its own. */ alone?: boolean; up?: number; alpha?: number; colour?: string }
const pairOf = (name: string): [string, string] => { const n = Math.max(0, BRACKETS.indexOf(name as never)); return [String.fromCharCode(0xe000 + n * 2), String.fromCharCode(0xe001 + n * 2)]; };
function ornWidth(text: string, size: number): number { if (!text) return 0; if (SPACING) (probe as unknown as { letterSpacing: string }).letterSpacing = '0px'; probe.font = fontOf(BRACKET_FONT, size); return probe.measureText(text).width; }
/** Wraps items into lines inside `room`; the largest factor that keeps them within `limit` lines shrinks the text. */
function flow(items: Item[], room: number, limit: number, italic: boolean, spacing: number, lineSpacing: number, align: string, rtl: boolean, colour: (i: Item) => string): { pieces: Piece[]; height: number; fit: number } {
  const measure = (fit: number) => items.map(i => {
    probe.font = fontOf(i.font, i.size * fit, italic);
    if (SPACING) (probe as unknown as { letterSpacing: string }).letterSpacing = `${spacing * fit}px`;
    const m = probe.measureText(i.text), text = m.width + (SPACING ? 0 : spacing * fit * [...i.text].length), q = i.wrap, l = q ? ornWidth(q.left, q.size * fit) : 0, r = q ? ornWidth(q.right, q.size * fit) : 0;
    const lead = l ? l + q!.gap * fit : 0;
    return { l, lead, w: text + lead + (r ? r + q!.gap * fit : 0), up: m.fontBoundingBoxAscent, down: m.fontBoundingBoxDescent, gap: i.gap * fit };
  });
  const lines = (sizes: ReturnType<typeof measure>): number[][] => {
    const out: number[][] = [[]];
    let x = 0;
    sizes.forEach((s, k) => {
      const w = s.w + s.gap * 2;
      if (x > 0 && (items[k]!.alone || items[k - 1]?.alone)) { out.push([]); x = 0; }
      if (x > 0 && x + w > room + 0.5 && !(items[k]!.glued && x + s.w <= room)) { out.push([]); x = 0; }
      out[out.length - 1]!.push(k);
      x += w;
    });
    // An ayah number never stands alone on the last line: the word before it comes along.
    const end = out.at(-1)!, before = out.at(-2), k = end[0]!, full = (i: number) => sizes[i]!.w + sizes[i]!.gap * 2;
    if (before && before.length > 1 && end.length === 1 && items[k]!.marker && !items[k]!.alone && full(k) + full(before.at(-1)!) <= room) end.unshift(before.pop()!);
    return out;
  };
  let fit = 1, sizes = measure(1), rows = lines(sizes);
  if (limit > 0 && items.length && (rows.length > limit || sizes.some(s => s.w > room))) {
    let lo = 0.2, hi = 1;
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2, s = measure(mid); if (lines(s).length <= limit && !s.some(z => z.w > room + 0.5)) lo = mid; else hi = mid; }
    fit = lo; sizes = measure(fit); rows = lines(sizes);
  }
  const pieces: Piece[] = [];
  let y = 0;
  rows.forEach((row, line) => {
    if (!row.length) return;
    const heights = row.map(k => sizes[k]!.up + sizes[k]!.down + (lineSpacing - 1) * items[k]!.size * fit), h = Math.max(...heights), total = row.reduce((s, k) => s + sizes[k]!.w + sizes[k]!.gap * 2, 0);
    let x = align === ALIGN[1] ? room - total : align === ALIGN[2] ? 0 : (room - total) / 2;
    for (const k of rtl ? [...row].reverse() : row) {
      const s = sizes[k]!, i = items[k]!, own = s.up + s.down;
      const q = i.wrap, at = x + s.gap, py = y + (h - own) / 2 - (i.up ?? 0) * fit, z = q ? q.size * fit : 0, ob = py + s.up - (q ? (q.mid + q.up) * fit : 0) + z * 0.35, orns = q ? [...(q.left ? [{ text: q.left, size: z, x: at, base: ob }] : []), ...(q.right ? [{ text: q.right, size: z, x: at + s.w - ornWidth(q.right, z), base: ob }] : [])] : [];
      pieces[k] = { text: i.text, font: i.font, size: i.size * fit, x: at, tx: at + s.lead, orns, alpha: i.alpha ?? 1, y: py, w: s.w, h: own, base: s.up, gapL: s.gap, gapR: s.gap, line, colour: colour(i), marker: i.marker };
      x += s.w + s.gap * 2;
    }
    y += h;
  });
  return { pieces, height: y, fit };
}

export function layoutCaption(doc: ProjectDocument, c: Caption, W: number, H: number, placed?: Placement): Layout | null {
  if (c.kind === CapKind.Silence) return null;
  const script = scriptOf(doc.captionScript), p = { ...(placed ?? effectivePlacement(doc, c)) }, side = Math.min(W, H), u = H / 640;
  const ar = resolveStyle(doc, c, 'arabic'), tr = resolveStyle(doc, c, 'translation'), motions = new Motions(doc, c);
  let runs: Run[] = quran.runs(c, script);
  if (!runs.length) return null;
  const words = runs.filter(r => !r.marker).length;
  const size = side * 0.1 * p.scale * Math.min(1, Math.max(0.62, 1 - 0.035 * (runs.length - 5))) * (ar.num('size') / 100);
  const bismillah = c.kind === CapKind.Phrase && c.phraseKey === 'bismillah';
  if (bismillah && !c.phraseWords && ar.raw('basmalaStyle') === BASMALA[1] && fontReady(COMMON))
    runs = [{ text: '\uFDFD', font: COMMON, marker: false, basmala: true }];
  const numbered = (r: Run): Run[] => { const own = ayahNumber(ar.raw('ayahSign'), ar.raw('digits'), r.n ?? c.ayah); return own === null ? [r] : own && fontReady(NUMBERS) ? [{ text: own, font: NUMBERS, marker: true }] : []; };
  runs = runs.flatMap(r => (r.marker ? numbered(r) : [r]));

  const box = (s: Values, x: number, y: number) => { const b = s.on('textBox') ? s.num('textBoxPadding') * u : 0; return { x: x * u + b, y: y * u + b }; };
  const build = (items: Item[], s: Values, width: number, pad: { x: number; y: number }, rtl: boolean, spacing: number, base: number, more = 0): Block => {
    const colour = s.raw('color'), number = s.on('numberColorOn') ? s.raw('numberColor') : colour;
    const f = flow(items, Math.max(8, width - pad.x * 2), Number(s.raw('maxLines')) || 0, s.on('italic'), spacing, s.num('lineSpacing') / 100 + more, s.raw('lineAlign'), rtl, i => i.colour ?? (i.marker ? number : colour));
    for (const q of f.pieces) { q.x += pad.x; q.tx += pad.x; q.y += pad.y; for (const n of q.orns) { n.x += pad.x; n.base += pad.y; } }
    return { reach: { x: 0, y: 0, w: 0, h: 0 }, sides: [], free: null, rect: { x: 0, y: 0, w: width, h: f.height + pad.y * 2 }, pieces: f.pieces, size: base * f.fit, opacity: s.num('opacity') / 100, style: s, rtl, spacing: spacing * f.fit };
  };
  const gap = (size * gapEm(script) * 0.5 * ar.num('wordGap')) / 100;
  /** The number as an item: its size, brackets and place, for the Arabic and the translation alike. */
  const numberItem = (text: string, font: string, px: number, s: Values, space: number, framed: boolean): Item => {
    const z = (px * s.num('numSize')) / 100, [left, right] = pairOf(s.raw('numBracket')), wrap = framed && fontReady(BRACKET_FONT);
    probe.font = fontOf(font, z);
    const m = probe.measureText(text), mid = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, tall = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    return { text, font, size: z, gap: space + (px * s.num('numGap')) / 200, marker: true, glued: false, alone: s.raw('numPlace') === NUM_PLACE[1], up: (px * s.num('numRaise')) / 100, alpha: s.num('numOpacity') / 100,
      ...(wrap ? { wrap: { left, right, size: (Math.max(tall, z * 0.45) * 1.9 * s.num('numBracketSize')) / 100, gap: (z * s.num('numBracketGap')) / 100, up: 0, mid } } : {}) };
  };
  /** The number at a place of its own on the picture, as long as its ayah is recited. */
  const freely = (b: Block, i: Item, s: Values): void => {
    const f = flow([{ ...i, up: 0, alone: false }], 1e6, 0, false, 0, 1, ALIGN[2], false, () => (s.on('numberColorOn') ? s.raw('numberColor') : s.raw('color'))).pieces[0]!;
    b.free = f;
  };
  const framed = ar.raw('ayahSign') === SIGN[1], away = ar.raw('numPlace') === NUM_PLACE[2] && c.kind === CapKind.Words, sign = away ? (runs.find(r => r.marker) ?? numbered(quran.markerOf(c, script))[0]) : undefined;
  const items: Item[] = runs.filter(r => !away || !r.marker).map(r => (r.marker ? numberItem(r.text, r.font, size, ar, gap, framed) : { text: r.text, font: r.font, size: bismillah ? (size * ar.num('basmalaSize')) / 100 : size, gap, marker: false, glued: false, ...(bismillah && ar.on('basmalaColorOn') ? { colour: ar.raw('basmalaColor') } : {}) }));
  const around = ar.on('ayBrackets') && c.kind === CapKind.Words && items.length > 0 && fontReady(BRACKET_FONT), whole = ar.raw('ayWhen') !== AY_WHEN[1], [ayL, ayR] = pairOf(ar.raw('ayBracket')), opens = around && (whole || quran.starts(c)), closes = around && (whole || quran.finishes(c));
  if (around && ar.raw('ayPlace') === AY_PLACE[1]) {
    const put = (i: Item, left: string, right: string) => { i.wrap = { left: left || (i.wrap?.left ?? ''), right: right || (i.wrap?.right ?? ''), size: (size * 1.25 * ar.num('aySize')) / 100, gap: (size * ar.num('ayGap')) / 100, up: (size * ar.num('ayRaise')) / 100, mid: size * 0.22 }; }, plain = items.filter(i => !i.marker);
    if (opens) put(plain[0]!, '', ayR);
    if (closes) put(plain.at(-1)!, ayL, plain.length === 1 && opens ? ayR : '');
  }
  const w = motions.words, film = filmOn(doc, c, w), line1 = film && w.raw('followLine') === 'On';
  // Follow camera: what each word means, right under it. The words stand as far apart as their meanings need.
  const info = quran.translation(doc.captionLook.translationId), lang = wordLang(w.raw('followWordLang'), info?.wbw), said = w.raw('follow') === 'On' && w.raw('followWords') === 'On' && quran.wordsReady(lang) ? quran.wordMeanings(c, lang) : null, small = (size * 0.21 * w.num('followWordSize')) / 100;
  const face = wordFont(tr, lang), tongue = said ? [face, translationFont(fontKey(tr.raw('font'), WORD_FONT[lang] ?? 'latin'), false)].find(f => fontReady(f)) ?? 'sans-serif' : '', means: { lines: string[]; w: number }[] = [];
  if (said) {
    const units = quran.units(c, script), wide = (t: string) => { probe.font = fontOf(tongue, small, tr.on('italic')); return probe.measureText(t).width; };
    let k = 0;
    for (const i of items) {
      if (i.marker) continue;
      const [a, b] = units[k++] ?? [0, -1], text = [...new Set(said.slice(a, b + 1))].filter(Boolean).join(' '), parts = tokens(text);
      probe.font = fontOf(i.font, i.size);
      const own = probe.measureText(i.text).width;
      let lines = text ? [text] : [];
      if (parts.length > 1 && wide(text) > own * 1.15) { let at = 1; for (let n = 1; n < parts.length; n++) if (Math.max(wide(parts.slice(0, n).join(' ')), wide(parts.slice(n).join(' '))) < Math.max(wide(parts.slice(0, at).join(' ')), wide(parts.slice(at).join(' ')))) at = n; lines = [parts.slice(0, at).join(' '), parts.slice(at).join(' ')]; }
      const most = Math.max(0, ...lines.map(wide));
      means.push({ lines, w: most });
      i.gap = Math.max(i.gap, (most + small * 0.9 - own) / 2);
    }
  }
  const deep = means.length ? small * 1.2 * Math.max(...means.map(x => x.lines.length)) + small * 0.5 : 0;
  const A = build(items, ar, line1 ? 1e6 : Math.max(20 * u, p.width * W), box(ar, 10, 6), true, 0, size, deep / size);
  if (line1) { // one long line: it reaches past the picture, the camera goes along it
    const pad = box(ar, 10, 6).x, x0 = Math.min(...A.pieces.map(q => q.x)) - pad, x1 = Math.max(...A.pieces.map(q => q.x + q.w)) + pad;
    for (const q of A.pieces) { q.x -= x0; q.tx -= x0; for (const n of q.orns) n.x -= x0; }
    A.rect.w = x1 - x0;
  }

  // The translation.
  const line = info && tr.on('show') ? quran.line(c, info.id) : null;
  let T: Block | null = null, trStarts: number[] = [];
  const e = wordEdges(c), ends = wordEnds(c, e), starts = runs[0]?.basmala ? [0] : quran.units(c, script).map(([from]) => e[from]! - e[0]!).slice(0, words);
  const how: Said[] = quran.units(c, script).slice(0, starts.length).map(([a, b]) => { const way = a === b ? wayOf(c.letters?.[a]) : undefined; return { end: (ends[b] ?? c.end) - e[0]!, ...(way ? { way } : {}) }; });
  if (info && line?.text) {
    const split = motions.splitsTranslation, family = translationFont(fontKey(tr.raw('font'), info.font), tr.on('bold')), regular = translationFont(fontKey(tr.raw('font'), info.font), false);
    const font = fontReady(family) ? family : fontReady(regular) ? regular : 'sans-serif', px = side * 0.042 * (p.trDetached ? p.trScale : p.scale) * (tr.num('size') / 100);
    const spacing = tr.num('letterSpacing') * u, caps = tr.raw('caps');
    // The ayah's number once, on the caption that starts the ayah; not while its words light up one by one.
    let text = line.text;
    const no = trNumber(tr.raw('trNumber'), tr.raw('digits'), c.surah, c.ayah), trAway = tr.raw('numPlace') === NUM_PLACE[2], numbers = !!no && c.kind === CapKind.Words && (trAway || (!split && quran.starts(c)));
    if (caps === CAPS[1]) text = text.toUpperCase(); else if (caps === CAPS[2]) text = text.toLowerCase();
    const toks = tokens(text);
    probe.font = fontOf(font, px, tr.on('italic'));
    const space = probe.measureText(' ').width / 2 + spacing / 2 + (tr.num('wordSpacing') * u) / 2;
    const room = Math.max(20 * u, (p.trDetached ? p.trWidth : p.width) * W), pad = box(tr, 6, 0), items: Item[] = [];
    for (const t of toks) {
      if (!split && segmenter && probe.measureText(t).width > room - pad.x * 2) // Thai, Khmer: no spaces between words
        for (const s of segmenter.segment(t)) items.push({ text: s.segment, font, size: px, gap: 0, marker: false, glued: true });
      else items.push({ text: t, font, size: px, gap: space, marker: false, glued: false });
    }
    const sayNo = numbers ? numberItem(no, font, px, tr, space, tr.raw('trNumber') === 'Brackets') : null;
    if (sayNo && !trAway) items.unshift(sayNo);
    T = build(items, tr, room, pad, info.rtl, spacing, px);
    if (sayNo && trAway) freely(T, sayNo, tr);
    if (split) trStarts = translationStarts(toks, wordsOfTokens(toks, line.glosses, line.meanings), e, ends, starts);
  }

  if (bismillah && ar.on('basmalaFree')) { p.centerX = ar.num('basmalaX') / 100; p.centerY = ar.num('basmalaY') / 100; }
  // Place both boxes: one stack around the placement's centre until the user moves one of them.
  const at = (b: Block, cx: number, cy: number) => { b.rect.x = cx - b.rect.w / 2; b.rect.y = cy - b.rect.h / 2; };
  if (T && p.trDetached) { at(A, p.centerX * W, p.centerY * H); at(T, p.trX * W, p.trY * H); }
  else {
    const space = T ? tr.num('gap') * u : 0, total = A.rect.h + space + (T?.rect.h ?? 0), top = p.centerY * H - total / 2, above = !!T && tr.raw('position') === POSITION[1];
    at(A, p.centerX * W, top + (above ? T!.rect.h + space : 0) + A.rect.h / 2);
    if (T) at(T, p.centerX * W, top + (above ? 0 : A.rect.h + space) + T.rect.h / 2);
  }
  if (sign) freely(A, numberItem(sign.text, sign.font, size, ar, 0, framed), ar);
  if (around && ar.raw('ayPlace') === AY_PLACE[0] && A.pieces.length) { // as high as the words, at both ends of the longest line
    const x0 = Math.min(...A.pieces.map(q => q.x)), x1 = Math.max(...A.pieces.map(q => q.x + q.w)), y0 = Math.min(...A.pieces.map(q => q.y + q.base - A.size * 0.95)), y1 = Math.max(...A.pieces.map(q => q.y + q.base + A.size * 0.5)), z = ((y1 - y0) * ar.num('aySize')) / 100, base = (y0 + y1) / 2 - (A.size * ar.num('ayRaise')) / 100 + z * 0.35, far = (A.size * ar.num('ayGap')) / 100;
    if (closes) A.sides.push({ text: ayL, size: z, x: x0 - far - ornWidth(ayL, z), base });
    if (opens) A.sides.push({ text: ayR, size: z, x: x1 + far, base });
  }
  for (const [b, s] of [[A, ar], [T, tr]] as const) if (b) { // what it reaches, and the free number in its own coordinates
    const f = b.free, r = { ...b.rect }, grow = (x: number, y: number, w: number, h: number) => { const X = Math.min(r.x, x), Y = Math.min(r.y, y); r.w = Math.max(r.x + r.w, x + w) - X; r.h = Math.max(r.y + r.h, y + h) - Y; r.x = X; r.y = Y; };
    if (f) { const dx = (s.num('numX') / 100) * W - f.w / 2 - b.rect.x - f.x, dy = (s.num('numY') / 100) * H - f.h / 2 - b.rect.y - f.y; f.x += dx; f.tx += dx; f.y += dy; for (const n of f.orns) { n.x += dx; n.base += dy; } grow(b.rect.x + f.x, b.rect.y + f.y, f.w, f.h); }
    for (const n of [...b.sides, ...b.pieces.flatMap(q => q.orns), ...(f?.orns ?? [])]) grow(b.rect.x + n.x, b.rect.y + n.base - n.size * 0.85, n.size, n.size);
    b.reach = r;
  }
  // The follow camera goes by real word times only: evenly shared ones would show the wrong word.
  const plain = A.pieces.filter(q => !q.marker), seen = plain.map((q, i) => ({ x: A.rect.x + q.x, y: A.rect.y + q.y + q.base - q.size * 0.95, w: q.w, h: q.size * 1.45 + deep, line: q.line, start: starts[i]! })), length = c.end - c.start;
  const under: Under[] = means.length === plain.length ? plain.map((q, i) => { const f = q.size / size; return { lines: means[i]!.lines, x: A.rect.x + q.x + q.w / 2, y: A.rect.y + q.y + q.base + q.size * 0.62 + small * f, px: small * f, font: tongue, rtl: lang === 'ur' }; }) : [];
  const made = p.scale * (ar.num('size') / 100); // the user's own text size
  let follow: Plan | null = null;
  if (w.raw('follow') === 'On' && (timed(c) || wordCount(c) < 2) && plain.length > 0 && plain.length === starts.length) {
    const all = spoken(doc, c.mediaId), n = all.indexOf(c), before = all[n - 1], after = all[n + 1], ayah = c.kind === CapKind.Words;
    const opens = !before || c.start - before.end >= JOIN || !ayah || quran.starts(c), closes = !after || after.start - c.end >= JOIN || !ayah || quran.finishes(c);
    if (!film) follow = planOf(seen, length, W, H, w, made, { opens, closes });
    else {
      const x0 = Math.min(...A.pieces.map(q => q.x)), x1 = Math.max(...A.pieces.map(q => q.x + q.w)), too = (x?: Caption) => !!x && filmOn(doc, x);
      follow = { stops: [], length, first: 0, last: 0, move: w.raw('followMove'), film: filmOf(seen, { x: A.rect.x + x0, w: x1 - x0 }, length, W, H, w, { before: too(before) && c.start - before!.end < JOIN, after: too(after) && after!.start - c.end < JOIN, turn: Math.max(0, n), opens, closes, em: size, size: made, width: Math.min(0.98, p.width * 0.956), eye: [p.centerX, (A.rect.y + (A.rect.h - deep) / 2) / H] }) };
    }
  }
  let says: (Block | null)[] = [];
  if (follow?.stops.length && info && T && w.raw('followTr') === 'Meaning of the word' && (line?.meanings ?? line?.glosses)) {
    const each = (line.meanings ?? line.glosses)!;
    const units = quran.units(c, script), base = side * 0.06 * (tr.num('size') / 100), family = T.pieces.find(q => !q.marker)!.font;
    probe.font = fontOf(family, base, tr.on('italic'));
    const space = probe.measureText(' ').width / 2;
    says = follow.stops.map(s => {
      const at = units.slice(s.from, s.to + 1).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a + k)), text = [...new Set(at)].map(k => each[k] ?? '').filter(Boolean).join(' ');
      if (!text) return null;
      const b = build(tokens(text).map(t => ({ text: t, font: family, size: base, gap: space, marker: false, glued: false })), tr, W * 0.86, box(tr, 6, 0), info.rtl, 0, base);
      at0(b, W / 2, H * LOW);
      return b;
    });
    if (!says.some(Boolean)) says = [];
  }
  return { ar: A, tr: T, canvas: [W, H], placement: p, starts, said: how, trStarts, motions, caption: c, follow, says, under, seen };
}
/** A point of a word (its middle at `cx`) on the bent line, all on the canvas; the same when the line is straight. */
export function onCurve(c: Curve | null, cx: number, x: number, y: number): [number, number] {
  if (!c) return [x, y];
  const p = c.at(cx), dx = x - cx, dy = y - c.y;
  return [p.x + dx * Math.cos(p.a) - dy * Math.sin(p.a), p.y + dx * Math.sin(p.a) + dy * Math.cos(p.a)];
}
/** Where the camera shows a point of the canvas. */
export function shown(f: Look, [W, H]: [number, number], [x, y]: [number, number]): [number, number] {
  const a = (f.shot.angle * Math.PI) / 180, dx = (x - f.shot.x * W) * f.shot.zoom, dy = (y - f.shot.y * H) * f.shot.zoom;
  return [W / 2 + dx * Math.cos(a) + dy * Math.sin(a), H / 2 + dy * Math.cos(a) - dx * Math.sin(a)];
}
/** What is drawn next stands on the curve: cx = its middle, (ox, oy) = where the coordinates begin on the canvas. */
function onto(ctx: Ctx, c: Curve, cx: number, ox = 0, oy = 0): void { const p = c.at(ox + cx); ctx.translate(p.x - ox, p.y - oy); ctx.rotate(p.a); ctx.translate(-cx, oy - c.y); }
/** Where a film camera shows a point of a word (its middle at cx), on whatever its line lies. */
export function filmPoint(film: Film, look: Look, canvas: [number, number], cx: number, x: number, y: number): [number, number] {
  const [W, H] = canvas, { wall } = film, p = shown(look, canvas, onCurve(film.curve, cx, x, y));
  if (!wall) return p;
  const axis = wallAxis(film.eye, wall.kind), [X, Y] = onWall(wall, wallRadius(wall, look.shot.zoom / Math.exp(film.steady)), p[0] / W - axis[0], (p[1] - axis[1] * H) / W);
  return [(X + axis[0]) * W, Y * W + axis[1] * H];
}
/** Where the words the film camera shows now stand on the canvas; null = none, or another camera. */
export function filmRect(l: Layout, local: number | null): Rect | null {
  const look = l.follow?.film && motionOf(l, local)?.follow, [W, H] = l.canvas;
  if (!look) return null;
  const film = l.follow!.film!;
  const at = l.seen.filter((_, i) => look.lit[i]! > 0.4).map(q => { const c = [[q.x, q.y], [q.x + q.w, q.y], [q.x, q.y + q.h], [q.x + q.w, q.y + q.h]].map(([x, y]) => filmPoint(film, look, l.canvas, q.x + q.w / 2, x!, y!)), xs = c.map(p => p[0]), ys = c.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; }).filter(q => q.x1 > 0 && q.x0 < W);
  if (!at.length) return null;
  const x = Math.max(0, Math.min(...at.map(q => q.x0))), y = Math.max(0, Math.min(...at.map(q => q.y0))), r = Math.min(W, Math.max(...at.map(q => q.x1))), b = Math.min(H, Math.max(...at.map(q => q.y1)));
  return { x, y, w: Math.max(1, r - x), h: Math.max(1, b - y) };
}
/** The meaning of a drawn word: its lines, their middle and first base line on the canvas. */
interface Under { lines: string[]; x: number; y: number; px: number; font: string; rtl: boolean }
/** The film camera moves through this caption (it needs its word times): then a paused preview shows its picture too. */
export function filmOn(doc: ProjectDocument, c: Caption, w = new Motions(doc, c).words): boolean { return w.raw('follow') === 'On' && w.raw('followMove') === FOLLOW_MOVE[3] && c.kind !== CapKind.Silence && (timed(c) || wordCount(c) < 2); }
/** Captions this close follow on each other without a break. */
const JOIN = 0.12;
export const spoken = (doc: ProjectDocument, mediaId: string): Caption[] => doc.manualCaptions.filter(x => x.mediaId === mediaId && x.kind !== CapKind.Silence).sort((a, b) => a.start - b.start);
/** The caption the camera comes from without a break: the background goes on from there, and with `Fly through` it still flies out of it. */
export function flownFrom(doc: ProjectDocument, l: Layout): Caption | null { return l.follow?.film?.joined[0] ? spoken(doc, l.caption.mediaId).findLast(x => x.start < l.caption.start - 1e-6) ?? null : null; }
/** Where the translation stands while the camera is close, in heights of the canvas. */
const LOW = 0.84;
const at0 = (b: Block, cx: number, cy: number): void => { b.rect.x = cx - b.rect.w / 2; b.rect.y = cy - b.rect.h / 2; };
export const layoutKey = (doc: ProjectDocument, c: Caption, W: number, H: number): string =>
  [c.id, c.surah, c.ayah, c.startWord, c.endWord, c.phraseKey, c.phraseWords, c.start, c.end, c.wordCuts.length, doc.captionScript, look.version, fonts.version, W, H].join(':');

// ---------------------------------------------------------------- drawing
const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgba = (h: string, a: number): string => `rgba(${hex(h).join(',')},${a})`;
function mix(a: string, b: string, t: number): string {
  if (t <= 0) return a;
  const x = hex(a), y = hex(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * t)).join(',')})`;
}
/** Move, turn and size around a centre; false = nothing to draw. */
function pose(ctx: Ctx, p: Pose, unit: number, cx: number, cy: number): boolean {
  if (p.alpha <= 0.001 || !p.sx || !p.sy) return false;
  ctx.globalAlpha *= Math.min(1, p.alpha);
  if (p.x || p.y || p.sx !== 1 || p.sy !== 1 || p.angle) {
    ctx.translate(cx + p.x * unit, cy + p.y * unit);
    ctx.rotate((p.angle * Math.PI) / 180);
    ctx.scale(p.sx, p.sy);
    ctx.translate(-cx, -cy);
  }
  return true;
}
function glyphs(ctx: Ctx, q: Piece, b: Block, fill: string | CanvasGradient, shadow: { colour: string; blur: number; d: number; /** Only its soft shadow is seen: the letters themselves are drawn this far beside the canvas. */ away?: number } | null, u: number): void {
  const s = b.style, spaced = b.spacing !== 0;
  const write = () => {
    ctx.font = fontOf(q.font, q.size, s.on('italic'));
    ctx.direction = b.rtl && !(q.marker && q.font === NUMBERS) ? 'rtl' : 'ltr';
    if (SPACING) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${b.spacing}px`;
  };
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.globalAlpha *= q.alpha;
  write();
  const draw = (stroke: boolean) => {
    const put = (t: string, x: number) => (stroke ? ctx.strokeText(t, x, q.y + q.base) : ctx.fillText(t, x, q.y + q.base));
    if (SPACING || !spaced) { put(q.text, q.tx); return; }
    let x = q.tx;
    for (const ch of q.text) { put(ch, x); x += ctx.measureText(ch).width + b.spacing; }
  };
  const cast = () => { if (shadow) { ctx.shadowColor = shadow.colour; ctx.shadowBlur = shadow.blur; ctx.shadowOffsetX = shadow.away ?? shadow.d; ctx.shadowOffsetY = shadow.away ? 0 : shadow.d; } };
  const letters = draw;
  const all = (stroke: boolean) => {
    if (q.text) letters(stroke);
    if (!q.orns.length) return;
    ctx.direction = 'ltr';
    if (SPACING) (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px';
    for (const n of q.orns) { ctx.font = fontOf(BRACKET_FONT, n.size); if (stroke) ctx.strokeText(n.text, n.x, n.base); else ctx.fillText(n.text, n.x, n.base); }
    write();
  };
  if (s.on('outlineOn') && !shadow?.away) {
    cast();
    ctx.strokeStyle = s.raw('outlineColor');
    ctx.lineWidth = s.num('outlineWidth') * u * 2;
    ctx.lineJoin = 'round';
    all(true);
    ctx.shadowColor = 'transparent';
  } else cast();
  ctx.fillStyle = fill;
  all(false);
  ctx.shadowColor = 'transparent';
}

type Shadow = Parameters<typeof glyphs>[4];
/** Words written once and then only moved, the last used at the end; together at most ROOM pixels. */
const tiles = new Map<string, { canvas: OffscreenCanvas; x: number; y: number }>(), ROOM = 16e6, STEP = 2 ** 0.25;
let held = 0;
/** The sheet drawn on now: wider than the picture (`wide`) and finer (`fine`) for words that go on a round wall. */
const paper = { wide: 1, up: 0, fine: 1, bare: false }, PLAIN = { ...paper };
/** How the flat words of a round wall are written: nearer parts are shown larger, so finer than the screen. */
export function wallSheet(l: Layout): Paper | null { const w = l.follow?.film?.wall; return w ? paperOf(w, l.canvas[0] / l.canvas[1]) : null; }
/** Its size in pixels. */
export const sheetSize = (p: Paper | null, w: number, h: number): [number, number] => (p ? [Math.round(w * p.wide * p.fine), Math.round(h * (1 + p.up) * p.fine)] : [w, h]);
/** The words flat on such a sheet; its middle is the picture's. */
export function drawFlat(ctx: Ctx, l: Layout, m: Motion | null, how: Paper): void {
  const wall = l.follow!.film!.wall!, look = m!.follow!, [W, H] = l.canvas;
  Object.assign(paper, how, { bare: wall.kind === 'carved' });
  ctx.save();
  ctx.scale(how.fine, how.fine);
  ctx.translate(((how.wide - 1) * W) / 2, how.up * H);
  try {
    if (wall.kind === 'spiral') { // the turns above and below: the same line, one time round further
      const round = 2 * Math.PI * wallRadius(wall, 1);
      for (const k of [-3, -2, -1, 1, 2, 3]) { const down = k * round * wall.slope; if (Math.abs(down * W) > H * 1.2) continue; ctx.save(); ctx.translate(0, down * W); drawArabic(ctx, l, { ...m!, follow: { ...look, shot: { ...look.shot, x: look.shot.x + (k * round) / look.shot.zoom } } }); ctx.restore(); }
    }
    drawArabic(ctx, l, m);
  } finally { ctx.restore(); Object.assign(paper, PLAIN); }
}
/**
 * A word under the gliding camera. Browsers put letters on whole pixels, every word by itself, so written anew for each picture the words
 * shiver (up to 0.9 pixel, measured; no setting stops it). A picture of the word glides. It is written again when the camera is 9 % closer
 * or further away, so it stays sharp. `zoom` = how close; the shadow comes in pixels of the screen at that zoom.
 */
function placed(ctx: Ctx, q: Piece, b: Block, fill: string | CanvasGradient, shadow: Shadow, u: number, zoom: number): void {
  const s = b.style, line = s.on('outlineOn') ? s.num('outlineWidth') * u * 2 : 0, far = shadow ? (shadow.blur * 2 + Math.abs(shadow.d)) / zoom : 0, pad = q.size * 0.6 + line + far, base = q.y + q.base;
  let x0 = q.text ? Math.min(q.x, q.tx) : Infinity, x1 = q.text ? q.x + q.w : -Infinity, y0 = q.text ? base - q.size * 1.4 : Infinity, y1 = q.text ? base + q.size * 0.9 : -Infinity;
  for (const n of q.orns) { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x + n.size); y0 = Math.min(y0, n.base - n.size); y1 = Math.max(y1, n.base + n.size * 0.5); }
  if (!(x1 > x0)) return;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const z = Math.min(STEP ** Math.round(Math.log(zoom * paper.fine) / Math.log(STEP)), 4096 / (x1 - x0), 4096 / (y1 - y0));
  const key = [q.text, q.font, q.size, q.x, q.tx, base, q.w, q.alpha, fill, z, shadow ? [shadow.colour, ((shadow.blur / zoom) * 1e4) | 0, ((shadow.d / zoom) * 1e4) | 0, !!shadow.away] : '', line, s.raw('outlineColor'), s.on('italic'), b.rtl, b.spacing, q.marker, ...q.orns.flatMap(n => [n.text, n.size, n.x, n.base])].join('|');
  const keep = typeof fill === 'string'; // a word the edge of the wave is in is another one in every picture
  let t = keep ? tiles.get(key) : undefined;
  if (t) tiles.delete(key);
  else {
    const canvas = new OffscreenCanvas(Math.ceil((x1 - x0) * z) + 2, Math.ceil((y1 - y0) * z) + 2), g = canvas.getContext('2d')!, whole = (v: number, from: number) => Math.round((v - from) * z) - v * z; // the letters begin on a whole pixel of it
    t = { canvas, x: whole(q.tx, x0), y: whole(base, y0) };
    g.setTransform(z, 0, 0, z, t.x - (shadow?.away ? FAR : 0), t.y);
    glyphs(g, q, b, fill, shadow && { ...shadow, blur: (shadow.blur / zoom) * z, d: (shadow.d / zoom) * z }, u);
    if (keep) held += canvas.width * canvas.height;
  }
  if (keep) tiles.set(key, t);
  if (keep) for (const [k, old] of tiles) { if (held <= ROOM || k === key) break; tiles.delete(k); held -= old.canvas.width * old.canvas.height; }
  ctx.save();
  if (shadow?.away) { const m = ctx.getTransform(); ctx.setTransform(m.a, m.b, m.c, m.d, m.e + FAR, m.f); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(t.canvas, -t.x / z, -t.y / z, t.canvas.width / z, t.canvas.height / z);
  ctx.restore();
}

/** Its letters alone, without their outline: what shines. */
const bareStyles = new WeakMap<Block, Block>();
function plainOf(b: Block): Block {
  let p = bareStyles.get(b);
  if (!p) { const style: Values = Object.create(b.style), own = b.style.on.bind(b.style); style.on = k => k !== 'outlineOn' && own(k); bareStyles.set(b, (p = { ...b, style })); }
  return p;
}
function drawBlock(ctx: Ctx, b: Block, whole: Pose, side: Side | null, m: Motion | null, canvas: [number, number], look: Look | null = null, others = '', clear = false, curve: Curve | null = null): void {
  if (curve?.rows && !look) curve = null;
  const { rect: r, style: s } = b, u = canvas[1] / 640, near = look?.shot.zoom ?? 1; // shadows do not grow with the canvas: they are told
  const picture = ctx; // `ctx` is the small sheet of the light for a moment
  let lights = false;
  const write = (q: Piece, fill: string | CanvasGradient, dark: Shadow) => (lights ? glyphs(ctx, q, plainOf(b), fill, null, u) : look ? placed(ctx, q, b, fill, dark, u, near) : glyphs(ctx, q, b, fill, dark, u));
  ctx.save();
  ctx.globalAlpha *= b.opacity;
  /** A strip along the bent line, `y` = its middle on the straight one. */
  const strip = (x0: number, x1: number, y: number, high: number, colour: string) => {
    ctx.beginPath();
    for (let i = 0; i <= 160; i++) { const x = x0 + ((x1 - x0) * i) / 160, [X, Y] = onCurve(curve, x, x, y); if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }
    ctx.strokeStyle = colour; ctx.lineWidth = high; ctx.lineJoin = 'round'; ctx.stroke();
  };
  if (s.on('textBox') && curve?.rows) { /* one word to a row: no strip along them */ }
  else if (s.on('textBox') && curve) strip(r.x, r.x + r.w, r.y + r.h / 2, r.h, rgba(s.raw('textBoxColor'), s.num('textBoxOpacity') / 100));
  else if (s.on('textBox')) {
    ctx.fillStyle = rgba(s.raw('textBoxColor'), s.num('textBoxOpacity') / 100);
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(s.num('textBoxRadius') * u, r.h / 2));
    ctx.fill();
  }
  ctx.translate(r.x, r.y);
  if (pose(ctx, whole, Math.min(...canvas) * 0.12, r.w / 2, r.h / 2)) {
    const shadow = s.on('shadowOn') && !paper.bare ? { colour: s.raw('shadowColor'), blur: s.num('shadowBlur') * u * near, d: s.num('shadowDistance') * u * near } : null;
    /** A word the camera does not look at: q = how little it is meant now. */
    const aside = (q: number, draw: (soft: boolean) => void, y = 0, x = 0) => { // y = its middle in the block: nothing lies behind the translation at the bottom
      const free = look && clear ? 1 - look.on * Math.min(1, Math.max(0, ((curve ? shown(look, canvas, onCurve(curve, r.x + x, r.x + x, r.y + y))[1] / canvas[1] : 0.5 + ((r.y + y) / canvas[1] - look.shot.y) * near) - 0.68) / 0.07)) : 1;
      if (free <= 0.004) return;
      const was = ctx.globalAlpha;
      ctx.globalAlpha = was * free;
      const say = (a: number, soft: boolean) => { if (a <= 0.004) return; ctx.save(); ctx.globalAlpha *= a; if (soft) { const t = ctx.getTransform(); ctx.setTransform(t.a, t.b, t.c, t.d, t.e - FAR, t.f); } draw(soft); ctx.restore(); };
      if (q <= 0.004 || others === 'Normal' || !others) say(1, false);
      else { say(others === 'Dimmed' ? 1 - 0.74 * q : 1 - q, false); if (others === 'Blurred' && !lights) say(0.6 * q, true); }
      ctx.globalAlpha = was;
    };
    const gone = look ? look.on : 0;
    if (s.on('bar') && !curve?.rows) { // one strip per line of text, as long as that line
      const rows = new Map<number, [number, number, number]>();
      for (const q of b.pieces) { const was = rows.get(q.line); rows.set(q.line, [Math.min(was?.[0] ?? Infinity, q.x), Math.max(was?.[1] ?? -Infinity, q.x + q.w), Math.max(was?.[2] ?? 0, q.y + q.base)]); }
      const more = s.num('barLength') * u, high = (b.size * s.num('barHeight')) / 100;
      ctx.fillStyle = rgba(s.raw('barColor'), s.num('barOpacity') / 100);
      for (const [x0, x1, base] of rows.values()) if (x1 - x0 + more * 2 > 0) { if (curve) { ctx.save(); ctx.translate(-r.x, -r.y); strip(r.x + x0 - more, r.x + x1 + more, r.y + base - b.size * (0.2 + s.num('barPlace') / 100), high, rgba(s.raw('barColor'), s.num('barOpacity') / 100)); ctx.restore(); continue; } ctx.beginPath(); ctx.roundRect(x0 - more, base - b.size * (0.2 + s.num('barPlace') / 100) - high / 2, x1 - x0 + more * 2, high, Math.min(s.num('barRadius') * u, high / 2)); ctx.fill(); }
    }
    const n = side?.poses.length ?? 0;
    const beside = (q: Piece, fill: string) => aside(gone, soft => { ctx.save(); if (curve && q !== b.free) onto(ctx, curve, q.orns.length ? q.orns[0]!.x + q.orns[0]!.size / 4 : q.x + q.w / 2, r.x, r.y); write(q, fill, soft ? { colour: fill, blur: b.size * 0.16 * near, d: 0, away: FAR } : shadow); ctx.restore(); }, q.y + q.h / 2);
    for (const orns of curve ? b.sides.map(n => [n]) : b.sides.length ? [b.sides] : []) beside({ ...b.pieces[0]!, text: '', orns, marker: true, alpha: s.num('ayOpacity') / 100 }, s.on('ayColorOn') ? s.raw('ayColor') : s.raw('color'));
    if (b.free) beside(b.free, b.free.colour);
    const wave = side?.wave, soft = wave ? Math.max(0.05, wave.soft) * 4 * b.size : 0;
    let edge: Edge[] = [];
    if (wave) { let k = -1; edge = edges(b.pieces.map(q => { if (!q.marker) k++; return { line: q.line, x: q.x, w: q.w, turn: q.marker && !wave.number ? -1 : wave.turns[Math.min(Math.max(0, k), n - 1)]! }; }), wave, b.rtl, soft); }
    const letters = () => {
    let word = -1; // a riwayah may end an ayah between two words: that number goes with the word before it
    b.pieces.forEach((q, piece) => {
      if (!q.marker) word++;
      const i = q.marker ? Math.max(0, word) : word, sign = q.marker && n > 0 && word >= n - 1, at = Math.min(i, n - 1), p = !n ? null : sign ? m!.sign : side!.poses[at]!;
      const mark = !n ? 0 : sign ? m!.signMark : side!.marks[at] ?? 0, colour = !n ? '' : sign ? m!.signColour : side!.colours[at]!, kind = m?.highlight;
      if (look && !(look.deep && (look.lit[Math.min(i, look.lit.length - 1)] ?? 1) < 1) && outside(look, r.x + q.x, r.y + q.y, q.w, q.h, q.size, canvas, curve)) return; // far beside the picture: not written at all
      ctx.save();
      if (curve) onto(ctx, curve, q.x + q.w / 2, r.x, r.y);
      if (look && !arrive(ctx, look, i, q.x + q.w / 2, q.y + q.base - q.size * 0.3, r.x, r.y)) { ctx.restore(); return; }
      if (!p || pose(ctx, p, b.size, q.x + q.w / 2, q.y + q.h / 2)) {
        if (mark > 0 && (kind === 'Box' || kind === 'Underline')) {
          // One mark runs on into the neighbour that means the same recited word (or the ayah number).
          const next = b.pieces[piece + 1], prev = b.pieces[piece - 1];
          const on = !!next && next.line === q.line && (side!.joined[i] || (next.marker && m!.signMark > 0)), from = !!prev && prev.line === q.line && (side!.joined[i - 1] || (q.marker && mark > 0));
          const [left, right] = b.rtl ? [on, from] : [from, on], x0 = q.x - (left ? q.gapL : 0), x1 = q.x + q.w + (right ? q.gapR : 0);
          if (kind === 'Box') {
            const rad = b.size * 0.22;
            ctx.fillStyle = rgba(colour, 0.45 * mark);
            ctx.beginPath();
            ctx.roundRect(x0, q.y, x1 - x0, q.h, [left ? 0 : rad, right ? 0 : rad, right ? 0 : rad, left ? 0 : rad]);
            ctx.fill();
          } else {
            const thick = Math.max(1, b.size * 0.06), mid = (x0 + x1) / 2, half = ((x1 - x0) / 2) * mark;
            ctx.fillStyle = colour;
            ctx.fillRect(mid - half, q.y + q.h - thick, half * 2, thick);
          }
        }
        if (wave) {
          const fill = shade(ctx, edge[piece]!, q.x, q.w, b.rtl, soft, q.colour, colour || q.colour, lights ? wave.rest : 1);
          aside(gone * (1 - (look?.lit[Math.min(i, look.lit.length - 1)] ?? 1)), blurred => write(q, fill, blurred ? { colour: q.colour, blur: b.size * 0.16 * near, d: 0, away: FAR } : wave.glow > 0 ? null : shadow), q.y + q.h / 2, q.x + q.w / 2); // light instead of a shadow, as with `Glow`
          ctx.restore();
          return;
        }
        const fill = mark > 0 && kind === 'Colour' ? mix(q.colour, colour, mark) : mark > 0 && kind === 'Glow' ? mix(q.colour, colour, mark * 0.5) : q.colour;
        if (look?.hold?.glow && look.hold.word === i && look.hold.k > 0.01) { ctx.save(); ctx.globalAlpha *= Math.min(1, look.hold.k); write(q, fill, { colour: fill, blur: b.size * 0.42 * near, d: 0 }); ctx.restore(); }
        aside(gone * (1 - (look?.lit[Math.min(i, look.lit.length - 1)] ?? 1)), soft => write(q, fill, soft ? { colour: fill, blur: b.size * 0.16 * near, d: 0, away: FAR } : mark > 0 && kind === 'Glow' ? { colour: rgba(colour, mark), blur: b.size * 0.5 * near, d: 0 } : shadow), q.y + q.h / 2, q.x + q.w / 2);
      }
      ctx.restore();
    });
    };
    if (wave && wave.glow > 0 && !paper.bare) { const faint = ctx.globalAlpha; light(picture, b.size, (wave.glow * (side === m?.tr ? 0.4 : 1)) / (1 + Math.max(...b.pieces.map(q => q.line))) ** 0.6, g => /* rows close together light each other */ { ctx = g; g.globalAlpha = faint; lights = true; try { letters(); } finally { ctx = picture; lights = false; } }); }
    letters();
  }
  ctx.restore();
}

/** local = seconds since the caption's start; null = at rest. Equal keys = the same picture. */
export function motionOf(l: Layout, local: number | null): Motion | null {
  if (local === null || !(l.motions.any || l.follow)) return null;
  const m = l.motions.at(local, l.caption.end - l.caption.start, l.starts, l.trStarts, l.said), look = l.follow && lookAt(l.follow, local, l.starts.length);
  if (l.follow?.film?.fly && (local < (l.caption.end - l.caption.start) / 2 ? l.follow.film.joined[0] : l.follow.film.joined[1])) m.arabic = REST_POSE; // it flies instead
  if (look) m.follow = l.follow!.film || l.motions.words.raw('followOthers') !== 'Come when recited' ? look : { ...look, lit: look.lit.map((v, i) => (i < l.follow!.stops[look.stop]!.from ? 1 : v)) };
  return m;
}
/** Same key = same picture, not written anew. Fine enough for a camera at 600 %: with 1/500 the words stood still and then jumped 8 pixels. */
export const motionKey = (m: Motion | null): string => (m ? JSON.stringify(m, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)) : 'rest');
const WORD_FONT: Record<string, string> = { ur: 'urdu', bn: 'bengali' };
export const wordFont = (tr: Values, lang: string): string => translationFont(fontKey(tr.raw('font'), WORD_FONT[lang] ?? 'latin'), tr.on('bold'));
export function drawArabic(ctx: Ctx, l: Layout, m: Motion | null): void {
  const f = m?.follow, [W, H] = l.canvas, film = l.follow?.film, own = m?.arabic ?? REST_POSE, others = l.motions.words.raw('followOthers');
  ctx.save();
  // The film camera: a transition moves what is on the screen, not the middle of a line that may be far away.
  if (f && film && !pose(ctx, own, Math.min(W, H) * 0.12, film.eye[0] * W, film.eye[1] * H)) { ctx.restore(); return; }
  if (f && film?.layers && !paper.bare) { // the same words, large and faint, further back: they go along less far
    const zoom = f.shot.zoom * 1.9, x = film.mid + (f.shot.x - film.mid) * 0.26, y = f.shot.y + (film.eye[1] - 0.5) / f.shot.zoom, back: Look = { ...f, hold: undefined, shot: { x: x - (film.eye[0] - 0.5) / zoom, y: y - (film.eye[1] - 0.17 - 0.5) / zoom, zoom, angle: f.shot.angle } };
    ctx.save();
    ctx.globalAlpha *= 0.13 * (f.alpha ?? 1);
    ctx.translate(W / 2, H / 2); ctx.rotate((-back.shot.angle * Math.PI) / 180); ctx.scale(zoom, zoom); ctx.translate(-back.shot.x * W, -back.shot.y * H);
    drawBlock(ctx, l.ar, REST_POSE, null, null, l.canvas, back, others);
    ctx.restore();
  }
  if (f) { ctx.translate(W / 2, H / 2); if (film) ctx.rotate((-f.shot.angle * Math.PI) / 180); ctx.scale(f.shot.zoom, f.shot.zoom); ctx.translate(-f.shot.x * W, -f.shot.y * H); ctx.globalAlpha *= f.alpha ?? 1; } // written at its size (`placed`): always sharp
  drawBlock(ctx, l.ar, f && film ? REST_POSE : own, m?.ar ?? null, m, l.canvas, f ?? null, others, !!l.tr && l.motions.words.raw('followTr') !== 'Hidden', f ? film?.curve ?? null : null);
  if (l.under.length) { // the meanings go with their words
    const s = l.tr?.style ?? l.ar.style, near = f?.shot.zoom ?? 1, u = H / 640, shadow = s.on('shadowOn') && !paper.bare ? { colour: s.raw('shadowColor'), blur: s.num('shadowBlur') * u * near, d: s.num('shadowDistance') * u * near } : null;
    if (!(f && film)) ctx.globalAlpha *= own.alpha;
    l.under.forEach((q, i) => {
      const lit = f ? f.lit[i] ?? 1 : 1, a = !f || others === 'Normal' ? 1 : others === 'Dimmed' ? 1 - 0.74 * f.on * (1 - lit) : 1 - f.on * (1 - lit);
      if (a <= 0.004 || !q.lines.length) return;
      q.lines.forEach((text, n) => {
        ctx.font = fontOf(q.font, q.px, s.on('italic'));
        const w = ctx.measureText(text).width, y = q.y + n * q.px * 1.2;
        if (f && !(f.deep && lit < 1) && outside(f, q.x - w / 2, y - q.px, w, q.px * 1.3, q.px, l.canvas, film?.curve ?? null)) return;
        ctx.save();
        if (f && film?.curve) onto(ctx, film.curve, q.x);
        if (f && !arrive(ctx, f, i, q.x, l.seen[i]!.y + l.seen[i]!.h * 0.4)) { ctx.restore(); return; }
        ctx.globalAlpha *= a;
        const word: Piece = { text, font: q.font, size: q.px, x: q.x - w / 2, tx: q.x - w / 2, y: y - q.px, w, h: q.px * 1.3, base: q.px, gapL: 0, gapR: 0, line: 0, colour: s.raw('color'), marker: false, orns: [], alpha: s.num('opacity') / 100 }, b = { ...l.ar, style: s, rtl: q.rtl, spacing: 0 };
        if (f) placed(ctx, word, b, s.raw('color'), shadow, u, near); else glyphs(ctx, word, b, s.raw('color'), shadow, u);
        ctx.restore();
      });
    });
  }
  ctx.restore();
}
export function drawTranslation(ctx: Ctx, l: Layout, m: Motion | null): void {
  const film = l.follow?.film;
  if (m?.follow && film?.layers) ctx.translate(-Math.max(-0.05, Math.min(0.05, (m.follow.shot.x - film.mid) * m.follow.shot.zoom * 0.05)) * l.canvas[0], 0); // it lies further back
  const f = m?.follow, b = l.tr, H = l.canvas[1], how = l.motions.words.raw('followTr');
  if (!b) return;
  const whole = (alpha: number, down: number) => { if (alpha <= 0.004) return; ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(0, down); drawBlock(ctx, b, m?.translation ?? REST_POSE, m?.tr ?? null, m, l.canvas); ctx.restore(); };
  if (!f) { whole(1, 0); return; }
  if (how === 'Hidden' || l.says.length) whole(Math.max(0, 1 - f.on * 1.6), 0);
  else { const cy = b.rect.y + b.rect.h / 2, to = Math.min(H * LOW, H * 0.95 - b.rect.h / 2), down = Math.max(0, to - cy); if (down < 1) whole(1, 0); else { whole(Math.max(0, 1 - f.on * 2.5), 0); whole(Math.max(0, f.on * 2.5 - 1.5), down); } } // out of the way of the large words
  const say = (i: number, alpha: number) => { const x = l.says[i]; if (!x || alpha <= 0.004) return; ctx.save(); ctx.globalAlpha *= alpha; drawBlock(ctx, x, REST_POSE, null, null, l.canvas); ctx.restore(); };
  if (l.says.length) { const a = Math.max(0, f.on * 1.6 - 0.6); say(f.stop, a * (f.stop ? Math.max(0, f.change * 2 - 1) : 1)); if (f.change < 0.5) say(f.stop - 1, a * (1 - f.change * 2)); } // one is gone before the next one comes
}
const FAR = 20000;
/** A word that cannot be seen from here, its signs and shadow included. */
/** Words that come out of the distance, and the word that is stretched when it grows; false = not there yet. */
function arrive(ctx: Ctx, f: Look, i: number, cx: number, cy: number, ox = 0, oy = 0): boolean {
  if (f.deep) {
    const k = f.lit[Math.min(i, f.lit.length - 1)] ?? 1;
    if (k <= 0.004) return false;
    if (k < 1) { const z = 1 / (1 + 6 * (1 - k) ** 1.6), x = f.deep[0] - ox, y = f.deep[1] - oy; ctx.translate(x, y); ctx.scale(z, z); ctx.translate(-x, -y); ctx.globalAlpha *= Math.min(1, k * 3); }
  }
  if (f.hold && !f.hold.glow && f.hold.word === i) { const z = 1 + 0.16 * f.hold.k; ctx.translate(cx, cy); ctx.scale(z, z); ctx.translate(-cx, -cy); }
  return true;
}
function outside(f: Look, x: number, y: number, w: number, h: number, size: number, [W, H]: [number, number], curve: Curve | null = null): boolean {
  if (curve) { const [X, Y] = shown(f, [W, H], onCurve(curve, x + w / 2, x + w / 2, y + h / 2)), far = (Math.hypot(w, h) / 2 + size) * f.shot.zoom; return X + far < 0 || X - far > W || Y + far < -paper.up * H || Y - far > H; }
  const z = f.shot.zoom, m = size * z, x0 = W / 2 + (x - f.shot.x * W) * z, y0 = H / 2 + (y - f.shot.y * H) * z;
  const more = ((paper.wide - 1) * W) / 2;
  return x0 > W + more + m || x0 + w * z < -m - more || y0 > H * (paper.wide > 1 ? 2.2 : 1) + m || y0 + h * z < -m - H * (paper.wide > 1 ? 1.2 : paper.up);
}
const REST_POSE: Pose = { alpha: 1, x: 0, y: 0, sx: 1, sy: 1, angle: 0 };

// ---------------------------------------------------------------- elements
export type Pictures = (mediaId: string) => CanvasImageSource & { width: number; height: number } | null;
export const elementsKey = (doc: ProjectDocument, t: number, turning = true): string =>
  doc.elements.filter(e => elementShows(e, t)).map(e => JSON.stringify(e) + (e.kind === 'surah' ? surahOf(doc, e) : '') + (e.spin && turning ? turned(e, t).toFixed(2) : '') + (isMoved(e) && turning ? JSON.stringify(thingPose(e, t, projectEnd(doc))) : '')).join() + fonts.version;
export const turned = (e: ProjectElement, t: number): number => ((e.spin ?? 0) * t) % 360;
/** A picture in one colour: its own light and dark kept. */
const tinted = new Map<string, OffscreenCanvas>();
export function inColour(img: NonNullable<ReturnType<Pictures>>, id: string, colour: string): NonNullable<ReturnType<Pictures>> {
  const key = id + colour, had = tinted.get(key);
  if (had) return had;
  const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d')!;
  g.drawImage(img, 0, 0); g.globalCompositeOperation = 'color'; g.fillStyle = colour; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-in'; g.drawImage(img, 0, 0);
  if (tinted.size > 8) tinted.clear();
  tinted.set(key, c);
  return c;
}
export function elementFonts(doc: ProjectDocument): string[] {
  return doc.elements.flatMap(e => (e.kind === 'logo' ? [] : [translationFont(fontKey(e.font, 'latin'), e.bold), ...(e.kind === 'surah' ? [nameFont(e.nameStyle)] : []), ...(e.kind === 'reciter' ? [NUMBERS] : [])]));
}
/** Light around a thing: soft copies in its colour, a near and a far one. */
function shine(ctx: Ctx, e: ProjectElement, side: number, draw: () => void): void {
  if (!e.glow) return;
  ctx.save();
  for (const [far, k] of [[0.012, 0.75], [0.045, 0.6]] as const) { ctx.shadowColor = rgba(e.color, Math.min(1, e.glow * k)); ctx.shadowBlur = side * far * 2; draw(); }
  ctx.restore();
}
/** Draws an element (when a context is given) and returns where it lies. */
export function drawElement(ctx: Ctx | null, doc: ProjectDocument, e: ProjectElement, W: number, H: number, pictures: Pictures, time = 0): Rect | null {
  const side = Math.min(W, H), px = side * 0.045 * Math.max(0.1, e.size), cx = e.x * W, cy = e.y * H;
  if (e.kind === 'logo') {
    const img = pictures(e.mediaAssetId);
    if (!img) return null;
    const w = side * 0.22 * Math.max(0.1, e.size), h = (w * img.height) / Math.max(1, img.width);
    if (ctx) { ctx.save(); ctx.globalAlpha = e.opacity; ctx.translate(cx, cy); ctx.rotate((turned(e, time) * Math.PI) / 180); ctx.imageSmoothingQuality = 'high'; const pic = e.tint ? inColour(img, e.mediaAssetId, e.color) : img; shine(ctx, e, side, () => ctx.drawImage(pic, -w / 2, -h / 2, w, h)); ctx.drawImage(pic, -w / 2, -h / 2, w, h); ctx.restore(); }
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  const latin = translationFont(fontKey(e.font, 'latin'), e.bold), lines: { text: string; font: string; px: number; colour?: string | undefined }[] = [], kA = e.arabicSize ?? 1, kL = e.latinSize ?? 1;
  if (e.kind === 'surah') {
    const n = surahOf(doc, e);
    if (n < 1) return null;
    if (e.showArabic) lines.push({ text: nameText(e.nameStyle, n), font: nameFont(e.nameStyle), px: px * 2.2 * kA });
    if (e.showLatin) lines.push({ text: 'Surah ' + quran.surah(n)!.transliteration, font: latin, px: px * 0.8 * kL, colour: e.latinColor });
  } else if (e.kind === 'reciter') {
    if (e.arabic.trim()) lines.push({ text: e.arabic, font: NUMBERS, px: px * 1.1 * kA });
    if (e.text.trim()) lines.push({ text: e.text, font: latin, px: px * 0.85 * kL, colour: e.latinColor });
  } else for (const part of e.text.split('\n')) {
    probe.font = fontOf(latin, px);
    let row = '';
    for (const w of tokens(part)) { const next = row ? row + ' ' + w : w; if (row && probe.measureText(next).width > W * 0.92) { lines.push({ text: row, font: latin, px }); row = w; } else row = next; }
    lines.push({ text: row, font: latin, px });
  }
  if (!lines.some(l => l.text)) return null;
  if (!lines.map(l => fontReady(l.font)).every(Boolean)) return null; // never a stand-in font: its glyphs could be other letters
  const rows = lines.map((l, i) => { probe.font = fontOf(l.font, l.px); const m = probe.measureText(l.text); return { ...l, w: m.width, up: m.fontBoundingBoxAscent, h: m.fontBoundingBoxAscent + m.fontBoundingBoxDescent + l.px * 0.1 + (i < lines.length - 1 && (e.kind === 'surah' || e.kind === 'reciter') ? px * (e.gap ?? 0) : 0) }; });
  const w = Math.max(...rows.map(r => r.w)), h = rows.reduce((n, r) => n + r.h, 0);
  if (ctx) {
    ctx.save();
    ctx.globalAlpha = e.opacity;
    ctx.fillStyle = e.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    let y = cy - h / 2;
    for (const r of rows) {
      ctx.font = fontOf(r.font, r.px);
      ctx.fillStyle = r.colour ?? e.color;
      ctx.direction = r.font === NUMBERS ? 'rtl' : 'ltr';
      shine(ctx, e, side, () => ctx.fillText(r.text, cx, y + r.up));
      if (e.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = r.px * 0.25; ctx.shadowOffsetY = r.px * 0.06; }
      ctx.fillText(r.text, cx, y + r.up);
      y += r.h;
    }
    ctx.restore();
  }
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}
/** Where a thing lies as it stands at a time (`turn` = degrees): what is held on the picture. */
export function thingRect(doc: ProjectDocument, e: ProjectElement, W: number, H: number, pictures: Pictures, t: number): { rect: Rect; turn: number } | null {
  const r = drawElement(null, doc, e, W, H, pictures);
  if (!r || !isMoved(e)) return r && { rect: r, turn: 0 };
  const p = placeOf(e, t), k = Math.max(0.1, p.size) / Math.max(0.1, e.size), w = r.w * k, h = r.h * k;
  return { rect: { x: p.x * W - w / 2, y: p.y * H - h / 2, w, h }, turn: p.angle };
}
/** A thing alone on a picture of its own, large enough for the largest it gets. `scale` = that picture's px for one px of the
 *  canvas at the thing's own size. The lines of a text break as at its own size, so they stay while it grows. null = its font or picture is still on the way. */
export function thingTile(doc: ProjectDocument, e: ProjectElement, W: number, H: number, pictures: Pictures): { canvas: OffscreenCanvas; scale: number } | null {
  const plain: ProjectElement = { ...e, x: 0.5, y: 0.5, opacity: 1, spin: 0, angle: 0 }, own = Math.max(0.1, e.size);
  delete plain.move;
  let k = Math.max(0.25, ...(e.move?.path.length ? e.move.path.map(m => Math.max(0.1, m.size) / own) : [1]));
  const first = drawElement(null, doc, plain, W, H, pictures);
  if (!first) return null;
  const pad = Math.min(W, H) * (e.glow ? 0.14 : 0.03) + own * Math.min(W, H) * 0.03;
  k = Math.min(k, 4000 / Math.max(first.w + pad * 2, first.h + pad * 2));
  const r = drawElement(null, doc, plain, W * k, H * k, pictures)!, canvas = new OffscreenCanvas(Math.ceil(r.w + pad * k * 2), Math.ceil(r.h + pad * k * 2)), ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width / 2 - (W * k) / 2, canvas.height / 2 - (H * k) / 2);
  drawElement(ctx, doc, plain, W * k, H * k, pictures);
  return { canvas, scale: k };
}
export { ELEMENT_LABEL };
