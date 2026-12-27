// Captions and the words to tap are one thing: `tapsOf` and `Grouping.renew` (rules/captions.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CapKind, clone, newTake, setOv, type Caption } from '../src/model/document.ts';
import { Grouping, TapText, captionsFrom, tapsOf } from '../src/rules/captions.ts';
import { TapTimer } from '../src/rules/tap.ts';

const quran = JSON.parse(readFileSync(new URL('../../Assets/AyahStudio/Quran/Resources/quran-uthmani.json', import.meta.url), 'utf8')) as { surahs: { ayahs: { text: string }[] }[] };
const text = new TapText(s => quran.surahs[s - 1]!.ayahs.map(a => a.text));
const plain = (caps: readonly Caption[]) => caps.map(({ id: _, ...c }) => ({ ...c, start: +c.start.toFixed(4), end: +c.end.toFixed(4), wordCuts: c.wordCuts.map(x => +x.toFixed(4)), wordEnds: c.wordEnds.map(x => +x.toFixed(4)) }));
/** Bismillah and 39:1-4 as Nano gives them: 0.6 s a word, one repeat, notes. */
function said(size: number): Caption[] {
  const list: Parameters<typeof captionsFrom>[1][number][] = []; let t = 1;
  const add = (book: number, ayah: number, word: number) => { list.push({ book, ayah, word, start: t, end: t + 0.55, doubt: word === 2, letters: [t], note: { why: ['short'] } } as never); t += 0.6; };
  text.book(-2).forEach(w => add(-2, 0, w.index));
  for (const w of text.book(39)) { if (w.ayah > 4) break; add(39, w.ayah, w.index); }
  for (const w of text.book(39)) if (w.ayah === 4 && w.index < 3) add(39, 4, w.index); // said again
  return captionsFrom(text, list, 0, 200, size);
}
const segments = (caps: Caption[]) => { const t = new TapTimer(text), k = newTake('m'); k.taps = tapsOf(text, caps); k.from = -1; t.load(k); return { t, all: () => t.segments(0, 200) }; };

test('captions of any size become words to tap and come back exactly as they were', () => {
  for (const size of [0, 1, 3, 6]) { const caps = said(size); setOv(caps[1]!.arabicStyle, 'color', '#FF0000'); const { all } = segments(caps);
    assert.ok(all().length > 40); assert.deepEqual(plain(Grouping.renew(text, all(), caps, 0, 200, 2)), plain(caps), `size ${size}`); }
});
test('the next word to tap is the one after the last caption: no ayah has to be found', () => {
  const { t } = segments(said(4)), next = t.next(500); assert.equal(next.book, 39); assert.equal(text.word(next).ayah, 4); assert.equal(text.word(next).index, 3);
});
test('a moved word moves only itself; its caption keeps its look and its words', () => {
  const caps = said(4); setOv(caps[2]!.arabicStyle, 'color', '#FF0000'); const { t, all } = segments(caps), seg = all(), i = seg.findIndex(s => Math.abs(s.start - caps[2]!.wordCuts[0]!) < 1e-6);
  t.resize(t.grab(seg, false, i), 'start', seg[i]!.start + 0.2, 200); const now = Grouping.renew(text, all(), caps, 0, 200, 1);
  assert.equal(now.length, caps.length); assert.ok(Math.abs(now[2]!.wordCuts[0]! - caps[2]!.wordCuts[0]! - 0.2) < 1e-6); assert.deepEqual(now[2]!.arabicStyle, caps[2]!.arabicStyle); assert.deepEqual([now[2]!.startWord, now[2]!.endWord], [caps[2]!.startWord, caps[2]!.endWord]);
  assert.deepEqual(plain(now.filter((_, n) => n !== 2)), plain(caps.filter((_, n) => n !== 2)));
});
test('new words come in captions of the chosen size, those that were there stay', () => {
  const caps = said(4), { t, all } = segments(caps), end = all().at(-1)!.end, next = t.next(500);
  for (let k = 0; k < 5; k++) assert.ok(t.tap({ ...next, word: next.word + k }, end + 0.6 * (k + 1), 1, 0, 0, 200));
  const now = Grouping.renew(text, all(), caps, 0, 200, 2); assert.deepEqual(plain(now.slice(0, caps.length)), plain(caps)); assert.deepEqual(now.slice(caps.length).map(c => c.endWord - c.startWord + 1), [2, 2, 1]);
});
test('captions without word times and silences are kept', () => {
  const caps = clone(said(4)); caps[3]!.wordCuts = []; caps[3]!.wordEnds = []; caps.push({ ...clone(caps[0]!), id: 's', kind: CapKind.Silence, start: 150, end: 152 });
  assert.deepEqual(plain(Grouping.renew(text, segments(caps).all(), caps, 0, 200, 1)).map(c => [c.start, c.end, c.kind]), plain(caps).map(c => [c.start, c.end, c.kind]));
});

test('single words deleted: the rest keeps its times, one out of the middle makes two captions, all of them = no caption; one undo', async () => {
  const { withoutWords } = await import('../src/rules/captions.ts');
  const { newCaption } = await import('../src/model/document.ts');
  const c = newCaption({ id: 'a', mediaId: 'm', surah: 62, ayah: 9, startWord: 0, endWord: 4, start: 1, end: 6, wordCuts: [2, 3, 4, 5], wordEnds: [1.9, 3, 4, 5], doubts: [3], letters: [[1], [2], [3], [4], [5]], translationText: 'own' }), cut = (...n: number[]) => withoutWords(c, new Set(n)).map(x => [x.startWord, x.endWord, x.start, x.end, x.wordCuts.join(), (x.doubts ?? []).join(), x.letters!.length]);
  assert.deepEqual(cut(0), [[1, 4, 2, 6, '3,4,5', '2', 4]]); assert.deepEqual(cut(4), [[0, 3, 1, 5, '2,3,4', '3', 4]]);
  assert.deepEqual(cut(2), [[0, 1, 1, 3, '2', '', 2], [3, 4, 4, 6, '5', '0', 2]]); assert.deepEqual(cut(1, 3), [[0, 0, 1, 1.9, '', '', 1], [2, 2, 3, 4, '', '', 1], [4, 4, 5, 6, '', '', 1]]); assert.deepEqual(cut(0, 1, 2, 3, 4), []);
  const two = withoutWords(c, new Set([2])); assert.notEqual(two[0]!.id, two[1]!.id); assert.equal(two[1]!.translationText, ''); assert.equal(c.endWord, 4, 'the old one is not changed');
  const loose = withoutWords({ ...c, wordCuts: [], wordEnds: [] }, new Set([0])); assert.deepEqual([loose[0]!.start, loose[0]!.wordCuts.length], [2, 0]);
});
