// The camera and its keyframes (rules/camera.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newClip, newProject, openDocument, type ProjectDocument } from '../src/model/document.ts';
import { CAMERAS, MOST, addCamera, cameraAt, cameraBox, cameraName, cameraStands, chooseCamera, keyAt, keysOf, moveKey, removeKey, setView, shapeCamera, viewOf } from '../src/rules/camera.ts';
import { effectShows, inOthers, resolveEffect, writeEffect } from '../src/rules/effects.ts';
import { FX, drawOrder, moveThing } from '../src/rules/layers.ts';

const close = (a: number, b: number, by = 1e-4, why = ''): void => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b} ${why}`);
function project(long = 30): ProjectDocument { const d = newProject('x'); d.audioClips.push(newClip({ mediaAssetId: 'm', sourceOut: long })); return d; }
const at = (d: ProjectDocument, k: string, t: number, aspect = 9 / 16) => cameraAt(resolveEffect(d, k), t, aspect);
const block = (d: ProjectDocument) => [d.overlays[0]!.start, d.overlays[0]!.end];
const calm = (s: { x: number; y: number; zoom: number; angle: number }) => { close(s.zoom, 1); close(s.x, 0.5); close(s.y, 0.5); close(s.angle, 0); };

test('it works from the first keyframe to the last, and goes back softly', () => {
  const d = project(), k = addCamera(d, 5);
  assert.ok(inOthers(k)); assert.equal(drawOrder(d, 6).video.length, 1, 'the video alone: the ayah stays still');
  setView(d, k, 9, { zoom: 2, x: 0.7 });
  assert.deepEqual(keysOf(d, k).map(q => q.t), [5, 9]); assert.deepEqual(block(d), [5, 9.8]);
  for (const t of [0, 4.99, 5]) calm(at(d, k, t));
  const mid = at(d, k, 7).zoom; assert.ok(mid > 1.2 && mid < 1.8); close(at(d, k, 9).zoom, 2); close(at(d, k, 9).x, 0.7);
  assert.ok(at(d, k, 9.4).zoom < 1.9 && at(d, k, 9.4).zoom > 1.1); calm(at(d, k, 9.8)); assert.equal(effectShows(d.overlays[0]!, 12), false);
  writeEffect(d, k, 'back', 'Off'); setView(d, k, 9); close(at(d, k, 25).zoom, 2); assert.equal(d.overlays[0]!.end, -1);
});
test('a first view that is already close comes in softly; as many keyframes as one likes', () => {
  const d = project(), k = addCamera(d, 5); setView(d, k, 5, { zoom: 3 });
  close(at(d, k, 20).zoom, 3, 1e-6, 'one alone stays from there on'); calm(at(d, k, 4)); assert.ok(at(d, k, 4.6).zoom > 1.1);
  setView(d, k, 8, { zoom: 1.5, angle: 10 }); setView(d, k, 12, { zoom: 4, x: 0.3, y: 0.6 }); setView(d, k, 6.5, { y: 0.4 });
  assert.deepEqual(keysOf(d, k).map(q => q.t), [5, 6.5, 8, 12]); for (const q of keysOf(d, k)) { const s = at(d, k, q.t); close(s.zoom, q.zoom); close(s.x, q.x); close(s.y, q.y); close(s.angle, q.angle); }
  let last = at(d, k, 0); for (let t = 0; t < 20; t += 0.01) { const s = at(d, k, t); assert.ok(Math.abs(s.zoom - last.zoom) < 0.12 && Math.abs(s.x - last.x) < 0.02, `a jump at ${t}`); last = s; }
  writeEffect(d, k, 'come', 'Off'); setView(d, k, 5); calm(at(d, k, 4.99)); close(at(d, k, 5).zoom, 3);
});
test('one spot of the picture stands still while it goes closer', () => {
  const d = project(), k = addCamera(d, 0); setView(d, k, 10, { zoom: 2, x: 0.7, y: 0.6 });
  const seen = (t: number, spot: number) => { const c = at(d, k, t); return 0.5 + (spot - c.x) * c.zoom; }; close(seen(0, 0.9), seen(10, 0.9)); close(seen(4, 0.9), seen(0, 0.9), 1e-3);
});
test('the box: never outside the picture, comes back as it was put, writes the keyframe of its moment', () => {
  const d = project(), k = addCamera(d, 2), m = { ...cameraBox(d, k, 2), w: 0.25, h: 0.25 * (16 / 9), x: 0.02, y: 0.99, angle: 12 };
  shapeCamera(d, k, 2, m); const b = cameraBox(d, k, 2); close(b.x, 0.125, 1e-3); close(b.y, 0.875, 1e-3); close(b.w, 0.25, 1e-3); close(b.angle, 12); assert.equal(keysOf(d, k).length, 1);
  shapeCamera(d, k, 2.05, { ...m, w: 0.001 }); assert.equal(keysOf(d, k).length, 1, 'near a keyframe = that one'); close(cameraBox(d, k, 2).w, 1 / MOST, 1e-3);
  shapeCamera(d, k, 6, { ...m, w: 9 }); assert.equal(keysOf(d, k).length, 2); close(cameraBox(d, k, 6).w, 1, 1e-3); close(cameraBox(d, k, 25).w, 1, 1e-3, 'later on the box starts as the last one');
});
test('keyframes are moved, taken away; the block takes them along', () => {
  const d = project(), k = addCamera(d, 2); setView(d, k, 5, { zoom: 2 }); setView(d, k, 9, { zoom: 3 });
  moveKey(d, k, 1, 99); close(keysOf(d, k)[1]!.t, 8.76, 1e-6); moveKey(d, k, 1, 6); moveKey(d, k, 2, 99); assert.equal(keysOf(d, k)[2]!.t, 30); moveKey(d, k, 2, 10); moveKey(d, k, 0, -4); assert.equal(keysOf(d, k)[0]!.t, 0);
  assert.deepEqual(block(d), [0, 10.8]); assert.ok(moveThing(d, FX + k, 3, 13.8, 0)); assert.deepEqual(keysOf(d, k).map(q => q.t), [3, 9, 13]); assert.deepEqual(block(d).map(v => +v!.toFixed(3)), [3, 13.8]);
  removeKey(d, k, keyAt(d, k, 9)!); removeKey(d, k, keyAt(d, k, 13)!); removeKey(d, k, keysOf(d, k)[0]!); assert.equal(keysOf(d, k).length, 1, 'the last one stays');
  setView(d, k, 8); assert.ok(cameraStands(d, k)); setView(d, k, 8, { zoom: 2 }); assert.ok(!cameraStands(d, k));
});
test('ready moves only set two keyframes, inside the video', () => {
  const d = project(), k = addCamera(d, 4);
  for (const n of Object.keys(CAMERAS)) { chooseCamera(d, k, n, 4); assert.equal(cameraName(d, k), n); assert.deepEqual(keysOf(d, k).map(q => q.t), [4, 8]); }
  assert.ok(new Set([5, 5.1, 5.2, 5.3].map(t => at(d, k, t).x.toFixed(5))).size === 4, 'it shakes'); close(at(d, k, 4).x, 0.5); 
  const e = addCamera(d, 29.8); chooseCamera(d, e, 'Zoom in', 29.8); assert.deepEqual(keysOf(d, e).map(q => q.t), [26, 30]); assert.equal(viewOf(d, e, 30).zoom, 1.35);
});
test('the window opens from the whole canvas and closes again', () => {
  const d = project(), k = addCamera(d, 5); setView(d, k, 9); assert.equal(at(d, k, 7).window, null);
  for (const kind of ['Rounded', 'Square', 'Circle']) for (const a of [16 / 9, 1, 9 / 16]) {
    writeEffect(d, k, 'window', kind); setView(d, k, 9);
    const w = at(d, k, 7, a).window!, s = at(d, k, 4.21, a).window!; assert.ok(w.hx <= a / 2 && w.hy <= 0.5, kind); assert.ok(kind === 'Rounded' || Math.abs(w.hx - w.hy) < 1e-9); assert.equal(at(d, k, 4.1, a).window, null); assert.equal(at(d, k, 9.81, a).window, null);
    assert.ok(kind === 'Circle' ? s.hx > Math.hypot(a, 1) / 2 - 0.01 : s.hx > a / 2 - 0.01 && s.hy > 0.49, 'nothing pops: ' + kind);
  }
});
test('older projects look the same: two views in a time become two keyframes', () => {
  const old = (start: number | undefined, end: number | undefined, values: Record<string, string>) => { const d = JSON.parse(JSON.stringify(project())); d.overlays = [{ type: 'fxCamera', enabled: true, values: { values: Object.entries(values).map(([key, value]) => ({ key, value })) }, start, end }]; return openDocument(d); };
  let d = old(undefined, undefined, { toZoom: '135' }); assert.deepEqual(keysOf(d, 'fxCamera').map(k => [k.t, k.zoom]), [[0, 1], [30, 1.35]]); close(at(d, 'fxCamera', 30).zoom, 1.35); assert.equal(d.overlays[0]!.end, -1);
  d = old(6, 10, { fromZoom: '130', toZoom: '130', fromX: '39', toX: '61' }); close(at(d, 'fxCamera', 6).x, 0.39); calm(at(d, 'fxCamera', 5.9)); close(at(d, 'fxCamera', 9.2).x, 0.61); calm(at(d, 'fxCamera', 10)); assert.deepEqual(block(d), [6, 10]);
  d = old(6, 10, { toZoom: '200', back: 'Off' }); close(at(d, 'fxCamera', 10).zoom, 2); calm(at(d, 'fxCamera', 10.01)); assert.deepEqual(block(d), [6, 10]);
  assert.deepEqual(openDocument(JSON.parse(JSON.stringify(d))).overlays, d.overlays, 'kept');
});
