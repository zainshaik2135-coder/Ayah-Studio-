// Caption rules, ported from the app's Editor/ManualCaptions and Editor/TapCaptions (word timing, trimming, grouping,
// the words to tap, silences). Captions store word numbers and media times, never text. Pure.
import {
  AUZU, BISMILLAH, CapKind, NO_ITEM, PHRASES, clone, newCaption, newId, phraseByBook, phraseByKey, phraseWordCount,
  type Caption, type Gap, type Placement, type ProjectDocument, type TapItem, type TapMark, type TimelineClip,
} from '../model/document.ts';
import type { HeardWord, WordNote } from '../model/document.ts';
import { clamp, type Edge } from './timeline.ts';

// ---------------------------------------------------------------- words inside a caption
const MIN_WORD = 0.05;
export function wordCount(c: Caption | null | undefined): number {
  if (!c) return 0;
  if (c.kind === CapKind.Words) return Math.max(1, c.endWord - c.startWord + 1);
  return c.kind === CapKind.Phrase ? c.phraseWords || phraseWordCount(phraseByKey(c.phraseKey)) : 0;
}
export const timed = (c: Caption): boolean => c.wordCuts.length > 0 && c.wordCuts.length === wordCount(c) - 1;
/** wordCount + 1 edges. Stored cuts past a trimmed edge are squeezed here, so trimming back out restores them. */
export function wordEdges(c: Caption): number[] {
  const n = wordCount(c);
  if (!n) return [];
  const len = Math.max(0, c.end - c.start), min = Math.min(MIN_WORD, len / n), own = timed(c), e = [c.start];
  for (let k = 1; k < n; k++) e.push(Math.max(e[k - 1]! + min, Math.min(c.end - (n - k) * min, own ? c.wordCuts[k - 1]! : c.start + (len * k) / n)));
  e.push(c.end);
  return e;
}
export function wordEnds(c: Caption, e: number[]): number[] {
  const n = Math.max(0, e.length - 1), stored = timed(c) && c.wordEnds.length === n - 1;
  return Array.from({ length: n }, (_, k) => (stored && k < n - 1
    ? Math.min(e[k + 1]!, Math.max(Math.min(e[k + 1]!, e[k]! + MIN_WORD), c.wordEnds[k]!)) : e[k + 1]!));
}
export function hasGap(c: Caption, cut: number): boolean {
  if (cut < 1 || cut >= wordCount(c)) return false;
  const e = wordEdges(c);
  return e[cut]! - wordEnds(c, e)[cut - 1]! > 1e-6;
}
/** Moves the cut before word `cut`; side null = both words touch and stay touching. */
export function moveCut(c: Caption, cut: number, time: number, side: Edge | null): void {
  const n = wordCount(c);
  if (cut < 1 || cut >= n) return;
  const e = wordEdges(c), ends = wordEnds(c, e), min = Math.min(MIN_WORD, (e[cut + 1]! - e[cut - 1]!) / 2);
  let lo = e[cut - 1]! + min;
  if (side === 'end') ends[cut - 1] = Math.max(lo, Math.min(e[cut]!, time));
  else {
    if (side === 'start') lo = ends[cut - 1]!;
    e[cut] = Math.max(lo, Math.min(ends[cut]! - min, time));
    if (side === null) ends[cut - 1] = e[cut]!;
  }
  c.wordCuts = e.slice(1, n);
  c.wordEnds = ends.slice(0, n - 1);
}

// ---------------------------------------------------------------- captions of a media
export const MIN_CAPTION = 0.15;
export const captionsOf = (doc: ProjectDocument, mediaId: string): Caption[] =>
  doc.manualCaptions.filter(c => c.mediaId === mediaId).sort((a, b) => a.start - b.start);
export const activeAt = (caps: readonly Caption[], t: number): Caption | null => caps.find(c => t >= c.start && t < c.end) ?? null;
/** The caption under the playhead; paused exactly on a caption's end with nothing after it, that caption. */
export const shownAt = (caps: readonly Caption[], t: number, playing: boolean): Caption | null =>
  activeAt(caps, t) ?? (playing ? null : caps.find(c => Math.abs(c.end - t) < 0.02) ?? null);

/** An edge stops at its neighbour, at the clip's range, and keeps the caption long enough. From grab values, no drift. */
export function trimCaption(caps: readonly Caption[], c: Caption, edge: Edge, at: number, start: number, end: number, floor: number, ceiling: number): [number, number] {
  if (edge === 'start') {
    const lo = caps.reduce((m, o) => (o !== c && o.end <= start + 0.0005 ? Math.max(m, o.end) : m), floor), hi = end - MIN_CAPTION;
    return hi < lo ? [start, end] : [clamp(at, lo, hi), end];
  }
  const lo = start + MIN_CAPTION, hi = caps.reduce((m, o) => (o !== c && o.start >= end - 0.0005 ? Math.min(m, o.start) : m), ceiling);
  return hi < lo ? [start, end] : [start, clamp(at, lo, hi)];
}

export class ClipMap {
  readonly from: number; readonly to: number; private readonly shift: number;
  constructor(clip: TimelineClip) {
    this.from = clip.sourceIn; this.to = Math.max(clip.sourceIn, clip.sourceOut); this.shift = clip.sourceIn - clip.timelineStart;
  }
  get length(): number { return this.to - this.from; }
  toMedia(t: number): number { return t + this.shift; }
  toTimeline(m: number): number { return m - this.shift; }
  clamp(m: number): number { return clamp(m, this.from, this.to); }
}

export const effectivePlacement = (doc: ProjectDocument, c: Caption | null): Placement =>
  (c?.hasPlacement && c.placement) || doc.captionPlacement;
export function placeAll(doc: ProjectDocument, p: Placement): void {
  doc.captionPlacement = { ...p };
  for (const c of doc.manualCaptions) { c.hasPlacement = false; c.placement = null; }
}

// ---------------------------------------------------------------- the words to tap
export interface TapWord { ayah: number; index: number; first: number; last: number; text: string; letters: number }
export const isNone = (i: TapItem): boolean => i.book === 0;
export const isOpener = (i: TapItem): boolean => i.book < 0;
export const itemAt = (i: TapItem, word: number): TapItem => ({ ...i, word });
export const target = (i: TapItem): TapItem => (isOpener(i) ? { book: i.thenSurah, word: i.thenWord, thenSurah: 0, thenWord: 0 } : i);
export const same = (a: TapItem, b: TapItem): boolean => a.book === b.book && a.word === b.word;
const item = (book: number, word: number): TapItem => ({ book, word, thenSurah: 0, thenWord: 0 });
const RECITED = /[\u0621-\u064A\u0671]/, LETTER = /[\u0621-\u064A\u0670\u0671]/g;

/** One printed word in the numbers captions store (= the text split at spaces): its marks included, `index` = the word itself. */
export interface Written { first: number; index: number; last: number }
/** Marks written as words of their own (rub, sajdah) belong to the word beside them. Scripts and word meanings count THESE words. */
export function writtenWords(tokens: readonly string[]): Written[] {
  const out: Written[] = [];
  let first = 0;
  tokens.forEach((tok, k) => {
    const last = out.at(-1);
    if (RECITED.test(tok)) { out.push({ first, index: k, last: k }); first = k + 1; }
    else if (last) { last.last = k; first = k + 1; }
  });
  return out;
}

/** The words to tap: each printed word with its marks. */
export class TapText {
  private readonly books = new Map<number, TapWord[]>();
  private readonly ayahs: (surah: number) => string[];
  constructor(ayahs: (surah: number) => string[]) {
    this.ayahs = ayahs;
    for (const p of PHRASES) if (p.hafs) this.books.set(p.book, TapText.read([p.hafs], 0));
  }
  book(book: number): TapWord[] {
    let w = this.books.get(book);
    if (!w) this.books.set(book, (w = book === BISMILLAH ? TapText.read([this.ayahs(1)[0]!], 0) : book > 0 ? TapText.read(this.ayahs(book), 1) : []));
    return w;
  }
  word(i: TapItem): TapWord { return this.book(i.book)[i.word]!; }
  private static read(ayahs: string[], first: number): TapWord[] {
    const out: TapWord[] = [];
    ayahs.forEach((text, a) => {
      const tokens = text.split(' ').filter(Boolean);
      for (const w of writtenWords(tokens)) out.push({ ayah: first + a, ...w, text: tokens.slice(w.first, w.last + 1).join(' '), letters: Math.max(1, tokens[w.index]!.match(LETTER)?.length ?? 0) });
    });
    return out;
  }
  private opens(i: TapItem): boolean { return i.book > 0 && i.word === 0 && i.book !== 1 && i.book !== 9; }
  find(surah: number, ayah: number, index = 0): TapItem {
    const w = this.book(surah);
    let i = w.findIndex(x => x.ayah === ayah && x.index >= index);
    if (i < 0) i = w.findIndex(x => x.ayah === ayah);
    return item(surah, Math.max(0, i));
  }
  opener(book: number, then: TapItem): TapItem { const t = target(then); return { book, word: 0, thenSurah: t.book, thenWord: t.word }; }
  follow(i: TapItem): TapItem {
    if (isNone(i)) return i;
    if (i.word + 1 < this.book(i.book).length) return itemAt(i, i.word + 1);
    if (isOpener(i)) return i.book === AUZU && this.opens(target(i)) ? this.opener(BISMILLAH, target(i)) : target(i);
    if (i.book === 114) return NO_ITEM;
    const next = item(i.book + 1, 0);
    return this.opens(next) ? this.opener(BISMILLAH, next) : next;
  }
  /** Last word of the segment starting at i; size 0 = the ayah. Never crosses an ayah. */
  endOf(i: TapItem, size: number): TapItem {
    const w = this.book(i.book);
    let k = i.word;
    while (k + 1 < w.length && w[k + 1]!.ayah === w[i.word]!.ayah && (size <= 0 || k - i.word + 1 < size)) k++;
    return itemAt(i, k);
  }
  longest(surah: number): number {
    if (surah < 1) return 1;
    const n = new Map<number, number>();
    for (const w of this.book(surah)) n.set(w.ayah, (n.get(w.ayah) ?? 0) + 1);
    return Math.max(1, ...n.values());
  }
  weight(book: number, a: number, b: number): number { return this.book(book).slice(a, b + 1).reduce((s, w) => s + w.letters, 0); }
}

// ---------------------------------------------------------------- captions of any size out of timed words
export interface Segment { id: number; n: number; item: TapItem; solo: boolean; shared: boolean; start: number; end: number; letters?: number[][]; doubt?: boolean; note?: WordNote; left?: HeardWord[] }
export const segmentFirst = (s: Segment): TapItem => itemAt(s.item, s.item.word - s.n + 1);
interface W { item: TapItem; start: number; end: number; source: Caption | null; letters: number[][] | null; doubt: boolean; note?: WordNote; left?: HeardWord[]; /** It has other times than in its source. */ moved?: boolean }

/** The words [first..last] of one ayah or opener as a caption without times. */
export function shape(text: TapText, first: TapItem, last: TapItem): Caption {
  const a = text.word(first), c = newCaption({ startWord: a.first, endWord: text.word(last).last });
  if (isOpener(first)) {
    const n = last.word - first.word + 1;
    return Object.assign(c, { kind: CapKind.Phrase, phraseKey: phraseByBook(first.book)?.key ?? 'bismillah', phraseWords: n === text.book(first.book).length ? 0 : n });
  }
  return Object.assign(c, { surah: first.book, ayah: a.ayah });
}
const joins = (t: TapText, a: W, b: W): boolean =>
  a.item.book === b.item.book && b.item.word === a.item.word + 1 && t.word(a.item).ayah === t.word(b.item).ayah;

function make(text: TapText, words: W[]): Caption {
  const src = words[0]!.source, c = shape(text, words[0]!.item, words[words.length - 1]!.item);
  if (src && src.startWord === c.startWord && wordCount(src) === wordCount(c) && words.every(w => w.source === src && !w.moved)) return src;
  if (src) { // the look stays with the words; the own wording and the id belong to the old range
    const s = clone(src);
    Object.assign(c, { hasPlacement: s.hasPlacement, placement: s.placement, arabicStyle: s.arabicStyle, translationStyle: s.translationStyle, overlayStyle: s.overlayStyle });
  }
  c.start = words[0]!.start;
  c.end = words[words.length - 1]!.end;
  const starts: number[] = [], ends: number[] = [];
  for (const w of words) {
    const t = text.word(w.item);
    for (let k = t.first; k <= t.last; k++) { starts.push(k <= t.index ? w.start : w.end); ends.push(k < t.index ? w.start : w.end); }
  }
  for (let k = 1; k < starts.length; k++) {
    c.wordCuts.push(starts[k]!);
    c.wordEnds.push(starts[k]! - ends[k - 1]! > 0.02 ? ends[k - 1]! : starts[k]!);
  }
  if (words.every(w => w.letters)) c.letters = words.flatMap(w => w.letters!);
  const unsure = words.flatMap(w => (w.doubt ? [text.word(w.item).index - c.startWord] : []));
  if (unsure.length) c.doubts = unsure;
  if (words.some(w => w.note)) { c.notes = Array.from({ length: wordCount(c) }, () => null); for (const w of words) if (w.note) c.notes[text.word(w.item).index - c.startWord] = w.note; }
  const left = words.flatMap(w => w.left ?? []);
  if (left.length) c.left = left;
  return c;
}
function cut(text: TapText, run: W[], size: number, out: Caption[]): void {
  for (let i = 0; i < run.length;) { const n = size <= 0 ? run.length - i : Math.min(size, run.length - i); out.push(make(text, run.slice(i, i + n))); i += n; }
}
function wordsOf(text: TapText, c: Caption): W[] | null {
  const count = wordCount(c);
  if (!count) return null;
  const ofAyah = c.kind === CapKind.Words, book = ofAyah ? c.surah : phraseByKey(c.phraseKey)?.book ?? BISMILLAH;
  const ayah = ofAyah ? c.ayah : 0, first = ofAyah || c.phraseWords > 0 ? c.startWord : 0, e = wordEdges(c), ends = wordEnds(c, e), list: W[] = [];
  text.book(book).forEach((w, i) => {
    if (w.ayah !== ayah || w.index < first || w.index > first + count - 1) return;
    list.push({ item: item(book, i), source: c, start: e[Math.max(0, w.first - first)]!, end: ends[Math.min(count - 1, w.last - first)]!,
      letters: c.letters?.length === count ? c.letters.slice(Math.max(0, w.first - first), w.last - first + 1) : null, doubt: !!c.doubts?.includes(w.index - first), ...(c.notes?.[w.index - first] ? { note: c.notes[w.index - first]! } : {}) });
  });
  for (const x of c.left ?? []) { const w = list.filter(w => w.start <= x.start).at(-1) ?? list[0]; if (w) (w.left ??= []).push(x); }
  return !list.length || (list.length > 1 && !timed(c)) ? null : list;
}
function runsOf(text: TapText, caps: readonly Caption[]): { runs: W[][]; untimed: Caption[] } {
  const runs: W[][] = [], untimed: Caption[] = [];
  let run: W[] | null = null;
  for (const c of [...caps].sort((a, b) => a.start - b.start)) {
    const w = wordsOf(text, c);
    if (!w) { untimed.push(c); run = null; continue; }
    if (!run || !joins(text, run[run.length - 1]!, w[0]!)) runs.push((run = []));
    run.push(...w);
  }
  return { runs, untimed };
}
const sorted = (a: Caption[], b: Caption[]): Caption[] => [...a, ...b].sort((x, y) => x.start - y.start);
const keep = (words: W[], out: Caption[]): void => { for (const w of words) if (out[out.length - 1] !== w.source) out.push(w.source!); };
const sizeIn = (run: W[], id: string): number => run.filter(w => w.source!.id === id).length;

/** The caption without some of its words (counted from its first): what is left keeps its times and look; a word out of the middle
 *  makes two captions of it, and the time of a deleted word stays empty. Words are never written differently, only left out. */
export function withoutWords(c: Caption, gone: ReadonlySet<number>): Caption[] {
  const n = wordCount(c), e = wordEdges(c), ends = wordEnds(c, e), own = timed(c), out: Caption[] = [];
  for (let a = 0; a < n; a++) {
    if (gone.has(a)) continue;
    let b = a;
    while (b + 1 < n && !gone.has(b + 1)) b++;
    const part = clone(c), first = c.kind === CapKind.Phrase && !c.phraseWords ? 0 : c.startWord;
    Object.assign(part, { start: e[a]!, end: b === n - 1 ? c.end : ends[b]!, startWord: first + a, endWord: first + b, wordCuts: own ? e.slice(a + 1, b + 1) : [], wordEnds: own ? ends.slice(a, b) : [] });
    if (c.kind === CapKind.Phrase) part.phraseWords = b - a + 1 === n ? c.phraseWords : b - a + 1;
    if (c.letters) part.letters = c.letters.slice(a, b + 1);
    if (c.notes) part.notes = c.notes.slice(a, b + 1);
    if (c.doubts) { part.doubts = c.doubts.filter(d => d >= a && d <= b).map(d => d - a); if (!part.doubts.length) delete part.doubts; }
    if (c.left && b < n - 1) delete part.left;
    if (out.length) { part.id = newId(); part.translationText = ''; }
    out.push(part);
    a = b;
  }
  return out;
}
/** Captions as words to tap: each word with the time it has. The other way round: `Grouping.renew`. */
export function tapsOf(text: TapText, caps: readonly Caption[]): TapMark[] {
  const out: TapMark[] = [], put = (item: TapItem, n: number, solo: boolean, start: number, end: number) => out.push({ id: out.length + 1, t: end, rate: 1, pass: 0, shared: false, solo, n, item, from: -1, resized: true, start, end });
  for (const c of [...caps].sort((a, b) => a.start - b.start)) {
    if (c.kind === CapKind.Silence) continue;
    const w = wordsOf(text, c);
    if (w) { for (const x of w) put(x.item, 1, true, x.start, x.end); continue; }
    const book = c.kind === CapKind.Words ? c.surah : phraseByKey(c.phraseKey)?.book ?? BISMILLAH, words = text.book(book), first = c.kind === CapKind.Words || c.phraseWords ? c.startWord : 0, n = wordCount(c);
    const at = words.flatMap((x, i) => (x.ayah === (c.kind === CapKind.Words ? c.ayah : 0) && x.index >= first && x.index < first + n ? [i] : []));
    if (at.length) put(item(book, at.at(-1)!), at.length, false, c.start, c.end);
  }
  // an opener knows which word comes after it
  let then: TapItem | null = null;
  for (const x of [...out].reverse()) if (x.item.book > 0) then = { ...x.item, word: x.item.word - x.n + 1 }; else if (then) x.item = { ...x.item, thenSurah: then.book, thenWord: then.word };
  return out;
}
export const Grouping = {
  fromSegments(text: TapText, segments: readonly Segment[], floor: number, ceiling: number, size: number): Caption[] {
    const out: Caption[] = [];
    let run: W[] = [];
    const flush = () => { cut(text, run, size, out); run = []; };
    for (const s of segments) {
      const start = Math.max(floor, s.start), end = Math.min(ceiling, s.end);
      if (end - start < 0.04) continue;
      if (s.solo) {
        const w: W = { item: s.item, start, end, source: null, letters: s.letters ?? null, doubt: !!s.doubt, ...(s.note ? { note: s.note } : {}), ...(s.left ? { left: s.left } : {}) };
        if (run.length && !joins(text, run[run.length - 1]!, w)) flush();
        run.push(w);
        continue;
      }
      flush();
      out.push(Object.assign(shape(text, segmentFirst(s), s.item), { start, end }));
    }
    flush();
    return out;
  },
  /** The captions after the words were tapped or moved: words that were there keep their caption, look and notes; new ones come `size` a caption. */
  renew(text: TapText, segments: readonly Segment[], old: readonly Caption[], floor: number, ceiling: number, size: number): Caption[] {
    const was = old.flatMap(c => wordsOf(text, c) ?? []), used = new Set<W>(), out: Caption[] = old.filter(c => c.kind === CapKind.Silence), near = (a: number, b: number) => Math.abs(a - b) < 0.002;
    let run: W[] = [];
    const flush = () => { for (let i = 0; i < run.length;) { const src = run[i]!.source; let n = 1; while (i + n < run.length && run[i + n]!.source === src && (src || size <= 0 || n < size)) n++; out.push(make(text, run.slice(i, i + n))); i += n; } run = []; };
    for (const s of segments) {
      const start = Math.max(floor, s.start), end = Math.min(ceiling, s.end);
      if (end - start < 0.04) continue;
      if (!s.solo) { // several words with one time: a caption as it stands
        flush();
        const c = shape(text, segmentFirst(s), s.item), had = old.find(o => o.kind === c.kind && o.surah === c.surah && o.ayah === c.ayah && o.phraseKey === c.phraseKey && o.startWord === c.startWord && o.endWord === c.endWord && Math.abs(o.start - start) < 1);
        out.push(had ? (near(had.start, start) && near(had.end, end) ? had : { ...clone(had), start, end }) : Object.assign(c, { start, end }));
        continue;
      }
      const from = was.filter(w => !used.has(w) && same(w.item, s.item) && Math.abs(w.start - start) < 1.5).sort((a, b) => Math.abs(a.start - start) - Math.abs(b.start - start))[0];
      if (from) used.add(from);
      const moved = !!from && !(near(from.start, start) && near(from.end, end)), w: W = { ...(from ?? { source: null, letters: null, doubt: false }), item: s.item, start, end, ...(moved ? { moved, letters: null } : {}) };
      if (run.length && !joins(text, run[run.length - 1]!, w)) flush();
      run.push(w);
    }
    flush();
    return out.sort((a, b) => a.start - b.start);
  },
  regroup(text: TapText, caps: readonly Caption[], size: number): Caption[] {
    const { runs, untimed } = runsOf(text, caps), out: Caption[] = [];
    for (const r of runs) cut(text, r, size, out);
    return sorted(out, untimed);
  },
  resize(text: TapText, caps: readonly Caption[], id: string, by: number, size: number): Caption[] {
    const { runs, untimed } = runsOf(text, caps), out: Caption[] = [];
    for (const r of runs) {
      const at = r.findIndex(w => w.source!.id === id);
      if (at < 0) { keep(r, out); continue; }
      const n = clamp(sizeIn(r, id) + by, 1, r.length - at);
      keep(r.slice(0, at), out);
      out.push(make(text, r.slice(at, at + n)));
      cut(text, r.slice(at + n), size, out);
    }
    return sorted(out, untimed);
  },
  room(text: TapText, caps: readonly Caption[], id: string): { less: boolean; more: boolean } {
    for (const r of runsOf(text, caps).runs) {
      const last = r.findLastIndex(w => w.source!.id === id);
      if (last >= 0) return { less: sizeIn(r, id) > 1, more: last < r.length - 1 };
    }
    return { less: false, more: false };
  },
  /** Words per caption now: 0 = full ayahs, -1 = no caption has word times. */
  sizeOf(text: TapText, caps: readonly Caption[]): number {
    const { runs } = runsOf(text, caps);
    if (!runs.length) return -1;
    const most = Math.max(...runs.flatMap(r => r.map(w => sizeIn(r, w.source!.id))));
    return most > 1 && runs.every(r => r.every(w => w.source === r[0]!.source)) ? 0 : most;
  },
  longest: (text: TapText, caps: readonly Caption[]): number =>
    Math.max(5, ...[...new Set(caps.filter(c => c.kind === CapKind.Words).map(c => c.surah))].map(s => text.longest(s))),
  /** Changes whenever a caption's words, times or look do (not with its id). */
  fingerprint(caps: readonly Caption[]): string {
    let h = 5381, g = 52711;
    for (const c of [...caps].sort((a, b) => a.start - b.start)) {
      const s = JSON.stringify({ ...c, id: '' });
      for (let i = 0; i < s.length; i++) { h = Math.imul(h, 33) ^ s.charCodeAt(i); g = Math.imul(g, 31) ^ s.charCodeAt(i); }
    }
    return (h >>> 0).toString(16) + (g >>> 0).toString(16);
  },
};

// ---------------------------------------------------------------- captions out of what was heard
interface Said { book: number; ayah: number; word: number; start: number; end: number; doubt: boolean; letters: number[]; note?: WordNote }
/** The recited words (repeats included) as captions of `size` words. A repeat starts a caption of its own. */
export function captionsFrom(text: TapText, said: readonly Said[], floor: number, ceiling: number, size: number, left: readonly HeardWord[] = []): Caption[] {
  const list: Segment[] = [];
  for (const w of [...said].sort((a, b) => a.start - b.start)) {
    const words = text.book(w.book), k = words.findIndex(x => x.ayah === w.ayah && w.word >= x.first && w.word <= x.last), t = words[k], p = list.at(-1);
    if (!t) continue;
    if (w.word !== t.index) { // a mark written as a word of its own: silent, part of the word beside it
      if (p && w.word > t.index && p.item.book === w.book && p.item.word === k) p.letters!.push(w.letters);
      continue;
    }
    list.push({ id: list.length, n: 1, item: item(w.book, k), solo: true, shared: false, start: Math.max(floor, w.start), end: Math.min(ceiling, w.end), doubt: w.doubt, ...(w.note ? { note: w.note } : {}), letters: [...Array.from({ length: t.index - t.first }, () => []), w.letters] });
  }
  for (const s of list) { const t = text.word(s.item), n = t.last - t.first + 1; while (s.letters!.length < n) s.letters!.push([]); s.letters!.length = n; }
  list.forEach((s, i) => { const next = list[i + 1]; if (next) { s.end = Math.min(s.end, next.start); if (next.start - s.end < 0.3) s.end = next.start; } }); // a breath does not blink the caption away
  // Words passed over in no time get their share of the longer word beside them: no word of the ayah is lost.
  const LEAST = 0.12;
  list.forEach((s, i) => {
    if (s.end - s.start >= LEAST) return;
    const before = list[i - 1], after = list[i + 1], long = (x?: Segment) => (x ? x.end - x.start : 0), need = LEAST - Math.max(0, s.end - s.start);
    if (before && long(before) >= long(after) && long(before) > need + LEAST && s.start - before.end < 0.05) { before.end -= need; s.start = before.end; s.end = Math.max(s.end, s.start + LEAST); }
    else if (after && long(after) > need + LEAST && after.start - s.end < 0.05) { after.start += need; s.end = after.start; }
  });
  for (const x of left) { const s = list.filter(s => s.start <= x.start).at(-1) ?? list[0]; if (s) (s.left ??= []).push(x); } // by the final starts, as regroup does
  return Grouping.fromSegments(text, list, floor, ceiling, size);
}

// ---------------------------------------------------------------- one media's captions: edits with their own undo
type Snap = Pick<ProjectDocument, 'manualCaptions' | 'captionPlacement' | 'captionLook' | 'overlays' | 'templateId' | 'captionScript' | 'elements' | 'footage'>;

export class CaptionSession {
  floor = 0;
  ceiling = Infinity;
  readonly mediaId: string;
  private readonly doc: ProjectDocument;
  private readonly restored: () => void;
  private past: Snap[] = [];
  private future: Snap[] = [];
  private trim: { c: Caption; was: Caption; cut: number; side: Edge | null; future: Snap[] } | null = null;

  constructor(doc: ProjectDocument, mediaId: string, restored: () => void) { this.doc = doc; this.mediaId = mediaId; this.restored = restored; }

  get captions(): Caption[] { return captionsOf(this.doc, this.mediaId); }
  get inClip(): Caption[] { return this.captions.filter(c => c.end > this.floor && c.start < this.ceiling); }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  find(id: string | null | undefined): Caption | null { return (id && this.captions.find(c => c.id === id)) || null; }

  private snap(): Snap {
    const { manualCaptions, captionPlacement, captionLook, overlays, templateId, templateLooks, captionScript, elements, footage } = this.doc;
    return clone({ manualCaptions, captionPlacement, captionLook, overlays, templateId, templateLooks, captionScript, elements, footage });
  }
  private undone: Snap[] = [];
  mark(): void { this.past.push(this.snap()); if (this.past.length > 100) this.past.shift(); this.undone = this.future; this.future = []; }
  /** Nothing changed after all: redo stays too. */
  unmark(): void { this.past.pop(); this.future = this.undone; }
  undo(): boolean { return this.travel(this.past, this.future); }
  redo(): boolean { return this.travel(this.future, this.past); }
  private travel(from: Snap[], to: Snap[]): boolean {
    const s = from.pop();
    if (!s) return false;
    to.push(this.snap());
    Object.assign(this.doc, s);
    this.restored();
    return true;
  }
  private add(c: Caption): void { c.id = newId(); c.mediaId = this.mediaId; this.doc.manualCaptions.push(c); }

  /** These take the place of every caption inside the clip's range (one undo step). */
  replaceAll(caps: readonly Caption[]): void {
    this.mark();
    const gone = new Set(this.inClip);
    this.doc.manualCaptions = this.doc.manualCaptions.filter(c => !gone.has(c));
    caps.forEach(c => this.add(c));
  }
  /** undoPoint false = goes on with the step before (a drag). */
  rearrange(caps: readonly Caption[], undoPoint: boolean): void {
    if (undoPoint) this.mark();
    this.doc.manualCaptions = this.doc.manualCaptions.filter(c => c.mediaId !== this.mediaId);
    for (const c of caps) if (c.id) this.doc.manualCaptions.push(c); else this.add(c);
  }
  /** The selected caption, or the one under the playhead, or the last one when the playhead is past them all. */
  delete(id: string | null, t: number): string | null {
    const caps = this.captions;
    if (!caps.length) return 'No captions to delete';
    let c = id ? this.find(id) : activeAt(caps, t);
    if (!c && !id) { c = caps.reduce((a, b) => (b.end > a.end ? b : a)); if (c.end > t + 1e-6) return 'Move the playhead onto a caption to delete it'; }
    if (!c) return 'That caption no longer exists';
    this.mark();
    this.doc.manualCaptions = this.doc.manualCaptions.filter(x => x !== c);
    return null;
  }

  /** Words out of one caption, one undo step; the id of what is left of it, null = nothing. */
  deleteWords(id: string, gone: ReadonlySet<number>): string | null {
    const c = this.find(id);
    if (!c || !gone.size) return id;
    this.mark();
    const parts = withoutWords(c, gone);
    this.doc.manualCaptions = this.doc.manualCaptions.flatMap(x => (x === c ? parts : [x]));
    return parts[0]?.id ?? null;
  }

  // One undo point at grab, dropped again when nothing changed.
  beginTrim(id: string, wordCut = 0, side: Edge = 'start'): boolean {
    this.endTrim(false);
    const c = this.find(id);
    if (!c || wordCut >= Math.max(1, wordCount(c))) return false;
    const future = this.future;
    this.mark();
    this.trim = { c, was: clone(c), cut: wordCut, side: wordCut && hasGap(c, wordCut) ? side : null, future };
    return true;
  }
  moveTrim(edge: Edge, t: number): void {
    const s = this.trim;
    if (!s) return;
    if (s.cut) { moveCut(s.c, s.cut, t, s.side); return; }
    [s.c.start, s.c.end] = trimCaption(this.captions, s.c, edge, t, edge === 'start' ? s.was.start : s.c.start, edge === 'end' ? s.was.end : s.c.end, this.floor, this.ceiling);
  }
  endTrim(commit: boolean): boolean {
    const s = this.trim;
    this.trim = null;
    if (!s) return false;
    if (!commit) Object.assign(s.c, { start: s.was.start, end: s.was.end, wordCuts: s.was.wordCuts, wordEnds: s.was.wordEnds });
    const changed = JSON.stringify(s.c) !== JSON.stringify(s.was);
    if (!changed) { this.past.pop(); this.future = s.future; }
    return changed;
  }
}

// ---------------------------------------------------------------- silences heard in a waveform
function percentile(v: number[], q: number): number { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * q))]!; }
export function findSilences(peaks: Float32Array, perSecond: number): Gap[] {
  const n = peaks.length, gaps: Gap[] = [];
  if (n < 2) return gaps;
  const half = Math.max(1, Math.round(0.02 * perSecond)), raw = Array.from(peaks, p => 20 * Math.log10(Math.abs(p) + 1e-6)), db: number[] = [];
  for (let i = 0; i < n; i++) { let s = 0, k = 0; for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) { s += raw[j]!; k++; } db.push(s / k); }
  const file = percentile(db, 0.9) - 22, around = Math.max(1, Math.round(1.5 * perSecond)), step = Math.max(1, Math.round(0.1 * perSecond));
  let local = 0, from = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && i % step === 0) local = percentile(db.slice(Math.max(0, i - around), Math.min(n, i + around + 1)), 0.8) - 12;
    if (i < n && (db[i]! < file || db[i]! < local)) { if (from < 0) from = i; continue; }
    if (from >= 0 && (i - from) / perSecond >= 0.3 - 1e-9) gaps.push({ start: from / perSecond, end: i / perSecond });
    from = -1;
  }
  return gaps;
}
