// @ts-nocheck -- number crunching copied from Tools/aligner/web/aligner/clean.js (keep in step): indexes are always in range.
// Audio clean-up before the model hears it: echo and room reverb out (WPE), voice up. Time never shifts; the user still
// hears the original.
const TARGET_DB = -16.0, MAX_GAIN_DB = 30.0, KNEE = 0.9;

function percentile(sorted: Float64Array, q: number): number {  // numpy default (linear)
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Loud-speech level: 90th percentile of 10 ms frame RMS, in dBFS. */
function levelDb(wave: Float32Array): number {
  const n = Math.floor(wave.length / 160);
  if (n === 0) return -120;
  const db = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let i = f * 160; i < f * 160 + 160; i++) s += wave[i] * wave[i];
    db[f] = 10 * Math.log10(s / 160 + 1e-12);
  }
  db.sort();
  return percentile(db, 0.9);
}

/** Gain to TARGET_DB (capped at +MAX_GAIN_DB), soft-limit peaks above KNEE (never hard clip). */
function normalizeLevel(wave: Float32Array): Float32Array {
  const gain = Math.min(MAX_GAIN_DB, TARGET_DB - levelDb(wave)), g = Math.pow(10, gain / 20);
  const out = new Float32Array(wave.length);
  for (let i = 0; i < wave.length; i++) {
    const v = wave[i] * g, a = Math.abs(v);
    out[i] = a > KNEE ? Math.sign(v) * (KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE))) : v;
  }
  return out;
}

// ---- radix-2 complex FFT (in place) ----
function makeFft(n: number): (re: Float64Array, im: Float64Array, inverse: boolean) => void {
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  return (re, im, inverse) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    const sg = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let s = 0; s < n; s += size) for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = sg * sin[k * step], a = s + k, b = a + half;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  };
}

/** Solve A g = b (complex, K x K, partial pivoting). A, b as separate re/im Float64Arrays; overwritten. */
function solve(Ar: Float64Array, Ai: Float64Array, br: Float64Array, bi: Float64Array, K: number): void {
  for (let c = 0; c < K; c++) {
    let p = c, best = -1;
    for (let r = c; r < K; r++) { const m = Ar[r * K + c] ** 2 + Ai[r * K + c] ** 2; if (m > best) { best = m; p = r; } }
    if (p !== c) {
      for (let j = 0; j < K; j++) {
        let t = Ar[c * K + j]; Ar[c * K + j] = Ar[p * K + j]; Ar[p * K + j] = t;
        t = Ai[c * K + j]; Ai[c * K + j] = Ai[p * K + j]; Ai[p * K + j] = t;
      }
      let t = br[c]; br[c] = br[p]; br[p] = t; t = bi[c]; bi[c] = bi[p]; bi[p] = t;
    }
    const pr = Ar[c * K + c], pi = Ai[c * K + c], d = pr * pr + pi * pi || 1e-300;
    for (let r = c + 1; r < K; r++) {
      const xr = Ar[r * K + c], xi = Ai[r * K + c];
      const fr = (xr * pr + xi * pi) / d, fi = (xi * pr - xr * pi) / d;  // f = A[r][c] / A[c][c]
      for (let j = c; j < K; j++) {
        const ar = Ar[c * K + j], ai = Ai[c * K + j];
        Ar[r * K + j] -= fr * ar - fi * ai; Ai[r * K + j] -= fr * ai + fi * ar;
      }
      br[r] -= fr * br[c] - fi * bi[c]; bi[r] -= fr * bi[c] + fi * br[c];
    }
  }
  for (let r = K - 1; r >= 0; r--) {
    let sr = br[r], si = bi[r];
    for (let j = r + 1; j < K; j++) { const ar = Ar[r * K + j], ai = Ai[r * K + j]; sr -= ar * br[j] - ai * bi[j]; si -= ar * bi[j] + ai * br[j]; }
    const pr = Ar[r * K + r], pi = Ai[r * K + r], d = pr * pr + pi * pi || 1e-300;
    br[r] = (sr * pr + si * pi) / d; bi[r] = (si * pr - sr * pi) / d;
  }
}

/** Single-channel WPE dereverberation (same maths as qalign/clean.py dereverb). onProgress(fraction). */
function dereverb(wave: Float32Array, onProgress: (part: number) => void, taps = 10, delay = 3, iters = 3, nfft = 512, hop = 128): Float32Array {
  const n = wave.length;
  if (n < nfft * 4) return wave;
  const F = nfft / 2 + 1, padLen = n + 2 * nfft, T = Math.floor((padLen - nfft) / hop) + 1;
  const win = new Float64Array(nfft);
  for (let i = 0; i < nfft; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / nfft);
  const at = (i: number): number => (i < nfft || i >= nfft + n ? 0 : wave[i - nfft]);
  const fft = makeFft(nfft), re = new Float64Array(nfft), im = new Float64Array(nfft);
  const Yr = new Float32Array(F * T), Yi = new Float32Array(F * T);   // [F][T]
  for (let t = 0; t < T; t++) {
    for (let i = 0; i < nfft; i++) { re[i] = at(t * hop + i) * win[i]; im[i] = 0; }
    fft(re, im, false);
    for (let f = 0; f < F; f++) { Yr[f * T + t] = re[f]; Yi[f * T + t] = im[f]; }
  }
  const K = taps, yr = new Float64Array(T), yi = new Float64Array(T), xr = new Float64Array(T), xi = new Float64Array(T);
  const lam = new Float64Array(T), Rr = new Float64Array(K * K), Ri = new Float64Array(K * K), rr = new Float64Array(K), ri = new Float64Array(K);
  for (let f = 0; f < F; f++) {
    for (let t = 0; t < T; t++) { yr[t] = xr[t] = Yr[f * T + t]; yi[t] = xi[t] = Yi[f * T + t]; }
    for (let it = 0; it < iters; it++) {
      let mean = 0;
      for (let t = 0; t < T; t++) { lam[t] = xr[t] * xr[t] + xi[t] * xi[t]; mean += lam[t]; }
      const floor = 1e-4 * mean / T + 1e-12;
      for (let t = 0; t < T; t++) if (lam[t] < floor) lam[t] = floor;
      Rr.fill(0); Ri.fill(0); rr.fill(0); ri.fill(0);
      // R[k][j] = sum conj(p_k) p_j / lam, r[k] = sum conj(p_k) y / lam, p_k[t] = y[t - delay - k]
      for (let t = delay; t < T; t++) {
        const il = 1 / lam[t], kmax = Math.min(K, t - delay + 1);
        for (let k = 0; k < kmax; k++) {
          const s = t - delay - k, ar = yr[s] * il, ai = -yi[s] * il;   // conj(p_k)/lam
          rr[k] += ar * yr[t] - ai * yi[t]; ri[k] += ar * yi[t] + ai * yr[t];
          for (let j = k; j < kmax; j++) {
            const q = t - delay - j;
            Rr[k * K + j] += ar * yr[q] - ai * yi[q]; Ri[k * K + j] += ar * yi[q] + ai * yr[q];
          }
        }
      }
      let tr = 0;
      for (let k = 0; k < K; k++) {
        tr += Rr[k * K + k];
        for (let j = 0; j < k; j++) { Rr[k * K + j] = Rr[j * K + k]; Ri[k * K + j] = -Ri[j * K + k]; }  // Hermitian
      }
      const reg = 1e-6 * tr / K + 1e-12;
      for (let k = 0; k < K; k++) Rr[k * K + k] += reg;
      solve(Rr, Ri, rr, ri, K);   // rr/ri now hold g
      for (let t = 0; t < T; t++) {
        let sr = 0, si = 0;
        for (let k = 0; k < K; k++) {
          const s = t - delay - k;
          if (s < 0) break;
          sr += yr[s] * rr[k] - yi[s] * ri[k]; si += yr[s] * ri[k] + yi[s] * rr[k];
        }
        xr[t] = yr[t] - sr; xi[t] = yi[t] - si;
      }
    }
    for (let t = 0; t < T; t++) { Yr[f * T + t] = xr[t]; Yi[f * T + t] = xi[t]; }
    if ((f & 15) === 0) onProgress(f / F);
  }
  const out = new Float64Array(padLen), norm = new Float64Array(padLen);
  for (let t = 0; t < T; t++) {
    for (let f = 0; f < F; f++) { re[f] = Yr[f * T + t]; im[f] = Yi[f * T + t]; }
    for (let f = 1; f < nfft / 2; f++) { re[nfft - f] = re[f]; im[nfft - f] = -im[f]; }
    im[0] = 0; im[nfft / 2] = 0;   // irfft ignores the imaginary part of DC and Nyquist
    fft(re, im, true);
    for (let i = 0; i < nfft; i++) { out[t * hop + i] += re[i] / nfft * win[i]; norm[t * hop + i] += win[i] * win[i]; }
  }
  const res = new Float32Array(n);
  for (let i = 0; i < n; i++) res[i] = out[nfft + i] / Math.max(norm[nfft + i], 1e-3);
  return res;
}

const BLOCK = 60 * 16000, OVER = 2 * 16000;
/** Long sound goes in blocks that fade into each other, so memory stays small. */
export function clean(wave: Float32Array, progress: (part: number) => void): Float32Array {
  if (wave.length <= BLOCK + OVER) return normalizeLevel(dereverb(wave, progress));
  const out = new Float32Array(wave.length), blocks = Math.ceil(wave.length / BLOCK);
  for (let b = 0; b < blocks; b++) {
    const from = b * BLOCK, a = Math.max(0, from - OVER), e = Math.min(wave.length, from + BLOCK + OVER), y = dereverb(wave.slice(a, e), p => progress((b + p) / blocks));
    for (let i = a; i < e; i++) out[i] += y[i - a] * Math.min(from > 0 ? Math.min(1, (i - a) / (2 * OVER)) : 1, e < wave.length ? Math.min(1, (e - i) / (2 * OVER)) : 1);
  }
  return normalizeLevel(out);
}
