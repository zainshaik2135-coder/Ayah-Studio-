// Asks the ayah finder and AI captions about a clip: its sound as 16 kHz mono, heard in a worker on this device (nothing is sent).
import { AudioBufferSink } from 'mediabunny';
import { LONGEST, type Range, type Start } from '../finder/search.ts';
import type { Recitation } from '../finder/recite.ts';
import type { Ask } from '../finder/worker.ts';
import type { NanoAsk } from '../finder/nanoWorker.ts';
import { RATE } from '../finder/hear.ts';
import { openInput } from './library.ts';

/** Windowed-sinc resampling to 16 kHz. The weights repeat after a few samples (one set for 48 kHz, 160 for 44.1 kHz), so they are worked out once. */
export function to16k(x: Float32Array, rate: number): Float32Array {
  if (rate === RATE) return x;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a), phases = RATE / gcd(Math.round(rate), RATE);
  const n = Math.floor((x.length * RATE) / rate), out = new Float32Array(n), cut = Math.min(1, RATE / rate) * 0.95, half = 16 / cut, sets: { from: number; w: Float64Array }[] = [];
  for (let i = 0; i < n; i++) {
    const c = (i * rate) / RATE, whole = Math.floor(c + 1e-9);
    const set = (sets[i % phases] ??= (() => {
      const f = Math.max(0, c - whole), from = Math.ceil(f - half), w = new Float64Array(Math.floor(f + half) - from + 1);
      for (let k = 0; k < w.length; k++) { const d = from + k - f, p = Math.PI * d * cut; w[k] = (p ? Math.sin(p) / p : 1) * (0.5 + 0.5 * Math.cos((Math.PI * d) / half)) * cut; }
      return { from, w };
    })());
    let s = 0;
    for (let k = 0, at = whole + set.from; k < set.w.length; k++, at++) if (at >= 0 && at < x.length) s += x[at]! * set.w[k]!;
    out[i] = s;
  }
  return out;
}
export async function read(blob: Blob, from: number, to: number): Promise<Float32Array> {
  const mono = (b: AudioBuffer) => { const l = b.getChannelData(0); if (b.numberOfChannels < 2) return l; const r = b.getChannelData(1), m = new Float32Array(l.length); for (let i = 0; i < l.length; i++) m[i] = (l[i]! + r[i]!) / 2; return m; };
  const input = openInput(blob);
  try {
    const track = await input.getPrimaryAudioTrack();
    if (track && (await track.canDecode())) {
      let rate = 0, all = new Float32Array(0);
      for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, to)) { // 0 = where players start: the encoder's lead-in before it (115 ms in HE-AAC) does not count
        if (!rate) { rate = buffer.sampleRate; all = new Float32Array(Math.ceil((to - from) * rate)); }
        const at = Math.round((timestamp - from) * rate), m = mono(buffer), skip = Math.max(0, -at);
        if (at < all.length && skip < m.length) all.set(m.subarray(skip, skip + Math.max(0, all.length - Math.max(0, at))), Math.max(0, at));
      }
      return rate ? to16k(all, rate) : all;
    }
    if (!track) return new Float32Array(0);
  } catch { /* the browser's own decoder below */ } finally { input.dispose(); }
  if (blob.size > 200e6) throw new Error('This file is too large for this browser to listen to.');
  const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  return mono(b).slice(Math.floor(from * b.sampleRate), Math.floor(to * b.sampleRate));
}

/** The sound as the Nano checker reads it: the browser's own decoder and 16 kHz conversion, channels averaged. Nano is touchy about hard sound: another conversion can bring other words. null = too long to hold in memory, or not readable that way. */
export async function readForNano(blob: Blob, from: number, to: number): Promise<Float32Array | null> {
  if (blob.size > 200e6) return null;
  const input = openInput(blob);
  try { if ((await input.computeDuration()) > 1200) return null; } catch { return null; } finally { input.dispose(); }
  const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer()).catch(() => null);
  if (!b) return null;
  const all = new Float32Array(b.length);
  for (let c = 0; c < b.numberOfChannels; c++) { const x = b.getChannelData(c); for (let i = 0; i < all.length; i++) all[i] = all[i]! + x[i]! / b.numberOfChannels; }
  return all.slice(Math.round(from * RATE), Math.round(to * RATE));
}

let worker: Worker | null = null;
interface Answer { progress?: number; words?: string; start?: Start; error?: string }
/** The worker's own file did not arrive: the browser then tells nothing at all about why. */
class NotLoaded extends Error {}
/** One question to the worker; cancelling stops it at once. A file that does not arrive is asked for again a few times. */
async function ask(question: Ask, progress: (part: number, words: string) => void, signal: AbortSignal): Promise<Answer> {
  for (let n = 1; ; n++) {
    try { return await askOnce(question, progress, signal); } catch (e) {
      if (!(e instanceof NotLoaded)) throw e;
      if (n === 4) throw new Error((await fetch(new URL('finder.js', document.baseURI), { method: 'HEAD', cache: 'no-store' }).then(r => r.ok, () => false)) ? 'Listening could not start in this browser. Reload the page and try again.' : 'Ayah Studio cannot be reached, so listening could not start. Check that it is still running or that you are online, then try again.');
      await new Promise(r => setTimeout(r, n * 500));
      signal.throwIfAborted();
    }
  }
}
function askOnce(question: Ask, progress: (part: number, words: string) => void, signal: AbortSignal): Promise<Answer> {
  const w = (worker ??= new Worker(new URL('finder.js', document.baseURI), { type: 'module' })), drop = () => { w.terminate(); if (worker === w) worker = null; };
  return new Promise((ok, no) => {
    signal.addEventListener('abort', () => { drop(); no(signal.reason as Error); }, { once: true });
    w.onerror = e => { drop(); no(e.message ? new Error(e.message) : new NotLoaded()); };
    w.onmessage = (e: MessageEvent<Answer>) => {
      const m = e.data;
      if (m.progress !== undefined) progress(m.progress, m.words ?? '');
      if (m.error) { drop(); no(new Error(m.error)); }
      if (m.start) ok(m);
    };
    w.postMessage(question);
  });
}
const NO_SOUND = 'There is no sound to listen to in this part.', silent = (w: Float32Array): boolean => w.length < RATE / 2 || !w.some(v => Math.abs(v) > 0.001);
/** Where the recitation in [from, to) starts; time is in media seconds. ok false = not sure. */
export async function findStart(blob: Blob, from: number, to: number, progress: (part: number) => void, signal: AbortSignal): Promise<Start> {
  const wave = await read(blob, from, Math.min(to, from + LONGEST));
  signal.throwIfAborted();
  if (silent(wave)) throw new Error(NO_SOUND);
  const { start } = await ask({ wave }, progress, signal);
  return { ...start!, time: from + start!.time };
}
/** What Nano wrote last, so choosing other ayahs does not listen again. */
let kept: { key: string; heard: string } | null = null;
/** Long sound in pieces: never all of it in memory at its own rate. */
async function inPieces(blob: Blob, from: number, to: number, progress: (part: number, words: string) => void, signal: AbortSignal): Promise<Float32Array> {
  const PIECE = 300, parts: Float32Array[] = [];
  for (let t = from; t < to - 0.01; t += PIECE) { progress(0, 'Reading the sound'); parts.push(await read(blob, t, Math.min(to, t + PIECE))); signal.throwIfAborted(); }
  const wave = new Float32Array(Math.floor((to - from) * RATE));
  parts.forEach((p, i) => { const at = i * PIECE * RATE; wave.set(p.subarray(0, wave.length - at), at); });
  return wave;
}
/** Every recited word of [from, to) in media seconds, heard by Nano. range null = the ayahs are found by themselves. Its worker ends with the answer: it holds more than 1 GB. */
export async function listenWords(key: string, blob: Blob, from: number, to: number, range: Range | null, progress: (part: number, words: string) => void, signal: AbortSignal): Promise<Recitation> {
  progress(0, 'Reading the sound');
  let wave = await readForNano(blob, from, to);
  signal.throwIfAborted();
  if (!wave) wave = await inPieces(blob, from, to, progress, signal);
  if (silent(wave)) throw new Error(NO_SOUND);
  key = [key, from, to].join();
  const question: NanoAsk = { wave, range, heard: kept?.key === key ? kept.heard : null, fast: ((navigator as { deviceMemory?: number }).deviceMemory ?? 0) >= 16 }, w = new Worker(new URL('nano.js', document.baseURI), { type: 'module' });
  worker?.terminate(); // the ayah finder's memory is needed now; it starts again when asked
  worker = null;
  try {
    const { recitation: r, heard } = await new Promise<{ recitation: Recitation; heard: string }>((ok, no) => {
      signal.addEventListener('abort', () => no(signal.reason as Error), { once: true });
      w.onerror = e => no(new Error(e.message || 'Listening could not start. Check that you are online, reload the page and try again.'));
      w.onmessage = (e: MessageEvent<{ progress?: number; words?: string; error?: string; recitation?: Recitation; heard?: string }>) => {
        const m = e.data;
        if (m.progress !== undefined) progress(m.progress, m.words ?? '');
        if (m.error) no(new Error(m.error));
        if (m.recitation) ok({ recitation: m.recitation, heard: m.heard! });
      };
      w.postMessage(question, [wave.buffer]);
    });
    kept = { key, heard };
    return { ...r, words: r.words.map(x => ({ ...x, start: x.start + from, end: Math.min(to, x.end + from) })), left: (r.left ?? []).map(x => ({ ...x, start: x.start + from, end: x.end + from })) };
  } finally { w.terminate(); }
}
