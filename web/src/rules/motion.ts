// How a caption's text stands at one moment: transitions and word by word. Ported from the app's CaptionMotion,
// CaptionWordEffects and TranslationMatch. Pure, so preview and export give the same picture.
import type { Caption, ProjectDocument } from '../model/document.ts';
import { NONE, TOGETHER, resolveEffect, usesColour, type Effect } from './effects.ts';
import type { Look } from './follow.ts';
import { clamp } from './timeline.ts';
import { WAVE, waveAt, type Said, type Wave } from './wave.ts';

/** Moves are in the piece's own unit (a word: its font size). Angle in degrees. */
export interface Pose { alpha: number; x: number; y: number; sx: number; sy: number; angle: number }
export const REST: Readonly<Pose> = Object.freeze({ alpha: 1, x: 0, y: 0, sx: 1, sy: 1, angle: 0 });
const mul = (a: Pose, b: Pose): Pose => ({ alpha: a.alpha * b.alpha, x: a.x + b.x, y: a.y + b.y, sx: a.sx * b.sx, sy: a.sy * b.sy, angle: a.angle + b.angle });
const rest = (p: Partial<Pose> = {}): Pose => ({ ...REST, ...p });

const outBack = (t: number) => Math.max(0, 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2);
const outElastic = (t: number) => 1 + 2 ** (-9 * t) * Math.sin((t * 9 - 0.75) * ((2 * Math.PI) / 3));
function outBounce(t: number): number {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75;
  if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375;
  return n * (t - 2.625 / d) ** 2 + 0.984375;
}
/** One effect at progress 0 (not there) to 1 (in place). Leaving runs it backwards, a direction carries on the same way. */
export function poseOf(effect: string, progress: number, leaving: boolean): Pose {
  if (effect === NONE || !effect || progress >= 1 - 1e-6) return rest();
  const t = Math.max(0, progress);
  if (t <= 1e-6) return rest({ alpha: 0 });
  const eased = 1 - (1 - t) ** 3, left = 1 - eased, way = leaving ? -left : left, quick = Math.min(1, t * 3), a = eased;
  const zoom = (s: number, alpha = a) => rest({ alpha, sx: s, sy: s });
  switch (effect) {
    case 'Appear': return rest();
    case 'Slide up': return rest({ alpha: a, y: way });
    case 'Slide down': return rest({ alpha: a, y: -way });
    case 'Slide left': return rest({ alpha: a, x: way * 1.5 });
    case 'Slide right': return rest({ alpha: a, x: -way * 1.5 });
    case 'Zoom in': return zoom(1 - 0.6 * way);
    case 'Zoom out': return zoom(1 + 0.6 * way);
    case 'Pop': return zoom(outBack(t), quick);
    case 'Bounce': return rest({ alpha: quick, y: -1.5 * (1 - outBounce(t)) });
    case 'Elastic': return zoom(outElastic(t), quick);
    case 'Spin': return { ...zoom(eased), angle: -180 * way };
    case 'Swing': return rest({ alpha: quick, angle: 28 * (1 - t) * Math.cos(t * Math.PI * 3) });
    case 'Roll': return rest({ alpha: a, x: way * 2, angle: 90 * way });
    case 'Flip': return rest({ alpha: quick, sx: eased });
    case 'Unfold': return rest({ alpha: quick, sy: eased });
    case 'Stretch': return rest({ alpha: a, sx: 1 + 0.8 * left, sy: 1 - 0.5 * left });
    case 'Flicker': return rest({ alpha: Math.floor(t * 8) % 2 === 0 ? 0.25 + 0.5 * t : 1 });
    case 'Soft zoom': return zoom(1 - 0.04 * way);
    case 'Settle': return zoom(1 + 0.06 * left, quick);
    default: return rest({ alpha: a });
  }
}

const hump = (t: number, len: number) => (t <= 0 || t >= len ? 0 : Math.sin((Math.PI * t) / len));
function highlighted(kind: string, level: number, age: number): Pose {
  if (kind === 'Dim others') return rest({ alpha: 0.3 + 0.7 * level });
  if (kind === 'Only this word') return rest({ alpha: level });
  if (level <= 0) return rest();
  switch (kind) {
    case 'Grow': return rest({ sx: 1 + 0.18 * level, sy: 1 + 0.18 * level });
    case 'Pop': { const s = 1 + level * (0.08 + 0.27 * hump(age, 0.3)); return rest({ sx: s, sy: s }); }
    case 'Lift': return rest({ y: -0.22 * level });
    case 'Bounce': return rest({ y: -level * (0.35 * hump(age, 0.3) + 0.14 * hump(age - 0.3, 0.2)) });
    case 'Swing': return rest({ angle: level * 11 * Math.exp(-3.5 * age) * Math.sin(age * 16) });
    default: return rest();
  }
}
const oneByOneTime = (time: number, n: number, len: number) => Math.max(0.001, Math.min(time * (1 + 0.5 * Math.max(0, n - 1)), len * 0.6));
function oneByOne(time: number, i: number, n: number, len: number): [number, number] {
  const each = oneByOneTime(time, n, len) / (1 + 0.5 * Math.max(0, n - 1));
  return [i * each * 0.5, each];
}

const on = (e: Effect, key: string): boolean => e.raw(key) !== NONE && e.raw(key) !== '';
export interface Side { poses: Pose[]; marks: number[]; colours: string[]; /** Belongs to the same recited word as the next piece. */ joined: boolean[]; /** Glow wave: where its edge is. */ wave?: Wave }
export interface Motion { arabic: Pose; translation: Pose; ar: Side; tr: Side; sign: Pose; signMark: number; signColour: string; highlight: string; moving: boolean; /** Where the follow camera is. */ follow?: Look }

export class Motions {
  readonly transition: Effect; readonly words: Effect;
  constructor(doc: ProjectDocument, c: Caption | null) { this.transition = resolveEffect(doc, 'transition', c); this.words = resolveEffect(doc, 'words', c); }
  get wordsOn(): boolean { const w = this.words; return (on(w, 'appear') || on(w, 'highlight') || on(w, 'leave')) && (w.raw('arabic') !== 'Off' || w.raw('translation') !== 'Off'); }
  get splitsTranslation(): boolean { return this.wordsOn && this.words.raw('translation') !== 'Off'; }
  get any(): boolean { return this.wordsOn || on(this.transition, 'in') || on(this.transition, 'out'); }

  private colour(i: number): string {
    const w = this.words;
    return w.raw('accents') !== 'Off' && i % 2 === 1 ? w.raw(Math.floor(i / 2) % 2 === 0 ? 'accent1' : 'accent2') : w.raw('colour');
  }
  /** local = seconds since the caption's start; starts = when each drawn piece is recited. The ayah number moves and lights up as one with the last word. */
  at(local: number, length: number, starts: readonly number[], trStarts: readonly number[], said?: readonly Said[]): Motion {
    const s = this.transition, w = this.words, anyWords = this.wordsOn;
    const ar = this.side(anyWords && w.raw('arabic') !== 'Off' ? starts : [], local, length);
    const tr = this.side(anyWords && w.raw('translation') !== 'Off' ? trStarts : [], local, length);
    ar.colours = ar.poses.map((_, i) => this.colour(i));
    tr.colours = tr.poses.map((_, i) => { const k = starts.findIndex(x => Math.abs(x - trStarts[i]!) < 1e-6); return k >= 0 ? this.colour(k) : w.raw('colour'); });
    if (w.raw('highlight') === WAVE) for (const [side, at, how] of [[ar, starts, said], [tr, trStarts, undefined]] as const) if (side.poses.length) { const e = waveAt(at, how, local, length); side.wave = { ...e, tail: w.raw('reach') === 'All recited words' ? 0 : e.tail, number: w.raw('number') !== 'Off', soft: w.num('waveSoft') / 100, glow: w.num('waveGlow') / 100, rest: w.num('waveRest') / 100 }; }
    const last = ar.poses.length - 1, number = w.raw('number') !== 'Off';
    const m: Motion = {
      arabic: rest(), translation: rest(), ar, tr, highlight: w.raw('highlight'), moving: this.any,
      sign: last < 0 ? rest() : number || !on(w, 'highlight') ? ar.poses[last]! : mul(this.moves(last, starts, local, length).pose, highlighted(w.raw('highlight'), 0, 0)),
      signMark: last >= 0 && number ? ar.marks[last]! : 0, signColour: last >= 0 ? ar.colours[last]! : '',
    };
    const inS = on(s, 'in') ? s.num('inTime') : 0, outS = on(s, 'out') ? s.num('outTime') : 0, squeeze = inS + outS > length ? length / (inS + outS) : 1;
    const alone = s.raw('layer') !== TOGETHER; // else the whole frame moves, text and all
    const move = (pose: Pose, own: 'appear' | 'leave') => { // text whose words come or go on their own is not moved as well
      if (s.raw('arabic') !== 'Off' && !(ar.poses.length && on(w, own))) m.arabic = mul(m.arabic, pose);
      if (s.raw('translation') !== 'Off' && !(tr.poses.length && on(w, own))) m.translation = mul(m.translation, pose);
    };
    if (inS && alone) move(poseOf(s.raw('in'), local / Math.max(0.001, inS * squeeze), false), 'appear');
    if (outS && alone) { const t = Math.max(0.001, outS * squeeze); move(poseOf(s.raw('out'), 1 - (local - (length - t)) / t, true), 'leave'); }
    return m;
  }

  private side(starts: readonly number[], local: number, length: number): Side {
    const out: Side = { poses: [], marks: [], colours: [], joined: [] }, w = this.words, h = w.raw('highlight');
    starts.forEach((start, i) => {
      const { pose, next, last } = this.moves(i, starts, local, length);
      let p = pose, mark = 0;
      if (on(w, 'highlight')) {
        const want = w.num('ramp') || 0.12, ramp = want > 0.12 + 1e-6 ? want : Math.min(want, Math.max(0.02, (next - start) * 0.5));
        let level = clamp((local - start) / ramp, 0, 1);
        if (w.raw('reach') !== 'All recited words' && !last) level *= 1 - clamp((local - next) / ramp, 0, 1);
        p = mul(p, highlighted(h, level, local - start));
        if (usesColour(h)) mark = level;
      }
      out.poses.push(p);
      out.marks.push(mark);
      out.joined.push(i + 1 < starts.length && Math.abs(start - starts[i + 1]!) < 1e-6);
    });
    return out;
  }
  /** A turn lasts until the next LATER start, so pieces sharing a start move as one. */
  private moves(i: number, starts: readonly number[], local: number, length: number): { pose: Pose; next: number; last: boolean } {
    const w = this.words, n = starts.length, start = starts[i]!, times = [...new Set(starts)].sort((a, b) => a - b), turn = times.findIndex(t => Math.abs(t - start) < 1e-6);
    const last = turn >= times.length - 1, next = last ? length : times[turn + 1]!;
    let p = rest();
    if (on(w, 'appear')) {
      let begin = start, time = Math.min(w.num('appearTime'), Math.max(0.1, next - start));
      if (w.raw('appearWhen') === 'One by one') [begin, time] = oneByOne(w.num('appearTime'), i, n, length);
      p = mul(p, poseOf(w.raw('appear'), (local - begin) / time, false));
    }
    if (on(w, 'leave')) {
      const want = w.num('leaveTime');
      let begin: number, time: number;
      if (w.raw('leaveWhen') === 'One by one') { [begin, time] = oneByOne(want, i, n, length); begin += length - oneByOneTime(want, n, length); }
      else if (!last) { begin = next; time = Math.min(want, Math.max(0.1, (times[turn + 2] ?? length) - next)); }
      else { time = Math.min(want, Math.max(0.1, (length - start) * 0.5)); begin = length - time; }
      p = mul(p, poseOf(w.raw('leave'), 1 - (local - begin) / time, true));
    }
    return { pose: p, next, last };
  }
}

/** How the whole frame stands: caption transitions move the video and the text as one. Where the captions change, the
 * old picture leaves and the next one arrives. t = media seconds; null = at rest. */
export function framePose(doc: ProjectDocument, caps: readonly Caption[], t: number): Pose | null {
  if (!caps.length) return null;
  let i = -1;
  while (i + 1 < caps.length && caps[i + 1]!.start <= t) i++;
  const c = caps[i], next = caps[i + 1], inside = !!c && t < c.end, gap = (a?: Caption, b?: Caption) => !!a && (!b || b.start - a.end > 0.05);
  const of = (x: Caption) => { const e = resolveEffect(doc, 'transition', x); return e.raw('layer') === TOGETHER ? { in: e.raw('in'), inTime: e.num('inTime'), out: e.raw('out'), outTime: e.num('outTime') } : null; };
  const leaves = inside && !gap(c, next) ? next!.start : inside ? c.end : next?.start ?? Infinity, came = inside ? c.start : c?.end ?? -Infinity, room = Math.max(0.02, leaves - came);
  const a = c && of(c), b = inside ? a : next && of(next); // after a caption that left with the picture, the picture comes back
  let p: Pose | null = null;
  if (a && a.in !== NONE && (inside || a.out !== NONE)) { const len = Math.min(a.inTime, room / 2); if (t - came < len) p = poseOf(a.in, (t - came) / len, false); }
  if (b && b.out !== NONE && Number.isFinite(leaves)) { const len = Math.min(b.outTime, room / 2), left = leaves - t; if (left < len) p = mul(p ?? rest(), poseOf(b.out, left / len, true)); }
  return p;
}

export type Part = 'in' | 'out' | 'wordsIn' | 'wordsHighlight' | 'wordsOut' | 'follow';
/** The stretch of the caption (seconds after its start) that shows a part once. */
export function demo(part: Part, m: Motions, length: number, starts: readonly number[]): [number, number] {
  const n = starts.length, w = m.words, s = m.transition;
  switch (part) {
    case 'in': return [0, Math.min(length, s.num('inTime'))];
    case 'out': return [Math.max(0, length - s.num('outTime') - 0.25), length + 0.25];
    case 'wordsIn': return [0, Math.min(8, length, w.raw('appearWhen') !== 'One by one' && n ? starts[n - 1]! + w.num('appearTime') : oneByOneTime(w.num('appearTime'), n, length))];
    case 'wordsOut': return w.raw('leaveWhen') === 'One by one' ? [Math.max(0, length - oneByOneTime(w.num('leaveTime'), n, length) - 0.25), length + 0.25] : [0, Math.min(8, length + 0.25)];
    case 'follow': return [0, Math.min(14, length + 0.2)];
    default: return [0, Math.min(8, length)];
  }
}

// ---------------------------------------------------------------- which recited word each translation word belongs to
export const tokens = (text: string): string[] => text.split(/\s+/).filter(Boolean);
const STOPS = ',;.:،؛۔!?؟';
const SAME: Record<string, string> = { entirely: 'gracious', beneficent: 'gracious', compassionate: 'gracious', especially: 'merciful' };
const plain = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{Nd}]/gu, '');
function alike(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b || SAME[a] === b) return 1;
  const shorter = Math.min(a.length, b.length);
  let k = 0;
  while (k < shorter && a[k] === b[k]) k++;
  return k >= 4 && k >= 0.6 * shorter && k >= 0.45 * Math.max(a.length, b.length) ? 0.75 : 0;
}
/** The recited word of each token, through the bundled word meanings; null when too little matches to tell. */
export function align(toks: readonly string[], meanings: readonly string[] | null): number[] | null {
  const n = toks.length, words = meanings?.length ?? 0;
  if (!n || !words) return null;
  const count = (list: string[]) => list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());
  const t = toks.map(plain), m = meanings!.map(x => tokens(x).map(plain)), seen = count(t), has = count(m.flat());
  const total = t.reduce((s, x) => s + Math.max(1, x.length), 0), totalM = meanings!.reduce((s, x) => s + Math.max(1, x.length), 0);
  let before = 0;
  const place = meanings!.map(x => { const len = Math.max(1, x.length), at = (before + len / 2) / totalM; before += len; return at; });
  let best = new Array<number>(words).fill(0);
  const back: number[][] = [];
  let matched = 0, real = 0;
  before = 0;
  for (let i = 0; i < n; i++) {
    const w = t[i]!, len = Math.max(1, w.length), at = (before + len / 2) / total;
    before += len;
    const like = m.map(list => Math.max(0, ...list.map(o => alike(w, o)))), hits = like.filter(x => x > 0).length;
    if (w) { real++; if (hits) matched++; }
    const repeated = Math.max(1, seen.get(w)! / Math.max(1, has.get(w) ?? 0));
    const weight = hits ? Math.min(w.length, 6) / 2 / Math.sqrt(hits) / repeated ** 3 : 0;
    const step = i > 0 && STOPS.includes(toks[i - 1]!.at(-1)!) ? 0.1 : 0.6;
    const next: number[] = [], from: number[] = [];
    for (let k = 0; k < words; k++) {
      let cost = 0;
      if (w) {
        cost = (hits === 1 && repeated <= 1 && like[k]! > 0 ? 1.2 : 2.5) * Math.abs(at - place[k]!) - weight * like[k]!;
        if (hits && !like[k]) cost += 0.3;
        if (!m[k]!.length) cost += 0.4;
      }
      if (i === 0) { next.push(cost + 0.15 * k); from.push(k); continue; }
      let least = best[k]!, src = k;
      for (let j = 0; j < words; j++) {
        if (j === k) continue;
        const c = best[j]! + step + (j < k ? 0.12 * (k - j - 1) : 0.5 + 0.12 * (j - k - 1));
        if (c < least) { least = c; src = j; }
      }
      next.push(least + cost);
      from.push(src);
    }
    best = next;
    back.push(from);
  }
  if (matched * 4 < real) return null;
  const out = new Array<number>(n);
  let k = best.indexOf(Math.min(...best));
  for (let i = n - 1; i >= 0; i--) { out[i] = k; if (i > 0) k = back[i]![k]!; }
  return out;
}
export function wordsOfTokens(toks: readonly string[], glosses: readonly string[] | null, meanings: readonly string[] | null): number[] | null {
  if (!glosses) return align(toks, meanings);
  const of = glosses.flatMap((g, k) => tokens(g).map(() => k));
  return of.length === toks.length ? of : null;
}
/** When each piece of the translation shows. Unknown words are shared out along the recitation by length. */
export function translationStarts(toks: readonly string[], of: readonly number[] | null, edges: readonly number[], ends: readonly number[], drawn: readonly number[]): number[] {
  const words = ends.length;
  if (!toks.length || !words) return [];
  const total = toks.reduce((n, t) => n + t.length, 0), voiced = ends.reduce((n, e, k) => n + e - edges[k]!, 0);
  let before = 0, passed = 0, word = 0;
  return toks.map((t, i) => {
    if (of) word = clamp(of[i]!, 0, words - 1);
    else {
      const at = (voiced * (before + t.length * 0.5)) / total;
      while (word < words - 1 && at >= passed + ends[word]! - edges[word]! - 1e-9) { passed += ends[word]! - edges[word]!; word++; }
      before += t.length;
    }
    const start = edges[word]! - edges[0]!;
    return drawn.findLast(d => d <= start + 1e-9) ?? start;
  });
}
