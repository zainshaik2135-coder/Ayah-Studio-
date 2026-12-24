// Which word does a recitation start with? Port of Tools/tap-captions/find_passage.py (keep in step): the heard consonants
// are aligned (Smith-Waterman) with those of all 114 surahs in one pass; the best place wins only when it is clearly better
// than every other place, else no answer and the user chooses.
import { sounds, RATE, type Model, type Sound } from './hear.ts';

const LISTEN = [12, 20, 30, 45]; // seconds heard; a clear answer stops early
export const LONGEST = 45;
const GAP = -0.7, MIN_SCORE = 10, MIN_LEAD = 3, LETTERS = 'ءبتثجحخدذرزسشصضطظعغفقكلمنهوي', N = LETTERS.length;
const SAME: Record<string, string> = { 'ں': 'ن', '۾': 'م' }, CODE = new Map([...LETTERS].map((c, i) => [c, i]));
const SCORE = new Float32Array(N * N).fill(-0.9);
for (const g of ['ءعه', 'ذدزظض', 'سصث', 'تطد', 'كقغخ', 'حهخ', 'نم']) for (const a of g) for (const b of g) SCORE[CODE.get(a)! * N + CODE.get(b)!] = 0.2;
for (let i = 0; i < N; i++) SCORE[i * N + i] = 1;
const OPENER = Uint8Array.from([...'ءعذبللهمنششيطنررجم'].flatMap(c => CODE.get(c) ?? []));

/** ayah 0 = the Bismillah before the surah. time = seconds into the wave. */
export interface Start { ok: boolean; surah: number; ayah: number; word: number; auzubillah: boolean; time: number; score: number; lead: number; listened: number }
export interface Range { surah: number; from: number; to: number }
interface Local { best: Float32Array; heard: Int32Array; text: Int32Array }

/** Best local alignment ending at every place of ref[from, to). */
function align(heard: Uint8Array, count: number, ref: Uint8Array, from: number, to: number): Local {
  const n = to - from, best = new Float32Array(n + 1), heardFrom = new Int32Array(n + 1), textFrom = new Int32Array(n + 1), h = new Float32Array(n + 1), hs = new Int32Array(n + 1), rs = Int32Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const row = heard[i]! * N;
    let d = h[0]!, dh = hs[0]!, dr = rs[0]!;
    h[0] = 0; hs[0] = i + 1; rs[0] = 0;
    for (let j = 1; j <= n; j++) {
      const oh = h[j]!, ohs = hs[j]!, ors = rs[j]!;
      let v = oh + GAP, a = ohs, b = ors;
      const diag = d + SCORE[row + ref[from + j - 1]!]!, left = h[j - 1]! + GAP;
      if (diag > v) { v = diag; a = dh; b = dr; }
      if (left > v) { v = left; a = hs[j - 1]!; b = rs[j - 1]!; }
      if (v <= 0) { v = 0; a = i + 1; b = j; }
      h[j] = v; hs[j] = a; rs[j] = b;
      if (v > best[j]!) { best[j] = v; heardFrom[j] = a; textFrom[j] = b; }
      d = oh; dh = ohs; dr = ors;
    }
  }
  return { best, heard: heardFrom, text: textFrom };
}
const top = (v: Float32Array): number => { let k = 0; for (let i = 1; i < v.length; i++) if (v[i]! > v[k]!) k = i; return k; };

function consonants(list: readonly Sound[]): { codes: Uint8Array; source: number[] } {
  const codes: number[] = [], source: number[] = [];
  let last = '';
  list.forEach((x, i) => { for (const raw of x.s) { const c = SAME[raw] ?? raw; if (c === last) continue; last = c; const k = CODE.get(c); if (k !== undefined) { codes.push(k); source.push(i); } } }); // a held letter counts once
  return { codes: Uint8Array.from(codes), source };
}

export class Finder {
  private readonly ref: Uint8Array; private readonly surah: Uint8Array; private readonly ayah: Uint16Array; private readonly word: Uint16Array;
  /** The file tools/finder_data.py writes. */
  constructor(file: ArrayBuffer) {
    if (new TextDecoder().decode(file.slice(0, 4)) !== 'AYF1') throw new Error('The ayah finder data is damaged.');
    const n = new DataView(file).getUint32(4, true);
    this.ayah = new Uint16Array(file, 8, n);
    this.word = new Uint16Array(file, 8 + n * 2, n);
    this.ref = new Uint8Array(file, 8 + n * 4, n);
    this.surah = new Uint8Array(file, 8 + n * 5, n);
  }
  private same(a: number, b: number): boolean { return this.word[a] === this.word[b] && this.ayah[a] === this.ayah[b] && this.surah[a] === this.surah[b]; }

  private search(heard: Uint8Array): { score: number; lead: number; first: number; start: number; end: number } | null {
    if (heard.length < 6) return null;
    const n = this.ref.length, all = align(heard, heard.length, this.ref, 0, n), e = top(all.best), j0 = all.text[e]!;
    let rival = 0;
    for (let k = 0; k <= n; k++) {
      // The same place, or the decaying tail of the same alignment, is not a rival.
      if ((k >= j0 - 40 && k < e + 60) || (all.text[k]! >= j0 - 5 && all.text[k]! < e)) continue;
      if (all.best[k]! > rival) rival = all.best[k]!;
    }
    // A reciter repeats phrases: what was heard before the best stretch may be an earlier reading nearby.
    const s = this.surah[Math.min(j0, n - 1)]!, lo = Math.max(this.surah.indexOf(s), j0 - 500), hi = Math.min(n, e + 20);
    let first = all.heard[e]!, start = j0;
    while (first >= 5) {
      const near = align(heard, first, this.ref, lo, hi), k = top(near.best);
      if (near.best[k]! < 4.5) break;
      first = near.heard[k]!;
      start = lo + near.text[k]!;
    }
    // Only the tail of a word matched: the recitation starts with the word after it.
    start = Math.min(start, n - 1);
    let stop = start, from = start;
    while (stop < n && this.same(stop, start)) stop++;
    while (from > 0 && this.same(from - 1, start)) from--;
    if (start > from && stop - start < (stop - from) / 2 && stop < n) start = stop;
    return { score: all.best[e]!, lead: all.best[e]! - rival, first, start, end: Math.min(n - 1, Math.max(start, e - 1)) };
  }

  /** Which ayahs these sounds come from, in the order they are first heard: every stretch is looked up on its own, so a
   * prayer with two surahs gives two ranges. Empty = not recognised. */
  ranges(list: readonly Sound[], progress: (part: number) => void = () => {}): Range[] {
    const out: Range[] = [], end = list.at(-1)?.t ?? 0;
    for (let t = 0, step = 20; t === 0 || t < end - 6; t += step) {
      progress(t / Math.max(1, end));
      let r: ReturnType<Finder['search']> = null;
      for (const seconds of LISTEN) { step = Math.min(20, seconds); r = this.search(consonants(list.filter(x => x.t >= t && x.t < t + seconds)).codes); if ((r && r.score >= MIN_SCORE && r.lead >= MIN_LEAD) || t + seconds >= end) break; }
      if (!r || r.score < MIN_SCORE || r.lead < MIN_LEAD) continue;
      const surah = this.surah[r.start]!, from = Math.max(1, this.ayah[r.start]!), to = this.surah[r.end] === surah ? Math.max(from, this.ayah[r.end]!) : from + 1;
      const near = out.find(x => x.surah === surah && from <= x.to + 8 && to >= x.from - 8);
      if (near) { near.from = Math.min(near.from, from); near.to = Math.max(near.to, to); } else out.push({ surah, from, to });
      if (this.surah[r.end] !== surah) { const s = this.surah[r.end]!, a = Math.max(1, this.ayah[r.end]!), on = out.find(x => x.surah === s); if (on) { on.from = 1; on.to = Math.max(on.to, a); } else out.push({ surah: s, from: 1, to: a }); }
    }
    return out;
  }

  async find(wave: Float32Array, model: Model, phonemes: readonly string[], progress: (part: number) => void = () => {}): Promise<Start> {
    let out: Start = { ok: false, surah: 0, ayah: 0, word: 0, auzubillah: false, time: 0, score: 0, lead: 0, listened: 0 };
    for (const [i, seconds] of LISTEN.entries()) {
      const cut = wave.subarray(0, seconds * RATE);
      progress(i / LISTEN.length);
      const heard = await sounds(cut, model, phonemes), { codes, source } = consonants(heard);
      progress((i + 0.7) / LISTEN.length);
      const r = this.search(codes);
      out = { ...out, ok: false, listened: cut.length / RATE };
      if (r) out = {
        ok: r.score >= MIN_SCORE && r.lead >= MIN_LEAD, surah: this.surah[r.start]!, ayah: this.ayah[r.start]!, word: this.word[r.start]!,
        auzubillah: r.first >= 5 && Math.max(...align(codes, r.first, OPENER, 0, OPENER.length).best) >= 6,
        time: heard[source[Math.min(r.first, source.length - 1)]!]!.t, score: r.score, lead: r.lead, listened: cut.length / RATE,
      };
      if (out.ok || cut.length === wave.length) break;
    }
    return out;
  }
}
