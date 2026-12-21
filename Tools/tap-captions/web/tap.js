// Tap captioning rules, no DOM. A tap = this segment (1 word, N words or the whole ayah) ENDS now; the next one starts
// there, or where the voice starts again. Silences [start, end] are segments too: resized and deleted like words.
// Items: {k:"w", s, i} = word i of surah s; {k:"auz"|"bis", i, then} = word i of an opener, `then` = the surah word it leads to.
const AUZ = "أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيۡطَٰنِ ٱلرَّجِيمِ";   // last four words as in 16:98
export const RETAP = 0.35;      // after seeking back: an old tap this close before the new one is the same word, tapped again
export const FILL_WORDS = 12;   // jumping ahead by at most this many words times the words in between
const BOUNCE = 0.06;
export const HOLD = 0.35;       // the arrow held this long (real seconds) = silence until it is let go
const MIN_WORD = 0.1;
const NEAR = 0.35;              // a tap this close to a silence means the silence

export function loadText(quran) {
  const surahs = {};
  for (const s of quran.surahs) {
    const words = [];
    for (const a of s.ayahs) {
      let before = "";
      a.text.split(" ").forEach((text, w) => {
        if (!text) return;
        if (!/[ء-يٱ]/.test(text)) {            // ۞ ۩ are tokens of their own, never recited
          const last = words[words.length - 1];
          if (last && last.a === a.ayah) last.show += " " + text; else before = text + " ";
          return;
        }
        words.push({ a: a.ayah, w, text, show: before + text });
        before = "";
      });
    }
    surahs[s.number] = { n: s.number, name: s.transliteration, arabic: s.nameArabic, ayahs: s.ayahCount, words };
  }
  const opener = (k, words) => Object.defineProperty(surahs, k, { value: { words } });   // not listed with the surahs
  opener("bis", surahs[1].words.filter(w => w.a === 1).map(w => ({ ...w, a: 0 })));
  opener("auz", AUZ.split(" ").map((text, w) => ({ a: 0, w, text, show: text })));
  return surahs;
}

export const book = it => it.k === "w" ? it.s : it.k;          // which word list the item is in
export const wordOf = (text, it) => text[book(it)].words[it.i];

export const same = (a, b) => !!a && !!b && book(a) === book(b) && a.i === b.i;
const opens = (text, it) => it && it.k === "w" && it.i === 0 && it.s !== 1 && it.s !== 9;

export function findItem(text, s, a, w = 0) {
  const words = text[s].words;
  let i = words.findIndex(x => x.a === a && x.w >= w);
  if (i < 0) i = words.findIndex(x => x.a === a);
  return { k: "w", s, i: Math.max(0, i) };
}

export function follow(text, it) {
  if (!it) return null;
  if (it.i + 1 < text[book(it)].words.length) return { ...it, i: it.i + 1 };
  if (it.k === "auz") return opens(text, it.then) ? { k: "bis", i: 0, then: it.then } : it.then;
  if (it.k === "bis") return it.then;
  if (it.s === 114) return null;
  const then = { k: "w", s: it.s + 1, i: 0 };
  return opens(text, then) ? { k: "bis", i: 0, then } : then;
}

export const before = it => it && it.i > 0 ? { ...it, i: it.i - 1 } : null;
// last word of the segment that starts with word `it`; size 0 = the whole ayah. A segment never crosses an ayah.
export function endItem(text, it, size) {
  const words = text[book(it)].words; let i = it.i;
  while (words[i + 1]?.a === words[it.i].a && (!size || i - it.i + 1 < size)) i++;
  return { ...it, i };
}
const endOf = x => x.fix ? x.fix[1] : x.t;
export const firstOf = x => ({ ...x.item, i: x.item.i - x.n + 1 });
export const itemsOf = x => Array.from({ length: x.n }, (_, k) => ({ ...x.item, i: x.item.i - x.n + 1 + k }));

// list = taps {id, t, n words, item = the last of them, solo = tapped word by word}; group + custom = how single words
// become captions (words per caption, and by tap id the captions that differ).
export class Taps {
  constructor(text) { this.text = text; this.size = 1; this.ids = 0; this.reset(null); }
  reset(start, gaps = []) {
    this.list = []; this.gaps = gaps; this.group = 1; this.custom = {};
    this.cursor = start; this.pass = 0; this.past = []; this.future = []; this.from = 0;
  }
  snap() { return { list: this.list, gaps: this.gaps, group: this.group, custom: this.custom, cursor: this.cursor }; }
  remember() { this.past.push(this.snap()); this.future = []; }
  undo() {
    if (!this.past.length) return false;
    const s = this.past.pop(), gone = this.list[s.list.length];
    this.future.push(this.snap()); Object.assign(this, s);
    if (gone && this.from === null) this.from = gone.from;
    return true;
  }
  redo() { if (!this.future.length) return false; this.past.push(this.snap()); Object.assign(this, this.future.pop()); return true; }
  // from = where the voice of the next word may start, when it does not follow the word before it
  seeked(t) { this.pass++; this.from = t; if (this.list.length) this.cursor = null; }
  pick(item) { this.cursor = item; }
  // the reciter went back: the arrow goes one word back, nothing is timed yet
  back(t) {
    const cur = this.next(t), kept = this.kept(t), it = cur ? before(cur) : kept.length ? kept[kept.length - 1].item : null;
    if (!it) return false;
    this.remember(); this.cursor = it;
    return true;
  }
  // the arrow was held from a to b: a silence; one that was found there already is only made longer
  silence(a, b) {
    const on = this.gaps.filter(g => g[1] > a && g[0] < b);
    if (on.length) {
      const g0 = on[0][0], g1 = on[on.length - 1][1];
      a = a < g0 - NEAR ? a : g0; b = b > g1 + NEAR ? b : g1;
    }
    this.gaps = [...this.gaps.filter(g => !on.includes(g)), [a, b]].sort((x, y) => x[0] - y[0]);
  }
  // a silence set with its button. Resized words keep their times by themselves, so they are cut here.
  quiet(a, b) {
    this.remember(); this.silence(a, b);
    this.list = this.list.map(x => {
      if (!x.fix || x.n > 1 || x.fix[1] <= a || x.fix[0] >= b) return x;
      const l = a - x.fix[0], r = x.fix[1] - b;
      return Math.max(l, r) < 0.05 ? x : { ...x, fix: l >= r ? [x.fix[0], a] : [b, x.fix[1]] };
    });
  }

  // taps that stay when a word is tapped at t: later ones are redone
  kept(t) {
    const n = this.list.findIndex(x => !(endOf(x) <= t && (x.pass === this.pass || endOf(x) <= t - RETAP)));
    return n < 0 ? this.list.slice() : this.list.slice(0, n);
  }

  // first word of the segment being recited at t
  next(t) {
    if (this.cursor) return this.cursor;
    const kept = this.kept(t);
    if (kept.length) return follow(this.text, kept[kept.length - 1].item);
    return this.list.length ? firstOf(this.list[0]) : null;
  }

  // word `item` ended at t. Words between the expected one and this one share the time.
  tap(item, t, rate = 1) {
    if (!item) return false;
    const kept = this.kept(t), last = kept[kept.length - 1], due = this.next(t), words = this.text[book(item)].words, size = this.size;
    if (last && t - endOf(last) < BOUNCE) return false;
    this.remember();
    let first = item.i;
    const near = due && book(due) === book(item) && item.i >= due.i &&
      (item.i - due.i <= Math.max(FILL_WORDS, size - 1) || (!size && words[due.i].a === words[item.i].a));
    if (near) first = due.i;
    else while (first > 0 && words[first - 1].a === words[item.i].a && (!size || item.i - first + 1 < size)) first--;
    const from = last && same(follow(this.text, last.item), { ...item, i: first }) ? null : this.from;
    const parts = [];
    for (let i = first; i <= item.i;) { const end = Math.min(item.i, endItem(this.text, { ...item, i }, size).i); parts.push([i, end]); i = end + 1; }
    const at = share(parts.map(([a, b]) => weigh(words, a, b)), Math.max(last ? endOf(last) : 0, from ?? 0), t, this.gaps);
    parts.forEach(([a, b], k) => kept.push({ id: ++this.ids, t: at[k + 1] ?? t, rate, pass: this.pass, shared: k < parts.length - 1,
      from: k ? null : from, solo: size === 1, n: b - a + 1, item: { ...item, i: b } }));
    this.list = kept; this.cursor = null; this.from = null;
    return true;
  }
}

const inside = (w, gaps) => gaps.filter(g => g[0] > w.start + 0.02 && g[1] < w.end - 0.02);
const room = x => Math.min(MIN_WORD, x.end - x.start);

// One edge of a segment moved to time `at`; pick = {k: "w"|"g", i} = word segment or silence i. A touching neighbour gives
// or takes the time, else the edge moves alone up to it. Words touched by this keep their times from now on (`fix`).
export function resize(list, gaps, segs, pick, edge, at, duration) {
  const all = [...segs.map((w, i) => ({ k: "w", i, start: w.start, end: w.end })), ...gaps.map((g, i) => ({ k: "g", i, start: g[0], end: g[1] }))];
  const me = all.find(x => x.k === pick.k && x.i === pick.i), end = edge === "end";
  const around = me.k === "g" && all.find(x => x.k === "w" && inside(x, [gaps[me.i]]).length);
  const inner = x => x.k === "w" ? inside(x, gaps) : [];
  const right = all.filter(x => x !== me && x !== around && x.start >= me.end - 0.02).sort((a, b) => a.start - b.start)[0];
  const left = all.filter(x => x !== me && x !== around && x.end <= me.start + 0.02).sort((a, b) => b.end - a.end)[0];
  const n = end ? right : left, touch = !!n && Math.abs(end ? n.start - me.end : me.start - n.end) < 0.02;
  const mine = inner(me), its = touch ? inner(n) : [];
  let lo, hi;
  if (end) {
    lo = (mine.length ? mine[mine.length - 1][1] : me.start) + room(me);
    hi = !n ? duration : touch ? (its.length ? its[0][0] : n.end) - room(n) : n.start;
    if (around) hi = Math.min(hi, around.end - MIN_WORD);
  } else {
    hi = (mine.length ? mine[0][0] : me.end) - room(me);
    lo = !n ? 0 : touch ? (its.length ? its[its.length - 1][1] : n.start) + room(n) : n.end;
    if (around) lo = Math.max(lo, around.start + MIN_WORD);
  }
  at = Math.min(hi, Math.max(lo, at));
  const out = { list: list.slice(), gaps: gaps.slice() };
  const put = (x, start, stop) => { if (x.k === "g") out.gaps[x.i] = [start, stop]; else out.list[x.i] = { ...list[x.i], fix: [start, stop] }; };
  if (me.k === "g") for (const x of [left, right]) if (x?.k === "w") put(x, x.start, x.end);   // not pulled along by the moved silence
  put(me, end ? me.start : at, end ? at : me.end);
  if (touch) put(n, end ? at : n.start, end ? n.end : at);
  return out;
}

// A deleted word leaves its time empty; a deleted silence goes to the words beside it.
export function remove(list, gaps, segs, pick) {
  const out = { list: list.slice(), gaps: gaps.slice() }, i = pick.i;
  if (pick.k === "w") {
    if (segs[i + 1]) out.list[i + 1] = { ...list[i + 1], fix: [segs[i + 1].start, segs[i + 1].end] };
    out.list.splice(i, 1);
  } else {
    const [a, b] = gaps[i], p = segs.findIndex(w => Math.abs(w.end - a) < 0.02), q = segs.findIndex(w => Math.abs(w.start - b) < 0.02);
    if (p >= 0 && q >= 0 && list[q].fix) out.list[p] = { ...list[p], fix: [segs[p].start, b] };
    out.gaps.splice(i, 1);
  }
  return out;
}

// A silence put in at time t ends there, like a tapped segment: it reaches back to the end of the segment before. Where
// segments are timed already it takes the last `len` seconds, never a whole word or another silence. null = no room.
export function silenceBefore(gaps, segs, t, len = 0.5) {
  const word = segs.filter(w => w.start < t - 0.2).pop(), quiet = Math.max(0, ...gaps.filter(g => g[1] <= t).map(g => g[1]));
  const free = !segs.some(w => w.start < t && t < w.end) && (!word || word.end < t - 0.09);
  const a = Math.max(quiet, free ? word?.end ?? 0 : Math.max(t - len, word ? word.start + MIN_WORD : 0));
  return t - a < 0.09 ? null : [a, t];
}

const letters = t => (t.match(/[ء-يٱٰ]/g) || [1]).length;
const weigh = (words, a, b) => words.slice(a, b + 1).reduce((n, w) => n + letters(w.text), 0);

// Start times of words with these weights inside a..b, spread over the voiced time only.
function share(weights, a, b, gaps) {
  const voiced = []; let at = a;
  for (const [g0, g1] of gaps) {
    if (g1 <= a || g0 >= b) continue;
    if (g0 > at) voiced.push([at, g0]);
    at = Math.max(at, g1);
  }
  if (at < b) voiced.push([at, b]);
  if (!voiced.length) voiced.push([a, b]);
  const total = voiced.reduce((n, v) => n + v[1] - v[0], 0), sum = weights.reduce((n, w) => n + w, 0);
  let done = 0;
  return weights.map(w => {
    let left = total * done / sum; done += w;
    for (const [v0, v1] of voiced) { if (left < v1 - v0 - 1e-9) return v0 + left; left -= v1 - v0; }
    return voiced[voiced.length - 1][1];
  });
}

// How late this user taps, in real seconds: taps at a silence, against where the voice really ends.
export function reaction(list, gaps) {
  const late = [];
  for (const [off] of gaps) {
    let best = null;
    for (const x of list) {
      if (x.shared) continue;
      const d = (x.t - off) / x.rate;
      if (d > -0.4 && d < 0.9 && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    if (best !== null) late.push(best);
  }
  late.sort((a, b) => a - b);
  return { count: late.length, shift: late.length < 3 ? null : Math.min(0.5, Math.max(-0.1, late[late.length >> 1])) };
}

// Taps -> timed segments: shifted by the reaction time, ended where a nearby silence starts. A single word never runs
// through a silence (it keeps its longest voiced part); a longer segment may hold silences. Resized ones (`fix`) stay.
export function timeWords(list, gaps, shift, duration) {
  const out = [];
  let prev = 0;
  for (const [n, x] of list.entries()) {
    const add = (start, end) => out.push({ id: x.id, item: x.item, n: x.n, solo: x.solo, start, end, shared: !!x.shared });
    if (x.fix) {
      const start = Math.max(prev, x.fix[0]);
      prev = Math.max(start + 0.05, x.fix[1]);
      add(start, prev);
      continue;
    }
    const from = Math.min(Math.max(prev, x.from ?? 0), Math.max(prev, x.t - 0.05));
    let end = x.shared ? x.t : x.t - shift * x.rate;
    for (const [g0, g1] of gaps) {
      if (g0 - NEAR > end) break;
      if (g0 > from + 0.05 && end < g1 + NEAR) { end = g0; break; }
    }
    end = Math.min(duration, Math.max(from + 0.05, Math.min(end, list[n + 1]?.fix?.[0] ?? end)));
    if (x.n > 1) {
      const g = gaps.find(g => g[0] <= from + 0.05 && g[1] > from);
      add(g && g[1] < end - 0.05 ? g[1] : from, end);
    } else {
      let best = [from, end], size = 0, at = from;
      for (const [g0, g1] of [...gaps, [end, end]]) {
        if (g1 <= at && g0 !== end) continue;
        const stop = Math.min(g0, end);
        if (stop - at > size) { size = stop - at; best = [at, stop]; }
        if (g0 >= end) break;
        at = Math.max(at, g1);
      }
      add(...best);
    }
    prev = end;
  }
  return out;
}

// words of one segment; inside a longer one they share its voiced time by their letters
function wordsIn(text, x, gaps) {
  const items = itemsOf(x), at = share(items.map(it => letters(wordOf(text, it).text)), x.start, x.end, gaps);
  return items.map((item, k) => ({ item, start: k ? at[k] : x.start, end: at[k + 1] ?? x.end }));
}

// Single words make captions of `size` words (0 = full ayah; custom[id of the first word] = another size for that one),
// always following words of one ayah. Longer segments are captions as tapped. more = words that could still join.
export function captions(text, segs, gaps, size, custom = {}) {
  const out = [];
  const joins = (a, b) => b?.solo && book(a.item) === book(b.item) && b.item.i === a.item.i + 1 && wordOf(text, a.item).a === wordOf(text, b.item).a;
  for (let i = 0; i < segs.length;) {
    const x = segs[i], max = x.solo ? custom[x.id] ?? size : 1, words = wordsIn(text, x, gaps);
    let j = i + 1;
    while (x.solo && joins(segs[j - 1], segs[j]) && (!max || j - i < max)) words.push(...wordsIn(text, segs[j++], gaps));
    out.push({ id: x.id, solo: x.solo, words, start: x.start, end: segs[j - 1].end, more: !!x.solo && !!joins(segs[j - 1], segs[j]) });
    i = j;
  }
  return out;
}
