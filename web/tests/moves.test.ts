// The user's own movement: keyframes and one-tap moves (rules/moves.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clone, newProject, openDocument, type ProjectElement } from '../src/model/document.ts';
import { FEELS, newElement } from '../src/rules/effects.ts';
import { addCamera } from '../src/rules/camera.ts';
import { LOOPS, addPoint, ease, isMoved, keepPoints, loopOf, movePoint, placeOf, pointAt, putThing, removePoint, standsStill, stopPath, thingPose } from '../src/rules/moves.ts';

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
test('all of it is kept in the project', () => {
  const doc = newProject('x'), e = text({ angle: 5 });
  e.move = { in: 'Pop', loop: 'Float', path: [] }; addPoint(e, 3); putThing(e, 5, { x: 0.9 }); doc.elements.push(e); addCamera(doc, 0);
  assert.deepEqual(openDocument(JSON.parse(JSON.stringify(doc))).elements, clone(doc.elements));
});
