// AI captions off the main thread. The model is too large for our own host: it comes once from our public copy on Hugging
// Face, fixed versions, and stays in this browser. The sound never leaves.
import { AUZU, BISMILLAH } from '../model/document.ts';
import { hear, judge, letterFile, unpack, type Ort, type Session } from './nanoEngine.ts';
import { NANO_CACHE, NANO_FILES, NANO_SIZE } from './nanoFiles.ts';
import type { Recited } from './recite.ts';
import type { Range } from './search.ts';

/** heard = what Nano wrote before: then it does not listen to everything again. fast = unpack the decoder (much memory). */
export interface NanoAsk { wave: Float32Array; range: Range | null; heard: string | null; fast: boolean }
const base = new URL('finder/', self.location.href).href, tell = (m: object): void => self.postMessage(m);
const say = (progress: number, words: string): void => tell({ progress, words });

/** Everything on this computer; only what is missing is downloaded. */
async function fetchAll(cache: Cache): Promise<void> {
  let got = 0;
  for (const { url, size } of Object.values(NANO_FILES)) {
    if (!(await cache.match(url))) {
      const net = await fetch(url).catch(() => null);
      if (!net?.ok || !net.body) throw new Error('Nano could not be downloaded. Check that you are online, then try again.');
      let part = 0;
      const from = got, count = new TransformStream<Uint8Array, Uint8Array>({ transform(c, to) { part += c.length; say(((from + part) / NANO_SIZE) * 0.4, 'Downloading Nano, first time only'); to.enqueue(c); } });
      try { await cache.put(url, new Response(net.body.pipeThrough(count))); } catch (e) {
        await cache.delete(url);
        throw new Error((e as Error).name === 'QuotaExceededError' ? `There is not enough free space on this computer for Nano (${Math.round(NANO_SIZE / 1e6)} MB).` : 'The download of Nano stopped. Check that you are online, then try again.');
      }
      if (part !== size) { await cache.delete(url); throw new Error('A file of Nano did not arrive whole. Try again.'); }
    }
    got += size;
  }
}
const STAGES: Record<string, [string, number, number]> = { 'Cleaning audio': ['Cleaning the sound', 0.42, 0.48], 'Listening (Nano)': ['Listening', 0.48, 0.88], Matching: ['Matching the words', 0.88, 0.9], 'MFA letters + madd': ['Timing the words', 0.9, 1] };
self.onmessage = async (e: MessageEvent<NanoAsk>) => {
  try {
    const { wave, range, heard, fast } = e.data, cache = await caches.open(NANO_CACHE), local = async (n: string) => { const r = await fetch(new URL(n, base)); if (!r.ok) throw new Error(`The listening files could not be downloaded (${r.status}).`); return new Uint8Array(await r.arrayBuffer()); };
    await fetchAll(cache);
    const kept = async (n: string) => { const r = await cache.match(NANO_FILES[n]!.url); if (!r) throw new Error('The files of Nano are gone from this browser. Try again.'); return new Uint8Array(await r.arrayBuffer()); };
    say(0.4, 'Starting Nano');
    const files: Record<string, Uint8Array> = {}, small = Object.keys(NANO_FILES).filter(n => !n.endsWith('.onnx'));
    await Promise.all([...small.map(async n => { files[n] = await kept(n); }), local('../data/quran-uthmani.json').then(b => { files['assets/quran-uthmani.json'] = b; files['assets/v3_ref.bin'] = letterFile(JSON.parse(new TextDecoder().decode(b))); }), local('quran-plain.txt').then(b => { files['assets/quran-plain.txt'] = b; })]);
    files['assets/tokens.txt'] = new TextEncoder().encode('- 0\n');
    const ort = (await import(base + 'ort.wasm.min.mjs')) as Ort;
    ort.env.wasm.wasmPaths = base;
    ort.env.wasm.numThreads = 1;
    const open = async (n: 'encoder.onnx' | 'decoder.onnx'): Promise<Session> => {
      if (n === 'decoder.onnx' && fast) {
        try {
          const [graph, recipe] = await Promise.all([local('decoder-graph.bin'), local('decoder-recipe.json')]);
          return await ort.InferenceSession.create(graph, { externalData: [{ path: 'weights', data: unpack(await kept(n), JSON.parse(new TextDecoder().decode(recipe))) }] });
        } catch { /* not enough memory: the slower way, same words */ }
      }
      return ort.InferenceSession.create(await kept(n));
    };
    const { result, heard: wrote } = await hear(ort, files, open, wave, { heard, range }, (stage, part) => { const s = STAGES[stage]; if (s) say(s[1] + part * (s[2] - s[1]), s[0]); });
    const length = wave.length / 16000, { why, left } = judge(result), words = result.words.flatMap((w, i): Recited[] => {
      if (w.start >= length) return [];
      const long = Math.max(0.001, w.end - w.start), letters = w.letters.map((x, k) => (k % 2 ? Math.round(Math.min(1, Math.max(0, (x - w.start) / long)) * 1000) / 1000 : x)), reasons = why[i]!, madds = w.madds.map((m): [number, number] => [m.golden, m.harakat]);
      return [{ book: w.ayah > 0 ? w.surah : w.ayah < 0 ? AUZU : BISMILLAH, ayah: Math.max(0, w.ayah), word: w.word - 1, start: w.start, end: w.end, doubt: reasons.length > 0, letters, ...(reasons.length || madds.length ? { note: { ...(reasons.length ? { why: reasons } : {}), ...(madds.length ? { madds } : {}) } } : {}) }];
    });
    tell({ recitation: { ok: words.length > 0, ranges: result.ranges, words, left: left.map(n => ({ text: n.w, start: n.start, end: n.end })), again: result.again, wrote: result.nanoWords.map(n => n.w).join(' ') }, heard: wrote });
  } catch (x) {
    const m = x instanceof Error ? x.message : String(x);
    tell({ error: x instanceof RangeError || /memory|allocat|bad_alloc/i.test(m) ? 'This computer does not have enough free memory for Nano. Close other tabs and programs, then try again.' : m });
  }
};
