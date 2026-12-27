// Follow camera (web only): while an ayah is recited the camera goes close to the words being said, one after another, by
// their own times. It looks at the TEXT; the camera of the video is rules/camera.ts. Pure: preview and export are the same.
import type { Effect } from './effects.ts';
import { between, type Shot } from './camera.ts';
import { ease } from './moves.ts';
import { clamp } from './timeline.ts';

/** A drawn word on the canvas (px), when it is said (seconds after the caption's start) and its line. */
export interface Word { x: number; y: number; w: number; h: number; line: number; start: number }
/** The words the camera shows together. */
export interface Stop { from: number; to: number; start: number; shot: Shot }
export interface Plan { stops: Stop[]; length: number; /** Seconds of the whole ayah at both ends. */ first: number; last: number; move: string }
export interface Look { shot: Shot; /** How far it is in: 0 = the whole ayah as it stands. */ on: number; /** How much each word is meant now, 0..1. */ lit: number[]; /** The stop it is at. */ stop: number; /** 0..1 since it left the one before. */ change: number }
export const WHOLE: Readonly<Shot> = { x: 0.5, y: 0.5, zoom: 1, angle: 0 };
/** Nothing is looked at for less: shorter words go together with their neighbour. */
const LEAST = 0.35, WIDE = 0.84, HIGH = 0.5, GLIDE = 0.55, JUMP = 0.16;
/** Where the words stand on the screen: a little above the middle, the translation is below. */
const EYE = 0.46;
export const FOLLOW_BY = ['Every word', '2 words', '3 words', 'Line by line'] as const;
export const FOLLOW_MOVE = ['Smooth', 'Quick', 'Always moving'] as const;

/** From one stop to the next; a long way (another line) pulls back a little on the way, so that the words stay in sight (not in a quick jump: it would flicker). */
function go(a: Shot, b: Shot, k: number): Shot {
  const s = between(a, b, k), z = Math.min(a.zoom, b.zoom), far = clamp(Math.hypot((b.x - a.x) * z, (b.y - a.y) * z) - 0.7, 0, 1);
  return { ...s, zoom: Math.max(1, s.zoom * (1 - 0.38 * far * Math.sin(Math.PI * k))) };
}
export function planOf(words: readonly Word[], length: number, W: number, H: number, e: Effect): Plan {
  const by = e.raw('followBy'), many = by === FOLLOW_BY[1] ? 2 : by === FOLLOW_BY[2] ? 3 : 1, lines = by === FOLLOW_BY[3];
  // Words with one start are one recited word; then as many as asked for, never across a line.
  let groups: { from: number; to: number; start: number; count: number }[] = [];
  words.forEach((w, i) => {
    const g = groups.at(-1), same = !!g && words[g.from]!.line === w.line;
    if (g && same && (Math.abs(words[i - 1]!.start - w.start) < 1e-6 || lines || g.count < many)) { if (Math.abs(words[i - 1]!.start - w.start) >= 1e-6) g.count++; g.to = i; } else groups.push({ from: i, to: i, start: w.start, count: 1 });
  });
  const until = (i: number) => groups[i + 1]?.start ?? length;
  for (let i = 0; i < groups.length;) { // too short to look at: with the next one of its line, else with the one before
    const g = groups[i]!, next = groups[i + 1], prev = groups[i - 1], line = (x?: { from: number }) => x && words[x.from]!.line;
    if (until(i) - g.start >= LEAST) { i++; continue; }
    if (next && line(next) === line(g)) { groups.splice(i, 2, { from: g.from, to: next.to, start: g.start, count: g.count + next.count }); continue; }
    if (prev && line(prev) === line(g)) { groups.splice(i - 1, 2, { from: prev.from, to: g.to, start: prev.start, count: prev.count + g.count }); i = Math.max(0, i - 1); continue; }
    i++;
  }
  const stops = groups.map(({ from, to, start }): Stop => {
    const part = words.slice(from, to + 1), x0 = Math.min(...part.map(w => w.x)), x1 = Math.max(...part.map(w => w.x + w.w)), y0 = Math.min(...part.map(w => w.y)), y1 = Math.max(...part.map(w => w.y + w.h));
    const zoom = Math.max(1, Math.min(e.num('followZoom') / 100, (W * WIDE) / Math.max(1, x1 - x0), (H * HIGH) / Math.max(1, y1 - y0)));
    return { from, to, start, shot: { x: (x0 + x1) / 2 / W, y: (y0 + y1) / 2 / H + (0.5 - EYE) / zoom, zoom, angle: 0 } };
  });
  const a = e.num('followStart'), b = e.num('followEnd'), k = a + b > length * 0.5 ? (length * 0.5) / (a + b) : 1;
  return { stops, length, first: a * k, last: b * k, move: e.raw('followMove') };
}
/** Where the camera is at a moment (seconds after the caption's start); null = nothing to follow. */
export function lookAt(p: Plan, t: number, words: number): Look | null {
  const { stops } = p, n = stops.length;
  if (!n) return null;
  const moving = p.move === FOLLOW_MOVE[2], end = (i: number) => stops[i + 1]?.start ?? p.length;
  // It leaves a little early, so that a word stands still when it is said; never before it has come to the last one.
  const glide = (i: number) => { const room = Math.min(stops[i]!.start - stops[i - 1]!.start, end(i) - stops[i]!.start); return p.move === FOLLOW_MOVE[1] ? Math.min(JUMP, room * 0.6) : Math.min(GLIDE, room * 0.8); };
  const leaves = (i: number) => stops[i]!.start - glide(i) * 0.6;
  let i = 0;
  while (i + 1 < n && t >= leaves(i + 1)) i++;
  const s = stops[i]!, long = i ? glide(i) : 0, change = i && long > 0 ? clamp((t - leaves(i)) / long, 0, 1) : 1, k = ease('Smooth', change);
  let shot = i ? (p.move === FOLLOW_MOVE[1] ? between : go)(stops[i - 1]!.shot, s.shot, k) : s.shot;
  if (moving) { // through the middle of each stop, never standing
    const mid = (q: number) => (stops[q]!.start + end(q)) / 2, q = t < mid(0) ? 0 : stops.findLastIndex((_, x) => mid(x) <= t), next = stops[q + 1];
    shot = t < mid(0) || !next ? stops[q]!.shot : go(stops[q]!.shot, next.shot, ease('Smooth', (t - mid(q)) / (mid(q + 1) - mid(q))));
    shot = { ...shot, zoom: shot.zoom * (1 + 0.06 * clamp(t / p.length, 0, 1)) };
  }
  // The whole ayah stands for a moment, then the camera comes (or has gone back before the end).
  const come = p.first > 0 ? ease('Smooth', (t - p.first * 0.35) / (p.first * 0.65)) : 1, back = p.last > 0 ? 1 - ease('Smooth', (t - (p.length - p.last)) / (p.last * 0.7)) : 1, on = clamp(Math.min(come, back), 0, 1);
  const lit = Array.from({ length: words }, (_, w) => (w >= s.from && w <= s.to ? k : i && w >= stops[i - 1]!.from && w <= stops[i - 1]!.to ? 1 - k : 0));
  return { shot: on >= 1 ? shot : between(WHOLE, shot, on), on, lit, stop: i, change: k };
}
/** Ready styles: they only set the settings. */
export const FOLLOWS: Record<string, Record<string, string>> = {
  Calm: { followZoom: '220', followBy: '2 words', followMove: 'Smooth', followStart: '1', followEnd: '1', followOthers: 'Dimmed', followBack: 'Still', followTr: 'At the bottom' },
  Focus: { followZoom: '320', followBy: 'Every word', followMove: 'Smooth', followStart: '0.6', followEnd: '0.8', followOthers: 'Hidden', followBack: 'A little depth', followTr: 'Meaning of the word' },
  Energetic: { followZoom: '300', followBy: 'Every word', followMove: 'Quick', followStart: '0', followEnd: '0.5', followOthers: 'Blurred', followBack: 'A little depth', followTr: 'Hidden' },
};
export const followName = (e: Effect): string => (e.raw('follow') !== 'On' ? 'Off' : Object.keys(FOLLOWS).find(n => Object.entries(FOLLOWS[n]!).every(([k, v]) => e.raw(k) === v)) ?? '');
