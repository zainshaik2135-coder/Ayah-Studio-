// Transitions between clips (rules/transitions.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MediaKind, newClip, newProject } from '../src/model/document.ts';
import { drawnMixes } from '../src/render/mixer.ts';
import { layoutVideo } from '../src/rules/timeline.ts';
import { EASES, MIXES, MIX_GROUPS, eased, mixAt, mixOf } from '../src/rules/transitions.ts';

test('every transition on the list is drawn, no name twice', () => {
  assert.deepEqual([...drawnMixes].sort(), MIXES.map(t => t.id).sort());
  assert.equal(new Set(MIXES.map(t => t.name)).size, MIXES.length);
  assert.ok(MIXES.length >= 60 && MIX_GROUPS.length === 8);
  for (const old of ['flash', 'dip', 'glitch', 'colour']) assert.equal(mixOf(old), undefined, 'the older ones with the text keep their names');
});
test('speed curves begin at 0, end at 1 and never go back', () => {
  for (const { value } of EASES) { let last = -1; for (let p = 0; p <= 1.0001; p += 0.05) { const v = eased(Math.min(1, p), value); assert.ok(v >= last); last = v; } assert.deepEqual([eased(0, value), eased(1, value)], [0, 1]); }
});
test('video, picture, video: the clip before goes on behind the change, never past its file', () => {
  const d = newProject('x'), m = (id: string, kind: number, durationSeconds: number) => d.media.push({ id, kind, durationSeconds, fileName: id, playbackFileName: '', fileSizeBytes: 1, pixelWidth: 16, pixelHeight: 9 });
  m('a', MediaKind.Video, 10); m('p', MediaKind.Image, 0); m('b', MediaKind.Video, 5);
  d.videoClips.push(newClip({ mediaAssetId: 'a', sourceIn: 1, sourceOut: 4 }), newClip({ mediaAssetId: 'p', sourceOut: 3 }), newClip({ mediaAssetId: 'b', sourceOut: 5 }), newClip({ mediaAssetId: 'a', sourceOut: 2 }));
  layoutVideo(d);
  assert.equal(mixAt(d, 3.1), null);
  for (const c of d.videoClips) { c.transition = 'melt'; c.transitionLength = 1; }
  assert.equal(mixAt(d, 0.1), null, 'nothing before the first clip'); assert.equal(mixAt(d, 2.99), null);
  const x = mixAt(d, 3.5)!; assert.equal(x.before, d.videoClips[0]); assert.equal(x.at, 4.5); assert.equal(x.mix.p, 0.5); assert.equal(mixAt(d, 4.01), null);
  assert.equal(mixAt(d, 6.5)!.before, d.videoClips[1]);
  const y = mixAt(d, 11.5)!; assert.equal(y.before, d.videoClips[2]); assert.ok(y.at >= 4.9 && y.at < 5, 'its file ends there: the last picture stays');
  d.videoClips[1]!.transitionLength = 3; assert.equal(mixAt(d, 5.8), null, 'never longer than the clip'); assert.ok(mixAt(d, 5.6));
});
