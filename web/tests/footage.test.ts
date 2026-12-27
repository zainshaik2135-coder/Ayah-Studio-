// Stock footage that changes with the ayahs (rules/footage.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CapKind, MediaKind, clone, newCaption, newClip, newProject, openDocument, type ProjectDocument } from '../src/model/document.ts';
import { CaptionSession } from '../src/rules/captions.ts';
import { TEMPLATES, addedBy, applyPreset, applyTemplate, capturePreset, chooseTemplate, originalTemplate } from '../src/rules/effects.ts';
import { ALL, MINE, NEVER, OWN, SCENE, SECONDS, SETS, STOCK, begin, chooseSet, clipLength, clipsOf, coming, duplicate, findStock, lie, lock, lookOf, moveCut, newFootage, removeScene, reorder, replaceClip, rhythm, scenesOf, setLook, shapeOf, showing, shuffle, splitAt, timedByHand } from '../src/rules/footage.ts';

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
const keyAt = (d: ProjectDocument, t: number) => scenesOf(d).find(s => Math.abs(s.start - t) < 1e-3)!.key;
const clips = (d: ProjectDocument) => scenesOf(d).map(s => s.clip);
test('a clip moved by hand stays, the others go on following their ayahs', () => {
  const d = project(FIVE), key = keyAt(d, 8), later = keyAt(d, 40), order = clips(d);
  d.manualCaptions[2]!.start = 11; assert.equal(scenesOf(d).find(s => s.key === key)!.start, 9);
  moveCut(d, key, 12.5); whole(d); assert.ok(timedByHand(d)); assert.deepEqual(clips(d), order);
  d.manualCaptions[2]!.start = 10; d.manualCaptions[6]!.start = 44;
  assert.equal(scenesOf(d).find(s => s.key === key)!.start, 12.5); assert.equal(scenesOf(d).find(s => s.key === later)!.start, 42); whole(d);
  for (const t of [999, -5]) { moveCut(d, key, t); whole(d); assert.deepEqual(clips(d), order); }
  moveCut(d, scenesOf(d)[0]!.key, 5); assert.equal(starts(d)[0], 0);
  rhythm(d, 1); assert.ok(!timedByHand(d)); assert.equal(scenesOf(d).find(s => s.key === key)!.start, 8);
  d.manualCaptions[2]!.start = 45; whole(d); // out of order: no hole, nothing breaks
});
test('split: the same picture goes on, every other clip stays the same one', () => {
  const d = project(FIVE), before = scenesOf(d), t = 20, was = showing(d, before, t).now!, k = splitAt(d, t)!, now = scenesOf(d), i = now.findIndex(s => s.key === k);
  whole(d); assert.equal(now.length, before.length + 1); assert.equal(now[i]!.start, 20); assert.equal(now[i]!.clip, now[i - 1]!.clip);
  assert.deepEqual(now.filter((_, n) => n !== i).map(s => s.clip), before.map(s => s.clip));
  const cut = showing(d, now, t); assert.ok(Math.abs(cut.now!.at - was.at) < 1e-6 && !cut.under, 'no jump at the cut');
  assert.equal(splitAt(d, 20.1), null);
  removeScene(d, k); assert.deepEqual(scenesOf(d), before);
});
test('delete, copy, reorder', () => {
  const d = project(FIVE), before = scenesOf(d), key = before[2]!.key;
  removeScene(d, key); whole(d); assert.deepEqual(clips(d), before.filter(s => s.key !== key).map(s => s.clip)); assert.equal(scenesOf(d)[1]!.end, before[2]!.end);
  removeScene(d, scenesOf(d)[0]!.key); whole(d);
  const n = scenesOf(d).length, c = duplicate(d, scenesOf(d)[1]!.key)!; whole(d); assert.equal(scenesOf(d).length, n + 1); assert.equal(scenesOf(d)[2]!.key, c); assert.equal(scenesOf(d)[2]!.clip, scenesOf(d)[1]!.clip);
  const e = project(FIVE), a = clips(e), at = starts(e); setLook(e, scenesOf(e)[1]!.key, { dark: 80 });
  const to = reorder(e, scenesOf(e)[1]!.key, 4)!; assert.deepEqual(starts(e), at); assert.deepEqual(clips(e), [a[0], a[2], a[3], a[4], a[1], ...a.slice(5)]); assert.equal(lookOf(e, to).dark, 80); assert.equal(lookOf(e, scenesOf(e)[1]!.key).dark, 0);
  while (e.footage) removeScene(e, scenesOf(e)[0]!.key); assert.deepEqual(scenesOf(e), []);
});
test('a chosen clip stays with its ayah; groups, shuffle and lock', () => {
  const d = project(FIVE), key = keyAt(d, 17), clip = clipsOf(d, 'Sea')[2]!;
  replaceClip(d, key, clip); d.manualCaptions.shift(); assert.equal(scenesOf(d).find(s => s.key === key)!.clip, clip);
  lock(d, key, true); const was = starts(d);
  chooseSet(d, 'Winter'); assert.deepEqual(starts(d), was); assert.ok(scenesOf(d).every(s => (s.key === key ? s.clip === clip : clipsOf(d, 'Winter').includes(s.clip))));
  const mix = clips(d); splitAt(d, 45); shuffle(d); assert.notDeepEqual(clips(d), mix); assert.equal(scenesOf(d).find(s => s.key === key)!.clip, clip);
  const l = clips(d); l.forEach((c, i) => { if (i) assert.notEqual(c, l[i - 1]); });
  rhythm(d, NEVER); assert.ok(scenesOf(d).some(s => s.start === 17 && s.clip === clip), 'locked: it keeps its time'); whole(d);
  lock(d, scenesOf(d).find(s => s.start === 17)!.key, false); rhythm(d, SECONDS, 5); assert.deepEqual(starts(d), Array.from({ length: 12 }, (_, i) => i * 5));
  chooseSet(d, ALL); assert.ok(new Set(clips(d).map(c => STOCK.find(s => s.id === c)!.set)).size > 3); assert.deepEqual(clips(d), clips(d));
});
test('the library: words, own files, the first clip', () => {
  assert.ok(findStock('kaaba').length && findStock('').length === STOCK.length && findStock('snow').length && !findStock('zebra crossing').length);
  assert.ok(findStock('', 'Sea').every(id => STOCK.find(s => s.id === id)!.set === 'Sea'));
  const d = project(FIVE), m = { fileName: 'v.mp4', playbackFileName: '', durationSeconds: 30, fileSizeBytes: 1, pixelWidth: 9, pixelHeight: 16 };
  d.media.push({ ...m, id: 'v', kind: MediaKind.Video }, { ...m, id: 'p', kind: MediaKind.Image, durationSeconds: 0 });
  d.footage!.own.push('v', 'p'); chooseSet(d, OWN); assert.ok(scenesOf(d).every(s => s.clip.startsWith(MINE))); assert.equal(clipLength(d, MINE + 'v'), 30);
  const e = project(FIVE); e.footage = null; const k = begin(e, STOCK[3]!.id); assert.deepEqual(scenesOf(e), [{ key: k, start: 0, end: 60, clip: STOCK[3]!.id }]);
  splitAt(e, 30); whole(e); assert.equal(scenesOf(e).length, 2); assert.ok(SCENE);
});
test('one clip or all: the later choice counts', () => {
  const d = project(FIVE), [a, b] = scenesOf(d).map(s => s.key) as [string, string];
  setLook(d, a, { dark: 70, zoom: 2 }); setLook(d, null, { warm: 20 }); assert.deepEqual([lookOf(d, a).dark, lookOf(d, a).warm, lookOf(d, b).dark], [70, 20, 0]);
  setLook(d, null, { dark: 30 }); assert.deepEqual([lookOf(d, a).dark, lookOf(d, b).dark, lookOf(d, a).zoom], [30, 30, 2]);
});
test('what shows: always inside the clip, at any speed; no jump where a clip begins again', () => {
  const d = project(FIVE), l = scenesOf(d), at = l[1]!.start;
  assert.equal(showing(d, l, at - 0.01).under, null);
  const a = showing(d, l, at + 0.1), b = showing(d, l, at + 0.5);
  assert.ok(a.under!.clip === l[0]!.clip && a.now!.clip === l[1]!.clip && a.mix > 0 && a.mix < b.mix && b.mix < 1 && a.change === 'melt');
  assert.equal(showing(d, l, at + 1).under, null);
  setLook(d, null, { change: '' }); assert.equal(showing(d, l, at + 0.1).under, null);
  const e = project([]); begin(e, STOCK[0]!.id); setLook(e, null, { speed: 2 }); setLook(e, 's#0', { from: 5 });
  for (const doc of [d, e]) { const list = scenesOf(doc); let last = showing(doc, list, 0), runs = 0;
    for (let t = 0; t <= 60; t += 0.02) { const s = showing(doc, list, t); for (const x of [s.now, s.under]) if (x) assert.ok(x.at >= x.look.from && x.at < clipLength(doc, x.clip), `${x.at}`);
      if (s.now!.id !== last.now!.id && s.now!.id.split('/')[0] === last.now!.id.split('/')[0]) { runs++; assert.ok(s.under!.id === last.now!.id && Math.abs(s.under!.at - last.now!.at) < 0.1 && s.mix < 0.1, 'it melts into itself'); assert.ok(coming(doc, list, t - 1).some(x => x.id === s.now!.id), 'ready before'); }
      last = s; } if (doc === e) assert.ok(runs > 5); }
});
test('where the picture lies: it always covers the canvas', () => {
  for (const [w, h] of [[1920, 1080], [1080, 1920], [400, 400]] as const) for (const zoom of [1, 2.5]) for (const x of [-1, 0, 1]) for (const y of [-1, 0.5]) { const r = lie(w, h, 1080, 1920, { zoom, x, y }); assert.ok(r.x <= 1e-6 && r.y <= 1e-6 && r.x + r.w >= 1080 - 1e-6 && r.y + r.h >= 1920 - 1e-6); }
});
test('a project of the first version opens the same', () => {
  const d = JSON.parse(JSON.stringify(project(FIVE))), key = keyAt(project(FIVE), 17), old = { set: 'Nature', every: 1, soft: false, own: [], made: 'footage' };
  d.footage = { ...old, picks: { [key]: '198048' }, cuts: null }; let o = openDocument(clone(d)); assert.equal(scenesOf(o).find(s => s.key === key)!.clip, '198048'); assert.equal(lookOf(o, key).change, '');
  d.footage = { ...old, picks: {}, cuts: [{ at: 0, clip: '198048' }, { at: 9, clip: '198046' }, { at: 30, clip: '198047' }] }; o = openDocument(clone(d)); assert.deepEqual(scenesOf(o).map(s => [s.start, s.clip]), [[0, '198048'], [9, '198046'], [30, '198047']]);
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
  splitAt(d, 20); assert.ok(addedBy(d).footage && addedBy(d).transition); originalTemplate(d, t, 20); assert.deepEqual([d.footage!.hand, lookOf(d, 'x').dark], [{}, 45]);
  splitAt(d, 20); const p = capturePreset(d, 'x'), q = project(FIVE); applyPreset(q, p); assert.deepEqual([q.footage!.hand, q.footage!.set, q.footage!.look], [{}, 'Desert', { dark: 45 }]); originalTemplate(d, t, 20);
  assert.deepEqual(openDocument(JSON.parse(JSON.stringify(d))).footage, d.footage);
  s.undo(); assert.equal(d.footage, null);
  for (const [a, w] of [[0, 'wide'], [1, 'wide'], [2, 'tall'], [3, 'tall']] as const) { d.metadata.aspectRatio = a; assert.equal(shapeOf(d), w); }
});
