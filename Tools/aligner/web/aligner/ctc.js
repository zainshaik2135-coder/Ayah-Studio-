// CTC Viterbi forced alignment: port of qalign/ctc.py. The separator is folded into blank.
import { BLANK, TOKEN_ID, V, WORD } from "./acoustic.js";

const NEG = -1e9;
export const HEARD = 0.1;  // a letter whose best frame is below this does not set word timing

/** Copy of lp [T*31] with blank = logaddexp(blank, separator). */
export function blankOrSpace(lp) {
  const out = lp.slice(), T = lp.length / V;
  for (let t = 0; t < T; t++) {
    const a = lp[t * V + BLANK], b = lp[t * V + WORD], m = Math.max(a, b);
    out[t * V + BLANK] = m + Math.log(Math.exp(a - m) + Math.exp(b - m));
  }
  return out;
}

/** lp: Float32Array [T*31] window; words: letter strings. -> [{first, last, probs: Float64Array}] or null.
 *  withScore: {fa, score} instead (score = best path log-probability). */
export function forceAlign(lp, words, withScore = false) {
  const tokens = [], owner = [];
  words.forEach((w, wi) => { for (const c of w) { tokens.push(TOKEN_ID[c]); owner.push(wi); } });
  const nTok = tokens.length, T = lp.length / V;
  if (!nTok || !T) return withScore ? { fa: null, score: NEG } : null;
  const states = [BLANK];
  for (const t of tokens) states.push(t, BLANK);
  const S = states.length;
  let minFrames = nTok;
  for (let i = 1; i < nTok; i++) if (tokens[i] === tokens[i - 1]) minFrames++;
  if (T < minFrames) return withScore ? { fa: null, score: NEG } : null;
  const skipOk = new Uint8Array(S);
  for (let s = 2; s < S; s++) skipOk[s] = states[s] !== BLANK && states[s] !== states[s - 2] ? 1 : 0;
  let alpha = new Float32Array(S).fill(NEG), next = new Float32Array(S);
  alpha[0] = lp[states[0]];
  alpha[1] = lp[states[1]];
  const back = new Int8Array(T * S);
  for (let t = 1; t < T; t++) {
    const o = t * V, bo = t * S;
    for (let s = 0; s < S; s++) {
      let best = alpha[s], ch = 0;
      const one = s >= 1 ? alpha[s - 1] : NEG;
      if (one > best) { best = one; ch = 1; }
      const two = s >= 2 && skipOk[s] ? alpha[s - 2] : NEG;
      if (two > best) { best = two; ch = 2; }
      next[s] = best + lp[o + states[s]];
      back[bo + s] = ch;
    }
    const tmp = alpha; alpha = next; next = tmp;
  }
  const score = Math.max(alpha[S - 1], alpha[S - 2]);
  let s = alpha[S - 1] >= alpha[S - 2] ? S - 1 : S - 2;
  const path = new Int32Array(T);
  for (let t = T - 1; t >= 0; t--) { path[t] = s; s -= back[t * S + s]; }
  const first = new Int32Array(nTok).fill(-1), last = new Int32Array(nTok).fill(-1), best = new Float64Array(nTok).fill(NEG);
  for (let t = 0; t < T; t++) {
    const st = path[t];
    if (st % 2 === 1) {
      const k = (st - 1) / 2;
      if (first[k] < 0) first[k] = t;
      last[k] = t + 1;
      best[k] = Math.max(best[k], lp[t * V + states[st]]);
    }
  }
  const out = [];
  let k0 = 0;
  for (let wi = 0; wi < words.length; wi++) {
    const idx = [];
    while (k0 < nTok && owner[k0] === wi) idx.push(k0++);
    const probs = Float64Array.from(idx, k => Math.exp(best[k]));
    let use = idx.filter((k, j) => probs[j] >= HEARD);
    if (!use.length) use = idx;
    out.push({ first: Math.min(...use.map(k => first[k])), last: Math.max(...use.map(k => last[k])), probs });
  }
  return withScore ? { fa: out, score } : out;
}
