// The stock clips themselves: fetched when a project needs them, kept in the browser, and drawn (with the melt from one to
// the next) on one canvas of the picture's shape. Preview and export both draw through `paint`.
import type { ProjectDocument } from '../model/document.ts';
import { MINE, scenesOf, shapeOf, showing, type Shot } from '../rules/footage.ts';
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
  const out = new Map<string, Blob>(), want = [...new Set(scenesOf(doc).map(s => s.clip))];
  for (let i = 0; i < want.length; i += 3) await Promise.all(want.slice(i, i + 3).map(async id => { out.set(id, await clipFile(doc, lib, id)); }));
  return out;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface Layer { source: CanvasImageSource; w: number; h: number }
/** Fills the canvas with the clip, cut at the sides where its shape differs; `over` lies on it as strongly as `mix`. */
export function paint(g: Ctx, under: Layer | null, over: Layer | null, mix: number): void {
  const { width: W, height: H } = g.canvas, one = (l: Layer, a: number) => { const k = Math.max(W / l.w, H / l.h); g.globalAlpha = a; g.drawImage(l.source, (W - l.w * k) / 2, (H - l.h * k) / 2, l.w * k, l.h * k); };
  g.imageSmoothingQuality = 'high';
  if (under) one(under, 1);
  if (over) one(over, under ? mix : 1);
  g.globalAlpha = 1;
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
  private lane(doc: ProjectDocument, s: Shot, key = s.scene + '@' + s.clip): Lane | null {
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
    if (Math.abs(off) > 0.35 && !el.seeking) el.currentTime = s.at;
    el.playbackRate = speed * (Math.abs(off) > 0.05 ? 1 - Math.max(-0.08, Math.min(0.08, off)) : 1);
    if (el.paused) void el.play().catch(() => {});
  }
  /** The picture at t, `w` x `h`; null while nothing of it is there yet. */
  picture(doc: ProjectDocument, t: number, w: number, h: number, playing: boolean, speed: number): { source: HTMLCanvasElement; serial: number } | null {
    const list = scenesOf(doc), { now, under, mix } = showing(doc, list, t), used = new Set<string>(), layer = (s: Shot | null, moving = playing): Layer | null => {
      if (!s) return null;
      const l = this.lane(doc, s);
      used.add(s.scene + '@' + s.clip);
      if (!l || l.failed) return null;
      this.follow(l, s, moving, speed);
      return l.el.readyState >= 2 && l.el.videoWidth ? { source: l.el, w: l.el.videoWidth, h: l.el.videoHeight } : null;
    };
    if (!now) return null;
    const below = layer(under), top = layer(now), next = list[now.scene + 1];
    if (next && next.start - t < 5) layer({ scene: now.scene + 1, clip: next.clip, at: 0, round: 0 }, false); // ready before its turn
    for (let i = 2; i < 5; i++) { const later = list[now.scene + i]; if (later) this.address(doc, later.clip); }
    for (const k of [...this.lanes.keys()]) if (!used.has(k)) this.drop(k);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; this.drawn = ''; }
    const key = [this.serial, now.scene, now.clip, mix.toFixed(3), !!below, !!top].join();
    if (key !== this.drawn && (below || top)) { this.drawn = key; paint(this.g, below, top, mix); this.count++; }
    return this.count ? { source: this.canvas, serial: 2e9 + this.count } : null; // not there yet: the last picture stays
  }
  private count = 0;
  close(): void { for (const k of [...this.lanes.keys()]) this.drop(k); }
}
