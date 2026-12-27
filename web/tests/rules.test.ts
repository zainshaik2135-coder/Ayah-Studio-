import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AUZU, BISMILLAH, CapKind, newCaption, newClip, newProject, newTake, openDocument, type TapItem } from '../src/model/document.ts';
import * as T from '../src/rules/timeline.ts';
import { CaptionSession, Grouping, TapText, captionsFrom, moveCut, wordEdges, wordEnds } from '../src/rules/captions.ts';
import { TapTimer, reaction, silenceBefore } from '../src/rules/tap.ts';
import { resolveStyle, writeStyle, FIELDS } from '../src/rules/style.ts';
import { EFFECTS, TRANSITIONS, TEMPLATES, applyTemplate, changePicture, elementLight, firstCaption, capturePreset, applyPreset, resolveEffect, setEffect, setLayer, writeEffect, newElement, wholeMask, coversAll, addEffect, removeEffect, effectKeys, effectLabel, activeEffects, chooseTemplate, originalTemplate, placedEffects, effectKey, addFrame, frameShape, shapeFrame, closeFrame, frameIn, isFrame, REPLACED } from '../src/rules/effects.ts';
import { drawOrder, landing, moveThing, roomFor, settleLayers, thingLayers } from '../src/rules/layers.ts';
const layerOf = { 'Video only': 'video', 'Text only': 'text' } as const;
const effectsOn = (doc: ProjectDocument, l: string): string[] => { const o = drawOrder(doc, 0); return (l === 'Video and text' ? o.above.flatMap(s => s.effect ?? []) : o[layerOf[l as 'Video only']]).map(e => e.type); };
import { Motions, align, framePose, poseOf, tokens, translationStarts } from '../src/rules/motion.ts';

const quran = JSON.parse(readFileSync(new URL('../../Assets/AyahStudio/Quran/Resources/quran-uthmani.json', import.meta.url), 'utf8'));
const text = new TapText(s => quran.surahs[s - 1].ayahs.map((a: { text: string }) => a.text));
const W = (book: number, word: number): TapItem => ({ book, word, thenSurah: 0, thenWord: 0 });
const has = () => true;
const near = (a: number[][], b: number[][]) => assert.deepEqual(a.map(x => x.map(v => +v.toFixed(2))), b);

function project() {
  const doc = newProject('Test');
  doc.media.push({ id: 'm', fileName: 'a.mp4', playbackFileName: '', kind: 0, durationSeconds: 10, fileSizeBytes: 1, pixelWidth: 1920, pixelHeight: 1080 });
  doc.videoClips.push(newClip({ id: 'a', mediaAssetId: 'm', sourceOut: 10 }), newClip({ id: 'b', mediaAssetId: 'm', sourceIn: 2, sourceOut: 6 }));
  T.layoutVideo(doc);
  return doc;
}

test('split keeps every moment, moves captions, refuses near the edge', () => {
  const doc = project();
  doc.manualCaptions.push(newCaption({ id: '1', mediaId: 'a', start: 1, end: 2 }), newCaption({ id: '2', mediaId: 'a', start: 3, end: 5 }), newCaption({ id: '3', mediaId: 'a', start: 6, end: 7 }));
  assert.equal(T.split(doc, 'a', 0.05, has).ok, false);
  const r = T.split(doc, 'a', 4, has);
  assert.ok(r.ok);
  assert.equal(T.projectEnd(doc), 14);
  assert.deepEqual(doc.videoClips.map(c => c.sourceIn), [0, 4, 2]);
  assert.equal(doc.manualCaptions.filter(c => c.mediaId === 'a').length, 2);
  assert.equal(doc.manualCaptions.filter(c => c.mediaId === (r.ok && r.select)).length, 2);
  // both parts speak, whichever is the chosen one; the third clip has no captions
  const [a, second, b] = doc.videoClips;
  assert.ok(T.goesOn(a!, second!) && !T.goesOn(second!, b!));
  for (const chosen of [a!.id, second!.id, '']) { doc.activeCaptionMediaId = chosen; assert.deepEqual([1.5, 3.99, 4, 6.5, 11].map(t => T.captionClipAt(doc, t)?.id ?? null), ['a', 'a', second!.id, second!.id, null]); }
});
test('main track ripples on trim, audio stops at its neighbour, a drop on a clip opens a layer', () => {
  const doc = project();
  const s = T.beginTrim(doc, 'a', 'end', has);
  assert.ok(typeof s !== 'string');
  assert.equal(T.applyTrim(doc, s, 5), 0);
  T.applyTrim(doc, s, -4);
  assert.equal(doc.videoClips[1]!.timelineStart, 6);
  doc.audioClips.push(newClip({ id: 'x', mediaAssetId: 'm', sourceIn: 1, sourceOut: 3, timelineStart: 0 }), newClip({ id: 'y', mediaAssetId: 'm', sourceOut: 3, timelineStart: 4 }));
  const x = T.beginTrim(doc, 'x', 'end', has);
  assert.ok(typeof x !== 'string');
  assert.equal(T.applyTrim(doc, x, 9), 2);
  assert.ok(T.moveAudio(doc, 'y', 1, 0).ok);
  assert.deepEqual(['x', 'y'].map(id => T.findClip(doc, id)!.clip.layerIndex), [1, 0]);
});
test('canvas shape and export sizes', () => {
  assert.equal(T.detectAspect(1080, 1920), 3);
  assert.equal(T.detectAspect(1920, 1080), 0);
  assert.deepEqual(T.videoSize(0, 1080), [1920, 1080]);
  assert.deepEqual(T.videoSize(3, 720), [720, 1280]);
  assert.deepEqual(T.videoSize(2, 1080), [1080, 1350]);
});
test('openers are tapped word by word and lead into the surah', () => {
  const t = new TapTimer(text);
  t.pick(text.opener(AUZU, W(112, 0)));
  for (let n = 1; n <= 11; n++) t.tap(t.next(n), n);
  assert.deepEqual(t.taps.map(x => x.item.book), [AUZU, AUZU, AUZU, AUZU, AUZU, BISMILLAH, BISMILLAH, BISMILLAH, BISMILLAH, 112, 112]);
  const seg = t.segments(0, 20), sizes = (n: number) => Grouping.fromSegments(text, seg, 0, 20, n).map(c => (c.kind === CapKind.Phrase ? c.phraseWords : c.endWord - c.startWord + 1));
  assert.deepEqual(sizes(0), [0, 0, 2]);
  assert.deepEqual(sizes(3), [3, 2, 3, 1, 2]);
  assert.equal(sizes(1).length, 11);
});
test('tapping: bounce, going back, silences and the tap delay', () => {
  let t = new TapTimer(text);
  t.pick(W(112, 0));
  for (const at of [5, 6, 7]) t.tap(t.next(at), at);
  assert.equal(t.tap(t.next(7.02), 7.02), false);
  t.tap(W(112, 0), 8); t.tap(t.next(9), 9);
  assert.deepEqual(t.taps.map(x => x.item.word), [0, 1, 2, 0, 1]);
  assert.equal(t.next(6.1).word, 2); // goes on from the segment before the playhead
  t.undo(); assert.equal(t.taps.length, 4); t.redo(); assert.equal(t.taps.length, 5);

  t = new TapTimer(text); t.pick(W(112, 0));
  const gaps = [[0, 1], [3, 4], [6, 7], [9, 10]].map(([start, end]) => ({ start: start!, end: end! }));
  for (const at of [2.2, 3.2, 5.2, 6.25, 9.2]) t.tap(t.next(at), at);
  const r = reaction(t.taps, gaps)!;
  assert.ok(Math.abs(r - 0.2) < 1e-6);
  t.gaps = gaps;
  near(t.segments(r, 12).map(s => [s.start, s.end]), [[1, 2], [2, 3], [4, 5], [5, 6], [7, 9]]);
  assert.equal(silenceBefore([], t.segments(r, 12), 9.5), 9);
  const take = newTake('m'); t.save(take);
  const u = new TapTimer(text); u.load(structuredClone(take));
  assert.deepEqual(u.segments(r, 12), t.segments(r, 12));
});
test('a click puts a word behind the playhead: paused, repeats, inside a segment, in a hole', () => {
  const t = new TapTimer(text), at = () => t.segments(0.2, 60).map(s => [s.item.word, s.start, s.end]), put = (w: number, x: number) => t.tap(W(112, w), x, 0, 0.2, 1, 60);
  t.pick(W(112, 0)); t.from = 1;
  assert.ok(put(0, 3) && put(1, 5)); // from the start, then from the segment before; no tap delay while paused
  assert.deepEqual(at(), [[0, 1, 3], [1, 3, 5]]);
  assert.equal(put(2, 5), false); // no room: nothing changes, nothing to undo
  t.seeked(); assert.ok(put(0, 7)); assert.equal(t.next(7).word, 1); // a repeat is one more segment and goes on from there
  assert.ok(put(1, 9));
  assert.deepEqual(at(), [[0, 1, 3], [1, 3, 5], [0, 5, 7], [1, 7, 9]]);
  t.seeked(); assert.ok(put(0, 4)); // inside: takes the start, the old word keeps the rest, later ones stay
  assert.deepEqual(at(), [[0, 1, 3], [0, 3, 4], [1, 4, 5], [0, 5, 7], [1, 7, 9]]);
  t.undo(); assert.equal(t.taps.length, 4);
  t.remove(t.segments(0.2, 60), false, 1); t.seeked(); assert.equal(t.next(4).word, 1);
  assert.ok(put(1, 4.5)); // the hole of a deleted word
  assert.deepEqual(at(), [[0, 1, 3], [1, 3, 4.5], [0, 5, 7], [1, 7, 9]]);
  t.seeked(); assert.ok(t.tap(W(112, 2), 11.2, 1, 0.2, 1, 60)); // playing: the tap delay counts
  near([at().at(-1)!], [[2, 9, 11]]);
  assert.ok(put(5, 14)); // words skipped on the way share the time
  assert.deepEqual(at().slice(5).map(x => x[0]), [3, 4, 5]); assert.equal(at().at(-1)![2], 14);
  assert.equal(new Set(t.taps.map(x => x.id)).size, t.taps.length);

  const u = new TapTimer(text); u.pick(W(112, 0)); u.gaps = [{ start: 2, end: 3 }, { start: 6, end: 7 }];
  assert.ok(u.tap(W(112, 0), 2.5, 0) && u.tap(W(112, 1), 5, 0)); // silences stay free
  assert.equal(u.tap(W(112, 2), 2.7, 0), false);
  assert.deepEqual(u.segments(0, 60).map(s => [s.start, s.end]), [[0, 2], [3, 5]]);
  const v = new TapTimer(text); v.pick(W(112, 0)); v.from = 8;
  assert.ok(v.tap(W(112, 0), 4, 0, 0, 2)); // before the found start: from the beginning of the video
  assert.deepEqual(v.segments(0, 60).map(s => [s.start, s.end]), [[2, 4]]);
});
test('grouping again and again never loses a word or its time', () => {
  const t = new TapTimer(text); t.pick(W(2, 0));
  for (let n = 1; n <= 60; n++) t.tap(t.next(n), n);
  const one = Grouping.fromSegments(text, t.segments(0, 99), 0, 99, 1).map((c, i) => ({ ...c, id: 'c' + i }));
  const five = Grouping.regroup(text, one, 5).map((c, i) => ({ ...c, id: 'd' + i }));
  const back = Grouping.regroup(text, five, 1);
  assert.deepEqual(back.map(c => [c.ayah, c.startWord, c.endWord, c.start, c.end]), one.map(c => [c.ayah, c.startWord, c.endWord, c.start, c.end]));
  assert.equal(Grouping.sizeOf(text, five), 5);
  assert.deepEqual(Grouping.room(text, five, 'd1'), { less: true, more: true });
});
test('word cuts give and take time; a session undoes edits', () => {
  const doc = project(), c = newCaption({ id: 'c', mediaId: 'a', surah: 112, ayah: 1, endWord: 3, start: 1, end: 5 });
  doc.manualCaptions.push(c);
  moveCut(c, 1, 2.5, null);
  assert.deepEqual(wordEdges(c), [1, 2.5, 3, 4, 5]);
  moveCut(c, 2, 2.8, 'end');
  assert.deepEqual(wordEnds(c, wordEdges(c)), [2.5, 2.8, 4, 5]);
  const s = new CaptionSession(doc, 'a', () => {}); s.ceiling = 10;
  assert.ok(s.beginTrim('c')); s.moveTrim('end', 7); assert.ok(s.endTrim(true));
  assert.equal(s.find('c')!.end, 7);
  s.undo(); assert.equal(s.find('c')!.end, 5); s.redo(); assert.equal(s.find('c')!.end, 7);
  assert.ok(s.beginTrim('c')); assert.equal(s.endTrim(true), false); assert.ok(s.canUndo);
});
test('styles: default, all captions, this caption; bad values are ignored', () => {
  const doc = project(), c = newCaption({ id: 'c' });
  doc.manualCaptions.push(c);
  writeStyle(doc, c, 'arabic', 'size', '150');
  assert.equal(resolveStyle(doc, c, 'arabic').num('size'), 150);
  writeStyle(doc, null, 'arabic', 'size', '900');
  assert.equal(resolveStyle(doc, c, 'arabic').num('size'), 300);
  writeStyle(doc, null, 'arabic', 'color', 'red');
  assert.equal(resolveStyle(doc, c, 'arabic').raw('color'), '#FFFFFF');
  assert.equal(new Set(FIELDS.map(f => f.key)).size, FIELDS.length);
});
test('every template value is a real setting of a real effect, presets come back the same', () => {
  assert.ok(EFFECTS.length >= 60);
  assert.equal(new Set(EFFECTS.map(e => e.type)).size, EFFECTS.length);
  for (const t of TEMPLATES) {
    const doc = project();
    applyTemplate(doc, t, 20);
    for (const [type, values] of t.effects) for (const [k, v] of Object.entries(values)) assert.equal(resolveEffect(doc, type).raw(k), v, `${t.id} ${type} ${k}`);
    const saved = capturePreset(doc, 'x'), other = project();
    applyPreset(other, saved);
    assert.deepEqual(other.overlays, doc.overlays);
    assert.deepEqual(effectsOn(other, 'Video only'), effectsOn(doc, 'Video only'));
    for (const shape of [0, 1, 2, 3] as const) { // twice on every canvas shape: one flower, one surah name, the user's own things kept
      doc.metadata.aspectRatio = shape;
      doc.elements.push({ ...newElement('text'), id: 'own', text: 'mine' });
      applyTemplate(doc, t, 20); applyTemplate(doc, t, 20);
      assert.deepEqual(doc.elements.map(e => e.kind).sort(), [...t.elements(t.places[shape]!, null).map(e => e.kind!), 'text'].sort());
      doc.elements = doc.elements.filter(e => e.kind !== 'text');
    }
  }
});
test('Old film: a window for every canvas shape, the text inside it; a surah name of the user stays, the flower template takes its own along', () => {
  const flower = TEMPLATES.find(t => t.id === 'flower')!, film = TEMPLATES.find(t => t.id === 'film')!, doc = project(), kinds = () => doc.elements.map(e => e.kind);
  for (const shape of [0, 1, 2, 3] as const) {
    doc.metadata.aspectRatio = shape; applyTemplate(doc, film, 20);
    const e = resolveEffect(doc, 'fxFilmFrame'), p = doc.captionPlacement, [w, h] = film.places[shape]!.film!, low = 0.5 + h / 200;
    assert.deepEqual([e.num('wide'), e.num('high')], [w, h]);
    assert.ok(p.centerY < p.trY && p.trY < low - 0.05 && p.centerY > 1 - low && p.width < w / 100, 'in the window');
  }
  doc.elements = [newElement('surah')]; applyTemplate(doc, film, 20); assert.deepEqual(kinds(), ['surah']);
  applyTemplate(doc, flower, 20); assert.deepEqual(kinds().sort(), ['logo', 'surah']);
  applyTemplate(doc, film, 20); assert.deepEqual(kinds(), []);
});
test('frames: closed from all sides, held on the picture like a mask, several, in front of the video effects; effects taken out are not offered', () => {
  const doc = project();
  for (const shape of [0, 1, 2, 3] as const) {
    doc.metadata.aspectRatio = shape; doc.overlays = [];
    const k = addFrame(doc), m = frameShape(doc, k), side = [16 / 9, 1, 0.8, 9 / 16][shape]!, w = Math.max(side, 1), h = Math.max(1 / side, 1);
    assert.ok(Math.abs((w - m.w) / 2 - 0.06) < 1e-6 && Math.abs((h - m.h) / 2 - 0.06) < 1e-6, 'as far in on every side'); assert.ok(Math.abs(frameIn(doc, k) - 0.06) < 1e-6);
    closeFrame(doc, k, 0.2); assert.ok(Math.abs(frameIn(doc, k) - 0.2) < 1e-6);
    shapeFrame(doc, k, { ...m, x: 0.4, y: 0.7, w: 0.5, h: 0.25, angle: 30 }); const n = frameShape(doc, k);
    for (const [a, b] of [[n.x, 0.4], [n.y, 0.7], [n.w, 0.5], [n.h, 0.25], [n.angle, 30]] as const) assert.ok(Math.abs(a - b) < 1e-3);
    assert.equal(resolveEffect(doc, k).raw('layer'), 'Video only');
  }
  const two = addFrame(doc); assert.notEqual(two, 'fxFilmFrame'); assert.ok(isFrame(two)); settleLayers(doc);
  addEffect(doc, 'fxFilmLook'); settleLayers(doc);
  assert.deepEqual(drawOrder(doc, 0).video.map(o => o.type), ['fxFilmLook', 'fxFilmFrame', 'fxFilmFrame']);
  removeEffect(doc, two); assert.equal(activeEffects(doc).filter(isFrame).length, 1);
  const offered = EFFECTS.filter(e => !REPLACED.has(e.type)).map(e => e.label);
  for (const n of ['Twirl', 'Wave Warp', 'Spin Blur', 'Directional Blur', 'Polar Coordinates', 'Halftone', 'Tile Shift', 'Invert', 'Find Edges', 'Emboss', 'Toon', 'Manga', '8 bit', 'Basic Correction', 'Water Caustics', 'Water Caustics 2', 'Water Caustics 3', 'Ice Caustics', 'Cracked Glass']) { assert.ok(!offered.includes(n), n); assert.ok(EFFECTS.some(e => e.label === n), n + ' still opens in old projects'); }
  assert.equal(offered.filter(n => /glitch/i.test(n)).length, 8); assert.ok(offered.includes('Old film'));
});
test('Light on black: the user\'s person and line stay, feet on the ground in every shape, earphones only before the recitation', () => {
  const light = TEMPLATES.find(t => t.id === 'light')!, film = TEMPLATES.find(t => t.id === 'film')!, doc = project(), part = (p: string) => doc.elements.find(e => e.part === p);
  const side = [16 / 9, 1, 0.8, 9 / 16].map(a => Math.min(1, a)), feet = (tall: number) => { const e = part('person')!; return e.y + (e.size * 0.22 * tall * side[doc.metadata.aspectRatio]!) / 2; };
  assert.equal(firstCaption(doc), null);
  doc.media.push({ ...doc.media[0]!, id: 'man', kind: 2, pixelWidth: 600, pixelHeight: 900 });
  for (const shape of [0, 1, 2, 3] as const) {
    doc.metadata.aspectRatio = shape; doc.elements = []; applyTemplate(doc, light, 20);
    assert.ok(feet(1) > 1 && feet(1) < 1.03); assert.ok(part('earphones')!.end <= part('person')!.start);
    const high = part('person')!.size; changePicture(doc, part('person')!, 'man'); assert.ok(Math.abs(part('person')!.size * 1.5 - high) < 1e-9); const f = feet(1.5); assert.ok(f > 1 && f < 1.03);
    { const e = structuredClone(part('person')!); doc.media.push({ ...doc.media[0]!, id: 'wide', kind: 2, pixelWidth: 1920, pixelHeight: 600 }); changePicture(doc, part('person')!, 'wide'); changePicture(doc, part('person')!, 'man'); assert.ok(Math.abs(part('person')!.size - e.size) < 1e-9 && Math.abs(part('person')!.y - e.y) < 1e-9, 'as high as before the wide picture'); }
    part('hint')!.text = 'mine'; applyTemplate(doc, light, 20);
    assert.deepEqual([part('person')!.mediaAssetId, part('hint')!.text, doc.elements.length], ['man', 'mine', 3]); assert.ok(Math.abs(feet(1.5) - f) < 1e-9);
  }
  // in front: dust, the wave, the glow over the captions; person and earphones behind them
  const o = drawOrder(doc, 2); assert.deepEqual(o.above.map(s => s.effect?.type), ['nvGlow', 'nvHeatWave', 'fxDust']); assert.deepEqual(o.below.map(s => s.element?.part), ['hint', 'earphones']);
  // a preset brings no picture of another project, but uses the one that is here
  const saved = capturePreset(doc, 'x'); assert.ok(!JSON.stringify(saved).includes('"man"')); applyPreset(doc, saved); assert.equal(part('person')!.mediaAssetId, 'man'); assert.equal(doc.elements.filter(e => e.kind === 'logo').length, 2);
  // another template: what was only a stand-in goes, the user's own picture stays
  applyTemplate(doc, film, 20); assert.deepEqual(doc.elements.map(e => e.part).sort(), ['hint', 'person']);
  doc.elements = []; doc.manualCaptions = [newCaption({ id: 'c', mediaId: 'b', start: 2.5, end: 3 }), newCaption({ id: 'd', mediaId: 'a', start: 0.4, end: 3 })];
  assert.equal(firstCaption(doc), 0.4); applyTemplate(doc, light, 20); assert.deepEqual(doc.elements.map(e => [e.part, e.start]), [['person', 0]]);
  const e = { ...newElement('logo'), start: 1, end: 5, fadeIn: 1, fadeOut: 2 }; assert.deepEqual([0.5, 1.5, 3, 4, 5].map(t => elementLight(e, t, 9)), [0, 0.5, 1, 0.5, 0]); assert.equal(elementLight({ ...e, end: -1 }, 8, 9), 0.5);
});
test('fade to a colour between clips, fade in and out of the whole video; older projects have none', () => {
  const doc = project(), b = doc.videoClips[1]!;
  Object.assign(b, { transition: 'colour', transitionLength: 1 });
  let c = T.transitionAt(doc, 9.75)!; assert.deepEqual([c.kind, c.until, c.since, c.colour], [T.FADE_COLOUR, 0.25, Infinity, T.WARM_GREY]);
  b.transitionColour = '#112233'; c = T.transitionAt(doc, 10.25)!; assert.deepEqual([c.since, c.colour], [0.25, '#112233']); assert.equal(T.transitionAt(doc, 8), null);
  assert.equal(T.endsAt(doc, 0), null);
  Object.assign(doc.ends, { fadeIn: 1, fadeOut: 2 });
  assert.deepEqual([0, 0.5, 5, 13, 14].map(t => T.endsAt(doc, t)?.left ?? null), [0, 0.5, null, 0.5, 0]);
  T.remove(doc, 'b'); assert.equal(T.endsAt(doc, 9)!.left, 0.5, 'the end moves with the video');
  doc.audioClips = [newClip({ id: 'long', sourceOut: 30 })]; assert.deepEqual([9, 10, 20].map(t => T.endsAt(doc, t)!.left), [0.5, 0, 0], 'a longer sound does not move it');
  const none = structuredClone(doc); none.videoClips = []; assert.equal(T.endsAt(none, 29)!.left, 0.5, 'only a sound: its end');
  const old = structuredClone(doc) as Partial<ProjectDocument>; delete old.ends; assert.equal(openDocument(old).ends.fadeOut, 0);
});
test('a split clip is a cut but no new scene', () => {
  const doc = project(); assert.ok(T.split(doc, 'a', 4, has).ok);
  let s = T.shotAt(doc, 3.5); assert.equal(s.untilCut, 0.5); assert.equal(s.untilScene, 6.5); assert.equal(s.sinceScene, Infinity);
  s = T.shotAt(doc, 11); assert.equal(s.sinceCut, 1); assert.equal(s.sinceScene, 1); assert.equal(s.untilScene, Infinity);
});
test('motion: at rest in the middle, gone at the ends, current word lit', () => {
  const doc = project();
  for (const e of TRANSITIONS) { assert.deepEqual(poseOf(e, 1, false), poseOf('None', 1, false)); if (e !== 'None') assert.equal(poseOf(e, 0, false).alpha, 0, e); }
  writeEffect(doc, 'transition', 'in', 'Fade'); writeEffect(doc, 'words', 'highlight', 'Colour');
  const m = new Motions(doc, null), at = m.at(1.5, 4, [0, 1, 2, 3], []);
  assert.deepEqual(at.ar.marks, [0, 1, 0, 0]);
  const end = (t: number) => { const x = new Motions(doc, null).at(t, 4, [0, 1, 2, 3], []); return [x.ar.marks[3], x.signMark]; };
  for (const t of [2.9, 3.4, 3.95]) { const [word, sign] = end(t); assert.equal(word, sign); } // the last word and the ayah number are one
  assert.equal(at.arabic.alpha, 1);
  assert.equal(m.at(0, 4, [0, 1, 2, 3], []).arabic.alpha, 1); // the whole frame fades instead
  const cap = (start: number, end: number) => newCaption({ start, end }), caps = [cap(1, 2), cap(2, 3), cap(5, 6)];
  assert.equal(framePose(doc, caps, 2)!.alpha, 0);
  assert.equal(framePose(doc, caps, 2.6), null);
  assert.equal(framePose(doc, caps, 4), null);
  writeEffect(doc, 'transition', 'layer', 'Text only');
  assert.equal(framePose(doc, caps, 2), null);
  assert.equal(new Motions(doc, null).at(0, 4, [0, 1, 2, 3], []).arabic.alpha, 0);
});
test('effects lie on video and text together unless they are kept apart', () => {
  const doc = project(), on = (l: string) => effectsOn(doc, l);
  for (const t of ['fxBlur', 'fxDim', 'nvShiftChannels']) if (EFFECTS.some(e => e.type === t)) setEffect(doc, t, true);
  assert.ok(on('Video and text').includes('fxBlur'));
  assert.deepEqual(on('Video only'), ['fxDim']);
  setLayer(doc, 'fxBlur', 'Video only');
  assert.ok(on('Video only').includes('fxBlur') && !on('Video and text').includes('fxBlur'));
});
test('heard words become captions: a repeat is its own caption, letters and doubts stay with their word', () => {
  const w = (word: number, start: number, end: number, doubt = false) => ({ book: 1, ayah: 2, word, start, end, doubt, letters: [2, 0, 3, 0.4] });
  const said = [w(0, 0, 1), w(1, 1.1, 2), w(2, 3, 4, true), w(1, 5, 6), w(2, 6, 7), w(3, 7, 7)], caps = captionsFrom(text, said, 0, 10, 0);
  assert.deepEqual(caps.map(c => [c.startWord, c.endWord, c.start, c.end]), [[0, 2, 0, 4], [1, 3, 5, 7]]);
  assert.deepEqual(caps[0]!.doubts, [2]);
  assert.equal(caps[1]!.letters!.length, 3);
  const small = Grouping.regroup(text, caps, 1);
  assert.equal(small.length, 6); // the word heard in no time is there too
  assert.deepEqual(small.map(c => c.letters!.length), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(small.map(c => c.doubts?.length ?? 0), [0, 0, 1, 0, 0, 0]);
  assert.deepEqual(Grouping.regroup(text, small, 0).map(c => [c.startWord, c.endWord]), [[0, 2], [1, 3]]);
});
test('what Nano noticed stays with its word when captions are regrouped', () => {
  const note = (why: string) => ({ why: [why], madds: [[4, 1.2]] as [number, number][] }), heard = (t: string, start: number) => ({ text: t, start, end: start + 0.05 });
  const w = (word: number, start: number, end: number, why = '') => ({ book: 1, ayah: 2, word, start, end, doubt: !!why, letters: [2, 0], ...(why ? { note: note(why) } : {}) });
  const said = [w(0, 1, 2, 'short'), w(1, 2, 3), w(2, 5, 5, 'silent'), w(3, 5, 6.5, 'stretch')]; // the third was heard in no time: it takes 0.12 s of the fourth
  const caps = captionsFrom(text, said, 0, 10, 1, [heard('before', 0.5), heard('a', 2.4), heard('b', 2.6), heard('c', 5.05), heard('d', 6)]);
  const seen = (l: typeof caps) => l.map(c => [c.startWord, c.notes?.map(x => x?.why?.[0] ?? null) ?? null, c.left?.map(x => x.text) ?? []]);
  const one = seen(caps);
  assert.deepEqual(one, [[0, ['short'], ['before']], [1, null, ['a', 'b']], [2, ['silent'], ['c']], [3, ['stretch'], ['d']]]);
  const all = Grouping.regroup(text, caps, 4);
  assert.deepEqual(seen(all), [[0, ['short', null, 'silent', 'stretch'], ['before', 'a', 'b', 'c', 'd']]]);
  assert.deepEqual(all[0]!.notes![3], note('stretch'));
  assert.deepEqual(seen(Grouping.regroup(text, Grouping.regroup(text, caps, 2), 1)), one);
  assert.deepEqual(seen(Grouping.regroup(text, all, 1)), one);
});
test('translation words follow the recited word they mean', () => {
  const toks = tokens('Guide us to the straight path'), of = align(toks, ['Guide us', '(to) the path', 'the straight'])!;
  assert.equal(of[0], 0); assert.equal(of[4], 2); assert.equal(of[5], 1);
  assert.deepEqual(translationStarts(['a', 'b'], [0, 1], [1, 2, 3], [2, 3], [0, 1]), [0, 1]);
});
test('documents: phone projects open, newer or damaged ones are refused', () => {
  const doc = project();
  assert.deepEqual(openDocument(structuredClone(doc)), doc);
  assert.throws(() => openDocument({ ...doc, schemaVersion: 99 }), /newer/);
  assert.throws(() => openDocument({}), /damaged/);
  assert.equal(openDocument({ schemaVersion: 1, metadata: doc.metadata, videoClips: [{ id: 'q' }] }).videoClips[0]!.volume, 1);
});
test('glide: a flick goes on, a rested finger does not, a slow phone with few steps still glides', () => {
  const run = (steps: [number, number][], lift: number) => { const f = new T.Fling(); steps.forEach(([t, x]) => f.sample(t, x)); return f.start(lift) ? Math.round(f.velocity) : 0; };
  assert.equal(run([[0, 0], [0.016, 16], [0.032, 32], [0.048, 48]], 0.055), 1000);
  assert.equal(run([[0, 0], [0.016, 16], [0.032, 32]], 0.4), 0);
  assert.equal(run([[0, 0], [0.12, 120]], 0.13), 1000);
  assert.equal(run([[0, 0], [0.05, 5]], 0.06), 0);
});
test('layers: nothing chosen = drawn as ever; moved up = in front; a drop on something opens a row there', () => {
  const doc = project(), text = (id: string, start = 0, end = -1) => ({ ...newElement('text'), id, start, end }), rows = () => Object.fromEntries(thingLayers(doc).rows), order = () => { const o = drawOrder(doc, 1), n = (l: typeof o.above) => l.map(s => s.element?.id ?? s.effect!.type).join(); return n(o.below) + ' | ' + n(o.above); };
  doc.overlays = []; doc.elements = [text('a'), text('b')];
  for (const t of ['fxGlitch', 'fxBlur']) setEffect(doc, t, true);
  assert.equal(order(), 'a,b | fxBlur,fxGlitch'); // blur before glitch, as they always were
  assert.deepEqual(rows(), { 'fx:fxGlitch': 0, 'fx:fxBlur': 1, b: 2, a: 3 });
  settleLayers(doc);
  setEffect(doc, 'fxSnow', true); assert.equal(rows()['fx:fxSnow'], 0, 'a new effect comes in front'); settleLayers(doc);
  doc.elements.push(text('c')); settleLayers(doc); assert.equal(order(), 'a,b,c | fxBlur,fxGlitch,fxSnow'); // a new text under the effects on everything
  assert.ok(moveThing(doc, 'a', 0, -1, -1)); assert.equal(order(), 'b,c | fxBlur,fxGlitch,fxSnow,a');
  assert.ok(!moveThing(doc, 'a', 0, -1, 0), 'already there'); assert.ok(!moveThing(doc, 'a', 0, -1, -1), 'a new row above the top one is the same');
  assert.ok(moveThing(doc, 'a', 0, -1, rows()['c']!)); assert.equal(order(), 'b,a,c | fxBlur,fxGlitch,fxSnow'); assert.equal(rows()['a'], rows()['c']! + 1, 'pulled down: a row of its own behind it');
  assert.ok(moveThing(doc, 'a', 0, -1, rows()['c']!)); assert.equal(order(), 'b,c,a | fxBlur,fxGlitch,fxSnow', 'pulled up: in front of it');
  setEffect(doc, 'fxBlur', false); setEffect(doc, 'fxBlur', true); assert.equal(rows()['fx:fxBlur'], 0);
});
test('layers: where something held lands: in a free row, or a new one between two rows and beside a taken one', () => {
  const at = (v: number, taken: number[] = [], from = 3, alone = true, n = 4) => { const l = landing(v, n, from, alone, r => taken.includes(r)); return (l.fresh ? 'new ' : '') + l.row; };
  assert.deepEqual([-0.3, 0.5, 0.9, 1.1, 1.5].map(v => at(v)), ['new 0', '0', 'new 1', 'new 1', '1']);
  assert.deepEqual([0.3, 0.7].map(v => at(v, [0])), ['new 0', 'new 1']); // on something: the pointer's side
  assert.deepEqual([3.05, 3.5, 3.95, 4.4].map(v => at(v)), ['3', '3', '3', '3']); // alone on its row: beside itself is where it is
  assert.deepEqual([3.05, 4.4].map(v => at(v, [], 3, false)), ['new 3', 'new 4']); // out of a shared row
  assert.equal(at(2.7, [2]), 'new 2'); assert.equal(at(1.3, [1], 0), 'new 2'); // onto the neighbour = past it
  assert.equal(at(2.9), '2');
  const doc = project(), e = (id: string) => ({ ...newElement('text'), id, start: 0, end: -1 }), row = (id: string) => thingLayers(doc).rows.get(id);
  doc.overlays = []; doc.elements = [e('c'), e('b'), e('a')]; settleLayers(doc);
  assert.ok(moveThing(doc, 'a', 0, -1, 2, true)); assert.deepEqual(['b', 'a', 'c'].map(row), [0, 1, 2]);
  assert.ok(!moveThing(doc, 'a', 0, -1, 1, true)); assert.ok(!moveThing(doc, 'a', 0, -1, 2, true));
});
test('layers: things that do not meet share a row, edges stop at the neighbours, one that grew moves out', () => {
  const doc = project(), e = (id: string, start: number, end: number) => ({ ...newElement('text'), id, start, end }), row = (id: string) => thingLayers(doc).rows.get(id);
  doc.overlays = []; doc.elements = [e('a', 0, 2), e('b', 3, 5)];
  settleLayers(doc); assert.equal(thingLayers(doc).count, 1);
  assert.deepEqual(roomFor(doc, 'a'), { from: 0, to: 3 }); assert.deepEqual(roomFor(doc, 'b'), { from: 2, to: Infinity });
  assert.ok(moveThing(doc, 'b', 1, 3, 0)); assert.equal(row('b'), 0); assert.equal(row('a'), 1); assert.equal(doc.elements[1]!.start, 1);
  assert.ok(moveThing(doc, 'b', 2, 4, 1)); assert.equal(thingLayers(doc).count, 1, 'the empty row is gone');
  doc.elements[0]!.end = -1; settleLayers(doc); assert.notEqual(row('a'), row('b'));
});
test('an effect on the whole video is a full box, and a full box is the whole video again', () => {
  for (const a of [16 / 9, 1, 0.8, 9 / 16]) { const m = wholeMask(a); assert.ok(coversAll(m, a)); assert.ok(!coversAll({ ...m, w: m.w * 0.9 }, a)); assert.ok(!coversAll({ ...m, feather: 0.1 }, a)); }
});
test('an effect can be added many times: each has its own settings, place, time and layer', () => {
  const doc = project(); doc.overlays = []; doc.elements = [];
  const a = addEffect(doc, 'nvGlow'), b = addEffect(doc, 'nvGlow'), c = addEffect(doc, 'nvGlow');
  assert.equal(a, 'nvGlow'); assert.equal(new Set([a, b, c]).size, 3); assert.deepEqual(effectKeys(doc, 'nvGlow'), [a, b, c]);
  assert.deepEqual([a, b, c].map(k => effectLabel(doc, k)), ['Glow', 'Glow 2', 'Glow 3']);
  writeEffect(doc, b, 'intensity', '2'); setLayer(doc, c, 'Video only');
  assert.equal(resolveEffect(doc, b).num('intensity'), 2); assert.notEqual(resolveEffect(doc, a).num('intensity'), 2); assert.equal(resolveEffect(doc, b).key, b);
  assert.equal(resolveEffect(doc, a).raw('layer'), 'Video and text'); assert.equal(resolveEffect(doc, c).raw('layer'), 'Video only');
  settleLayers(doc); const { rows } = thingLayers(doc); assert.equal(new Set([a, b, c].map(k => rows.get('fx:' + k))).size, 3, 'a row each');
  assert.ok(moveThing(doc, 'fx:' + b, 2, 4, -1)); const o = placedEffects(doc).find(x => effectKey(x) === b)!; assert.deepEqual([o.start, o.end], [2, 4]);
  assert.equal(placedEffects(doc).find(x => effectKey(x) === a)!.start ?? 0, 0, 'the first stays');
  assert.equal(drawOrder(doc, 3).above.length, 2); assert.equal(drawOrder(doc, 1).above.length, 1);
  assert.deepEqual(openDocument(structuredClone(doc)), doc);
  removeEffect(doc, b); assert.deepEqual(effectKeys(doc, 'nvGlow'), [a, c]); assert.equal(effectLabel(doc, c), 'Glow 2'); assert.ok(!doc.overlays.some(x => effectKey(x) === b));
  removeEffect(doc, a); assert.deepEqual(effectKeys(doc, 'nvGlow'), [c]); assert.equal(addEffect(doc, 'nvGlow'), a, 'the first place is taken again');
});
test('text effects many times too, also for one caption alone; they are blocks with a time', () => {
  const doc = project(); doc.overlays = []; const [cap, other] = [1, 2].map(n => ({ ...newCaption(), id: 'c' + n })) as [Caption, Caption]; doc.manualCaptions = [cap, other];
  const a = addEffect(doc, 'textGold'), b = addEffect(doc, 'textGold', cap);
  assert.deepEqual(effectKeys(doc, 'textGold'), [a]); assert.deepEqual(effectKeys(doc, 'textGold', cap), [a, b]); assert.deepEqual(effectKeys(doc, 'textGold', other), [a]);
  writeEffect(doc, b, 'strength', '50', cap); assert.equal(resolveEffect(doc, b, cap).num('strength'), 50); assert.notEqual(resolveEffect(doc, a, cap).num('strength'), 50);
  assert.deepEqual(placedEffects(doc).map(effectKey), [a]); assert.ok(thingLayers(doc).rows.has('fx:' + a));
  removeEffect(doc, b, cap); assert.deepEqual(effectKeys(doc, 'textGold', cap), [a]); assert.equal(doc.overlays.length, 1); assert.ok(!cap.overlayStyle.values.some(v => v.key.includes('~')));
});
test('templates keep what the user changed; only `return to original` puts them back', () => {
  const doc = project(), t = (id: string) => TEMPLATES.find(x => x.id === id)!, light = t('light'), flower = t('flower');
  chooseTemplate(doc, light, 20); const made = JSON.stringify([doc.overlays, doc.captionLook]);
  writeEffect(doc, 'nvGlow', 'intensity', '3'); const more = addEffect(doc, 'nvGlow'); const person = doc.elements.find(e => e.part === 'person')!; person.x = 0.2; doc.elements.push({ ...newElement('text'), id: 'mine', text: 'mine' });
  chooseTemplate(doc, light, 20); assert.equal(resolveEffect(doc, 'nvGlow').num('intensity'), 3, 'chosen again: nothing moves'); assert.equal(doc.elements.find(e => e.part === 'person')!.x, 0.2);
  chooseTemplate(doc, flower, 20); assert.equal(doc.templateId, 'flower'); assert.notEqual(resolveEffect(doc, 'nvGlow').num('intensity'), 3); assert.ok(!doc.elements.some(e => e.part === 'person')); assert.ok(doc.elements.some(e => e.id === 'mine'));
  doc.elements.find(e => e.id === 'mine')!.text = 'still mine'; writeEffect(doc, 'nvSnowFlake', 'opacity', '0.9');
  chooseTemplate(doc, light, 20); assert.equal(resolveEffect(doc, 'nvGlow').num('intensity'), 3, 'as it was left'); assert.ok(effectKeys(doc, 'nvGlow').includes(more)); assert.equal(doc.elements.find(e => e.part === 'person')!.x, 0.2);
  assert.deepEqual(doc.elements.filter(e => e.id === 'mine').map(e => e.text), ['still mine'], 'own texts once, as they are now'); assert.ok(!doc.elements.some(e => e.mediaAssetId === 'builtin:flower'));
  originalTemplate(doc, light, 20); assert.equal(JSON.stringify([doc.overlays, doc.captionLook]), made, 'as it was made'); assert.notEqual(doc.elements.find(e => e.part === 'person')!.x, 0.2); assert.ok(doc.elements.some(e => e.id === 'mine'), 'own texts stay');
  chooseTemplate(doc, flower, 20); assert.equal(resolveEffect(doc, 'nvSnowFlake').num('opacity'), 0.9);
  assert.deepEqual(openDocument(structuredClone(doc)), doc);
});
test('a new text goes under the effects on everything, also with text effects in front of them', () => {
  const doc = project(); doc.overlays = []; doc.elements = [];
  setEffect(doc, 'nvGlow', true); settleLayers(doc); addEffect(doc, 'textGold'); addEffect(doc, 'textGold'); settleLayers(doc);
  doc.elements.push({ ...newElement('text'), id: 't' }); settleLayers(doc);
  const o = drawOrder(doc, 1); assert.deepEqual([o.below.map(s => s.element?.id), o.above.map(s => s.effect?.type)], [['t'], ['nvGlow']]);
});
test('an old project (no template looks, no copies) opens with the same look, and its template can be left and chosen again', () => {
  for (const t of TEMPLATES) {
    const old = project(); applyTemplate(old, t, 20); setEffect(old, 'textGold', true); setEffect(old, 'textSweep', true); settleLayers(old);
    const raw = structuredClone(old) as Partial<ProjectDocument>; delete raw.templateLooks; for (const e of raw.elements!) delete e.made;
    const { templateLooks, ...rest } = openDocument(structuredClone(raw)); assert.deepEqual(templateLooks, []); assert.deepEqual(rest, raw, t.name + ': nothing changed by opening');
    const doc = openDocument(structuredClone(raw)), seen = (d: ProjectDocument) => JSON.stringify([d.overlays, d.captionLook, d.captionPlacement, d.elements]), was = seen(doc);
    chooseTemplate(doc, TEMPLATES.find(x => x !== t)!, 20); assert.notEqual(seen(doc), was); chooseTemplate(doc, t, 20); assert.equal(seen(doc), was, t.name + ': as it was left');
  }
});
test('undo in the captions screen takes a change of template back, with the look it was left in', () => {
  const doc = project(), t = (id: string) => TEMPLATES.find(x => x.id === id)!; doc.manualCaptions = [{ ...newCaption(), id: 'c', mediaId: 'a', end: 2 }];
  chooseTemplate(doc, t('light'), 20); writeEffect(doc, 'nvGlow', 'intensity', '3'); writeStyle(doc, doc.manualCaptions[0]!, 'arabic', 'color', '#FF0000');
  const s = new CaptionSession(doc, 'a', () => {}), was = JSON.stringify(doc);
  s.mark(); chooseTemplate(doc, t('flower'), 20); const switched = JSON.stringify(doc); assert.equal(doc.templateLooks.length, 1);
  s.mark(); originalTemplate(doc, t('flower'), 20);
  assert.ok(s.undo()); assert.equal(JSON.stringify(doc), switched); assert.ok(s.undo()); assert.equal(JSON.stringify(doc), was); assert.ok(s.redo()); assert.equal(JSON.stringify(doc), switched);
});

test('words passed over share the time up to the voice\'s end, and are refused where there is no time for them', () => {
  const t = new TapTimer(text);
  t.pick(W(112, 0));
  assert.ok(t.tap(W(112, 0), 2, 1, 0.3, 0, 10) && t.tap(W(112, 4), 6, 1, 0.3, 0, 10));
  const s = t.segments(0.3, 10);
  assert.equal(s.length, 5);
  assert.ok(Math.abs(s[4]!.end - 5.7) < 1e-9 && s[4]!.end - s[4]!.start > 0.3, 'the last one is as long as the others');
  const was = JSON.stringify(t.taps);
  assert.equal(t.tap(W(112, 12), 6.1, 1, 0.3, 0, 10), false);
  assert.equal(JSON.stringify(t.taps), was);
});
test('every canvas size: names, export sizes, the nearest template place', () => {
  assert.equal(new Set(T.SHAPES.map(s => s.label)).size, 8); assert.deepEqual(T.SHAPES.map(s => s.label).sort(), ['16:9', '1:1', '21:9', '2:1', '3:4', '4:3', '4:5', '9:16'].sort());
  for (const { value } of T.SHAPES) { const [w, h] = T.videoSize(value, 1080); assert.ok(w % 8 === 0 && h % 2 === 0 && Math.min(w, h) >= 1072 && Math.abs(w / h / T.ratioOf(value) - 1) < 0.01, `${w} ${h}`); assert.ok(T.nearShape(value) >= 0 && T.nearShape(value) < 4); }
  assert.deepEqual([4, 5, 6, 7].map(a => T.nearShape(a as 4)), [0, 2, 0, 0].map((x, i) => (i === 0 ? T.nearShape(4) : x))); assert.equal(T.detectAspect(1440, 1080), 4); assert.equal(T.detectAspect(1080, 1920), 3);
  for (const t of TEMPLATES) for (const { value } of T.SHAPES) { const doc = project(); doc.metadata.aspectRatio = value; applyTemplate(doc, t, 20); assert.equal(doc.templateId, t.id); }
});
