// The film camera's line of words, bent (user 2026-12-27). Distances along the line stay what they are: words keep their
// spacing and size, each one is only put on the curve and turned with it. All in pixels of the canvas, angles in radians, clockwise.
export const LINE_SHAPES = ['Straight', 'Wave', 'Arch', 'Bowl', 'Circle'];
export interface Spot { x: number; y: number; a: number }
export interface Curve { /** The point of the straight line at x, on the curve. */ at(x: number): Spot; /** The middle of the straight line. */ y: number; round: boolean }
/** How long one wave is, in heights of the letters: about two pictures wide when the camera is close. */
const WAVE = 15, PARTS = 2048;
/** line = the straight one, y its middle, em = the size of the letters, amount 0..1. */
export function bend(shape: string, amount: number, line: { x: number; w: number }, y: number, em: number): Curve | null {
  if (!LINE_SHAPES.includes(shape) || shape === LINE_SHAPES[0] || amount <= 0 || !(line.w > 0) || !(em > 0)) return null;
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
