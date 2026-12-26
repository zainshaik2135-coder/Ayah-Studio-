// Nano's whole chain (clean, listen, find the ayahs, match, letter timing) = the phone app's own Kotlin, compiled to
// generated/nanoChain.js (Tools/nano-checker/web/site.sh; rerun after ANY aligner change). Here: only what it stands on, its
// files and ONNX Runtime. Runs in the worker, and in Node for tests/nano.check.mjs.
import { main } from '../generated/nanoChain.js';
import type { Range } from './search.ts';

export interface Session { run(f: Record<string, unknown>): Promise<Record<string, unknown>> }
export interface Ort { env: { wasm: { wasmPaths: string; numThreads: number; wasmBinary?: ArrayBuffer } }; Tensor: new (type: string, data: unknown, dims: number[]) => unknown; InferenceSession: { create(b: Uint8Array, o?: object): Promise<Session> } }
/** One word of the captions. ayah 0 = the Bismillah, -1 = A'udhu; words count from 1. */
export interface NanoOut { surah: number; ayah: number; word: number; text: string; start: number; end: number; estimated: boolean; madds: { golden: number; harakat: number }[]; /** Per letter: how many characters, when it starts (s). */ letters: number[] }
export interface NanoResult { words: NanoOut[]; ranges: Range[]; again: boolean; nanoWords: { w: string; start: number; end: number }[] }
interface Recipe { source: number; size: number; parts: { to: number; bytes: number; copy?: number; K: number; N: number; q: number; scale: number; zero?: number }[] }
type Page = { nanoFile: (n: string) => Uint8Array; nanoSay: (l: string) => void; nanoAsk: (k: string) => string | null; nanoKeep: (s: string) => void; ortTensor: (t: string, d: unknown, s: ArrayLike<number>) => unknown; ortRun: (n: string, f: Record<string, unknown>) => Promise<unknown>; nanoHear: (pcm: Uint8Array, ok: (json: string) => void, bad: (why: string) => void) => void };
const page = globalThis as unknown as Page;

/** Quran.kt wants every word's letter groups beside the text (v3_ref.bin): counted from our own text, with NO sound units. */
export function letterFile(quran: { surahs: { number: number; ayahs: { ayah: number; text: string }[] }[] }): Uint8Array {
  const out = [0x41, 0x59, 0x56, 0x34], u16 = (n: number) => out.push(n & 255, n >> 8);
  u16(quran.surahs.reduce((n, s) => n + s.ayahs.length, 0));
  for (const s of quran.surahs) for (const a of s.ayahs) {
    const words = a.text.split(/\s+/).filter(Boolean);
    out.push(s.number);
    u16(a.ayah);
    u16(words.length);
    for (const w of words) { const at = [...w].flatMap((c, i) => (!i || /[\p{Lo}\p{So}]/u.test(c) ? [i] : [])); out.push(at.length, ...at.map((x, i) => (at[i + 1] ?? w.length) - x)); }
    u16(0);
  }
  return new Uint8Array(out);
}
/** The decoder's 4-bit weights as plain numbers, once: ONNX Runtime Web unpacks them again for every token (~5 times slower), but this needs ~1.4 GB more. */
export function unpack(src: Uint8Array, r: Recipe): Uint8Array {
  if (src.length !== r.source) throw new Error('The files of Nano do not fit together.');
  const out = new Uint8Array(r.size), v = new DataView(src.buffer, src.byteOffset);
  for (const p of r.parts) {
    if (p.copy !== undefined) { out.set(src.subarray(p.copy, p.copy + p.bytes), p.to); continue; }
    const { K, N } = p, w = new Float32Array(out.buffer, p.to, K * N), B = K / 32, row = new Float32Array(K);
    for (let n = 0; n < N; n++) {
      for (let b = 0; b < B; b++) {
        const s = v.getFloat32(p.scale + (n * B + b) * 4, true), z = p.zero === undefined ? 8 : (src[p.zero + n * Math.ceil(B / 2) + (b >> 1)]! >> (b & 1 ? 4 : 0)) & 15, q = p.q + (n * B + b) * 16;
        for (let i = 0; i < 16; i++) { const x = src[q + i]!; row[b * 32 + i * 2] = ((x & 15) - z) * s; row[b * 32 + i * 2 + 1] = ((x >> 4) - z) * s; }
      }
      for (let k = 0, o = n; k < K; k++, o += N) w[o] = row[k]!;
    }
  }
  return out;
}
let started = false;
/** open = the model's two halves, asked for only when Nano has to listen. files: nano/, mfa/ and assets/ as Main.java names them. */
export function hear(ort: Ort, files: Record<string, Uint8Array>, open: (name: 'encoder.onnx' | 'decoder.onnx') => Promise<Session>, wave: Float32Array, o: { heard: string | null; range: Range | null }, say: (stage: string, part: number) => void): Promise<{ result: NanoResult; heard: string }> {
  const sessions = new Map<string, Promise<Session>>();
  let heard = o.heard ?? '', runs = 0, shown = 0, listening = false;
  const LISTEN = 'Listening (Nano)', usual = (wave.length / 16000) * 3 + 1; // about 3 word pieces a second of sound: the chain itself tells only of whole 35 s
  page.nanoFile = n => { const f = files[n]; if (!f) throw new Error('Missing: ' + n); return f; };
  page.nanoSay = l => { const k = l.lastIndexOf('|'); if (!l.startsWith('P ') || k < 0) return; const stage = l.slice(2, k); listening = stage === LISTEN; if (listening) shown = Math.max(shown, Number(l.slice(k + 1))); say(stage, listening ? shown : Number(l.slice(k + 1))); };
  page.nanoAsk = k => (k === 'heard' ? o.heard : o.range && `${o.range.surah}\t${o.range.from}\t${o.range.to}`);
  page.nanoKeep = s => { heard = s; };
  page.ortTensor = (t, d, s) => new ort.Tensor(t, d, Array.from(s));
  page.ortRun = (n, f) => { if (listening && n === 'decoder.onnx' && !(++runs % 4)) { shown = Math.max(shown, Math.min(0.95, runs / usual)); say(LISTEN, shown); } let s = sessions.get(n); if (!s) { s = open(n as 'encoder.onnx'); sessions.set(n, s); } return s.then(x => x.run(f)); };
  if (!started) { main([]); started = true; }
  return new Promise((ok, no) => page.nanoHear(new Uint8Array(wave.buffer, wave.byteOffset, wave.byteLength), json => ok({ result: JSON.parse(json) as NanoResult, heard }), why => no(new Error(why))));
}

// ---- what is worth a look, from Nano's own output (Tools/nano-checker/linux/run.py doubts)
const FOLD: Record<string, string> = { ى: 'ي', ؤ: 'و', ئ: 'ي', ة: 'ه' };
const plain = (s: string): string => s.replace(/[^\p{Lo}]/gu, '').replace(/[ٱأإآءا]/g, '').replace(/[ىؤئة]/g, c => FOLD[c]!) || 'ا';
function alike(a: string, b: string): number { // difflib's ratio
  const same = (a0: number, a1: number, b0: number, b1: number): number => {
    let n = 0, x = 0, y = 0;
    for (let i = a0; i < a1; i++) for (let j = b0; j < b1; j++) { let k = 0; while (i + k < a1 && j + k < b1 && a[i + k] === b[j + k]) k++; if (k > n) { n = k; x = i; y = j; } }
    return n ? n + same(a0, x, b0, y) + same(x + n, a1, y + n, b1) : 0;
  };
  return (2 * same(0, a.length, 0, b.length)) / (a.length + b.length);
}
/** Per word why it is worth a look (heard:<what Nano wrote there>, silent, guessed, short, stretch), and the words Nano wrote that no caption holds. */
export function judge(r: NanoResult): { why: string[][]; left: NanoResult['nanoWords'] } {
  const nano = r.nanoWords, letters = nano.map(n => plain(n.w)), used = new Set<number>();
  const why = r.words.map(w => {
    const out: string[] = [], text = plain(w.text), near = nano.flatMap((n, k) => (n.start < w.end + 0.25 && n.end > w.start - 0.25 ? [k] : []));
    if (near.length) {
      let best = near[0]!, s = -1;
      for (const k of near) { const x = alike(text, letters[k]!); if (x > s) { s = x; best = k; } }
      if (s >= 0.5) used.add(best);
      if (Math.max(s, alike(text, plain(near.map(k => nano[k]!.w).join('')))) < 0.6) out.push('heard:' + nano[best]!.w);
    } else out.push('silent');
    if (w.estimated) out.push('guessed');
    if (w.end - w.start < 0.12) out.push('short');
    if (w.madds.some(m => (m.golden >= 4 && m.harakat < m.golden * 0.3) || m.harakat > Math.max(8, m.golden * 2))) out.push('stretch');
    return out;
  });
  return { why, left: nano.filter((n, k) => !used.has(k) && !r.words.some(w => w.start < n.end - 0.05 && w.end > n.start + 0.05)) };
}
