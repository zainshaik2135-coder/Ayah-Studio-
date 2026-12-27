// Every ayah, drawn by the app's own code from the app's own data files: the right words, meanings, times and ayah number.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CapKind, newCaption, type Caption } from '../src/model/document.ts';
import { Grouping, shape, wordEdges, type Segment } from '../src/rules/captions.ts';
import { HAFS, needFonts, quran, type Run } from '../src/quran/quran.ts';

const DATA = new URL('../../Assets/AyahStudio/Quran/Resources/', import.meta.url);
const read = (path: string): Buffer => readFileSync(/\/(dk|rw)-/.test(path) ? new URL('../../AssetSources/quran-scripts/' + path.split('/').at(-1), import.meta.url) : new URL(path.replace(/^data\//, '').replace('.gz.bin', '.bytes'), DATA));
// The browser's fetch and fonts, from the disk.
Object.assign(globalThis, {
  fetch: async (path: string) => new Response(new Uint8Array(read(path))),
  FontFace: class { async load(): Promise<void> {} },
  document: { fonts: { add() {} } },
});
const ENGLISH = 20, SCRIPTS = { 1: 'indopak', 2: 'qpc-v1', 3: 'qpc-v2', 4: 'dk-v2', 5: 'dk-v1', 6: 'dk-indopak' } as const, IDS = [1, 2, 3, 4, 5, 6];
type Row = { s: number; a: number; w: string[]; c?: number[]; m: string };
const rows = Object.fromEntries(Object.entries(SCRIPTS).map(([id, f]) => [id, JSON.parse(read(`scripts/${f}.json`).toString()).ayahs])) as Record<string, Row[]>;
await quran.load();
const RIWAYAT = { 11: ['warsh', 6214], 12: ['qalun', 6214], 13: ['duri', 6217], 14: ['susi', 6218], 15: ['shubah', 6236], 16: ['bazzi', 6220], 17: ['qunbul', 6220] } as const;
await Promise.all([...IDS, 7, ...Object.keys(RIWAYAT).map(Number)].map(s => quran.loadScript(s)));
await quran.loadTranslation(ENGLISH);

const SIGN = /^[۞۩]$/;
const caption = (s: number, a: number, startWord: number, endWord: number): Caption => newCaption({ kind: CapKind.Words, surah: s, ayah: a, startWord, endWord, start: 0, end: 10 });
const texts = (r: Run[]): string[] => r.filter(x => !x.marker).map(x => x.text);
/** Every ayah: its place in the files, its pieces, and the printed word each piece belongs to (told by the signs alone, not by the app). */
function* ayahs(): Generator<{ i: number; s: number; a: number; at: string; pieces: string[]; word: number[] }> {
  let i = 0;
  for (const S of quran.surahs) for (const A of S.ayahs) {
    const pieces = A.text.split(' '), at = `${S.number}:${A.ayah}`;
    let n = -1;
    const word = pieces.map((p, k) => {
      if (p === '۞') return n + 1; // stands before its word
      if (p === '۩') return n; // stands after its word
      return at === '37:130' && k === 3 ? n : ++n; // il yasin: one word in every mushaf script
    });
    yield { i: i++, s: S.number, a: A.ayah, at, pieces, word };
  }
}
/** Consonants only: how the scripts write long vowels, hamza and marks differs. */
const SAME: Record<string, string> = { ک: 'ك', ڪ: 'ك', ی: 'ي', ھ: 'ه', ہ: 'ه', ۃ: 'ة', ة: 'ت' };
const bones = (t: string): string => [...t].map(c => SAME[c] ?? c).map(c => SAME[c] ?? c).filter(c => /[ب-غف-نه]/.test(c)).join('');

test('the signs that stand alone, and where', () => {
  let rub = 0, sajdah = 0, other = 0, n = 0;
  for (const { i, at, pieces, word } of ayahs()) {
    n++;
    pieces.forEach((p, k) => { if (p === '۞') { rub++; assert.equal(k, 0, at); } if (p === '۩') { sajdah++; assert.equal(k, pieces.length - 1, at); } });
    if (word.at(-1)! + 1 !== pieces.length && !pieces.some(p => SIGN.test(p))) { other++; assert.equal(at, '37:130'); }
    for (const id of IDS) {
      const d = rows[id]![i]!;
      assert.equal(`${d.s}:${d.a}`, at);
      assert.equal(d.c?.reduce((x, y) => x + y, 0) ?? d.w.length, word.at(-1)! + 1, `${at} ${id}`);
    }
  }
  assert.deepEqual([n, rub, sajdah, other], [6236, 199, 9, 1]);
});

test('before a page font is here, the same words stand in', () => {
  const own = (s: number, a: number, from: number, to: number) => quran.surah(s)!.ayahs[a - 1]!.text.split(' ').slice(from, to).join(' ');
  assert.deepEqual(quran.runs(caption(9, 111, 1, 1), 3).map(r => [r.text, r.font]), [[own(9, 111, 0, 2), HAFS]]);
  assert.deepEqual(texts(quran.runs(caption(37, 130, 3, 3), 3)), [own(37, 130, 2, 4)]);
});

test('every word of every ayah draws as itself, in every script', async () => {
  const pages = new Set<string>(['indopak', 'dk-v2', 'dk-v1', 'dk-indopak']);
  for (const id of [2, 3]) for (const { s, a } of ayahs()) for (const f of quran.fontsFor(caption(s, a, 0, 0), id)) pages.add(f);
  await needFonts(pages);
  for (const id of IDS) for (const { i, s, a, at, pieces, word } of ayahs()) {
    const d = rows[id]![i]!, whole = caption(s, a, 0, pieces.length - 1), all = quran.runs(whole, id), drawn = texts(all), of: number[] = []; // of = the glyph of each printed word
    quran.units(whole, id).forEach(([x, y], g) => { for (let k = x; k <= y; k++) of[word[k]!] = g; });
    if (id === 1) assert.equal(drawn.join('').replaceAll(' ', ''), d.w.join('').replaceAll(' ', ''), at); // cut elsewhere, not a letter changed
    else { assert.deepEqual(drawn, d.w, `${at} ${id}`); assert.deepEqual(of, d.w.map((_, k) => k), `${at} ${id}`); }
    assert.deepEqual(all.at(-1), { ...all.at(-1)!, text: d.m, marker: true }, `${at} ${id}`);
    assert.equal(quran.units(whole, id).length, drawn.length, `${at} ${id}`);
    const lastWord = pieces.findLastIndex(p => !SIGN.test(p));
    pieces.forEach((_, k) => {
      const one = caption(s, a, k, k), runs = quran.runs(one, id);
      assert.deepEqual(texts(runs), [drawn[of[word[k]!]!]], `${at} ${id} word ${k}`);
      assert.deepEqual(quran.units(one, id), [[0, 0]], `${at} ${id} word ${k}`);
      assert.equal(runs.some(r => r.marker), k >= lastWord, `${at} ${id} word ${k}: the ayah number`);
      // from here to the end: the way the wrong words came
      const rest = caption(s, a, k, pieces.length - 1), units = quran.units(rest, id);
      assert.deepEqual(texts(quran.runs(rest, id)), drawn.slice(of[word[k]!]!), `${at} ${id} from ${k}`);
      assert.equal(units.length, drawn.length - of[word[k]!]!);
      units.forEach(([x, y], u) => { for (let p = x; p <= y; p++) assert.equal(of[word[k + p]!], of[word[k]!]! + u, `${at} ${id} unit ${u} from ${k}`); });
    });
  }
});

test('Uthmanic Hafs is the verified text itself, word by word', () => {
  for (const { s, a, at, pieces, word } of ayahs()) {
    const all = quran.runs(caption(s, a, 0, pieces.length - 1), 7);
    assert.equal(texts(all).join(' '), pieces.join(' '), at);
    assert.equal(texts(all).length, word.at(-1)! + 1, at);
    assert.ok(all.every(r => r.font === HAFS) && all.at(-1)!.marker, at);
  }
});

test('Digital Khatt letters are those of the plain text, word by word', () => {
  for (const id of [4, 5, 6]) {
    const other: string[] = [];
    for (const { s, a, at, pieces } of ayahs()) {
      const c = caption(s, a, 0, pieces.length - 1), drawn = texts(quran.runs(c, id));
      quran.units(c, id).forEach(([x, y], u) => { if (bones(drawn[u]!) !== bones(pieces.slice(x, y + 1).join(''))) other.push(at); });
    }
    assert.deepEqual(other, id === 6 ? ['72:16'] : [], String(id));
  }
});

test('riwayat: nothing in place of a font that is not here', () => {
  assert.deepEqual(quran.runs(caption(1, 4, 0, 2), 11), []);
});

test('riwayat: every word of their own text once, their own ayah numbers in order, word by word too', async () => {
  await needFonts(Object.values(RIWAYAT).map(([f]) => 'rw-' + f));
  for (const [key, [file, count]] of Object.entries(RIWAYAT)) {
    const id = Number(key), data = JSON.parse(read(`scripts/rw-${file}.json`).toString()).ayahs as (Row & { e?: [number, string][] })[];
    let ends = 0, last = 0, surah = 0;
    for (const { i, s, a, at, pieces } of ayahs()) {
      const d = data[i]!, whole = caption(s, a, 0, pieces.length - 1), all = quran.runs(whole, id), units = quran.units(whole, id);
      if (s !== surah) { surah = s; last = 0; }
      assert.deepEqual(texts(all), d.w, `${at} ${file}`);
      assert.equal(units.length, d.w.length, `${at} ${file}`);
      assert.ok(all.every(r => r.font === 'rw-' + file), at);
      for (const r of all) if (r.marker) { ends++; assert.equal(r.n, ++last, `${at} ${file}: the next number`); }
      // One caption per printed word: the same words and numbers in the same order.
      const signs: number[] = [], lastWord = pieces.findLastIndex(p => !SIGN.test(p));
      let one: string[] = [];
      units.forEach(([, y], u) => { const from = units[u]![0], to = u === units.length - 1 ? lastWord : y, r = quran.runs(caption(s, a, from, to), id); one = one.concat(texts(r)); for (const m of r) if (m.marker) signs.push(m.n!); });
      assert.deepEqual(one, d.w, `${at} ${file} one by one`);
      assert.deepEqual(signs, all.filter(r => r.marker).map(r => r.n), `${at} ${file} numbers one by one`);
    }
    assert.equal(ends, count, file);
  }
});

test('riwayat: what makes them known', () => {
  const words = (id: number, s: number, a: number) => texts(quran.runs(caption(s, a, 0, quran.hafs(s, a).length - 1), id)).map(w => w.normalize('NFC'));
  assert.ok(!words(11, 1, 4)[0]!.includes('\u0670')); // maliki, not maaliki
  assert.ok(words(15, 1, 4)[0]!.includes('\u0670')); // Shu'bah reads maaliki as Hafs
  assert.equal(words(11, 57, 24).length, quran.runs(caption(57, 24, 0, quran.hafs(57, 24).length - 1), 7).filter(r => !r.marker).length - 1); // no huwa
  assert.ok(words(16, 9, 100).some(w => w.startsWith('مِن ')) && !words(15, 9, 100).some(w => w.startsWith('مِن '))); // min tahtiha
});

test('IndoPak letters are those of the plain text, word by word', () => {
  const other: string[] = [];
  for (const { s, a, at, pieces } of ayahs()) {
    const c = caption(s, a, 0, pieces.length - 1), drawn = texts(quran.runs(c, 1));
    quran.units(c, 1).forEach(([x, y], u) => { if (bones(drawn[u]!) !== bones(pieces.slice(x, y + 1).join(''))) other.push(at); });
  }
  assert.deepEqual(other, ['21:88', '72:16']); // the same words, written with another nun
});

test('the meaning of every word stands at that word', () => {
  const lang = quran.translation(ENGLISH)!.wbw, own = JSON.parse(gunzipSync(read(`translations/wbw-${lang}.bytes`)).toString()).ayahs as { w?: string[] }[];
  let without = 0;
  for (const { i, s, a, at, pieces, word } of ayahs()) {
    const w = own[i]!.w;
    if (!w?.length) { without++; assert.equal(quran.line(caption(s, a, 0, 0), ENGLISH).meanings, null, at); continue; }
    assert.equal(w.length, word.at(-1)! + 1, at);
    const whole = quran.line(caption(s, a, 0, pieces.length - 1), ENGLISH);
    assert.equal(whole.glosses, null, at); // the sentence, not the words
    assert.equal(whole.meanings!.length, pieces.length, at);
    assert.deepEqual(whole.meanings!.filter((_, k) => !SIGN.test(pieces[k]!) && !(at === '37:130' && k === 3)), w, at);
    pieces.forEach((p, k) => { if (SIGN.test(p)) assert.equal(whole.meanings![k], '', at); });
    if (word.at(-1)! > 0) pieces.forEach((_, k) => {
      const l = quran.line(caption(s, a, k, k), ENGLISH);
      assert.deepEqual(l.glosses ?? l.meanings, [w[word[k]!]], `${at} word ${k}`);
    });
  }
  assert.equal(without, 3); // split differently by quran.com: left without
});

test('timed words: each drawn word lights up when it is said, and grouping keeps the words', () => {
  for (const { s, a, at, pieces } of ayahs()) {
    if (!pieces.some(p => SIGN.test(p)) && at !== '37:130') continue;
    const book = quran.text.book(s), first = book.findIndex(w => w.ayah === a), words = book.filter(w => w.ayah === a);
    const segments: Segment[] = words.map((_, k) => ({ id: k, n: 1, item: { book: s, word: first + k, thenSurah: 0, thenWord: 0 }, solo: true, shared: false, start: k, end: k + 1 }));
    const [c, ...more] = Grouping.fromSegments(quran.text, segments, 0, 1e4, 0);
    assert.equal(more.length, 0, at);
    assert.deepEqual([c!.startWord, c!.endWord], [0, pieces.length - 1], at); // what projects store has not changed
    const e = wordEdges(c!);
    for (const id of [2, 3]) quran.units(c!, id).forEach(([x], u) => assert.ok(Math.abs(e[x]! - u) < 0.051, `${at} ${id} word ${u} at ${e[x]}`));
    for (const one of Grouping.fromSegments(quran.text, segments, 0, 1e4, 1)) assert.equal(texts(quran.runs(one, 3)).length, 1, at);
  }
});

test('9:111 as it was seen wrong', () => {
  const c = shape(quran.text, quran.text.find(9, 111, 1), quran.text.find(9, 111, 10));
  assert.deepEqual(texts(quran.runs(c, 3)), rows[3]!.find(r => r.s === 9 && r.a === 111)!.w.slice(0, 10));
  assert.deepEqual(texts(quran.runs(caption(9, 111, 1, 10), 3)), rows[3]!.find(r => r.s === 9 && r.a === 111)!.w.slice(0, 10));
  assert.ok(quran.starts(caption(9, 111, 1, 10)) && !quran.starts(caption(9, 111, 2, 10)));
});
test('the meanings of the words come with and without a translation, also for a part of an ayah, in four languages', async () => {
  for (const lang of ['en', 'ur', 'bn', 'id']) {
    await quran.loadWords(lang);
    const all = quran.wordMeanings(newCaption({ surah: 62, ayah: 9, startWord: 0, endWord: 4 }), lang)!, part = quran.wordMeanings(newCaption({ surah: 62, ayah: 9, startWord: 2, endWord: 4 }), lang)!;
    assert.equal(all.length, 5); assert.ok(all.every(Boolean), lang); assert.deepEqual(part, all.slice(2));
  }
  assert.ok(quran.wordsReady('en'));
});
