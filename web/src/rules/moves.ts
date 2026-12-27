// The user's own movement (web only): texts and pictures that come, float and go, and keyframes the user set on the picture
// (the camera: rules/camera.ts). Everything is worked out from the time alone, so preview and export give the same picture.
import type { MovePoint, ProjectElement } from '../model/document.ts';
import { FEELS, NONE, type Feel } from './effects.ts';
import { poseOf } from './motion.ts';
import { clamp } from './timeline.ts';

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
export const tremble = (t: number, n: number): number => (Math.sin(t * 23.1 + n * 7) + Math.sin(t * 37.7 + n * 3.1) + Math.sin(t * 51.3 + n * 11)) / 3;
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
/** Two points or more, all at one place, size and turn: nothing would be seen moving. */
export const standsStill = (e: ProjectElement): boolean => { const p = e.move?.path ?? [], a = p[0]; return p.length > 1 && p.every(m => Math.abs(m.x - a!.x) < 0.01 && Math.abs(m.y - a!.y) < 0.01 && Math.abs(m.size - a!.size) < 0.02 * a!.size && Math.abs(m.angle - a!.angle) < 1); };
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

export { FEELS, type Feel };
