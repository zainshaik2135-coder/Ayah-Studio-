// The boxes that add something in the Others section: each shows what it adds, drawn as it is drawn on the video.
import type { ProjectDocument, ProjectElement } from '../model/document.ts';
import { STICKERS, newElement, surahOf } from '../rules/effects.ts';
import { drawElement } from '../render/captionDraw.ts';
import type { FrameInput } from '../render/compositor.ts';
import { el } from './kit.ts';

export type Pic = Pick<FrameInput, 'picture' | 'pictureSize' | 'serial' | 'back'> | null;
export interface SampleHost { doc(): ProjectDocument; still: Parameters<typeof drawElement>[5]; picture(): Pic }
type Ctx = CanvasRenderingContext2D;
const W = 168, H = 104;

/** The user's own picture over all of a box, else a quiet stand-in. */
function backdrop(g: Ctx, p: Pic, x: number, y: number, w: number, h: number): void {
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, '#5d7f93'); sky.addColorStop(1, '#c9a677');
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  if (!p?.picture || !p.pictureSize[0]) return;
  const [a, b] = p.pictureSize, k = Math.max(w / a, h / b);
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  try { g.drawImage(p.picture as CanvasImageSource, x + (w - a * k) / 2, y + (h - b * k) / 2, a * k, b * k); } catch { /* not there yet: the stand-in stays */ }
  g.restore();
}
function frame(g: Ctx, p: Pic): boolean {
  backdrop(g, p, 0, 0, W, H);
  g.fillStyle = '#000';
  g.filter = 'blur(1.5px)';
  g.beginPath(); g.rect(-9, -9, W + 18, H + 18); g.roundRect(15, 15, W - 30, H - 30, 14); g.fill('evenodd');
  g.filter = 'none';
  return true;
}
function picture(g: Ctx, p: Pic): boolean {
  g.save();
  g.translate(W / 2, H / 2); g.rotate(-0.07);
  g.beginPath(); g.roundRect(-46, -31, 92, 62, 7); g.fillStyle = '#f4f4f5'; g.fill();
  g.beginPath(); g.roundRect(-42, -27, 84, 54, 4); g.clip();
  backdrop(g, p, -42, -27, 84, 54);
  if (!p?.picture) { g.fillStyle = '#f3e6c4'; g.beginPath(); g.arc(20, -10, 7, 0, 7); g.fill(); g.fillStyle = '#39505c'; g.beginPath(); g.moveTo(-42, 27); g.lineTo(-14, -8); g.lineTo(6, 14); g.lineTo(18, 3); g.lineTo(42, 27); g.fill(); }
  g.restore();
  return true;
}
/** A thing as large as the box allows. False = its font or picture is still on the way. */
function thing(g: Ctx, h: SampleHost, look: Partial<ProjectElement>): boolean {
  const e: ProjectElement = { ...newElement(look.kind!), ...look, x: 0.5, y: 0.5, opacity: 1, size: 4, spin: 0, glow: 0 }, r = drawElement(null, h.doc(), e, W, H, h.still);
  if (!r) return false;
  e.size *= Math.min((W * 0.86) / r.w, (H * 0.8) / r.h);
  drawElement(g, h.doc(), e, W, H, h.still);
  return true;
}

export class Samples {
  readonly root = el('div.adds');
  private readonly boxes: { g: Ctx; draw: (g: Ctx) => boolean; done: boolean }[] = [];
  private readonly h: SampleHost;
  private seen = '';
  private last = 0;
  constructor(h: SampleHost, add: { thing(kind: ProjectElement['kind'], sticker?: (typeof STICKERS)[number]): void; frame(): void }) {
    this.h = h;
    const kind = (label: string, look: Partial<ProjectElement> & { kind: ProjectElement['kind'] }) => this.box(label, g => thing(g, h, look), () => add.thing(look.kind));
    kind('Surah', { kind: 'surah' });
    this.boxes[0]!.draw = g => thing(g, h, { kind: 'surah', surah: surahOf(h.doc(), newElement('surah')) || 1 });
    kind('Reciter', { kind: 'reciter', text: 'Reciter', arabic: 'القارئ' });
    kind('Text', { kind: 'text', text: 'Your text' });
    this.box('Picture', g => picture(g, h.picture()), () => add.thing('logo'));
    for (const s of STICKERS) this.box(s.name, g => thing(g, h, { ...s.look, kind: 'logo', mediaAssetId: s.id }), () => add.thing('logo', s));
    this.box('New frame', g => frame(g, h.picture()), () => add.frame());
    this.tick();
  }
  private box(label: string, draw: (g: Ctx) => boolean, act: () => void): void {
    const canvas = el<'canvas'>('canvas'), b = el<'button'>('button.tile', canvas, el('span', label));
    Object.assign(canvas, { width: W, height: H });
    b.type = 'button';
    b.onclick = act;
    this.root.append(b);
    this.boxes.push({ g: canvas.getContext('2d')!, draw, done: false });
  }
  /** Draws what is not there yet, and all of it once more for another surah or once the user's picture has come. */
  tick(): void {
    const now = performance.now();
    if (now - this.last < 300) return;
    this.last = now;
    const p = this.h.picture(), key = [surahOf(this.h.doc(), newElement('surah')), !!p?.picture, p?.pictureSize].join();
    if (key !== this.seen) { this.seen = key; for (const b of this.boxes) b.done = false; }
    for (const b of this.boxes) if (!b.done) { b.g.reset(); b.g.fillStyle = '#101012'; b.g.fillRect(0, 0, W, H); b.done = b.draw(b.g); }
  }
}
