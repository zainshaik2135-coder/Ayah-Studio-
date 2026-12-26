// The ayah finder off the main thread, so the screen never freezes. Loads its files once, on first use.
import { Finder } from './search.ts';
import type { Model } from './hear.ts';

export type Ask = { wave: Float32Array };
interface Ort { env: { wasm: { wasmPaths: string; numThreads: number } }; Tensor: new (type: string, data: Float32Array | BigInt64Array, dims: number[]) => unknown; InferenceSession: { create(b: Uint8Array): Promise<{ run(f: Record<string, unknown>): Promise<Record<string, { data: Float32Array; dims: readonly number[] }>> }> } }
const base = new URL('finder/', self.location.href).href;
const tell = (m: object): void => self.postMessage(m);
async function bytes(name: string, told?: (part: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(new URL(name, base));
  if (!r.ok || !r.body) throw new Error(`The listening files could not be downloaded (${r.status}).`);
  const total = Number(r.headers.get('content-length')) || 23.2e6, parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  for (const reader = r.body.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; told?.(Math.min(1, got / total)); }
  return new Blob(parts).arrayBuffer();
}
const ready = (async () => {
  const url = base + 'ort.wasm.min.mjs', [ort, model, ref, phonemes] = await Promise.all([import(url) as Promise<Ort>, bytes('tajweed-v2.bin', p => tell({ progress: p * 0.5, words: 'Downloading, first time only' })), bytes('quran.bin'), fetch(base + 'phonemes.json').then(r => r.json() as Promise<string[]>)]);
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(new Uint8Array(model));
  const run: Model = async (mel, frames) => {
    const o = Object.values(await session.run({ mel: new ort.Tensor('float32', mel, [1, 80, frames]), riwaya: new ort.Tensor('int64', new BigInt64Array(1), [1]) }))[0]!;
    return { data: o.data, width: o.dims[2]! };
  };
  return { finder: new Finder(ref), run, phonemes };
})();
ready.catch(() => {});
self.onmessage = async (e: MessageEvent<Ask>) => {
  try {
    const x = await ready;
    tell({ start: await x.finder.find(e.data.wave, x.run, x.phonemes, p => tell({ progress: 0.5 + p / 2 })) });
  } catch (x) { tell({ error: x instanceof Error ? x.message : String(x) }); }
};
