// Nano's written words to the Quran's words, and which ayahs they are. Port of the phone aligner's WordMatcher.kt and the
// app's PassageFinder.kt (keep in step; the reasons for each number stand there). Text always comes from the Quran; Nano
// gives the times. Whole milliseconds.
import type { Level } from './match.ts';
import type { Recited } from './recite.ts';
import type { Range } from './search.ts';

export interface NanoWord { text: string; start: number; end: number }
interface Ref { book: number; ayah: number; word: number; text: string }
interface Found { word: number; start: number; end: number; guessed: boolean }
interface Pair { h1: number; h2: number; r1: number; r2: number; d: number }

const AUZU = -1, BISMILLAH = -2, AUDHU = ['أَعُوذُ', 'بِٱللَّهِ', 'مِنَ', 'ٱلشَّيۡطَٰنِ', 'ٱلرَّجِيمِ'];
const INS = 1, DEL = 1, SUB = 2, JUMP = 0.5, JUMP_BACK_PAUSE = 0.3, RESTART_MATCH = 0.2, RESTART_MATCH_D = 0.35, NEAR_BACK = 40, NEAR_FWD = 10, JUMP_FAR = 3, BACK_STEP = 0.02, FWD_STEP = 0.1, BAD = 0.5, LONG_PAUSE = 500, HOLD_MAX = 8000;
const FOLD: Record<string, string> = { أ: 'ء', إ: 'ء', ؤ: 'ء', ئ: 'ء', ى: 'ي', ة: 'ه' }, CONFUSED = new Set(['دذ', 'ذد', 'هء', 'ءه', 'خه', 'هخ', 'فظ', 'ظف', 'ته', 'هت']);
export const skeleton = (w: string): string => w.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u0627\u0671\u0622\u06E5\u06E6\s]/g, '').replace(/[أإؤئىة]/g, c => FOLD[c]!);
export function distance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a || !b) return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i), cur = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const x = a[i - 1]!, y = b[j - 1]!;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (x === y ? 0 : CONFUSED.has(x + y) ? 0.5 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length]! / Math.max(a.length, b.length);
}
const mergeOk = (m: number, a: number, b: number): boolean => m <= 0.2 || m < Math.min(a, b);

/** Readings in the order they were heard; each jump (repeat, skip, restart) begins a new one. */
function match(h: readonly string[], r: readonly string[], pauses: readonly number[]): Pair[][] {
  const nH = h.length, m = r.length, w = m + 1;
  if (!nH || !m) return [];
  const kinds = new Map<string, number>(), kind = r.map(x => { if (!kinds.has(x)) kinds.set(x, kinds.size); return kinds.get(x)!; }), known = new Map<string, Float64Array>();
  const row = (x: string): Float64Array => { let v = known.get(x); if (!v) { v = Float64Array.from(kinds.keys(), y => distance(x, y)); known.set(x, v); } return v; };
  const cost = new Float64Array((nH + 1) * w).fill(Infinity), how = new Uint8Array((nH + 1) * w), jump = new Int32Array((nH + 1) * w), pairs = r.map((x, j) => (j ? r[j - 1]! + x : x));
  cost.fill(0, 0, w);
  for (let i = 1; i <= nH; i++) {
    const at = i * w, up = at - w, here = row(h[i - 1]!), before = i >= 2 ? row(h[i - 2]!) : null, both = before ? row(h[i - 2]! + h[i - 1]!) : null, next = i < nH ? row(h[i]!) : null;
    const relax = (j: number, c: number, code: number) => { if (c < cost[at + j]!) { cost[at + j] = c; how[at + j] = code; } };
    for (let j = 0; j <= m; j++) {
      relax(j, cost[up + j]! + INS, 2);
      if (!j) continue;
      const d = here[kind[j - 1]!]!;
      relax(j, cost[up + j - 1]! + SUB * d, 1);
      if (both) { const k = kind[j - 1]!; if (mergeOk(both[k]!, before![k]!, d)) relax(j, cost[up - w + j - 1]! + SUB * both[k]! + 0.1, 5); }
      if (j >= 2) { const two = distance(h[i - 1]!, pairs[j - 1]!); if (mergeOk(two, here[kind[j - 2]!]!, d)) relax(j, cost[up + j - 2]! + SUB * two + 0.1, 6); }
    }
    const snap = cost.slice(at, at + w), q = i < nH ? pauses[i]! : 0;
    let src = 0;
    for (let j = 0; j <= m; j++) if (snap[j]! < snap[src]!) src = j;
    for (let j = 0; j <= m; j++) {
      let back = q >= LONG_PAUSE ? JUMP_BACK_PAUSE : JUMP, best = snap[src]! + JUMP_FAR, from = src;
      if (next && j < m && next[kind[j]!]! <= RESTART_MATCH_D) back = Math.min(back, RESTART_MATCH);
      for (let s = Math.max(0, j - NEAR_FWD); s <= Math.min(m, j + NEAR_BACK); s++) { const c = snap[s]! + (j <= s ? back + BACK_STEP * (s - j) : JUMP + FWD_STEP * (j - s)); if (c < best) { best = c; from = s; } }
      if (best < cost[at + j]!) { relax(j, best, 4); jump[at + j] = from; }
    }
    for (let j = 1; j <= m; j++) relax(j, cost[at + j - 1]! + DEL, 3);
  }
  let j = 0, i = nH, cur: Pair[] = [];
  for (let k = 0; k <= m; k++) if (cost[nH * w + k]! < cost[nH * w + j]!) j = k;
  const out: Pair[][] = [], add = (h1: number, r1: number) => cur.push({ h1, h2: i - 1, r1, r2: j - 1, d: distance(h.slice(h1, i).join(''), r.slice(r1, j).join('')) });
  while (i > 0) {
    const c = how[i * w + j];
    if (c === 1) { add(i - 1, j - 1); i--; j--; } else if (c === 5) { add(i - 2, j - 1); i -= 2; j--; } else if (c === 6) { add(i - 1, j - 2); i--; j -= 2; } else if (c === 2) i--; else if (c === 3) j--;
    else if (c === 4) { if (cur.length) out.push(cur); cur = []; j = jump[i * w + j]!; } else break;
  }
  if (cur.length) out.push(cur);
  return out.map(p => p.reverse()).reverse();
}
function occurrences(passes: readonly Pair[][], hyp: readonly NanoWord[], ref: readonly Ref[], level: Level): Found[] {
  const good = passes.map(p => p.filter(x => x.d <= BAD)).filter(p => p.length), starts = good.map(p => Math.min(...p.map(x => hyp[x.h1]!.start))), out: Found[] = [];
  for (const p of good) {
    const times = new Map<number, [number, number]>(), size = (k: number) => Math.max(1, skeleton(ref[k]!.text).length);
    for (const x of p) {
      const a = hyp[x.h1]!.start, b = hyp[x.h2]!.end;
      if (x.r1 === x.r2) times.set(x.r1, [a, b]);
      else { const l = size(x.r1), mid = a + Math.floor(((b - a) * l) / (l + size(x.r2))); times.set(x.r1, [a, mid]); times.set(x.r2, [mid, b]); }
    }
    const lo = Math.min(...times.keys()), hi = Math.max(...times.keys()), row: Found[] = [];
    for (let k = lo; k <= hi; k++) {
      const t = times.get(k);
      if (t) { row.push({ word: k, start: t[0], end: t[1], guessed: false }); continue; }
      let n = k + 1;
      while (!times.has(n)) n++;
      const end = row.at(-1)!.end;
      row.push({ word: k, start: end, end: Math.max(end, times.get(n)![0]), guessed: true });
    }
    row.forEach((o, k) => { // a held madd keeps the word lit while the voice sounds
      const limit = k + 1 < row.length ? row[k + 1]!.start : Math.min(o.end + HOLD_MAX, ...starts.filter(s => s >= o.end));
      o.end = Math.max(o.end, level.voicedUntil(o.end, limit));
    });
    out.push(...row);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** What is worth a look, as Tools/nano-checker/linux/run.py marks it: letters unlike what Nano wrote there, guessed, very short. */
const LETTERS: Record<string, string> = { ى: 'ي', ؤ: 'و', ئ: 'ي', ة: 'ه' };
const plain = (s: string): string => s.replace(/[^\p{Lo}]/gu, '').replace(/[ٱأإآءا]/g, '').replace(/[ىؤئة]/g, c => LETTERS[c]!) || 'ا';
function alike(a: string, b: string): number { // difflib's ratio
  const same = (a0: number, a1: number, b0: number, b1: number): number => {
    let n = 0, x = 0, y = 0;
    for (let i = a0; i < a1; i++) for (let j = b0; j < b1; j++) { let k = 0; while (i + k < a1 && j + k < b1 && a[i + k] === b[j + k]) k++; if (k > n) { n = k; x = i; y = j; } }
    return n ? n + same(a0, x, b0, y) + same(x + n, a1, y + n, b1) : 0;
  };
  return (2 * same(0, a.length, 0, b.length)) / (a.length + b.length);
}
function doubtful(o: Found, text: string, nano: readonly NanoWord[]): boolean {
  const near = nano.filter(n => n.start < o.end + 250 && n.end > o.start - 250), w = plain(text);
  return o.guessed || o.end - o.start < 120 || !near.length || Math.max(...near.map(n => alike(w, plain(n.text))), alike(w, plain(near.map(n => n.text).join('')))) < 0.6;
}

export class NanoQuran {
  private readonly text: string[][][];
  private readonly slots: { surah: number; ayah: number }[] = [];
  private readonly two = new Map<string, number[]>();
  private readonly three = new Map<string, number[]>();
  constructor(surahs: readonly { ayahs: readonly { text: string }[] }[]) {
    this.text = surahs.map(s => s.ayahs.map(a => a.text.split(' ').filter(Boolean)));
    const sk: string[] = [], put = (m: Map<string, number[]>, k: string, p: number) => { const l = m.get(k); if (l) l.push(p); else m.set(k, [p]); };
    this.text.forEach((s, i) => s.forEach((a, k) => a.forEach(w => { this.slots.push({ surah: i + 1, ayah: k + 1 }); sk.push(skeleton(w)); })));
    for (let p = 0; p + 1 < sk.length; p++) { put(this.two, sk[p] + ' ' + sk[p + 1], p); if (p + 2 < sk.length) put(this.three, sk[p] + ' ' + sk[p + 1] + ' ' + sk[p + 2], p); }
  }
  /** Which ayahs these words are; no clear answer = none, never a guess. */
  find(words: readonly NanoWord[]): Range[] {
    const h = words.map(w => skeleton(w.text)), opener = this.openers(h), hits: { i: number; weight: number; at: number[] }[] = [];
    for (let i = 0; i + 1 < h.length; i++) {
      if (opener[i] || opener[i + 1]) continue;
      const t = i + 2 < h.length && !opener[i + 2] ? this.three.get(`${h[i]} ${h[i + 1]} ${h[i + 2]}`) : undefined, d = this.two.get(`${h[i]} ${h[i + 1]}`);
      if (t) hits.push({ i, weight: 1, at: t }); else if (d && d.length <= 12) hits.push({ i, weight: 0.5, at: d });
    }
    if (!hits.length) return [];
    const score = new Float64Array(115), surahs = (x: { at: number[] }) => [...new Set(x.at.map(p => this.slots[p]!.surah))], mine = new Map<number, typeof hits>();
    for (const x of hits) { const s = surahs(x); for (const k of s) score[k] = score[k]! + x.weight / s.length; }
    for (const x of hits) { const k = surahs(x).reduce((a, b) => (score[b]! > score[a]! ? b : a)); mine.set(k, [...(mine.get(k) ?? []), x]); }
    const sum = (l: typeof hits) => l.reduce((s, x) => s + x.weight, 0), total = sum(hits), heard = opener.filter(o => !o).length, found: { first: number; r: Range }[] = [];
    for (const [surah, list] of mine) {
      const w = sum(list), rivals = new Float64Array(115);
      if ((w < 3 && w < 0.5 * total) || w < 0.08 * total || w < Math.max(1, 0.1 * heard)) continue;
      for (const x of list) for (const k of surahs(x)) rivals[k] = rivals[k]! + x.weight;
      if (rivals.some((v, k) => k !== surah && v >= w)) continue; // the same words stand in another surah too
      const inside = list.map(x => ({ i: x.i, at: x.at.filter(p => this.slots[p]!.surah === surah) })), single = inside.filter(x => x.at.length === 1), places = (single.length ? single : inside).flatMap(x => x.at.map(p => ({ i: x.i, p }))).sort((a, b) => a.p - b.p);
      const groups: (typeof places)[] = [[]];
      for (const x of places) { if (groups.at(-1)!.length && x.p - groups.at(-1)!.at(-1)!.p > 120) groups.push([]); groups.at(-1)!.push(x); }
      const size = (g: typeof places) => new Set(g.map(x => x.i)).size, biggest = Math.max(...groups.map(size));
      for (const g of groups) if (size(g) >= biggest || size(g) >= 3) found.push({ first: Math.min(...g.map(x => x.i)), r: this.grow(surah, g, h.length) });
    }
    const out: Range[] = [];
    for (const { r } of found.sort((a, b) => a.first - b.first)) {
      const o = out.find(x => x.surah === r.surah && r.from <= x.to + 1 && x.from <= r.to + 1);
      if (o) { o.from = Math.min(o.from, r.from); o.to = Math.max(o.to, r.to); } else out.push(r);
    }
    return out;
  }
  /** Room for words misheard before the first and after the last recognised place. */
  private grow(surah: number, g: readonly { i: number; p: number }[], heard: number): Range {
    const lo = g[0]!, hi = g.reduce((a, b) => (b.p > a.p ? b : a)), s = this.slots, low = lo.p - Math.min(lo.i, 12) - 2, high = hi.p + 4 + Math.min(heard - hi.i, 12);
    let p = lo.p, q = Math.min(s.length - 1, hi.p + 2);
    while (p > 0 && p > low && s[p - 1]!.surah === surah) p--;
    while (s[q]!.surah !== surah) q--;
    while (q + 1 < s.length && q < high && s[q + 1]!.surah === surah) q++;
    return { surah, from: s[p]!.ayah, to: s[q]!.ayah };
  }
  /** A'udhu and Bismillah come before any surah: they never vote for 1:1 or 27:30. */
  private openers(h: readonly string[]): boolean[] {
    const out = h.map(() => false);
    for (const o of [AUDHU, this.text[0]![0]!].map(x => x.map(skeleton))) for (let i = 0; i + o.length <= h.length; i++) if (o.filter((x, k) => distance(h[i + k]!, x) <= 0.35).length >= o.length - 1) o.forEach((_, k) => { out[i + k] = true; });
    return out;
  }
  private reference(ranges: readonly Range[]): Ref[] {
    const bismillah = this.text[0]![0]!, out: Ref[] = AUDHU.map((text, word) => ({ book: AUZU, ayah: 0, word, text })), opener = () => bismillah.forEach((text, word) => out.push({ book: BISMILLAH, ayah: 0, word, text }));
    ranges.forEach((r, n) => {
      if (!n && r.from !== 1 && r.surah !== 9) opener();
      for (let a = r.from; a <= Math.min(r.to, this.text[r.surah - 1]!.length); a++) { if (a === 1 && r.surah !== 1 && r.surah !== 9) opener(); this.text[r.surah - 1]![a - 1]!.forEach((text, word) => out.push({ book: r.surah, ayah: a, word, text })); }
    });
    return out;
  }
  /** Every recited word with its time in seconds, repeats included. */
  recited(words: readonly NanoWord[], ranges: readonly Range[], level: Level): Recited[] {
    const ref = this.reference(ranges), pauses = words.map((w, i) => (i ? level.quietMs(words[i - 1]!.end, w.start) : 0));
    return occurrences(match(words.map(w => skeleton(w.text)), ref.map(w => skeleton(w.text)), pauses), words, ref, level).map(o => { const w = ref[o.word]!; return { book: w.book, ayah: w.ayah, word: w.word, start: o.start / 1000, end: o.end / 1000, doubt: doubtful(o, w.text, words), letters: [] }; });
  }
}
