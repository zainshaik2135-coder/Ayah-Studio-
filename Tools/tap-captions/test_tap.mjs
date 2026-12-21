// node Tools/tap-captions/test_tap.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Taps, loadText, findItem, follow, reaction, timeWords, captions, resize, remove, endItem, silenceBefore } from "./web/tap.js";
const text = loadText(JSON.parse(readFileSync(new URL("../../Assets/AyahStudio/Quran/Resources/quran-uthmani.json", import.meta.url))));
const ids = t => t.list.map(x => x.item.k === "w" ? x.item.i : x.item.k);
const W = (s, i) => ({ k: "w", s, i });

assert.equal(Object.keys(text).length, 114);
assert.equal(text[2].words.find(w => w.a === 26).w, 1);                         // the rub mark keeps its index, is not a word
assert.equal(findItem(text, 2, 26, 0).i, text[2].words.findIndex(w => w.a === 26));
assert.deepEqual(follow(text, W(112, text[112].words.length - 1)), { k: "bis", i: 0, then: W(113, 0) });
assert.deepEqual(follow(text, W(8, text[8].words.length - 1)), W(9, 0));        // no Bismillah before At-Tawbah
assert.equal(follow(text, W(114, text[114].words.length - 1)), null);

let t = new Taps(text);                                                          // openers word by word
t.reset({ k: "auz", i: 0, then: W(112, 0) });
for (let n = 1; n <= 11; n++) t.tap(t.next(n), n);
assert.deepEqual(t.list.map(x => x.item.k + x.item.i), ["auz0", "auz1", "auz2", "auz3", "auz4", "bis0", "bis1", "bis2", "bis3", "w0", "w1"]);
const all = timeWords(t.list, [], 0, 20);
assert.deepEqual(captions(text, all, [], 0).map(c => c.words.length), [5, 4, 2]);
assert.deepEqual(captions(text, all, [], 1).length, 11);
assert.deepEqual(captions(text, all, [], 3).map(c => c.words.length), [3, 2, 3, 1, 2]);

t = new Taps(text); t.reset(W(112, 0));
for (const at of [5, 6, 7]) t.tap(t.next(at), at);
assert.equal(t.tap(t.next(7.02), 7.02), false);                                  // bounce
t.tap(W(112, 0), 8); t.tap(t.next(9), 9);                                        // repeat, arrow goes on from it
assert.deepEqual(ids(t), [0, 1, 2, 0, 1]);
t.seeked(5.5); assert.equal(t.next(6.1).i, 1);                                   // word 1 ended at 6: the same word again
t.tap(t.next(6.1), 6.1); assert.deepEqual(ids(t), [0, 1]);
assert.equal(t.list[1].from, null);                                              // follows word 0: starts at its end
t.undo(); assert.equal(t.list.length, 5); t.redo(); assert.equal(t.list.length, 2);
t.seeked(0.2); assert.equal(t.next(0.2).i, 0);
t.seeked(60); t.tap(W(2, 500), 61);                                              // elsewhere: starts where the user went
assert.equal(timeWords(t.list, [], 0, 100)[2].start, 60);

t = new Taps(text); t.reset(W(112, 0), [[1.5, 3.5]]);
t.tap(t.next(1), 1); t.tap(W(112, 3), 4);                       // jump ahead shares the voiced time
assert.deepEqual(ids(t), [0, 1, 2, 3]);
assert.ok(t.list.every((x, i) => !i || x.t > t.list[i - 1].t));
assert.ok(t.list.every(x => x.t <= 1.5 || x.t >= 3.5));
assert.equal(t.list[3].t, 4);

const gaps = [[0, 1], [3, 4], [6, 7], [9, 10]];
t = new Taps(text); t.reset(W(112, 0));
for (const at of [2.2, 3.2, 5.2, 6.25, 9.2]) t.tap(t.next(at), at);
const r = reaction(t.list, gaps);
assert.equal(r.count, 3); assert.ok(Math.abs(r.shift - 0.2) < 1e-6);
const w = timeWords(t.list, gaps, r.shift, 12);
assert.deepEqual(w.map(x => [x.start, x.end].map(v => +v.toFixed(2))), [[1, 2], [2, 3], [4, 5], [5, 6], [7, 9]]);
assert.deepEqual(captions(text, w, gaps, 0).map(c => c.words.length), [4, 1]);         // 112:1 has 4 words, then 112:2
assert.deepEqual(captions(text, w, gaps, 3).map(c => c.words.length), [3, 1, 1]);

t = new Taps(text); t.reset(W(112, 0));                                          // the reciter goes back two words, no stop
for (const at of [1, 2, 3, 4]) t.tap(t.next(at), at);
t.back(4.2); t.back(4.3); t.back(4.4); assert.equal(t.next(4.5).i, 1);
t.undo(); assert.equal(t.next(4.5).i, 2); t.redo();
t.tap(t.next(5), 5); t.tap(t.next(6), 6); assert.deepEqual(ids(t), [0, 1, 2, 3, 1, 2]);
t.back(6.1); t.back(6.2); t.back(6.3); t.tap(W(112, 2), 9);                      // noticed late: the words since then share the time
assert.deepEqual(ids(t), [0, 1, 2, 3, 1, 2, 0, 1, 2]);
t.reset(W(112, 0)); assert.equal(t.back(0), false);

const times = l => l.map(x => [x.start, x.end].map(v => +v.toFixed(2)));
const timed = (t, shift = 0) => timeWords(t.list, t.gaps, shift, 9);
const edge = (t, k, i, e, at) => { t.remember(); Object.assign(t, resize(t.list, t.gaps, timed(t), { k, i }, e, at, 9)); };

t = new Taps(text); t.reset(W(112, 0));                                          // arrow held: a silence nobody detected
t.tap(t.next(1), 1); t.silence(1, 2.5); t.tap(t.next(3), 3); t.tap(t.next(4), 4);
assert.deepEqual(times(timed(t)), [[0, 1], [2.5, 3], [3, 4]]);
t.silence(0.9, 2.6); assert.deepEqual(t.gaps, [[1, 2.5]]);                       // found already
t.undo(); t.undo(); t.undo(); assert.deepEqual(t.gaps, []); t.redo(); t.redo(); t.redo();

edge(t, "w", 1, "end", 3.4); assert.deepEqual(times(timed(t)), [[0, 1], [2.5, 3.4], [3.4, 4]]);   // the neighbour gives the time
edge(t, "w", 1, "end", 8); assert.deepEqual(times(timed(t)), [[0, 1], [2.5, 3.9], [3.9, 4]]); t.undo();
assert.deepEqual(times(timed(t, 0.3)).slice(1), [[2.5, 3.4], [3.4, 4]]);         // tap delay leaves resized words alone
edge(t, "g", 0, "end", 2); assert.deepEqual([t.gaps, times(timed(t))], [[[1, 2]], [[0, 1], [2, 3.4], [3.4, 4]]]);
edge(t, "g", 0, "start", 0.5); assert.deepEqual([t.gaps, times(timed(t))[0]], [[[0.5, 2]], [0, 0.5]]);
edge(t, "w", 0, "end", 0.8); assert.deepEqual([t.gaps, times(timed(t))[0]], [[[0.8, 2]], [0, 0.8]]);
Object.assign(t, remove(t.list, t.gaps, timed(t), { k: "g", i: 0 }));            // no silence after all: no hole
assert.deepEqual([t.gaps, times(timed(t))], [[], [[0, 2], [2, 3.4], [3.4, 4]]]);
Object.assign(t, remove(t.list, t.gaps, timed(t), { k: "w", i: 1 }));            // a deleted word leaves its time empty
assert.deepEqual([ids(t), times(timed(t))], [[0, 2], [[0, 2], [3.4, 4]]]);
edge(t, "w", 1, "end", 20); assert.deepEqual(times(timed(t))[1], [3.4, 9]);

t = new Taps(text); t.size = 3; t.reset(W(112, 0), [[0, 1], [2, 2.5]]);          // segments of 3 words, cut at the ayah
t.from = 0; t.tap(endItem(text, t.next(4), 3), 4); t.tap(endItem(text, t.next(5), 3), 5);
assert.deepEqual(t.list.map(x => [x.item.i, x.n]), [[2, 3], [3, 1]]);
assert.deepEqual(times(timed(t)), [[1, 4], [4, 5]]);                             // the silence stays inside
let c = captions(text, timed(t), t.gaps, 0);
assert.deepEqual(c.map(x => x.words.length), [3, 1]);                            // as tapped, whatever the size
assert.ok(c[0].words.every(w => w.start < w.end));
edge(t, "g", 1, "end", 20); assert.deepEqual(t.gaps[1], [2, 3.9]); t.undo();     // inside its segment
edge(t, "w", 0, "end", 1); assert.deepEqual(times(timed(t))[0], [1, 2.6]); t.undo();
t.back(5.1); t.tap(W(112, 3), 6); assert.deepEqual(t.list.map(x => x.n), [3, 1, 1]);
t.tap(W(112, 5), 8); assert.deepEqual(t.list.map(x => x.n), [3, 1, 1, 2]);       // a word in the text ends the segment early
t.size = 0; t.reset(W(2, 0)); t.tap(endItem(text, W(2, text[2].words.findIndex(w => w.a === 282)), 0), 8);
assert.equal(t.list.length, 1); assert.equal(t.list[0].n, text[2].words.filter(w => w.a === 282).length);

t = new Taps(text); t.reset(W(1, 4));                                            // word by word, then captions of any size
for (let n = 1; n <= 8; n++) t.tap(t.next(n), n);                                // 1:2 has 4 words, 1:3 two, 1:4 three
const sizes = (g, custom) => captions(text, timed(t), [], g, custom).map(x => x.words.length);
assert.deepEqual(sizes(3), [3, 1, 2, 2]); assert.deepEqual(sizes(0), [4, 2, 2]);
assert.deepEqual(sizes(2, { [t.list[0].id]: 1 }), [1, 2, 1, 2, 2]);
assert.deepEqual(captions(text, timed(t), [], 3).map(x => x.more), [true, false, false, false]);

t = new Taps(text); t.reset(W(112, 0)); t.tap(t.next(2), 2); t.tap(t.next(4), 4);  // the silence button
t.quiet(2, 3); assert.deepEqual(times(timed(t)), [[0, 2], [3, 4]]); t.undo(); assert.deepEqual(t.gaps, []);
edge(t, "w", 0, "end", 2.2); t.quiet(1.5, 2.5); assert.deepEqual(times(timed(t)), [[0, 1.5], [2.5, 4]]);   // resized words are cut
const fits = (...a) => silenceBefore(...a)?.map(v => +v.toFixed(2)) ?? null;       // paused: it ends at the playhead
assert.deepEqual(fits([], timed(t), 6), [4, 6]); assert.deepEqual(fits([[4.5, 5]], timed(t), 6), [5, 6]);
assert.deepEqual(fits([], [], 2), [0, 2]); assert.equal(fits([], [], 0), null);
assert.deepEqual(fits([], timed(t), 4), [3.5, 4]); assert.deepEqual(fits([], timed(t), 2.9), [2.6, 2.9]);
console.log("ok");
