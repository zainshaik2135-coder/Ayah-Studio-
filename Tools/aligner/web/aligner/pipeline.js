// audio -> log-probs -> heard words -> Quran positions -> runs -> forced alignment -> captions.
// Port of qalign/pipeline.py; produces the same JSON the preview page reads.
import { Acoustic, BLANK, FRAME_SECONDS, SUB, V, WORD, argmaxRow, greedyWords } from "./acoustic.js";
import { HEARD, blankOrSpace, forceAlign } from "./ctc.js";
import { T_BACK, T_INS, T_JUMP, T_MERGE, T_OPENER, T_REPEAT, T_SKIP, T_SPLIT, T_START, TYPE_NAMES, locate, normLev } from "./locate.js";
import { KIND_NAMES, KIND_QURAN, skeleton } from "./quran.js";
import { frameDb, percentile } from "./vad.js";

const NEW_RUN = new Set([T_START, T_JUMP, T_REPEAT, T_BACK, T_OPENER]);
const EXTEND = 150, PAUSE = 0.30, LOW_CONFIDENCE = 0.5, LOW_SEGMENT = 0.6, MAX_WEAK_SHARE = 0.25;
const LEAD = 0.08, LEAD_PER_UNHEARD = 0.2, MAX_LEAD = 0.6, PAUSE_BEFORE = 0.2, PAUSE_AFTER = 0.3;
const MAX_TAIL = 5.0, TAIL_MARGIN = 0.3, SPLIT_SILENCE = 0.25, FRAGMENT = 0.45, FLAT_DB = 8.0, BELOW_WORD_DB = 12.0;
const UNRECOGNISED_LETTER_COST = 0.3;
const REHEAR_BELOW = 0.5, REHEAR_DISTANCE = 0.35, REHEAR_MAX = 8.0, REHEAR_KEEP = 2.0, SPLIT_PAUSE_FRAMES = 10;
const TAIL_GAP = 0.4, TAIL_LETTERS = 4, WEAK_RUN_WORDS = 2, WEAK_RUN_MEAN = 0.4;
const STOP_WORDS = 2, STOP_GAIN = 3.0, STOP_HEARD = 0.25, STOP_LOSS = -10.0;  // recoverStopWords
const KIND_BY_NAME = Object.fromEntries(KIND_NAMES.map((n, i) => [n, i]));

const round3 = x => Math.round(x * 1000) / 1000;
const sec = f => round3(Math.max(0, f * FRAME_SECONDS));
const median = a => { const s = Float64Array.from(a).sort(), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

export function buildRuns(steps) {
  const runs = [], unmatched = [];
  for (const st of steps) {
    if (st.kind === T_INS) { unmatched.push(st.hyp[0]); continue; }
    const move = st.kind === T_MERGE || st.kind === T_SPLIT ? st.entry : st.kind;
    if (!runs.length || NEW_RUN.has(move)) runs.push({ move, items: [] });
    const run = runs[runs.length - 1];
    if (st.kind === T_SKIP) for (const g of st.skipped) run.items.push({ g, hyp: [], distance: 1, recovered: true });
    if (st.kind === T_MERGE) for (const g of st.positions) run.items.push({ g, hyp: st.hyp, distance: st.distance, recovered: false });
    else run.items.push({ g: st.positions[0], hyp: st.hyp, distance: st.distance, recovered: false });
  }
  return { runs, unmatched };
}

function occurrences(q, norms) {
  const pool = norms.length === 1 ? q.unigrams.get(skeleton(norms[0])) || [] : q.bigrams.get(skeleton(norms[0]) + "|" + skeleton(norms[1])) || [];
  return pool.filter(g => q.kind[g] === KIND_QURAN && g + norms.length <= q.size
    && norms.every((n, k) => q.norm[g + k] === n && (k === 0 || q.cont[g + k])));
}

export function refineBoundaries(words, unrecognised, db) {
  let spans = [...words.map((w, i) => ["w", i, w.start, w.end]), ...unrecognised.map((u, i) => ["u", i, u.start, u.end])];
  const byStart = (x, y) => x[2] - y[2];
  spans.sort(byStart);
  const n10 = db.length;
  const floor = n10 ? percentile(db, 8) : -80, loud = n10 ? percentile(db, 92) : -80;
  const flat = loud - floor < FLAT_DB;
  const voiced = (t, lv) => flat || db[t] > Math.max(lv - BELOW_WORD_DB, floor + 0.35 * (loud - floor));
  const level = (a, b) => {
    const lo = Math.floor(a * 100), hi = Math.max(lo + 1, Math.floor(b * 100));
    return lo < n10 ? median(db.subarray(lo, Math.min(hi, n10))) : -80;
  };
  if (!flat && n10) {
    const quietThr = floor + 0.35 * (loud - floor);
    spans.forEach((sp, k) => {
      const [kind, i, st, en] = sp;
      if (kind !== "w") return;
      const a = Math.floor(st * 100), b = Math.min(n10, Math.floor(en * 100));
      let best = null, j = a;
      while (j < b) {
        if (!(db[j] <= quietThr)) { j++; continue; }
        let r = j;
        while (r < b && db[r] <= quietThr) r++;
        if (r - j >= SPLIT_SILENCE * 100 && (!best || r - j > best[1] - best[0])) best = [j, r];
        j = r;
      }
      if (best) {
        const before = best[0] / 100 - st, after = en - best[1] / 100;
        if (after <= FRAGMENT && after < before) spans[k] = [kind, i, st, best[0] / 100];
        else if (before <= FRAGMENT && before < after) spans[k] = [kind, i, best[1] / 100, en];
        words[i].start = spans[k][2]; words[i].end = spans[k][3];
      }
    });
    spans.sort(byStart);
  }
  spans.forEach(([kind, i, st, en], k) => {
    if (kind !== "w") return;
    const w = words[i];
    let prevEnd = 0;
    for (let x = 0; x < k; x++) prevEnd = Math.max(prevEnd, spans[x][3]);
    const afterPause = st - prevEnd >= PAUSE_BEFORE;
    const lead = LEAD + (afterPause ? LEAD_PER_UNHEARD * w._leadUnheard : 0);
    let nw = Math.max(st - Math.min(lead, MAX_LEAD), prevEnd + 0.02, 0);
    if (afterPause && n10 && !flat) {
      const lv = level(st, en);
      let t = Math.floor(st * 100);
      const lowest = Math.max(st - MAX_LEAD, prevEnd + 0.02, 0);
      while (t > 0 && (t - 1) / 100 >= lowest && voiced(t - 1, lv)) t--;
      nw = Math.max(lowest, t / 100 - 0.02);
    }
    w.start = round3(Math.min(nw, st));
  });
  const starts = spans.map(([kind, i, st]) => (kind === "w" ? words[i].start : st)).sort((a, b) => a - b);
  for (const [kind, i, , en] of spans) {
    if (kind !== "w") continue;
    const w = words[i];
    const nxt = starts.find(x => x > w.start + 1e-6);
    const limit = nxt !== undefined ? nxt - TAIL_MARGIN : en + MAX_TAIL;
    if (nxt !== undefined && nxt - en < PAUSE_AFTER) continue;
    const lv = level(w.start, en);
    let t = Math.floor(en * 100);
    const stop = Math.min(limit, en + MAX_TAIL);
    while (t < n10 && t / 100 < stop && voiced(t, lv)) t++;
    w.end = round3(Math.max(en, Math.min(t / 100, stop)));
  }
  for (const w of words) delete w._leadUnheard;
}

/** A short scrap right after a word that shares its letters is the word's echoing tail. Returns what remains unrecognised. */
export function absorbTails(words, unrecognised) {
  // same order as Python's sorted((start, "w"|"u", i)): at equal start "u" before "w"
  const order = [...words.map((w, i) => [w.start, 0, i]), ...unrecognised.map((u, i) => [u.start, 1, i])]
    .sort((x, y) => x[0] - y[0] || (x[1] !== y[1] ? (x[1] === 1 ? -1 : 1) : x[2] - y[2]));
  const keep = [];
  order.forEach(([, kind, i], k) => {
    if (kind !== 1) return;
    const u = unrecognised[i], letters = u.heard.replace(/ /g, "");
    const prev = k > 0 ? order[k - 1] : null;
    if (prev && prev[1] === 0 && letters.length <= TAIL_LETTERS) {
      const w = words[prev[2]];
      const shared = [...letters].filter(c => w.letters.includes(c)).length;
      if (u.start - w.end >= 0 && u.start - w.end <= TAIL_GAP && shared * 2 >= letters.length) { w.end = Math.max(w.end, u.end); return; }
    }
    keep.push(u);
  });
  return keep;
}

/** A 1-2 word run the model barely heard is more likely noise or echo than a real go-back. */
export function dropWeakRuns(words, runs, unrecognised) {
  if (runs.length < 2) return { words, runs, unrecognised };
  const weak = new Set();
  for (const r of runs) {
    const ws = words.filter(w => w.run === r.run);
    if (ws.length <= WEAK_RUN_WORDS && mean(ws.map(w => w.confidence)) < WEAK_RUN_MEAN) {
      weak.add(r.run);
      const heard = ws.map(w => w.heard).filter(Boolean).join(" ");
      if (heard) unrecognised.push({ start: Math.min(...ws.map(w => w.start)), end: Math.max(...ws.map(w => w.end)), heard });
    }
  }
  if (!weak.size) return { words, runs, unrecognised };
  unrecognised.sort((a, b) => a.start - b.start);
  return { words: words.filter(w => !weak.has(w.run)), runs: runs.filter(r => !weak.has(r.run)), unrecognised };
}

/** Re-hear regions [a, b, wa, wb] in output frames: hear the window, replace only [a, b) (between the neighbours). */
export function weakRegions(res) {
  const items = [...res.words.map(w => [w.start, w.end, w.recovered || w.confidence < REHEAR_BELOW || (w.distance || 0) >= REHEAR_DISTANCE]),
    ...res.unrecognised.map(u => [u.start, u.end, true])].sort((x, y) => x[0] - y[0] || x[1] - y[1] || (x[2] - y[2]));
  const regions = [], f = x => Math.round(x / FRAME_SECONDS);
  items.forEach(([st, en, weak], k) => {
    if (!weak) return;
    const prev = k > 0 ? items[k - 1] : null, nxt = k + 1 < items.length ? items[k + 1] : null;
    let a = prev ? Math.min(st, prev[1]) : Math.max(0, st - 1), b = nxt ? Math.max(en, nxt[0]) : en + 1;
    let wa = prev ? prev[0] : Math.max(0, st - 1), wb = nxt ? nxt[1] : en + 1;
    if (wb - wa > REHEAR_MAX) { wa = Math.max(wa, st - REHEAR_KEEP); wb = Math.min(wb, en + REHEAR_KEEP); a = Math.max(a, wa); b = Math.min(b, wb); }
    let r = [f(a), f(b), f(wa), f(wb)];
    const p = regions[regions.length - 1];
    if (p && r[0] <= p[1] + 2) regions[regions.length - 1] = [p[0], Math.max(p[1], r[1]), Math.min(p[2], r[2]), Math.max(p[3], r[3])];
    else regions.push(r);
  });
  return regions;
}

/** Speech pieces also cut at re-heard region edges, so no word is glued across a splice. */
export function cutPieces(pieces, regions) {
  const cuts = [...new Set(regions.flatMap(r => [r[0] * SUB, r[1] * SUB]))].sort((x, y) => x - y);
  const out = [];
  for (const [s, e] of pieces) {
    const bounds = [s, ...cuts.filter(c => s < c && c < e), e];
    for (let k = 0; k + 1 < bounds.length; k++) if (bounds[k + 1] > bounds[k]) out.push([bounds[k], bounds[k + 1]]);
  }
  return out;
}

export function localQuality(res, region) {
  const a = region[0] * FRAME_SECONDS, b = region[1] * FRAME_SECONDS;
  const inside = x => a <= (x.start + x.end) / 2 && (x.start + x.end) / 2 < b;
  const words = res.words.filter(w => !w.recovered && inside(w))
    .reduce((s, w) => s + (w.confidence >= LOW_CONFIDENCE / 2 ? w.confidence : -UNRECOGNISED_LETTER_COST * w.letters.length), 0);
  const junk = res.unrecognised.filter(inside).reduce((s, u) => s + u.heard.replace(/ /g, "").length, 0);
  return words - UNRECOGNISED_LETTER_COST * junk;
}

export function quality(res) {
  const words = res.words.filter(w => !w.recovered).reduce((s, w) => s + w.confidence, 0);
  const junk = res.unrecognised.reduce((s, u) => s + u.heard.length, 0);
  return words - UNRECOGNISED_LETTER_COST * junk;
}

export class Aligner {
  constructor(ort, session, quran) { this.acoustic = new Acoustic(ort, session); this.quran = quran; }

  /** wave: Float32Array 16 kHz mono. progress(stage, fraction). */
  async alignWave(wave, progress = () => {}) {
    const t0 = performance.now();
    const options = await this.acoustic.segmentations(wave, progress);
    const acousticS = round3((performance.now() - t0) / 1000);
    progress("matching", 0);
    const db = frameDb(wave);
    const results = [];
    for (let k = 0; k < options.length; k++) {
      results.push(await this.align(wave, options[k].lp, options[k].pieces, db));
      progress("matching", (k + 1) / options.length);
      await new Promise(r => setTimeout(r, 0));
    }
    let best = 0;
    results.forEach((r, k) => { if (quality(r) > quality(results[best])) best = k; });
    let res = results[best], name = ["loudness", "model-pauses"][best];
    const scores = results.map(r => Math.round(quality(r) * 100) / 100);
    // Weak spots heard again on their own through a few windows; per spot the window whose letters best
    // match the expected Quran words wins, and the spot keeps it only if the spot itself is explained better.
    const regions = weakRegions(res);
    let kept = [];
    if (regions.length) {
      const { pieces, lp } = options[best];
      const reheard = lp.slice();
      for (let k = 0; k < regions.length; k++) {
        progress("re-hearing", k / regions.length);
        const core = await this.bestHearing(lp, regions[k], res);
        if (core) reheard.set(core, regions[k][0] * V);
      }
      progress("re-hearing", 1);
      await new Promise(r => setTimeout(r, 0));
      const again = await this.align(wave, reheard, cutPieces(pieces, regions), db);
      kept = regions.filter(r => localQuality(again, r) > localQuality(res, r));
      if (kept.length) {
        const mixed = lp.slice();
        for (const [a, b] of kept) mixed.set(reheard.subarray(a * V, b * V), a * V);
        const final = kept.length === regions.length ? again : await this.align(wave, mixed, cutPieces(pieces, kept), db);
        scores.push(Math.round(quality(final) * 100) / 100);
        if (quality(final) > quality(res)) { res = final; name += "+reheard"; } else kept = [];
      }
    }
    res.timing.acoustic_s = acousticS;
    res.timing.total_s = round3((performance.now() - t0) / 1000);
    res.segmentation = name;
    res.segmentation_quality = scores;
    res.reheard_regions = [kept.length, regions.length];
    return res;
  }

  /** The re-heard core [a, b) of a region from the best of a few windows, or null if none beats lp. */
  async bestHearing(lp, region, res) {
    const [a, b, wa, wb] = region, q = this.quran;
    const t0 = wa * FRAME_SECONDS - 1, t1 = wb * FRAME_SECONDS + 1;
    const near = res.words.filter(w => t0 <= w.start && w.start <= t1).map(w => w.g);
    if (!near.length) return null;
    const expected = new Set();
    for (let g = Math.max(0, Math.min(...near) - 3); g < Math.min(q.size, Math.max(...near) + 4); g++) expected.add(q.norm[g]);
    const exp = [...expected];
    const match = core => greedyWords(core).reduce((s, w) => {
      let d = 1;
      for (const e of exp) d = Math.min(d, normLev(w.letters, e));
      return s + w.letters.length * (1 - 2 * Math.min(d, 0.75));
    }, 0);
    const heardCore = async (w0, w1, c0, c1) => {
      const { g0, lp: sub, n } = await this.acoustic.hear(w0, w1);
      const lo = c0 - g0, hi = c1 - g0;
      return lo >= 0 && hi <= n ? sub.slice(lo * V, hi * V) : null;
    };
    const windows = [[wa, wb], [a, b], [wa, b], [a, wb]].filter((w, i, all) => all.findIndex(x => x[0] === w[0] && x[1] === w[1]) === i)
      .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const options = [];
    for (const [w0, w1] of windows) options.push(await heardCore(w0, w1, a, b));
    // The model mishears a window spanning a pause: also hear both sides of the longest letter-less stretch.
    const n = b - a;
    let gap = null, j = 0;
    const isLetter = t => { const x = argmaxRow(lp, a + t); return x !== BLANK && x !== WORD; };
    while (j < n) {
      if (isLetter(j)) { j++; continue; }
      let k = j;
      while (k < n && !isLetter(k)) k++;
      if (j > 0 && k < n && k - j >= SPLIT_PAUSE_FRAMES && (!gap || k - j > gap[1] - gap[0])) gap = [j, k];
      j = k;
    }
    if (gap) {
      const cut = a + Math.floor((gap[0] + gap[1]) / 2);
      const left = await heardCore(wa, cut, a, cut), right = await heardCore(cut, wb, cut, b);
      if (left && right) { const both = new Float32Array(left.length + right.length); both.set(left); both.set(right, left.length); options.push(both); }
    }
    let best = null, bestScore = match(lp.subarray(a * V, b * V));
    for (const core of options) {
      if (!core) continue;
      const sc = match(core);
      if (sc > bestScore + 1e-6) { best = core; bestScore = sc; }
    }
    return best;
  }

  /** Port of Aligner._recover_stop_words: before a go-back, add the next 1-2 words the reciter said
   *  (and the model misheard) before stopping, when the model really fired their letters. */
  async recoverStopWords(words, runs, runOut, lpm) {
    const q = this.quran, f = s => Math.round(s / FRAME_SECONDS), out = [];
    for (let ri = 0; ri < runOut.length; ri++) {
      const ws = words.filter(w => w.run === ri), nxt = words.filter(w => w.run === ri + 1);
      out.push(...ws);
      if (!ws.length || !nxt.length || (runs[ri + 1].move !== T_BACK && runs[ri + 1].move !== T_REPEAT) || ws[ws.length - 1].kind !== "quran") continue;
      const last = ws[ws.length - 1], a = f(last.start), b = f(nxt[0].start);
      if (b - a < 2) continue;
      const hearings = [lpm.subarray(a * V, b * V)];
      if (this.acoustic.feats) {
        const { g0, lp: sub, n } = await this.acoustic.hear(a, b);
        if (g0 <= a && n >= b - g0) hearings.push(blankOrSpace(sub.subarray((a - g0) * V, (b - g0) * V)));
      }
      const g = last.g;
      let best = null;
      for (const lpx of hearings) {
        const { fa: baseFa, score: base } = forceAlign(lpx, [last.letters], true);
        if (!baseFa) continue;
        const ext = [last.letters];
        for (let k = 1; k <= STOP_WORDS; k++) {
          const g2 = g + k;
          if (g2 >= q.size || !q.cont[g2] || q.kind[g2] !== KIND_QURAN) break;
          ext.push(q.norm[g2]);
          const { fa, score } = forceAlign(lpx, ext, true);
          if (!fa) break;
          let med = Infinity;
          for (let j = 1; j < ext.length; j++) med = Math.min(med, median(fa[j].probs));
          const gain = score - base;
          if (((med >= STOP_HEARD && gain > STOP_LOSS) || (med >= HEARD && gain > STOP_GAIN))
              && (!best || k > best.gs.length || (k === best.gs.length && med > best.med))) {
            best = { fa, med, gs: Array.from({ length: k }, (_, i) => g + 1 + i) };
          }
        }
      }
      if (!best) continue;
      const { fa, gs } = best;
      last.start = sec(fa[0].first + a); last.end = sec(fa[0].last + a);
      gs.forEach((g2, i) => {
        const { first, last: l, probs } = fa[i + 1];
        const conf = round3(median(probs) * 0.75), idx = probs.findIndex(p => p >= HEARD);
        out.push({
          run: ri, kind: "quran", surah: q.surah[g2], ayah: q.ayah[g2], word: q.word[g2], text: q.text(g2), letters: q.norm[g2],
          start: sec(first + a), end: sec(l + a), confidence: conf, heard: "", recovered: false, stop_word: true,
          low_confidence: conf < LOW_CONFIDENCE, g: g2, distance: 0, _leadUnheard: idx < 0 ? 0 : idx,
        });
      });
      const ro = runOut[ri];
      ro.to = q.describe(gs[gs.length - 1]); ro.end = out[out.length - 1].end; ro.words += gs.length;
    }
    return out;
  }

  async align(wave, lp, pieces, db) {
    const q = this.quran, timing = {}, T = lp.length / V;
    const heard = greedyWords(lp, pieces);
    let t1 = performance.now();
    const { steps, cand } = locate(q, heard.map(h => h.letters));
    timing.locate_s = round3((performance.now() - t1) / 1000);
    timing.search_positions = cand.length;
    const { runs, unmatched } = buildRuns(steps);
    const lpm = blankOrSpace(lp);
    const t2 = performance.now();
    const extents = runs.map(r => {
      const hs = r.items.flatMap(it => it.hyp);
      return hs.length ? [Math.min(...hs.map(h => heard[h].f0)), Math.max(...hs.map(h => heard[h].f1))] : null;
    });
    const claimed = [...extents.map((e, ri) => [ri, e]).filter(x => x[1]), ...unmatched.map(h => [-1, [heard[h].f0, heard[h].f1]])];
    const words = [], runOut = [];
    runs.forEach((r, ri) => {
      const [lo, hi] = extents[ri] || [0, T];
      let prevHi = 0, nextLo = T;
      for (const [o, e] of claimed) {
        if (o === ri) continue;
        if (e[1] <= hi && e[0] < lo) prevHi = Math.max(prevHi, e[1]);
        if (e[0] >= lo && e[1] > hi) nextLo = Math.min(nextLo, e[0]);
      }
      const a = Math.max(lo - EXTEND, prevHi <= lo ? prevHi : Math.floor((lo + prevHi) / 2), 0);
      const b = Math.min(hi + EXTEND, nextLo >= hi ? nextLo : Math.floor((hi + nextLo) / 2), T);
      const norms = r.items.map(it => q.norm[it.g]);
      const fa = forceAlign(lpm.subarray(a * V, b * V), norms);
      const runWords = r.items.map((it, k) => {
        let f0, f1, post, leadUnheard;
        if (fa) {
          f0 = fa[k].first + a; f1 = fa[k].last + a;
          post = median(fa[k].probs);
          const idx = fa[k].probs.findIndex(p => p >= HEARD);
          leadUnheard = idx < 0 ? 0 : idx;
        } else {
          const hs = it.hyp.length ? it.hyp : k > 0 ? r.items[k - 1].hyp : [];
          f0 = hs.length ? Math.min(...hs.map(h => heard[h].f0)) : a;
          f1 = hs.length ? Math.max(...hs.map(h => heard[h].f1)) : b;
          post = hs.length ? mean(hs.map(h => heard[h].post)) : 0;
          leadUnheard = 0;
        }
        const conf = round3(post * (it.recovered ? 0.5 : 1 - 0.5 * it.distance));
        const g = it.g;
        return {
          run: ri, kind: KIND_NAMES[q.kind[g]], surah: q.surah[g], ayah: q.ayah[g], word: q.word[g], text: q.text(g),
          letters: q.norm[g], start: sec(f0), end: sec(f1), confidence: conf, heard: it.hyp.map(h => heard[h].letters).join(" "),
          recovered: it.recovered, low_confidence: conf < LOW_CONFIDENCE, g, distance: round3(it.distance), _leadUnheard: leadUnheard,
        };
      });
      words.push(...runWords);
      const occ = runWords[0].kind === "quran" ? occurrences(q, norms) : [];
      runOut.push({
        run: ri, move: TYPE_NAMES[r.move], kind: runWords[0].kind, from: q.describe(r.items[0].g), to: q.describe(r.items[r.items.length - 1].g),
        start: runWords[0].start, end: runWords[runWords.length - 1].end, words: runWords.length, occurrences: occ.length,
        alternatives: occ.filter(g => g !== r.items[0].g).slice(0, 12).map(g => q.describe(g)),
      });
    });
    for (const ro of runOut) {
      const others = new Set(words.filter(w => w.run !== ro.run && w.kind === "quran").map(w => w.surah));
      const first = words.find(w => w.run === ro.run);
      ro.ambiguous = ro.occurrences > 1 && !others.has(first.surah);
    }
    let unrecognised = unmatched.map(h => ({ start: sec(heard[h].f0), end: sec(heard[h].f1), heard: heard[h].letters }));
    const withStops = await this.recoverStopWords(words, runs, runOut, lpm);
    let kept = withStops, keptRuns = runOut;
    ({ words: kept, runs: keptRuns, unrecognised } = dropWeakRuns(withStops, runOut, unrecognised));
    unrecognised = absorbTails(kept, unrecognised);
    refineBoundaries(kept, unrecognised, db);
    timing.align_s = round3((performance.now() - t2) / 1000);
    return {
      duration: round3(wave.length / 16000), heard: heard.map(h => h.letters).join(" "), runs: keptRuns, words: kept,
      ayahs: this.segments(kept, false), phrases: this.segments(kept, true), unrecognised, timing,
    };
  }

  segments(words, splitPauses) {
    const q = this.quran, segs = [];
    let cur = null;
    for (const w of words) {
      const isNew = !cur || w.run !== cur.run || w.surah !== cur.surah || w.ayah !== cur.ayah || w.kind !== cur.kind
        || (splitPauses && w.start - cur.end >= PAUSE);
      if (isNew) {
        cur = { run: w.run, kind: w.kind, surah: w.surah, ayah: w.ayah, firstWord: w.word, lastWord: w.word, start: w.start, end: w.end, _confs: [w.confidence], _g0: w.g, _g1: w.g };
        segs.push(cur);
      } else { cur.lastWord = w.word; cur.end = w.end; cur._g1 = w.g; cur._confs.push(w.confidence); }
    }
    for (const s of segs) {
      const g0 = s._g0, g1 = s._g1, confs = s._confs;
      delete s._g0; delete s._g1; delete s._confs;
      if (s.kind === "quran") {
        if (q.ayahStart[g0]) s.firstWord = 0;
        if (g1 + 1 >= q.size || q.ayah[g1 + 1] !== s.ayah || q.surah[g1 + 1] !== s.surah) s.lastWord = q.ayahWords.get(s.surah * 1000 + s.ayah) - 1;
      }
      s.confidence = round3(mean(confs));
      const weak = confs.filter(c => c < LOW_CONFIDENCE).length / confs.length;
      s.low_confidence = s.confidence < LOW_SEGMENT || weak > MAX_WEAK_SHARE;
      if (s.kind === "quran") {
        s.text = q.ayahText.get(s.surah * 1000 + s.ayah).slice(s.firstWord, s.lastWord + 1).join(" ");
        s.surahName = q.surahNames.get(s.surah);
      } else s.text = q.specialText.get(KIND_BY_NAME[s.kind]).join(" ");
    }
    return segs;
  }
}
