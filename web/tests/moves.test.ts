// The user's own movement: points, one-tap moves, the camera (rules/moves.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clone, newProject, openDocument, type ProjectElement } from '../src/model/document.ts';
import { CAMERA, FEELS, effectKey, inOthers, newElement, placedEffects, removeEffect, resolveEffect, writeEffect } from '../src/rules/effects.ts';
import { drawOrder } from '../src/rules/layers.ts';
import { CAMERAS, LOOPS, MOST, addCamera, addPoint, cameraAt, cameraBox, cameraName, chooseCamera, ease, isMoved, keepPoints, loopOf, movePoint, placeOf, pointAt, putThing, removePoint, shapeCamera, standsStill, stopPath, thingPose } from '../src/rules/moves.ts';

const text = (more: Partial<ProjectElement> = {}): ProjectElement => ({ ...newElement('text'), x: 0.5, y: 0.25, start: 2, ...more });
const close = (a: number, b: number, by = 1e-6, why = '') => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b} ${why}`);
const round = (o: object): object => JSON.parse(JSON.stringify(o, (_, v) => (typeof v === 'number' ? +v.toFixed(4) : v)));

test('every feel starts and ends where it should', () => {
  for (const f of FEELS) { close(ease(f, 0), 0); close(ease(f, 1), 1); close(ease(f, -3), 0); close(ease(f, 9), 1); }
  assert.ok(Math.max(...Array.from({ length: 50 }, (_, i) => ease('Bouncy', i / 50))) > 1.02);
});
test('a thing without movement stays exactly as it was', () => {
  const e = text();
  assert.equal(isMoved(e), false);
  assert.deepEqual(placeOf(e, 7), { x: 0.5, y: 0.25, size: 1, angle: 0 });
  putThing(e, 7, { x: 0.2, angle: 10 });
  assert.deepEqual([e.x, e.angle, e.move], [0.2, 10, undefined]);
  putThing(e, 7, { angle: 0 });
  assert.equal('angle' in e, false);
});
test('drag at two moments: it goes from one place to the other', () => {
  const e = text();
  addPoint(e, 3);
  putThing(e, 5, { x: 0.9, size: 2, angle: 90 });
  assert.equal(e.move!.path.length, 2);
  assert.deepEqual([placeOf(e, 0).x, placeOf(e, 3).x, placeOf(e, 5).x, placeOf(e, 99).x], [0.5, 0.5, 0.9, 0.9]);
  assert.deepEqual(round(placeOf(e, 4)), { x: 0.7, y: 0.25, size: 1.5, angle: 45 });
  putThing(e, 5.05, { y: 0.8 }); // near a point = that point
  assert.equal(e.move!.path.length, 2);
  close(placeOf(e, 5).y, 0.8);
  putThing(e, 4, { x: 0.1 });
  assert.deepEqual(e.move!.path.map(p => p.t), [1, 2, 3]);
  close(placeOf(e, 4).x, 0.1);
  close(placeOf(e, 3).x, 0.5); close(placeOf(e, 5).x, 0.9); // the others did not move
});
test('its sliders write the point of that moment, as a drag does; points can be moved in time and taken away', () => {
  const e = text();
  addPoint(e, 3); putThing(e, 5, { x: 0.9, size: 2 });
  putThing(e, 3, { x: 0.4, size: 0.5 });
  assert.deepEqual(round(e.move!.path.map(p => [p.x, p.size])), [[0.4, 0.5], [0.9, 2]], 'the other point stays');
  assert.equal(standsStill(e), false);
  const still = text(); addPoint(still, 3); assert.equal(standsStill(still), false); putThing(still, 9, { y: still.y - 0.004 }); assert.equal(standsStill(still), true);
  const last = pointAt(e, 5)!;
  movePoint(e, last, 0);
  assert.ok(last.t > e.move!.path[0]!.t); // never past its neighbour
  movePoint(e, last, 6);
  close(placeOf(e, 8).x, 0.9);
  removePoint(e, last);
  assert.equal(e.move!.path.length, 1);
  removePoint(e, e.move!.path[0]!);
  assert.deepEqual([e.move!.path.length, isMoved(e)], [0, false]);
  close(e.x, 0.4);
  addPoint(e, 3); putThing(e, 5, { x: 0.8 }); stopPath(e, 5);
  close(e.x, 0.8);
});
test('a trimmed beginning keeps the points at their moments; a moved block takes them along', () => {
  const e = text();
  addPoint(e, 3); putThing(e, 5, { x: 0.9 });
  const was = [2, 3.5, 4, 5, 9].map(t => placeOf(e, t).x);
  e.start = 3.5; keepPoints(e, 2);
  [2, 3.5, 4, 5, 9].forEach((t, i) => close(placeOf(e, t).x, was[i]!));
  e.start = 4.5; // dragged on the timeline
  close(placeOf(e, 6).x, 0.9);
});
test('comes, stays and goes; still in a preview that stands', () => {
  const e = text({ end: 6, move: { in: 'Slide up', out: 'Zoom in', inTime: 1, outTime: 1, path: [] } });
  assert.ok(isMoved(e));
  assert.equal(thingPose(e, 2, 10).alpha, 0);
  assert.ok(thingPose(e, 2.3, 10).dy > 0.01);
  assert.deepEqual(round(thingPose(e, 4, 10)), { x: 0.5, y: 0.25, size: 1, angle: 0, dx: 0, dy: 0, sx: 1, sy: 1, alpha: 1 });
  assert.ok(thingPose(e, 5.8, 10).sx > 1.2); // carries on the way it came
  assert.equal(thingPose(e, 2, 10, false).alpha, 1);
  e.end = -1; // to the end of the video
  assert.equal(thingPose(e, 6, 10).alpha, 1);
  assert.ok(thingPose(e, 9.9, 10).alpha < 0.3);
  const short = text({ end: 2.4, move: { in: 'Fade', out: 'Fade', inTime: 1, outTime: 1, path: [] } }); // no room for both: they share it
  close(thingPose(short, 2.2, 10).alpha, 1, 0.01);
});
test('loops begin without a jump and stay small', () => {
  for (const k of LOOPS) {
    const a = loopOf(k, 0, 3, 1);
    if (k !== 'Shake') assert.deepEqual([a.dx, Math.abs(a.dy), a.k, a.angle].map(v => +v.toFixed(6)), [0, 0, 1, 0], k);
    for (let t = 0; t < 9; t += 0.05) { const l = loopOf(k, t, 3, 1); assert.ok(Math.hypot(l.dx, l.dy) < 0.05 && Math.abs(l.k - 1) < 0.1, k); }
  }
});
test('the camera: ends at its views, one spot stands still while it goes closer', () => {
  const doc = newProject('x'), key = addCamera(doc, 5);
  assert.equal(key, CAMERA);
  assert.ok(inOthers(key));
  assert.deepEqual([doc.overlays[0]!.start ?? 0, doc.overlays[0]!.end ?? -1], [0, -1]);
  assert.equal(cameraName(doc, key), 'Zoom in');
  assert.equal(drawOrder(doc, 1).video.length, 1); // the video alone: the ayah stays still
  const e = () => resolveEffect(doc, key);
  close(cameraAt(e(), 0, 10).zoom, 1); close(cameraAt(e(), 10, 10).zoom, 1.35);
  shapeCamera(doc, key, 'to', { ...cameraBox(doc, key, 'to'), x: 0.7, y: 0.6, w: 0.5, h: 0.5 * (16 / 9) });
  assert.deepEqual(round(cameraAt(e(), 10, 10)), { x: 0.7, y: 0.6, zoom: 2, angle: 0 });
  // where a spot of the picture is seen: the spot that both views show at the same place never moves
  const seen = (t: number, spot: number) => { const c = cameraAt(e(), t, 10); return 0.5 + (spot - c.x) * c.zoom; };
  const spot = 0.9; close(seen(0, spot), seen(10, spot)); close(seen(4, spot), seen(0, spot), 1e-6, 'on the way');
});
test('the camera box never leaves the picture, and comes back as it was put', () => {
  const doc = newProject('x'), key = addCamera(doc, 0), m = { ...cameraBox(doc, key, 'from'), w: 0.25, h: 0.25 * (16 / 9), x: 0.02, y: 0.99, angle: 12 };
  shapeCamera(doc, key, 'from', m);
  const b = cameraBox(doc, key, 'from');
  close(b.x, 0.125, 1e-3); close(b.y, 0.875, 1e-3); close(b.w, 0.25, 1e-3); close(b.angle, 12);
  shapeCamera(doc, key, 'from', { ...m, w: 0.001 }); close(cameraBox(doc, key, 'from').w, 1 / MOST, 1e-3);
  shapeCamera(doc, key, 'from', { ...m, w: 9 }); close(cameraBox(doc, key, 'from').w, 1, 1e-3);
});
test('several camera moves; one that ends comes back softly; a shake is calm at both ends', () => {
  const doc = newProject('x'), a = addCamera(doc, 0), b = addCamera(doc, 6), o = doc.overlays.find(x => effectKey(x) === b)!;
  assert.deepEqual([o.start, o.end, a !== b, placedEffects(doc).length], [6, 10, true, 2]);
  const at = (t: number) => cameraAt(resolveEffect(doc, b), t, 20);
  close(at(9.2).zoom, 1.35, 1e-3); close(at(10).zoom, 1, 1e-6);
  writeEffect(doc, b, 'back', 'Off'); close(at(10).zoom, 1.35);
  chooseCamera(doc, b, 'Shake'); close(at(6).zoom, 1); close(at(10).x, 0.5);
  assert.ok(new Set([7, 7.1, 7.2, 7.3].map(t => at(t).x.toFixed(5))).size === 4);
  for (const n of Object.keys(CAMERAS)) { chooseCamera(doc, b, n); assert.equal(cameraName(doc, b), n); }
  removeEffect(doc, b); assert.equal(placedEffects(doc).length, 1);
});
test('all of it is kept in the project', () => {
  const doc = newProject('x'), e = text({ angle: 5 });
  e.move = { in: 'Pop', loop: 'Float', path: [] }; addPoint(e, 3); putThing(e, 5, { x: 0.9 }); doc.elements.push(e); addCamera(doc, 0);
  assert.deepEqual(openDocument(JSON.parse(JSON.stringify(doc))).elements, clone(doc.elements));
});
