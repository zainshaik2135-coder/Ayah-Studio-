// Both timelines: the playhead stands still in the middle and time slides under it. Drag = scrub with a glide, pinch or
// ctrl + wheel = zoom, tap = select, grips = trim. Moving things works as in CapCut on a computer: a mouse takes them at
// once, a finger after a still hold of 0.3 s (its swipe scrolls); the block follows the pointer, a box shows where it
// lands, a line where a new layer opens; let go, everything glides to its place. Drawn on a canvas: long projects stay smooth.
import { CapKind, MediaKind, clipEnd, duration, findMedia, gain, type Caption, type MediaAsset, type ProjectDocument, type TimelineClip } from '../model/document.ts';
import { hasGap, wordCount, wordEdges, wordEnds } from '../rules/captions.ts';
import { Fling, MAX_PPS, MIN_PPS, clamp, clock, layerCount, overlaps, tickStep, videoAt, type Edge } from '../rules/timeline.ts';
import { landing } from '../rules/layers.ts';
import type { Run } from '../quran/quran.ts';
import { PEAKS_PER_SECOND, type Library } from '../media/library.ts';
import { el, iconButton, iconPaths, type IconName } from './kit.ts';

const C = { back: '#141416', lane: '#1b1b20', row: '#17171b', edge: '#26262d', fill: '#2a2a30', lit: '#34343b', text: '#f4f4f5', soft: '#a1a1aa', muted: '#71717a', accent: '#689677', head: '#8dbb9b', audio: '#22344a', audioLit: '#2a4059', wave: '#5d8fc4', words: '#35594a', cell: '#3b6252', cellOn: '#5a9579', phrase: '#3e3e46', quiet: '#222228', thing: '#4a4263', thingOn: '#61568a', check: '#e6b450', fx: '#5c4631', fxOn: '#7a5c3d' };
const FONT = '"inter-regular", system-ui, sans-serif';

export interface Drag { move(time: number, y: number, x: number): void; end(commit: boolean): void; scroll?: boolean }
/** The surah name, reciter, own texts, logos and effects: blocks in layers of their own (row 0 = the top one = in
 *  front), on both timelines. end -1 = to the end. */
export interface Thing { id: string; start: number; end: number; name: string; icon: IconName; effect: boolean; row: number; /** The moments of its own points. */ marks?: readonly number[]; /** A stock clip: these lie without holes and change places. */ clip?: boolean; /** No grips: its keyframes are its ends (the camera). */ bare?: boolean; poster?: string; /** The template brought it. */ made?: boolean }
export interface Things {
  things(): readonly Thing[]; /** The project's end. */ last(): number;
  thing(): string | null; pickThing(id: string | null): void; trimThing(id: string, edge: Edge): Drag | null;
  /** One of its keyframes: gone to, or moved to another moment. */ tapMark(id: string, i: number): void; dragMark(id: string, i: number): Drag | null;
  /** It was taken (it is selected, nothing plays on), and where it was let go: fresh = in a new row before `row`. */
  holdThing(id: string): void; moveThing(id: string, start: number, end: number, row: number, fresh: boolean): void;
}
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
export const THING = 28;
/** px a held thing has to go before that direction counts: up or down never changes its time by accident. */
const STILL = 12;
export const rowCount = (list: readonly Thing[]): number => list.reduce((n, e) => Math.max(n, e.row + 1), 0);
export interface Clock { time(): number; from(): number; to(): number; begin(): void; scrub(t: number): void; done(): void }

interface Hit { grip?: () => Drag | null; /** The edge a grip holds: it keeps its distance to the finger. */ edge?: number; /** After a hold, with a mouse too. */ drag?: () => Drag | null; tap?: () => void }
abstract class TimeCanvas {
  readonly root = el('div.timeline');
  readonly canvas = el<'canvas'>('canvas');
  pps = 16;
  dirty = true;
  protected g: CanvasRenderingContext2D;
  protected w = 0;
  protected h = 0;
  protected readonly clock: Clock;
  protected drag: Drag | null = null;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private readonly fling = new Fling();
  private mode: 'none' | 'wait' | 'scrub' | 'rows' | 'pinch' | 'drag' = 'none';
  private start = { x: 0, y: 0, t: 0, id: -1, mouse: false };
  private pinch = { span: 1, pps: 16 };
  private hold = 0;
  /** Takes what the finger rests on; null once it was taken or let go. */
  private lift: (() => void) | null = null;
  private since = 0;
  private pointer = { x: 0, y: 0 };
  private wheeling = 0;
  private shownTime = -1;

  constructor(clock: Clock, label: string) {
    this.clock = clock;
    this.root.append(this.canvas);
    this.canvas.ariaLabel = label;
    this.canvas.tabIndex = 0;
    this.g = this.canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(this.root);
    const c = this.canvas;
    c.addEventListener('pointerdown', e => this.down(e));
    c.addEventListener('pointermove', e => this.moved(e));
    c.addEventListener('pointerup', e => this.up(e, true));
    c.addEventListener('pointercancel', e => this.up(e, false));
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => this.wheel(e), { passive: false });
    c.addEventListener('keydown', e => { if (e.key === 'Escape' && this.drag) this.stopDrag(false); });
  }
  private resize(): void {
    const r = this.root.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * d));
    this.canvas.height = Math.max(1, Math.round(r.height * d));
    this.g.setTransform(d, 0, 0, d, 0, 0);
    this.dirty = true;
    this.draw();
  }
  x(t: number): number { return this.w / 2 + (t - this.clock.time()) * this.pps; }
  t(x: number): number { return this.clock.time() + (x - this.w / 2) / this.pps; }
  get busy(): boolean { return this.mode !== 'none' || this.fling.active; }

  /** What lies under a point. grip = starts at once; drag = needs a hold. */
  protected abstract hit(x: number, y: number): Hit;
  protected abstract paint(g: CanvasRenderingContext2D): void;
  protected rows(_dy: number): boolean { return false; }
  /** Near the top or bottom of the layers while something is dragged: how hard they scroll along (-1..1). */
  protected push(_y: number): number { return 0; }

  private down(e: PointerEvent): void {
    if (e.button > 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.at(e);
    this.fingers.set(e.pointerId, p);
    if (this.fingers.size === 2) {
      clearTimeout(this.hold);
      this.stopDrag(false);
      const [a, b] = [...this.fingers.values()];
      this.pinch = { span: Math.max(20, Math.hypot(a!.x - b!.x, a!.y - b!.y)), pps: this.pps };
      if (this.mode !== 'scrub') this.clock.begin();
      this.mode = 'pinch';
      return;
    }
    if (this.fingers.size > 2) return;
    if (this.fling.active) { this.fling.stop(); this.mode = 'scrub'; } else this.mode = 'wait';
    this.fling.stop();
    this.start = { ...p, t: this.clock.time(), id: e.pointerId, mouse: e.pointerType === 'mouse' };
    this.pointer = p;
    this.fling.sample(e.timeStamp / 1000, -p.x);
    const h = this.hit(p.x, p.y);
    if (h.grip) {
      const make = h.grip, off = h.edge === undefined ? 0 : this.t(p.x) - h.edge;
      this.grab(() => { const d = make(); return d && { ...d, move: (t, y, x) => d.move(t - off, y, x), end: ok => d.end(ok) }; });
      return;
    }
    this.since = e.timeStamp;
    const make = h.drag;
    this.lift = make ? () => { this.lift = null; clearTimeout(this.hold); if (this.mode === 'wait') { navigator.vibrate?.(12); this.grab(make); } } : null;
    if (make && !this.start.mouse) this.hold = window.setTimeout(() => this.lift?.(), 300);
  }
  private grab(make: () => Drag | null): void { this.drag = make(); this.mode = this.drag ? 'drag' : 'none'; this.dirty = true; }
  private at(e: PointerEvent | WheelEvent): { x: number; y: number } { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  private moved(e: PointerEvent): void {
    const p = this.at(e);
    if (!this.fingers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') { const h = this.hit(p.x, p.y); this.canvas.style.cursor = h.grip ? 'ew-resize' : h.tap ? 'pointer' : 'grab'; }
      return;
    }
    const before = this.fingers.get(e.pointerId)!;
    this.fingers.set(e.pointerId, p);
    if (this.mode === 'pinch') {
      const [a, b] = [...this.fingers.values()];
      if (a && b) this.zoom(this.pinch.pps * (Math.hypot(a.x - b.x, a.y - b.y) / this.pinch.span));
      return;
    }
    if (e.pointerId !== this.start.id) return;
    this.pointer = p;
    const dx = p.x - this.start.x, dy = p.y - this.start.y;
    if (this.mode === 'wait' && this.start.mouse && Math.hypot(dx, dy) > 4 && this.lift) { this.lift(); this.canvas.style.cursor = 'grabbing'; }
    if (this.mode === 'wait' && !this.start.mouse && e.timeStamp - this.since >= 300 && Math.hypot(before.x - this.start.x, before.y - this.start.y) <= 10) this.lift?.(); // the page was busy when the hold was over
    if (this.mode === 'wait' && Math.hypot(dx, dy) > (this.start.mouse ? 4 : 8)) {
      clearTimeout(this.hold);
      if (Math.abs(dy) > Math.abs(dx) * 0.75 && this.rows(0)) this.mode = 'rows';
      else { this.mode = 'scrub'; this.clock.begin(); this.start.t = this.clock.time(); if (!this.start.mouse) this.start.x = p.x; }
    }
    if (this.mode === 'drag') this.drag?.move(this.t(p.x), p.y, p.x);
    else if (this.mode === 'rows') this.rows(before.y - p.y);
    else if (this.mode === 'scrub') { const r = this.canvas.getBoundingClientRect(), all = e.getCoalescedEvents?.() ?? []; for (const q of all.length ? all : [e]) this.fling.sample(q.timeStamp / 1000, r.left - q.clientX); this.clock.scrub(this.start.t - (p.x - this.start.x) / this.pps); }
    this.dirty = true;
  }
  private up(e: PointerEvent, commit: boolean): void {
    if (!this.fingers.delete(e.pointerId)) return;
    clearTimeout(this.hold);
    if (this.mode === 'pinch') { if (this.fingers.size === 0) { this.mode = 'none'; this.clock.done(); } return; }
    if (e.pointerId !== this.start.id) return;
    const mode = this.mode;
    this.mode = 'none';
    if (mode === 'drag') this.stopDrag(commit);
    else if (mode === 'scrub') { if (!commit || !this.fling.start(e.timeStamp / 1000)) this.clock.done(); }
    else if (mode === 'wait' && commit) {
      const p = this.at(e), h = this.hit(p.x, p.y);
      if (h.tap) h.tap();
    }
    this.dirty = true;
  }
  protected stopDrag(commit: boolean): void { const d = this.drag; this.drag = null; if (this.mode === 'drag') this.mode = 'none'; d?.end(commit); this.dirty = true; }
  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { this.zoom(this.pps * Math.exp(-e.deltaY * 0.004)); return; }
    if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && this.rows(e.deltaY)) { this.dirty = true; return; }
    if (!this.wheeling) this.clock.begin();
    clearTimeout(this.wheeling);
    this.wheeling = window.setTimeout(() => { this.wheeling = 0; this.clock.done(); }, 160);
    this.clock.scrub(this.clock.time() + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / this.pps);
  }
  zoom(pps: number): void { this.pps = clamp(pps, MIN_PPS, MAX_PPS); this.dirty = true; }

  /** Once per screen frame. */
  tick(dt: number): void {
    if (this.fling.active) { this.clock.scrub(this.clock.time() + this.fling.step(dt) / this.pps); if (!this.fling.active) this.clock.done(); }
    if (this.mode === 'drag' && this.drag?.scroll) { // near an edge the timeline goes along
      const x = this.pointer.x, zone = Math.min(56, this.w / 5), push = Math.abs(x - this.start.x) <= STILL ? 0 : x < zone ? (x - zone) / zone : x > this.w - zone ? (x - this.w + zone) / zone : 0, up = Math.abs(this.pointer.y - this.start.y) > STILL ? this.push(this.pointer.y) : 0;
      if (push) this.clock.scrub(this.clock.time() + (push * 420 * dt) / this.pps);
      if ((up && this.rows(up * 300 * dt)) || push) { this.drag.move(this.t(x), this.pointer.y, x); this.dirty = true; }
    }
    const now = this.clock.time();
    if (now !== this.shownTime || this.dirty) { this.shownTime = now; this.draw(); }
  }
  /** Whatever moves the time ends here, and says so: the player would wait for ever. */
  stop(): void {
    const moving = this.mode === 'scrub' || this.mode === 'pinch' || this.fling.active || !!this.wheeling;
    this.fling.stop(); this.fingers.clear(); clearTimeout(this.hold); clearTimeout(this.wheeling); this.wheeling = 0; this.stopDrag(false); this.mode = 'none';
    if (moving) this.clock.done();
  }
  private draw(): void {
    if (!(this.w > 0 && this.h > 0)) return;
    const now = performance.now();
    this.step = CALM.matches ? 1 : 1 - Math.exp(-Math.min(34, now - this.drawn) / 45); // settled in about 0.15 s
    this.drawn = now;
    this.dirty = false;
    this.g.clearRect(0, 0, this.w, this.h);
    this.paint(this.g);
  }
  private drawn = 0;
  private step = 1;
  /** Where things are drawn now, on their way to where they belong: the row, and px beside their time. */
  private readonly shown = new Map<string, { row: number; dx: number }>();
  protected glide(id: string, row: number): { row: number; dx: number } {
    const s = this.shown.get(id);
    if (!s) { const n = { row, dx: 0 }; this.shown.set(id, n); return n; }
    s.row += (row - s.row) * this.step;
    s.dx -= s.dx * this.step;
    if (Math.abs(row - s.row) < 0.01) s.row = row;
    if (Math.abs(s.dx) < 0.5) s.dx = 0;
    if (s.row !== row || s.dx) this.dirty = true;
    return s;
  }
  /** Let go: from under the pointer it glides on. */
  protected glideFrom(id: string, row: number, dx: number): void { this.shown.set(id, { row, dx }); this.dirty = true; }

  /** shift = what to add to project time to get this timeline's own. */
  protected paintThings(g: CanvasRenderingContext2D, h: Things, y: number, shift: number, row = THING, part: 'all' | 'lying' | 'held' = 'all'): void {
    const list = h.things(), on = h.thing(), q = this.lifted, held = q && list.find(e => e.id === q.id), tall = Math.max(2, row - Math.min(4, row * 0.15));
    const blocks = (part === 'held' ? [] : [...list]).filter(e => e !== held).sort((a, b) => Number(a.id === on) - Number(b.id === on)).map(e => ({ e, ghost: false, ...this.glide(e.id, e.row) }));
    if (q && held) {
      if (q.fresh) { if (part !== 'lying') this.opening(g, y + q.row * row - 2); }
      else if (part !== 'held') { const a = this.x(q.start + shift); this.slot(g, a, y + q.row * row, this.x((q.end < 0 ? Math.max(h.last(), q.start + 0.5) : q.end) + shift) - a - 1, tall); }
      if (part !== 'lying') blocks.push({ e: { ...held, start: q.x, end: q.x + this.lengthOf(h, held) }, ghost: true, row: clamp(q.y, -0.8, rowCount(list) - 0.2), dx: 0 });
    }
    for (const { e, ghost, row: at, dx } of blocks) {
      const a = this.x(e.start + shift) + dx, b = this.x((e.end < 0 ? Math.max(h.last(), e.start + 0.5) : e.end) + shift) + dx, top = y + at * row, w = Math.max(3, b - a - 1), lit = e.id === on;
      let left = a + 7;
      if (a > this.w + 20 || b < -20) continue;
      g.save();
      g.globalAlpha *= ghost ? 0.85 : 1;
      g.beginPath();
      g.roundRect(a, top, w, tall, Math.min(6, tall / 3));
      g.fillStyle = e.effect ? (lit ? C.fxOn : C.fx) : lit ? C.thingOn : C.thing;
      g.fill();
      g.save();
      g.clip();
      const px = Math.min(12, tall * 0.62);
      if (px > 4) {
        const pic = e.poster ? this.poster(e.poster) : null, wide = pic ? Math.min(w, (tall * pic.naturalWidth) / pic.naturalHeight) : 0;
        if (pic) { g.drawImage(pic, 0, 0, (pic.naturalWidth * wide * pic.naturalHeight) / (tall * pic.naturalWidth), pic.naturalHeight, a, top, wide, tall); left = a + wide + 6; }
        this.icon(g, e.icon, left, top + (tall - px) / 2, px, C.text);
        g.fillStyle = C.text; g.font = `${Math.min(11, px)}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillText(e.name, left + px + 6, top + tall / 2 + 0.5);
      }
      if (e.made && w > 14 && tall > 8) { g.beginPath(); g.arc(a + w - 7, top + 7, 2.5, 0, 7); g.fillStyle = C.head; g.fill(); g.beginPath(); g.roundRect(a, top, w, tall, Math.min(6, tall / 3)); }
      g.restore();
      if (e.marks?.length && tall > 8) { // the points of its way
        const d = Math.min(4.5, tall / 4);
        for (const m of e.marks) { const x = this.x((ghost ? m - (held?.start ?? 0) + e.start : m) + shift) + dx, y0 = top + tall / 2; if (x < a - 1 || x > a + w + 1) continue; g.save(); g.translate(x, y0); g.rotate(Math.PI / 4); g.fillStyle = C.head; g.strokeStyle = '#101012'; g.lineWidth = 1.5; g.fillRect(-d, -d, d * 2, d * 2); g.strokeRect(-d, -d, d * 2, d * 2); g.restore(); }
        g.beginPath(); g.roundRect(a, top, w, tall, Math.min(6, tall / 3));
      }
      if (lit) { g.strokeStyle = C.text; g.lineWidth = 2; g.stroke(); if (!q && !e.bare) this.grips(g, a, a + w, top, tall); }
      g.restore();
    }
  }
  private readonly posters = new Map<string, HTMLImageElement>();
  private poster(url: string): HTMLImageElement | null {
    let i = this.posters.get(url);
    if (!i) { i = new Image(); i.onload = () => { this.dirty = true; }; i.src = url; this.posters.set(url, i); }
    return i.complete && i.naturalWidth ? i : null;
  }
  /** The place something held lands in. */
  protected slot(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    g.beginPath(); g.roundRect(x + 0.5, y + 0.5, Math.max(3, w - 1), h - 1, Math.min(6, h / 3));
    g.fillStyle = '#2d3833'; g.fill(); g.strokeStyle = C.accent; g.lineWidth = 1; g.stroke();
  }
  /** The line where a new layer opens. */
  protected opening(g: CanvasRenderingContext2D, y: number): void { g.fillStyle = C.head; g.fillRect(0, clamp(y - 1, 1, this.h - 3), this.w, 2); }
  /** The text, logo or effect that is held: where it would land (fresh = a new layer opens before `row`), and x, y = the time and row it hangs at. */
  protected lifted: { id: string; start: number; end: number; row: number; fresh: boolean; x: number; y: number } | null = null;
  private lengthOf(h: Things, e: Thing): number { return (e.end < 0 ? Math.max(h.last(), e.start + 0.5) : e.end) - e.start; }
  /** Free in time and across the layers, as the app's sub-layers: nothing snaps, nothing else moves until it is let go.
   *  One that goes on to the end keeps doing so: moved right it starts later, moved left past the start it ends sooner. */
  private liftThing(h: Things, e: Thing, shift: number, grab: number, y0: number, rowAt: (y: number) => number): Drag {
    const deep = rowAt(y0) - e.row;
    h.holdThing(e.id);
    this.lifted = { id: e.id, start: e.start, end: e.end, row: e.row, fresh: false, x: e.start, y: e.row };
    return {
      scroll: true,
      move: (t, y) => {
        const list = h.things(), n = rowCount(list), last = h.last(), long = this.lengthOf(h, e), by = t - shift - grab - e.start, to = e.start + (Math.abs(by * this.pps) < STILL ? 0 : by), at = rowAt(y);
        if (e.clip) { // it takes the place of the clip under the pointer
          const under = list.filter(o => o.clip).find(o => t - shift < o.end) ?? e, o = Math.abs(by * this.pps) < STILL ? e : under;
          this.lifted = { id: e.id, start: o.start, end: o.end, row: e.row, fresh: false, x: e.start + by, y: at - deep };
          return;
        }
        const start = clamp(to, 0, Math.max(0, last - (e.end < 0 ? 0.2 : long))), end = e.end >= 0 ? start + long : to < 0 ? Math.max(0.2, last + to) : -1, until = end < 0 ? Infinity : end;
        const land = landing(at, n, e.row, !list.some(o => o.id !== e.id && o.row === e.row), row => list.some(o => o.id !== e.id && o.row === row && start < o.start + this.lengthOf(h, o) - 1e-6 && o.start < until - 1e-6));
        this.lifted = { id: e.id, start, end, ...land, x: e.start + by, y: at - deep };
      },
      end: ok => {
        const q = this.lifted;
        this.lifted = null;
        if (!q) return;
        if (!e.clip || !ok) this.glideFrom(e.id, q.y, (q.x - (ok ? q.start : e.start)) * this.pps);
        if (!ok) return;
        if (!q.fresh && q.row === e.row && q.start === e.start && q.end === e.end) h.pickThing(e.id); /* a slow click */ else h.moveThing(e.id, q.start, q.end, q.row, q.fresh);
      },
    };
  }
  protected hitThings(h: Things, x: number, y: number, top0: () => number, shift: number, height = THING): Hit | null {
    const list = h.things(), t = this.t(x) - shift, rowAt = (v: number) => (v - top0()) / height, row = Math.floor(rowAt(y)), end = (e: Thing) => (e.end < 0 ? Math.max(h.last(), e.start + 0.5) : e.end);
    const on = list.find(e => e.id === h.thing());
    for (const e of on ? [on, ...list] : list) if (e.row === row && e.marks?.length) {
      const d = e.marks.map(m => Math.abs(this.x(m + shift) - x)), i = d.indexOf(Math.min(...d));
      if (d[i]! <= 8) return { tap: () => h.tapMark(e.id, i), drag: () => h.dragMark(e.id, i) };
    }
    if (on && on.row === row && !on.bare) {
      const a = this.x(on.start + shift), b = this.x(end(on) + shift);
      if (x >= a - 28 && x <= a + 2) return { edge: on.start + shift, grip: () => h.trimThing(on.id, 'start') };
      if (x >= b - 2 && x <= b + 28) return { edge: end(on) + shift, grip: () => h.trimThing(on.id, 'end') };
    }
    const e = list.find(q => q.row === row && t >= q.start && t < end(q));
    return e ? { tap: () => h.pickThing(e.id), drag: () => this.liftThing(h, e, shift, t - e.start, y, rowAt) } : null;
  }

  protected ruler(g: CanvasRenderingContext2D, y: number, from: number, to: number, shift: number): void {
    if (to <= from) return;
    const step = tickStep(this.pps), a = Math.max(0, Math.floor((this.t(-40) - shift) / step) * step), b = Math.min(to - shift, this.t(this.w + 40) - shift);
    g.fillStyle = C.muted;
    g.font = `10px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let t = a; t <= b + 1e-6; t += step) g.fillText(step < 1 && t % 1 ? clock(t) + '.5' : clock(t), this.x(t + shift), y);
  }
  protected grips(g: CanvasRenderingContext2D, x0: number, x1: number, y: number, h: number): void {
    for (const [x, left] of [[x0 - 16, true], [x1, false]] as const) {
      g.fillStyle = C.text;
      g.beginPath();
      g.roundRect(x, y, 16, h, left ? [Math.min(6, h / 3), 0, 0, Math.min(6, h / 3)] : [0, Math.min(6, h / 3), Math.min(6, h / 3), 0]);
      g.fill();
      g.fillStyle = C.back;
      g.fillRect(x + 7, y + h * 0.3, 2, h * 0.4);
    }
  }
  protected wave(g: CanvasRenderingContext2D, peaks: Float32Array, top: number, x0: number, x1: number, y: number, h: number, sourceAt: (x: number) => number, level = 1): void {
    const a = Math.max(0, Math.floor(x0)), b = Math.min(this.w, Math.ceil(x1)), mid = y + h / 2;
    g.beginPath();
    for (let x = a; x < b; x += 2) {
      const i = Math.floor(sourceAt(x) * PEAKS_PER_SECOND), j = Math.max(i + 1, Math.floor(sourceAt(x + 2) * PEAKS_PER_SECOND));
      let p = 0;
      for (let k = Math.max(0, i); k < j && k < peaks.length; k++) p = Math.max(p, peaks[k]!);
      const v = Math.max(0.5, (p / top) * h * 0.46 * level);
      g.rect(x, mid - v, 1.4, v * 2);
    }
    g.fill();
  }
  private tops = new WeakMap<Float32Array, number>();
  protected top(p: Float32Array): number { let t = this.tops.get(p); if (!t) { t = 0.01; for (const v of p) if (v > t) t = v; this.tops.set(p, t); } return t; }
  private paths = new Map<IconName, readonly [Path2D, Path2D]>();
  protected icon(g: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, colour: string): void {
    let p = this.paths.get(name);
    if (!p) this.paths.set(name, (p = iconPaths(name)));
    g.save();
    g.translate(x, y);
    g.scale(size / 24, size / 24);
    g.strokeStyle = g.fillStyle = colour;
    g.lineWidth = 1.8;
    g.lineCap = g.lineJoin = 'round';
    g.stroke(p[0]);
    g.fill(p[1]);
    g.restore();
  }
}

// ---------------------------------------------------------------- the project's timeline
export interface MainHost extends Clock, Things {
  doc(): ProjectDocument; lib: Library; selected(): string | null; select(id: string | null): void;
  /** Choosing what to caption: a tap picks, nothing moves. */ picking(): boolean; pick(c: TimelineClip): void;
  /** The change into this clip, touched between the two. */ openCut(id: string): void;
  trim(id: string, edge: Edge): Drag | null; reorder(id: string, to: number): void; moveAudio(id: string, start: number, layer: number, fresh: boolean): void;
}
const LANE = 26, LANE_H = 56, ROWS = 90, ROW = 48, ROW_H = 44, FULL = 200;

export class MainTimeline extends TimeCanvas {
  private readonly host: MainHost;
  private scrollY = 0;
  private tiles: { id: string; to: number; x: number } | null = null;
  /** The sound that is held: as `lifted`. */
  private ghost: { id: string; start: number; row: number; fresh: boolean; x: number; y: number } | null = null;
  constructor(host: MainHost) { super(host, 'Timeline'); this.host = host; }

  /** The cuts with a button between their clips: all with a transition, the others where there is room. */
  private cutsShown(): TimelineClip[] { const d = this.host.doc(), v = d.videoClips; return d.footage ? [] : v.filter((c, i) => i > 0 && (c.transition || Math.min(duration(c), duration(v[i - 1]!)) * this.pps > 44)); }

  /** 1 = full size. A low timeline draws everything smaller, down to thin lines; from FULL px on it only gets more room. */
  private get k(): number { return clamp(this.h / Math.min(FULL, ROWS + rowCount(this.host.things()) * THING + Math.max(1, layerCount(this.host.doc())) * ROW), 0.15, 1); }
  /** Under the pictures: first the texts and logos, then the sounds. */
  private get above(): number { return rowCount(this.host.things()) * THING * this.k; }
  private get lane(): number { return LANE * this.k; }
  private get laneH(): number { return LANE_H * this.k; }
  private get top0(): number { return ROWS * this.k; }
  private get rowGap(): number { return ROW * this.k; }
  private get rowH(): number { return ROW_H * this.k; }
  private rowY(layer: number, above = this.above): number { return this.top0 + above + layer * this.rowGap - this.scrollY; }
  protected override rows(dy: number): boolean {
    const max = this.deep;
    if (!max && !this.scrollY) return false;
    this.scrollY = clamp(this.scrollY + dy, 0, max);
    return true;
  }
  /** How far the layers scroll; while something is dragged there is room for one new layer more. */
  private get deep(): number { return Math.max(0, this.above + (layerCount(this.host.doc()) + (this.ghost || this.lifted ? 1 : 0)) * this.rowGap - (this.h - this.top0)); }
  protected override push(y: number): number { const zone = Math.min(56, (this.h - this.top0) / 4); return y < this.top0 + zone ? Math.max(-1, (y - this.top0 - zone) / zone) : y > this.h - zone ? Math.min(1, (y - this.h + zone) / zone) : 0; }
  private clipAt(x: number, y: number): TimelineClip | undefined {
    const doc = this.host.doc(), t = this.t(x);
    if (y >= this.lane && y < this.lane + this.laneH) return videoAt(doc, t);
    if (y < this.top0) return undefined;
    const layer = Math.floor((y - this.top0 - this.above + this.scrollY) / this.rowGap);
    return doc.audioClips.find(c => c.layerIndex === layer && t >= c.timelineStart - 4 / this.pps && t < clipEnd(c) + 4 / this.pps);
  }
  protected hit(x: number, y: number): Hit {
    const doc = this.host.doc(), sel = [...doc.videoClips, ...doc.audioClips].find(c => c.id === this.host.selected());
    if (sel && !this.host.picking() && this.host.lib.has(sel.mediaAssetId)) {
      const video = doc.videoClips.includes(sel), y0 = video ? this.lane : this.rowY(sel.layerIndex), h = video ? this.laneH : this.rowH;
      if (y >= y0 && y <= y0 + h && (video || y >= this.top0)) {
        const a = this.x(sel.timelineStart), b = this.x(clipEnd(sel));
        if (x >= a - 30 && x <= a + 2) return { edge: sel.timelineStart, grip: () => this.host.trim(sel.id, 'start') };
        if (x >= b - 2 && x <= b + 30) return { edge: clipEnd(sel), grip: () => this.host.trim(sel.id, 'end') };
      }
    }
    const thing = y >= this.top0 && !this.host.picking() ? this.hitThings(this.host, x, y, () => this.top0 - this.scrollY, 0, THING * this.k) : null;
    if (thing) return thing;
    const between = !this.host.picking() && Math.abs(y - this.lane - this.laneH / 2) < 14 && this.cutsShown().find(q => Math.abs(this.x(q.timelineStart) - x) < 12);
    if (between) return { tap: () => this.host.openCut(between.id) };
    const c = this.clipAt(x, y);
    if (!c) return y < this.lane ? { tap: () => { this.host.begin(); this.host.scrub(this.t(x)); this.host.done(); } } : { tap: () => { this.host.select(null); this.host.pickThing(null); } };
    if (this.host.picking()) return { tap: () => this.host.pick(c) };
    const tap = () => this.host.select(this.host.selected() === c.id ? null : c.id), video = doc.videoClips.includes(c);
    if (video && doc.videoClips.length < 2) return { tap }; // nowhere to go: a drag over it scrolls
    return { tap, drag: () => { this.host.select(c.id); return video ? this.reorderDrag(c) : this.audioDrag(c, x, y); } };
  }
  private tileSize(n: number): number { return clamp((this.w - 32) / n, 28, 60); }
  private reorderDrag(c: TimelineClip): Drag | null {
    const n = this.host.doc().videoClips.length;
    if (n < 2) return null;
    const from = this.host.doc().videoClips.indexOf(c);
    this.tiles = { id: c.id, to: from, x: this.w / 2 };
    return {
      move: (_t, _y, x) => { const s = this.tileSize(n); this.tiles = { id: c.id, x, to: clamp(Math.floor((x - (this.w - n * s) / 2) / s), 0, n - 1) }; },
      end: ok => { const to = this.tiles?.to ?? from; this.tiles = null; if (ok && to !== from) this.host.reorder(c.id, to); },
    };
  }
  private audioDrag(c: TimelineClip, x: number, y0: number): Drag {
    const rowAt = (y: number) => (y - this.top0 - this.above + this.scrollY) / this.rowGap, grab = this.t(x) - c.timelineStart, from = c.layerIndex, was = c.timelineStart, deep = rowAt(y0) - from;
    this.ghost = { id: c.id, start: was, row: from, fresh: false, x: was, y: from };
    return {
      scroll: true,
      move: (t, y) => {
        const doc = this.host.doc(), by = t - grab - was, start = Math.max(0, was + (Math.abs(by * this.pps) < STILL ? 0 : by)), at = rowAt(y);
        this.ghost = { id: c.id, start, x: was + by, y: at - deep, ...landing(at, layerCount(doc), from, !doc.audioClips.some(o => o.id !== c.id && o.layerIndex === from), row => overlaps(doc, row, start, start + duration(c), c.id)) };
      },
      end: ok => {
        const q = this.ghost;
        this.ghost = null;
        if (!q) return;
        this.glideFrom(c.id, q.y, (q.x - (ok ? q.start : was)) * this.pps);
        if (ok && (q.fresh || q.row !== from || q.start !== was)) this.host.moveAudio(c.id, q.start, q.row, q.fresh);
      },
    };
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const doc = this.host.doc(), sel = this.host.selected(), layers = layerCount(doc);
    this.scrollY = clamp(this.scrollY, 0, this.deep);
    g.save();
    g.beginPath();
    g.rect(0, this.top0 - 2, this.w, this.h);
    g.clip();
    if (this.tiles) g.globalAlpha = 0.3;
    const above = this.glide('#rows', rowCount(this.host.things())).row * THING * this.k, q = this.ghost, moved = q && doc.audioClips.find(c => c.id === q.id);
    for (let i = 0; i < layers; i++) { g.fillStyle = C.row; g.fillRect(0, this.rowY(i, above), this.w, this.rowH); }
    if (q && moved) { if (!q.fresh) this.slot(g, this.x(q.start), this.rowY(q.row, above), duration(moved) * this.pps, this.rowH); }
    const drawAudio = (c: TimelineClip) => { const at = this.glide(c.id, c.layerIndex); this.clip(g, doc, c, this.x(c.timelineStart) + at.dx, this.rowY(at.row, above), duration(c) * this.pps, this.rowH, c.id === sel, 1); };
    doc.audioClips.filter(c => c.id !== sel && c !== moved).forEach(drawAudio);
    doc.audioClips.filter(c => c.id === sel && c !== moved).forEach(drawAudio);
    this.paintThings(g, this.host, this.top0 - this.scrollY, 0, THING * this.k, 'lying');
    g.restore();

    g.fillStyle = C.lane;
    g.fillRect(0, this.lane, this.w, this.laneH);
    g.fillStyle = C.edge;
    g.fillRect(0, this.lane, this.w, 1);
    g.fillRect(0, this.lane + this.laneH - 1, this.w, 1);
    const end = this.host.to();
    if (end > 0 && this.k > 0.5) this.ruler(g, 13 * this.k, 0, end, 0);
    const v = doc.videoClips;
    if (this.tiles) {
      const s = this.tileSize(v.length), x0 = (this.w - v.length * s) / 2, rest = v.filter(c => c.id !== this.tiles!.id);
      rest.forEach((c, i) => this.clip(g, doc, c, x0 + (i >= this.tiles!.to ? i + 1 : i) * s, this.lane + 1, s - 2, this.laneH - 2, false, 1, true));
      this.clip(g, doc, v.find(c => c.id === this.tiles!.id)!, this.tiles.x - s / 2, this.lane - 2, s - 2, this.laneH - 2, true, 0.9, true);
    } else {
      const one = (c: TimelineClip) => this.clip(g, doc, c, this.x(c.timelineStart), this.lane + 1, duration(c) * this.pps, this.laneH - 2, c.id === sel, 1);
      v.filter(c => c.id !== sel).forEach(one);
      v.filter(c => c.id === sel).forEach(one);
      for (const c of this.cutsShown()) { const x = this.x(c.timelineStart); g.fillStyle = c.transition ? C.text : '#8b8b95'; g.beginPath(); g.roundRect(x - 9, this.lane + this.laneH / 2 - 9, 18, 18, 5); g.fill(); this.icon(g, 'transition', x - 6, this.lane + this.laneH / 2 - 6, 12, C.back); }
    }
    // what is held, and the line of a new layer, lie over everything: the video row too
    this.paintThings(g, this.host, this.top0 - this.scrollY, 0, THING * this.k, 'held');
    if (q && moved) {
      if (q.fresh) this.opening(g, this.rowY(q.row, above) - 2);
      this.clip(g, doc, moved, this.x(q.x), this.rowY(clamp(q.y, -0.8, layers - 0.2), above), duration(moved) * this.pps, this.rowH, true, 0.85);
    }
    const x = this.w / 2;
    g.fillStyle = '#e8e8ec';
    g.beginPath();
    g.roundRect(x - 7, 0, 14, 14, [3, 3, 7, 7]);
    g.fill();
    g.fillRect(x - 1, 12, 2, this.h);
  }

  private clip(g: CanvasRenderingContext2D, doc: ProjectDocument, c: TimelineClip, x: number, y: number, w: number, h: number, on: boolean, alpha: number, tile = false): void {
    if (x > this.w + 20 || x + w < -20) return;
    const m = findMedia(doc, c.mediaAssetId), missing = !m || !this.host.lib.has(m.id), audio = m?.kind === MediaKind.Audio, inner = Math.max(1, w - 1);
    g.save();
    g.globalAlpha *= alpha;
    g.save();
    g.beginPath();
    g.roundRect(x, y, inner, h, 6);
    g.clip();
    g.fillStyle = missing ? C.quiet : audio ? (on ? C.audioLit : C.audio) : on ? C.lit : C.fill;
    g.fillRect(x, y, inner, h);
    let seen = false;
    if (!missing && m && !audio) {
      const p = this.host.lib.frame(m, c.sourceIn);
      if (p) { seen = true; const pw = (p.width / p.height) * h; for (let px = x + Math.max(0, Math.floor(-x / pw)) * pw; px < Math.min(this.w, x + inner); px += pw) g.drawImage(p, px, y, pw, h); }
    }
    if (!missing && m && audio && !tile) { const p = this.host.lib.peaks(m); if (p) { g.fillStyle = C.wave; g.globalAlpha *= gain(c) ? 1 : 0.35; this.wave(g, p, this.top(p), x, x + inner, y, h, px => c.sourceIn + (px - x) / this.pps, 0.3 + 0.7 * gain(c)); } }
    // Captions of a clip show as a strip along its foot.
    if (!tile) for (const cap of doc.manualCaptions) {
      if (cap.mediaId !== c.id || cap.end <= c.sourceIn || cap.start >= c.sourceOut || cap.kind === CapKind.Silence) continue;
      const a = x + (Math.max(cap.start, c.sourceIn) - c.sourceIn) * this.pps, b = x + (Math.min(cap.end, c.sourceOut) - c.sourceIn) * this.pps;
      g.fillStyle = C.accent;
      g.fillRect(a, y + h - Math.min(9, h * 0.2), Math.max(1, b - a - 1), Math.min(8, h * 0.18));
    }
    const name = missing ? 'Missing media' : m!.fileName, kind: IconName = missing ? 'warning' : audio ? 'audio' : m!.kind === MediaKind.Image ? 'image' : 'video', left = x + 7;
    const mid = Math.min(13, h / 2);
    if (inner > 26 && h >= 11) {
      g.shadowColor = '#000'; g.shadowBlur = seen || audio ? 3 : 0;
      this.icon(g, gain(c) || m?.kind === MediaKind.Image ? kind : 'mute', left, y + mid - Math.min(6.5, h * 0.35), Math.min(13, h * 0.7), C.text);
      g.fillStyle = C.text;
      g.font = `11px ${FONT}`;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      if (x + inner - left > 60) g.fillText(name, left + 18, y + mid, Math.max(10, x + inner - left - 24));
      g.shadowBlur = 0;
    }
    g.restore();
    g.strokeStyle = on ? C.text : C.back;
    g.lineWidth = on ? 2 : 1;
    g.beginPath();
    g.roundRect(x + 0.5, y + 0.5, Math.max(1, inner - 1), h - 1, 6);
    g.stroke();
    if (on && !tile && !missing && !this.ghost && !this.host.picking()) this.grips(g, x, x + inner, y, h);
    g.restore();
  }
}

// ---------------------------------------------------------------- the captioned media's timeline
export interface CaptionHost extends Clock, Things {
  /** Media time minus project time. */ shift(): number;
  blocks(): readonly Caption[]; runs(c: Caption): Run[]; units(c: Caption): [number, number][];
  translation: ((c: Caption) => string) | null; peaks(): Float32Array | null;
  /** The segment being recited now, growing up to the playhead. */ growing(): number | null;
  /** Settings tabs: only picks who a setting reaches. */ compact(): boolean; reached(c: Caption): boolean;
  selected(): string | null; word(): number; select(id: string | null, word: number): void;
  trim(id: string, cut: number, side: Edge): Drag | null;
}
export class CaptionTimeline extends TimeCanvas {
  private readonly host: CaptionHost;
  constructor(host: CaptionHost) { super(host, 'Caption timeline'); this.host = host; this.pps = 64; }
  /** Everything always fits: a low timeline shows it all smaller, a high one gives the captions more room. Nothing scrolls up or down. */
  private lanes(): { ruler: number; wave: number; top: number; h: number; tr: number; things: number; row: number } {
    const n = rowCount(this.host.things()), compact = this.host.compact(), line = !compact && this.host.translation ? 24 : 0, k = Math.min(1, this.h / ((compact ? 44 : 104 + line) + n * THING));
    const row = THING * k, things = n * row, tr = line * k, rest = this.h - things - tr - 5 * k;
    if (compact) return { ruler: 0, wave: 0, top: 4 * k, h: Math.max(1, Math.min(110, rest - 4 * k)), tr: 0, things, row };
    const ruler = k > 0.6 ? 20 : 0, h = Math.max(1, Math.min(110, (rest - ruler) * 0.52));
    return { ruler: ruler / 2, wave: ruler, top: rest - h, h, tr, things, row };
  }
  /** Edges of the drawn words of the selected caption, or null when it has none of its own. */
  private cells(c: Caption): { from: number; to: number; cut: number }[] | null {
    if (this.host.compact() || c.id !== this.host.selected()) return null;
    const u = this.host.units(c);
    if (u.length < 2) return null;
    const e = wordEdges(c), ends = wordEnds(c, e);
    return u.map(([a, b]) => ({ from: e[a]!, to: ends[b]!, cut: a }));
  }
  protected hit(x: number, y: number): Hit {
    const { top, h, tr, things, row } = this.lanes(), host = this.host, blocks = host.blocks(), sel = blocks.find(c => c.id === host.selected());
    const foot = this.h - things;
    if (things && y >= foot) return this.hitThings(host, x, y, () => this.h - this.lanes().things, host.shift(), row) ?? { tap: () => host.pickThing(null) };
    const near = y >= top - 6 && y <= top + h + (things ? 2 : 6);
    if (sel && near && !host.compact()) {
      const cells = this.cells(sel), w = host.word(), cell = cells?.[w];
      const a = this.x(cell ? cell.from : sel.start), b = this.x(cell ? cell.to : sel.end), next = cells?.[w + 1];
      if (x >= a - 28 && x <= a + 2) return { edge: cell ? cell.from : sel.start, grip: () => host.trim(sel.id, cell ? cell.cut : 0, 'start') };
      if (x >= b - 2 && x <= b + 28) return { edge: cell ? cell.to : sel.end, grip: () => host.trim(sel.id, next ? next.cut : 0, 'end') };
    }
    const t = this.t(x), c = near ? blocks.find(b => t >= b.start && t < b.end) : undefined;
    if (!c) return y < top ? { tap: () => { if (host.compact()) host.select(null, -1); else { host.begin(); host.scrub(t); host.done(); } } } : { tap: () => host.select(null, -1) };
    return {
      tap: () => {
        const w = this.cells(c)?.findIndex(k => t >= k.from && t < k.to) ?? -1;
        if (c.id !== host.selected()) host.select(c.id, -1); else if (w >= 0 && w !== host.word()) host.select(c.id, w); else host.select(w >= 0 ? c.id : null, -1);
      },
    };
  }
  protected paint(g: CanvasRenderingContext2D): void {
    const L = this.lanes(), host = this.host, from = host.from(), to = host.to(), p = host.peaks(), x0 = this.x(from), x1 = this.x(to);
    if (L.ruler) this.ruler(g, L.ruler, from, to, from);
    if (!host.compact() && p && L.top - L.wave > 6) { g.fillStyle = '#4d4d58'; this.wave(g, p, this.top(p), x0, x1, L.wave, L.top - L.wave - 2, x => this.t(x)); }
    if (!host.compact()) { g.fillStyle = '#1b1b20'; g.fillRect(Math.max(0, x0), L.top, Math.min(this.w, x1) - Math.max(0, x0), L.h); }
    if (L.things) this.paintThings(g, host, this.h - L.things, host.shift(), L.row);
    const grow = host.growing(), now = this.w / 2;
    if (grow !== null) { const a = this.x(grow); g.fillStyle = '#2d3833'; g.beginPath(); g.roundRect(a, L.top, Math.max(0, now - a), L.h, 8); g.fill(); }
    const sel = host.selected(), order = [...host.blocks()].sort((a, b) => Number(a.id === sel) - Number(b.id === sel));
    for (const c of order) {
      const a = this.x(c.start), b = this.x(c.end), w = Math.max(2, b - a - 1), on = c.id === sel;
      if (a > this.w || b < 0) continue;
      g.save();
      if (host.compact() && !host.reached(c)) g.globalAlpha = 0.45;
      g.save();
      g.beginPath();
      g.roundRect(a, L.top, w, L.h, Math.min(8, w / 2));
      g.fillStyle = c.kind === CapKind.Words ? C.words : c.kind === CapKind.Phrase ? C.phrase : C.quiet;
      g.fill();
      g.clip();
      const cells = this.cells(c), runs = c.kind === CapKind.Silence ? [] : host.runs(c), size = Math.min(22, L.h * 0.48);
      if (cells) {
        cells.forEach((k, i) => {
          const ka = this.x(k.from), kb = this.x(k.to);
          g.fillStyle = i === host.word() ? C.cellOn : C.cell;
          g.fillRect(ka, L.top, kb - ka - 1, L.h);
          if (runs[i]) this.text(g, [runs[i]!], ka, kb - ka, L.top, L.h, size);
        });
      } else if (runs.length) this.text(g, runs, a, w, L.top, L.h, size);
      else if (w > 34) { g.fillStyle = C.muted; g.font = `10px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(w > 46 ? 'Silence' : '...', a + w / 2, L.top + L.h / 2); }
      if (c.letters && !host.compact()) { // where each letter of every word starts (Nano's MFA)
        const e = wordEdges(c), ends = wordEnds(c, e);
        g.fillStyle = C.head;
        c.letters.forEach((l, i) => { const ka = this.x(e[i]!), long = this.x(ends[i]!) - ka; if (long > 18) for (let n = 2; n < l.length; n += 2) if (l[n + 1]! > 0 && l[n + 1]! < 1) g.fillRect(ka + l[n + 1]! * long, L.top + L.h - 9, 1.5, 9); });
      }
      if (c.doubts?.length && !host.compact()) { g.fillStyle = C.check; g.beginPath(); g.arc(a + Math.min(9, w / 2), L.top + 9, 4, 0, 7); g.fill(); }
      g.restore();
      if (on) {
        g.strokeStyle = C.text; g.lineWidth = 2; g.beginPath(); g.roundRect(a + 1, L.top + 1, Math.max(1, w - 2), L.h - 2, Math.min(8, w / 2)); g.stroke();
        const k = cells?.[host.word()];
        if (!host.compact()) this.grips(g, k ? this.x(k.from) : a, k ? this.x(k.to) : a + w, L.top, L.h);
      }
      if (L.tr > 12 && c.kind !== CapKind.Silence && w > 12) {
        const text = host.translation?.(c) ?? '';
        if (text) {
          g.beginPath(); g.roundRect(a, L.top + L.h + 2, w, Math.max(1, L.tr - 1), Math.min(6, L.tr / 3)); g.fillStyle = C.fill; g.fill(); g.clip();
          g.fillStyle = C.soft; g.font = `11px ${FONT}, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
          g.fillText(text, a + 6, L.top + L.h + 3 + (L.tr - 2) / 2);
        }
      }
      g.restore();
    }
    g.fillStyle = C.head;
    g.fillRect(now - 1, 0, 2, this.h);
  }
  /** Words right to left, made smaller until they fit; too small to read = without the ayah's number, else none. */
  private text(g: CanvasRenderingContext2D, runs: readonly Run[], x: number, w: number, y: number, h: number, size: number): void {
    const widths = (px: number) => runs.map(r => { g.font = `${px}px "${r.font}"`; return g.measureText(r.text).width + px * 0.14; });
    if (size < 5) return;
    let ws = widths(size), total = ws.reduce((a, b) => a + b, 0);
    if (total > w - 6) { const full = size; size *= (w - 6) / total; if (size < 7) { const bare = runs.filter(r => !r.marker); if (bare.length && bare.length < runs.length) this.text(g, bare, x, w, y, h, full); return; } ws = widths(size); total = ws.reduce((a, b) => a + b, 0); }
    let at = x + w / 2 + total / 2;
    g.fillStyle = C.text;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    runs.forEach((r, i) => {
      g.font = `${size}px "${r.font}"`;
      const m = g.measureText(r.text);
      g.fillText(r.text, at - ws[i]! / 2, y + h / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      at -= ws[i]!;
    });
  }
}
/** Zoom with the mouse: - and + over a timeline (computers; fingers pinch). */
export function zoomButtons(of: () => TimeCanvas): HTMLElement {
  return el('div.zoom', iconButton('Zoom out (-)', 'minus', () => of().zoom(of().pps / 1.4)), iconButton('Zoom in (+)', 'plus', () => of().zoom(of().pps * 1.4)));
}
export { hasGap, wordCount };
export type { MediaAsset };
