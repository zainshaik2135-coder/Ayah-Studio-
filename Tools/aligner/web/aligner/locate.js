// Where in the Quran is each heard word? Viterbi over Quran positions: port of qalign/locate.py
// (same moves, costs and move order, so ties resolve the same way). See the Python docstring.
import { KIND_BASMALA, KIND_ISTIADHA, skeleton } from "./quran.js";

const EMIT = 4.0, INSERT = 3.0, REPEAT = 2.0, BACK = 2.5, BACK_PER_WORD = 0.02, MAX_BACK = 40;
const SKIP = 1.5, SKIP_PER_WORD = 0.35, MAX_SKIP = 30, JUMP = 9.0, START = 4.0;
const OPENER_TO_SURAH = 0.5, OPENER_TO_AYAH = 1.5;
const GROUP = 0.5, MAX_GROUP = 3, MAX_GROUP_DIST = 0.45, GROUP_EMIT = 1.25;
const MIN_BACK_PART = 2;  // letters in the first heard piece of a split word entered by a repeat / go-back
const BUCKET = 32, MAX_BUCKETS = 48;
export const T_INS = 0, T_NEXT = 1, T_REPEAT = 2, T_BACK = 3, T_SKIP = 4, T_JUMP = 5, T_MERGE = 6, T_SPLIT = 7, T_START = 8, T_OPENER = 9;
export const TYPE_NAMES = ["insert", "next", "repeat", "back", "skip", "jump", "merge", "split", "start", "opener"];
const INF = 1e9;

// ---- normalized Levenshtein (rapidfuzz Levenshtein.normalized_distance) with an optional cap ----
let rowA = new Int32Array(64), rowB = new Int32Array(64);
/** Distance / max(len); returns >= cap quickly (as 1) when it cannot be below cap. */
export function normLev(a, b, cap = 1.01) {
  if (a === b) return 0;
  const la = a.length, lb = b.length, mx = Math.max(la, lb);
  if (!la || !lb) return 1;
  if (Math.abs(la - lb) / mx > cap) return 1;
  if (rowA.length <= lb) { rowA = new Int32Array(lb * 2 + 1); rowB = new Int32Array(lb * 2 + 1); }
  let prev = rowA, cur = rowB;
  for (let j = 0; j <= lb; j++) prev[j] = j;
  const limit = cap * mx;
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const v = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (ca === b.charCodeAt(j - 1) ? 0 : 1));
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > limit) return 1;
    const t = prev; prev = cur; cur = t;
  }
  return prev[lb] / mx;
}

/** Distances of query strings against a list of strings, computed per unique pair, lazily per query. */
class DistTable {
  constructor(choices, cap) {
    this.cap = cap;
    this.uniq = []; this.idx = new Int32Array(choices.length);
    const seen = new Map();
    choices.forEach((s, m) => {
      if (s === null) { this.idx[m] = -1; return; }
      let u = seen.get(s);
      if (u === undefined) { u = this.uniq.length; seen.set(s, u); this.uniq.push(s); }
      this.idx[m] = u;
    });
    this.rows = new Map();
  }
  row(q) {  // Float32Array over choices (1 for invalid)
    let r = this.rows.get(q);
    if (r) return r;
    const ud = new Float32Array(this.uniq.length);
    for (let u = 0; u < this.uniq.length; u++) ud[u] = normLev(q, this.uniq[u], this.cap);
    r = new Float32Array(this.idx.length);
    for (let m = 0; m < r.length; m++) r[m] = this.idx[m] < 0 ? 1 : ud[this.idx[m]];
    this.rows.set(q, r);
    return r;
  }
}

/** Global positions worth searching: specials + buckets the heard bigrams vote for. */
export function candidates(q, hyp) {
  const hs = hyp.map(skeleton);
  const votes = new Map();
  const vote = (b, w) => votes.set(b, (votes.get(b) || 0) + w);
  for (let i = 0; i + 1 < hs.length; i++) {
    const hits = q.bigrams.get(hs[i] + "|" + hs[i + 1]);
    if (hits && hits.length <= 60) for (const g of hits) vote(Math.floor(g / BUCKET), 1 / hits.length);
  }
  for (const h of hs) {
    const hits = q.unigrams.get(h);
    if (hits && h.length >= 4 && hits.length <= 3) for (const g of hits) vote(Math.floor(g / BUCKET), 0.5 / hits.length);
  }
  if (hyp.length <= 40 || !votes.size) {
    // Few words or nothing anchored: fuzzy-search each word over the whole mushaf.
    const table = new DistTable(q.norm, 0.34);
    for (const h of hyp) {
      const d = table.row(h);
      const best = [];
      for (let g = 0; g < d.length; g++) if (d[g] <= 0.34) best.push(g);
      best.sort((x, y) => d[x] - d[y] || x - y);
      for (const g of best.slice(0, 40)) vote(Math.floor(g / BUCKET), 0.2);
    }
  }
  const top = [...votes.entries()].sort((x, y) => y[1] - x[1]).slice(0, MAX_BUCKETS).map(e => e[0]);
  const pos = new Set();
  for (let g = 0; g < q.mushafStart; g++) pos.add(g);
  for (const b of top) {
    for (let nb = b - 2; nb <= b + 2; nb++) {
      const lo = Math.max(q.mushafStart, nb * BUCKET), hi = Math.min(q.size, (nb + 1) * BUCKET);
      for (let g = lo; g < hi; g++) pos.add(g);
    }
  }
  return Int32Array.from([...pos].sort((a, b) => a - b));
}

/** hyp: heard words (normalized letters). Returns {steps, cand}. */
export function locate(q, hyp) {
  const n = hyp.length;
  if (!n) return { steps: [], cand: new Int32Array(0) };
  const cand = candidates(q, hyp), M = cand.length, none = M;
  const words = Array.from(cand, g => q.norm[g]);
  const contig = new Uint8Array(M), chain = new Int32Array(M);
  for (let m = 1; m < M; m++) contig[m] = cand[m] === cand[m - 1] + 1 && q.cont[cand[m]] ? 1 : 0;
  for (let m = 0, c = 0; m < M; m++) { if (!contig[m]) c++; chain[m] = c; }
  const nextOk = contig;  // nextOk[0] = 0
  const prior = new Float64Array(M), ayahStart = new Float64Array(M);
  const specialStart = new Uint8Array(M);
  for (let m = 0; m < M; m++) {
    const g = cand[m];
    prior[m] = q.surahStart[g] ? 2 : q.ayahStart[g] ? 1.5 : 0;
    ayahStart[m] = q.ayahStart[g];
    if (q.kind[g] !== 0 && q.ayahStart[g]) { specialStart[m] = 1; prior[m] = 3; }
  }
  const openerEnds = [];
  for (const k of [KIND_ISTIADHA, KIND_BASMALA]) {
    let last = -1;
    for (let m = 0; m < M; m++) if (q.kind[cand[m]] === k) last = m;
    if (last >= 0) openerEnds.push(last);
  }
  const openerTarget = new Float64Array(M).fill(INF);
  for (let m = 0; m < M; m++) {
    const g = cand[m];
    if (q.ayahStart[g]) openerTarget[m] = OPENER_TO_AYAH;
    if (q.surahStart[g]) openerTarget[m] = OPENER_TO_SURAH;
    if (specialStart[m]) openerTarget[m] = OPENER_TO_SURAH;
  }

  const single = new DistTable(words, 1.01);
  const mergeOk = {}, mergeTab = {}, splitTab = {};
  for (let k = 2; k <= MAX_GROUP; k++) {
    const ok = new Uint8Array(M);
    for (let m = k - 1; m < M; m++) { let all = 1; for (let j = m - k + 2; j <= m; j++) if (!nextOk[j]) { all = 0; break; } ok[m] = all; }
    mergeOk[k] = ok;
    mergeTab[k] = new DistTable(Array.from({ length: M }, (_, m) => (ok[m] ? words.slice(m - k + 1, m + 1).join("") : null)), MAX_GROUP_DIST);
    splitTab[k] = single;  // split rows: joined heard words against single Quran words
  }
  const groupDist = d => (d > MAX_GROUP_DIST ? INF : d);

  const btype = new Int8Array(n * (M + 1)), bprev = new Int32Array(n * (M + 1)), bgroup = new Int8Array(n * (M + 1));
  const history = [];
  let prev = new Float64Array(M + 1).fill(INF);
  prev[none] = 0;
  const startCosts = prev.slice();

  // entry(base, sh): best way to enter position m - sh from cost array base
  // (next, jump, start; with allowBack also repeat / go back into the group).
  const enter = new Float64Array(M), enterSrc = new Int32Array(M);
  function entry(base, sh, allowBack = true) {
    let jb = 0;
    for (let m = 1; m < M; m++) if (base[m] < base[jb]) jb = m;
    for (let m = 0; m < M; m++) {
      let c = INF, src = none;
      if (m >= sh + 1 && nextOk[m - sh]) { c = base[m - sh - 1]; src = m - sh - 1; }
      const pr = m >= sh ? prior[m - sh] : INF;
      const jumped = base[jb] + JUMP - pr;
      if (jumped < c) { c = jumped; src = jb; }
      const started = base[none] + START - pr;
      if (started < c) { c = started; src = none; }
      enter[m] = c; enterSrc[m] = src;
    }
    if (!allowBack) return;
    for (let m = sh; m < M; m++) {
      const c = base[m - sh] + REPEAT;
      if (c < enter[m]) { enter[m] = c; enterSrc[m] = m - sh; }
    }
    for (let d = 1; d <= MAX_BACK; d++) {
      for (let m = sh; m < M; m++) {
        const t = m - sh;
        if (t + d >= M || chain[t + d] !== chain[t]) continue;
        const c = base[t + d] + BACK + BACK_PER_WORD * d - 0.5 * ayahStart[t];
        if (c < enter[m]) { enter[m] = c; enterSrc[m] = t + d; }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const dist = single.row(hyp[i]);
    const cur = new Float64Array(M + 1), o = i * (M + 1);
    for (let m = 0; m <= M; m++) { cur[m] = prev[m] + INSERT; btype[o + m] = T_INS; bprev[o + m] = m; bgroup[o + m] = 1; }
    const take = (m, cost, kind, src, group = 1) => {
      if (cost < cur[m]) { cur[m] = cost; btype[o + m] = kind; bprev[o + m] = src; bgroup[o + m] = group; }
    };
    for (let m = 1; m < M; m++) if (nextOk[m]) take(m, prev[m - 1] + EMIT * dist[m], T_NEXT, m - 1);
    for (let m = 0; m < M; m++) take(m, prev[m] + REPEAT + EMIT * dist[m], T_REPEAT, m);
    for (let d = 1; d <= MAX_BACK; d++) {
      for (let m = 0; m + d < M; m++) {
        if (chain[m + d] === chain[m]) take(m, prev[m + d] + BACK + BACK_PER_WORD * d - 0.5 * ayahStart[m] + EMIT * dist[m], T_BACK, m + d);
      }
    }
    for (let s = 1; s <= MAX_SKIP; s++) {
      const k = s + 1;
      for (let m = k; m < M; m++) {
        if (chain[m - k] === chain[m]) take(m, prev[m - k] + SKIP + SKIP_PER_WORD * s + EMIT * dist[m], T_SKIP, m - k);
      }
    }
    let jb = 0;
    for (let m = 1; m < M; m++) if (prev[m] < prev[jb]) jb = m;
    for (let m = 0; m < M; m++) take(m, prev[jb] + JUMP - prior[m] + EMIT * dist[m], T_JUMP, jb);
    for (let m = 0; m < M; m++) take(m, prev[none] + START - prior[m] + EMIT * dist[m], T_START, none);
    if (openerEnds.length) {
      let ob = openerEnds[0];
      for (const x of openerEnds) if (prev[x] < prev[ob]) ob = x;
      for (let m = 0; m < M; m++) if (openerTarget[m] < INF) take(m, prev[ob] + openerTarget[m] + EMIT * dist[m], T_OPENER, ob);
    }
    for (let k = 2; k <= MAX_GROUP; k++) {
      const md = mergeTab[k].row(hyp[i]), ok = mergeOk[k];
      entry(prev, k - 1);
      for (let m = 0; m < M; m++) {
        if (!ok[m]) continue;
        const d = groupDist(md[m]);
        if (d < INF) take(m, enter[m] + GROUP_EMIT * EMIT * d + GROUP * (k - 1), T_MERGE, enterSrc[m], k);
      }
      if (i >= k - 1) {
        const base = i - k >= 0 ? history[i - k] : startCosts;
        const sd = splitTab[k].row(hyp.slice(i - k + 1, i + 1).join(""));
        entry(base, 0, hyp[i - k + 1].length >= MIN_BACK_PART);  // one heard letter cannot start a go-back
        for (let m = 0; m < M; m++) {
          const d = groupDist(sd[m]);
          if (d < INF) take(m, enter[m] + GROUP_EMIT * EMIT * d + GROUP * (k - 1), T_SPLIT, enterSrc[m], k);
        }
      }
    }
    history.push(cur);
    prev = cur;
  }

  const entryKind = (first, src) => {
    if (src === none) return T_START;
    if (src === first - 1 && nextOk[first]) return T_NEXT;
    if (src === first) return T_REPEAT;
    if (src > first && chain[src] === chain[first]) return T_BACK;
    return T_JUMP;
  };
  // backtrack
  const steps = [];
  let m = 0;
  for (let x = 1; x <= M; x++) if (prev[x] < prev[m]) m = x;
  let i = n - 1;
  while (i >= 0) {
    const o = i * (M + 1), kind = btype[o + m], src = bprev[o + m], k = bgroup[o + m];
    if (kind === T_INS) { steps.push({ hyp: [i], kind, positions: [], skipped: [], distance: 0, entry: -1 }); i--; m = src; continue; }
    const g = cand[m];
    if (kind === T_MERGE) {
      steps.push({ hyp: [i], kind, positions: Array.from(cand.subarray(m - k + 1, m + 1)), skipped: [], distance: mergeTab[k].row(hyp[i])[m], entry: entryKind(m - k + 1, src) });
      i -= 1;
    } else if (kind === T_SPLIT) {
      const idx = []; for (let x = i - k + 1; x <= i; x++) idx.push(x);
      steps.push({ hyp: idx, kind, positions: [g], skipped: [], distance: single.row(hyp.slice(i - k + 1, i + 1).join(""))[m], entry: entryKind(m, src) });
      i -= k;
    } else {
      const st = { hyp: [i], kind, positions: [g], skipped: [], distance: single.row(hyp[i])[m], entry: -1 };
      if (kind === T_SKIP) st.skipped = Array.from(cand.subarray(src + 1, m));
      steps.push(st);
      i -= 1;
    }
    m = src;
  }
  steps.reverse();
  return { steps, cand };
}
