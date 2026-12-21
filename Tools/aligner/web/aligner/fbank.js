// 80-bin Kaldi log-mel filterbank: port of qalign/fbank.py (the recipe quran-asr-tiny was trained on).
// 25 ms povey window, 10 ms shift, DC removal, pre-emphasis 0.97, 512-point FFT power spectrum,
// mel 20..7600 Hz, log floored at float32 eps, no dither, edges reflected.

export const SAMPLE_RATE = 16000;
export const NUM_BINS = 80;
const SHIFT = 160, LENGTH = 400, FFT = 512, HALF = FFT / 2;
const EPS = 1.1920928955078125e-7;

const mel = f => 1127 * Math.log(1 + f / 700);

// Sparse mel banks: for each bin, the first FFT index and its weights.
const BANKS = (() => {
  const width = SAMPLE_RATE / FFT, lo = mel(20), hi = mel(SAMPLE_RATE / 2 - 400);
  const delta = (hi - lo) / (NUM_BINS + 1);
  const banks = [];
  for (let b = 0; b < NUM_BINS; b++) {
    const left = lo + b * delta, center = lo + (b + 1) * delta, right = lo + (b + 2) * delta;
    let start = -1; const w = [];
    for (let i = 0; i < HALF; i++) {
      const m = mel(width * i);
      if (left < m && m < right) {
        if (start < 0) start = i;
        w.push(m <= center ? (m - left) / (center - left) : (right - m) / (right - center));
      }
    }
    banks.push({ start, w: Float32Array.from(w) });
  }
  return banks;
})();

const WINDOW = (() => {
  const w = new Float64Array(LENGTH);
  for (let i = 0; i < LENGTH; i++) w[i] = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (LENGTH - 1)), 0.85);
  return w;
})();

// Radix-2 FFT tables for N = 512.
const BITREV = (() => {
  const r = new Uint16Array(FFT), bits = Math.log2(FFT);
  for (let i = 0; i < FFT; i++) { let x = i, y = 0; for (let b = 0; b < bits; b++) { y = (y << 1) | (x & 1); x >>= 1; } r[i] = y; }
  return r;
})();
const COS = new Float64Array(HALF), SIN = new Float64Array(HALF);
for (let i = 0; i < HALF; i++) { COS[i] = Math.cos((2 * Math.PI * i) / FFT); SIN[i] = -Math.sin((2 * Math.PI * i) / FFT); }

function fftPower(re, im, power) {
  for (let i = 0; i < FFT; i++) { const j = BITREV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1, step = FFT / size;
    for (let s = 0; s < FFT; s += size) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * step], sn = SIN[k * step], a = s + k, b = a + half;
        const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  for (let i = 0; i < HALF; i++) power[i] = re[i] * re[i] + im[i] * im[i];
}

export const numFrames = n => Math.floor((n + SHIFT / 2) / SHIFT);

/** wave: Float32Array mono 16 kHz in [-1, 1] -> Float32Array [frames * 80]. */
export function fbank(wave) {
  const n = wave.length, t = numFrames(n);
  const out = new Float32Array(t * NUM_BINS);
  const frame = new Float64Array(LENGTH), re = new Float64Array(FFT), im = new Float64Array(FFT), power = new Float64Array(HALF);
  for (let f = 0; f < t; f++) {
    const base = f * SHIFT + SHIFT / 2 - LENGTH / 2;
    let mean = 0;
    for (let i = 0; i < LENGTH; i++) {
      let idx = base + i;
      if (idx < 0) idx = -idx - 1;
      if (idx >= n) idx = 2 * n - 1 - idx;
      idx = Math.min(n - 1, Math.max(0, idx));
      frame[i] = wave[idx];
      mean += frame[i];
    }
    mean /= LENGTH;
    let prev = frame[0] - mean;
    re[0] = prev * (1 - 0.97) * WINDOW[0];
    for (let i = 1; i < LENGTH; i++) {
      const cur = frame[i] - mean;
      re[i] = (cur - 0.97 * prev) * WINDOW[i];
      prev = cur;
    }
    re.fill(0, LENGTH); im.fill(0);
    fftPower(re, im, power);
    for (let b = 0; b < NUM_BINS; b++) {
      const { start, w } = BANKS[b];
      let s = 0;
      for (let k = 0; k < w.length; k++) s += power[start + k] * w[k];
      out[f * NUM_BINS + b] = Math.log(Math.max(s, EPS));
    }
  }
  return out;
}
