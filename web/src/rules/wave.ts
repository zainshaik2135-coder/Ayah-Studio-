// Highlight `Glow wave`: the colour runs through the letters as they are recited, with a soft edge, its light with it.
// Where the edge stands at one moment; pure, so preview and export give the same picture. Drawn in render/waveDraw.ts.
import { clamp } from './timeline.ts';

export const WAVE = 'Glow wave';
/** How a word is said: when it ends, and how far through its letters the voice is, as [part of its time, part of the word]. */
export interface Said { end: number; way?: [number, number][] }
/** Where the edge is: whole numbers = words done, the rest = how far through the next one. `turns` = which one each piece is. */
export interface Wave { front: number; tail: number; turns: number[]; number: boolean; soft: number; glow: number; rest: number }

/** The way through a word from its letters as AI captions store them: [characters, start 0..1] for each. */
export function wayOf(letters: readonly number[] | undefined): [number, number][] | undefined {
  if (!letters || letters.length < 4) return undefined;
  let total = 0, done = 0, last = 0;
  for (let i = 0; i < letters.length; i += 2) total += letters[i]!;
  if (!(total > 0)) return undefined;
  const out: [number, number][] = [[0, 0]];
  for (let i = 0; i + 1 < letters.length; i += 2) { const t = clamp(letters[i + 1]!, 0, 1); if (i && t > last + 1e-4) { out.push([t, done / total]); last = t; } done += letters[i]!; }
  if (last < 1) out.push([1, 1]); else out[out.length - 1] = [1, 1];
  return out;
}
export function along(way: readonly [number, number][] | undefined, t: number): number {
  if (!way) return clamp(t, 0, 1);
  const k = way.findIndex(p => p[0] >= t);
  if (k < 0) return 1;
  if (k === 0) return 0;
  const [a, x] = way[k - 1]!, [b, y] = way[k]!;
  return x + ((y - x) * (t - a)) / Math.max(1e-6, b - a);
}
const SOFTLY = 0.1, LEAVES = 0.45;
/** starts = when each piece is said, in seconds of the caption; pieces with one start are said as one. */
export function waveAt(starts: readonly number[], said: readonly (Said | undefined)[] | undefined, local: number, length: number): { front: number; tail: number; turns: number[] } {
  const times = [...new Set(starts)].sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1]! > 1e-6), n = times.length;
  const turns = starts.map(s => times.findIndex(t => Math.abs(t - s) < 1e-6)), own = times.map((_, k) => said?.filter((_, i) => turns[i] === k) ?? []);
  const ends = times.map((t, k) => { const next = times[k + 1] ?? length - Math.min(0.2, (length - t) * 0.2), e = Math.max(0, ...own[k]!.map(s => s?.end ?? 0)); return e > t + 0.05 ? Math.min(e, next) : next; }); // the last one is done a little before the caption goes
  const raw = (t: number) => { let k = n - 1; while (k >= 0 && times[k]! > t) k--; return k < 0 ? 0 : k + along(own[k]!.length === 1 ? own[k]![0]?.way : undefined, (t - times[k]!) / Math.max(1e-3, ends[k]! - times[k]!)); };
  let front = 0, tail = 0;
  for (let i = -4; i <= 4; i++) front += raw(local + (i / 4) * SOFTLY) / 9; // no jerk where a letter or a word begins
  for (let k = 0; k + 1 < n && local >= times[k + 1]!; k++) { const from = times[k + 1]!; tail = k + clamp((local - from) / Math.max(0.05, Math.min(LEAVES, (times[k + 2] ?? length) - from)), 0, 1); }
  return { front, tail, turns };
}

/** A drawn piece: its line, left edge, width, and its turn (-1 = never lit). */
export interface Strip { line: number; x: number; w: number; turn: number }
/** Where the edge stands for each piece, in reading direction (`r` = x, or -x from right to left): lit up to `front`, no longer up to `tail`. */
export interface Edge { front: number; tail: number }
export function edges(strips: readonly Strip[], wave: Pick<Wave, 'front' | 'tail'>, rtl: boolean, soft: number): Edge[] {
  const at = strips.map(s => (rtl ? [-s.x - s.w, -s.x] : [s.x, s.x + s.w]) as [number, number]), used = strips.map((_, i) => i).filter(i => strips[i]!.turn >= 0);
  const wide = new Map<number, number>(), before = strips.map(() => 0);
  for (const i of used) { const t = strips[i]!.turn, was = wide.get(t) ?? 0; before[i] = was; wide.set(t, was + strips[i]!.w); }
  const done = (i: number, pos: number) => { const s = strips[i]!; return clamp((clamp(pos - s.turn, 0, 1) * wide.get(s.turn)! - before[i]!) / Math.max(1e-6, s.w), 0, 1); };
  const never = { front: -1e9, tail: -1e9 }, out: Edge[] = strips.map(() => never);
  // Words said in the order they stand: one edge for the whole line. A translation in another order: each word has its own.
  const inOrder = used.every((i, k) => !k || strips[i]!.turn >= strips[used[k - 1]!]!.turn), rows = new Map<number, number[]>();
  for (const i of used) { const key = inOrder ? strips[i]!.line : i; rows.set(key, [...(rows.get(key) ?? []), i]); }
  for (const row of rows.values()) {
    const cut = row.map((i, k) => (k ? (at[row[k - 1]!]![1] + at[i]![0]) / 2 : at[i]![0] - soft / 2)); cut.push(at[row.at(-1)!]![1] + soft / 2);
    const place = (pos: number, end: number) => { const to = (k: number) => (k === row.length ? cut[k]! + end : cut[k]!); for (let k = 0; k < row.length; k++) { const p = done(row[k]!, pos); if (p < 1) return cut[k]! + (to(k + 1) - cut[k]!) * p; } return to(row.length); };
    const e = { front: place(wave.front, 0), tail: place(wave.tail, soft / 2) - soft / 2 }; // the end keeps half an edge behind: the word that is said is lit up to where it begins
    for (const i of row) out[i] = e;
  }
  return out;
}
/** How much of the colour a place has. */
export function litAt(e: Edge, r: number, soft: number): number {
  const s = (f: number) => { const t = clamp((f - r) / Math.max(1e-6, soft) + 0.5, 0, 1); return t * t * (3 - 2 * t); };
  return Math.max(0, s(e.front) - s(e.tail));
}
