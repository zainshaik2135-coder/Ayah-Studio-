// The settings tabs of the captions screen (style, effects, transition, word by word, templates) and the Text tool.
// All built from the rules' own lists: a new setting or effect needs no code here.
import { CapKind, type Caption, type EffectMask, type Placement, type ProjectDocument, type ProjectElement, type Target } from '../model/document.ts';
import { FIELDS, FONTS, GROUPS, fieldsIn, hasOwn, look, resetStyle, resolveStyle, styleToAll, writeStyle, type Field } from '../rules/style.ts';
import {
  EFFECTS, ELEMENT_LABEL, HIGHLIGHTS, NONE, FLOWER, EARPHONES, PERSON, STICKERS, changePicture, TEMPLATES, TRANSITION, TRANSITIONS, WORDS, activeEffects, addEffect, applyPreset, capturePreset, chooseTemplate, effectDef, effectKey, effectKeys, effectLabel, effectType, originalTemplate, removeEffect, newElement, picksTarget, resetEffect,
  TEXT_ONLY, TOGETHER, VIDEO_ONLY, REPLACED, addFrame, closeFrame, frameIn, isFrame, newMask, resolveEffect, setEffect, setLayer, surahOf, usesColour, writeEffect, type Effect, type EffectDef, type Preset,
} from '../rules/effects.ts';
import { poseOf, type Part } from '../rules/motion.ts';
import { clock } from '../rules/timeline.ts';
import type { Layout } from '../render/captionDraw.ts';
import { Compositor, type FrameInput } from '../render/compositor.ts';
import { HAFS, SCRIPTS, fontReady, quran, scriptOf } from '../quran/quran.ts';
import { store } from '../media/store.ts';
import { Modal, button, choices, colourRow, confirmBox, el, fieldRow, icon, iconButton, notice, numberRow, pickList, row, show, textRow, toggle, toast } from './kit.ts';

export interface PanelHost {
  doc(): ProjectDocument;
  /** The caption the user selected; the playhead never chooses one. */ current(): Caption | null;
  mark(): void; edited(): void; play(part: Part): void; playing(): boolean;
  layout(): Layout | null; place(p: Placement, all: boolean): void;
  /** The surah name, reciter, own texts, logos. */ elements: ElementHost;
  /** The effect whose settings show (its box stands on the picture), '' = none. */ effectChosen(type: string): void;
  picture(): Pick<FrameInput, 'picture' | 'pictureSize' | 'serial' | 'back'> | null; pickColour(done: (hex: string) => void): void;
}
export type Scope = 'all' | 'one';
/** Rebuilds a panel without anything in it jumping back to its start. */
export function keepScroll(body: HTMLElement, build: () => void): void {
  const at = () => { const seen = new Map<string, number>(); return [body, ...body.querySelectorAll<HTMLElement>('.chips, .tiles, .tabs')].map(e => { const k = e === body ? '' : e.className, n = seen.get(k) ?? 0; seen.set(k, n + 1); return [k + n, e] as const; }); };
  const was = new Map(at().map(([k, e]) => [k, [e.scrollLeft, e.scrollTop] as const]));
  build();
  for (const [k, e] of at()) { const p = was.get(k); if (p) { e.scrollLeft = p[0]; e.scrollTop = p[1]; } }
}

/** Boxes that scroll by themselves inside a panel: at their end the panel goes on, in the same swipe or turn of the wheel. */
function passOn(boxes: HTMLElement): void {
  const body = () => boxes.closest('.panel:not(.inline)')?.querySelector<HTMLElement>(':scope > .panel-body') ?? null, stuck = (dy: number) => (dy > 0 ? boxes.scrollTop >= boxes.scrollHeight - boxes.clientHeight - 1 : boxes.scrollTop <= 0);
  boxes.addEventListener('wheel', e => { const b = body(); if (!b || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !stuck(e.deltaY)) return; e.preventDefault(); b.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? b.clientHeight : 1); }, { passive: false });
  // own = the browser holds this swipe on the boxes though they are at their end: the panel is moved from here. Seen when the
  // boxes have moved and stopped, or when the finger goes on and neither follows.
  let y = 0, from = 0, own = false, still = 0, since = 0, was = 0;
  boxes.addEventListener('touchstart', e => { y = e.touches[0]!.clientY; from = boxes.scrollTop; own = false; still = 0; since = performance.now(); was = body()?.scrollTop ?? 0; }, { passive: true });
  boxes.addEventListener('touchmove', e => {
    const now = e.touches[0]!.clientY, dy = y - now, b = body();
    y = now;
    if (!b || !dy) return;
    own ||= Math.abs(boxes.scrollTop - from) > 1;
    if (!own) {
      if (Math.abs(b.scrollTop - was) > 0.5) { still = 0; was = b.scrollTop; return; } // the browser moves the panel itself
      still += dy;
      if (Math.abs(still) < 16 || performance.now() - since < 40 || !stuck(still)) return;
      own = true;
      b.scrollTop += still;
      return;
    }
    if (stuck(dy)) b.scrollTop += dy;
  }, { passive: true });
}

export abstract class Panel {
  readonly root = el('div.panel');
  protected readonly body = el('div.panel-body');
  protected readonly h: PanelHost;
  static scope: Scope = 'all';
  private readonly foot: HTMLElement;
  private readonly scopeBox: ReturnType<typeof choices<Scope>>;
  private burst = { key: '', at: 0 };
  private seen = '';
  constructor(host: PanelHost) {
    this.h = host;
    this.scopeBox = choices<Scope>([{ value: 'all', label: 'All captions' }, { value: 'one', label: 'This one' }], () => Panel.scope, v => { if (v === 'one' && !host.current()) { Panel.scope = 'all'; toast('Tap a caption on the timeline first.'); } else Panel.scope = v; this.rebuild(); }, 'segments');
    this.foot = el('div.panel-foot', button('Reset', () => { this.h.mark(); this.reset(); this.h.edited(); this.rebuild(); }, 'plain'), el('span.grow'), this.scopeBox);
    this.root.append(this.body, this.foot);
    const hold = (on: boolean) => () => { this.touched = on; this.moved = performance.now(); };
    this.body.addEventListener('touchstart', hold(true), { passive: true });
    for (const k of ['touchend', 'touchcancel']) this.body.addEventListener(k, hold(false), { passive: true });
    this.body.addEventListener('scroll', () => { this.moved = performance.now(); }, { passive: true, capture: true });
  }
  private touched = false;
  private moved = 0;
  /** Nothing here belongs to a caption. */
  protected get plain(): boolean { return false; }
  protected abstract build(): void;
  protected abstract reset(): void;
  protected get wholeProject(): boolean { return false; }
  /** Inside the template's settings: only what was chosen there, no lists to choose from. */
  bare = false;
  inline(): this { this.bare = true; this.root.classList.add('inline'); return this; }
  /** Who an edit reaches: null = every caption. */
  protected get target(): Caption | null { return Panel.scope === 'one' && !this.wholeProject ? this.h.current() : null; }
  rebuild(): void {
    if (Panel.scope === 'one' && !this.h.current()) Panel.scope = 'all';
    keepScroll(this.body, () => { this.body.replaceChildren(); this.build(); });
    show(this.foot, !this.plain);
    this.scopeBox.refresh();
    show(this.scopeBox, !this.wholeProject);
    this.seen = this.key();
  }
  private key(): string { return [look.version, Panel.scope, this.h.current()?.id].join(); }
  /** Follows undo and the selection, but never takes the list away under a finger or while it is still gliding. */
  tick(): void { if (!this.touched && performance.now() - this.moved > 200 && this.key() !== this.seen) this.rebuild(); }
  /** One undo step per burst: changes to the same setting within 1.5 s share it (a slider drag). */
  protected edit(key: string, change: () => void, rebuild = false): void {
    const now = performance.now();
    if (key !== this.burst.key || now - this.burst.at > 1500) this.h.mark();
    this.burst = { key, at: now };
    change();
    this.h.edited();
    if (rebuild) this.rebuild(); else this.seen = this.key(); // keeps the control under the finger
  }
}

// ---------------------------------------------------------------- style
const BASICS = 'Basics';
let styleGroup: string = BASICS;
/** The stacked pair as two boxes of their own, where they stand now. */
export function independent(l: Layout): Placement {
  const p = { ...l.placement }, [w, h] = l.canvas;
  if (p.trDetached || !l.tr) return p;
  const mid = (r: { x: number; y: number; w: number; h: number }) => [(r.x + r.w / 2) / w, (r.y + r.h / 2) / h] as const;
  [p.centerX, p.centerY] = mid(l.ar.rect);
  [p.trX, p.trY] = mid(l.tr.rect);
  return { ...p, trWidth: p.width, trScale: p.scale, trDetached: true };
}
export class StylePanel extends Panel {
  private side: Target = 'arabic';
  private others = false;
  private readonly elements = new ElementsPanel(this.h.elements, el('div.others'));
  protected override get plain(): boolean { return this.others; }
  /** The texts and logos, with this one open. */
  openOthers(): void { this.others = true; this.rebuild(); }
  only(t: Target): void { this.side = t; this.others = false; }
  private sync: (() => void)[] = [];
  protected build(): void {
    const doc = this.h.doc(), c = this.target, t = this.side, v = resolveStyle(doc, c, t), group = (title: string, ...x: HTMLElement[]) => el('section.group', title && el('h3', title), ...x);
    this.sync = [];
    if (!this.bare) this.body.append(choices<Target | 'others'>([{ value: 'arabic', label: 'Arabic' }, { value: 'translation', label: 'Translation' }, { value: 'others', label: 'Others' }], () => (this.others ? 'others' : t),
      s => { this.others = s === 'others'; if (s !== 'others') this.side = s; this.rebuild(); this.body.scrollTop = 0; }, 'tabs'));
    if (this.others) { this.elements.build(); this.body.append(this.elements.body); return; }
    if (t === 'arabic') {
      const s = SCRIPTS.find(x => x.id === scriptOf(doc.captionScript))!;
      this.body.append(el('section.group.pick', el('span.names', el('b', 'Quran script'), el('small', s.name)), button('Change', () => this.pickScript())));
    } else {
      const info = quran.translation(doc.captionLook.translationId);
      this.body.append(el('section.group.pick', el('span.names', el('b', 'Translation'), el('small', info ? `${cap(info.language)} - ${info.name}` : 'None')), button(info ? 'Change' : 'Choose', () => pickTranslation(this.h, id => this.setTranslation(id)), info ? '' : 'primary')));
      if (!info) return;
      if (c) {
        const own = textRow("This caption's translation", quran.line(c, info.id).text, x => this.edit('own-text', () => { c.translationText = x.trim(); look.touch(); }), true);
        this.body.append(group('', own, ...(c.translationText ? [button('Back to ' + info.name, () => this.edit('own-back', () => { c.translationText = ''; look.touch(); }, true))] : [])));
      }
    }
    const field = (f: Field) => fieldRow(f, v.raw(f.key), (x, again) => this.edit(t + f.key, () => writeStyle(doc, c, t, f.key, x), again), !!c && hasOwn(c, t, f.key));
    // One group at a time: nothing long to scroll through. A dot = that group is switched on.
    const rest = (g: string) => fieldsIn(g, t).filter(f => f.key !== 'size' && f.key !== 'color'), groups = GROUPS.filter(g => rest(g).length), isOn = (g: string) => { const lead = rest(g)[0]!; return lead.kind === 'toggle' && lead.key !== 'bold' && lead.key !== 'show' && v.on(lead.key); };
    if (!groups.some(g => g === styleGroup)) styleGroup = BASICS;
    this.body.append(choices([{ value: BASICS, label: BASICS }, ...groups.map(g => ({ value: g as string, label: g + (isOn(g) ? ' \u2022' : '') }))], () => styleGroup, g => { styleGroup = g; this.rebuild(); }, 'chips'));
    this.body.append(styleGroup === BASICS ? group('', field(FIELDS[0]!), this.boxRow('Vertical position', 'y'), this.boxRow('Horizontal position', 'x'), this.boxRow('Width', 'w'), field(FIELDS[1]!))
      : group('', ...rest(styleGroup).filter(f => !f.shownWhen || v.on(f.shownWhen)).map(field)));
    if (c) this.body.append(button('Use this look for all captions', () => { this.edit('to-all', () => styleToAll(doc, c)); Panel.scope = 'all'; this.rebuild(); }));
  }
  private boxRow(label: string, what: 'x' | 'y' | 'w'): HTMLElement {
    const tr = this.side === 'translation', get = (): number => {
      const l = this.h.layout();
      if (!l) return 50;
      const p = independent(l);
      return Math.round((what === 'w' ? (tr ? p.trWidth : p.width) : what === 'x' ? (tr ? p.trX : p.centerX) : tr ? p.trY : p.centerY) * 100);
    };
    const r = numberRow(label, what === 'w' ? 10 : 0, 100, 1, get, v => {
      const l = this.h.layout();
      if (!l || (tr && !l.tr)) return;
      const p = independent(l), n = v / 100;
      if (what === 'w') { if (tr) p.trWidth = n; else p.width = n; } else if (what === 'x') { if (tr) p.trX = n; else p.centerX = n; } else if (tr) p.trY = n; else p.centerY = n;
      this.edit(this.side + 'box' + what, () => this.h.place(p, !this.target));
    }, v => v + '%');
    this.sync.push(() => r.refresh());
    return r;
  }
  override tick(): void { if (this.others) { this.elements.tick(); return; } super.tick(); if (!this.h.playing()) this.sync.forEach(f => f()); }
  private setTranslation(id: number): void { this.edit('translation', () => { this.h.doc().captionLook.translationId = id; look.touch(); }, true); }
  private pickScript(): void {
    const doc = this.h.doc();
    void Promise.all(SCRIPTS.map(s => quran.loadScript(s.id))).then(() => {
      const one = { kind: CapKind.Words, surah: 1, ayah: 1, startWord: 0, endWord: 3, phraseKey: '', phraseWords: 0 } as Caption;
      const sample = (id: number) => { quran.fontsFor(one, id).forEach(fontReady); const s = el('span.script-sample'); const fill = () => s.replaceChildren(...quran.runs(one, id).filter(r => !r.marker).map(r => { const w = el('i', r.text); w.style.fontFamily = `"${r.font}"`; return w; })); fill(); setTimeout(fill, 900); return s; };
      pickList('Quran script', SCRIPTS.map(s => ({ value: s.id as number, title: s.name, extra: sample(s.id) })), scriptOf(doc.captionScript), id => this.edit('script', () => { doc.captionScript = id; look.touch(); }, true));
    }, (e: Error) => notice('Script unavailable', e.message));
  }
  protected reset(): void { resetStyle(this.h.doc(), this.target, this.side, null); }
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
function pickTranslation(h: PanelHost, pick: (id: number) => void): void {
  const now = h.doc().captionLook.translationId;
  pickList('Translation', [{ value: 0, title: 'None' }, ...quran.translations.map(t => ({ value: t.id, title: t.name, sub: t.author !== t.name ? t.author : '', head: cap(t.language) }))], now, id => {
    if (!id) { pick(0); return; }
    quran.loadTranslation(id).then(() => pick(id), (e: Error) => notice('Translation unavailable', e.message));
  }, 'Search language or translator');
}

// ---------------------------------------------------------------- effects
/** Small boxes that play the real effect on the user's own picture; only those in view, a few at a time. */
class Tiles {
  readonly root = el('div.tiles');
  private boxes: { def: EffectDef; canvas: HTMLCanvasElement; b: HTMLElement; seen: boolean }[] = [];
  private gpu: Compositor | null = null;
  private failed = false;
  private at = 0;
  private last = 0;
  private readonly eye = new IntersectionObserver(list => { for (const e of list) { const b = this.boxes.find(x => x.b === e.target); if (b) b.seen = e.isIntersecting; } }, { root: null });
  private readonly h: PanelHost;
  private readonly pick: (d: EffectDef) => void;
  constructor(h: PanelHost, pick: (d: EffectDef) => void) { this.h = h; this.pick = pick; passOn(this.root); }
  fill(defs: readonly EffectDef[], count: (d: EffectDef) => number, chosen: string): void {
    if (this.boxes.map(b => b.def.type).join() !== defs.map(d => d.type).join()) {
      this.eye.disconnect();
      this.boxes = defs.map(def => {
        const canvas = el<'canvas'>('canvas'), b = el<'button'>('button.tile', canvas, el('span', def.label));
        Object.assign(canvas, { width: 168, height: 104 });
        b.type = 'button';
        b.onclick = () => this.pick(def);
        this.eye.observe(b);
        return { def, canvas, b, seen: false };
      });
      this.root.replaceChildren(...this.boxes.map(b => b.b));
    }
    for (const b of this.boxes) { const n = count(b.def); b.b.classList.toggle('on', n > 0); b.b.classList.toggle('chosen', b.def.type === effectType(chosen)); if (n > 1) b.b.dataset['n'] = String(n); else delete b.b.dataset['n']; }
  }
  tick(): void {
    const now = performance.now(), seen = this.boxes.filter(b => b.seen);
    if (this.failed || !seen.length || this.h.playing() || now - this.last < 33) return;
    this.last = now;
    try { if (!this.gpu) { this.gpu = new Compositor(new OffscreenCanvas(168, 104), () => null); this.gpu.detail = 0.5; } } catch { this.failed = true; return; }
    for (let i = 0; i < Math.min(4, seen.length); i++) {
      const b = seen[this.at++ % seen.length]!, g = b.canvas.getContext('2d')!;
      if (b.def.section === 'text') { if (fontReady(HAFS)) textSample(g, b.def.type, now / 1000); continue; }
      this.gpu.sample(b.def, this.h.picture(), now / 1000);
      g.drawImage(this.gpu.canvas, 0, 0);
    }
  }
  close(): void { this.gpu?.dispose(); this.gpu = null; }
}
const BISM = 'بِسۡمِ ٱللَّهِ';
function textSample(g: CanvasRenderingContext2D, type: string, t: number): void {
  const w = g.canvas.width, h = g.canvas.height, put = (dx: number, fill: string | CanvasGradient) => { g.fillStyle = fill; g.fillText(BISM, w / 2 + dx, h * 0.62); };
  g.reset();
  g.fillStyle = '#101012';
  g.fillRect(0, 0, w, h);
  g.font = `44px "${HAFS}"`;
  g.textAlign = 'center';
  if (type === 'textGlow') { g.shadowColor = '#fff'; g.shadowBlur = 22; put(0, '#fff'); put(0, '#fff'); return; }
  if (type === 'textGold') { const f = g.createLinearGradient(0, h * 0.3, 0, h * 0.8); [['#B9812A', 0], ['#FFF1B8', 0.35], ['#B9812A', 0.65], ['#FFF1B8', 1]].forEach(([c, s]) => f.addColorStop(s as number, c as string)); put(0, f); return; }
  if (type === 'textSweep') { const x = w * (1.3 - ((t % 2) / 1.2) * 1.6), f = g.createLinearGradient(x - 26, 0, x + 26, 0); [['#fff', 0], ['#FFD166', 0.5], ['#fff', 1]].forEach(([c, s]) => f.addColorStop(s as number, c as string)); put(0, f); return; }
  const s = Math.floor(t * 15) % 9 < 3 ? 4 : 0;
  g.globalCompositeOperation = 'lighter';
  put(-s, '#f00'); put(0, '#0f0'); put(s, '#00f');
}

type EffectPart = 'settings' | 'mask' | 'time';
let effectGroup = '', chosen = '', effectPart: EffectPart = 'settings';
export const chooseEffect = (type: string): void => { chosen = type; };
const SHAPES: readonly [string, string][] = [['', 'Whole video'], ['rect', 'Rectangle'], ['ellipse', 'Circle'], ['star', 'Star'], ['heart', 'Heart'], ['polygon', 'Polygon']];
export class EffectsPanel extends Panel {
  /** A click puts one on; the next takes it (the chosen one, else the last one) away. More of the same: the button at its settings. */
  private readonly tiles = new Tiles(this.h, d => {
    const c = this.reach(d), keys = effectKeys(this.h.doc(), d.type, c);
    if (keys.length) { this.remove(keys.includes(chosen) ? chosen : keys.at(-1)!); return; }
    this.edit(d.type + '/on', () => { chosen = addEffect(this.h.doc(), d.type, c); });
    this.rebuild();
  });
  private remove(key: string): void {
    const c = this.reach(effectDef(key)!), like = (k: string) => effectKeys(this.h.doc(), effectType(k), c);
    this.edit(key + '/off', () => removeEffect(this.h.doc(), key, c));
    chosen = like(key).at(-1) ?? this.active().at(-1) ?? '';
    this.rebuild();
  }
  /** Video effects are the whole project's; text effects can be one caption's. */
  private reach(d: EffectDef): Caption | null { return d.section === 'text' && Panel.scope === 'one' ? this.h.current() : null; }
  private active(): string[] { return activeEffects(this.h.doc(), d => this.reach(d)).filter(k => !isFrame(k)); }
  private label(key: string): string { return effectLabel(this.h.doc(), key, this.reach(effectDef(key)!)); }
  protected override get wholeProject(): boolean { return (effectDef(chosen)?.section ?? 'video') === 'video'; }
  protected build(): void {
    if (!this.tiles) return;
    const active = this.active(), count = (d: EffectDef) => active.filter(k => effectType(k) === d.type).length;
    if (!this.bare) {
      const groups = [...new Set(EFFECTS.filter(e => !REPLACED.has(e.type) && !isFrame(e.type)).map(e => e.group))];
      this.body.append(choices([{ value: '', label: 'All' }, ...groups.map(g => ({ value: g, label: g }))], () => effectGroup, g => { effectGroup = g; this.rebuild(); this.tiles.root.scrollTop = 0; }, 'chips'), this.tiles.root);
    }
    if (!active.includes(chosen)) chosen = active.at(-1) ?? '';
    this.h.effectChosen(chosen);
    if (!this.bare) {
      this.tiles.fill(EFFECTS.filter(e => !isFrame(e.type) && (!effectGroup || e.group === effectGroup) && (!REPLACED.has(e.type) || count(e))), count, chosen);
      // Several are on: whose settings show. The boxes themselves only switch on and off.
      if (active.length > 1) this.body.append(choices(active.map(k => ({ value: k, label: this.label(k) })), () => chosen, k => { chosen = k; this.rebuild(); }, 'chips on-now'));
    }
    const d = effectDef(chosen);
    if (d) this.settings(d, chosen);
  }
  private settings(d: EffectDef, key: string): void {
    const doc = this.h.doc(), c = this.target, e = resolveEffect(doc, key, c), write = (k: string, v: string) => writeEffect(doc, key, k, v, c);
    const card = el('section.group'), video = d.section === 'video', name = this.label(key), timed = video || (!c && !!doc.overlays.find(o => effectKey(o) === key)?.enabled), part = !timed || (!video && effectPart === 'mask') ? 'settings' : effectPart;
    this.body.append(el('div.part-head', el('h3', name), !REPLACED.has(d.type) && button('Add another', () => { this.edit(d.type + '/more' + Date.now(), () => { chosen = addEffect(doc, d.type, this.reach(d)); }); this.rebuild(); toast(this.label(chosen) + ' added'); }, 'more', 'plus'), iconButton('Delete ' + name, 'trash', () => this.remove(key), 'sq red')),
      ...(timed ? [choices<EffectPart>([{ value: 'settings', label: 'Settings' }, ...(video ? [{ value: 'mask' as const, label: 'Mask' }] : []), { value: 'time', label: 'Time' }], () => part, p => { effectPart = p; this.rebuild(); }, 'segments')] : []), card);
    if (part !== 'settings') { this.place(d, key, card, part); return; }
    const layer = e.raw('layer');
    if (layer) card.append(layerRow(layer, picksTarget(d) ? [TOGETHER, VIDEO_ONLY, TEXT_ONLY] : [TOGETHER, VIDEO_ONLY], v => this.edit(key + 'layer', () => setLayer(doc, key, v, c), true)));
    if (e.map['arabic'] !== undefined && (!layer || layer === TEXT_ONLY)) card.append(applyTo(e, ['arabic', 'translation'], (k, v) => this.edit(key + k, () => write(k, v), true), layer ? 'Text' : 'Apply to'));
    for (const f of d.fields) {
      if (['video', 'arabic', 'translation', 'layer'].includes(f.key)) continue;
      if (f.kind !== 'color') { card.append(fieldRow(f, e.raw(f.key), (v, again) => this.edit(key + f.key, () => write(f.key, v), again))); continue; }
      const drop = iconButton('Pick a colour from the video', 'pick', () => this.h.pickColour(hex => this.edit(key + f.key, () => write(f.key, hex), true)), 'sq');
      card.append(colourRow(f.label, e.raw(f.key), hex => this.edit(key + f.key, () => write(f.key, hex)), drop));
    }
  }
  /** Where on the video and when: a mask of its own, moved and sized on the picture, and a time like a text. */
  private place(d: EffectDef, key: string, card: HTMLElement, part0: EffectPart): void {
    const o = this.h.doc().overlays.find(x => effectKey(x) === key)!;
    if (part0 === 'time') { this.when(key, card); return; }
    const set = (what: string, change: (m: EffectMask) => void, again = false) => this.edit(key + 'mask' + what, () => { if (o.mask) change(o.mask); look.touch(); }, again), m = o.mask;
    card.append(choices(SHAPES.map(([value, label]) => ({ value, label })), () => m?.shape ?? '', v => this.edit(key + 'mask', () => { if (!v) delete o.mask; else if (o.mask) o.mask.shape = v as EffectMask['shape']; else o.mask = newMask(v as EffectMask['shape']); look.touch(); }, true)));
    const part = (label: string, k: 'feather' | 'round' | 'opacity', max = 100) => numberRow(label, 0, max, 1, () => Math.round(o.mask![k] * 100), v => set(k, x => { x[k] = v / 100; }), v => v + '%');
    if (m) {
      card.append(part('Feather', 'feather', 200));
      if (m.shape === 'rect') card.append(part('Roundness', 'round'));
      if (m.shape === 'polygon') card.append(numberRow('Sides', 3, 10, 1, () => o.mask!.sides, v => set('sides', x => { x.sides = v; }), String));
      card.append(part('Opacity', 'opacity'), numberRow('Rotation', -180, 180, 1, () => Math.round(o.mask!.angle), v => set('angle', x => { x.angle = v; }), v => v + '°'), toggle('Invert', m.invert, v => set('invert', x => { x.invert = v; })));
    }
  }
  private when(key: string, card: HTMLElement): void {
    const o = this.h.doc().overlays.find(x => effectKey(x) === key)!, from = o.start ?? 0, to = o.end ?? -1, now = this.h.elements.time, time = (a: number, b: number) => { this.edit(key + 'time', () => { o.start = a; o.end = b; look.touch(); }, true); };
    card.append(el('div.row', el('div.row-head', el('span.label', 'Shows'), el('span.value', from <= 0 && to < 0 ? 'Whole video' : to < 0 ? 'From ' + clock(from) : `${clock(from)} to ${clock(to)}`)), el('div.pills', button('Whole video', () => time(0, -1)), button('Start here', () => time(now(), to > now() ? to : -1)),
      button('End here', () => { if (now() > from + 0.1) time(from, now()); else notice('Shows', `The end must come after the start (${clock(from)}).`); }))));
  }
  override tick(): void { super.tick(); if (!this.bare) this.tiles.tick(); }
  protected reset(): void { if (chosen) resetEffect(this.h.doc(), chosen, this.target); }
  close(): void { this.tiles.close(); }
}
const layerRow = (now: string, options: string[], pick: (v: string) => void): HTMLElement => row('Apply to', choices(options.map(o => ({ value: o, label: o })), () => now, pick));
/** Pills that can be on together, never all off. */
function applyTo(e: Effect, keys: string[], write: (key: string, v: string) => void, label = 'Apply to'): HTMLElement {
  const names: Record<string, string> = { video: 'Video', arabic: 'Arabic', translation: 'Translation' };
  return row(label, el('div.pills', ...keys.map(k => {
    const on = e.raw(k) !== 'Off', b = el<'button'>('button.opt' + (on ? '.on' : ''), names[k]);
    b.type = 'button';
    b.ariaPressed = String(on);
    b.onclick = () => { if (!on || keys.some(o => o !== k && e.raw(o) !== 'Off')) write(k, on ? 'Off' : 'On'); };
    return b;
  })));
}

// ---------------------------------------------------------------- transition and word by word
/** Boxes that play each option on the Bismillah. */
class MotionTiles {
  readonly root = el('div.tiles');
  private boxes: { name: string; g: CanvasRenderingContext2D; b: HTMLElement }[] = [];
  private kind: 'in' | 'out' | 'mark' = 'in';
  private last = 0;
  constructor(options: readonly string[], pick: (o: string) => void) {
    this.boxes = options.map(name => {
      const canvas = el<'canvas'>('canvas'), b = el<'button'>('button.tile', canvas, el('span', name));
      Object.assign(canvas, { width: 168, height: 84 });
      b.type = 'button';
      b.onclick = () => pick(name);
      return { name, g: canvas.getContext('2d')!, b };
    });
    this.root.append(...this.boxes.map(b => b.b));
    passOn(this.root);
  }
  set(kind: 'in' | 'out' | 'mark', now: string): void { this.kind = kind; for (const b of this.boxes) b.b.classList.toggle('on', b.name === now); }
  tick(playing: boolean): void {
    const now = performance.now();
    if (playing || now - this.last < 40 || !fontReady(HAFS) || !this.root.isConnected) return;
    this.last = now;
    const view = this.root.closest('.panel-body')?.getBoundingClientRect(), t = (now / 1000) % 2.2, words = ['بِسۡمِ', 'ٱللَّهِ'];
    for (const { name, g, b } of this.boxes) {
      const r = b.getBoundingClientRect();
      if (view && (r.bottom < view.top || r.top > view.bottom)) continue;
      const w = g.canvas.width, h = g.canvas.height;
      g.reset();
      g.font = `40px "${HAFS}"`;
      g.textAlign = 'center';
      words.forEach((word, i) => {
        const p = this.kind === 'in' ? poseOf(name, t / 0.6, false) : this.kind === 'out' ? poseOf(name, 1 - (t - 0.8) / 0.6, true) : null, lit = this.kind === 'mark' && Math.floor(t / 0.8) === i, x = w * (i ? 0.32 : 0.68), y = h * 0.62;
        g.save();
        if (p) { g.globalAlpha = Math.min(1, p.alpha); g.translate(w / 2 + p.x * 30, h / 2 + p.y * 30); g.rotate((p.angle * Math.PI) / 180); g.scale(p.sx, p.sy); g.translate(-w / 2, -h / 2); }
        g.fillStyle = '#f4f4f5';
        if (this.kind === 'mark') {
          const mw = g.measureText(word).width;
          if (name === 'Only this word' && !lit) g.globalAlpha = 0;
          if (name === 'Dim others' && !lit) g.globalAlpha = 0.3;
          if (lit && name === 'Colour') g.fillStyle = '#FFD27A';
          if (lit && name === 'Glow') { g.shadowColor = '#FFD27A'; g.shadowBlur = 16; }
          if (lit && name === 'Box') { g.save(); g.fillStyle = 'rgba(255,210,122,.45)'; g.beginPath(); g.roundRect(x - mw / 2 - 5, h * 0.16, mw + 10, h * 0.7, 9); g.fill(); g.restore(); }
          if (lit && name === 'Underline') { g.save(); g.fillStyle = '#FFD27A'; g.fillRect(x - mw / 2, h * 0.86, mw, 3); g.restore(); }
          const k = lit ? (name === 'Grow' ? 1.18 : name === 'Pop' ? 1.08 + 0.27 * Math.max(0, Math.sin(((t % 0.8) / 0.3) * Math.PI)) * Number(t % 0.8 < 0.3) : 1) : 1;
          const lift = lit && name === 'Lift' ? -9 : lit && name === 'Bounce' ? -14 * Math.abs(Math.sin((t % 0.8) * 8)) * (1 - (t % 0.8)) : 0;
          g.translate(x, y + lift); g.scale(k, k);
          if (lit && name === 'Swing') g.rotate(0.19 * Math.exp(-3.5 * (t % 0.8)) * Math.sin((t % 0.8) * 16));
          g.translate(-x, -y);
        }
        g.fillText(word, x, y);
        g.restore();
      });
    }
  }
}
const fieldIn = (d: EffectDef, key: string): Field => d.fields.find(f => f.key === key)!;
let leaving = false;
export class TransitionPanel extends Panel {
  private readonly tiles = new MotionTiles(TRANSITIONS, o => { this.write(leaving ? 'out' : 'in', o, true); this.h.play(leaving ? 'out' : 'in'); });
  private write(key: string, v: string, again: boolean): void { this.edit('transition/' + key, () => writeEffect(this.h.doc(), 'transition', key, v, this.target), again); }
  protected build(): void {
    if (!this.tiles) return;
    const e = resolveEffect(this.h.doc(), 'transition', this.target), side = leaving ? 'out' : 'in', time = fieldIn(TRANSITION, side + 'Time');
    this.body.append(choices([{ value: false, label: 'In' }, { value: true, label: 'Out' }], () => leaving, v => { leaving = v; this.rebuild(); }, 'tabs'), this.tiles.root);
    this.tiles.set(side, e.raw(side));
    if (e.raw(side) === NONE) return;
    this.body.append(el('section.group', fieldRow(time, e.raw(time.key), v => { this.write(time.key, v, false); this.h.play(side); }), layerRow(e.raw('layer'), [TOGETHER, TEXT_ONLY], v => this.write('layer', v, true)),
      ...(e.raw('layer') === TEXT_ONLY ? [applyTo(e, ['arabic', 'translation'], (k, v) => this.write(k, v, true), 'Text')] : [])));
  }
  override tick(): void { super.tick(); this.tiles.tick(this.h.playing()); }
  protected reset(): void { resetEffect(this.h.doc(), 'transition', this.target); }
}
type WordSide = 'appear' | 'highlight' | 'leave';
let wordSide: WordSide = 'highlight';
const PART: Record<WordSide, Part> = { appear: 'wordsIn', highlight: 'wordsHighlight', leave: 'wordsOut' };
export class WordPanel extends Panel {
  private readonly moves = new MotionTiles(TRANSITIONS, o => this.choose(o));
  private readonly marks = new MotionTiles(HIGHLIGHTS, o => this.choose(o));
  private choose(o: string): void { this.write(wordSide, o, true); this.h.play(PART[wordSide]); }
  private write(key: string, v: string, again: boolean): void { this.edit('words/' + key, () => writeEffect(this.h.doc(), 'words', key, v, this.target), again); }
  protected build(): void {
    if (!this.marks) return;
    const e = resolveEffect(this.h.doc(), 'words', this.target), now = e.raw(wordSide), tiles = wordSide === 'highlight' ? this.marks : this.moves, play = () => this.h.play(PART[wordSide]);
    this.body.append(applyTo(e, ['arabic', 'translation'], (k, v) => {
      if (k === 'translation' && v === 'On' && !this.h.doc().captionLook.translationId) { notice('No translation', 'Choose a translation in the Style tab first.'); return; }
      this.write(k, v, true);
    }), choices<WordSide>([{ value: 'appear', label: 'Appear' }, { value: 'highlight', label: 'Highlight' }, { value: 'leave', label: 'Disappear' }], () => wordSide, s => { wordSide = s; this.rebuild(); }, 'tabs'), tiles.root);
    tiles.set(wordSide === 'highlight' ? 'mark' : wordSide === 'leave' ? 'out' : 'in', now);
    if (now === NONE) return;
    const keys = wordSide === 'highlight' ? [...(usesColour(now) ? ['colour'] : []), 'reach', 'ramp', ...(usesColour(now) ? ['accents', ...(e.raw('accents') !== 'Off' ? ['accent1', 'accent2'] : [])] : []), 'number'] : [wordSide + 'Time', wordSide + 'When'];
    this.body.append(el('section.group', ...keys.map(k => fieldRow(fieldIn(WORDS, k), e.raw(k), (v, again) => { this.write(k, v, again); if (again) play(); }))));
  }
  override tick(): void { super.tick(); (wordSide === 'highlight' ? this.marks : this.moves).tick(this.h.playing()); }
  protected reset(): void { resetEffect(this.h.doc(), 'words', this.target); }
}

// ---------------------------------------------------------------- templates and presets
const ENGLISH = 20; // Saheeh International
/** What of the template's settings shows: 'arabic', 'translation', 'transition', a text or picture, or `fx:` + an effect. */
let templatePart = 'arabic', templateOpen = true;
const FX_PART = 'fx:';
/** An effect with its settings in the Effects panel; frames have theirs with the texts. */
const inEffects = (part: string): boolean => part.startsWith(FX_PART) && !isFrame(part.slice(FX_PART.length));
export class TemplatePanel {
  readonly root = el('div.panel');
  private readonly body = el('div.panel-body');
  private readonly h: PanelHost;
  private presets: Preset[] = [];
  private seen = '-';
  /** The panels of the other tabs once more, each showing only the chosen part. */
  private readonly inner: { style: StylePanel; effects: EffectsPanel; elements: ElementsPanel; transition: TransitionPanel };
  constructor(h: PanelHost) {
    this.h = h;
    this.root.append(this.body);
    this.inner = { style: new StylePanel(h).inline(), effects: new EffectsPanel(h).inline(), elements: new ElementsPanel(h.elements, undefined, true), transition: new TransitionPanel(h).inline() };
    void this.load();
  }
  private async load(): Promise<void> { try { this.presets = await store.presets(); } catch { toast('Your presets could not be read.', true); } this.build(); }
  private use(change: () => void): void { this.h.mark(); change(); this.h.edited(); this.build(); }
  /** Everything the look is made of, the user's own things too. */
  private parts(): { value: string; label: string }[] {
    const doc = this.h.doc();
    return [{ value: 'arabic', label: 'Arabic' }, { value: 'translation', label: 'Translation' }, ...doc.elements.map(e => ({ value: e.id, label: elementName(e) })), ...activeEffects(doc).map(k => ({ value: FX_PART + k, label: effectLabel(doc, k) })), { value: 'transition', label: 'Transition' }];
  }
  private key(): string { const doc = this.h.doc(); return [doc.templateId, templateOpen, templatePart, ...this.parts().map(p => p.value + p.label)].join(); }
  /** A block or something on the picture was picked: its settings show here. False = not a part of what is open. */
  takes(id: string | null): boolean {
    if (!id || !this.h.doc().templateId || !templateOpen || !this.parts().some(p => p.value === id)) return false;
    this.pick(id);
    this.bring();
    return true;
  }
  show(id: string | null): void { if (!this.takes(id)) this.pick(templatePart); }
  private pick(part: string): void {
    const open = !!this.h.doc().templateId && templateOpen;
    if (!this.parts().some(p => p.value === part)) part = 'arabic';
    templatePart = part;
    if (part.startsWith(FX_PART) && !isFrame(part.slice(FX_PART.length))) chosen = part.slice(FX_PART.length);
    this.h.elements.select(open && !['arabic', 'translation', 'transition'].includes(part) ? part : null); // its box stands on the picture
    this.build();
  }
  private build(): void {
    const doc = this.h.doc();
    if (!this.parts().some(p => p.value === templatePart)) templatePart = 'arabic';
    this.seen = this.key();
    keepScroll(this.body, () => this.body.replaceChildren(el('h3', 'Templates'),
      ...TEMPLATES.flatMap(t => { const on = t.id === doc.templateId, card = button(t.name, () => void this.template(t), 'card' + (on ? ' on' + (templateOpen ? ' open' : '') : '')); if (on) card.append(el('span.grow'), icon('down')); return on && templateOpen ? [card, this.settings(t)] : [card]; }),
      el('h3', 'My presets'), button('Save current look', () => this.save(), '', 'plus'),
      ...this.presets.map(p => el('div.preset', button(p.name, () => void this.apply(p), 'card'), iconButton('Delete preset', 'trash', () => confirmBox('Delete preset?', p.name, 'Delete', () => void store.removePreset(p.id).then(() => this.load()), true))))));
  }
  /** On a phone the settings start far down: the card of the template comes to the top. */
  private bring(): void { const c = this.body.querySelector<HTMLElement>('.card.open'); if (c) this.body.scrollTop += c.getBoundingClientRect().top - this.body.getBoundingClientRect().top - 2; }
  private settings(t: (typeof TEMPLATES)[number]): HTMLElement {
    const { style, effects, elements, transition } = this.inner, p = templatePart;
    let show: HTMLElement;
    if (p === 'arabic' || p === 'translation') { style.only(p); style.rebuild(); show = style.root; }
    else if (p === 'transition') { transition.rebuild(); show = transition.root; }
    else if (inEffects(p)) { chosen = p.slice(FX_PART.length); effects.rebuild(); show = effects.root; }
    else { elements.build(); show = elements.root; }
    return el('div.template-settings', button('Return to original', () => { this.use(() => originalTemplate(this.h.doc(), t, ENGLISH)); this.pick(templatePart); toast(`${t.name} is as it was made. Undo brings your changes back.`); }, '', 'undo'),
      choices(this.parts(), () => templatePart, v => this.pick(v), 'chips'), show);
  }
  /** The one that is on opens and closes its settings, nothing else: only `Return to original` puts it back. */
  private async template(t: (typeof TEMPLATES)[number]): Promise<void> {
    if (t.id === this.h.doc().templateId) { templateOpen = !templateOpen; this.pick(templatePart); this.bring(); return; }
    if (t.wantsTranslation && !this.h.doc().captionLook.translationId) await quran.loadTranslation(ENGLISH).catch(() => toast('The translation could not be loaded.', true));
    templateOpen = true;
    this.use(() => chooseTemplate(this.h.doc(), t, ENGLISH));
    this.pick('arabic');
    this.bring();
  }
  private async apply(p: Preset): Promise<void> {
    try { await Promise.all([quran.loadScript(scriptOf(p.captionScript)), p.captionLook.translationId ? quran.loadTranslation(p.captionLook.translationId) : null]); } catch (e) { notice('Preset not applied', (e as Error).message); return; }
    this.use(() => applyPreset(this.h.doc(), p));
  }
  private save(): void {
    const m = new Modal('Save preset'), f = el<'input'>('input.field');
    f.value = 'My look ' + (this.presets.length + 1);
    f.maxLength = 40;
    m.body.append(f);
    m.actions.append(button('Cancel', () => m.close()), button('Save', () => { m.close(); store.putPreset(capturePreset(this.h.doc(), f.value)).then(() => this.load(), (e: Error) => notice('Preset not saved', e.message)); }, 'primary'));
    f.select();
  }
  tick(): void {
    const held = this.h.elements.selected(); // moved on the timeline or the picture: its settings
    if (held && held !== templatePart && !this.body.querySelector(':active') && this.takes(held)) return;
    if (this.key() !== this.seen && !this.body.querySelector(':active')) {
      const fx = FX_PART + chosen; // one was added or taken away in the settings below: they show another one now
      if (inEffects(templatePart) && chosen && templatePart !== fx && this.parts().some(p => p.value === fx)) templatePart = fx;
      this.pick(templatePart);
    }
    if (!this.h.doc().templateId || !templateOpen) return;
    const p = templatePart;
    (p === 'arabic' || p === 'translation' ? this.inner.style : p === 'transition' ? this.inner.transition : inEffects(p) ? this.inner.effects : this.inner.elements).tick();
  }
}

// ---------------------------------------------------------------- the Text tool
export interface ElementHost { doc(): ProjectDocument; edit(key: string, change: () => void): void; time(): number; pickLogo(done: (mediaId: string) => void): void;
  /** The person of a picture alone, as a new picture. `quiet`: says nothing when it is see-through already. */ cutOut(mediaId: string, quiet: boolean, done: (mediaId: string) => void): void; selected(): string | null; select(id: string | null): void }
export const elementName = (e: ProjectElement): string => (e.kind === 'text' || e.kind === 'reciter') && e.text.trim() ? e.text.trim().slice(0, 24) : e.part === 'person' || e.mediaAssetId === PERSON ? 'Person' : STICKERS.find(s => s.id === e.mediaAssetId)?.name ?? ELEMENT_LABEL[e.kind];
export class ElementsPanel {
  readonly root = el('div.panel');
  readonly body: HTMLElement;
  private readonly h: ElementHost;
  private seen = '';
  /** Inside the template's settings: only the one chosen there. */
  private readonly bare: boolean;
  constructor(h: ElementHost, body = el('div.panel-body'), bare = false) { this.h = h; this.body = body; this.bare = bare; if (bare) this.root.classList.add('inline'); this.root.append(this.body); this.build(); }
  get selected(): string | null { return this.h.selected(); }
  get element(): ProjectElement | undefined { return this.h.doc().elements.find(e => e.id === this.selected); }
  /** The frame that is selected: its key. */
  private get frame(): string | null { const id = this.selected, k = id?.startsWith(FX_PART) ? id.slice(FX_PART.length) : ''; return k && isFrame(k) && this.frames().includes(k) ? k : null; }
  private frames(): string[] { return activeEffects(this.h.doc()).filter(isFrame); }
  private key(): string { return JSON.stringify(this.h.doc().overlays.filter(o => isFrame(o.type))) + this.h.doc().elements.map(e => [e.id, e.start, e.end, e.x, e.y, e.size].join()).join() + this.selected; }
  select(id: string | null): void { this.h.select(id); this.build(); }
  /** Follows drags on the picture and the timeline; a control under the finger stays. */
  tick(): void { if (this.key() !== this.seen && !this.body.querySelector(':active')) this.build(); }
  /** A picture for the part of the person: its background goes by itself, unless it has none. */
  private person(e: ProjectElement, placed: () => void): void {
    const put = (id: string, from = '') => { changePicture(this.h.doc(), e, id); if (from) e.cutFrom = from; else delete e.cutFrom; };
    this.h.pickLogo(id => { this.h.edit(e.id + 'picture', () => { put(id); placed(); }); this.build(); this.h.cutOut(id, true, cut => { this.h.edit(e.id + 'cut', () => put(cut, id)); this.build(); }); });
  }
  private add(kind: ProjectElement['kind'], sticker?: (typeof STICKERS)[number]): void {
    const e = newElement(kind), put = () => { this.h.edit('add' + e.id, () => this.h.doc().elements.push(e)); this.select(e.id); };
    if (sticker) { Object.assign(e, sticker.look, { mediaAssetId: sticker.id, start: sticker.id === FLOWER ? 0 : this.h.time() }); if (sticker.id === EARPHONES) e.end = e.start + 4; put(); }
    else if (kind === 'logo') this.h.pickLogo(id => { e.mediaAssetId = id; put(); }); else put();
  }
  build(): void { keepScroll(this.body, () => this.fill()); }
  private fill(): void {
    const doc = this.h.doc(), e = this.element, kinds = [['surah', 'Surah', 'captions'], ['reciter', 'Reciter', 'style'], ['text', 'Text', 'style'], ['logo', 'Picture', 'image']] as const;
    if (this.bare) this.body.replaceChildren(); else this.body.replaceChildren(el('div.adds', ...kinds.map(([k, label, ic]) => button(label, () => this.add(k), '', ic))),
      el('h3', 'Stickers'), el('div.adds.stickers', ...STICKERS.map(s => { const b = button(s.name, () => this.add('logo', s)), i = el<'img'>('img'); i.src = `templates/${s.id.slice(8)}.webp`; i.alt = ''; b.prepend(i); return b; })),
      el('h3', 'Frames'), el('div.adds', button('New frame', () => { let k = ''; this.h.edit('frame' + Date.now(), () => { k = addFrame(doc); }); this.select(FX_PART + k); }, '', 'plus')));
    this.seen = this.key();
    const frames = this.frames(), things = [...doc.elements.map(x => ({ value: x.id, label: elementName(x) })), ...frames.map(k => ({ value: FX_PART + k, label: effectLabel(doc, k) }))];
    if (things.length && !this.bare) this.body.append(choices(things, () => this.selected ?? '', id => this.select(id), 'chips'));
    if (this.frame) { this.frameSettings(this.frame); return; }
    if (!e) { if (!things.length && !this.bare) this.body.append(el('p.muted.center', 'Add the surah name, the reciter, your own text, a logo or a frame.')); return; }
    const set = <K extends keyof ProjectElement>(k: K, again = false) => (v: ProjectElement[K]) => { this.h.edit(e.id + k, () => { e[k] = v; }); if (again) this.build(); else this.seen = this.key(); };
    const pc = (label: string, k: 'size' | 'opacity' | 'x' | 'y', min: number, max: number) => numberRow(label, min, max, 1, () => Math.round(e[k] * 100), v => set(k)(v / 100), v => v + '%');
    const g = el('section.group');
    const name = (n: number) => { const s = quran.surah(n); return s ? `${n}. ${s.transliteration}` : 'no captions yet'; };
    if (e.kind === 'surah') g.append(numberRow('Surah', 0, 114, 1, () => e.surah, set('surah'), v => (v ? name(v) : `Auto (${name(surahOf(doc, { ...e, surah: 0 }))})`), '.long'), toggle('Arabic calligraphy', e.showArabic, set('showArabic')), toggle('Name in English', e.showLatin, set('showLatin')));
    if (e.kind === 'reciter') g.append(textRow('Name', e.text, set('text')), textRow('Name in Arabic', e.arabic, set('arabic')));
    if (e.kind === 'text') g.append(textRow('Text', e.text, set('text'), true));
    const picture = (id: string, from = '') => { this.h.edit(e.id + 'picture' + id, () => { changePicture(doc, e, id); if (from) e.cutFrom = from; else delete e.cutFrom; }); this.build(); };
    if (e.kind === 'logo') g.append(el('div.pills', button(e.mediaAssetId === PERSON ? 'Choose the picture' : 'Change image', () => (e.part === 'person' ? this.person(e, () => {}) : this.h.pickLogo(id => picture(id))), e.mediaAssetId === PERSON ? 'primary' : '', 'image'),
      ...(e.cutFrom ? [button('Bring background back', () => picture(e.cutFrom!))] : e.mediaAssetId.startsWith('builtin:') ? [] : [button('Remove background', () => this.h.cutOut(e.mediaAssetId, false, id => picture(id, e.mediaAssetId)))])),
      numberRow('Turning', -90, 90, 0.5, () => e.spin ?? 0, v => set('spin')(v), v => (v ? `${v}°/s` : 'Off')), toggle('One colour', !!e.tint, set('tint', true)));
    const s2 = (v: number) => (v ? `${v} s` : 'Off'), fade = (label: string, k: 'fadeIn' | 'fadeOut') => numberRow(label, 0, 3, 0.1, () => e[k] ?? 0, v => set(k)(v), s2);
    g.append(pc('Size', 'size', 20, 400), pc('Opacity', 'opacity', 10, 100), pc('Horizontal position', 'x', 0, 100), pc('Vertical position', 'y', 0, 100), fade('Fade in', 'fadeIn'), fade('Fade out', 'fadeOut'), numberRow('Glow', 0, 200, 5, () => Math.round((e.glow ?? 0) * 100), v => set('glow')(v / 100), v => (v ? v + '%' : 'Off')));
    if (e.kind === 'logo' && (e.tint || e.glow)) g.append(colourRow('Colour', e.color, set('color')));
    if (e.kind !== 'logo') g.append(row('Font', choices(FONTS.map(f => ({ value: f as string, label: f })), () => e.font, set('font'))), toggle('Bold', e.bold, set('bold')), toggle('Shadow', e.shadow, set('shadow')), colourRow('Colour', e.color, set('color')));
    g.append(this.shows(e.id, e));
    this.body.append(el('div.part-head', el('h3', elementName(e)), iconButton('Delete ' + elementName(e), 'trash', () => { this.h.edit('delete' + e.id, () => { doc.elements = doc.elements.filter(x => x !== e); }); this.select(null); }, 'sq red')), g);
  }
  /** When it shows. */
  private shows(id: string, x: { start?: number; end?: number }): HTMLElement {
    const a = x.start ?? 0, b = x.end ?? -1, times = (from: number, to: number) => { this.h.edit(id + 'time', () => { x.start = from; x.end = to; look.touch(); }); this.build(); };
    return el('div.row', el('div.row-head', el('span.label', 'Shows'), el('span.value', a <= 0 && b < 0 ? 'Whole video' : b < 0 ? 'From ' + clock(a) : `${clock(a)} to ${clock(b)}`)), el('div.pills', button('Whole video', () => times(0, -1)), button('Start here', () => times(this.h.time(), b > this.h.time() ? b : -1)),
      button('End here', () => { const t = this.h.time(); if (t > a + 0.1) times(a, t); else notice('Shows', `The end must come after the start (${clock(a)}).`); })));
  }
  /** A frame closes the video from its sides; its window is also moved, sized and turned on the picture. */
  private frameSettings(key: string): void {
    const doc = this.h.doc(), e = resolveEffect(doc, key), o = doc.overlays.find(x => effectKey(x) === key)!, name = effectLabel(doc, key), g = el('section.group');
    const edit = (what: string, change: () => void, again = false) => { this.h.edit(key + what, change); if (again) this.build(); }; // the other sliders follow when the finger is off (tick)
    g.append(numberRow('All sides', 0, 45, 1, () => Math.round(Math.max(0, frameIn(doc, key)) * 100), v => edit('all', () => closeFrame(doc, key, v / 100)), v => v + '%'));
    for (const f of e.def.fields) {
      if (f.key === 'layer' || (f.key === 'round' && e.raw('form') === 'Oval')) continue;
      g.append(fieldRow(f.kind === 'number' ? { ...f, step: 1 } : f, f.kind === 'number' ? String(Math.round(e.num(f.key))) : e.raw(f.key), (v, again) => edit(f.key, () => writeEffect(doc, key, f.key, v), again)));
    }
    g.append(layerRow(e.raw('layer'), [VIDEO_ONLY, TOGETHER], v => edit('layer', () => setLayer(doc, key, v), true)), this.shows(FX_PART + key, o));
    this.body.append(el('div.part-head', el('h3', name), iconButton('Delete ' + name, 'trash', () => { this.h.edit('delete' + key, () => removeEffect(doc, key)); this.select(null); }, 'sq red')), g);
  }
}
