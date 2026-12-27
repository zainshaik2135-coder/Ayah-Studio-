// The camera that follows the recited words (rules/follow.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProject } from '../src/model/document.ts';
import { effectDef, resolveEffect, writeEffect } from '../src/rules/effects.ts';
(globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas ??= class { getContext(): object { return {}; } };
import { FLIGHT, FOLLOWS, behind, filmAt, filmOf, followChange, followName, lookAt, planOf, type Word } from '../src/rules/follow.ts';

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
/** One long line, 9 words, right to left, wider than the canvas. */
const line = (starts: number[]): Word[] => starts.map((start, i) => ({ x: 400 - i * 210, y: 900, w: 180, h: 150, line: 0, start }));
const film = (starts: number[], length: number, near = { before: true, after: true, turn: 0 }) => { const l = line(starts), x0 = l.at(-1)!.x; return { l, f: filmOf(l, { x: x0, w: 580 - x0 }, length, W, H, style(FOLLOWS['Straight']!), near) }; };
const TIMES = [0, 0.9, 1.7, 2.8, 5.2, 5.6, 6.1, 7.4, 8.2];
test('film camera: every word is in the picture while it is said, and none before', () => {
  const { l, f } = film(TIMES, 10);
  l.forEach((w, i) => { const end = Math.min(TIMES[i + 1] ?? 10, 9.9);
    for (const t of [w.start + 0.25, (w.start + end) / 2 + 0.1]) { if (t > end) continue; const v = filmAt(f, 10, t), a = 0.5 + (w.x / W - v.shot.x) * v.shot.zoom, b = 0.5 + ((w.x + w.w) / W - v.shot.x) * v.shot.zoom; assert.ok(a > -0.02 && b < 1.02, `word ${i} at ${t}: ${a.toFixed(2)}..${b.toFixed(2)}`); assert.ok(v.lit[i]! > 0.9); }
    if (i) assert.equal(filmAt(f, 10, w.start - 0.4).lit[i], 0); });
  const last = filmAt(f, 10, 10); assert.ok(last.lit.every(x => x > 0.99)); const x0 = l.at(-1)!.x; assert.ok(0.5 + (x0 / W - last.shot.x) * last.shot.zoom > 0, 'at the end the last word is seen');
  const s = film([0, 1, 2, 3], 6), end = filmAt(s.f, 6, 6).shot, left = s.l.at(-1)!.x; assert.ok(0.5 + (left / W - end.x) * end.zoom > 0 && 0.5 + (580 / W - end.x) * end.zoom < 1, 'a short line is seen whole'); assert.ok(last.shot.zoom > 0.35 * filmAt(f, 10, 8).shot.zoom, 'a long one never gets tiny');
});
test('film camera: one zoom while the ayah is recited; slowly in at its start, back only at its end, nothing in between; never a jump', () => {
  for (const e of [{}, { followFly: 'On' }]) for (const [opens, closes] of [[true, true], [false, true], [true, false], [false, false]]) { const l = line(TIMES), x0 = l.at(-1)!.x, f = filmOf(l, { x: x0, w: 580 - x0 }, 10, W, H, style({ ...FOLLOWS['Straight']!, ...e }), { before: true, after: true, turn: 0, opens, closes }); let a = filmAt(f, 10, 0); const near = filmAt(f, 10, 5).shot.zoom;
    for (let t = 1 / 60; t <= 10; t += 1 / 60) { const b = filmAt(f, 10, t), z = Math.abs(Math.log(b.shot.zoom / a.shot.zoom)), d = Math.abs(b.shot.x - a.shot.x) * b.shot.zoom; assert.ok(z < 0.16 && d < 0.09, `a jump at ${t.toFixed(2)}: ${z.toFixed(3)} ${d.toFixed(3)}`); if (t > (opens ? 2 : 0.55) && t < (closes ? 8.9 : 10)) assert.ok(Math.abs(b.shot.zoom / near - 1) < 1e-6, `zoom at ${t}`); a = b; }
    if (!('followFly' in e)) assert.equal(filmAt(f, 10, 0).shot.zoom < near * 0.75, opens); assert.equal(filmAt(f, 10, 10).shot.zoom < near * 0.9, closes); }
  const other = filmOf(line([0, 1, 2]).map((w, i) => ({ ...w, w: 90 + 60 * i })), { x: -20, w: 510 }, 4, W, H, style(FOLLOWS['Straight']!), { before: true, after: true, turn: 0 }); assert.ok(Math.abs(filmAt(other, 4, 2.5).shot.zoom / filmAt(film(TIMES, 10).f, 10, 5).shot.zoom - 1) < 1e-6, 'the next caption has the same zoom');
  const p = planOf(words(EVEN).map((w, i) => ({ ...w, w: w.w * (i % 2 ? 1 : 0.6) })), 8, W, H, style({ followZoom: '600' }), 1, { opens: false, closes: false }), z = p.stops.map(q => q.shot.zoom); assert.ok(Math.max(...z) - Math.min(...z) < 1e-9); for (let t = 0; t <= 8; t += 0.1) assert.ok(Math.abs(lookAt(p, t, 8)!.shot.zoom - z[0]!) < 1e-9);
});
test('film camera: the background goes the same way, never past its edge; Still = not at all', () => {
  const { f } = film(TIMES, 10); let moved = 0;
  for (let t = 0; t <= 10 + FLIGHT; t += 0.05) { const s = filmAt(f, 10, t).shot, b = behind(f, s), room = 0.5 - 0.5 / b.zoom; assert.ok(Math.abs(b.x - 0.5) <= room + 1e-9 && b.zoom >= 1); if ((b.x - 0.5) * (s.x - f.mid) > 1e-6) moved++; assert.ok((b.x - 0.5) * (s.x - f.mid) >= -1e-9); }
  assert.ok(moved > 100); assert.deepEqual(behind({ ...f, depth: 0 }, filmAt(f, 10, 4).shot), { x: 0.5, y: 0.5, zoom: 1, angle: 0 });
  assert.equal(film([0], 2).f.keys.length, 2, 'one word');
});
test('film camera: the same picture at every size (preview = file)', () => {
  const l = line(TIMES), x0 = l.at(-1)!.x, e = style(FOLLOWS['Straight']!), near = { before: true, after: true, turn: 0 }, f = filmOf(l, { x: x0, w: 580 - x0 }, 10, W, H, e, near);
  for (const k of [0.4, 0.237]) { const small = l.map(w => ({ ...w, x: w.x * k + 0.3, y: w.y * k, w: w.w * k * 1.004, h: w.h * k })), g = filmOf(small, { x: x0 * k, w: (580 - x0) * k }, 10, W * k, H * k, e, near); // letters are measured a little differently when small
    for (let t = 0; t <= 10; t += 0.1) { const a = filmAt(f, 10, t).shot, b = filmAt(g, 10, t).shot; assert.ok(Math.abs(a.x - b.x) * a.zoom < 0.02 && Math.abs(a.zoom / b.zoom - 1) < 0.02, `${k} at ${t}: ${a.x} ${b.x}`); } }
});
test('the text is as large on the screen as the user makes it, in every camera; it stands where the user puts it', () => {
  const at = (k: number, eye: [number, number] = [0.5, 0.5]) => { const l = line(TIMES).map(w => ({ ...w, x: 400 + (w.x - 400) * k, w: w.w * k, h: w.h * k })), x0 = l.at(-1)!.x, f = filmOf(l, { x: x0, w: l[0]!.x + l[0]!.w - x0 }, 10, W, H, style(FOLLOWS['Straight']!), { before: false, after: false, turn: 0, size: k, eye }); return { l, shot: filmAt(f, 10, 5).shot }; };
  const big = at(1); for (const k of [0.7, 0.4, 0.15]) { const s = at(k); assert.ok(Math.abs((s.shot.zoom * k) / big.shot.zoom - k) < 0.05 * k + 0.01, `size ${k}: ${(s.shot.zoom * k) / big.shot.zoom}`); }
  const low = at(1, [0.5, 0.8]), y = (s: { y: number; zoom: number }) => 0.5 + (975 / H - s.y) * s.zoom; assert.ok(Math.abs(y(low.shot) - y(big.shot) - 0.3) < 1e-6);
  const stop = (k: number) => planOf(words(EVEN).map(w => ({ ...w, w: w.w * k, h: w.h * k })), 8, W, H, style({ followZoom: '600' }), k).stops[1]!.shot.zoom * k; assert.ok(Math.abs(stop(0.5) / stop(1) - 0.5) < 0.05);
});
test('every shape: no jump, one zoom unless the user asks for it, the same picture in preview and file; each word is seen while it is said', async () => {
  const { LINE_SHAPES, flatOf, onWall, wallOf, wallRadius } = await import('../src/rules/curve.ts'), { filmPoint } = await import('../src/render/captionDraw.ts'), { HOLDS } = await import('../src/rules/follow.ts');
  assert.deepEqual(Object.keys(FOLLOWS), LINE_SHAPES);
  const make = (values: Record<string, string>, k = 1) => { const l = line(TIMES).map(w => ({ ...w, x: w.x * k, y: w.y * k, w: w.w * k, h: w.h * k })), x0 = l.at(-1)!.x; return { l, f: filmOf(l, { x: x0, w: 580 * k - x0 }, 10, W * k, H * k, style(values), { before: false, after: false, turn: 0, em: 103 * k, eye: [0.5, 0.6] }) }; };
  for (const shape of LINE_SHAPES) for (const hold of shape === 'Straight' ? HOLDS : ['Slow drift']) { const v = { ...FOLLOWS[shape]!, followHold: hold }, { l, f } = make(v), small = make(v, 0.4).f, name = `${shape} ${hold}`; let a = filmAt(f, 10, 0);
    for (let t = 1 / 60; t <= 10; t += 1 / 60) { const b = filmAt(f, 10, t), q = filmAt(small, 10, t); assert.ok(Math.abs(Math.log(b.shot.zoom / a.shot.zoom)) < 0.05 && Math.abs(b.shot.x - a.shot.x) * b.shot.zoom < 0.1 && Math.abs(b.shot.y - a.shot.y) * b.shot.zoom < 0.1 && Math.abs(b.shot.angle - a.shot.angle) < 6, `${name} jumps at ${t.toFixed(2)}`); assert.ok(Math.abs(q.shot.x - b.shot.x) * b.shot.zoom < 0.01 && Math.abs(q.shot.zoom / b.shot.zoom - 1) < 0.01, `${name} small`);
      if (t > 2 && t < 8.9 && !['Push in', 'Breathe'].includes(hold)) assert.ok(Math.abs(b.shot.zoom / filmAt(f, 10, 2.5).shot.zoom - 1) < 1e-6, `${name} zoom at ${t}`); a = b; }
    l.forEach((w, i) => { const t = Math.min(w.start + 0.35, 9.6), cx = w.x + w.w / 2, [x, y] = filmPoint(f, filmAt(f, 10, t), [W, H], cx, cx, w.y + w.h / 2); assert.ok(x > 0.02 * W && x < 0.98 * W && y > 0.05 * H && y < 0.95 * H, `${name} word ${i}: ${(x / W).toFixed(2)} ${(y / H).toFixed(2)}`); }); }
  const still = make({ ...FOLLOWS['Straight']!, followHold: 'Still' }).f, drift = make(FOLLOWS['Straight']!).f; assert.ok(drift.holds.length && filmAt(still, 10, 3.6).shot.x === filmAt(still, 10, 4.4).shot.x); assert.ok(filmAt(drift, 10, 3.6).shot.x > filmAt(drift, 10, 4.4).shot.x, 'it goes on towards the next word');
  assert.equal(filmAt(make({ ...FOLLOWS['Straight']!, followHold: 'Word grows' }).f, 10, 4.5).hold!.word, 3);
  for (const shape of ['Spiral', 'Floor', 'Dome']) for (const amount of [0.1, 0.6, 1]) { const w = { ...wallOf(shape, amount)!, slope: 0.1 }, R = wallRadius(w, 1); for (const [x, y] of [[0, 0], [0.1, 0.05], [-0.15, -0.12]] as const) { const q = flatOf(w, R, x, y); assert.ok(q, `${shape} ${amount}`); const b = onWall(w, R, ...q); assert.ok(Math.abs(b[0] - x) < 1e-6 && Math.abs(b[1] - y) < 1e-6, `${shape} ${amount} ${x} ${b}`); } }
});
test('from one shape to another the own settings stay; an older style is not touched', () => {
  const d = newProject('x'), at = () => resolveEffect(d, 'words'), to = (n: string) => { for (const [k, v] of Object.entries(followChange(at(), n))) writeEffect(d, 'words', k, v); };
  to('Wave'); assert.equal(followName(at()), 'Wave'); writeEffect(d, 'words', 'followZoom', '300'); to('Dome'); assert.equal(at().raw('followZoom'), '300'); assert.equal(at().raw('followOthers'), 'Dimmed'); writeEffect(d, 'words', 'followOthers', 'Blurred'); to('Straight'); assert.equal(at().raw('followOthers'), 'Blurred'); to('Off'); assert.equal(followName(at()), 'Off');
  const o = newProject('y'); writeEffect(o, 'words', 'follow', 'On'); assert.equal(followName(resolveEffect(o, 'words')), '');
});
test('flying through is a choice, not the usual way', () => { for (const s of Object.values(FOLLOWS)) assert.ok(!('followFly' in s)); assert.equal(film(TIMES, 10).f.fly, false); });
test('no two pictures of a gliding camera count as the same: words must not stand still and then jump', async () => {
  (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas ??= class { getContext(): object { return {}; } };
  const { motionKey } = await import('../src/render/captionDraw.ts');
  const { f } = film(TIMES, 10); let last = '', was = -1, moved = 0;
  for (let t = 1; t < 8; t += 1 / 60) { const look = filmAt(f, 10, t), key = motionKey({ follow: look } as unknown as Parameters<typeof motionKey>[0]); if (Math.abs(look.shot.x - was) * look.shot.zoom * W > 0.05) { moved++; assert.notEqual(key, last, `at ${t}`); } last = key; was = look.shot.x; }
  assert.ok(moved > 200);
});
test('bent line: words keep their distance, are in the picture while they are said, the camera never jumps, preview and file agree', async () => {
  const { LINE_SHAPES } = await import('../src/rules/curve.ts');
  for (const shape of LINE_SHAPES.slice(1, 5)) for (const amount of ['20', '60', '100']) for (const turn of ['0', '100']) {
    const name = `${shape} ${amount} ${turn}`, make = (k: number) => { const l = line(TIMES).map(w => ({ ...w, x: w.x * k, y: w.y * k, w: w.w * k, h: w.h * k })), x0 = l.at(-1)!.x; return { l, f: filmOf(l, { x: x0, w: 580 * k - x0 }, 10, W * k, H * k, style({ ...FOLLOWS['Straight']!, followCurve: shape, followBend: amount, followTurn: turn }), { before: false, after: false, turn: 0, em: 103 * k }) }; }, { l, f } = make(1), small = make(0.4).f, c = f.curve!;
    let long = 0; for (let x = l.at(-1)!.x; x < 580; x += 1) { const a = c.at(x), b = c.at(x + 1); long += Math.hypot(b.x - a.x, b.y - a.y); } assert.ok(Math.abs(long - (580 - l.at(-1)!.x)) < 1, name + ' length');
    const see = (t: number, x: number, y: number) => { const s = filmAt(f, 10, t).shot, a = (s.angle * Math.PI) / 180, dx = (x - s.x * W) * s.zoom, dy = (y - s.y * H) * s.zoom; return [0.5 + (dx * Math.cos(a) + dy * Math.sin(a)) / W, 0.5 + (dy * Math.cos(a) - dx * Math.sin(a)) / H] as const; };
    l.forEach((w, i) => { const t = Math.min(w.start + 0.3, 9.8), p = c.at(w.x + w.w / 2), [x, y] = see(t, p.x, p.y); assert.ok(x > 0.02 && x < 0.98 && y > 0.05 && y < 0.95, `${name} word ${i}: ${x.toFixed(2)} ${y.toFixed(2)}`); });
    let last = filmAt(f, 10, 0).shot;
    for (let t = 1 / 60; t <= 10; t += 1 / 60) { const s = filmAt(f, 10, t).shot; assert.ok(Math.abs(s.angle - last.angle) < 6 && Math.hypot((s.x - last.x) * s.zoom, (s.y - last.y) * s.zoom * (H / W)) < 0.12, `${name} jump at ${t.toFixed(2)}: ${s.angle - last.angle}`); last = s; const q = filmAt(small, 10, t).shot; assert.ok(Math.abs(q.x - s.x) * s.zoom < 0.01 && Math.abs(q.y - s.y) * s.zoom < 0.01 && Math.abs(q.angle - s.angle) < 0.2, name + ' small'); }
  }
  assert.equal(film(TIMES, 10).f.curve, null);
});
test('bent in depth: there and back is the same point, the word that is said faces the viewer, inward the sides are larger, outward smaller', async () => {
  const { flatOf, onWall, wallOf, wallRadius, wallSpan } = await import('../src/rules/curve.ts');
  for (const shape of ['3D inward', '3D outward']) for (const amount of [0.1, 0.6, 1]) for (const near of [0.5, 1]) {
    const w = wallOf(shape, amount)!, R = wallRadius(w, near); let last = -9;
    for (let x = -0.5; x <= 0.5; x += 0.02) { const q = flatOf(w, R, x, 0.1); if (!q) { assert.equal(w.way, -1); continue; } assert.ok(q[0] > last, 'words keep their order'); last = q[0]; assert.ok(Math.abs(q[0]) <= wallSpan(w) / 2 + 0.02 || w.way > 0, `${shape} ${amount} ${x}`); if (Math.abs(q[0] / R) < 1.5) { const b = onWall(w, R, ...q); assert.ok(Math.abs(b[0] - x) < 1e-6 && Math.abs(b[1] - 0.1) < 1e-6, `${shape} ${x} ${b}`); } }
    const side = onWall(w, R, 0.25, 0.1)[1]; assert.ok(w.way > 0 ? side > 0.1 : side < 0.1); assert.deepEqual(onWall(w, R, 0, 0.1).map(v => +v.toFixed(9)), [0, 0.1]);
  }
  const l = line(TIMES), x0 = l.at(-1)!.x, f = filmOf(l, { x: x0, w: 580 - x0 }, 10, W, H, style({ ...FOLLOWS['Straight']!, followCurve: '3D inward' }), { before: false, after: false, turn: 0 }); assert.equal(f.curve, null);
  for (const i of [1, 3, 4]) { const s = filmAt(f, 10, l[i]!.start + 0.25).shot; assert.ok(Math.abs((l[i]!.x + 90) / W - s.x) * s.zoom < 0.12, `word ${i} in the middle`); }
});
