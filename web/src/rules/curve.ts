// The film camera's line of words, bent (user 2026-12-27). Distances along the line stay what they are: words keep their
// spacing and size, each one is only put on the curve and turned with it. All in pixels of the canvas, angles in radians, clockwise.
export const LINE_SHAPES = ['Straight', 'Wave', 'Arch', 'Bowl', 'Circle', '3D inward', '3D outward'];
export interface Spot { x: number; y: number; a: number }
export interface Curve { /** The point of the straight line at x, on the curve. */ at(x: number): Spot; /** The middle of the straight line. */ y: number; round: boolean }
/** How long one wave is, in heights of the letters: about two pictures wide when the camera is close. */
const WAVE = 15, PARTS = 2048;
/** line = the straight one, y its middle, em = the size of the letters, amount 0..1. */
export function bend(shape: string, amount: number, line: { x: number; w: number }, y: number, em: number): Curve | null {
  if (!LINE_SHAPES.slice(1, 5).includes(shape) || amount <= 0 || !(line.w > 0) || !(em > 0)) return null;
  const right = line.x + line.w, mid = line.x + line.w / 2, turn = Math.min(line.w / (2.6 * em), amount * (shape === 'Circle' ? 5.8 : 2.6)) * (shape === 'Bowl' ? -1 : 1); // never so tight that letters meet
  const lean = shape === 'Wave' ? (x: number) => amount * 0.6 * Math.sin((2 * Math.PI * (x - right)) / (WAVE * em)) : (x: number) => (turn * (x - mid)) / line.w;
  const from = line.x - 4 * em, step = (line.w + 8 * em) / PARTS, xs = new Float64Array(PARTS + 1), ys = new Float64Array(PARTS + 1);
  for (let i = 0; i < PARTS; i++) { const a = lean(from + (i + 0.5) * step); xs[i + 1] = xs[i]! + Math.cos(a) * step; ys[i + 1] = ys[i]! + Math.sin(a) * step; }
  const raw = (x: number): [number, number] => { const p = Math.min(PARTS, Math.max(0, (x - from) / step)), i = Math.min(PARTS - 1, Math.floor(p)), k = p - i; return [xs[i]! + (xs[i + 1]! - xs[i]!) * k, ys[i]! + (ys[i + 1]! - ys[i]!) * k]; };
  const [mx, my] = raw(mid);
  return { at: x => { const [px, py] = raw(x); return { x: px - mx + mid, y: py - my + y, a: lean(Math.min(from + step * PARTS, Math.max(from, x))) }; }, y, round: shape === 'Circle' };
}
/** What the words from x0 to x1 take up when the picture is turned by `a`: middle (on the canvas) and size. */
export function reach(c: Curve, x0: number, x1: number, tall: number, a: number): { x: number; y: number; w: number; h: number } {
  const cos = Math.cos(a), sin = Math.sin(a); let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  for (let i = 0; i <= 24; i++) { const p = c.at(x0 + ((x1 - x0) * i) / 24), n = p.a; for (const s of [-tall / 2, tall / 2]) { const X = p.x - Math.sin(n) * s, Y = p.y + Math.cos(n) * s, u = cos * X + sin * Y, v = cos * Y - sin * X; l = Math.min(l, u); r = Math.max(r, u); t = Math.min(t, v); b = Math.max(b, v); } }
  const u = (l + r) / 2, v = (t + b) / 2;
  return { x: cos * u - sin * v, y: sin * u + cos * v, w: r - l, h: b - t };
}

// ---------------------------------------------------------------- in depth
// The line stays level but is pushed inward (or outward): words on a round wall, seen with real perspective (user 2026-12-27).
// The words are written flat; every point of the screen then asks where on the flat picture it looks (`flatOf`; the same sums in
// the shader `wall`, render/cameraFx.ts). The camera turns to the word that is said, so that one always faces the viewer.
// Lengths in widths of the picture, x and y from the axis: the middle of the wall and the height of the eye.
export interface Wall { /** 1 = inward: the sides come nearer; -1 = outward: they go away and round the edge. */ way: 1 | -1; bend: number }
export const wallOf = (shape: string, amount: number): Wall | null => (shape === LINE_SHAPES[5] ? { way: 1, bend: amount * 1.85 } : shape === LINE_SHAPES[6] ? { way: -1, bend: amount * 1.1 } : null);
/** How far the viewer stands from the wall. */
export const EYE_FAR = 0.6;
/** near = how close the camera is (1 = as it reads): from further away the wall is flatter, so the whole ayah can be read. */
export const wallRadius = (w: Wall, near: number): number => 0.5 / (w.bend * Math.min(1, Math.max(0.3, near)));
/** From the screen to the flat words; null = past the edge of the wall. */
export function flatOf(w: Wall, R: number, x: number, y: number): [number, number] | null {
  const D = EYE_FAR, mid = D - w.way * R, a = x * x + D * D, b = D * mid, d = b * b - a * (mid * mid - R * R);
  if (d < 0) return null;
  const t = (b + w.way * Math.sqrt(d)) / a;
  return t <= 0 ? null : [R * Math.atan2(t * x, w.way * (t * D - mid)), y * t];
}
/** From the flat words to the screen. */
export function onWall(w: Wall, R: number, s: number, y: number): [number, number] {
  const f = Math.min(1.5, Math.max(-1.5, s / R)), p = EYE_FAR / Math.max(0.1, EYE_FAR - w.way * R * (1 - Math.cos(f)));
  return [R * Math.sin(f) * p, y * p];
}
/** How much wider than the screen the flat words are written, at any distance (outward one sees round the wall). */
export function wallSpan(w: Wall): number {
  if (w.way > 0) return 1;
  let most = 0.5;
  for (let k = 0.3; k <= 1.001; k += 0.05) { const R = wallRadius(w, k); for (let x = 0.7; x > 0; x -= 0.005) { const q = flatOf(w, R, x, 0); if (q) { most = Math.max(most, q[0]); break; } } }
  return Math.min(1.8, most * 2);
}
/** The axis on the screen, in parts of it: where the words stand, the eye a little above them, so that the line bends visibly. */
export const wallAxis = (eye: readonly [number, number]): [number, number] => [eye[0], eye[1] + (0.5 - eye[1]) * 0.5 - 0.05];
