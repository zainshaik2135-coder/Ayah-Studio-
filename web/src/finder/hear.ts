// What Tajweed-v2 hears: Whisper's log-mel, one call per piece of at most 28 s, greedy CTC. Port of Tools/aligner/v3/
// tajweed_v2.py and run_v3.pauses (keep in step).
export const RATE = 16000;
const FFT = 400, HOP = 160, MELS = 80, BINS = 201, LEAD = 6400, FRAME = 0.02, MAX_CALL = 28, PAD = 0.25;
/** t, e = start and end in seconds. */
export interface Sound { s: string; t: number; e: number }
/** mel [80, frames] -> log-probabilities [frames / 2, symbols + 1] */
export type Model = (mel: Float32Array, frames: number) => Promise<{ data: Float32Array; width: number }>;

const filters = ((): Float32Array[] => { // Slaney filterbank, as librosa and Whisper
  const hz = Array.from({ length: MELS + 2 }, (_, i) => { const m = (45.245640471924965 * i) / (MELS + 1); return m >= 15 ? 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)) : (200 / 3) * m; });
  return Array.from({ length: MELS }, (_, i) => Float32Array.from({ length: BINS }, (_, b) => {
    const f = (b * RATE) / FFT, lo = hz[i]!, mid = hz[i + 1]!, hi = hz[i + 2]!;
    return Math.max(0, Math.min((f - lo) / (mid - lo), (hi - f) / (hi - mid))) * (2 / (hi - lo));
  }));
})();
const window_ = Float64Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT));
const cos = Float64Array.from({ length: FFT }, (_, i) => Math.cos((2 * Math.PI * i) / FFT)), sin = Float64Array.from({ length: FFT }, (_, i) => Math.sin((2 * Math.PI * i) / FFT));

export function logMel(x: Float32Array): { mel: Float32Array; frames: number } {
  const half = FFT / 2, n = x.length, all = Math.floor(n / HOP), frames = Math.min(3000, all & ~1), out = new Float32Array(MELS * all), w = new Float64Array(FFT), even = new Float64Array(half + 1), odd = new Float64Array(half + 1);
  const power = new Float64Array(BINS), at = (i: number) => x[i < 0 ? -i : i >= n ? 2 * n - 2 - i : i] ?? 0;
  let top = -Infinity;
  for (let f = 0; f < all; f++) {
    for (let i = 0; i < FFT; i++) w[i] = at(f * HOP + i - half) * window_[i]!;
    for (let i = 1; i < half; i++) { even[i] = w[i]! + w[FFT - i]!; odd[i] = w[i]! - w[FFT - i]!; } // real input: half the work
    even[0] = w[0]!; even[half] = w[half]!;
    for (let k = 0; k < BINS; k++) {
      let re = even[0]! + (k & 1 ? -even[half]! : even[half]!), im = 0;
      for (let i = 1, p = k; i < half; i++) { re += even[i]! * cos[p]!; im += odd[i]! * sin[p]!; p += k; if (p >= FFT) p -= FFT; }
      power[k] = re * re + im * im;
    }
    for (let m = 0; m < MELS; m++) {
      const row = filters[m]!;
      let v = 0;
      for (let k = 0; k < BINS; k++) if (row[k]) v += row[k]! * power[k]!;
      v = Math.log10(Math.max(v, 1e-10));
      out[m * all + f] = v;
      if (v > top) top = v;
    }
  }
  const mel = new Float32Array(MELS * frames);
  for (let m = 0; m < MELS; m++) for (let f = 0; f < frames; f++) mel[m * frames + f] = (Math.max(out[m * all + f]!, top - 8) + 4) / 4;
  return { mel, frames };
}

/** Pieces cut at the reciter's pauses, none longer than 14 s. */
export function pauses(wave: Float32Array): [number, number][] {
  const hop = 320, n = Math.floor(wave.length / hop), end = wave.length / RATE;
  if (!n) return [[0, end]];
  const db = Array.from({ length: n }, (_, i) => { let s = 0; for (let k = i * hop; k < (i + 1) * hop; k++) s += wave[k]! ** 2; return 10 * Math.log10(s / hop + 1e-12); });
  const sorted = [...db].sort((a, b) => a - b), q = 0.9 * (n - 1), lo = Math.floor(q), loud = sorted[lo]! + (sorted[Math.min(n - 1, lo + 1)]! - sorted[lo]!) * (q - lo), edges = [0];
  for (let k = 0; k < n;) {
    if (db[k]! >= loud - 22) { k++; continue; }
    let j = k;
    while (j < n && db[j]! < loud - 22) j++;
    if (j - k >= 15 && k > 0 && j < n) edges.push(((k + j) / 2) * 0.02);
    k = j;
  }
  edges.push(end);
  const out: [number, number][] = [], cut = (x: number, y: number): void => {
    if (y - x <= 14) { out.push([x, y]); return; }
    const a = Math.floor((x + 2) / 0.02), b = Math.floor((y - 2) / 0.02);
    let best = Infinity, c = a;
    for (let i = a; i < b; i++) { let s = 0; for (let k = Math.max(a, i - 5); k <= Math.min(b - 1, i + 4); k++) s += db[k] ?? 0; if (s < best) { best = s; c = i; } }
    cut(x, c * 0.02);
    cut(c * 0.02, y);
  };
  for (let i = 0; i + 1 < edges.length; i++) cut(edges[i]!, edges[i + 1]!);
  return out;
}

export async function sounds(wave: Float32Array, model: Model, phonemes: readonly string[], progress: (part: number) => void = () => {}): Promise<Sound[]> {
  const end = wave.length / RATE, out: Sound[] = [];
  const spans = end <= MAX_CALL ? [[0, end, 0, end] as const] : pauses(wave).map(([a, b]) => [Math.max(0, a - PAD), Math.min(end, b + PAD), a, b] as const);
  for (const [i, [x0, x1, from, to]] of spans.entries()) {
    progress(i / spans.length);
    const part = wave.subarray(Math.floor(x0 * RATE), Math.floor(x1 * RATE)), x = new Float32Array(part.length + LEAD * 2);
    x.set(part, LEAD); // the training clips start and end with silence
    const { mel, frames } = logMel(x), { data, width } = await model(mel, frames), skip = 20, n = Math.min(Math.floor(part.length / RATE / FRAME), data.length / width - skip);
    let prev = 0;
    for (let f = 0; f < n; f++) {
      const at = (f + skip) * width, t = x0 + f * FRAME;
      let k = 0;
      for (let i = 1; i < width; i++) if (data[at + i]! > data[at + k]!) k = i;
      if (k && t >= from && t < to) { if (k !== prev) out.push({ s: phonemes[k - 1]!, t, e: t + FRAME }); else if (out.length) out[out.length - 1]!.e = t + FRAME; }
      prev = k;
    }
  }
  return out;
}
