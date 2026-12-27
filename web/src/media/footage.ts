// The stock clips themselves: fetched when a project needs them, kept in the browser, and drawn (with the melt from one to
// the next) on one canvas of the picture's shape. Preview and export both draw through `paint`.
import type { ClipLook, ProjectDocument } from '../model/document.ts';
import { MINE, coming, isStill, lie, scenesOf, shapeOf, showing, type Shot } from '../rules/footage.ts';
import { eased, mixOf } from '../rules/transitions.ts';
import { mixPictures, sheet } from '../render/mixer.ts';
import { local } from '../cloud/config.ts';
import type { Library } from './library.ts';

const CACHE = 'ayah-footage-1';
/** Where the clips are: next to the app on this computer; another host once they are published. */
const BASE = 'footage/';
/** The clips are only on this computer so far: the published site does not offer them (template, box in Others). */
export const offered = local;
export const posterOf = (id: string): string => `${BASE}${id}.webp`;
const files = new Map<string, Promise<Blob>>(), ready = new Map<string, string>();

function fetchClip(name: string): Promise<Blob> {
  let p = files.get(name);
  if (!p) {
    p = (async () => {
      const url = BASE + name, kept = await caches.open(CACHE).catch(() => null), had = await kept?.match(url);
      if (had) return had.blob();
      const r = await fetch(url);
      if (!r.ok || !/^video\//.test(r.headers.get('content-type') ?? '')) throw new Error('A background clip could not be loaded. Check your internet connection and try again.');
      const copy = kept && r.clone(), blob = await r.blob();
      if (copy) await kept.put(url, copy).catch(() => {}); // no room: it still plays now
      return blob;
    })();
    files.set(name, p);
    p.catch(() => files.delete(name));
  }
  return p;
}
const nameOf = (id: string, doc: ProjectDocument): string => `${id}-${shapeOf(doc)}.mp4`;
export async function clipFile(doc: ProjectDocument, lib: Library, id: string): Promise<Blob> {
  if (!id.startsWith(MINE)) return fetchClip(nameOf(id, doc));
  const b = lib.blob(id.slice(MINE.length));
  if (!b) throw new Error('One of your own background clips is missing on this device. Choose another one.');
  return b;
}
/** Everything an export needs. */
export async function allClips(doc: ProjectDocument, lib: Library): Promise<Map<string, Blob>> {
  const out = new Map<string, Blob>(), want = [...new Set(scenesOf(doc).map(s => s.clip))].filter(id => !isStill(doc, id));
  for (let i = 0; i < want.length; i += 3) await Promise.all(want.slice(i, i + 3).map(async id => { out.set(id, await clipFile(doc, lib, id)); }));
  return out;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Look = Required<ClipLook>;
export interface Layer { source: CanvasImageSource; w: number; h: number; look: Look }
const graded = (l: Look): boolean => !!(l.dark || l.bright || l.contrast || l.colour || l.warm);
/** Light and colour, over a canvas that is full: only blend modes, which every browser has (Safari has no canvas filters). */
function grade(g: Ctx, l: Look): void {
  const { width: W, height: H } = g.canvas, over = (mode: GlobalCompositeOperation, colour: string, a: number) => { if (a <= 0) return; g.globalCompositeOperation = mode; g.globalAlpha = Math.min(1, a); g.fillStyle = colour; g.fillRect(0, 0, W, H); }, grey = (v: number) => { const n = Math.round(v * 255); return `rgb(${n},${n},${n})`; };
  if (l.bright > 0) over('color-dodge', grey(l.bright / 100 * 0.55), 1); else if (l.bright < 0) over('multiply', grey(1 + (l.bright / 100) * 0.7), 1);
  if (l.contrast > 0) { g.globalCompositeOperation = 'soft-light'; g.globalAlpha = l.contrast / 100; g.drawImage(g.canvas, 0, 0); } else over('source-over', '#808080', -l.contrast / 100 * 0.6);
  if (l.colour > 0) over('saturation', '#ff0000', l.colour / 100 * 0.5); else over('saturation', '#808080', -l.colour / 100);
  over('soft-light', l.warm > 0 ? '#ff8a1c' : '#1c78ff', Math.abs(l.warm) / 100 * 0.7);
  over('source-over', '#000000', l.dark / 100);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
}
/** Fills the canvas with the clip in its own colours. */
function lay(g: Ctx, l: Layer): void { const { width: W, height: H } = g.canvas, r = lie(l.w, l.h, W, H, l.look); g.imageSmoothingQuality = 'high'; g.drawImage(l.source, r.x, r.y, r.w, r.h); if (graded(l.look)) grade(g, l.look); }
/** During a change `over` comes over `under`, `mix` = how far it is (0..1). */
export function paint(g: Ctx, under: Layer | null, over: Layer | null, mix: number, change = 'melt'): void {
  const { width: W, height: H } = g.canvas, l = over ?? under;
  if (!under || !over) { if (l) lay(g, l); return; }
  const a = sheet(0, W, H), b = sheet(1, W, H), def = mixOf(change) ?? mixOf('melt')!;
  lay(a, under); lay(b, over);
  mixPictures(g, a.canvas, b.canvas, { id: def.id, p: eased(mix, over.look.ease), colour: over.look.tint || def.colour || '#000000' });
}

interface Lane { clip: string; url: string; el: HTMLVideoElement; seen: number; failed: boolean }
/** The footage in the preview. Silent; it follows the player's clock and never holds it up. */
export class FootagePlayer {
  onchange: () => void = () => {};
  onfail: (why: string) => void = () => {};
  /** Clips that are still on their way. */
  loading = 0;
  private readonly lib: Library;
  private readonly lanes = new Map<string, Lane>();
  private readonly canvas = document.createElement('canvas');
  private readonly g = this.canvas.getContext('2d', { alpha: false })!;
  private serial = 1;
  private drawn = '';
  private readonly asked = new Set<string>();
  constructor(lib: Library) { this.lib = lib; }

  private address(doc: ProjectDocument, id: string): string | null {
    if (id.startsWith(MINE)) return this.lib.url(id.slice(MINE.length));
    const name = nameOf(id, doc), have = ready.get(name);
    if (have) return have;
    if (!this.asked.has(name)) {
      this.asked.add(name);
      this.loading++;
      fetchClip(name).then(b => { ready.set(name, URL.createObjectURL(b)); }, (e: Error) => { setTimeout(() => { this.asked.delete(name); this.onchange(); }, 8000); this.onfail(e.message); }).finally(() => { this.loading--; this.onchange(); });
    }
    return null;
  }
  private lane(doc: ProjectDocument, s: Shot, key = s.id + '@' + s.clip): Lane | null {
    const url = this.address(doc, s.clip);
    let l = this.lanes.get(key);
    if (l && l.url !== url) { this.drop(key); l = undefined; }
    if (!l && url) {
      const el = document.createElement('video'), fresh = () => { this.serial++; this.onchange(); };
      l = { clip: s.clip, url, el, seen: 0, failed: false };
      const lane = l;
      Object.assign(el, { muted: true, playsInline: true, preload: 'auto', disableRemotePlayback: true });
      el.onseeked = el.onloadeddata = fresh;
      el.onerror = () => { lane.failed = true; };
      if ('requestVideoFrameCallback' in el) { const next = () => { fresh(); if (this.lanes.get(key) === lane) el.requestVideoFrameCallback(next); }; el.requestVideoFrameCallback(next); }
      el.src = url;
      el.currentTime = s.at;
      this.lanes.set(key, l);
    }
    return l ?? null;
  }
  private drop(key: string): void { const l = this.lanes.get(key); this.lanes.delete(key); if (l) { l.el.pause(); l.el.removeAttribute('src'); l.el.load(); } }
  private follow(l: Lane, s: Shot, playing: boolean, speed: number): void {
    const el = l.el, off = el.currentTime - s.at;
    if (el.readyState < 1) return;
    if (!playing) { if (!el.paused) el.pause(); if (!el.seeking && Math.abs(off) > 0.02) el.currentTime = s.at; return; }
    if (Math.abs(off) > 0.35 * Math.max(1, s.look.speed) && !el.seeking) el.currentTime = s.at;
    el.playbackRate = Math.max(0.1, Math.min(8, speed * s.look.speed)) * (Math.abs(off) > 0.05 ? 1 - Math.max(-0.08, Math.min(0.08, off)) : 1);
    if (el.paused) void el.play().catch(() => {});
  }
  /** The picture at t, `w` x `h`; null while nothing of it is there yet. */
  picture(doc: ProjectDocument, t: number, w: number, h: number, playing: boolean, speed: number): { source: HTMLCanvasElement; serial: number } | null {
    const list = scenesOf(doc), { now, under, mix, change } = showing(doc, list, t), used = new Set<string>(), layer = (s: Shot | null, moving = playing): Layer | null => {
      if (!s) return null;
      if (isStill(doc, s.clip)) { const p = this.lib.still(s.clip.slice(MINE.length)); return p && { source: p as CanvasImageSource, w: p.width, h: p.height, look: s.look }; }
      const l = this.lane(doc, s);
      used.add(s.id + '@' + s.clip);
      if (!l || l.failed) return null;
      this.follow(l, s, moving, speed);
      return l.el.readyState >= 2 && l.el.videoWidth ? { source: l.el, w: l.el.videoWidth, h: l.el.videoHeight, look: s.look } : null;
    };
    if (!now) return null;
    const below = layer(under), top = layer(now), at = list.findIndex(s => t < s.end);
    for (const s of coming(doc, list, t)) if (s.id !== under?.id) layer(s, false); // ready before its turn
    for (let i = 1; i < 5; i++) { const later = list[at + i]; if (later && !isStill(doc, later.clip)) this.address(doc, later.clip); }
    for (const k of [...this.lanes.keys()]) if (!used.has(k)) this.drop(k);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; this.drawn = ''; }
    const key = [this.serial, now.id, now.clip, mix.toFixed(3), change, !!below, !!top, JSON.stringify([now.look, under?.look])].join();
    if (key !== this.drawn && (below || top)) { this.drawn = key; paint(this.g, below, top, mix, change); this.count++; }
    return this.count ? { source: this.canvas, serial: 2e9 + this.count } : null; // not there yet: the last picture stays
  }
  private count = 0;
  close(): void { for (const k of [...this.lanes.keys()]) this.drop(k); }
}
