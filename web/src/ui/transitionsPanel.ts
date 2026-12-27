// The Transitions section: how one clip changes into the next, for videos, pictures and stock clips alike. It works on one
// cut (the chosen clip's, else the one nearest the playhead) or on all of them. The boxes play each one.
import type { ProjectDocument, TimelineClip } from '../model/document.ts';
import { SCENE, lookOf, scenesOf, setLook } from '../rules/footage.ts';
import { CLIP_TRANSITIONS, WARM_GREY, clamp, pictureEnd } from '../rules/timeline.ts';
import { EASES, LONGEST, MIXES, MIX_GROUPS, eased, mixOf } from '../rules/transitions.ts';
import { mixPictures } from '../render/mixer.ts';
import { button, choices, colourRow, el, iconButton, numberRow, row, setText, show, toggle } from './kit.ts';
import { keepScroll, passOn, tenths, type ElementHost } from './panels.ts';

export interface TransitionHost extends ElementHost { chosenClip(): string | null; chooseClip(id: string): void }
interface Cut { id: string; at: number; end: number; stock: boolean }
const WITH_TEXT = 'With the text', OLD = CLIP_TRANSITIONS.filter(x => x[0]);
let group = MIX_GROUPS[0]!, everyone = false;
const W = 132, H = 82;
/** Two stand-in pictures: a warm evening and a cool morning. */
function scenes(): [HTMLCanvasElement, HTMLCanvasElement] {
  const make = (sky: [string, string], sun: string, x: number, hills: [string, string]) => {
    const c = el<'canvas'>('canvas'), g = c.getContext('2d')!, f = (Object.assign(c, { width: W, height: H }), g.createLinearGradient(0, 0, 0, H));
    f.addColorStop(0, sky[0]); f.addColorStop(1, sky[1]);
    g.fillStyle = f; g.fillRect(0, 0, W, H);
    g.fillStyle = sun; g.beginPath(); g.arc(W * x, H * 0.36, 11, 0, 7); g.fill();
    hills.forEach((h, i) => { g.fillStyle = h; g.beginPath(); g.moveTo(0, H); for (let q = 0; q <= W; q += 4) g.lineTo(q, H * (0.62 + i * 0.16) + Math.sin(q / (17 - i * 5) + i * 2 + x * 9) * (9 - i * 3)); g.lineTo(W, H); g.fill(); });
    return c;
  };
  return [make(['#3b2a5c', '#f0915a'], '#ffe3a8', 0.7, ['#7a3f55', '#3a2038']), make(['#4f9ed0', '#d8f0ea'], '#ffffff', 0.28, ['#4b9c86', '#1f5a55'])];
}
export class TransitionsPanel {
  readonly root = el('div.panel');
  readonly body = el('div.panel-body');
  private readonly h: TransitionHost;
  private readonly boxes: { id: string; g: CanvasRenderingContext2D; b: HTMLElement }[];
  private readonly tiles = el('div.tiles');
  private readonly pics = scenes();
  private readonly stockOnly: boolean;
  private seen = '';
  private last = 0;
  /** The boxes that have a picture: while the video plays they stand still. */
  private readonly drawn = new Set<string>();
  private sync: (() => void)[] = [];
  /** `stockOnly`: a page of the stock clip's settings, without what belongs to the whole video. */
  constructor(h: TransitionHost, stockOnly = false) {
    this.h = h;
    this.stockOnly = stockOnly;
    this.boxes = MIXES.map(t => {
      const canvas = el<'canvas'>('canvas'), b = el<'button'>('button.tile', canvas, el('span', t.name));
      Object.assign(canvas, { width: W, height: H });
      b.type = 'button';
      b.onclick = () => this.pick(t.id);
      return { id: t.id, g: canvas.getContext('2d')!, b };
    });
    passOn(this.tiles);
    this.root.append(this.body);
  }
  private get doc(): ProjectDocument { return this.h.doc(); }
  private cuts(): Cut[] {
    const d = this.doc;
    if (d.footage) return scenesOf(d).slice(1).map(s => ({ id: s.key, at: s.start, end: s.end, stock: true }));
    return d.videoClips.slice(1).map(c => ({ id: c.id, at: c.timelineStart, end: c.timelineStart + c.sourceOut - c.sourceIn, stock: false }));
  }
  private cut(list = this.cuts()): Cut | undefined {
    const on = this.h.selected(), id = on?.startsWith(SCENE) ? on.slice(SCENE.length) : this.h.chosenClip(), mine = list.find(c => c.id === id), t = this.h.time();
    if (mine) return mine;
    if (id && (scenesOf(this.doc)[0]?.key === id || this.doc.videoClips[0]?.id === id)) return list[0]; // the first clip: the change out of it
    return list.reduce<Cut | undefined>((b, c) => (!b || Math.abs(c.at - t) < Math.abs(b.at - t) ? c : b), undefined);
  }
  private clip(c: Cut): TimelineClip | undefined { return this.doc.videoClips.find(x => x.id === c.id); }
  private now(c: Cut): { id: string; length: number; ease: string; colour: string } {
    if (c.stock) { const l = lookOf(this.doc, c.id); return { id: l.change, length: l.length, ease: l.ease, colour: l.tint || mixOf(l.change)?.colour || '#000000' }; }
    const k = this.clip(c)!;
    return { id: k.transition, length: k.transitionLength, ease: k.transitionEase ?? '', colour: k.transitionColour ?? mixOf(k.transition)?.colour ?? WARM_GREY };
  }
  /** One setting of this cut, or of all of them. */
  private write(c: Cut, x: { id?: string; length?: number; ease?: string; colour?: string; apart?: boolean }): void {
    if (c.stock) { setLook(this.doc, everyone ? null : c.id, { ...(x.id !== undefined ? { change: x.id, tint: '' } : {}), ...(x.length !== undefined ? { length: x.length } : {}), ...(x.ease !== undefined ? { ease: x.ease } : {}), ...(x.colour !== undefined ? { tint: x.colour } : {}) }); return; }
    for (const k of everyone ? this.doc.videoClips.slice(1) : [this.clip(c)!]) {
      if (x.id !== undefined) { if (!k.transition && !k.transitionLength) k.transitionLength = 0.7; k.transition = x.id; delete k.transitionColour; }
      if (x.length !== undefined) k.transitionLength = x.length;
      if (x.ease !== undefined) k.transitionEase = x.ease;
      if (x.colour !== undefined) k.transitionColour = x.colour;
      if (x.apart !== undefined) k.textApart = x.apart;
    }
  }
  private edit(what: string, change: () => void, again = false): void { this.h.edit('cut' + what + (again ? Date.now() : ''), change); if (again) this.build(); else { this.seen = this.key(); this.sync.forEach(f => f()); } }
  private pick(id: string): void { const c = this.cut(); if (!c) return; this.edit('id', () => this.write(c, { id }), true); if (id) this.watch(c); }
  private watch(c: Cut): void { const { length, id } = this.now(c), before = mixOf(id) ? 0.7 : 0.7 + length / 2; this.h.watch(Math.max(0, c.at - before), Math.min(this.h.end(), c.at + length + 0.5)); }
  private go(c: Cut | undefined): void { if (!c) return; if (c.stock) this.h.select(SCENE + c.id); else this.h.chooseClip(c.id); this.h.seek(c.at); this.show(); }
  private key(): string { const l = this.cuts(), c = this.cut(l); return [l.length, c?.id, c && JSON.stringify(this.now(c)), c && this.clip(c)?.textApart, everyone, group, JSON.stringify(this.doc.ends)].join('|'); }
  show(): void { const c = this.cut(), id = c ? this.now(c).id : ''; group = mixOf(id)?.group ?? (id ? WITH_TEXT : group); this.build(); }
  tick(): void {
    if (this.key() !== this.seen && !this.h.playing() && !this.body.querySelector(':active')) this.build(); else this.sync.forEach(f => f());
    const now = performance.now();
    if (now - this.last < 40 || !this.tiles.isConnected) return;
    this.last = now;
    const view = this.body.getBoundingClientRect(), inner = this.tiles.getBoundingClientRect(), t = (now / 1000) % 2.4, still = this.h.playing(), p = still ? 0.4 : eased(clamp((t - 0.5) / 1.1, 0, 1));
    for (const { id, g, b } of this.boxes) {
      if (!b.isConnected || (still && this.drawn.has(id))) continue;
      this.drawn.add(id);
      const r = b.getBoundingClientRect();
      if (r.bottom < Math.max(view.top, inner.top) || r.top > Math.min(view.bottom, inner.bottom)) continue;
      mixPictures(g, this.pics[0], this.pics[1], { id, p, colour: mixOf(id)!.colour ?? '#000000' });
    }
  }
  build(): void { keepScroll(this.body, () => this.fill()); }
  private fill(): void {
    const list = this.cuts(), c = this.cut(list), b = this.body;
    this.sync = [];
    this.seen = this.key();
    b.replaceChildren();
    if (!c) b.append(el('p.muted.center', 'A transition goes between two clips. Add a second video or picture, or split a clip, then choose one here.'));
    else {
      const i = list.findIndex(x => x.id === c.id), says = () => { const x = this.cuts()[i]; return x ? `Cut ${i + 1} of ${list.length}, at ${tenths(x.at)}` : ''; }, title = el('span.value.cut-at', says()), n = this.now(c), old = OLD.some(x => x[0] === n.id);
      this.sync.push(() => setText(title, says()));
      const back = iconButton('Cut before', 'arrowleft', () => this.go(list[i - 1]), 'sq'), on = iconButton('Next cut', 'arrow', () => this.go(list[i + 1]), 'sq');
      back.disabled = i < 1; on.disabled = i >= list.length - 1;
      b.append(el('div.part-head', back, title, on, button('Watch', () => this.watch(c), '', 'play')),
        choices([{ value: false, label: 'This cut' }, { value: true, label: 'All cuts' }], () => everyone, v => { everyone = v; if (v) this.edit('all', () => this.write(c, { id: n.id, length: n.length, ease: n.ease, ...(n.colour ? { colour: n.colour } : {}) }), true); else this.build(); }, 'tabs'));
      const groups = [...MIX_GROUPS, ...(c.stock ? [] : [WITH_TEXT])];
      if (!groups.includes(group)) group = groups[0]!;
      b.append(choices([{ value: '', label: 'None' }, ...groups.map(g => ({ value: g, label: g + (mixOf(n.id)?.group === g || (old && g === WITH_TEXT) ? ' \u2022' : '') }))], () => (n.id ? group : group), g => { if (!g) this.pick(''); else { group = g; this.build(); this.tiles.scrollTop = 0; } }, 'chips'));
      if (group === WITH_TEXT) b.append(el('p.muted', 'These change the video and the text together.'), choices(OLD.map(([value, label]) => ({ value, label })), () => n.id, v => this.pick(v)));
      else {
        this.tiles.replaceChildren(...this.boxes.filter(x => mixOf(x.id)!.group === group).map(x => { x.b.classList.toggle('on', x.id === n.id); return x.b; }));
        b.append(this.tiles);
      }
      if (n.id) {
        const g = el('section.group'), length = numberRow('Length', 0.1, old ? 2 : LONGEST, 0.1, () => this.now(c).length, v => this.edit('length', () => this.write(c, { length: v })), v => v.toFixed(1) + ' s');
        this.sync.push(() => length.refresh());
        g.append(length);
        if (!old) g.append(row('Speed', choices(EASES, () => n.ease, v => this.edit('ease', () => this.write(c, { ease: v }), true))));
        if (n.id === 'colour' || mixOf(n.id)?.colour) g.append(colourRow('Colour', n.colour, hex => this.edit('colour', () => this.write(c, { colour: hex }))));
        if (old) g.append(toggle('Leave the text out', !!this.clip(c)?.textApart, v => this.edit('apart', () => this.write(c, { apart: v }))));
        b.append(g);
      }
    }
    if (!this.stockOnly && this.h.end() > 0) this.ends();
  }
  /** How the whole video begins and ends. */
  private ends(): void {
    const doc = this.doc, e = doc.ends, time = (v: number) => (v ? v.toFixed(1) + ' s' : 'Off'), more = el('div'), see = () => show(more, e.fadeIn > 0 || e.fadeOut > 0);
    more.append(row('How', choices([{ value: false, label: 'Fade' }, { value: true, label: 'Old TV' }], () => !!e.tv, v => { this.edit('tv', () => { if (v) e.tv = true; else delete e.tv; }, true); this.h.seek(Math.max(0.05, e.fadeIn * 0.5)); })), colourRow('Fade colour', e.colour, hex => this.edit('endcolour', () => { e.colour = hex; })), toggle('Leave the text out', e.textApart, v => this.edit('endapart', () => { e.textApart = v; })));
    see();
    this.body.append(el('section.group', el('h3', 'Start and end of the video'),
      numberRow('Fade in', 0, 3, 0.1, () => e.fadeIn, v => { this.edit('in', () => { e.fadeIn = v; }); see(); this.h.seek(v / 2); }, time), numberRow('Fade out', 0, 3, 0.1, () => e.fadeOut, v => { this.edit('out', () => { e.fadeOut = v; }); see(); this.h.seek(pictureEnd(doc) - v / 2); }, time), more));
  }
}
