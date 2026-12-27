// Timeline rules, ported from the app's Editor assembly (ClipEditing, SubLayers, ClipTrimming, PlaybackSchedule,
// TimelineRuler, TimelineFling, ClipTransitions, ShotTimes, AspectRatio). Pure.
import {
  Aspect, CapKind, MediaKind, clipEnd, clone, duration, findMedia, newClip, newId,
  type Lane, type ProjectDocument, type TimelineClip,
} from '../model/document.ts';

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const clock = (seconds: number): string => {
  const t = Math.floor(Math.max(0, seconds)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

// ---------------------------------------------------------------- canvas shape
const RATIOS: readonly [Aspect, number, string][] = [
  [Aspect.Landscape16x9, 16 / 9, '16:9'], [Aspect.Square1x1, 1, '1:1'], [Aspect.Portrait4x5, 4 / 5, '4:5'], [Aspect.Portrait9x16, 9 / 16, '9:16'],
  [Aspect.Landscape4x3, 4 / 3, '4:3'], [Aspect.Portrait3x4, 3 / 4, '3:4'], [Aspect.Wide2x1, 2, '2:1'], [Aspect.Cinema21x9, 21 / 9, '21:9'],
];
/** As they are offered, the most used first. */
export const SHAPES: readonly { value: Aspect; label: string; use: string }[] = ([[3, 'TikTok, Reels, Shorts'], [0, 'YouTube'], [1, 'Square post'], [2, 'Instagram post'], [5, 'Portrait'], [4, 'Classic'], [6, 'Wide'], [7, 'Cinema']] as [Aspect, string][]).map(([value, use]) => ({ value, label: RATIOS[value]![2], use }));
/** The nearest of the four shapes templates are made for. */
export const nearShape = (a: Aspect): number => { const at = Math.log(ratioOf(a)); return RATIOS.slice(0, 4).reduce((b, r) => (Math.abs(at - Math.log(r[1])) < Math.abs(at - Math.log(b[1])) ? r : b))[0]; };
export const ratioOf = (a: Aspect): number => RATIOS[a]?.[1] ?? 9 / 16;
export const ratioName = (a: Aspect): string => RATIOS[a]?.[2] ?? '9:16';
export function detectAspect(w: number, h: number): Aspect | null {
  if (!(w > 1 && h > 1)) return null;
  const at = Math.log(w / h);
  return RATIOS.reduce((best, r) => (Math.abs(at - Math.log(r[1])) < Math.abs(at - Math.log(best[1])) ? r : best))[0];
}
/** "720p"/"1080p" = the SHORT edge. Both sides even. */
export function videoSize(a: Aspect, shortEdge: number): [number, number] {
  const r = ratioOf(a), w = r >= 1 ? shortEdge * r : shortEdge, h = r >= 1 ? shortEdge : shortEdge / r;
  return [Math.max(8, Math.floor((Math.round(w) + 4) / 8) * 8), Math.round(h) & ~1];
}

// ---------------------------------------------------------------- layout and lookup
export function layoutVideo(doc: ProjectDocument): void {
  let at = 0;
  for (const c of doc.videoClips) { c.timelineStart = at; at += duration(c); }
}
export function projectEnd(doc: ProjectDocument): number {
  layoutVideo(doc);
  return [...doc.videoClips, ...doc.audioClips].reduce((end, c) => Math.max(end, clipEnd(c)), 0);
}
export function findClip(doc: ProjectDocument, id: string | null | undefined): { clip: TimelineClip; lane: Lane } | null {
  if (!id) return null;
  let clip = doc.videoClips.find(c => c.id === id);
  if (clip) return { clip, lane: 'video' };
  clip = doc.audioClips.find(c => c.id === id);
  return clip ? { clip, lane: 'audio' } : null;
}
/** The clip that owns the picture at t. Ranges are half open: a boundary belongs to the later clip. */
export const videoAt = (doc: ProjectDocument, t: number): TimelineClip | undefined =>
  t < 0 ? undefined : doc.videoClips.find(c => t >= c.timelineStart && t < clipEnd(c));
export const sourceTime = (c: TimelineClip, t: number): number => clamp(c.sourceIn + t - c.timelineStart, c.sourceIn, Math.max(c.sourceIn, c.sourceOut));

// ---------------------------------------------------------------- edits
export type EditResult = { ok: true; select: string | null } | { ok: false; reason: string };
const done = (select: string | null): EditResult => ({ ok: true, select });
const refuse = (reason: string): EditResult => ({ ok: false, reason });
export const MIN_CLIP = 0.1;
const PICK = 'Select a clip on the timeline first.';
export type Available = (mediaId: string) => boolean;

export function split(doc: ProjectDocument, id: string, time: number, has: Available): EditResult {
  const f = findClip(doc, id);
  if (!f) return refuse(PICK);
  const { clip, lane } = f;
  if (!has(clip.mediaAssetId)) return refuse("This clip's media file is missing, so it can't be split.");
  layoutVideo(doc);
  if (time < clip.timelineStart || time > clipEnd(clip)) return refuse('Move the playhead onto the selected clip to split it.');
  if (time < clip.timelineStart + MIN_CLIP || time > clipEnd(clip) - MIN_CLIP)
    return refuse("Split needs at least 0.1 s on each side. Move the playhead further from the clip's edge.");
  const at = clip.sourceIn + time - clip.timelineStart;
  const second = newClip({ ...clip, id: newId(), sourceIn: at, timelineStart: time, transition: '', transitionLength: 0.6 });
  clip.sourceOut = at;
  for (const c of doc.manualCaptions.filter(c => c.mediaId === clip.id && c.end > at)) {
    if (c.start >= at) c.mediaId = second.id;
    else doc.manualCaptions.push({ ...clone(c), id: newId(), mediaId: second.id });
  }
  const list = lane === 'video' ? doc.videoClips : doc.audioClips;
  list.splice(list.indexOf(clip) + 1, 0, second);
  layoutVideo(doc);
  return done(second.id);
}

export function duplicate(doc: ProjectDocument, id: string, has: Available): EditResult {
  const f = findClip(doc, id);
  if (!f) return refuse(PICK);
  const { clip, lane } = f;
  if (!has(clip.mediaAssetId)) return refuse("This clip's media file is missing, so it can't be duplicated.");
  layoutVideo(doc);
  const copy = newClip({ ...clip, id: newId(), timelineStart: clipEnd(clip) });
  for (const c of doc.manualCaptions.filter(c => c.mediaId === clip.id)) doc.manualCaptions.push({ ...clone(c), id: newId(), mediaId: copy.id });
  const list = lane === 'video' ? doc.videoClips : doc.audioClips;
  list.splice(list.indexOf(clip) + 1, 0, copy);
  if (lane === 'video') layoutVideo(doc);
  else if (overlaps(doc, copy.layerIndex, copy.timelineStart, clipEnd(copy), copy.id)) placeOnLayer(doc, copy, copy.layerIndex + 1);
  return done(copy.id);
}

export function remove(doc: ProjectDocument, id: string): EditResult {
  const f = findClip(doc, id);
  if (!f) return refuse(PICK);
  if (f.lane === 'video') { doc.videoClips = doc.videoClips.filter(c => c !== f.clip); layoutVideo(doc); }
  else { doc.audioClips = doc.audioClips.filter(c => c !== f.clip); normalizeLayers(doc); }
  return done(null);
}

export function reorder(doc: ProjectDocument, id: string, to: number): EditResult {
  const from = doc.videoClips.findIndex(c => c.id === id);
  if (from < 0) return refuse(PICK);
  to = clamp(to, 0, doc.videoClips.length - 1);
  if (to === from) return refuse('The clip is already in that position.');
  const [clip] = doc.videoClips.splice(from, 1);
  doc.videoClips.splice(to, 0, clip!);
  layoutVideo(doc);
  return done(id);
}

// ---------------------------------------------------------------- audio layers: free in time, never overlapping on a layer
const EPS = 1e-6;
export const layerCount = (doc: ProjectDocument): number => doc.audioClips.reduce((n, c) => Math.max(n, c.layerIndex + 1), 0);
export const overlaps = (doc: ProjectDocument, layer: number, start: number, end: number, except: string | null): boolean =>
  doc.audioClips.some(c => c.layerIndex === layer && c.id !== except && start < clipEnd(c) - EPS && c.timelineStart < end - EPS);
export function freeLayer(doc: ProjectDocument, start: number, end: number): number {
  const n = layerCount(doc);
  for (let i = 0; i < n; i++) if (!overlaps(doc, i, start, end, null)) return i;
  return n;
}
export function normalizeLayers(doc: ProjectDocument): void {
  const used = [...new Set(doc.audioClips.map(c => c.layerIndex))].sort((a, b) => a - b);
  for (const c of doc.audioClips) c.layerIndex = used.indexOf(c.layerIndex);
}
function placeOnLayer(doc: ProjectDocument, clip: TimelineClip, layer: number, fresh = false): void {
  const shift = (from: number) => { for (const c of doc.audioClips) if (c !== clip && c.layerIndex >= from) c.layerIndex++; };
  if (layer < 0) { shift(0); layer = 0; }
  else if (fresh || overlaps(doc, layer, clip.timelineStart, clipEnd(clip), clip.id)) shift(layer);
  clip.layerIndex = layer;
  normalizeLayers(doc);
}
/** layer -1 = a new one above, layerCount = a new one below. Landing on another clip opens a layer there; fresh = a new layer opens before `layer`. */
export function moveAudio(doc: ProjectDocument, id: string, start: number, layer: number, fresh = false): EditResult {
  const clip = doc.audioClips.find(c => c.id === id);
  if (!clip) return refuse('Select an item on the timeline first.');
  start = Math.max(0, start);
  const n = layerCount(doc);
  layer = clamp(layer, -1, n);
  const same = Math.abs(start - clip.timelineStart) < 0.001;
  const alone = !doc.audioClips.some(c => c !== clip && c.layerIndex === clip.layerIndex);
  if (same && ((!fresh && layer === clip.layerIndex) || (fresh && alone && (layer === clip.layerIndex || layer === clip.layerIndex + 1)) || (alone && ((layer < 0 && clip.layerIndex === 0) || (layer === n && clip.layerIndex === n - 1)))))
    return refuse('The item is already there.');
  clip.timelineStart = start;
  doc.audioClips.sort((a, b) => a.timelineStart - b.timelineStart);
  placeOnLayer(doc, clip, layer, fresh);
  return done(id);
}

// ---------------------------------------------------------------- trimming
export type Edge = 'start' | 'end';
export interface Trim { id: string; edge: Edge; lane: Lane; image: boolean; from: TimelineClip; min: number; max: number }

export function beginTrim(doc: ProjectDocument, id: string, edge: Edge, has: Available): Trim | string {
  const f = findClip(doc, id);
  if (!f) return PICK;
  const { clip, lane } = f;
  if (!has(clip.mediaAssetId)) return "This clip's media file is missing, so it can't be trimmed.";
  layoutVideo(doc);
  const asset = findMedia(doc, clip.mediaAssetId), image = asset?.kind === MediaKind.Image, len = duration(clip);
  let min: number, max: number;
  if (image) [min, max] = edge === 'start' ? [len - 3600, len - MIN_CLIP] : [MIN_CLIP - len, 3600 - len];
  else {
    const source = asset && asset.durationSeconds > 0 ? Math.max(asset.durationSeconds, clip.sourceOut) : clip.sourceOut;
    [min, max] = edge === 'start' ? [-clip.sourceIn, len - MIN_CLIP] : [MIN_CLIP - len, source - clip.sourceOut];
    if (lane === 'audio') {
      const row = doc.audioClips.filter(c => c !== clip && c.layerIndex === clip.layerIndex);
      if (edge === 'start') min = Math.max(min, row.filter(c => clipEnd(c) <= clip.timelineStart + EPS).reduce((m, c) => Math.max(m, clipEnd(c)), 0) - clip.timelineStart);
      else max = Math.min(max, row.filter(c => c.timelineStart >= clipEnd(clip) - EPS).reduce((m, c) => Math.min(m, c.timelineStart), Infinity) - clipEnd(clip));
    }
  }
  return { id, edge, lane, image, from: { ...clip }, min: Math.min(0, min), max: Math.max(0, max) };
}
/** Always worked out from the values at grab. Returns the travel really applied. */
export function applyTrim(doc: ProjectDocument, s: Trim, delta: number): number {
  const clip = findClip(doc, s.id)?.clip;
  if (!clip) return 0;
  delta = clamp(delta, s.min, s.max);
  const start = s.edge === 'start';
  if (s.image) { clip.sourceIn = s.from.sourceIn; clip.sourceOut = s.from.sourceOut + (start ? -delta : delta); }
  else { clip.sourceIn = s.from.sourceIn + (start ? delta : 0); clip.sourceOut = s.from.sourceOut + (start ? 0 : delta); }
  if (s.lane === 'video') layoutVideo(doc);
  else clip.timelineStart = s.from.timelineStart + (start ? delta : 0);
  return delta;
}

// ---------------------------------------------------------------- ruler, zoom, fling
export const MIN_PPS = 8, MAX_PPS = 240, DEFAULT_PPS = 16;
const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
export const tickStep = (pps: number): number => STEPS.find(s => s * pps >= 64) ?? 600;

/** The glide after a finger lifts (px): exponential, independent of the frame rate. */
export class Fling {
  velocity = 0;
  private samples: { t: number; x: number }[] = [];
  get active(): boolean { return this.velocity !== 0; }
  sample(t: number, x: number): void { this.samples.push({ t, x }); if (this.samples.length > 12) this.samples.shift(); }
  start(now: number): boolean {
    this.velocity = 0;
    const s = this.samples, b = s.at(-1);
    this.samples = [];
    if (!b || s.length < 2 || now - b.t > 0.1) return false; // the finger rested before it lifted
    // The last 80 ms; a slow phone sends fewer, larger steps: then the step before counts too.
    let i = s.findIndex(p => b.t - p.t <= 0.08);
    if (b.t - s[i]!.t < 0.02 && i > 0) i--;
    const a = s[i]!;
    if (b.t - a.t > 0.35) return false;
    const v = (b.x - a.x) / Math.max(0.008, b.t - a.t);
    if (Math.abs(v) < 250) return false;
    this.velocity = clamp(v, -9000, 9000);
    return true;
  }
  step(dt: number): number {
    if (!this.velocity) return 0;
    const k = Math.exp(-3.2 * clamp(dt, 0, 0.05)), moved = this.velocity * (1 - k) / 3.2;
    this.velocity *= k;
    if (Math.abs(this.velocity) < 18) this.velocity = 0;
    return moved;
  }
  stop(): void { this.velocity = 0; this.samples = []; }
}

// ---------------------------------------------------------------- cuts
export const CLIP_TRANSITIONS: readonly [string, string][] = [['', 'None'], ['flash', 'Flash'], ['dip', 'Dip to black'], ['glitch', 'Glitch'], ['colour', 'Fade to colour']];
export const FADE_COLOUR = 4, WARM_GREY = '#2D2824';
export const transitionKind = (k: string): number => Math.max(0, CLIP_TRANSITIONS.findIndex(x => x[0] === k));
interface Cut { kind: number; length: number; since: number; until: number; apart: boolean; colour: string }
/** Where the picture ends and its fade out with it, also when a sound goes on; without a video = the end of the project. */
export const pictureEnd = (doc: ProjectDocument): number => { const end = projectEnd(doc), last = doc.videoClips.at(-1); return last ? clipEnd(last) : end; };
/** How much of the picture is left while the whole video fades in or out; null = all of it. */
export function endsAt(doc: ProjectDocument, t: number): { left: number; colour: string; apart: boolean; tv: boolean } | null {
  const { fadeIn, fadeOut, colour, textApart } = doc.ends;
  if (fadeIn <= 0 && fadeOut <= 0) return null;
  const left = Math.min(fadeIn > 0 ? t / fadeIn : 1, fadeOut > 0 ? (pictureEnd(doc) - t) / fadeOut : 1);
  return left >= 1 ? null : { left: Math.max(0, left), colour, apart: textApart && !doc.ends.tv, tv: !!doc.ends.tv };
}
export function transitionAt(doc: ProjectDocument, t: number): Cut | null {
  let best: Cut | null = null, near = Infinity;
  for (const c of doc.videoClips.slice(1)) {
    const kind = transitionKind(c.transition), length = clamp(c.transitionLength, 0.2, 2), d = t - c.timelineStart;
    if (!kind || c.timelineStart <= EPS || Math.abs(d) > length / 2 || Math.abs(d) >= near) continue;
    near = Math.abs(d);
    best = { kind, length, since: d >= 0 ? d : Infinity, until: d < 0 ? -d : Infinity, apart: !!c.textApart, colour: c.transitionColour ?? WARM_GREY };
  }
  return best;
}

/** Whose captions show at a moment. A captioned clip that was split or copied goes on in its other parts; other captioned
 *  clips speak where the chosen one (with its parts) does not. */
export function captionClipAt(doc: ProjectDocument, t: number): TimelineClip | null {
  const chosen = findClip(doc, doc.activeCaptionMediaId)?.clip, under = [...doc.videoClips, ...doc.audioClips].filter(c => t >= c.timelineStart - EPS && t < clipEnd(c) - EPS);
  if (chosen && under.includes(chosen)) return chosen;
  const has = under.filter(c => doc.manualCaptions.some(k => k.mediaId === c.id));
  return has.find(c => c.mediaAssetId === chosen?.mediaAssetId) ?? has[0] ?? null;
}
/** b goes on exactly where a stops, in the same file (a clip that was split): nothing has to start anew between them. */
export const goesOn = (a: TimelineClip, b: TimelineClip): boolean =>
  a !== b && a.mediaAssetId === b.mediaAssetId && Math.abs(clipEnd(a) - b.timelineStart) < 0.02 && Math.abs(a.sourceOut - b.sourceIn) < 0.02;

export interface Shot { sinceShot: number; sinceCut: number; untilCut: number; /** Like the cuts, but a clip that was split goes on: no new scene. */ sinceScene: number; untilScene: number; untilEnd: number; index: number; sinceCaption: number; untilCaption: number }
export function shotAt(doc: ProjectDocument, t: number): Shot {
  let shot = 0, last = -Infinity, next = Infinity, scene = -Infinity, nextScene = Infinity, index = 0, lastCap = -Infinity, nextCap = Infinity;
  for (const c of doc.videoClips) {
    if (duration(c) <= 0) continue;
    if (t >= c.timelineStart && t < clipEnd(c)) shot = c.timelineStart;
    if (c.timelineStart > EPS) {
      if (c.timelineStart <= t) { last = Math.max(last, c.timelineStart); index++; } else next = Math.min(next, c.timelineStart);
      if (!doc.videoClips.some(x => goesOn(x, c))) { if (c.timelineStart <= t) scene = Math.max(scene, c.timelineStart); else nextScene = Math.min(nextScene, c.timelineStart); }
    }
  }
  const chosen = findClip(doc, doc.activeCaptionMediaId)?.clip;
  for (const clip of chosen ? [...doc.videoClips, ...doc.audioClips].filter(c => c.mediaAssetId === chosen.mediaAssetId) : []) {
    const caps = doc.manualCaptions.filter(c => c.mediaId === clip.id && c.kind !== CapKind.Silence);
    const first = caps.reduce((m, c) => Math.min(m, c.start), Infinity);
    for (const c of caps) {
      if (c.start <= first + EPS || c.start < clip.sourceIn - EPS || c.start >= clip.sourceOut) continue;
      const at = c.start - clip.sourceIn + clip.timelineStart;
      if (at <= t) lastCap = Math.max(lastCap, at); else nextCap = Math.min(nextCap, at);
    }
  }
  const end = [...doc.videoClips, ...doc.audioClips].reduce((e, c) => Math.max(e, clipEnd(c)), 0);
  return { sinceShot: Math.max(0, t - shot), sinceCut: t - last, untilCut: next - t, sinceScene: t - scene, untilScene: nextScene - t, untilEnd: end > 0 ? end - t : Infinity, index, sinceCaption: t - lastCap, untilCaption: nextCap - t };
}
