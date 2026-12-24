// Word by word and letter by letter times: what Tajweed-v2 heard, matched with what the ayahs should sound like. Port of
// the phone aligner (Tools/v3-aligner-app: Matcher, Level, Hearing, TajweedModel, Quran; keep in step). A reciter may stop,
// go back and repeat: every reading of a word is its own occurrence. Times are whole milliseconds.
import { RATE, sounds, type Model, type Sound } from './hear.ts';

export interface Heard { id: number; start: number; end: number }
/** book: a surah, or the opener's number. ayah 0 = an opener. word = its place in the ayah's text. */
export interface RefWord { book: number; ayah: number; word: number; text: string; groups: readonly number[] }
export interface Reference { ids: number[]; word: number[]; letter: number[]; flags: number[]; words: RefWord[] }
export interface Occurrence { word: number; start: number; end: number; /** Passed over, not heard. */ guessed: boolean; /** Share of its sounds that were heard right. */ sure: number; letters: number[] }

const OPTIONAL = 0x80, WASL = 0x40, HARAKAT = 'ًٌٍَُِّْ', VOWELS = 'اوۥۦي', AUZU = -1, BISMILLAH = -2;
const INS = 2, DEL = 1, DEL_VOWEL = 0.6, DEL_OPTIONAL = 0.05, DEL_WASL = 0.3, SUB_NEAR = 0.4, SUB_FAR = 1.6, SUB_CONFUSABLE = 0.6, SUB_LEN = 0.15;
const JUMP = 4, JUMP_BACK = 2, LONG_PAUSE = 500, PAUSE = 200, NEAR_WORDS = 3, REPEAT_MIN = 0.6, EDGE_MIN = 0.5, EDGE_ALONE = 0.25, EDGE_NEAR = 0.75, HOLD_MAX = 8000, IDGHAM = 120;
const CONFUSABLE = ['دذضظز', 'ذزظ', 'سصثز', 'تط', 'قكغخ', 'هحخ', 'ءعا', 'بم', 'نں۾م', 'لر', 'ضل', 'سش', 'وۥ', 'يۦ'];
const base = (s: string): string => { let o = ''; for (const c of s) if (!HARAKAT.includes(c) && o.at(-1) !== c) o += c; return o; };

// ---------------------------------------------------------------- what the ayahs should sound like
interface Ayah { groups: number[][]; units: { id: number; letter: number; word: number }[] }
export class Sounds {
  readonly tokens: string[];
  private readonly ayahs = new Map<number, Ayah>();
  private readonly text: string[][][];
  constructor(file: ArrayBuffer, tokens: string, surahs: readonly { ayahs: readonly { text: string }[] }[]) {
    const v = new DataView(file);
    if (new TextDecoder().decode(file.slice(0, 4)) !== 'AYV4') throw new Error('The word sounds file is damaged.');
    this.tokens = tokens.split(/\r?\n/).filter(l => l.trim()).map(l => { const k = l.lastIndexOf(' '); return [Number(l.slice(k + 1)), l.slice(0, k)] as const; }).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    this.text = surahs.map(s => s.ayahs.map(a => a.text.split(' ').filter(Boolean)));
    let at = 6;
    const u8 = () => v.getUint8(at++), u16 = () => { at += 2; return v.getUint16(at - 2, true); };
    for (let n = v.getUint16(4, true); n > 0; n--) {
      const s = u8(), a = u16(), groups = Array.from({ length: u16() }, () => Array.from({ length: u8() }, u8)), units = Array.from({ length: u16() }, () => { const id = u8(), word = u16(); return { id, word, letter: u8() }; });
      if (groups.length !== this.text[s - 1]?.[a - 1]?.length) throw new Error('The word sounds do not fit the Quran text.');
      this.ayahs.set(s * 1000 + a, { groups, units });
    }
  }
  count(surah: number): number { return this.text[surah - 1]!.length; }
  /** A'udhu and Bismillah are always possible first; a reciter who skips them costs nothing. */
  reference(ranges: readonly { surah: number; from: number; to: number }[]): Reference {
    const r: Reference = { ids: [], word: [], letter: [], flags: [], words: [] };
    const add = (book: number, ayah: number, s: number, a: number, from = 0, to = 999, first = 0) => {
      const src = this.ayahs.get(s * 1000 + a)!, text = this.text[s - 1]![a - 1]!, at = r.words.length;
      to = Math.min(to, text.length - 1);
      for (let k = from; k <= to; k++) r.words.push({ book, ayah, word: first + k - from, text: text[k]!, groups: src.groups[k]! });
      for (const u of src.units) if (u.word >= from && u.word <= to) { r.ids.push(u.id); r.letter.push(u.letter & 0x3f); r.flags.push(u.letter & 0xc0); r.word.push(at + u.word - from); }
    };
    // A'udhu's own five words stand in the Quran: 2:67 (a'udhu) and 16:98 (billahi mina ash-shaytani ar-rajim).
    const w67 = this.text[1]![66]!.findIndex(w => w === 'أَعُوذُ'), w98 = this.text[15]![97]!.findIndex(w => w === 'بِٱللَّهِ');
    if (w67 >= 0 && w98 >= 0) { add(AUZU, 0, 2, 67, w67, w67); add(AUZU, 0, 16, 98, w98, w98 + 3, 1); }
    ranges.forEach((x, i) => {
      for (let a = x.from; a <= Math.min(x.to, this.count(x.surah)); a++) {
        if (x.surah !== 1 && ((a === x.from && i === 0) || (a === 1 && x.surah !== 9))) add(BISMILLAH, 0, 1, 1);
        add(x.surah, a, x.surah, a);
      }
    });
    return r;
  }
}

// ---------------------------------------------------------------- where the reciter stops, from the level alone
function percentile(v: Float64Array, q: number): number {
  if (!v.length) return 0;
  v.sort();
  const p = (q / 100) * (v.length - 1), lo = Math.floor(p);
  return v[lo]! + (v[Math.min(lo + 1, v.length - 1)]! - v[lo]!) * (p - lo);
}
export class Level {
  private readonly quiet: Uint8Array;
  constructor(wave: Float32Array) {
    const n = Math.floor(wave.length / 320), raw = new Float64Array(n), db = new Float64Array(n);
    for (let f = 0; f < n; f++) { let s = 0; for (let k = f * 320; k < (f + 1) * 320; k++) s += wave[k]! ** 2; raw[f] = 10 * Math.log10(s / 320 + 1e-12); }
    for (let f = 0; f < n; f++) { let s = 0, c = 0; for (let k = Math.max(0, f - 2); k <= Math.min(n - 1, f + 2); k++) { s += raw[k]!; c++; } db[f] = s / c; }
    const loud = percentile(db.slice(), 90) - 22, near = Float64Array.from({ length: Math.ceil(n / 5) }, (_, g) => percentile(db.slice(Math.max(0, g * 5 - 75), Math.min(n, g * 5 + 76)), 80) - 5);
    this.quiet = Uint8Array.from(db, (d, f) => Number(d < loud || d < near[Math.floor(f / 5)]!));
  }
  quietMs(a: number, b: number): number { let c = 0; for (let k = Math.floor(Math.max(0, a) / 20), j = Math.min(this.quiet.length, Math.floor(b / 20)); k < j; k++) c += this.quiet[k]!; return c * 20; }
  /** From t on, when the voice stops, at most limit: a held madd keeps sounding. */
  voicedUntil(t: number, limit: number): number { let i = Math.floor(Math.max(0, t) / 20); const j = Math.min(this.quiet.length, Math.floor(limit / 20)); while (i < j && !this.quiet[i]) i++; return Math.max(t, Math.min(limit, i * 20)); }
  pauses(heard: readonly Heard[]): number[] { return heard.map((h, i) => (i ? this.quietMs(heard[i - 1]!.end, h.start) : 0)); }

  /** One held sound may be marked at its start and its end; a held nun or mim and its release are one sound too. */
  merge(heard: readonly Heard[], tokens: readonly string[]): Heard[] {
    const vowel = (t: string) => !!t && [...t].every(c => 'اوۥۦيَُِ'.includes(c)), letter = (t: string) => t.replace(/^[َُِ]+|[َُِ]+$/g, '')[0] ?? '', one: Heard[] = [];
    for (const h of heard) {
      const p = one.at(-1);
      if (p && vowel(tokens[p.id]!) && vowel(tokens[h.id]!) && letter(tokens[p.id]!) === letter(tokens[h.id]!) && this.quietMs(p.end, h.start) < PAUSE) p.end = Math.max(p.end, h.end); else one.push({ ...h });
    }
    const gaps = this.pauses(one), out: Heard[] = [], same = (s: string, c: string) => !!s && [...s].every(x => x === c);
    one.forEach((h, k) => {
      const p = out.at(-1);
      if (p && gaps[k]! < PAUSE) {
        const a = tokens[p.id]!, b = tokens[h.id]!, hb = b.replace(/[َُِ]/g, '');
        if (a.length >= 2 && 'نم'.includes(a[0]!) && same(a, a[0]!) && same(hb, a[0]!) && hb.length < b.length) {
          const id = [4, 3, 2].map(n => tokens.indexOf(a[0]!.repeat(n) + b.slice(hb.length))).find(i => i >= 0);
          if (id !== undefined) { out[out.length - 1] = { id, start: p.start, end: Math.max(p.end, h.end) }; return; }
        }
      }
      out.push(h);
    });
    return out;
  }
}

// ---------------------------------------------------------------- hearing
/** Everything heard, as the aligner's own sounds. Gaps are played to the model again on their own: after a long held note it can stay silent through the next words. */
export async function hear(wave: Float32Array, model: Model, phonemes: readonly string[], tokens: readonly string[], progress: (part: number) => void): Promise<{ units: Heard[]; symbols: Sound[] }> {
  const ids = new Map(tokens.flatMap((t, i) => (t && t !== '<blank>' ? [[t, i] as const] : []))), longest = Math.max(...[...ids.keys()].map(k => k.length)), ms = (s: number) => Math.round(s * 1000);
  const units = (list: readonly Sound[]): Heard[] => {
    const out: Heard[] = [];
    for (let i = 0; i < list.length;) {
      let n = 1, joined = 1;
      while (joined < longest && i + joined < list.length && ms(list[i + joined]!.t) - ms(list[i + joined - 1]!.e) <= 300) joined++;
      for (n = joined; n > 0; n--) { const id = ids.get(list.slice(i, i + n).map(x => x.s).join('')); if (id !== undefined) { out.push({ id, start: ms(list[i]!.t), end: ms(list[i + n - 1]!.e) }); break; } }
      i += Math.max(1, n);
    }
    return out;
  };
  const symbols = await sounds(wave, model, phonemes, p => progress(p * 0.8)), first = units(symbols), length = Math.floor((wave.length * 1000) / RATE), added: Heard[] = [];
  const gaps = [...first, { id: 0, start: length, end: length }].flatMap((h, i) => { const from = i ? first[i - 1]!.end : 0; return h.start - from >= 800 ? [[from, h.start] as const] : []; });
  for (const [i, [from, to]] of gaps.entries()) {
    let best: Heard[] = [];
    const b = Math.min(length, to + 300);
    for (const lead of [3000, 1000, 300]) {
      const a = Math.max(0, from - lead);
      if (b - a < 1000) continue;
      const got = units(await sounds(wave.subarray((a * RATE) / 1000, (b * RATE) / 1000), model, phonemes)).map(h => ({ id: h.id, start: h.start + a, end: h.end + a })).filter(h => h.start >= from && h.start < to);
      if (got.length > best.length) best = got;
    }
    added.push(...best);
    progress(0.8 + (0.2 * (i + 1)) / gaps.length);
  }
  const out: Heard[] = [];
  for (const h of [...first, ...added].sort((a, b) => a.start - b.start)) { const p = out.at(-1); if (p && p.id === h.id && h.start - p.end < 300) p.end = Math.max(p.end, h.end); else out.push(h); }
  return { units: out, symbols };
}

// ---------------------------------------------------------------- matching
type Pair = [heard: number, unit: number];
export class Matcher {
  private readonly tokens: readonly string[]; private readonly n: number; private readonly cost: Float32Array; private readonly drop: Float32Array;
  constructor(tokens: readonly string[]) {
    const n = (this.n = tokens.length), bases = tokens.map(base), marks = tokens.map(t => [...t].filter(c => HARAKAT.includes(c)).join(''));
    this.tokens = tokens;
    this.cost = new Float32Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = bases[i]!, b = bases[j]!;
      this.cost[i * n + j] = i === j ? 0 : a && a === b ? (marks[i] === marks[j] ? SUB_LEN : SUB_NEAR) : a && b && CONFUSABLE.some(g => g.includes(a[0]!) && g.includes(b[0]!)) ? SUB_CONFUSABLE : SUB_FAR;
    }
    this.drop = Float32Array.from(bases, b => (b && [...b].every(c => VOWELS.includes(c)) ? DEL_VOWEL : DEL));
  }
  /** Matched pairs, one list per reading: a new list starts where the reciter jumped. */
  private paths(heard: readonly Heard[], r: Reference, pauses: readonly number[]): Pair[][] {
    const H = heard.length, m = r.ids.length, w = m + 1, n = this.n;
    if ((H + 1) * w > 4e8) throw new Error('This recording is too long to caption at once. Trim the clip or choose fewer ayahs.');
    const back = new Uint8Array((H + 1) * w), from = new Int32Array(H + 1), starts: number[] = [], ayahAt: number[] = [], ids = Int32Array.from(r.ids); // back: 1 match, 2 heard extra, 3 not said, 4 jump
    const dropped = Float32Array.from(r.ids, (id, k) => (r.flags[k]! & OPTIONAL ? DEL_OPTIONAL : r.flags[k]! & WASL ? Math.min(DEL_WASL, this.drop[id]!) : this.drop[id]!));
    r.word.forEach((x, k) => {
      if (!k || r.word[k - 1] !== x) starts.push(k);
      const a = r.words[x]!, b = k ? r.words[r.word[k - 1]!]! : null;
      ayahAt.push(b && a.book === b.book && a.ayah === b.ayah ? ayahAt[k - 1]! : x);
    });
    let prev = new Float32Array(w).fill(Infinity), cur = new Float32Array(w);
    for (const s of starts) prev[s] = 0;
    for (let j = 1; j <= m; j++) { const c = prev[j - 1]! + dropped[j - 1]!; if (c < prev[j]!) { prev[j] = c; back[j] = 3; } }
    for (let i = 1; i <= H; i++) {
      const row = i * w, line = heard[i - 1]!.id * n;
      cur[0] = prev[0]! + INS;
      back[row] = 2;
      let src = 0;
      for (let j = 1; j <= m; j++) {
        const d = prev[j - 1]! + this.cost[line + ids[j - 1]!]!, u = prev[j]! + INS;
        if (u < d) { cur[j] = u; back[row + j] = 2; } else { cur[j] = d; back[row + j] = 1; }
        if (cur[j]! < cur[src]!) src = j;
      }
      // After a stop, going back is cheap; skipping ahead never is.
      const quiet = i < H ? pauses[i]! : 0, at = Math.min(src, m - 1), near = Math.min(r.word[at]! - NEAR_WORDS, ayahAt[at]!), low = cur[src]!;
      for (const j of starts) {
        const c = low + (j > src ? JUMP : quiet >= LONG_PAUSE || (quiet >= PAUSE && r.word[j]! >= near) ? JUMP_BACK : JUMP);
        if (c < cur[j]!) { cur[j] = c; back[row + j] = 4; }
      }
      from[i] = src;
      for (let j = 1; j <= m; j++) { const c = cur[j - 1]! + dropped[j - 1]!; if (c < cur[j]!) { cur[j] = c; back[row + j] = 3; } }
      [prev, cur] = [cur, prev];
    }
    let j = 0;
    for (let k = 1; k <= m; k++) if (prev[k]! < prev[j]!) j = k;
    const out: Pair[][] = [[]];
    for (let i = H; i > 0 || back[i * w + j] === 3;) {
      const b = back[i * w + j];
      if (b === 1) { out.at(-1)!.push([i - 1, j - 1]); i--; j--; } else if (b === 2) i--; else if (b === 3) j--; else if (b === 4) { out.push([]); j = from[i]!; } else break;
    }
    return out.reverse().map(p => p.reverse()).filter(p => p.length);
  }
  /** Reading on into words that also stand just before the place the reciter went back to: those belong to the new reading. */
  private shift(passes: Pair[][], r: Reference): void {
    const first = new Map<number, number>(), at = (w: number) => first.get(w) ?? r.ids.length;
    r.word.forEach((w, k) => { if (!first.has(w)) first.set(w, k); });
    for (let k = 0; k + 1 < passes.length; k++) {
      const a = passes[k]!, b = passes[k + 1]!, last = r.word[a.at(-1)![1]]!, goal = r.word[b[0]![1]]!;
      if (goal > last) continue;
      let n = 0;
      while (goal - 1 - n >= 0 && last - n >= 0 && r.words[last - n]!.text === r.words[goal - 1 - n]!.text && at(last - n + 1) - at(last - n) === at(goal - n) - at(goal - 1 - n)) n++;
      const moved = n ? a.filter(p => r.word[p[1]]! > last - n).map(([h, u]): Pair => { const w = r.word[u]!; return [h, at(goal - 1 - (last - w)) + u - at(w)]; }) : [];
      if (!moved.length || moved.length === a.length) continue;
      passes[k] = a.filter(p => r.word[p[1]]! <= last - n);
      passes[k + 1] = [...moved, ...b];
    }
  }

  match(heard: readonly Heard[], r: Reference, level: Level): Occurrence[] {
    if (!heard.length || !r.ids.length) return [];
    const pauses = level.pauses(heard), raw = this.paths(heard, r, pauses), need = new Map<number, number>(), shown = new Set<number>(), passes: { pairs: Pair[]; sure: Map<number, number> }[] = [];
    this.shift(raw, r);
    r.word.forEach((w, k) => { if (!(r.flags[k]! & OPTIONAL)) need.set(w, (need.get(w) ?? 0) + 1); });
    for (const pairs of raw) { // noise that looks like a repeat, and a guessed word at the end of a reading, are dropped
      const sum = new Map<number, number>(), first = new Map<number, number>();
      let good = 0;
      for (const [h, u] of pairs) {
        const c = this.cost[heard[h]!.id * this.n + r.ids[u]!]!, w = r.word[u]!;
        if (!first.has(w)) first.set(w, h);
        if (c <= SUB_CONFUSABLE + 1e-6) { good++; sum.set(w, (sum.get(w) ?? 0) + (c <= SUB_NEAR + 1e-6 ? 1 : EDGE_NEAR)); }
      }
      const words = [...first.keys()].sort((a, b) => a - b), share = (w: number) => (sum.get(w) ?? 0) / Math.max(1, need.get(w) ?? 1);
      if (words.some(w => shown.has(w)) && good < REPEAT_MIN * pairs.length) continue;
      while (words.length > 1) { const w = words.at(-1)!, s = share(w); if (s >= EDGE_MIN || (pauses[first.get(w)!]! >= PAUSE && s >= EDGE_ALONE)) break; words.pop(); }
      const lo = words[0]!, hi = words.at(-1)!;
      passes.push({ pairs: pairs.filter(p => r.word[p[1]]! >= lo && r.word[p[1]]! <= hi), sure: new Map(words.map(w => [w, share(w)])) });
      for (let w = lo; w <= hi; w++) shown.add(w);
    }
    const starts = passes.flatMap(p => p.pairs.map(([h]) => heard[h]!.start)).sort((a, b) => a - b), out: Occurrence[] = [];
    const after = (t: number) => { let lo = 0, hi = starts.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid]! < t) lo = mid + 1; else hi = mid; } return starts[lo]; };
    for (const { pairs, sure } of passes) {
      const span = new Map<number, [number, number]>(), marks = new Map<number, number[]>();
      for (const [h, u] of pairs) {
        const w = r.word[u]!, x = heard[h]!, s = span.get(w), g = r.letter[u]!;
        if (s) { s[0] = Math.min(s[0], x.start); s[1] = Math.max(s[1], x.end); } else { span.set(w, [x.start, x.end]); marks.set(w, r.words[w]!.groups.map(() => -1)); }
        const l = marks.get(w)!;
        if (g < l.length && (l[g]! < 0 || x.start < l[g]!)) l[g] = x.start;
      }
      if (!span.size) continue;
      for (const [h, u] of pairs) { // a nun merged into the next word is still held by its own word
        const w = r.word[u]!, x = heard[h]!, before = span.get(w - 1), now = span.get(w), b = [...this.tokens[r.ids[u]!]!].filter(c => !HARAKAT.includes(c));
        if (u > 0 && r.word[u - 1] === w - 1 && before && now && now[0] === x.start && b.length >= 3 && 'ينمو'.includes(b[0]!) && b.every(c => c === b[0])) { const t = Math.max(x.start, x.end - IDGHAM); before[1] = Math.max(before[1], t); now[0] = t; }
      }
      const lo = Math.min(...span.keys()), hi = Math.max(...span.keys());
      const row = Array.from({ length: hi - lo + 1 }, (_, i): Occurrence => { const w = lo + i, s = span.get(w); return { word: w, start: s?.[0] ?? -1, end: s?.[1] ?? -1, guessed: !s, sure: sure.get(w) ?? 0, letters: [] }; });
      row.forEach((o, k) => {
        if (o.start >= 0) return;
        const before = k ? row[k - 1]!.end : -1, next = row.slice(k + 1).find(x => x.start >= 0)?.start ?? before;
        o.start = before >= 0 ? before : next;
        o.end = next >= 0 ? next : o.start;
      });
      row.forEach((o, k) => {
        const next = after(o.end);
        let limit = row[k + 1]?.start ?? o.end + HOLD_MAX;
        if (next !== undefined) limit = Math.min(limit, Math.max(o.end, next));
        o.end = Math.max(o.end, level.voicedUntil(o.end, Math.min(limit, o.end + HOLD_MAX)));
      });
      for (const o of row) {
        const l = marks.get(o.word)?.slice() ?? r.words[o.word]!.groups.map(() => -1);
        let peak = o.start; // a sound is marked late, at its peak: each letter starts half way back to the one before
        l.forEach((p, g) => { if (p >= 0) { l[g] = Math.max(o.start, Math.trunc((peak + p) / 2)); peak = p; } });
        if (l.length && l[0]! >= 0) l[0] = o.start;
        for (let g = l.length - 1, next = o.end; g >= 0; g--) { if (l[g]! < 0) l[g] = next; else next = l[g]!; } // silent letters light with the next one
        for (let g = 1; g < l.length; g++) l[g] = Math.max(l[g]!, l[g - 1]!);
        o.letters = l;
      }
      out.push(...row);
    }
    return out.sort((a, b) => a.start - b.start);
  }
}
