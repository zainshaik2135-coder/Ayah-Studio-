import assert from 'node:assert/strict';
import { test } from 'node:test';
import { along, edges, litAt, waveAt, wayOf } from '../src/rules/wave.ts';

const row = [300, 200, 100, 0].map((x, i) => ({ line: 0, x, w: 90, turn: i })), starts = [0, 1, 2, 3];
test('glow wave: the edge only ever goes on, without a jump, from right to left', () => {
  let was = -Infinity;
  for (let t = -0.2; t <= 4; t += 1 / 60) {
    const e = edges(row, { ...waveAt(starts, undefined, t, 4), tail: 0 }, true, 60)[0]!;
    assert.ok(e.front >= was - 1e-9, `back at ${t}`);
    if (was > -Infinity) assert.ok(e.front - was < 6, `jump at ${t}`);
    was = e.front;
  }
  const at = (t: number, x: number) => litAt(edges(row, { ...waveAt(starts, undefined, t, 4), tail: 0 }, true, 60)[0]!, -x, 60);
  assert.equal(at(-0.2, 390), 0); assert.equal(at(4, 0), 1); assert.ok(at(1.5, 350) > 0.99 && at(1.5, 50) < 0.01);
});
test('glow wave: only the current word stays lit when asked', () => {
  const e = edges(row, waveAt(starts, undefined, 2.6, 4), true, 60)[0]!;
  assert.ok(litAt(e, -345, 60) < 0.01 && litAt(e, -170, 60) > 0.9 && litAt(e, -20, 60) < 0.01);
});
test('glow wave: waits on a stretched letter and after the word', () => {
  const way = wayOf([1, 0, 1, 0.1, 2, 0.9])!;
  assert.deepEqual(way, [[0, 0], [0.1, 0.25], [0.9, 0.5], [1, 1]]);
  assert.ok(Math.abs(along(way, 0.5) - 0.375) < 1e-9);
  assert.ok(Math.abs(waveAt([0, 3], [{ end: 1 }, { end: 4 }], 2, 5).front - 1) < 1e-9);
});
test('glow wave: words of a translation in another order light up by themselves', () => {
  const list = edges(row.map((r, i) => ({ ...r, turn: [1, 0, 2, 3][i]! })), { front: 1, tail: 0 }, false, 20);
  assert.ok(litAt(list[1]!, 245, 20) > 0.99 && litAt(list[0]!, 345, 20) < 0.01);
});
