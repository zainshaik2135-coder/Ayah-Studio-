// The user's own movement (web only): texts and pictures that come, float and go, points the user set on the picture, and
// the camera. Everything is worked out from the time alone, so preview and export give the same picture.
import type { EffectMask, MovePoint, ProjectDocument, ProjectElement } from '../model/document.ts';
import { CAMERA, FEELS, NONE, addEffect, effectKeys, newMask, resetEffect, resolveEffect, writeEffect, type Effect, type Feel } from './effects.ts';
import { poseOf } from './motion.ts';
import { clamp, ratioOf } from './timeline.ts';

/** How it goes from one point to the next, t = 0..1. Bouncy goes a little too far and comes back. */
export function ease(feel: string, t: number): number {
  const x = clamp(t, 0, 1);
  switch (feel) {
    case 'Steady': return x;
    case 'Fast': return 1 - (1 - x) ** 4;
    case 'Bouncy': return 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
    default: return x * x * (3 - 2 * x);
  }
}
/** What a thing does while it is there. */
export const LOOPS = [NONE, 'Float', 'Pulse', 'Swing', 'Circle', 'Shake', 'Turn round'] as const;
const TAU = Math.PI * 2;
/** Small and never quite the same: the sum of a few waves, -1..1. */
const tremble = (t: number, n: number): number => (Math.sin(t * 23.1 + n * 7) + Math.sin(t * 37.7 + n * 3.1) + Math.sin(t * 51.3 + n * 11)) / 3;
/** Moves in short sides of the canvas. power 1 = usual, every = seconds a round takes. */
export function loopOf(kind: string, t: number, every: number, power: number): { dx: number; dy: number; k: number; angle: number } {
  const s = Math.sin((t / Math.max(0.1, every)) * TAU), out = { dx: 0, dy: 0, k: 1, angle: 0 };
  switch (kind) {
    case 'Float': out.dy = -0.018 * power * s; break;
    case 'Pulse': out.k = 1 + 0.07 * power * s; break;
    case 'Swing': out.angle = 6 * power * s; break;
    case 'Circle': out.dx = 0.018 * power * s; out.dy = 0.018 * power * (1 - Math.cos((t / Math.max(0.1, every)) * TAU)); break;
    case 'Shake': { const u = (t * 3) / Math.max(0.1, every); out.dx = 0.006 * power * tremble(u, 1); out.dy = 0.006 * power * tremble(u, 2); out.angle = 1.2 * power * tremble(u, 3); break; }
    case 'Turn round': out.angle = ((t / Math.max(0.1, every)) * 360 * Math.sign(power || 1)) % 360; break;
  }
  return out;
}

export interface Place { x: number; y: number; size: number; angle: number }
/** Where the user put it: its own place, or on the way between two of its points. */
export function placeOf(e: ProjectElement, t: number): Place {
  const p = e.move?.path, at = t - e.start, own = { x: e.x, y: e.y, size: e.size, angle: e.angle ?? 0 };
  if (!p?.length) return own;
  const n = p.findIndex(m => m.t > at), a = p[n < 0 ? p.length - 1 : Math.max(0, n - 1)]!, b = n < 0 ? a : p[n]!, k = b.t > a.t ? ease(e.move!.feel ?? 'Smooth', (at - a.t) / (b.t - a.t)) : 0, mix = (x: number, y: number) => x + (y - x) * k;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), size: Math.max(0.05, mix(a.size, b.size)), angle: mix(a.angle, b.angle) };
}
export interface ThingPose extends Place { /** Beside its place, in short sides. */ dx: number; dy: number; sx: number; sy: number; alpha: number }
/** Drawn as a picture of its own that is placed anew for every moment. */
export const isMoved = (e: ProjectElement): boolean => !!e.angle || !!e.move && (e.move.path.length > 0 || [e.move.in, e.move.out, e.move.loop].some(x => !!x && x !== NONE));
export const IN_TIME = 0.6, EVERY = 3;
/** How a thing stands. live = while it plays and in the file; a preview that stands still shows it where the user put it. */
export function thingPose(e: ProjectElement, t: number, videoEnd: number, live = true): ThingPose {
  const out: ThingPose = { ...placeOf(e, t), dx: 0, dy: 0, sx: 1, sy: 1, alpha: 1 }, m = e.move;
  if (!m || !live) return out;
  const end = e.end < 0 ? videoEnd : e.end, len = Math.max(0.01, end - e.start), at = t - e.start;
  const on = (x?: string) => !!x && x !== NONE, inT = on(m.in) ? m.inTime ?? IN_TIME : 0, outT = on(m.out) ? m.outTime ?? IN_TIME : 0, fit = inT + outT > len ? len / (inT + outT) : 1;
  const add = (p: ReturnType<typeof poseOf>) => { out.dx += p.x * 0.12; out.dy += p.y * 0.12; out.sx *= p.sx; out.sy *= p.sy; out.angle += p.angle; out.alpha *= p.alpha; };
  if (inT && at < inT * fit) add(poseOf(m.in!, at / (inT * fit), false));
  if (outT && end - t < outT * fit) add(poseOf(m.out!, (end - t) / (outT * fit), true));
  if (on(m.loop)) { const l = loopOf(m.loop!, at, m.every ?? EVERY, m.power ?? 1); out.dx += l.dx; out.dy += l.dy; out.sx *= l.k; out.sy *= l.k; out.angle += l.angle; }
  return out;
}

// ---------------------------------------------------------------- the user's points
/** Closer than this to a point = that point is meant. */
export const NEAR = 0.12;
export const pointAt = (e: ProjectElement, t: number): MovePoint | undefined => {
  const at = t - e.start, p = e.move?.path ?? [], best = p.reduce<MovePoint | undefined>((b, m) => (!b || Math.abs(m.t - at) < Math.abs(b.t - at) ? m : b), undefined);
  return best && Math.abs(best.t - at) <= NEAR ? best : undefined;
};
const moveOf = (e: ProjectElement): NonNullable<ProjectElement['move']> => (e.move ??= { path: [] });
/** The point at this moment; a new one stands where the thing is now. */
export function addPoint(e: ProjectElement, t: number): MovePoint {
  const had = pointAt(e, t);
  if (had) return had;
  const p: MovePoint = { t: t - e.start, ...placeOf(e, t) }, m = moveOf(e);
  m.path = [...m.path, p].sort((a, b) => a.t - b.t);
  return p;
}
/** Put somewhere on the picture: with points, this moment gets one; else the thing itself goes there. */
export function putThing(e: ProjectElement, t: number, to: Partial<Place>): void {
  if (e.move?.path.length) { Object.assign(addPoint(e, t), to); return; }
  const { angle, ...rest } = to;
  Object.assign(e, rest);
  if (angle !== undefined) { if (angle) e.angle = angle; else delete e.angle; }
}
/** From its settings: the whole way goes along. */
export function shiftThing(e: ProjectElement, t: number, to: Partial<Place>): void {
  const path = e.move?.path ?? [], was = placeOf(e, t);
  if (!path.length) { putThing(e, t, to); return; }
  for (const m of path) for (const k of ['x', 'y', 'angle'] as const) if (to[k] !== undefined) m[k] += to[k]! - was[k];
  if (to.size !== undefined) for (const m of path) m.size *= to.size / was.size;
}
export function removePoint(e: ProjectElement, p: MovePoint): void { if (!e.move) return; if (e.move.path.length < 2) { stopPath(e, e.start + p.t); return; } e.move.path = e.move.path.filter(m => m !== p); }
/** No points any more: it stays where it is now. */
export function stopPath(e: ProjectElement, t: number): void { const at = placeOf(e, t); if (e.move) e.move.path = []; putThing(e, t, at); }
/** Another moment for a point, never past its neighbours. */
export function movePoint(e: ProjectElement, p: MovePoint, at: number): void {
  const list = e.move?.path ?? [], i = list.indexOf(p);
  if (i >= 0) p.t = clamp(at, i ? list[i - 1]!.t + NEAR * 2 : 0, i + 1 < list.length ? list[i + 1]!.t - NEAR * 2 : Infinity);
}
/** Its beginning was moved, not the thing itself: the points stay at their moments of the video. */
export function keepPoints(e: { start?: number; move?: ProjectElement['move'] }, was: number, path?: readonly MovePoint[]): void {
  if (!e.move?.path.length) return;
  const by = (e.start ?? 0) - was;
  e.move.path = (path ?? e.move.path).map(m => ({ ...m, t: m.t - by }));
}

// ---------------------------------------------------------------- the camera
export interface Shot { x: number; y: number; zoom: number; angle: number }
export type Side = 'from' | 'to';
const REST: Shot = { x: 0.5, y: 0.5, zoom: 1, angle: 0 };
export const shotOf = (e: Effect, side: Side): Shot => ({ x: e.num(side + 'X') / 100, y: e.num(side + 'Y') / 100, zoom: e.num(side + 'Zoom') / 100, angle: e.num(side + 'Turn') });
/** From one shot to another: the size grows evenly to the eye and one spot of the picture stays still on the way. */
function between(a: Shot, b: Shot, k: number): Shot {
  const zoom = a.zoom * (b.zoom / a.zoom) ** k, turn = 1 / b.zoom - 1 / a.zoom, w = Math.abs(turn) > 1e-3 ? (1 / zoom - 1 / a.zoom) / turn : k;
  return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, zoom, angle: a.angle + (b.angle - a.angle) * k };
}
/** What the camera sees at a time: the middle and the size of the picture it looks at. */
export function cameraAt(e: Effect, t: number, videoEnd: number): Shot {
  const whole = e.end < 0, end = whole ? videoEnd : e.end, len = Math.max(0.01, end - e.start), at = t - e.start, back = !whole && e.raw('back') === 'On' ? Math.min(0.8, len / 3) : 0;
  let s = between(shotOf(e, 'from'), shotOf(e, 'to'), ease(e.raw('feel'), at / Math.max(0.01, len - back)));
  if (back && at > len - back) s = between(s, REST, ease('Smooth', (at - len + back) / back));
  const shake = e.num('shake') / 100;
  if (shake) {
    const u = at * (e.num('speed') / 100) * 0.35, calm = Math.min(1, at / 0.3, whole ? 1 : (end - t) / 0.3), p = shake * Math.max(0, calm);
    s = { x: s.x + (0.02 * p * tremble(u, 1)) / s.zoom, y: s.y + (0.02 * p * tremble(u, 2)) / s.zoom, zoom: s.zoom * (1 + 0.05 * p), angle: s.angle + 1.2 * p * tremble(u, 3) };
  }
  return s;
}
/** Canvas in short sides. */
const sides = (doc: ProjectDocument): [number, number] => { const a = ratioOf(doc.metadata.aspectRatio); return [Math.max(a, 1), Math.max(1 / a, 1)]; };
export function cameraBox(doc: ProjectDocument, key: string, side: Side): EffectMask {
  const s = shotOf(resolveEffect(doc, key), side), [w, h] = sides(doc);
  return { ...newMask('rect'), x: s.x, y: s.y, w: w / s.zoom, h: h / s.zoom, angle: s.angle, feather: 0 };
}
export const MOST = 6;
export function shapeCamera(doc: ProjectDocument, key: string, side: Side, m: EffectMask): void {
  const [w] = sides(doc), zoom = clamp(w / m.w, 1, MOST), room = 0.5 / zoom, put = (k: string, v: number) => writeEffect(doc, key, side + k, String(Math.round(v * 100) / 100));
  put('Zoom', zoom * 100); put('X', clamp(m.x, room, 1 - room) * 100); put('Y', clamp(m.y, room, 1 - room) * 100); put('Turn', m.angle);
}
const shot = (from: Partial<Shot>, to: Partial<Shot>, more: Record<string, string> = {}): Record<string, string> => {
  const of = (side: Side, p: Partial<Shot>) => { const s = { ...REST, ...p }; return { [side + 'X']: String(s.x * 100), [side + 'Y']: String(s.y * 100), [side + 'Zoom']: String(s.zoom * 100), [side + 'Turn']: String(s.angle) }; };
  return { ...of('from', from), ...of('to', to), shake: '0', ...more };
};
/** One tap each. */
export const CAMERAS: Record<string, Record<string, string>> = {
  'Zoom in': shot({}, { zoom: 1.35 }), 'Zoom out': shot({ zoom: 1.35 }, {}), 'To a spot': shot({}, { zoom: 2 }),
  'Go right': shot({ zoom: 1.3, x: 0.39 }, { zoom: 1.3, x: 0.61 }), 'Go left': shot({ zoom: 1.3, x: 0.61 }, { zoom: 1.3, x: 0.39 }),
  'Go up': shot({ zoom: 1.3, y: 0.61 }, { zoom: 1.3, y: 0.39 }), 'Go down': shot({ zoom: 1.3, y: 0.39 }, { zoom: 1.3, y: 0.61 }),
  Tilt: shot({ zoom: 1.25, angle: -4 }, { zoom: 1.25, angle: 4 }), Shake: shot({}, {}, { shake: '50' }),
};
export const chooseCamera = (doc: ProjectDocument, key: string, name: string): void => { for (const [k, v] of Object.entries(CAMERAS[name]!)) writeEffect(doc, key, k, v); };
export const cameraName = (doc: ProjectDocument, key: string): string => { const e = resolveEffect(doc, key); return Object.keys(CAMERAS).find(n => Object.entries(CAMERAS[n]!).every(([k, v]) => Math.abs(e.num(k) - Number(v)) < 0.01)) ?? ''; };
/** A new camera move: over the whole video, or beside the ones there are 4 s from now. Gives its key. */
export function addCamera(doc: ProjectDocument, now: number): string {
  const more = effectKeys(doc, CAMERA).length > 0, key = addEffect(doc, CAMERA);
  resetEffect(doc, key);
  chooseCamera(doc, key, 'Zoom in');
  if (more) { const o = doc.overlays.find(x => (x.copy ? x.type + '~' + x.copy : x.type) === key)!; o.start = now; o.end = now + 4; }
  return key;
}
export { FEELS, type Feel };
