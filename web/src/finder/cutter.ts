// Cuts the person out of a picture, off the main thread and on this device: MODNet (Apache-2.0) gives how much of every point
// belongs to a person. It was made for colour photos: dark ones often fail.
interface Ort { env: { wasm: { wasmPaths: string; numThreads: number } }; Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown; InferenceSession: { create(b: Uint8Array): Promise<{ run(f: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>> }> } }
export interface Cut { progress?: number; words?: string; /** null = it already has a see-through background. */ picture?: Blob | null; error?: string }
const base = new URL('finder/', self.location.href).href, tell = (m: Cut): void => self.postMessage(m), LONGEST = 2400, SHORT = 512;
/** Close up the model loses plain clothes (white on white) at its full size, and sees the whole person when the picture is small. */
const SMALL = [192, 224, 256, 288, 320];
async function model(): Promise<Uint8Array> {
  const r = await fetch(base + 'modnet.bin');
  if (!r.ok || !r.body) throw new Error(`The cut-out files could not be downloaded (${r.status}).`);
  const total = Number(r.headers.get('content-length')) || 6.6e6, parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  for (const reader = r.body.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; tell({ progress: Math.min(1, got / total) * 0.4, words: 'Downloading, first time only' }); }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
const ready = (async () => {
  const url = base + 'ort.wasm.min.mjs', [ort, bytes] = await Promise.all([import(url) as Promise<Ort>, model()]);
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.numThreads = 1;
  return { ort, session: await ort.InferenceSession.create(bytes) };
})();
ready.catch(() => {});

/** Only the largest shape and what is at least a quarter of it, with their soft edges: no stray bits of the background. */
export function largest(m: Float32Array, w: number, h: number): boolean {
  const of = new Int32Array(w * h), sizes = [0], todo = new Int32Array(w * h);
  for (let s = 0; s < of.length; s++) {
    if (of[s] || m[s]! < 0.5) continue;
    const id = sizes.length;
    let n = 1, size = 0;
    of[s] = id; todo[0] = s;
    while (n) { const p = todo[--n]!, x = p % w; size++; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < of.length && !of[q] && m[q]! >= 0.5) { of[q] = id; todo[n++] = q; } }
    sizes.push(size);
  }
  const most = Math.max(...sizes);
  // the soft edge belongs to the shape it touches: grown from the kept ones, 12 points at most (hair)
  let edge: number[] = [];
  const keep = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) if (of[i] && sizes[of[i]!]! >= most * 0.25) { keep[i] = 1; edge.push(i); }
  for (let step = 0; step < 12 && edge.length; step++) { const next: number[] = []; for (const p of edge) { const x = p % w; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < m.length && !keep[q] && !of[q] && m[q]! > 0.02) { keep[q] = 1; next.push(q); } } edge = next; }
  for (let i = 0; i < m.length; i++) if (!keep[i]) m[i] = 0;
  return most > w * h * 0.02;
}
/** The fine mask, with what most of the small looks call a person added. All of one size. */
export function together(fine: Float32Array, looks: Float32Array[]): Float32Array {
  const at = new Float32Array(looks.length), mid = looks.length >> 1;
  return fine.map((v, i) => { for (let k = 0; k < at.length; k++) at[k] = looks[k]![i]!; at.sort(); return Math.max(v, Math.min(1, Math.max(0, (at[mid]! - 0.3) / 0.5))); });
}
/** A mask at another size, smoothly. */
export function resized(m: Float32Array, w: number, h: number, W: number, H: number): Float32Array {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5)), y0 = Math.floor(v), y1 = Math.min(h - 1, y0 + 1), b = v - y0;
    for (let x = 0; x < W; x++) {
      const u = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5)), x0 = Math.floor(u), x1 = Math.min(w - 1, x0 + 1), a = u - x0;
      out[y * W + x] = (m[y0 * w + x0]! * (1 - a) + m[y0 * w + x1]! * a) * (1 - b) + (m[y1 * w + x0]! * (1 - a) + m[y1 * w + x1]! * a) * b;
    }
  }
  return out;
}
async function cut(picture: ImageBitmap): Promise<Blob | null> {
  const k = Math.min(1, LONGEST / Math.max(picture.width, picture.height)), W = Math.round(picture.width * k), H = Math.round(picture.height * k);
  const out = new OffscreenCanvas(W, H), g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(picture, 0, 0, W, H);
  const look = (short: number) => {
    const f = short / Math.min(W, H), round = (v: number) => Math.max(32, Math.min(short * 3, Math.round((v * f) / 32) * 32)), w = round(W), h = round(H);
    const small = new OffscreenCanvas(w, h), s = small.getContext('2d', { willReadFrequently: true })!;
    s.imageSmoothingQuality = 'high';
    s.drawImage(out, 0, 0, w, h);
    return { w, h, small, s, px: s.getImageData(0, 0, w, h) };
  };
  const { w, h, small, s, px } = look(SHORT), n = w * h;
  let clear = 0;
  for (let i = 0; i < n; i++) if (px.data[i * 4 + 3]! < 128) clear++;
  if (clear > n * 0.01) return null;
  const { ort, session } = await ready;
  tell({ progress: 0.5, words: 'Cutting out the person' });
  await new Promise(r => setTimeout(r, 30));
  const person = async (l: { w: number; h: number; px: ImageData }): Promise<Float32Array> => {
    const n = l.w * l.h, input = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = l.px.data[i * 4 + c]! / 127.5 - 1;
    return Float32Array.from(Object.values(await session.run({ input: new ort.Tensor('float32', input, [1, 3, l.h, l.w]) }))[0]!.data);
  };
  const fine = await person({ w, h, px }), looks: Float32Array[] = [];
  for (const short of SMALL) { tell({ progress: 0.7 + looks.length * 0.05, words: 'Cutting out the person' }); const l = look(short); looks.push(resized(await person(l), l.w, l.h, w, h)); }
  const m = together(fine, looks);
  tell({ progress: 0.95, words: 'Cutting out the person' });
  if (!largest(m, w, h)) throw new Error('No person was found in this picture. It works best with a colour photo where the person is clear to see. A PNG with a see-through background also works.');
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < n; i++) { const a = Math.min(1, Math.max(0, (m[i]! - 0.08) / 0.84)); px.data[i * 4 + 3] = Math.round(a * 255); if (a > 0.05) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); } }
  s.putImageData(px, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(small, 0, 0, W, H);
  const at = (v: number, of: number, to: number) => Math.round((v / of) * to), X = at(x0, w, W), Y = at(y0, h, H), cw = Math.max(1, at(x1, w, W) - X), ch = Math.max(1, at(y1, h, H) - Y), done = new OffscreenCanvas(cw, ch);
  done.getContext('2d')!.drawImage(out, -X, -Y);
  return done.convertToBlob({ type: 'image/png' });
}
self.onmessage = async (e: MessageEvent<ImageBitmap>) => { try { tell({ picture: await cut(e.data) }); } catch (x) { tell({ error: x instanceof Error ? x.message : String(x) }); } };
