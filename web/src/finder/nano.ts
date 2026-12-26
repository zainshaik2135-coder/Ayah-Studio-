// Cohere Transcribe 2 Nano (Apache-2.0) in the browser: our ONNX files, port of the phone aligner's NanoModel.kt (keep in
// step). Sound in pieces of at most 35 s, written down greedily, its words timed by CTC alignment and the word-boundary head.
import { RATE } from './hear.ts';
import type { Level } from './match.ts';
import { distance, skeleton, type NanoWord } from './nanoMatch.ts';

export interface Tensor { data: Float32Array; dims: readonly number[] }
export interface Session { run(f: Record<string, unknown>): Promise<Record<string, Tensor>> }
export interface Ort { env: { wasm: { wasmPaths: string; numThreads: number; wasmBinary?: ArrayBuffer } }; Tensor: new (type: string, data: Float32Array | BigInt64Array, dims: number[]) => Tensor; InferenceSession: { create(b: Uint8Array): Promise<Session> } }
/** The small files that come with the model, as text (mel: its filters, 128 x 257). */
export interface NanoFiles { config: string; mel: Float32Array; vocab: string; ctcVocab: string; ctcMerges: string }

const HOP = 160, NFFT = 512, WIN = 400, MELS = 128, BINS = 257, SUB = 8, WB_WINDOW = 48, WB_PENALTY = 0.05, WB_MIN = 6;
const PIECE = 35 * RATE, CONTEXT = 5 * RATE, GAP_VOICE = 2500; // never shorter pieces: without context Nano writes other words
const hann = Float64Array.from({ length: NFFT }, (_, i) => { const k = i - (NFFT - WIN) / 2; return k >= 0 && k < WIN ? 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (WIN - 1)) : 0; });
const turned = Uint16Array.from({ length: NFFT }, (_, i) => { let r = 0; for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b); return r; });
const cos = Float64Array.from({ length: NFFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / NFFT)), sin = Float64Array.from({ length: NFFT / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / NFFT));
function fft(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < NFFT; i++) { const j = turned[i]!; if (j > i) { const t = re[i]!; re[i] = re[j]!; re[j] = t; } }
  for (let size = 2; size <= NFFT; size *= 2) for (let half = size / 2, step = NFFT / size, a = 0; a < NFFT; a += size) for (let k = 0; k < half; k++) {
    const p = a + k, q = p + half, c = cos[k * step]!, s = sin[k * step]!, x = re[q]! * c - im[q]! * s, y = re[q]! * s + im[q]! * c;
    re[q] = re[p]! - x; im[q] = im[p]! - y; re[p] = re[p]! + x; im[p] = im[p]! + y;
  }
}
/** Normalised log-mel, [frames][128]. */
export function features(wave: Float32Array, mel: Float32Array): { data: Float32Array; frames: number } {
  const n = wave.length, frames = Math.floor(n / HOP), x = new Float64Array(n), m = new Float64Array(frames * MELS), re = new Float64Array(NFFT), im = new Float64Array(NFFT), power = new Float64Array(BINS);
  for (let i = 0; i < n; i++) x[i] = i ? wave[i]! - 0.97 * wave[i - 1]! : wave[0]!;
  const spans = Array.from({ length: MELS }, (_, b) => { let lo = BINS, hi = 0; for (let k = 0; k < BINS; k++) if (mel[b * BINS + k]) { lo = Math.min(lo, k); hi = k + 1; } return [lo, hi] as const; });
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < NFFT; i++) { const s = t * HOP + i - NFFT / 2; re[i] = s >= 0 && s < n ? x[s]! * hann[i]! : 0; }
    im.fill(0);
    fft(re, im);
    for (let k = 0; k < BINS; k++) power[k] = re[k]! ** 2 + im[k]! ** 2;
    for (let b = 0; b < MELS; b++) { let s = 0; for (let k = spans[b]![0]; k < spans[b]![1]; k++) s += mel[b * BINS + k]! * power[k]!; m[t * MELS + b] = Math.log(s + 2 ** -24); }
  }
  const data = new Float32Array(frames * MELS);
  for (let b = 0; b < MELS; b++) {
    let mean = 0, v = 0;
    for (let t = 0; t < frames; t++) mean += m[t * MELS + b]!;
    mean /= Math.max(1, frames);
    for (let t = 0; t < frames; t++) v += (m[t * MELS + b]! - mean) ** 2;
    const std = Math.sqrt(v / Math.max(1, frames - 1));
    for (let t = 0; t < frames; t++) data[t * MELS + b] = (m[t * MELS + b]! - mean) / (std + 1e-5);
  }
  return { data, frames };
}
/** At most 35 s each, cut at the quietest 0.1 s of the last 5 s. */
export function pieces(wave: Float32Array): [number, number][] {
  const total = wave.length, win = 1600, out: [number, number][] = [];
  if (total <= PIECE - CONTEXT) return [[0, total]];
  for (let i = 0; i < total;) {
    if (i + PIECE >= total) { out.push([i, total]); break; }
    const a = i + PIECE - CONTEXT, b = i + PIECE;
    let cut = (a + b) >> 1, best = Infinity;
    for (let k = 0; k < b - a - win; k += win) { let s = 0; for (let q = a + k; q < a + k + win; q++) s += wave[q]! ** 2; if (s < best) { best = s; cut = a + k; } }
    out.push([i, cut]);
    i = cut;
  }
  return out;
}

const unescape = (s: string): string => s.replace(/\\(.)/gs, (_, c: string) => ({ t: '\t', n: '\n', r: '\r' })[c] ?? c);
const lines = (s: string): string[] => s.split(/\r?\n/).filter(Boolean);
export class Nano {
  private readonly cfg: { prompt_ids: number[]; eos_id: number; max_tokens: number; ctc_blank: number; layers: number; kv_heads: number; head_dim: number };
  private readonly names = new Map<number, string>();
  private readonly special = new Set<number>();
  private readonly ctc = new Map<string, number>();
  private readonly ranks = new Map<string, number>();
  private readonly ort: Ort;
  private readonly enc: Session;
  private readonly dec: Session;
  private readonly mel: Float32Array;
  constructor(ort: Ort, enc: Session, dec: Session, files: NanoFiles) {
    this.ort = ort;
    this.enc = enc;
    this.dec = dec;
    this.mel = files.mel;
    this.cfg = JSON.parse(files.config);
    for (const l of lines(files.vocab)) { const a = l.indexOf('\t'), b = l.indexOf('\t', a + 1); if (b < 0) continue; const id = Number(l.slice(0, a)); this.names.set(id, unescape(l.slice(b + 1))); if (l.slice(a + 1, b) === '1') this.special.add(id); }
    for (const l of lines(files.ctcVocab)) { const k = l.lastIndexOf('\t'); if (k > 0) this.ctc.set(unescape(l.slice(0, k)), Number(l.slice(k + 1))); }
    lines(files.ctcMerges).forEach(l => { const k = l.indexOf('\t'); if (k > 0) this.ranks.set(unescape(l.slice(0, k)) + '\0' + unescape(l.slice(k + 1)), this.ranks.size); });
  }

  private text(ids: readonly number[]): string {
    let out = '', bytes: number[] = [];
    const flush = () => { if (bytes.length) out += new TextDecoder().decode(new Uint8Array(bytes)); bytes = []; };
    for (const i of ids) {
      const p = this.names.get(i);
      if (p === undefined || this.special.has(i)) continue;
      const m = /^<0x([0-9A-F]{2})>$/.exec(p);
      if (m) { bytes.push(parseInt(m[1]!, 16)); continue; }
      flush();
      out += p;
    }
    flush();
    return out.replaceAll('▁', ' ').trim();
  }
  private async write(ck: Tensor, cv: Tensor, told?: (tokens: number) => void): Promise<number[]> {
    const { Tensor } = this.ort, c = this.cfg, none = () => new Tensor('float32', new Float32Array(0), [c.layers, 1, c.kv_heads, 0, c.head_dim]), ids = (a: number[]) => new Tensor('int64', BigInt64Array.from(a, BigInt), [1, a.length]), out: number[] = [];
    let step = ids(c.prompt_ids), k = none(), v = none();
    for (let n = 0; n < c.max_tokens; n++) {
      const r = await this.dec.run({ ids: step, past_k: k, past_v: v, cross_k: ck, cross_v: cv }), l = r['logits']!.data;
      let best = 0;
      for (let i = 1; i < l.length; i++) if (l[i]! > l[best]!) best = i;
      if (best === c.eos_id) break;
      out.push(best);
      told?.(out.length);
      k = r['present_k']!; v = r['present_v']!;
      step = ids([best]);
    }
    return out;
  }
  /** One piece to its words, ms from its start. */
  async piece(wave: Float32Array, told?: (tokens: number) => void): Promise<NanoWord[]> {
    const f = features(wave, this.mel);
    if (f.frames < 16) return [];
    const e = await this.enc.run({ feats: new this.ort.Tensor('float32', f.data, [1, f.frames, MELS]) }), text = this.text(await this.write(e['cross_k']!, e['cross_v']!, told));
    return this.times(text, e['ctc_logp']!, e['bound_logp']!, f.frames);
  }

  /** Labels of one word for the alignment: no punctuation, byte pairs joined, single bytes for what is unknown. */
  labels(word: string): number[] {
    const s = '▁' + word.normalize('NFKC').toLowerCase().replace(/[\p{C}\p{P}\p{S}\u{10000}-\u{10FFFF}]/gu, '').trim().normalize('NFKC').replaceAll(' ', '▁');
    const parts = [...s].flatMap(ch => (this.ctc.has(ch) ? [ch] : [...new TextEncoder().encode(ch)].map(b => `<0x${b.toString(16).toUpperCase().padStart(2, '0')}>`)));
    while (parts.length > 1) {
      let best = Infinity, at = -1;
      for (let k = 0; k < parts.length - 1; k++) { const r = this.ranks.get(parts[k] + '\0' + parts[k + 1]); if (r !== undefined && r < best) { best = r; at = k; } }
      if (at < 0) break;
      parts.splice(at, 2, parts[at]! + parts[at + 1]!);
    }
    return parts.map(p => this.ctc.get(p) ?? 0).filter(i => i !== this.cfg.ctc_blank);
  }
  private times(text: string, ctc: Tensor, bound: Tensor, frames: number): NanoWord[] {
    const words = text.normalize('NFKC').split(' ').filter(Boolean).map(w => ({ w, ids: this.labels(w) })), all = words.flatMap(x => x.ids), blank = this.cfg.ctc_blank, nF = ctc.dims[1]!, voc = ctc.dims[2]!, nB = bound.dims[1]!;
    if (!all.length) return [];
    const need = all.length + all.filter((x, i) => i > 0 && x === all[i - 1]).length, split = nF >= need ? 1 : nF * 2 >= need ? 2 : 0;
    if (!split) return [];
    const nT = nF * split, nS = 2 * all.length + 1, ext = Int32Array.from({ length: nS }, (_, i) => (i % 2 ? all[i >> 1]! : blank)), neg = -1e30, back = new Uint8Array(nT * nS), lp = (t: number, c: number) => ctc.data[Math.floor(t / split) * voc + c]!;
    let dp = new Float64Array(nS).fill(neg), next = new Float64Array(nS);
    dp[0] = lp(0, ext[0]!);
    dp[1] = lp(0, ext[1]!);
    for (let t = 1; t < nT; t++) {
      for (let s = 0; s < nS; s++) {
        let best = dp[s]!, arg = 0;
        if (s >= 1 && dp[s - 1]! > best) { best = dp[s - 1]!; arg = 1; }
        if (s >= 2 && ext[s] !== blank && ext[s] !== ext[s - 2] && dp[s - 2]! > best) { best = dp[s - 2]!; arg = 2; }
        next[s] = best > neg / 2 ? best + lp(t, ext[s]!) : neg;
        back[t * nS + s] = arg;
      }
      [dp, next] = [next, dp];
    }
    const path = new Int32Array(nT), step = SUB / split, spans: [number, number][] = [];
    for (let t = nT - 1, s = dp[nS - 1]! >= dp[nS - 2]! ? nS - 1 : nS - 2; t >= 0; t--) { path[t] = ext[s]!; if (t) s -= back[t * nS + s]!; }
    for (let t = 0; t < nT; t++) { if (path[t] === blank) continue; const a = t; while (t + 1 < nT && path[t + 1] === path[a]) t++; spans.push([a * step, (t + 1) * step]); }
    const out: { w: string; a: number; b: number }[] = [];
    let k = 0;
    for (const { w, ids } of words) { if (!ids.length) continue; if (k + ids.length > spans.length) break; out.push({ w, a: spans[k]![0], b: spans[k + ids.length - 1]![1] }); k += ids.length; }
    const score = (side: number) => Float64Array.from({ length: nB + 1 }, (_, i) => bound.data[Math.min(i, nB - 1) * 2 + side]!), placed = place(score(0), score(1), out.map(x => [x.a, x.b]));
    return out.map((x, i) => ({ text: x.w, start: (placed ? placed[i]![0] : x.a) * 10, end: (placed ? placed[i]![1] : Math.min(x.b, frames)) * 10 }));
  }

  /** The whole recording, ms. */
  async transcribe(wave: Float32Array, level: Level, progress: (part: number) => void): Promise<NanoWord[]> {
    const words: NanoWord[] = [], cuts = pieces(wave);
    for (const [i, [a, b]] of cuts.entries()) { // the writing is about half of the work, ~2.5 word pieces a second
      const off = Math.floor((a * 1000) / RATE), usual = ((b - a) / RATE) * 3;
      for (const w of await this.piece(wave.slice(a, b), n => progress((0.9 * (i + 0.4 + 0.6 * Math.min(1, n / usual))) / cuts.length))) words.push({ text: w.text, start: w.start + off, end: w.end + off });
      progress((0.9 * (i + 1)) / cuts.length);
    }
    return this.again(wave, level, words, p => progress(0.9 + 0.1 * p));
  }
  /** A word said twice in a row is written once when Nano hears what follows: seconds of voice without a word are heard again, ending where the gap ends. Kept only when the same word stands nearby. */
  private async again(wave: Float32Array, level: Level, words: NanoWord[], progress: (part: number) => void): Promise<NanoWord[]> {
    const gaps = words.slice(0, -1).flatMap((w, i) => { const a = w.end, b = words[i + 1]!.start; return b - a - level.quietMs(a, b) >= GAP_VOICE ? [i] : []; }), found: NanoWord[] = [];
    for (const [n, i] of gaps.entries()) {
      const a = words[i]!.end, b = words[i + 1]!.start;
      let from = -1, longest = -Infinity;
      for (let k = 0; k <= i; k++) { const s = words[k]!.start; if (s < a - 10000 || s > a - 3000) continue; const pause = s - (k ? words[k - 1]!.end : 0); if (pause > longest) { longest = pause; from = k; } }
      if (from < 0) from = Math.max(0, i - 1);
      const s = Math.max(0, words[from]!.start - 150), i0 = Math.floor((s * RATE) / 1000), i1 = Math.min(wave.length, Math.floor(((b - 50) * RATE) / 1000));
      if (i1 - i0 > RATE / 2) {
        const near = words.slice(Math.max(0, i - 7), i + 9).map(w => skeleton(w.text));
        for (const w of await this.piece(wave.slice(i0, i1))) {
          const st = w.start + s, k = skeleton(w.text);
          if (st < a - 100 || st >= b - 300 || (st < a + 400 && distance(k, skeleton(words[i]!.text)) <= 0.2)) continue; // still being held, not said again
          if (k.length >= 2 && near.some(x => distance(k, x) <= 0.2)) found.push({ text: w.text, start: st, end: w.end + s });
        }
      }
      progress((n + 1) / gaps.length);
    }
    return [...words, ...found].sort((x, y) => x.start - y.start);
  }
}
/** start < end <= next start ..., each word at least 6 frames, each edge within 48 frames of its anchor: the best scores, less a little per frame moved. */
function place(startS: Float64Array, endS: Float64Array, anchors: readonly [number, number][]): [number, number][] | null {
  const count = 2 * anchors.length, far = -1e18, froms: number[] = [], backs: Int32Array[] = [];
  if (!count) return [];
  let prev: { from: number; values: Float64Array; best: Float64Array; at: Int32Array } | null = null;
  for (let d = 0; d < count; d++) {
    const anchor = anchors[d >> 1]![d % 2]!, low = Math.max(0, Math.floor(anchor - WB_WINDOW)), high = Math.min(startS.length - 1, Math.ceil(anchor + WB_WINDOW)), n = high - low + 1, score = d % 2 ? endS : startS;
    if (n < 1) return null;
    const values = new Float64Array(n), back = new Int32Array(n), best = new Float64Array(n), at = new Int32Array(n);
    let ok = false;
    for (let q = 0; q < n; q++) {
      const s = score[low + q]! - WB_PENALTY * Math.abs(low + q - anchor);
      if (!prev) values[q] = s;
      else {
        const latest = Math.min(low + q - (d % 2 ? WB_MIN : 0), prev.from + prev.values.length - 1) - prev.from;
        if (latest < 0) values[q] = far;
        else { values[q] = prev.best[latest]! > far / 2 ? s + prev.best[latest]! : far; back[q] = prev.at[latest]!; }
      }
      if (values[q]! >= far / 2) ok = true;
      const better = !q || values[q]! >= best[q - 1]!;
      best[q] = better ? values[q]! : best[q - 1]!;
      at[q] = better ? q : at[q - 1]!;
    }
    if (!ok) return null;
    froms.push(low);
    backs.push(back);
    prev = { from: low, values, best, at };
  }
  let q = prev!.values.indexOf(Math.max(...prev!.values));
  const path: number[] = [];
  for (let d = count - 1; d >= 0; d--) { path[d] = froms[d]! + q; q = backs[d]![q]!; }
  return anchors.map((_, i) => [path[2 * i]!, path[2 * i + 1]!]);
}
