// quran-asr-tiny via onnxruntime-web: port of qalign/acoustic.py.
// One output frame = 4 feature frames = 40 ms. The model runs per speech piece (never long windows:
// it was trained on single ayahs and drops phrases from multi-phrase windows).
import { fbank, NUM_BINS } from "./fbank.js";
import { frameDb, piecesFromModel, samePieces, speechPieces } from "./vad.js";

export const FRAME_SECONDS = 0.04;
export const SUB = 4;
export const BLANK = 0;
export const WORD = 30;
export const V = 31;
const LETTERS = "ءابتثجحخدذرزسشصضطظعغفقكلمنهوي";
export const VOCAB = ["<blk>", ...LETTERS, "▁"];
export const TOKEN_ID = Object.fromEntries(VOCAB.map((t, i) => [t, i]));
const HOLE_FRAMES = 25, HOLE_CONTEXT = 8, MIN_HOLE_LETTERS = 3, HOLE_DEPTH = 3;
const WORD_GAP_FRAMES = 20;
const PAD_FRAMES = 16;

export function argmaxRow(lp, t) {
  let best = 0, o = t * V;
  for (let k = 1; k < V; k++) if (lp[o + k] > lp[o + best]) best = k;
  return best;
}

export function letterMask(lp, tOut) {
  const m = new Uint8Array(tOut);
  for (let t = 0; t < tOut; t++) { const a = argmaxRow(lp, t); m[t] = a !== BLANK && a !== WORD ? 1 : 0; }
  return m;
}

/** Letter-less stretches [j, k) of at least HOLE_FRAMES inside [a, b) of a letter mask. */
function holes(letters, a, b) {
  const out = [];
  let j = a;
  while (j < b) {
    if (letters[j]) { j++; continue; }
    let k = j;
    while (k < b && !letters[k]) k++;
    if (k - j >= HOLE_FRAMES) out.push([j, k]);
    j = k;
  }
  return out;
}

export class Acoustic {
  /** ort: the onnxruntime-web module; session: an InferenceSession for model.int8.onnx. */
  constructor(ort, session) { this.ort = ort; this.session = session; }

  async run(feats, t0, t1) {
    const T = t1 - t0;
    const x = new this.ort.Tensor("float32", feats.subarray(t0 * NUM_BINS, t1 * NUM_BINS), [1, T, NUM_BINS]);
    const lens = new this.ort.Tensor("int64", BigInt64Array.from([BigInt(T)]), [1]);
    const out = await this.session.run({ x, x_lens: lens });
    const n = Number(out.log_probs_len.data[0]);
    return { lp: out.log_probs.data.subarray(0, n * V), n };
  }

  async pass(feats, T, pieces, progress) {
    const totalOut = Math.ceil(T / SUB);
    const out = new Float32Array(totalOut * V).fill(-1e4);
    for (let t = 0; t < totalOut; t++) out[t * V + BLANK] = 0;
    let k = 0;
    for (const [s, e] of pieces) {
      if (progress) progress(k++ / pieces.length);
      const ws = Math.floor(Math.max(0, s - PAD_FRAMES) / SUB) * SUB, we = Math.min(T, e + PAD_FRAMES);
      if (we - ws < 16) continue;
      const { lp, n } = await this.run(feats, ws, we);
      const g0 = ws / SUB, keepLo = Math.floor(s / SUB), keepHi = Math.min(totalOut, Math.ceil(e / SUB));
      const lo = keepLo - g0, hi = Math.min(n, keepHi - g0);
      if (hi > lo) out.set(lp.subarray(lo * V, hi * V), keepLo * V);
    }
    return out;
  }

  /** Hear output frames [wa, wb) on their own (+ context): {g0, lp, n} in the recording's frame numbering. */
  async hear(wa, wb) {
    const ws = Math.max(0, (wa - HOLE_CONTEXT) * SUB), we = Math.min(this.T, (wb + HOLE_CONTEXT) * SUB);
    if (we - ws < 16) return { g0: ws / SUB, lp: new Float32Array(0), n: 0 };
    const { lp, n } = await this.run(this.feats, ws, we);
    return { g0: ws / SUB, lp: lp.slice(), n };
  }

  /** Re-hear >= 1 s letter-less stretches inside speech on their own; splice in what is heard. */
  /** A re-heard stretch that still holds both readings of a repeat leaves a new letter-less stretch: heard again alone (HOLE_DEPTH). */
  async fillHoles(feats, T, lp, pieces) {
    const out = lp.slice(), nOut = lp.length / V, letters = letterMask(lp, nOut);
    const stack = [];
    for (const [ps, pe] of pieces)
      for (const [j, k] of holes(letters, Math.floor(ps / SUB), Math.min(nOut, Math.ceil(pe / SUB)))) stack.push([j, k, 0]);
    while (stack.length) {
      const [j, k, depth] = stack.pop();
      const ws = Math.max(0, (j - HOLE_CONTEXT) * SUB), we = Math.min(T, (k + HOLE_CONTEXT) * SUB);
      if (we - ws < 16) continue;
      const { lp: sub, n } = await this.run(feats, ws, we);
      const g0 = ws / SUB, lo = j - g0, hi = Math.min(n, k - g0);
      if (hi <= lo) continue;
      const seg = sub.subarray(lo * V, hi * V), found = letterMask(seg, hi - lo);
      if (found.reduce((x, y) => x + y, 0) < MIN_HOLE_LETTERS) continue;
      out.set(seg, j * V);
      if (depth < HOLE_DEPTH)
        for (const [x, y] of holes(found, 0, hi - lo)) if (y - x < k - j) stack.push([j + x, j + y, depth + 1]);
    }
    return out;
  }

  /** Both cuttings: [{pieces, lp}] (loudness pauses; model-pause re-cut when it differs). */
  async segmentations(wave, progress = () => {}) {
    const feats = fbank(wave), T = feats.length / NUM_BINS;
    this.feats = feats; this.T = T;  // kept for hear()
    progress("features", 1);
    const coarse = speechPieces(wave);
    const first = await this.pass(feats, T, coarse, f => progress("listening", f * 0.5));
    const out = [{ pieces: coarse, lp: await this.fillHoles(feats, T, first, coarse) }];
    const recut = piecesFromModel(letterMask(first, first.length / V), frameDb(wave), coarse);
    if (!samePieces(recut, coarse)) {
      const second = await this.pass(feats, T, recut, f => progress("listening", 0.5 + f * 0.5));
      out.push({ pieces: recut, lp: await this.fillHoles(feats, T, second, recut) });
    }
    progress("listening", 1);
    return out;
  }
}

/** Greedy CTC -> [{letters, f0, f1, post}]; a word also ends at a piece edge and after 0.8 s of blank. */
export function greedyWords(lp, pieces) {
  const nOut = lp.length / V;
  const pieceOf = new Int32Array(nOut);
  (pieces || []).forEach(([s], k) => pieceOf.fill(k, Math.floor(s / SUB)));
  const words = [];
  let cur = [], start = -1, last = -1, probs = [], prev = BLANK;
  const flush = () => { if (cur.length) words.push({ letters: cur.join(""), f0: start, f1: last + 1, post: probs.reduce((a, b) => a + b, 0) / probs.length }); cur = []; start = -1; probs = []; };
  for (let j = 0; j < nOut; j++) {
    const tok = argmaxRow(lp, j), p = Math.exp(lp[j * V + tok]);
    if (cur.length && tok !== BLANK && tok !== WORD && (pieceOf[j] !== pieceOf[last] || j - last > WORD_GAP_FRAMES)) { flush(); prev = BLANK; }
    if (tok !== prev && tok !== BLANK) {
      if (tok === WORD) flush();
      else { if (start < 0) start = j; cur.push(VOCAB[tok]); probs.push(p); last = j; }
    } else if (tok === prev && tok !== BLANK && tok !== WORD && cur.length) last = j;
    prev = tok;
  }
  flush();
  return words;
}
