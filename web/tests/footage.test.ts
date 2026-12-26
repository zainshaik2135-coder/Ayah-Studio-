// Stock footage that changes with the ayahs (rules/footage.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CapKind, clone, newCaption, newClip, newProject, openDocument, type ProjectDocument } from '../src/model/document.ts';
import { CaptionSession } from '../src/rules/captions.ts';
import { TEMPLATES, applyTemplate, chooseTemplate, originalTemplate } from '../src/rules/effects.ts';
import { MINE, OWN, SETS, STOCK, addCut, chooseSet, clipLength, clipsOf, followAyahs, moveCut, newFootage, removeCut, scenesOf, shapeOf, showing, swapClip } from '../src/rules/footage.ts';

/** One sound of 60 s from second 2 of its file; ayahs as [ayah, start, end] in the file. */
function project(ayahs: [number, number, number][], long = 60): ProjectDocument {
  const doc = newProject('x'), c = newClip({ mediaAssetId: 'm', sourceIn: 2, sourceOut: 2 + long });
  doc.audioClips.push(c);
  doc.manualCaptions = ayahs.map(([ayah, start, end], i) => newCaption({ id: 'c' + i, kind: CapKind.Words, mediaId: c.id, surah: 1, ayah, start, end }));
  doc.footage = newFootage('Nature');
  return doc;
}
const starts = (d: ProjectDocument) => scenesOf(d).map(s => +s.start.toFixed(3));
const whole = (d: ProjectDocument, end = 60) => { const l = scenesOf(d); assert.equal(l[0]!.start, 0); l.forEach((s, i) => assert.ok(Math.abs(s.end - (l[i + 1]?.start ?? end)) < 1e-6 && s.end > s.start, `hole at ${i}`)); };
const FIVE: [number, number, number][] = [[1, 3, 6], [1, 6, 9], [2, 10, 18], [3, 19, 27], [3, 28, 31], [4, 32, 41], [5, 42, 50]];

test('every set has clips, none twice', () => {
  assert.ok(SETS.length >= 10 && new Set(STOCK.map(s => s.id)).size === STOCK.length);
  for (const s of SETS) assert.ok(clipsOf(project([]), s).length >= 4, s);
  assert.ok(STOCK.every(s => s.s >= 8 && s.by && s.page.startsWith('https://pixabay.com/')));
});
test('a new clip with every ayah, not with every caption of it', () => {
  const d = project(FIVE);
  assert.deepEqual(starts(d).filter(t => [0, 8, 17, 30, 40].includes(t)), [0, 8, 17, 30, 40]);
  whole(d);
  const l = scenesOf(d);
  l.forEach((s, i) => { if (i) assert.notEqual(s.clip, l[i - 1]!.clip); });
  d.footage!.every = 2; assert.ok(!starts(d).includes(8) && starts(d).includes(17)); whole(d);
  d.footage!.every = 0; assert.ok(starts(d).includes(4)); whole(d);
});
test('a long ayah gets more clips, each no longer than it lasts', () => {
  const d = project([[1, 2, 40], [2, 41, 62]]);
  whole(d);
  for (const s of scenesOf(d)) assert.ok(s.end - s.start <= clipLength(d, s.clip) + 1e-6);
  assert.ok(starts(d).includes(39));
});
test('without captions it still changes, without media there is nothing', () => {
  whole(project([])); assert.ok(scenesOf(project([])).length > 4);
  const d = newProject('x'); d.footage = newFootage(); assert.deepEqual(scenesOf(d), []);
});
test('captions that move take the change with them, until it was moved by hand', () => {
  const d = project(FIVE), i = starts(d).indexOf(8);
  d.manualCaptions[2]!.start = 11; assert.equal(starts(d)[i], 9);
  moveCut(d, i, 12.5); assert.equal(starts(d)[i], 12.5); whole(d);
  d.manualCaptions[2]!.start = 10; assert.equal(starts(d)[i], 12.5);
  moveCut(d, i, 999); whole(d); moveCut(d, i, -5); whole(d); moveCut(d, 0, 5); assert.equal(starts(d)[0], 0);
  followAyahs(d); assert.equal(starts(d)[i], 8);
});
test('a chosen clip stays with its ayah; add, join, another set', () => {
  const d = project(FIVE), i = starts(d).indexOf(17), clip = clipsOf(d, 'Sea')[2]!;
  swapClip(d, i, clip); assert.equal(scenesOf(d)[i]!.clip, clip);
  d.manualCaptions.shift(); assert.equal(scenesOf(d)[starts(d).indexOf(17)]!.clip, clip);
  const n = scenesOf(d).length, k = addCut(d, 20); assert.ok(k > 0); assert.equal(scenesOf(d).length, n + 1); assert.notEqual(scenesOf(d)[k]!.clip, scenesOf(d)[k - 1]!.clip); whole(d);
  assert.equal(addCut(d, 20.1), -1);
  removeCut(d, k); assert.equal(scenesOf(d).length, n); whole(d); removeCut(d, 0); whole(d);
  const was = starts(d); chooseSet(d, 'Winter'); assert.deepEqual(starts(d), was); assert.ok(scenesOf(d).every(s => clipsOf(d, 'Winter').includes(s.clip)));
});
test('own clips', () => {
  const d = project(FIVE); d.media.push({ id: 'v', fileName: 'v.mp4', playbackFileName: '', kind: 0, durationSeconds: 30, fileSizeBytes: 1, pixelWidth: 9, pixelHeight: 16 });
  d.footage!.own.push('v'); chooseSet(d, OWN); assert.ok(scenesOf(d).every(s => s.clip === MINE + 'v')); assert.equal(clipLength(d, MINE + 'v'), 30);
});
test('the melt: from one clip to the next, never past the clip', () => {
  const d = project(FIVE), l = scenesOf(d), at = l[1]!.start;
  assert.equal(showing(d, l, at - 0.01).under, null);
  const a = showing(d, l, at + 0.1), b = showing(d, l, at + 0.5);
  assert.ok(a.under!.clip === l[0]!.clip && a.now!.clip === l[1]!.clip && a.mix > 0 && a.mix < b.mix && b.mix < 1);
  assert.equal(showing(d, l, at + 1).under, null);
  for (let t = 0; t <= 60; t += 0.05) { const s = showing(d, l, t); for (const x of [s.now, s.under]) if (x) assert.ok(x.at >= 0 && x.at < clipLength(d, x.clip)); }
  d.footage!.soft = false; assert.equal(showing(d, l, at + 0.1).mix, 1);
});
test('the template brings it and takes it away; own footage stays; undo and saving keep it', () => {
  const d = project(FIVE), t = TEMPLATES.find(x => x.footage)!, other = TEMPLATES.find(x => x.id === 'film')!;
  applyTemplate(d, other, 20); assert.ok(d.footage);
  d.footage = null;
  const s = new CaptionSession(d, d.audioClips[0]!.id, () => {}); s.mark();
  chooseTemplate(d, t, 20); assert.ok(d.footage && d.captionPlacement.centerY === 0.5);
  chooseSet(d, 'Desert'); const was = clone(d.footage);
  chooseTemplate(d, other, 20); assert.equal(d.footage, null);
  chooseTemplate(d, t, 20); assert.deepEqual(d.footage, was);
  originalTemplate(d, t, 20); assert.equal(d.footage!.cuts, null);
  assert.deepEqual(openDocument(JSON.parse(JSON.stringify(d))).footage, d.footage);
  s.undo(); assert.equal(d.footage, null);
  for (const [a, w] of [[0, 'wide'], [1, 'wide'], [2, 'tall'], [3, 'tall']] as const) { d.metadata.aspectRatio = a; assert.equal(shapeOf(d), w); }
});
