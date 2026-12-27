// The settings tabs of the captions screen (style, effects, transition, word by word, templates) and the Others tool.
// All built from the rules' own lists: a new setting or effect needs no code here.
import { WAVE, litAt } from '../rules/wave.ts';
import { shade } from '../render/waveDraw.ts';
import { LINE_SHAPES } from '../rules/curve.ts';
import { SCENE } from '../rules/footage.ts';
import { offered } from '../media/footage.ts';
import { CapKind, type Caption, type EffectMask, type Placement, type ProjectDocument, type ProjectElement, type Target } from '../model/document.ts';
import { BRACKETS, matters, FIELDS, FONTS, GROUPS, fieldsIn, hasOwn, look, resetStyle, resolveStyle, styleToAll, writeStyle, type Field } from '../rules/style.ts';
import {
  EFFECTS, ELEMENT_LABEL, addedBy, HIGHLIGHTS, NONE, FLOWER, EARPHONES, PERSON, STICKERS, changePicture, TEMPLATES, TRANSITION, TRANSITIONS, WORDS, activeEffects, addEffect, applyPreset, capturePreset, chooseTemplate, effectDef, effectKey, effectKeys, effectLabel, effectType, originalTemplate, removeEffect, newElement, picksTarget, resetEffect,
  TEXT_ONLY, TOGETHER, VIDEO_ONLY, REPLACED, addFrame, closeFrame, frameIn, isFrame, newMask, resolveEffect, sampleEffect, setEffect, setLayer, surahOf, inOthers, isCamera, usesColour, writeEffect, type Effect, type EffectDef, type Preset,
} from '../rules/effects.ts';
import { poseOf, type Part } from '../rules/motion.ts';
import { FOLLOWS, FOLLOW_MOVE, HOLDS, filmAt, filmOf, followChange, followName } from '../rules/follow.ts';
import { timed, wordCount } from '../rules/captions.ts';
import { addCamera, cameraName, cameraStands, chooseCamera, fitCamera, keyAt, keysOf, moveKey, removeKey, setView, viewOf, windowOf } from '../rules/camera.ts';
import { EVERY, FEELS, IN_TIME, LOOPS, addPoint, keepPoints, loopOf, movePoint, placeOf, pointAt, putThing, removePoint, standsStill, stopPath } from '../rules/moves.ts';
import { clock, ratioOf } from '../rules/timeline.ts';
import { filmPoint, type Layout } from '../render/captionDraw.ts';
import { Compositor, type FrameInput } from '../render/compositor.ts';
import { type ScriptId, BRACKET_FONT, HAFS, NAME_STYLES, SCRIPTS, fontReady, gapEm, isRiwayah, needFonts, quran, scriptOf } from '../quran/quran.ts';
import { store } from '../media/store.ts';
import { Modal, button, choices, colourRow, confirmBox, el, fieldRow, hands, icon, iconButton, notice, numberRow, pickList, row, setText, show, textRow, toggle, toast } from './kit.ts';
import { CameraTiles, Samples, drawView, type SampleHost } from './samples.ts';

export interface PanelHost {
  doc(): ProjectDocument;
  /** The caption the user selected; the playhead never chooses one. */ current(): Caption | null;
  mark(): void; edited(): void; play(part: Part): void; playing(): boolean;
  layout(): Layout | null; place(p: Placement, all: boolean): void;
  /** The surah name, reciter, own texts, logos. */ elements: ElementHost;
  /** The effect whose settings show (its box stands on the picture), '' = none. */ effectChosen(type: string): void;
  /** Keeps the look of this project for the next videos of the client it is for. */ clientLook(): void;
  picture(): Pick<FrameInput, 'picture' | 'pictureSize' | 'serial' | 'back'> | null; pickColour(done: (hex: string) => void): void;
}
export type Scope = 'all' | 'one';
/** Rebuilds a panel without anything in it jumping back to its start. */
export function keepScroll(body: HTMLElement, build: () => void): void {
  const at = () => { const seen = new Map<string, number>(); return [body, ...body.querySelectorAll<HTMLElement>('.chips, .tiles, .tabs, .adds')].map(e => { const k = e === body ? '' : e.className, n = seen.get(k) ?? 0; seen.set(k, n + 1); return [k + n, e] as const; }); };
  const was = new Map(at().map(([k, e]) => [k, [e.scrollLeft, e.scrollTop] as const]));
  build();
  for (const [k, e] of at()) { const p = was.get(k); if (p) { e.scrollLeft = p[0]; e.scrollTop = p[1]; } }
}

/** Boxes that scroll by themselves inside a panel: at their end the panel goes on, in the same swipe or turn of the wheel. */
export function passOn(boxes: HTMLElement): void {
  const body = () => boxes.closest('.panel')?.querySelector<HTMLElement>(':scope > .panel-body') ?? null, stuck = (dy: number) => (dy > 0 ? boxes.scrollTop >= boxes.scrollHeight - boxes.clientHeight - 1 : boxes.scrollTop <= 0);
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
  private burst = { key: '', at: 0, look: -1 };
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
  tick(): void { if (!this.touched && !hands.dragging && performance.now() - this.moved > 200 && this.key() !== this.seen) this.rebuild(); }
  /** One undo step per burst: changes to the same setting within 1.5 s share it (a slider drag), unless something else (undo) came between. */
  protected edit(key: string, change: () => void, rebuild = false): void {
    const now = performance.now();
    if (key !== this.burst.key || now - this.burst.at > 1500 || this.burst.look !== look.version) this.h.mark();
    change();
    this.burst = { key, at: now, look: look.version };
    this.h.edited();
    if (rebuild) this.rebuild(); else this.seen = this.key(); // keeps the control under the finger
  }
}

// ---------------------------------------------------------------- style
const BASICS = 'Basics';
let styleGroup: string = BASICS;
const SURAH = 'Surah name', RECITER = 'Reciter name', NUMBER = 'Ayah number';
/** The numbers that stand alone on the picture, as things that can be held. */
export const NUMBER_ID: Record<string, Target> = { an: 'arabic', tn: 'translation' };
let numberOf: Target = 'arabic';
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
  /** The surah's name and the reciter: sections of their own under Arabic. */
  private readonly names = { [SURAH]: new ElementsPanel(this.h.elements, el('div.others'), 'surah'), [RECITER]: new ElementsPanel(this.h.elements, el('div.others'), 'reciter') } as Record<string, ElementsPanel>;
  private get name(): ElementsPanel | undefined { return !this.others && this.side === 'arabic' ? this.names[styleGroup] : undefined; }
  protected override get plain(): boolean { return this.others || !!this.name; }
  /** What was picked on the picture or the timeline: its own section, else the texts and pictures. */
  openOthers(): void {
    const id = this.h.elements.selected(), e = this.h.doc().elements.find(x => x.id === id), group = e?.kind === 'surah' ? SURAH : e?.kind === 'reciter' ? RECITER : id && NUMBER_ID[id] ? NUMBER : '';
    this.others = !group;
    if (group) { this.side = 'arabic'; styleGroup = group; if (id && NUMBER_ID[id]) numberOf = NUMBER_ID[id]; }
    this.rebuild();
    requestAnimationFrame(() => { for (const c of this.body.querySelectorAll<HTMLElement>(':scope > .chips .on')) { const box = c.parentElement!; box.scrollLeft = c.offsetLeft - box.offsetLeft - box.clientWidth / 2 + c.offsetWidth / 2; } });
  }
  private sync: (() => void)[] = [];
  protected build(): void {
    const doc = this.h.doc(), c = this.target, t = this.side, v = resolveStyle(doc, c, t), group = (title: string, ...x: HTMLElement[]) => el('section.group', title && el('h3', title), ...x);
    this.sync = [];
    this.body.append(choices<Target | 'others'>([{ value: 'arabic', label: 'Arabic' }, { value: 'translation', label: 'Translation' }, { value: 'others', label: 'Others' }], () => (this.others ? 'others' : t),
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
    const at = t === 'arabic' && styleGroup === NUMBER ? numberOf : t, w = at === t ? v : resolveStyle(doc, c, at), field = (f: Field) => {
      const put = (x: string, again: boolean) => this.edit(at + f.key, () => writeStyle(doc, c, at, f.key, x), again || f.kind === 'choice' || f.kind === 'toggle');
      return f.options === BRACKETS ? bracketTiles(f.label, w.raw(f.key), x => put(x, true)) : fieldRow(f, w.raw(f.key), put, !!c && hasOwn(c, at, f.key));
    };
    // One group at a time: nothing long to scroll through. A dot = that group is switched on.
    const rest = (g: string) => fieldsIn(g, t).filter(f => f.key !== 'size' && f.key !== 'color'), groups: string[] = GROUPS.filter(g => rest(g).length && (t === 'arabic' || g !== NUMBER)).flatMap(g => (g === 'Bismillah' ? [g, SURAH, RECITER] : [g])), isOn = (g: string) => { if (this.names[g]) return doc.elements.some(e => e.kind === (g === SURAH ? 'surah' : 'reciter')); const lead = rest(g)[0]!; return lead.kind === 'toggle' && lead.key !== 'bold' && lead.key !== 'show' && v.on(lead.key); };
    if (!groups.some(g => g === styleGroup)) styleGroup = BASICS;
    this.body.append(choices([{ value: BASICS, label: BASICS }, ...groups.map(g => ({ value: g, label: g + (isOn(g) ? ' \u2022' : '') }))], () => styleGroup, g => { styleGroup = g; this.rebuild(); }, 'chips'));
    if (this.name) { this.name.enter(); this.body.append(this.name.body); return; }
    if (styleGroup === NUMBER) {
      this.body.append(choices<Target>([{ value: 'arabic', label: 'Arabic number' }, { value: 'translation', label: 'Translation number' }], () => numberOf, x => { numberOf = x; this.rebuild(); }, 'tabs'));
      if (numberOf === 'translation' && !doc.captionLook.translationId) { this.body.append(el('p.muted', 'Choose a translation first, under Translation.')); return; }
    }
    this.body.append(styleGroup === BASICS ? group('', field(FIELDS[0]!), this.boxRow('Vertical position', 'y'), this.boxRow('Horizontal position', 'x'), this.boxRow('Width', 'w'), field(FIELDS[1]!))
      : group('', ...fieldsIn(styleGroup, at).filter(f => f.key !== 'size' && f.key !== 'color' && matters(f, w)).map(field)));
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
  override tick(): void { if (this.others) { this.elements.tick(); return; } if (this.name) { this.name.tick(); return; } super.tick(); if (!this.h.playing()) this.sync.forEach(f => f()); }
  private setTranslation(id: number): void { this.edit('translation', () => { this.h.doc().captionLook.translationId = id; look.touch(); }, true); }
  private pickScript(): void {
    const doc = this.h.doc();
    void quran.loadSamples('').then(() => {
      const sample = (id: ScriptId) => {
        const s = el('span.script-sample'), fill = () => s.replaceChildren(...quran.sample(id).map(r => { const w = el('i', r.text); w.style.fontFamily = `"${r.font}"`; w.style.marginInlineEnd = gapEm(id) + 'em'; return w; }));
        void needFonts([quran.sampleFont(id)]).then(fill, () => {});
        return s;
      };
      pickList('Quran script', SCRIPTS.map(s => ({ value: s.id as ScriptId, title: s.name, head: isRiwayah(s.id) ? 'Other riwayat' : 'Hafs', extra: sample(s.id) })), scriptOf(doc.captionScript), id =>
        void quran.loadScript(id).then(() => { if (this.body.isConnected) this.edit('script', () => { this.h.doc().captionScript = id; look.touch(); }, true); }, (e: Error) => notice('Script unavailable', e.message)));
    }, (e: Error) => notice('Script unavailable', e.message));
  }
  protected reset(): void { resetStyle(this.h.doc(), this.target, this.side, null); }
}
/** The pairs to choose from, drawn as they are. */
function bracketTiles(label: string, now: string, pick: (name: string) => void): HTMLElement {
  const box = el('div.tiles.brackets', ...BRACKETS.map((name, n) => { const s = el('i', String.fromCharCode(0xe000 + n * 2), el('em', '\u0665'), String.fromCharCode(0xe001 + n * 2)), b = el<'button'>('button.tile' + (name === now ? '.on' : ''), s, el('span', name)); b.type = 'button'; b.onclick = () => pick(name); return b; }));
  void needFonts([BRACKET_FONT]).then(() => box.classList.add('ready'), () => {});
  passOn(box);
  return row(label, box);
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
/** Effects put on now go on this stretch only (a stock clip); null = the whole video. */
export const effectSpan: { on: { from: number; to: number } | null } = { on: null };
export class EffectsPanel extends Panel {
  /** A click puts one on; the next takes it (the chosen one, else the last one) away. More of the same: the button at its settings. */
  private readonly tiles = new Tiles(this.h, d => {
    const c = this.reach(d), span = d.section === 'video' ? effectSpan.on : null, doc = this.h.doc(), of = (k: string) => doc.overlays.find(o => effectKey(o) === k), keys = effectKeys(doc, d.type, c).filter(k => !span || ((of(k)?.start ?? 0) === span.from && (of(k)?.end ?? -1) === span.to));
    if (keys.length) { this.remove(keys.includes(chosen) ? chosen : keys.at(-1)!); return; }
    this.edit(d.type + '/on' + (span ? span.from : ''), () => { chosen = addEffect(doc, d.type, c); const o = span && of(chosen); if (o) { o.start = span.from; o.end = span.to; setLayer(doc, chosen, VIDEO_ONLY); look.touch(); } });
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
  private active(): string[] { return activeEffects(this.h.doc(), d => this.reach(d)).filter(k => !inOthers(k)); }
  private label(key: string): string { return effectLabel(this.h.doc(), key, this.reach(effectDef(key)!)); }
  protected override get wholeProject(): boolean { return (effectDef(chosen)?.section ?? 'video') === 'video'; }
  protected build(): void {
    if (!this.tiles) return;
    const active = this.active(), count = (d: EffectDef) => active.filter(k => effectType(k) === d.type).length;
    const groups = [...new Set(EFFECTS.filter(e => !REPLACED.has(e.type) && !inOthers(e.type)).map(e => e.group))];
    if (effectSpan.on) { const { from, to } = effectSpan.on; this.body.append(el('div.part-head', el('p.muted', `New effects go on the clip only: ${tenths(from)} to ${to < 0 ? 'the end' : tenths(to)}`), button('Whole video', () => { effectSpan.on = null; this.rebuild(); }))); }
    this.body.append(choices([{ value: '', label: 'All' }, ...groups.map(g => ({ value: g, label: g }))], () => effectGroup, g => { effectGroup = g; this.rebuild(); this.tiles.root.scrollTop = 0; }, 'chips'), this.tiles.root);
    if (!active.includes(chosen)) chosen = active.at(-1) ?? '';
    this.h.effectChosen(chosen);
    this.tiles.fill(EFFECTS.filter(e => !inOthers(e.type) && (!effectGroup || e.group === effectGroup) && (!REPLACED.has(e.type) || count(e))), count, chosen);
    // Several are on: whose settings show. The boxes themselves only switch on and off.
    if (active.length > 1) this.body.append(choices(active.map(k => ({ value: k, label: this.label(k) })), () => chosen, k => { chosen = k; this.rebuild(); }, 'chips on-now'));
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
  override tick(): void { super.tick(); this.tiles.tick(); }
  protected reset(): void { if (chosen) resetEffect(this.h.doc(), chosen, this.target); }
  close(): void { this.tiles.close(); effectSpan.on = null; }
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
  private kind: 'in' | 'out' | 'mark' | 'loop' = 'in';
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
  set(kind: 'in' | 'out' | 'mark' | 'loop', now: string): void { this.kind = kind; for (const b of this.boxes) b.b.classList.toggle('on', b.name === now); }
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
        const p = this.kind === 'in' ? poseOf(name, t / 0.6, false) : this.kind === 'out' ? poseOf(name, 1 - (t - 0.8) / 0.6, true) : null, l = this.kind === 'loop' ? loopOf(name, now / 1000, 2.2, 2) : null, lit = this.kind === 'mark' && Math.floor(t / 0.8) === i, x = w * (i ? 0.32 : 0.68), y = h * 0.62;
        g.save();
        if (p) { g.globalAlpha = Math.min(1, p.alpha); g.translate(w / 2 + p.x * 30, h / 2 + p.y * 30); g.rotate((p.angle * Math.PI) / 180); g.scale(p.sx, p.sy); g.translate(-w / 2, -h / 2); }
        if (l) { g.translate(w / 2 + l.dx * h * 2, h / 2 + l.dy * h * 2); g.rotate((l.angle * Math.PI) / 180); g.scale(l.k, l.k); g.translate(-w / 2, -h / 2); }
        g.fillStyle = '#f4f4f5';
        if (this.kind === 'mark') {
          const mw = g.measureText(word).width;
          if (name === 'Only this word' && !lit) g.globalAlpha = 0;
          if (name === 'Dim others' && !lit) g.globalAlpha = 0.3;
          if (lit && name === 'Colour') g.fillStyle = '#FFD27A';
          if (lit && name === 'Glow') { g.shadowColor = '#FFD27A'; g.shadowBlur = 16; }
          if (lit && name === 'Box') { g.save(); g.fillStyle = 'rgba(255,210,122,.45)'; g.beginPath(); g.roundRect(x - mw / 2 - 5, h * 0.16, mw + 10, h * 0.7, 9); g.fill(); g.restore(); }
          if (lit && name === 'Underline') { g.save(); g.fillStyle = '#FFD27A'; g.fillRect(x - mw / 2, h * 0.86, mw, 3); g.restore(); }
          if (name === WAVE) { // the edge goes from right to left through both words
            const e = { front: -w * 0.92 + w * 0.95 * Math.min(1, t / 1.7), tail: -1e9 }, soft = w * 0.28;
            g.save(); g.fillStyle = shade(g, e, x - mw / 2, mw, true, soft, '#f4f4f5', '#2fd9e6'); g.shadowBlur = 14; g.shadowColor = litAt(e, -x, soft) > 0.5 ? '#2fd9e6' : 'rgba(255,255,255,.55)'; g.fillText(word, x, y); g.restore(); g.restore(); return;
          }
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
  private readonly tiles = new MotionTiles(TRANSITIONS, o => { this.fly(false); this.write(leaving ? 'out' : 'in', o, true); this.h.play(leaving ? 'out' : 'in'); });
  /** Only with the film camera: it flies through the letters into the next caption, instead of In and Out. */
  private readonly flyG = el<'canvas'>('canvas');
  private readonly flyB = el<'button'>('button.tile', this.flyG, el('span', 'Fly through'));
  private get camera(): Effect | null { const w = resolveEffect(this.h.doc(), 'words', this.target); return w.raw('follow') === 'On' && w.raw('followMove') === FOLLOW_MOVE[3] ? w : null; }
  private fly(on: boolean): void { const w = this.camera; if (w && (w.raw('followFly') === 'On') !== on) this.edit('transition/fly' + on, () => writeEffect(this.h.doc(), 'words', 'followFly', on ? 'On' : 'Off', this.target), true); }
  private write(key: string, v: string, again: boolean): void { this.edit('transition/' + key, () => writeEffect(this.h.doc(), 'transition', key, v, this.target), again); }
  protected build(): void {
    if (!this.tiles) return;
    const e = resolveEffect(this.h.doc(), 'transition', this.target), side = leaving ? 'out' : 'in', time = fieldIn(TRANSITION, side + 'Time');
    this.body.append(choices([{ value: false, label: 'In' }, { value: true, label: 'Out' }], () => leaving, v => { leaving = v; this.rebuild(); }, 'tabs'), this.tiles.root);
    const flies = this.camera?.raw('followFly') === 'On';
    if (this.camera) { Object.assign(this.flyG, { width: 168, height: 84 }); this.flyB.type = 'button'; this.flyB.onclick = () => this.fly(!flies); this.flyB.classList.toggle('on', flies); this.tiles.root.prepend(this.flyB); } else this.flyB.remove();
    this.tiles.set(side, flies ? '' : e.raw(side));
    if (flies) { this.body.append(el('p.muted', 'The camera flies through the letters into the next caption. Where the reciter pauses, In and Out are used. Tap another transition to change it.')); return; }
    if (e.raw(side) === NONE) return;
    this.body.append(el('section.group', fieldRow(time, e.raw(time.key), v => { this.write(time.key, v, false); this.h.play(side); }), layerRow(e.raw('layer'), [TOGETHER, TEXT_ONLY], v => this.write('layer', v, true)),
      ...(e.raw('layer') === TEXT_ONLY ? [applyTo(e, ['arabic', 'translation'], (k, v) => this.write(k, v, true), 'Text')] : [])));
  }
  override tick(): void {
    super.tick(); this.tiles.tick(this.h.playing());
    if (!this.flyB.isConnected || this.h.playing() || !fontReady(HAFS)) return;
    const g = this.flyG.getContext('2d')!, t = (performance.now() / 1000) % 2.2, k = Math.min(1, Math.max(0, (t - 0.7) / 0.6)), W = 168, H = 84;
    const say = (text: string, z: number, a: number) => { if (a <= 0) return; g.save(); g.globalAlpha = a; g.translate(W / 2, H / 2); g.scale(z, z); g.font = `34px "${HAFS}"`; g.textAlign = 'center'; g.fillStyle = '#f4f4f5'; g.fillText(text, 0, 12); g.restore(); };
    g.reset();
    say('\u0671\u0644\u0644\u0651\u064e\u0647\u0650', 0.4 + 0.6 * k, k); say('\u0628\u0650\u0633\u06e1\u0645\u0650', Math.exp(1.9 * k * k), 1 - Math.max(0, (k - 0.25) / 0.7));
  }
  protected reset(): void { resetEffect(this.h.doc(), 'transition', this.target); this.fly(false); }
}
type WordSide = 'appear' | 'highlight' | 'leave' | 'follow';
let wordSide: WordSide = 'highlight';
const PART: Record<WordSide, Part> = { appear: 'wordsIn', highlight: 'wordsHighlight', leave: 'wordsOut', follow: 'follow' };
/** The styles of the follow camera, each playing on three words. */
class FollowTiles {
  readonly root = el('div.tiles.follows');
  private readonly boxes: { name: string; g: CanvasRenderingContext2D; b: HTMLElement; e: Effect }[];
  private last = 0;
  constructor(pick: (name: string) => void) {
    this.boxes = ['Off', ...Object.keys(FOLLOWS)].map(name => {
      const canvas = el<'canvas'>('canvas'), b = el<'button'>('button.tile', canvas, el('span', name)), e = sampleEffect(WORDS);
      Object.assign(e.map, FOLLOWS[name], { followEnd: '0.6', followZoom: '400', followBend: '75' });
      Object.assign(canvas, { width: 168, height: 104 });
      b.type = 'button';
      b.onclick = () => pick(name);
      return { name, g: canvas.getContext('2d')!, b, e };
    });
    this.root.append(...this.boxes.map(x => x.b));
  }
  set(now: string): void { for (const b of this.boxes) b.b.classList.toggle('on', b.name === now); }
  tick(playing: boolean): void {
    const now = performance.now();
    if (playing || now - this.last < 33 || !fontReady(HAFS) || !this.root.isConnected) return;
    this.last = now;
    const say = ['\u0628\u0650\u0633\u06e1\u0645\u0650', '\u0671\u0644\u0644\u0651\u064e\u0647\u0650', '\u0671\u0644\u0631\u0651\u064e\u062d\u06e1\u0645\u064e\u0670\u0646\u0650', '\u0671\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650'], long = 4.6, t = (now / 1000) % (long + 0.6);
    for (const { name, g, e } of this.boxes) {
      const W = g.canvas.width, H = g.canvas.height;
      g.reset();
      g.fillStyle = '#101012'; g.fillRect(0, 0, W, H);
      g.font = `26px "${HAFS}"`; g.textBaseline = 'alphabetic'; g.direction = 'rtl'; g.textAlign = 'right';
      const wide = say.map(w => g.measureText(w).width), all = wide.reduce((a, b) => a + b + 5, -5);
      let x = (W + all) / 2;
      const words = say.map((_, i) => { const w = { x: x - wide[i]!, y: H / 2 - 22, w: wide[i]!, h: 36, line: 0, start: i * 1.1 }; x -= wide[i]! + 5; return w; }), line = { x: words.at(-1)!.x, w: words[0]!.x + words[0]!.w - words.at(-1)!.x }, film = name === 'Off' ? null : filmOf(words, line, long, W, H, e, { before: false, after: false, turn: 0, em: 26 }), f = film && filmAt(film, long, Math.min(long, t));
      if (f) { const b = g.createLinearGradient(-f.shot.x * W * 1.6, 0, W * 2.4 - f.shot.x * W * 1.6, H); ['#2a0708', '#6b1512', '#240506', '#7a2413', '#1c0304'].forEach((c, i) => b.addColorStop(i / 4, c)); g.fillStyle = b; g.fillRect(0, 0, W, H); }
      g.fillStyle = '#f4f4f5';
      words.forEach((w, i) => {
        if (!f || !film) { g.fillText(say[i]!, w.x + w.w, H / 2 + 6); return; }
        const q = 1 - f.lit[i]!, cx = w.x + w.w / 2, cy = H / 2, at = (dx: number, dy: number) => filmPoint(film, f, [W, H], cx, cx + dx, cy + dy), o = at(0, 0), a = at(2, 0), b = at(0, 2), alpha = e.raw('followOthers') === 'Dimmed' ? 1 - 0.7 * q : 1 - q;
        const put = (dy: number, colour: string, k: number) => { g.save(); g.globalAlpha = alpha * k; g.fillStyle = colour; g.setTransform((a[0] - o[0]) / 2, (a[1] - o[1]) / 2, (b[0] - o[0]) / 2, (b[1] - o[1]) / 2, o[0], o[1] + dy); if (film.deep) { const z = 1 / (1 + 6 * q ** 1.6); g.setTransform(((a[0] - o[0]) / 2) * z, 0, 0, ((b[1] - o[1]) / 2) * z, W / 2 + (o[0] - W / 2) * z, H * 0.15 + (o[1] - H * 0.15) * z); } g.fillText(say[i]!, w.w / 2, 6); g.restore(); };
        if (film.layers) { g.save(); g.globalAlpha = 0.16 * alpha; g.setTransform(3.4, 0, 0, 3.4, W / 2 + (cx - film.mid * W) * 1.1, H * 0.34); g.fillText(say[i]!, w.w / 2, 6); g.restore(); }
        if (film.wall?.kind === 'carved') for (let n = 7; n > 0; n--) put(-n, '#6f6a5f', 1);
        put(0, '#f4f4f5', 1);
      });
    }
  }
}
/** What `How curved` means in the shapes that are not a curve. */
const BEND: Record<string, string> = { Floor: 'How flat it lies', Dome: 'How far up you look', Carved: 'How thick', Spiral: 'How tight' };
export class WordPanel extends Panel {
  private readonly moves = new MotionTiles(TRANSITIONS, o => this.choose(o));
  private readonly marks = new MotionTiles(HIGHLIGHTS, o => this.choose(o));
  private choose(o: string): void { this.write(wordSide, o, true, o === WAVE); this.h.play(PART[wordSide]); }
  private readonly follows = new FollowTiles(o => this.style(o));
  /** One of the ready shapes. The first one brings all settings, from one to another the user's own settings stay. */
  private style(name: string): void {
    const doc = this.h.doc(), c = this.target;
    this.edit('words/follow' + name, () => {
      for (const [k, v] of Object.entries(followChange(resolveEffect(doc, 'words', c), name))) writeEffect(doc, 'words', k, v, c);
      const t = resolveEffect(doc, 'transition', c);
      if (name !== 'Off' && t.raw('in') === NONE && t.raw('out') === NONE) for (const [k, v] of [['in', 'Fade'], ['inTime', '0.35'], ['out', 'Fade'], ['outTime', '0.3'], ['layer', TEXT_ONLY]] as const) writeEffect(doc, 'transition', k, v, c); // soft from caption to caption; any other under Transition
    }, true);
    if (name !== 'Off') this.h.play('follow');
  }
  showFollow(): void { wordSide = 'follow'; }
  private follow(e: Effect): void {
    const doc = this.h.doc(), now = followName(e), c = this.target, caps = c ? [c] : doc.manualCaptions.filter(x => x.kind === CapKind.Words), without = caps.filter(x => !timed(x) && wordCount(x) > 1).length;
    this.body.append(el('p.muted', 'The camera goes close to each word as it is recited, by the word times.'));
    if (without) this.body.append(el('p.no-times', c ? 'This caption has no word times, so the camera stays on the whole ayah. Use AI captions, or tap the words.' : without === caps.length ? 'These captions have no word times, so the camera stays on the whole ayah. Use AI captions, or tap the words.' : `${without} of ${caps.length} captions have no word times: there the camera stays on the whole ayah. Use AI captions, or tap the words.`));
    this.body.append(this.follows.root);
    this.follows.set(now);
    if (!now) this.body.append(el('p.muted', 'This project uses an older style. It stays as it is until you choose one of these.'));
    if (now === 'Off') return;
    const meaning = e.raw('followTr') === 'Meaning of the word', info = quran.translation(doc.captionLook.translationId);
    const words = ['followWords', ...(e.raw('followWords') === 'On' ? ['followWordLang', 'followWordSize'] : [])], shape = LINE_SHAPES.indexOf(e.raw('followCurve')), bent = [...([0, 8, 11].includes(shape) ? [] : ['followBend']), ...(shape > 0 && shape < 4 ? ['followTurn'] : [])], stretched = ['followHold', ...(e.raw('followHold') === HOLDS[0] ? [] : ['followHoldMuch'])], film = e.raw('followMove') === FOLLOW_MOVE[3], moves = e.raw('followBack') === 'Moves with the text' ? ['followDepth'] : [];
    this.body.append(el('section.group', ...(film ? [...bent, 'followZoom', ...stretched, 'followOthers', 'followBack', ...moves, 'followBlur', ...(now ? [] : ['followLine']), 'followEnd', ...words, ...(info ? ['followTr'] : [])] : ['followMove', 'followZoom', 'followBy', 'followOthers', 'followStart', 'followEnd', 'followBack', ...words, ...(info ? ['followTr'] : [])]).map(k => fieldRow(k === 'followBend' && BEND[now] ? { ...fieldIn(WORDS, k), label: BEND[now]! } : film && k === 'followTr' ? { ...fieldIn(WORDS, k), options: ['At the bottom', 'Hidden'] } : !film && k === 'followBack' ? { ...fieldIn(WORDS, k), options: ['Still', 'A little depth'] } : fieldIn(WORDS, k), e.raw(k), (v, again) => { this.write(k, v, again); if (again) this.h.play('follow'); })),
      ...(meaning && info && !info.wbw ? [el('p.muted', 'This translation has no meanings for single words: its whole line stands at the bottom.')] : []),
      el('p.muted', 'How one caption changes into the next: Transition.'), el('div.pills', button('Watch', () => this.h.play('follow'), '', 'play'))));
  }
  /** `stays`: what the wave has reached keeps its colour, as long as it is not told otherwise. */
  private write(key: string, v: string, again: boolean, stays = false): void { this.edit('words/' + key, () => { writeEffect(this.h.doc(), 'words', key, v, this.target); if (stays) writeEffect(this.h.doc(), 'words', 'reach', 'All recited words', this.target); }, again); }
  protected build(): void {
    if (!this.follows) return;
    const e = resolveEffect(this.h.doc(), 'words', this.target), sides = choices<WordSide>([{ value: 'appear', label: 'Appear' }, { value: 'highlight', label: 'Highlight' }, { value: 'leave', label: 'Disappear' }, { value: 'follow', label: 'Follow camera' + (e.raw('follow') === 'On' ? ' \u2022' : '') }], () => wordSide, s => { wordSide = s; this.rebuild(); }, 'tabs words-tabs');
    if (wordSide === 'follow') { this.body.append(sides); this.follow(e); return; }
    const now = e.raw(wordSide), tiles = wordSide === 'highlight' ? this.marks : this.moves, play = () => this.h.play(PART[wordSide]);
    this.body.append(applyTo(e, ['arabic', 'translation'], (k, v) => {
      if (k === 'translation' && v === 'On' && !this.h.doc().captionLook.translationId) { notice('No translation', 'Choose a translation in the Style tab first.'); return; }
      this.write(k, v, true);
    }), sides, tiles.root);
    tiles.set(wordSide === 'highlight' ? 'mark' : wordSide === 'leave' ? 'out' : 'in', now);
    if (now === NONE) return;
    const keys = wordSide === 'highlight' ? [...(usesColour(now) ? ['colour'] : []), 'reach', ...(now === WAVE ? ['waveGlow', 'waveSoft', 'waveRest'] : ['ramp']), ...(usesColour(now) ? ['accents', ...(e.raw('accents') !== 'Off' ? ['accent1', 'accent2'] : [])] : []), 'number'] : [wordSide + 'Time', wordSide + 'When'];
    this.body.append(el('section.group', ...keys.map(k => fieldRow(fieldIn(WORDS, k), e.raw(k), (v, again) => { this.write(k, v, again); if (again) play(); }))));
  }
  override tick(): void { super.tick(); if (wordSide === 'follow') { this.follows.tick(this.h.playing()); return; } (wordSide === 'highlight' ? this.marks : this.moves).tick(this.h.playing()); }
  protected reset(): void { resetEffect(this.h.doc(), 'words', this.target); }
}

// ---------------------------------------------------------------- templates and presets
const ENGLISH = 20; // Saheeh International
const FX_PART = 'fx:';
export class TemplatePanel {
  readonly root = el('div.panel');
  private readonly body = el('div.panel-body');
  private readonly h: PanelHost;
  private presets: Preset[] = [];
  private seen = '-';
  constructor(h: PanelHost) {
    this.h = h;
    this.root.append(this.body);
    void this.load();
  }
  private async load(): Promise<void> { try { this.presets = await store.presets(); } catch { toast('Your presets could not be read.', true); } this.build(); }
  private use(change: () => void): void { this.h.mark(); change(); this.h.edited(); this.build(); }
  /** What the template that is on put into the project and is still there, by the place where it is changed. */
  private added(): [string, string[]][] {
    const doc = this.h.doc(), a = addedBy(doc), named = (e: ProjectElement) => e.kind === 'surah' || e.kind === 'reciter';
    return ([['Words', doc.captionLook && resolveEffect(doc, 'words').raw('follow') === 'On' && TEMPLATES.find(t => t.id === doc.templateId)?.effects.some(x => x[0] === 'words') ? ['Follow camera'] : []], ['Text', ['Arabic', 'Translation', ...a.elements.filter(named).map(elementName)]], ['Others', a.elements.filter(e => !named(e)).map(elementName)], ['Effects', a.effects.map(k => effectLabel(doc, k))], ['Transition', a.transition ? ['Text comes in and goes out'] : []], ['Timeline', a.footage ? ['Stock clips'] : []]] as [string, string[]][]).filter(x => x[1].length);
  }
  /** What a template would bring. */
  private brings(t: (typeof TEMPLATES)[number]): string {
    return [...new Set([...(t.effects.some(x => x[0] === 'words') ? ['a camera that follows the words'] : []), ...(t.footage ? ['stock clips, a new one with every ayah'] : []), ...t.elements(t.places[0]!).map(e => elementName({ ...newElement(e.kind!), ...e })), ...t.effects.filter(([k]) => effectDef(k)!.section === 'video').map(([k]) => effectDef(k)!.label), 'text style'])].join(', ');
  }
  private key(): string { const doc = this.h.doc(), t = TEMPLATES.find(x => x.id === doc.templateId); return [doc.templateId, t ? JSON.stringify(this.added()) : ''].join(); }
  show(): void { this.build(); }
  private build(): void {
    const doc = this.h.doc();
    this.seen = this.key();
    keepScroll(this.body, () => this.body.replaceChildren(el('h3', 'Templates'),
      ...TEMPLATES.filter(t => offered || !t.footage || t.id === doc.templateId).flatMap(t => { const on = t.id === doc.templateId, card = button(t.name, () => void this.template(t), 'card' + (on ? ' on' : '')); return on ? [card, this.made(t)] : [card, el('p.muted.brings', 'Adds: ' + this.brings(t))]; }),
      el('h3', 'My presets'), button('Save current look', () => this.save(), '', 'plus'), doc.job ? button(`Save as ${doc.job.client}'s template`, () => this.h.clientLook(), '', 'check') : '',
      ...this.presets.map(p => el('div.preset', button(p.name, () => void this.apply(p), 'card'), iconButton('Delete preset', 'trash', () => confirmBox('Delete preset?', p.name, 'Delete', () => void store.removePreset(p.id).then(() => this.load()), true))))));
  }
  /** Under the chosen one: back to how it was made, and what it added, to read only: settings live in their own sections. */
  private made(t: (typeof TEMPLATES)[number]): HTMLElement {
    return el('div.template-parts', button('Return to original', () => { this.use(() => originalTemplate(this.h.doc(), t, ENGLISH)); toast(`${t.name} is as it was made. Undo brings your changes back.`); }, '', 'undo'),
      el('p.muted', 'Added to your video, and where you change it:'), el('dl', ...this.added().flatMap(([where, what]) => [el('dt', where), el('dd', what.join(', '))])), el('p.muted', 'On the timeline these have a small dot. Tap one to open its settings.'));
  }
  /** A click on the one that is on changes nothing: only `Return to original` puts it back. */
  private async template(t: (typeof TEMPLATES)[number]): Promise<void> {
    if (t.id === this.h.doc().templateId) return;
    if (t.wantsTranslation && !this.h.doc().captionLook.translationId) await quran.loadTranslation(ENGLISH).catch(() => toast('The translation could not be loaded.', true));
    this.use(() => chooseTemplate(this.h.doc(), t, ENGLISH));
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
  tick(): void { if (this.key() !== this.seen && !this.body.querySelector(':active')) this.build(); }
}

// ---------------------------------------------------------------- the Others tool: surah name, reciter, own texts, pictures, stickers, frames
export interface ElementHost extends SampleHost { /** Captions > Words > Follow camera. */ openFollow(): void; doc(): ProjectDocument; edit(key: string, change: () => void): void; time(): number; seek(t: number): void; /** Plays this stretch once. */ watch(from: number, to: number): void; playing(): boolean; /** The video's end. */ end(): number; pickLogo(done: (mediaId: string) => void): void; pickVideo(done: (mediaId: string) => void): void;
  /** The person of a picture alone, as a new picture. `quiet`: says nothing when it is see-through already. */ cutOut(mediaId: string, quiet: boolean, done: (mediaId: string) => void): void; selected(): string | null; select(id: string | null): void }
export const elementName = (e: ProjectElement): string => (e.kind === 'text' || e.kind === 'reciter') && e.text.trim() ? e.text.trim().slice(0, 24) : e.part === 'person' || e.mediaAssetId === PERSON ? 'Person' : STICKERS.find(s => s.id === e.mediaAssetId)?.name ?? ELEMENT_LABEL[e.kind];
type CameraPage = 'keys' | 'ready' | 'window' | 'more';
let cameraPage: CameraPage = 'keys';
type ThingPage = 'look' | 'path' | 'in' | 'loop' | 'out';
let page: ThingPage = 'look';
export const tenths = (t: number): string => `${Math.floor((Math.max(0, t) + 0.05) / 60)}:${(((Math.floor((Math.max(0, t) + 0.05) * 10) / 10) % 60).toFixed(1)).padStart(4, '0')}`;
export class ElementsPanel {
  readonly root = el('div.panel');
  readonly body: HTMLElement;
  private readonly h: ElementHost;
  private seen = '';
  private readonly samples: Samples;
  private readonly comes = new MotionTiles(TRANSITIONS, o => this.chooseMove(o));
  private readonly loops = new MotionTiles(LOOPS, o => this.chooseMove(o));
  private readonly shots: CameraTiles;
  private readonly only: 'surah' | 'reciter' | null;
  /** `only`: the section of the surah's name or the reciter, with nothing else in it. */
  constructor(h: ElementHost, body = el('div.panel-body'), only: 'surah' | 'reciter' | null = null) { this.only = only; this.h = h; this.shots = new CameraTiles(h, n => { const k = this.camera; if (!k) return; h.edit(k + 'shot' + Date.now(), () => chooseCamera(h.doc(), k, n, h.time())); this.build(); this.watchCamera(k); }); this.samples = new Samples(h, { camera: () => { let k = ''; h.edit('camera' + Date.now(), () => { k = addCamera(h.doc(), h.time()); }); cameraPage = 'keys'; this.select(FX_PART + k); }, follow: () => this.h.openFollow(), thing: (kind, s) => this.add(kind, s), frame: () => { let k = ''; h.edit('frame' + Date.now(), () => { k = addFrame(h.doc()); }); this.select(FX_PART + k); } }); this.body = body; this.root.append(this.body); this.build(); }
  get selected(): string | null { return this.h.selected(); }
  get element(): ProjectElement | undefined { return this.h.doc().elements.find(e => e.id === this.selected); }
  /** The frame that is selected: its key. */
  private get frame(): string | null { const id = this.selected, k = id?.startsWith(FX_PART) ? id.slice(FX_PART.length) : ''; return k && isFrame(k) && this.frames().includes(k) ? k : null; }
  private get camera(): string | null { const id = this.selected, k = id?.startsWith(FX_PART) ? id.slice(FX_PART.length) : ''; return k && isCamera(k) && this.frames().includes(k) ? k : null; }
  /** Frames and camera moves. */
  private frames(): string[] { return activeEffects(this.h.doc()).filter(inOthers); }
  /** What the panel is made of; when it changes it is built again. */
  private key(): string {
    const doc = this.h.doc(), of = (o: (typeof doc.overlays)[number]) => { const e = resolveEffect(doc, effectKey(o)); return [effectKey(o), o.enabled, e.raw('form'), e.raw('border'), e.raw('layer'), o.path?.length, ['window', 'behind', 'come', 'back', 'feel'].map(k => e.raw(k)).join()].join(); }, cam = this.camera;
    return [doc.metadata.aspectRatio, ...doc.overlays.filter(o => inOthers(o.type)).map(of), ...doc.elements.map(e => [e.id, e.move?.path.length, e.move?.in, e.move?.out, e.move?.loop, e.move?.feel].join()), page, page === 'path' && this.element && !this.h.playing() ? pointAt(this.element, this.h.time())?.t : '', cam && !this.h.playing() ? [cameraPage, keyAt(doc, cam, this.h.time())?.t, keysOf(doc, cam).filter(k => k.t < this.h.time()).length].join() : '', this.selected].join('|');
  }
  /** Numbers that also change on the picture and the timeline: their sliders follow where they are. */
  private values(): string {
    const doc = this.h.doc(), e = this.element, k = this.frame, o = k && doc.overlays.find(x => effectKey(x) === k), c = this.camera;
    if (c) return JSON.stringify([keysOf(doc, c), viewOf(doc, c, this.h.time())]);
    return e ? [e.start, e.end, JSON.stringify(placeOf(e, this.h.time()))].join() : o ? JSON.stringify([o.start, o.end, o.values]) : '';
  }
  private seenValues = '';
  /** What the controls write to. Undo puts another object in its place, with the same id. */
  private built: object | undefined;
  private subject(): object | undefined { return this.element ?? this.h.doc().overlays.find(o => effectKey(o) === (this.frame ?? this.camera)); }
  private sync: (() => void)[] = [];
  /** An edit made here: nothing is built again, so the control stays under the finger; the others follow. */
  private mine(): void { this.seen = this.key(); this.seenValues = this.values(); this.sync.forEach(f => f()); }
  select(id: string | null): void { this.h.select(id); this.build(); }
  /** The section opens: its name is the thing that is chosen. */
  enter(): void { const e = this.element, first = this.h.doc().elements.find(x => x.kind === this.only); if (e?.kind !== this.only) this.h.select(first?.id ?? null); this.build(); }
  /** Follows drags on the picture and the timeline; a control under the finger stays. */
  tick(): void {
    if (!hands.dragging) this.samples.tick();
    const still = this.h.playing() || hands.dragging;
    this.comes.tick(still); this.loops.tick(still); this.shots.tick(still); this.lensTick();
    if (this.key() !== this.seen || this.subject() !== this.built) { if (!hands.dragging && !this.body.querySelector(':active')) this.build(); } else if (this.values() !== this.seenValues) this.mine();
  }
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
    const doc = this.h.doc(), e = this.element;
    this.body.replaceChildren(...(this.only ? [] : [this.samples.root]));
    this.samples.root.classList.toggle('low', !!(e || this.frame || this.camera)); // its settings are what counts now
    this.sync = [];
    this.seen = this.key();
    this.seenValues = this.values();
    this.built = this.subject();
    const frames = this.frames(), things = [...doc.elements.filter(x => (this.only ? x.kind === this.only : (x.kind !== 'surah' && x.kind !== 'reciter') || x.id === this.selected)).map(x => ({ value: x.id, label: elementName(x) })), ...(this.only ? [] : frames.map(k => ({ value: FX_PART + k, label: effectLabel(doc, k) })))];
    if (this.only && (!e || e.kind !== this.only)) { this.body.append(things.length ? choices(things, () => '', id => this.select(id), 'chips') : button(this.only === 'surah' ? 'Add the surah name' : 'Add the reciter name', () => this.add(this.only!), 'primary', 'plus')); return; }
    if (things.length > (this.only ? 1 : 0)) this.body.append(choices(things, () => this.selected ?? '', id => this.select(id), 'chips'));
    if (this.frame) { this.frameSettings(this.frame); return; }
    if (this.camera) { this.cameraSettings(this.camera); return; }
    if (!e) { if (!things.length) this.body.append(el('p.muted.center', 'Add your own text, a picture, a sticker or a frame.')); return; }
    const set = <K extends keyof ProjectElement>(k: K, again = false) => (v: ProjectElement[K]) => { this.h.edit(e.id + k, () => { e[k] = v; }); if (again) this.build(); else this.mine(); };
    const live = <T extends { refresh(): void }>(r: T): T => { this.sync.push(() => r.refresh()); return r; };
    const pc = (label: string, k: 'size' | 'opacity' | 'x' | 'y', min: number, max: number) => live(numberRow(label, min, max, 1, () => Math.round((k === 'opacity' ? e.opacity : placeOf(e, this.h.time())[k]) * 100), v => { if (k === 'opacity') set(k)(v / 100); else { this.h.edit(e.id + k, () => putThing(e, this.h.time(), { [k]: v / 100 })); this.mine(); } }, v => v + '%'));
    const head = el('div.part-head', el('h3', elementName(e)), iconButton('Delete ' + elementName(e), 'trash', () => { this.h.edit('delete' + e.id, () => { doc.elements = doc.elements.filter(x => x !== e); }); this.select(null); }, 'sq red'));
    const m = e.move, dot = (label: string, on: unknown) => label + (on && on !== NONE ? ' \u2022' : '');
    this.body.append(head, choices<ThingPage>([{ value: 'look', label: 'Look' }, { value: 'path', label: dot('Animate', m?.path.length) }, { value: 'in', label: dot('Comes in', m?.in) }, { value: 'loop', label: dot('While there', m?.loop) }, { value: 'out', label: dot('Goes out', m?.out) }], () => page, p => { page = p; this.build(); }, 'chips'));
    if (page !== 'look') { this.moves(e, live); return; }
    const g = el('section.group');
    const name = (n: number) => { const s = quran.surah(n); return s ? `${n}. ${s.transliteration}` : 'no captions yet'; };
    if (e.kind === 'surah') g.append(numberRow('Surah', 0, 114, 1, () => e.surah, set('surah'), v => (v ? name(v) : `Auto (${name(surahOf(doc, { ...e, surah: 0 }))})`), '.long'), toggle('Arabic calligraphy', e.showArabic, set('showArabic', true)), ...(e.showArabic ? [row('Style', choices(NAME_STYLES, () => e.nameStyle ?? '', set('nameStyle')))] : []), toggle('Name in English', e.showLatin, set('showLatin')));
    if (e.kind === 'reciter') g.append(textRow('Name', e.text, set('text')), textRow('Name in Arabic', e.arabic, set('arabic')));
    const part = (label: string, k: 'arabicSize' | 'latinSize' | 'gap', min: number, max: number, usual: number) => numberRow(label, min, max, 1, () => Math.round((e[k] ?? usual) * 100), v => set(k)(v / 100), v => v + '%');
    if (e.kind === 'surah' || e.kind === 'reciter') { const ar = e.kind === 'surah' ? e.showArabic : !!e.arabic.trim(), en = e.kind === 'surah' ? e.showLatin : !!e.text.trim(); g.append(...(ar ? [part('Arabic size', 'arabicSize', 30, 300, 1)] : []), ...(en ? [part(e.kind === 'surah' ? 'English size' : 'Name size', 'latinSize', 30, 300, 1)] : []), ...(ar && en ? [part('Space between', 'gap', -60, 300, 0), toggle('English in its own colour', !!e.latinColor, on => { this.h.edit(e.id + 'latin', () => { if (on) e.latinColor = '#D4AF37'; else delete e.latinColor; }); this.build(); }), ...(e.latinColor ? [colourRow('English colour', e.latinColor, set('latinColor'))] : [])] : [])); }
    if (e.kind === 'text') g.append(textRow('Text', e.text, set('text'), true));
    const picture = (id: string, from = '') => { this.h.edit(e.id + 'picture' + id, () => { changePicture(doc, e, id); if (from) e.cutFrom = from; else delete e.cutFrom; }); this.build(); };
    if (e.kind === 'logo') g.append(el('div.pills', button(e.mediaAssetId === PERSON ? 'Choose the picture' : 'Change image', () => (e.part === 'person' ? this.person(e, () => {}) : this.h.pickLogo(id => picture(id))), e.mediaAssetId === PERSON ? 'primary' : '', 'image'),
      ...(e.cutFrom ? [button('Bring background back', () => picture(e.cutFrom!))] : e.mediaAssetId.startsWith('builtin:') ? [] : [button('Remove background', () => this.h.cutOut(e.mediaAssetId, false, id => picture(id, e.mediaAssetId)))])),
      numberRow('Turning', -90, 90, 0.5, () => e.spin ?? 0, v => set('spin')(v), v => (v ? `${v}°/s` : 'Off')), toggle('One colour', !!e.tint, set('tint', true)));
    const s2 = (v: number) => (v ? `${v} s` : 'Off'), fade = (label: string, k: 'fadeIn' | 'fadeOut') => numberRow(label, 0, 3, 0.1, () => e[k] ?? 0, v => set(k)(v), s2);
    g.append(pc('Size', 'size', 20, 400), pc('Opacity', 'opacity', 10, 100), pc('Horizontal position', 'x', 0, 100), pc('Vertical position', 'y', 0, 100), live(numberRow('Rotation', -180, 180, 1, () => Math.round(placeOf(e, this.h.time()).angle), v => { this.h.edit(e.id + 'angle', () => putThing(e, this.h.time(), { angle: v })); this.mine(); }, v => v + '°')), fade('Fade in', 'fadeIn'), fade('Fade out', 'fadeOut'), numberRow('Glow', 0, 200, 5, () => Math.round((e.glow ?? 0) * 100), v => set('glow')(v / 100), v => (v ? v + '%' : 'Off')));
    if (e.kind === 'logo' && (e.tint || e.glow)) g.append(colourRow('Colour', e.color, set('color')));
    if (e.kind !== 'logo') g.append(row('Font', choices(FONTS.map(f => ({ value: f as string, label: f })), () => e.font, set('font'))), toggle('Bold', e.bold, set('bold')), toggle('Shadow', e.shadow, set('shadow')), colourRow('Colour', e.color, set('color')));
    g.append(this.shows(e.id, e));
    this.body.append(g);
  }
  /** One tap: it is chosen and shown once. */
  private chooseMove(o: string): void {
    const e = this.element, p = page;
    if (!e || (p !== 'in' && p !== 'out' && p !== 'loop')) return;
    this.h.edit(e.id + 'move' + p, () => { const m = (e.move ??= { path: [] }); if (o === NONE) delete m[p]; else m[p] = o; });
    this.build();
    if (o !== NONE) this.show(e, p);
  }
  private show(e: ProjectElement, p: ThingPage): void {
    const m = e.move, end = e.end < 0 ? this.h.end() : Math.min(e.end, this.h.end());
    if (!m || end <= e.start) return;
    if (p === 'out') this.h.watch(Math.max(e.start, end - (m.outTime ?? IN_TIME) - 0.4), end);
    else if (p === 'loop') { const t = this.h.time(), from = t >= e.start && t < end - 1 ? t : e.start; this.h.watch(from, Math.min(end, from + Math.min(6, (m.every ?? EVERY) * 1.5))); }
    else if (p === 'in') this.h.watch(e.start, Math.min(end, e.start + (m.inTime ?? IN_TIME) + 0.4));
    else if (m.path.length > 1) this.h.watch(Math.max(0, e.start + m.path[0]!.t - 0.3), Math.min(end, e.start + m.path.at(-1)!.t + 0.4));
  }
  private moves(e: ProjectElement, live: <T extends { refresh(): void }>(r: T) => T): void {
    const g = el('section.group'), m = e.move, secs = (v: number) => `${Math.round(v * 10) / 10} s`, edit = (what: string, f: () => void, again = false) => { this.h.edit(e.id + 'move' + what, f); if (again) this.build(); else this.mine(); };
    const watch = (p: ThingPage) => button('Watch', () => this.show(e, p), '', 'play');
    if (page === 'in' || page === 'out') {
      const p = page, k = p === 'in' ? 'inTime' as const : 'outTime' as const;
      this.comes.set(p, m?.[p] ?? NONE);
      this.body.append(this.comes.root);
      if (m?.[p]) this.body.append((g.append(numberRow('Duration', 0.1, 3, 0.1, () => m[k] ?? IN_TIME, v => edit(k, () => { m[k] = v; }), secs), el('div.pills', watch(p))), g));
      return;
    }
    if (page === 'loop') {
      this.loops.set('loop', m?.loop ?? NONE);
      this.body.append(this.loops.root);
      if (m?.loop) this.body.append((g.append(numberRow(m.loop === 'Shake' ? 'Calm' : 'One round', 0.5, 20, 0.5, () => m.every ?? EVERY, v => edit('every', () => { m.every = v; }), secs), ...(m.loop === 'Turn round' ? [toggle('Other way', (m.power ?? 1) < 0, on => edit('power', () => { m.power = on ? -1 : 1; }))] : [numberRow('Strength', 10, 400, 10, () => Math.round((m.power ?? 1) * 100), v => edit('power', () => { m.power = v / 100; }), v => v + '%')]), el('div.pills', watch('loop'))), g));
      return;
    }
    // Its own way: points on the picture.
    const now = () => this.h.time(), path = m?.path ?? [], here = pointAt(e, now());
    if (!path.length) {
      this.body.append((g.append(el('p.muted', 'Press Animate. Then go to another moment and drag, resize or turn it on the video. It moves there by itself.'), el('div.pills', button('Animate', () => {
        const end = e.end < 0 ? this.h.end() : e.end, t = Math.min(Math.max(now(), e.start), Math.max(e.start, end - 0.05));
        this.h.seek(t);
        edit('path', () => { addPoint(e, t); }, true);
      }, 'primary'))), g));
      return;
    }
    g.append(el('p.muted', standsStill(e) ? 'All keyframes are at the same place, so it does not move. Tap one below, then drag it on the video or use the sliders under Look.' : path.length === 1 ? 'Keyframe 1 is set. Go to another moment, then drag, resize or turn it on the video.' : 'Move it at any moment to add or change a keyframe.'));
    g.append(row('Keyframes', choices(path.map(q => ({ value: q, label: tenths(e.start + q.t) })), () => here ?? null!, q => { this.h.seek(e.start + q.t); this.build(); }, 'pills')));
    g.append(el('div.pills', here ? button('Delete keyframe', () => edit('less', () => removePoint(e, here), true)) : button('Set keyframe', () => edit('more', () => { addPoint(e, now()); }, true)), ...(path.length > 1 ? [watch('path')] : []), button('Remove movement', () => edit('none', () => stopPath(e, now()), true))));
    if (here && path.length > 1) g.append(live(numberRow('Moment', 0, Math.max(1, (e.end < 0 ? this.h.end() : e.end) - e.start), 0.05, () => here.t, v => { edit('when', () => movePoint(e, here, v)); this.h.seek(e.start + here.t); this.mine(); }, v => tenths(e.start + v))));
    if (path.length > 1) g.append(choices(FEELS.map(f => ({ value: f as string, label: f })), () => m!.feel ?? FEELS[0], v => { edit('feel', () => { m!.feel = v; }); this.show(e, 'path'); }));
    this.body.append(g);
  }
  /** From a little before the first keyframe until it is back. */
  private watchCamera(key: string): void { const p = keysOf(this.h.doc(), key), o = this.overlay(key); if (p.length) this.h.watch(Math.max(0, Math.min(o?.start ?? 0, p[0]!.t) - 0.3), Math.min(this.h.end(), (o?.end ?? -1) < 0 ? p.at(-1)!.t + 1 : o!.end! + 0.3)); }
  private overlay(key: string) { return this.h.doc().overlays.find(x => effectKey(x) === key); }
  /** What the camera sees now, small, while the box on the video is being moved. */
  private readonly lens = el<'canvas'>('canvas.lens');
  private lensAt = 0;
  private lensTick(): void {
    const k = this.camera, now = performance.now(), doc = this.h.doc(), box = this.lens.parentElement;
    if (!k || !this.lens.isConnected || !box) return;
    show(box, !this.h.playing()); // while it plays the video itself shows it
    if (this.h.playing() || now - this.lensAt < 45) return;
    this.lensAt = now;
    const a = ratioOf(doc.metadata.aspectRatio), hi = 220, w = Math.round(hi * a), g = this.lens.getContext('2d')!, e = resolveEffect(doc, k);
    if (this.lens.width !== w) { this.lens.width = w; this.lens.height = hi; this.pane.width = w; this.pane.height = hi; }
    const q = this.pane.getContext('2d')!;
    q.fillStyle = '#000'; q.fillRect(0, 0, w, hi);
    const pic = this.h.picture(), [pw, ph] = pic?.pictureSize ?? [1, 1], z = Math.min(w / pw, hi / ph); // whole, as on the video
    if (pic?.picture) try { q.drawImage(pic.picture as CanvasImageSource, (w - pw * z) / 2, (hi - ph * z) / 2, pw * z, ph * z); } catch { /* not there yet */ }
    drawView(g, this.pane, { ...viewOf(doc, k, this.h.time()), window: windowOf(e, a) }, e.raw('behind'), e.raw('around'));
  }
  private readonly pane = document.createElement('canvas');
  private cameraSettings(key: string): void {
    const doc = this.h.doc(), e = resolveEffect(doc, key), name = effectLabel(doc, key), g = el('section.group'), path = keysOf(doc, key), now = () => this.h.time(), here = keyAt(doc, key, now()), i = here ? path.indexOf(here) : -1;
    const edit = (what: string, change: () => void, again = false) => { this.h.edit(key + what, () => { change(); fitCamera(doc, key); look.touch(); }); if (again) this.build(); else { this.mine(); this.shots.set(cameraName(doc, key)); } };
    const field = (k: string, again = false) => { const f = e.def.fields.find(x => x.key === k)! as Field & { min: number; max: number; step: number }, r = numberRow(f.label, f.min, f.max, f.step, () => resolveEffect(doc, key).num(k), v => edit(k, () => writeEffect(doc, key, k, String(v)), again), v => `${Math.round(v * 10) / 10}${f.unit}`); this.sync.push(() => r.refresh()); return r; };
    const on = (k: string, label: string) => toggle(label, e.raw(k) === 'On', x => edit(k, () => writeEffect(doc, key, k, x ? 'On' : 'Off'), true));
    const part = (label: string, k: 'zoom' | 'x' | 'y' | 'angle', min: number, max: number, by: number, unit: string) => { const r = numberRow(label, min, max, 1, () => Math.round(viewOf(doc, key, now())[k] * by), v => edit('view' + k, () => setView(doc, key, now(), { [k]: v / by })), v => v + unit); this.sync.push(() => r.refresh()); return r; };
    this.body.append(el('div.part-head', el('h3', name), button('Watch', () => this.watchCamera(key), '', 'play'), iconButton('Delete ' + name, 'trash', () => { this.h.edit('delete' + key, () => removeEffect(doc, key)); this.select(null); }, 'sq red')),
      choices<CameraPage>([{ value: 'keys', label: 'Keyframes' }, { value: 'ready', label: 'Ready moves' }, { value: 'window', label: 'Window' + (e.raw('window') === 'None' ? '' : ' \u2022') }, { value: 'more', label: 'More' }], () => cameraPage, p => { cameraPage = p; this.build(); }, 'chips'));
    if (cameraPage === 'ready') { this.shots.set(cameraName(doc, key)); this.body.append(el('p.muted', path.length > 1 ? 'One tap replaces your keyframes, between the first and the last one.' : 'One tap sets two keyframes from here on. Change them afterwards as you like.'), this.shots.root); return; }
    if (cameraPage === 'keys') {
      const stop = (t: number) => { this.h.seek(t); this.build(); }, before = [...path].reverse().find(k => k.t < now() - 0.05), after = path.find(k => k.t > now() + 0.05), back = iconButton('Keyframe before', 'arrowleft', () => before && stop(before.t), 'sq'), next = iconButton('Next keyframe', 'arrow', () => after && stop(after.t), 'sq');
      const less = here && button('Delete keyframe', () => edit('less', () => removeKey(doc, key, here), true), '', 'trash');
      back.disabled = !before; next.disabled = !after;
      if (less) less.disabled = path.length < 2;
      const says = cameraStands(doc, key) ? 'All keyframes show the same, so the camera does not move. Choose one, then change the box.' : path.length < 2 ? 'Keyframe 1 is set. Go to another moment on the timeline, then move or resize the box on the video.' : 'The box is what the camera sees. Change it at any moment: that sets a keyframe there.';
      this.body.append(el('div.lens-row', el('div.lens-box', this.lens, el('span.muted', 'Camera sees')), el('p.muted', says)));
      g.append(el('div.pills.cam-keys', back, less || button('Set keyframe', () => edit('more', () => setView(doc, key, now()), true), 'primary', 'plus'), next),
        choices(path.map((k, n) => ({ value: n, label: tenths(k.t) })), () => i, n => stop(path[n]!.t)),
        part('Zoom', 'zoom', 100, 600, 100, '%'), part('Left, right', 'x', 0, 100, 100, '%'), part('Up, down', 'y', 0, 100, 100, '%'), part('Rotation', 'angle', -180, 180, 1, '\u00b0'));
      if (here && path.length > 1) { const r = numberRow('Moment', 0, Math.max(1, this.h.end()), 0.05, () => keysOf(doc, key)[i]?.t ?? 0, v => { edit('when' + i, () => moveKey(doc, key, i, v)); this.h.seek(keysOf(doc, key)[i]!.t); this.mine(); }, v => tenths(v)); this.sync.push(() => r.refresh()); g.append(r); }
      if (path.length > 1) g.append(row('Between them', choices(FEELS.map(f => ({ value: f as string, label: f })), () => e.raw('feel'), v => { edit('feel', () => writeEffect(doc, key, 'feel', v), true); this.watchCamera(key); })));
    } else if (cameraPage === 'window') {
      const kind = e.raw('window'), pick = (k: string) => choices(e.def.fields.find(x => x.key === k)!.options.map(v => ({ value: v, label: v })), () => e.raw(k), v => edit(k, () => writeEffect(doc, key, k, v), true));
      this.body.append(el('div.lens-row', el('div.lens-box', this.lens, el('span.muted', 'Camera sees')), el('p.muted', 'The video shows inside this shape while the camera works.')));
      g.append(row('Shape', pick('window')), ...(kind === 'None' ? [] : [field('winSize'), ...(kind === 'Rounded' ? [field('winRound')] : []), field('winSoft'), row('Around it', pick('behind')), ...(e.raw('behind') === 'Colour' ? [colourRow('Colour', e.raw('around'), hex => edit('around', () => writeEffect(doc, key, 'around', hex)))] : [])]));
    } else {
      g.append(on('back', 'Go back to normal after the last keyframe'), on('come', 'Glide in before the first keyframe'), ...(e.raw('back') === 'On' || e.raw('come') === 'On' ? [field('backTime')] : []), toggle('Text moves with the camera', e.raw('layer') === TOGETHER, x => edit('layer', () => setLayer(doc, key, x ? TOGETHER : VIDEO_ONLY), true)), field('shake'), ...(e.num('shake') ? [field('speed')] : []));
    }
    this.body.append(g);
  }
  /** When it shows. */
  private shows(id: string, x: { start?: number; end?: number }): HTMLElement {
    const a = () => x.start ?? 0, b = () => x.end ?? -1, says = () => (a() <= 0 && b() < 0 ? 'Whole video' : b() < 0 ? 'From ' + clock(a()) : `${clock(a())} to ${clock(b())}`), value = el('span.value', says());
    const times = (from: number, to: number) => { this.h.edit(id + 'time', () => { const was = x.start ?? 0; x.start = from; x.end = to; keepPoints(x, was); look.touch(); }); this.mine(); };
    this.sync.push(() => setText(value, says()));
    return el('div.row', el('div.row-head', el('span.label', 'Shows'), value), el('div.pills', button('Whole video', () => times(0, -1)), button('Start here', () => times(this.h.time(), b() > this.h.time() ? b() : -1)),
      button('End here', () => { const t = this.h.time(); if (t > a() + 0.1) times(a(), t); else notice('Shows', `The end must come after the start (${clock(a())}).`); })));
  }
  /** A frame closes the video from its sides; its window is also moved, sized and turned on the picture. */
  private frameSettings(key: string): void {
    const doc = this.h.doc(), e = resolveEffect(doc, key), o = doc.overlays.find(x => effectKey(x) === key)!, name = effectLabel(doc, key), g = el('section.group');
    const edit = (what: string, change: () => void, again = false) => { this.h.edit(key + what, change); if (again) this.build(); else this.mine(); };
    // Fine steps under the finger, whole numbers to read.
    const live = (label: string, min: number, max: number, unit: string, get: () => number, set: (v: number) => void) => { const r = numberRow(label, min, max, 0.1, get, set, v => Math.round(v) + unit); this.sync.push(() => r.refresh()); return r; };
    g.append(live('All sides', 0, 45, '%', () => Math.max(0, frameIn(doc, key)) * 100, v => edit('all', () => closeFrame(doc, key, v / 100))));
    for (const f of e.def.fields) {
      if (f.key === 'layer' || (f.key === 'round' && e.raw('form') === 'Oval')) continue;
      g.append(f.kind === 'number' ? live(f.label, f.min, f.max, f.unit, () => resolveEffect(doc, key).num(f.key), v => edit(f.key, () => writeEffect(doc, key, f.key, String(v))))
        : fieldRow(f, e.raw(f.key), (v, again) => edit(f.key, () => writeEffect(doc, key, f.key, v), again)));
    }
    g.append(layerRow(e.raw('layer'), [VIDEO_ONLY, TOGETHER], v => edit('layer', () => setLayer(doc, key, v), true)), this.shows(FX_PART + key, o));
    this.body.append(el('div.part-head', el('h3', name), iconButton('Delete ' + name, 'trash', () => { this.h.edit('delete' + key, () => removeEffect(doc, key)); this.select(null); }, 'sq red')), g);
  }
}
