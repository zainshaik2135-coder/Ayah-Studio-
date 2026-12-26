// AI captions off the main thread: clean the sound, Nano listens, find the ayahs, match. The model is too large for our own
// host: it comes once from our public copy on Hugging Face, one fixed version, and stays in this browser. The sound never leaves.
import { clean } from './clean.ts';
import { Level } from './match.ts';
import { Nano, type Ort } from './nano.ts';
import { NanoQuran, type NanoWord } from './nanoMatch.ts';
import { NANO_CACHE, NANO_FILES, NANO_SIZE, NANO_URL } from './nanoFiles.ts';
import type { Range } from './search.ts';

/** heard = what Nano wrote before: then it does not listen again. */
export interface NanoAsk { wave: Float32Array; range: Range | null; heard: NanoWord[] | null }
const base = new URL('finder/', self.location.href).href, tell = (m: object): void => self.postMessage(m);
const say = (progress: number, words: string): void => tell({ progress, words });

async function files(): Promise<Record<string, ArrayBuffer>> {
  const cache = await caches.open(NANO_CACHE), out: Record<string, ArrayBuffer> = {};
  let got = 0;
  for (const [name, size] of Object.entries(NANO_FILES)) {
    const url = NANO_URL + name;
    let r = await cache.match(url);
    if (!r) {
      const net = await fetch(url).catch(() => null);
      if (!net?.ok || !net.body) throw new Error('Nano could not be downloaded. Check that you are online, then try again.');
      const before = got, count = new TransformStream<Uint8Array, Uint8Array>({ transform(c, to) { got += c.length; say((got / NANO_SIZE) * 0.4, 'Downloading Nano, first time only'); to.enqueue(c); } });
      try { await cache.put(url, new Response(net.body.pipeThrough(count))); } catch (e) {
        await cache.delete(url);
        throw new Error((e as Error).name === 'QuotaExceededError' ? 'There is not enough free space on this computer for Nano (494 MB).' : 'The download of Nano stopped. Check that you are online, then try again.');
      }
      got = before;
      r = await cache.match(url);
    }
    const b = await r!.arrayBuffer();
    if (b.byteLength !== size) { await cache.delete(url); throw new Error('A file of Nano did not arrive whole. Try again.'); }
    out[name] = b;
    got += size;
  }
  return out;
}
async function nano(): Promise<Nano> {
  const f = await files(), text = (n: string) => new TextDecoder().decode(f[n]), ort = await (import(base + 'ort.wasm.min.mjs') as Promise<Ort>);
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.numThreads = 1;
  say(0.4, 'Starting Nano');
  const open = async (n: string) => { const s = await ort.InferenceSession.create(new Uint8Array(f[n]!)); delete f[n]; return s; };
  const enc = await open('encoder.onnx'), dec = await open('decoder.onnx');
  return new Nano(ort, enc, dec, { config: text('nano_config.json'), mel: new Float32Array(f['nano_mel.f32']!), vocab: text('nano_vocab.txt'), ctcVocab: text('ctc_vocab.txt'), ctcMerges: text('ctc_merges.txt') });
}
self.onmessage = async (e: MessageEvent<NanoAsk>) => {
  try {
    const { wave, range } = e.data, q = await fetch(new URL('../data/quran-uthmani.json', base));
    if (!q.ok) throw new Error(`The Quran text could not be loaded (${q.status}).`);
    const quran = new NanoQuran(((await q.json()) as { surahs: { ayahs: { text: string }[] }[] }).surahs);
    let { heard } = e.data;
    const model = heard ? null : await nano(), x = clean(wave, p => say(0.42 + p * 0.08, 'Cleaning the sound')), level = new Level(x);
    if (model) say(0.5, 'Listening');
    heard ??= await model!.transcribe(x, level, p => say(0.5 + p * 0.48, 'Listening'));
    say(0.98, 'Matching the words');
    const ranges = range ? [range] : quran.find(heard), words = ranges.length ? quran.recited(heard, ranges, level).filter(w => w.start < wave.length / 16000) : [];
    tell({ recitation: { ok: words.length > 0, ranges, words }, heard });
  } catch (x) {
    const m = x instanceof Error ? x.message : String(x);
    tell({ error: x instanceof RangeError || /memory|allocat|bad_alloc/i.test(m) ? 'This computer does not have enough free memory for Nano. Close other tabs and programs, then try again.' : m });
  }
};
