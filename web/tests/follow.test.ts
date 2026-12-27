// The camera that follows the recited words (rules/follow.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProject } from '../src/model/document.ts';
import { effectDef, resolveEffect, writeEffect } from '../src/rules/effects.ts';
import { FOLLOWS, followName, lookAt, planOf, type Word } from '../src/rules/follow.ts';

const W = 1080, H = 1920;
/** Right to left, 5 words a line, 160 px apart. */
const words = (starts: number[]): Word[] => starts.map((start, i) => ({ x: 860 - (i % 5) * 170, y: 700 + Math.floor(i / 5) * 200, w: 140, h: 120, line: Math.floor(i / 5), start }));
const style = (values: Record<string, string>) => { const d = newProject('x'); for (const [k, v] of Object.entries({ follow: 'On', followStart: '0', followEnd: '0', followBy: 'Every word', ...values })) writeEffect(d, 'words', k, v); return resolveEffect(d, 'words'); };
const EVEN = [0, 1, 2, 3, 4, 5, 6, 7];
/** A point of the canvas as the camera shows it (0..1). */
const seen = (s: { x: number; y: number; zoom: number }, x: number, y: number) => [0.5 + (x / W - s.x) * s.zoom, 0.5 + (y / H - s.y) * s.zoom] as const;

test('each word stands in the middle while it is said, and fits', () => {
  for (const zoom of ['220', '600']) { const l = words(EVEN), p = planOf(l, 8, W, H, style({ followZoom: zoom })); assert.equal(p.stops.length, 8);
    l.forEach((w, i) => { const v = lookAt(p, w.start + 0.4, 8)!; const [x, y] = seen(v.shot, w.x + w.w / 2, w.y + w.h / 2); assert.ok(Math.abs(x - 0.5) < 0.01 && Math.abs(y - 0.46) < 0.01, `${i}: ${x} ${y}`); assert.ok(v.lit[i]! > 0.99 && w.w * v.shot.zoom <= W * 0.85); }); }
});
test('it goes with the times: a later word start moves the camera later', () => {
  const a = planOf(words([0, 1, 2]), 5, W, H, style({})), b = planOf(words([0, 3, 4]), 5, W, H, style({}));
  assert.equal(lookAt(a, 1.5, 3)!.stop, 1); assert.equal(lookAt(b, 1.5, 3)!.stop, 0); assert.equal(lookAt(b, 3.3, 3)!.stop, 1);
  assert.ok(lookAt(a, 0.95, 3)!.change < 1 && lookAt(a, 0.95, 3)!.stop === 1, 'it leaves a little early');
});
test('very short words go together, never across a line; groups and lines', () => {
  const p = planOf(words([0, 0.2, 0.4, 1.4, 2.4, 2.6, 2.8, 4]), 6, W, H, style({}));
  assert.ok(p.stops.every((s, i) => (p.stops[i + 1]?.start ?? 6) - s.start >= 0.35 - 1e-9), JSON.stringify(p.stops.map(s => [s.from, s.to]))); assert.ok(p.stops.every(s => Math.floor(s.from / 5) === Math.floor(s.to / 5)));
  assert.deepEqual(planOf(words(EVEN), 8, W, H, style({ followBy: '2 words' })).stops.map(s => [s.from, s.to]), [[0, 1], [2, 3], [4, 4], [5, 6], [7, 7]]);
  assert.deepEqual(planOf(words(EVEN), 8, W, H, style({ followBy: 'Line by line' })).stops.map(s => [s.from, s.to]), [[0, 4], [5, 7]]);
  assert.deepEqual(planOf(words([0, 0, 1]), 3, W, H, style({})).stops.map(s => [s.from, s.to]), [[0, 1], [2, 2]], 'two pieces of one word');
});
test('no jump at any moment, in every movement; the whole ayah at both ends', () => {
  for (const [name, most] of [['Smooth', 0.05], ['Quick', 0.14], ['Always moving', 0.03]] as const) {
    const p = planOf(words(EVEN), 8, W, H, style({ followMove: name, followStart: '1', followEnd: '1' }));
    for (const t of [0, 0.3, 7.9, 8]) { const v = lookAt(p, t, 8)!; assert.ok(v.on < 1e-6 && Math.abs(v.shot.zoom - 1) < 1e-6, `${name} ${t}`); }
    let last = lookAt(p, 0, 8)!; for (let t = 0; t <= 8; t += 1 / 60) { const v = lookAt(p, t, 8)!; assert.ok(Math.abs(v.shot.x - last.shot.x) < most && Math.abs(v.shot.y - last.shot.y) < most && Math.abs(v.shot.zoom - last.shot.zoom) < 0.12, `${name}: a jump at ${t}`); assert.ok(v.shot.zoom >= 1 - 1e-9); last = v; }
  }
  const short = planOf(words([0, 0.5]), 1, W, H, style({ followStart: '4', followEnd: '4' })); assert.ok(short.first + short.last <= 0.5 + 1e-9); assert.ok(lookAt(short, 0.5, 2)!.on > 0.9);
  assert.equal(lookAt(planOf([], 3, W, H, style({})), 1, 0), null);
});
test('ready styles only use settings there are; off by default', () => {
  assert.equal(followName(resolveEffect(newProject('x'), 'words')), 'Off');
  for (const [n, s] of Object.entries(FOLLOWS)) { for (const [k, v] of Object.entries(s)) { const f = effectDef('words')!.fields.find(x => x.key === k)!; assert.ok(f && (f.kind !== 'choice' || f.options.includes(v)), `${n} ${k} ${v}`); } assert.equal(followName(style(s)), n); }
});
