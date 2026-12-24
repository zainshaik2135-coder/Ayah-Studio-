// Tap captioning rules, ported from the app's TapTimer.cs. A tap = this segment (one word, N words or the whole ayah)
// ENDS now; the next one starts there, or where the voice starts again. Silences are the user's own. Pure.
import { NO_ITEM, type Gap, type TapItem, type TapMark, type TapTake } from '../model/document.ts';
import { TapText, isNone, itemAt, same, type Segment } from './captions.ts';
import type { Edge } from './timeline.ts';

/** The arrow held this long (real seconds) = silence until it is let go. */
export const HOLD = 0.35;
const RETAP = 0.35, FILL_WORDS = 12, BOUNCE = 0.06, MIN_WORD = 0.1, NEAR = 0.35;

interface Snap { taps: TapMark[]; gaps: Gap[]; cursor: TapItem }
interface Part { gap: boolean; i: number; start: number; end: number }
export interface Grab { taps: TapMark[]; gaps: Gap[]; segments: Segment[]; gap: boolean; index: number }
const endOf = (x: TapMark): number => (x.resized ? x.end : x.t);
const fix = (x: TapMark, start: number, end: number): TapMark => ({ ...x, resized: true, start, end });

export class TapTimer {
  taps: TapMark[] = [];
  gaps: Gap[] = [];
  cursor: TapItem = NO_ITEM;
  /** Earliest time the voice of the next word may start when it does not follow the one before; below 0 = it follows. */
  from = 0;
  /** Words per segment, 0 = the full ayah. */
  size = 1;
  pass = 0;
  private ids = 0;
  private past: Snap[] = [];
  private future: Snap[] = [];
  private readonly text: TapText;
  constructor(text: TapText) { this.text = text; }

  load(t: TapTake): void {
    this.taps = [...t.taps]; this.gaps = [...t.gaps]; this.cursor = t.cursor; this.from = t.from; this.size = t.size;
    this.past = []; this.future = [];
    this.ids = Math.max(0, ...t.taps.map(x => x.id));
    this.pass = Math.max(0, ...t.taps.map(x => x.pass));
  }
  save(t: TapTake): void { t.taps = [...this.taps]; t.gaps = [...this.gaps]; t.cursor = this.cursor; t.from = this.from; t.size = this.size; }

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  private now(): Snap { return { taps: this.taps, gaps: this.gaps, cursor: this.cursor }; }
  remember(): void { this.past.push(this.now()); this.future = []; }
  undo(): boolean {
    const s = this.past.pop();
    if (!s) return false;
    const gone = this.taps[s.taps.length];
    this.future.push(this.now());
    Object.assign(this, s);
    if (gone && this.from < 0) this.from = gone.from;
    return true;
  }
  redo(): boolean {
    const s = this.future.pop();
    if (!s) return false;
    this.past.push(this.now());
    Object.assign(this, s);
    return true;
  }
  /** A cancelled gesture: back to before it, with nothing to redo. */
  cancel(): void { if (this.undo()) this.future.pop(); }

  seeked(t: number): void { this.pass++; this.from = t; if (this.taps.length) this.cursor = NO_ITEM; }
  pick(i: TapItem): void { this.cursor = i; }
  back(t: number): boolean {
    const cur = this.next(t), kept = this.kept(t);
    const it = !isNone(cur) ? (cur.word > 0 ? itemAt(cur, cur.word - 1) : NO_ITEM) : kept > 0 ? this.taps[kept - 1]!.item : NO_ITEM;
    if (isNone(it)) return false;
    this.remember();
    this.cursor = it;
    return true;
  }
  /** Taps that stay when a word is tapped at t: later ones are redone. */
  kept(t: number): number {
    const i = this.taps.findIndex(x => !(endOf(x) <= t && (x.pass === this.pass || endOf(x) <= t - RETAP)));
    return i < 0 ? this.taps.length : i;
  }
  /** First word of the segment being recited at t. */
  next(t: number): TapItem {
    if (!isNone(this.cursor)) return this.cursor;
    const kept = this.kept(t);
    if (kept > 0) return this.text.follow(this.taps[kept - 1]!.item);
    const x = this.taps[0];
    return x ? itemAt(x.item, x.item.word - x.n + 1) : NO_ITEM;
  }
  /** The whole segment being recited: first and last word. */
  due(t: number): { first: TapItem; last: TapItem; n: number } | null {
    const first = this.next(t);
    if (isNone(first)) return null;
    const last = this.text.endOf(first, this.size);
    return { first, last, n: last.word - first.word + 1 };
  }

  /** Word `item` ended at t. Words between the expected one and this one share the time. */
  tap(item: TapItem, t: number, rate = 1): boolean {
    if (isNone(item)) return false;
    const kept = this.taps.slice(0, this.kept(t)), last = kept[kept.length - 1], due = this.next(t), words = this.text.book(item.book), size = this.size;
    if (last && t - endOf(last) < BOUNCE) return false;
    this.remember();
    let first = item.word;
    const near = !isNone(due) && due.book === item.book && item.word >= due.word
      && (item.word - due.word <= Math.max(FILL_WORDS, size - 1) || (size === 0 && words[due.word]!.ayah === words[item.word]!.ayah));
    if (near) first = due.word;
    else while (first > 0 && words[first - 1]!.ayah === words[item.word]!.ayah && (size === 0 || item.word - first + 1 < size)) first--;
    const from = last && same(this.text.follow(last.item), itemAt(item, first)) ? -1 : this.from;
    const parts: [number, number][] = [];
    for (let i = first; i <= item.word;) { const e = Math.min(item.word, this.text.endOf(itemAt(item, i), size).word); parts.push([i, e]); i = e + 1; }
    const at = share(parts.map(p => this.text.weight(item.book, p[0], p[1])), Math.max(last ? endOf(last) : 0, Math.max(0, from)), t, this.gaps);
    parts.forEach(([a, b], k) => kept.push({
      id: ++this.ids, t: at[k + 1] ?? t, rate, pass: this.pass, shared: k < parts.length - 1, from: k ? -1 : from,
      solo: size === 1, n: b - a + 1, item: itemAt(item, b), resized: false, start: 0, end: 0,
    }));
    this.taps = kept;
    this.cursor = NO_ITEM;
    this.from = -1;
    return true;
  }

  /** The arrow was held from a to b; a silence already there is only made longer. No undo step of its own. */
  silence(a: number, b: number): void {
    const on = this.gaps.filter(g => g.end > a && g.start < b);
    if (on.length) {
      const g0 = on[0]!.start, g1 = on[on.length - 1]!.end;
      a = a < g0 - NEAR ? a : g0;
      b = b > g1 + NEAR ? b : g1;
    }
    this.gaps = [...this.gaps.filter(g => !on.includes(g)), { start: a, end: b }].sort((x, y) => x.start - y.start);
  }
  /** A silence set with its button. Resized words keep their times by themselves, so they are cut here. */
  quiet(a: number, b: number): void {
    this.remember();
    this.silence(a, b);
    this.taps = this.taps.map(x => {
      if (!x.resized || x.n > 1 || x.end <= a || x.start >= b) return x;
      const l = a - x.start, r = x.end - b;
      return Math.max(l, r) < 0.05 ? x : l >= r ? fix(x, x.start, a) : fix(x, b, x.end);
    });
  }

  grab(segments: Segment[], gap: boolean, index: number): Grab { return { taps: this.taps, gaps: this.gaps, segments, gap, index }; }
  /** One edge moved to `at`. A touching neighbour gives or takes the time, else the edge moves alone up to it. */
  resize(g: Grab, edge: Edge, at: number, length: number): void {
    const all: Part[] = [...g.segments.map((w, i) => ({ gap: false, i, start: w.start, end: w.end })), ...g.gaps.map((x, i) => ({ gap: true, i, start: x.start, end: x.end }))];
    const me = all.find(x => x.gap === g.gap && x.i === g.index), end = edge === 'end';
    if (!me) return;
    const inner = (x: Part): Gap[] => (x.gap ? [] : g.gaps.filter(q => q.start > x.start + 0.02 && q.end < x.end - 0.02));
    const room = (x: Part): number => Math.min(MIN_WORD, x.end - x.start);
    const around = me.gap ? all.find(x => !x.gap && me.start > x.start + 0.02 && me.end < x.end - 0.02) : undefined;
    const others = all.filter(x => x !== me && x !== around);
    const right = others.filter(x => x.start >= me.end - 0.02).sort((a, b) => a.start - b.start)[0];
    const left = others.filter(x => x.end <= me.start + 0.02).sort((a, b) => b.end - a.end)[0];
    const n = end ? right : left, touch = !!n && Math.abs(end ? n.start - me.end : me.start - n.end) < 0.02;
    const mine = inner(me), its = touch ? inner(n!) : [];
    let lo: number, hi: number;
    if (end) {
      lo = (mine.at(-1)?.end ?? me.start) + room(me);
      hi = !n ? length : touch ? (its[0]?.start ?? n.end) - room(n) : n.start;
      if (around) hi = Math.min(hi, around.end - MIN_WORD);
    } else {
      hi = (mine[0]?.start ?? me.end) - room(me);
      lo = !n ? 0 : touch ? (its.at(-1)?.end ?? n.start) + room(n) : n.end;
      if (around) lo = Math.max(lo, around.start + MIN_WORD);
    }
    at = Math.min(hi, Math.max(lo, at));
    const taps = [...g.taps], gaps = [...g.gaps];
    const put = (x: Part, start: number, stop: number) => { if (x.gap) gaps[x.i] = { start, end: stop }; else taps[x.i] = fix(g.taps[x.i]!, start, stop); };
    if (me.gap) for (const x of [left, right]) if (x && !x.gap) put(x, x.start, x.end); // not pulled along by the moved silence
    put(me, end ? me.start : at, end ? at : me.end);
    if (touch) put(n!, end ? at : n!.start, end ? n!.end : at);
    this.taps = taps;
    this.gaps = gaps;
  }

  /** A deleted word leaves its time empty; a deleted silence goes to the words beside it. */
  remove(segments: Segment[], gap: boolean, i: number): void {
    this.remember();
    const taps = [...this.taps];
    if (!gap) {
      const next = segments[i + 1];
      if (next) taps[i + 1] = fix(taps[i + 1]!, next.start, next.end);
      taps.splice(i, 1);
      this.taps = taps;
      return;
    }
    const { start, end } = this.gaps[i]!;
    const p = segments.findIndex(w => Math.abs(w.end - start) < 0.02), q = segments.findIndex(w => Math.abs(w.start - end) < 0.02);
    if (p >= 0 && q >= 0 && taps[q]!.resized) { taps[p] = fix(taps[p]!, segments[p]!.start, end); this.taps = taps; }
    this.gaps = this.gaps.filter((_, k) => k !== i);
  }

  /** Taps as timed segments: shifted by the reaction time, ended where a nearby silence starts. */
  segments(delay: number, length: number): Segment[] {
    const out: Segment[] = [];
    let prev = 0;
    this.taps.forEach((x, n) => {
      const add = (start: number, end: number) => out.push({ id: x.id, item: x.item, n: x.n, solo: x.solo, shared: x.shared, start, end });
      if (x.resized) {
        const start = Math.max(prev, x.start);
        prev = Math.max(start + 0.05, x.end);
        add(start, prev);
        return;
      }
      const from = Math.min(Math.max(prev, Math.max(0, x.from)), Math.max(prev, x.t - 0.05));
      let end = x.shared ? x.t : x.t - delay * x.rate;
      for (const g of this.gaps) {
        if (g.start - NEAR > end) break;
        if (g.start > from + 0.05 && end < g.end + NEAR) { end = g.start; break; }
      }
      const next = this.taps[n + 1];
      end = Math.min(length, Math.max(from + 0.05, Math.min(end, next?.resized ? next.start : end)));
      if (x.n > 1) {
        const g = this.gaps.find(q => q.start <= from + 0.05 && q.end > from);
        add(g && g.end < end - 0.05 ? g.end : from, end);
      } else { // a single word never runs through a silence: it keeps its longest voiced part
        let best: [number, number] = [from, end], size = 0, at = from;
        for (const g of [...this.gaps, { start: end, end: Infinity }]) {
          if (g.end <= at) continue;
          const stop = Math.min(g.start, end);
          if (stop - at > size) { size = stop - at; best = [at, stop]; }
          if (g.start >= end) break;
          at = Math.max(at, g.end);
        }
        add(...best);
      }
      prev = end;
    });
    return out;
  }

  /** Where the segment being recited at t (not tapped yet) started; null = silence, or it is timed already. */
  live(segments: readonly Segment[], t: number, words: number): number | null {
    const last = segments.at(-1)?.end ?? 0;
    let start = Math.max(last, Math.max(0, this.from));
    if (segments.length && t < last) return null;
    for (const g of this.gaps) {
      if (g.start > t) break;
      if (g.end > start && (words === 1 || g.start <= start + 0.05)) start = Math.max(start, t < g.end ? t : g.end);
    }
    return start < t ? start : null;
  }
}

/** A silence put in at t ends there and reaches back to the segment before; over timed segments it takes the last `len` s. */
export function silenceBefore(gaps: readonly Gap[], segments: readonly Segment[], t: number, len = 0.5): number | null {
  const word = segments.filter(w => w.start < t - 0.2).at(-1), quiet = Math.max(0, ...gaps.filter(g => g.end <= t).map(g => g.end));
  const free = !segments.some(w => w.start < t && t < w.end) && (!word || word.end < t - 0.09);
  const start = Math.max(quiet, free ? word?.end ?? 0 : Math.max(t - len, word ? word.start + MIN_WORD : 0));
  return t - start >= 0.09 ? start : null;
}

/** Start times of words with these weights inside a..b, spread over the voiced time only. */
export function share(weights: readonly number[], a: number, b: number, gaps: readonly Gap[]): number[] {
  const voiced: [number, number][] = [];
  let at = a;
  for (const g of gaps) {
    if (g.end <= a || g.start >= b) continue;
    if (g.start > at) voiced.push([at, g.start]);
    at = Math.max(at, g.end);
  }
  if (at < b) voiced.push([at, b]);
  if (!voiced.length) voiced.push([a, b]);
  const total = voiced.reduce((n, v) => n + v[1] - v[0], 0), sum = weights.reduce((n, w) => n + w, 0);
  let done = 0;
  return weights.map(w => {
    let left = (total * done) / sum;
    done += w;
    for (const [v0, v1] of voiced) { if (left < v1 - v0 - 1e-9) return v0 + left; left -= v1 - v0; }
    return voiced[voiced.length - 1]![1];
  });
}

/** How late this user taps (real seconds): taps at a silence against where the voice ends. Null = fewer than 3. */
export function reaction(taps: readonly TapMark[], gaps: readonly Gap[]): number | null {
  const late: number[] = [];
  for (const g of gaps) {
    let best: number | null = null;
    for (const x of taps) {
      if (x.shared) continue;
      const d = (x.t - g.start) / x.rate;
      if (d > -0.4 && d < 0.9 && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    if (best !== null) late.push(best);
  }
  if (late.length < 3) return null;
  late.sort((a, b) => a - b);
  return Math.min(0.5, Math.max(-0.1, late[late.length >> 1]!));
}
