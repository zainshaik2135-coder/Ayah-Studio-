// The camera (web only): keyframes the user sets with a box on the picture. It works from the first keyframe to the last;
// around them the video is as filmed. Everything comes from the time alone, so preview and export give the same picture.
// Keyframes stand at moments of the VIDEO (`OverlayEffect.path`); start and end of the effect follow from them (`fitCamera`).
import type { CameraKey, EffectMask, OverlayEffect, ProjectDocument } from '../model/document.ts';
import { CAMERA, addEffect, effectKey, effectKeys, newMask, resetEffect, resolveEffect, writeEffect, type Effect } from './effects.ts';
import { NEAR, ease, tremble } from './moves.ts';
import { clamp, projectEnd, ratioOf } from './timeline.ts';

export interface Shot { x: number; y: number; zoom: number; angle: number }
export const REST: Readonly<Shot> = { x: 0.5, y: 0.5, zoom: 1, angle: 0 };
export const MOST = 6;
/** A window on the canvas, in heights of the canvas from its middle: half width, half height, corner; soft = width of its edge. */
export interface Window { hx: number; hy: number; r: number; soft: number }
export interface View extends Shot { window: Window | null }
const calm = (s: Shot): boolean => Math.abs(s.zoom - 1) < 0.005 && Math.abs(s.angle) < 0.1 && Math.abs(s.x - 0.5) < 0.005 && Math.abs(s.y - 0.5) < 0.005;
const pathOf = (e: { path?: readonly CameraKey[] | undefined }): readonly CameraKey[] => e.path ?? [];
/** From one view to another: the size grows evenly to the eye and one spot of the picture stays still on the way. */
export function between(a: Shot, b: Shot, k: number): Shot {
  const zoom = a.zoom * (b.zoom / a.zoom) ** k, turn = 1 / b.zoom - 1 / a.zoom, w = Math.abs(turn) > 1e-3 ? (1 / zoom - 1 / a.zoom) / turn : k;
  return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, zoom, angle: a.angle + (b.angle - a.angle) * k };
}
/** The view the keyframes give; before the first and after the last it is theirs. */
export function viewAt(path: readonly CameraKey[], feel: string, t: number): Shot {
  const n = path.findIndex(k => k.t > t), a = path[n < 0 ? path.length - 1 : Math.max(0, n - 1)], b = n < 1 ? a : path[n];
  if (!a || !b) return REST;
  return a === b ? { x: a.x, y: a.y, zoom: a.zoom, angle: a.angle } : between(a, b, ease(feel, (t - a.t) / (b.t - a.t)));
}
/** Seconds it takes to come to the first view and to go back from the last one. One keyframe alone = from there on it stays. */
function sides(e: Effect): { come: number; back: number | null } {
  const p = pathOf(e), first = p[0], last = p.at(-1), time = e.num('backTime'), framed = e.raw('window') !== 'None';
  if (!first || !last) return { come: 0, back: 0 };
  return { come: e.raw('come') === 'On' && (framed || !calm(first)) ? Math.min(time, first.t) : 0, back: p.length < 2 || e.raw('back') !== 'On' ? null : framed || !calm(last) ? time : 0 };
}
/** How far it is on: 0 = as filmed, 1 = what the keyframes say. */
function onAt(e: Effect, t: number): number {
  const p = pathOf(e), { come, back } = sides(e), first = p[0], last = p.at(-1);
  if (!first || !last) return 0;
  if (t < first.t) return come ? ease('Smooth', (t - first.t + come) / come) : 0;
  return t <= last.t || back === null ? 1 : back ? 1 - ease('Smooth', (t - last.t) / back) : 0;
}
export const WINDOWS = ['None', 'Rounded', 'Square', 'Circle'] as const;
/** The window at its size; `on` below 1 = still opening from the whole canvas. */
export function windowOf(e: Effect, aspect: number, on = 1): Window | null {
  const kind = e.raw('window'), k = e.num('winSize') / 100, short = Math.min(aspect, 1) / 2, all = Math.hypot(aspect, 1) / 2, soft = 0.002 + (e.num('winSoft') / 100) * 0.12;
  if (kind === 'None' || on <= 0) return null;
  const mix = (from: number, to: number) => from + (to - from) * on;
  if (kind === 'Circle') { const r = mix(all, short * k); return { hx: r, hy: r, r, soft }; }
  const hx = kind === 'Square' ? short * k : (aspect / 2) * k, hy = kind === 'Square' ? short * k : k / 2;
  return { hx: mix(aspect / 2 + soft, hx), hy: mix(0.5 + soft, hy), r: mix(0, Math.min(hx, hy) * (kind === 'Rounded' ? e.num('winRound') / 100 : 0)), soft };
}
/** What the camera sees at a time. aspect = width of the canvas for a height of 1. */
export function cameraAt(e: Effect, t: number, aspect = 1): View {
  const p = pathOf(e), on = onAt(e, t), shake = e.num('shake') / 100, end = e.end < 0 ? Infinity : e.end;
  let s = on >= 1 ? viewAt(p, e.raw('feel'), t) : between(REST, viewAt(p, e.raw('feel'), t), on);
  if (shake && on > 0 && p.length > 1) {
    const at = t - e.start, u = at * (e.num('speed') / 100) * 0.35, q = shake * clamp(Math.min(1, at / 0.3, (end - t) / 0.3), 0, 1);
    s = { x: s.x + (0.02 * q * tremble(u, 1)) / s.zoom, y: s.y + (0.02 * q * tremble(u, 2)) / s.zoom, zoom: s.zoom * (1 + 0.05 * q), angle: s.angle + 1.2 * q * tremble(u, 3) };
  }
  return { ...s, window: windowOf(e, aspect, on) };
}

// ---------------------------------------------------------------- by hand
const effectOf = (doc: ProjectDocument, key: string): OverlayEffect | undefined => doc.overlays.find(o => effectKey(o) === key);
/** The effect lies on the timeline from where it comes to where it is gone. */
export function fitCamera(doc: ProjectDocument, key: string): void {
  const o = effectOf(doc, key), p = o?.path;
  if (!o || !p?.length) return;
  p.sort((a, b) => a.t - b.t);
  const { come, back } = sides(resolveEffect(doc, key));
  o.start = Math.max(0, p[0]!.t - come);
  o.end = back === null ? -1 : p.at(-1)!.t + back;
}
export const keysOf = (doc: ProjectDocument, key: string): readonly CameraKey[] => effectOf(doc, key)?.path ?? [];
export const keyAt = (doc: ProjectDocument, key: string, t: number): CameraKey | undefined => {
  const best = keysOf(doc, key).reduce<CameraKey | undefined>((b, k) => (!b || Math.abs(k.t - t) < Math.abs(b.t - t) ? k : b), undefined);
  return best && Math.abs(best.t - t) <= NEAR ? best : undefined;
};
/** The view at a moment while it is being chosen: the keyframes alone, without coming and going. */
export const viewOf = (doc: ProjectDocument, key: string, t: number): Shot => viewAt(keysOf(doc, key), resolveEffect(doc, key).raw('feel'), t);
/** Another view at this moment: its keyframe, or a new one. */
export function setView(doc: ProjectDocument, key: string, t: number, to: Partial<Shot> = {}): void {
  const o = effectOf(doc, key);
  if (!o) return;
  const now = { ...viewOf(doc, key, t), ...to }, zoom = clamp(now.zoom, 1, MOST), room = 0.5 / zoom, tidy = (v: number, n = 1e4) => Math.round(v * n) / n;
  let k = keyAt(doc, key, t);
  if (!k) { k = { t: Math.max(0, t), ...REST }; (o.path ??= []).push(k); }
  Object.assign(k, { zoom: tidy(zoom), x: tidy(clamp(now.x, room, 1 - room)), y: tidy(clamp(now.y, room, 1 - room)), angle: tidy(now.angle, 100) });
  fitCamera(doc, key);
}
/** The last one stays: without a keyframe there is no camera. */
export function removeKey(doc: ProjectDocument, key: string, k: CameraKey): void { const o = effectOf(doc, key); if (!o?.path || o.path.length < 2) return; o.path = o.path.filter(x => x !== k); fitCamera(doc, key); }
/** Another moment, never past its neighbours. */
export function moveKey(doc: ProjectDocument, key: string, i: number, t: number): void {
  const p = keysOf(doc, key), k = p[i], from = i ? p[i - 1]!.t + NEAR * 2 : 0, to = p[i + 1] ? p[i + 1]!.t - NEAR * 2 : Math.max(from, projectEnd(doc) || Infinity);
  if (!k) return;
  k.t = clamp(t, from, Math.max(from, to));
  fitCamera(doc, key);
}
/** The whole block moved on the timeline. */
export function shiftKeys(o: OverlayEffect, by: number): void { const p = o.path; if (!p?.length) return; const d = Math.max(by, -p[0]!.t); for (const k of p) k.t += d; }
/** All keyframes give the same view: nothing would be seen moving. */
export const cameraStands = (doc: ProjectDocument, key: string): boolean => { const p = keysOf(doc, key), a = p[0]; return p.length > 1 && resolveEffect(doc, key).num('shake') === 0 && p.every(k => Math.abs(k.x - a!.x) < 0.005 && Math.abs(k.y - a!.y) < 0.005 && Math.abs(k.zoom - a!.zoom) < 0.01 && Math.abs(k.angle - a!.angle) < 0.5); };

/** Canvas in short sides. */
const shape = (doc: ProjectDocument): [number, number] => { const a = ratioOf(doc.metadata.aspectRatio); return [Math.max(a, 1), Math.max(1 / a, 1)]; };
export function cameraBox(doc: ProjectDocument, key: string, t: number): EffectMask {
  const s = viewOf(doc, key, t), [w, h] = shape(doc);
  return { ...newMask('rect'), x: s.x, y: s.y, w: w / s.zoom, h: h / s.zoom, angle: s.angle, feather: 0 };
}
export const shapeCamera = (doc: ProjectDocument, key: string, t: number, m: EffectMask): void => setView(doc, key, t, { zoom: shape(doc)[0] / m.w, x: m.x, y: m.y, angle: m.angle });

// ---------------------------------------------------------------- ready moves: they only set two keyframes
const move = (from: Partial<Shot>, to: Partial<Shot>, shake = 0): { from: Shot; to: Shot; shake: number } => ({ from: { ...REST, ...from }, to: { ...REST, ...to }, shake });
export const CAMERAS: Record<string, { from: Shot; to: Shot; shake: number }> = {
  'Zoom in': move({}, { zoom: 1.35 }), 'Zoom out': move({ zoom: 1.35 }, {}), 'Close up': move({}, { zoom: 2 }),
  'Go right': move({ zoom: 1.3, x: 0.39 }, { zoom: 1.3, x: 0.61 }), 'Go left': move({ zoom: 1.3, x: 0.61 }, { zoom: 1.3, x: 0.39 }),
  'Go up': move({ zoom: 1.3, y: 0.61 }, { zoom: 1.3, y: 0.39 }), 'Go down': move({ zoom: 1.3, y: 0.39 }, { zoom: 1.3, y: 0.61 }),
  Tilt: move({ zoom: 1.25, angle: -4 }, { zoom: 1.25, angle: 4 }), Shake: move({}, {}, 50),
};
const LONG = 4;
/** Between the keyframes there are, else 4 s from now (or the last 4 s of the video). */
export function chooseCamera(doc: ProjectDocument, key: string, name: string, now: number): void {
  const o = effectOf(doc, key), m = CAMERAS[name], p = o?.path ?? [], end = projectEnd(doc) || now + LONG;
  if (!o || !m) return;
  let a = p.length > 1 ? p[0]!.t : now, b = p.length > 1 ? p.at(-1)!.t : Math.min(end, now + LONG);
  if (b - a < 1) { a = Math.max(0, end - LONG); b = Math.max(a + 0.5, end); }
  o.path = [{ t: a, ...m.from }, { t: b, ...m.to }];
  writeEffect(doc, key, 'shake', String(m.shake));
  fitCamera(doc, key);
}
export const cameraName = (doc: ProjectDocument, key: string): string => {
  const p = keysOf(doc, key), shake = resolveEffect(doc, key).num('shake'), same = (a: Shot, b: Shot) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.zoom - b.zoom) + Math.abs(a.angle - b.angle) < 1e-3;
  return p.length === 2 ? Object.keys(CAMERAS).find(n => same(p[0]!, CAMERAS[n]!.from) && same(p[1]!, CAMERAS[n]!.to) && CAMERAS[n]!.shake === shake) ?? '' : '';
};
/** A new camera, with its first keyframe here: the whole picture. Gives its key. */
export function addCamera(doc: ProjectDocument, now: number): string {
  const key = addEffect(doc, CAMERA);
  resetEffect(doc, key);
  effectOf(doc, key)!.path = [];
  setView(doc, key, now);
  return key;
}
export const cameras = (doc: ProjectDocument): string[] => effectKeys(doc, CAMERA);
