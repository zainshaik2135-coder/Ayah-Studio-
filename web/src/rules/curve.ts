// The film camera's line of words, bent (user 2026-12-27). Distances along the line stay what they are: words keep their
// spacing and size, each one is only put on the curve and turned with it. All in pixels of the canvas, angles in radians, clockwise.
export const LINE_SHAPES = ['Straight', 'Wave', 'Arch', 'Bowl', 'Circle', '3D inward', '3D outward', 'Spiral', 'From the depth', 'Floor', 'Dome', 'Layers', 'Carved'];
export interface Spot { x: number; y: number; a: number }
export interface Curve { /** The point of the straight line at x, on the curve. */ at(x: number): Spot; /** The middle of the straight line. */ y: number; round: boolean; /** One word to a row, going away on the floor. */ rows?: boolean }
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
export type WallKind = 'wall' | 'spiral' | 'dome' | 'floor' | 'carved';
export interface Wall { kind: WallKind; /** 1 = inward: the sides come nearer; -1 = outward: they go away and round the edge. */ way: 1 | -1; /** Round wall, spiral: how round. Dome: how far up one looks, floor: how flat it lies (radians). Carved: how thick. */ bend: number; /** Spiral: how much the line climbs on its way. */ slope: number }
export function wallOf(shape: string, amount: number): Wall | null {
  const make = (kind: WallKind, way: 1 | -1, bend: number): Wall => ({ kind, way, bend, slope: 0 });
  switch (shape) {
    case '3D inward': return make('wall', 1, amount * 1.85);
    case '3D outward': return make('wall', -1, amount * 1.1);
    case 'Spiral': return make('spiral', -1, 0.95 + amount * 1.3);
    case 'Dome': return make('dome', 1, 0.35 + amount * 0.8);
    case 'Floor': return make('floor', 1, 0.45 + amount * 0.75);
    case 'Carved': return make('carved', 1, amount * 0.14);
    default: return null;
  }
}
/** How far the viewer stands from the wall. */
export const EYE_FAR = 0.6;
/** near = how close the camera is (1 = as it reads): from further away the wall is flatter, so the whole ayah can be read. */
export const wallRadius = (w: Wall, near: number): number => (w.kind === 'wall' ? 0.5 / (w.bend * Math.min(1, Math.max(0.3, near))) : w.kind === 'spiral' ? 0.5 / w.bend : w.bend);
/** From the screen to the flat words (y goes down); null = past the edge. R = `wallRadius`. */
export function flatOf(w: Wall, R: number, x: number, y: number): [number, number] | null {
  const D = EYE_FAR;
  if (w.kind === 'carved') return [x, y];
  if (w.kind === 'floor') { const z = D + y * Math.tan(R); if (z <= 1e-3) return null; const t = D / z; return [t * x, (t * y) / Math.cos(R)]; }
  if (w.kind === 'dome') { const c = Math.cos(R), n = Math.sin(R), up = -y * c + D * n, z = D * c + y * n; return [D * c * Math.atan2(x, z), -D * (Math.atan2(up, Math.hypot(x, z)) - R)]; }
  const mid = D - w.way * R, a = x * x + D * D, b = D * mid, d = b * b - a * (mid * mid - R * R);
  if (d < 0) return null;
  const t = (b + w.way * Math.sqrt(d)) / a, s = R * Math.atan2(t * x, w.way * (t * D - mid));
  return t <= 0 ? null : [s, y * t - w.slope * s];
}
/** From the flat words to the screen. */
export function onWall(w: Wall, R: number, s: number, y: number): [number, number] {
  const D = EYE_FAR;
  if (w.kind === 'carved') return [s, y];
  if (w.kind === 'floor') { const k = D / Math.max(0.12, D - y * Math.sin(R)); return [s * k, y * Math.cos(R) * k]; }
  if (w.kind === 'dome') { const a = Math.min(2.7, Math.max(-2.7, s / (D * Math.cos(R)))), e = R - y / D, up = Math.sin(e), h = Math.cos(e) * Math.cos(a), z = Math.max(0.12, up * Math.sin(R) + h * Math.cos(R)); return [(Math.cos(e) * Math.sin(a) * D) / z, (-(up * Math.cos(R) - h * Math.sin(R)) * D) / z]; }
  const f = Math.min(1.5, Math.max(-1.5, s / R)), p = D / Math.max(0.1, D - w.way * R * (1 - Math.cos(f)));
  return [R * Math.sin(f) * p, (y + w.slope * s) * p];
}
/** How much wider than the screen the flat words are written, at any distance (outward one sees round the wall, in a dome all around). */
export function wallSpan(w: Wall): number {
  if (w.kind === 'dome') return Math.min(2.4, Math.max(1, 2 * EYE_FAR * Math.cos(w.bend) * 2.7));
  if (w.way > 0) return 1;
  let most = 0.5;
  for (let k = 0.3; k <= 1.001; k += 0.05) { const R = wallRadius(w, k); for (let x = 0.7; x > 0; x -= 0.005) { const q = flatOf(w, R, x, 0); if (q) { most = Math.max(most, q[0]); break; } } }
  return Math.min(1.8, most * 2);
}
/** The sheet the flat words are written on, in sizes of the picture: how wide, how much more above it, and how fine. ratio = width / height. */
export interface Paper { wide: number; up: number; fine: number }
export const paperOf = (w: Wall, ratio: number): Paper => ({ wide: wallSpan(w), up: w.kind === 'floor' ? Math.min(1.5, 1.7 * ratio) : 0, fine: w.kind === 'floor' ? 1.1 : w.kind === 'dome' ? 1.2 : w.way > 0 && w.kind === 'wall' ? 1.35 : 1.15 });
/** The axis on the screen, in parts of it: where the words stand, the eye a little above them, so that the line bends visibly. */
export const wallAxis = (eye: readonly [number, number], kind: WallKind = 'wall'): [number, number] => (kind === 'dome' || kind === 'floor' || kind === 'spiral' ? [eye[0], eye[1]] : kind === 'carved' ? [0.5, eye[1] - 0.3] : [eye[0], eye[1] + (0.5 - eye[1]) * 0.5 - 0.05]);
/** Words as steps of a road: each one on a row of its own, further up = further away. xs = their middles in the order they are said. */
export function rowsOf(xs: readonly number[], column: number, y: number, step: number, em: number): Curve {
  return { rows: true, round: false, y, at: x => {
    const n = xs.length; let k = 0;
    if (n && x < xs[n - 1]!) k = n - 1 + (xs[n - 1]! - x) / (1.3 * em); // the ayah number: one row further
    else for (let i = 0; i + 1 < n; i++) if (x <= xs[i]! && x >= xs[i + 1]!) { k = i + (xs[i]! - x) / Math.max(1e-6, xs[i]! - xs[i + 1]!); break; }
    return { x: column, y: y - k * step, a: 0 };
  } };
}
