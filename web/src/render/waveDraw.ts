// Highlight `Glow wave` on a 2D canvas: letters coloured up to the edge, and their light. The light is worked out on a small
// copy as fine as the letters are large, so preview and export show the same, and one word costs as much as ten.
import { litAt, type Edge } from '../rules/wave.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type RGB = [number, number, number];
const rgb = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** The colour across a piece from x to x + w: `from` to `to` with their opacity. One plain colour where the edge is not in it. */
export function shade(ctx: Ctx, e: Edge, x: number, w: number, rtl: boolean, soft: number, from: string, to: string, alphaFrom = 1): string | CanvasGradient {
  const a = rgb(from), b = rgb(to), at = (k: number) => litAt(e, rtl ? -(x + w * k) : x + w * k, soft), say = (k: number) => { const o = alphaFrom + (1 - alphaFrom) * k; return `rgba(${a.map((v, i) => Math.round(o ? (v * alphaFrom * (1 - k) + b[i]! * k) / o : v)).join(',')},${o.toFixed(4)})`; };
  const n = Math.min(24, Math.max(4, Math.ceil((w / soft) * 8))), k = Array.from({ length: n + 1 }, (_, i) => at(i / n));
  if (k.every(v => v < 0.002)) return say(0);
  if (k.every(v => v > 0.998)) return say(1);
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  k.forEach((v, i) => g.addColorStop(i / n, say(v)));
  return g;
}

/** Size of the letters on the small copy, and how strong its ever wider blurs are: close to the letters, then far around them. */
const EM = 28, PARTS = [0, 0.55, 0.4, 0.5, 1.1, 2.1, 3.6, 5.5], LEVELS = PARTS.length - 1, WHOLE = 2 ** LEVELS, MOST = 0.62; // however much light comes together, the letters stay brighter than it
let sheets: OffscreenCanvasRenderingContext2D[] = [], other: OffscreenCanvasRenderingContext2D | null = null;
/** Fine steps where the browser has them, so a faint wide light shows no rings. */
const sheet = (w: number, h: number): OffscreenCanvasRenderingContext2D => new OffscreenCanvas(w, h).getContext('2d', { colorType: 'float16' } as CanvasRenderingContext2DSettings) as OffscreenCanvasRenderingContext2D;
/** Draws the light of what `draw` draws (letters only, in the coordinates of ctx). `em` = size of the letters in them. */
export function light(ctx: Ctx, em: number, strength: number, draw: (g: OffscreenCanvasRenderingContext2D) => void): void {
  const t = ctx.getTransform(), W = ctx.canvas.width, H = ctx.canvas.height, k = Math.min(EM / Math.max(1e-3, em * Math.hypot(t.a, t.b)), 1600 / Math.max(W, H));
  const w = Math.ceil((W * k) / WHOLE) * WHOLE, h = Math.ceil((H * k) / WHOLE) * WHOLE;
  if (strength <= 0) return;
  strength /= MOST;
  if (sheets[0]?.canvas.width !== w || sheets[0].canvas.height !== h) { sheets = Array.from({ length: LEVELS + 1 }, (_, i) => sheet(w >> i, h >> i)); other = sheet(w, h); }
  const first = sheets[0]!;
  first.reset();
  first.setTransform(t.a * k, t.b * k, t.c * k, t.d * k, t.e * k, t.f * k);
  draw(first);
  for (let i = 1; i <= LEVELS; i++) { const g = sheets[i]!; g.reset(); g.imageSmoothingQuality = 'low'; g.drawImage(sheets[i - 1]!.canvas, 0, 0, w >> i, h >> i); }
  // From the widest to the closest: each is spread twice as large and the next one added.
  const add = (g: Ctx, from: OffscreenCanvas, sw: number, sh: number, dw: number, dh: number, much: number) => {
    const d = dw / sw / 2;
    for (let left = much; left > 0.002; left -= 1) for (const [x, y] of [[-d, -d], [d, -d], [-d, d], [d, d]] as const) { g.globalAlpha = Math.min(1, left) / 4; g.drawImage(from, 0, 0, sw, sh, x, y, dw, dh); }
  };
  for (let i = LEVELS; i > 1; i--) { // sheets[i] holds this blur with all wider ones: into the next finer sheet
    const g = sheets[i - 1]!, o = other!, sw = w >> i, sh = h >> i, dw = sw * 2, dh = sh * 2;
    o.reset(); o.globalCompositeOperation = 'lighter';
    if (i === LEVELS) { add(o, sheets[i]!.canvas, sw, sh, dw, dh, PARTS[i]! * strength); } else add(o, sheets[i]!.canvas, sw, sh, dw, dh, 1);
    o.globalAlpha = 1;
    for (let left = PARTS[i - 1]! * strength; left > 0.002; left -= 1) { o.globalAlpha = Math.min(1, left); o.drawImage(g.canvas, 0, 0); }
    g.reset(); g.drawImage(o.canvas, 0, 0, dw, dh, 0, 0, dw, dh);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = MOST;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sheets[1]!.canvas, 0, 0, w / k, h / k);
  ctx.restore();
}
