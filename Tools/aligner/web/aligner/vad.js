// Cut a recitation at its pauses: port of qalign/vad.py.

const HOP = 160;
const MIN_PAUSE = 0.18, MIN_PIECE = 0.25, MAX_PIECE = 12.0;
const FLOOR_DB = -80, BELOW_LOUD_DB = 30;
const MODEL_PAUSE = 12, RECUT_ABOVE = 6.0;

/** numpy.percentile (linear interpolation). */
export function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  const idx = (p / 100) * (s.length - 1), lo = Math.floor(idx), hi = Math.min(s.length - 1, lo + 1);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

/** Loudness per 10 ms frame, dB, floored, 50 ms smoothing (numpy convolve 'same', zero padded). */
export function frameDb(wave) {
  const n = Math.floor(wave.length / HOP);
  const db = new Float64Array(n);  // numpy works in float64 until the final cast
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let i = 0; i < HOP; i++) { const v = wave[f * HOP + i]; s += v * v; }
    db[f] = Math.max(20 * Math.log10(Math.sqrt(s / HOP + 1e-12)), FLOOR_DB);
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i - 2; j <= i + 2; j++) if (j >= 0 && j < n) s += db[j];
    out[i] = s / 5;
  }
  return out;
}

function argminRange(db, lo, hi) {
  let best = lo;
  for (let i = lo; i < hi; i++) if (db[i] < db[best]) best = i;
  return best;
}

function splitLong(db, s, e, maxFrames) {
  if (e - s <= maxFrames) return [[s, e]];
  let lo = s + Math.floor(maxFrames / 3), hi = e - Math.floor(maxFrames / 3);
  if (hi <= lo) { lo = s + 1; hi = e - 1; }
  const cut = argminRange(db, lo, hi);
  return splitLong(db, s, cut, maxFrames).concat(splitLong(db, cut, e, maxFrames));
}

/** Speech pieces [[start, end]] on the 10 ms grid. */
export function speechPieces(wave) {
  const db = frameDb(wave), n = db.length;
  if (!n) return [];
  const floor = percentile(db, 8), loud = percentile(db, 92);
  if (loud - floor < 6) return splitLong(db, 0, n, MAX_PIECE * 100);
  const thr = Math.max(floor + 0.3 * (loud - floor), loud - BELOW_LOUD_DB);
  const speech = Array.from(db, v => v > thr);
  const pieces = [];
  let i = 0;
  while (i < n) {
    if (!speech[i]) { i++; continue; }
    let j = i;
    while (j < n) {
      if (speech[j]) { j++; continue; }
      let k = j;
      while (k < n && !speech[k]) k++;
      if (k - j >= MIN_PAUSE * 100 || k >= n) break;
      j = k;
    }
    pieces.push([i, j]);
    i = j;
  }
  const merged = [];
  for (const [s, e] of pieces) {
    const last = merged[merged.length - 1];
    if (last && (e - s < MIN_PIECE * 100 || last[1] - last[0] < MIN_PIECE * 100) && s - last[1] < 60) last[1] = e;
    else merged.push([s, e]);
  }
  return merged.flatMap(([s, e]) => splitLong(db, s, e, MAX_PIECE * 100));
}

/** Second-pass cut where the model heard no letters (letterFrames: bool per 40 ms output frame). */
export function piecesFromModel(letterFrames, db, pieces, sub = 4) {
  const nOut = letterFrames.length, out = [];
  for (const [ps, pe] of pieces) {
    if (pe - ps <= RECUT_ABOVE * 100) { out.push([ps, pe]); continue; }
    const a = Math.floor(ps / sub), b = Math.min(nOut, Math.ceil(pe / sub));
    const cuts = [];
    let j = a;
    while (j < b) {
      if (letterFrames[j]) { j++; continue; }
      let k = j;
      while (k < b && !letterFrames[k]) k++;
      if (k - j >= MODEL_PAUSE && j > a && k < b) {
        const lo = j * sub, hi = Math.min(pe, k * sub);
        cuts.push(argminRange(db, lo, hi));
      }
      j = k;
    }
    const bounds = [ps, ...cuts, pe];
    for (let q = 0; q + 1 < bounds.length; q++) {
      if (bounds[q + 1] - bounds[q] > 0) out.push(...splitLong(db, bounds[q], bounds[q + 1], MAX_PIECE * 100));
    }
  }
  return out;
}

export const samePieces = (a, b) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);
