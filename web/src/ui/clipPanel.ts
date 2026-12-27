// The settings of a stock clip, opened by picking the clip on the timeline: the library, its picture, colours, the change
// into it, and how often the clips change. The same panel in the project and on the captions screen.
import type { ClipLook, ProjectDocument } from '../model/document.ts';
import { ALL, CHANGES, MINE, NEVER, OFTEN, OWN, SCENE, SECONDS, SETS, STOCK, USUAL, begin, chooseSet, clipLength, clipName, clipsOf, duplicate, findStock, isStill, lie, clipSize, lock, lookOf, removeScene, replaceClip, rhythm, sceneAt, scenesOf, setLook, shuffle, splitAt, timedByHand, type Scene } from '../rules/footage.ts';
import { ratioOf } from '../rules/timeline.ts';
import { offered, posterOf } from '../media/footage.ts';
import { button, choices, el, hands, iconButton, notice, numberRow, row, setText, toast, toggle } from './kit.ts';
import { keepScroll, tenths, type ElementHost } from './panels.ts';

export interface ClipHost extends ElementHost { pickMedia(done: (mediaId: string) => void): void; /** Effects chosen now go on this stretch only. */ effectsOver(from: number, to: number): void }
type Page = 'library' | 'picture' | 'colours' | 'change' | 'timing';
let page: Page = 'library', everyone = false, group = '', words = '';
const COLOURS: readonly { label: string; look: ClipLook }[] = [
  { label: 'As filmed', look: {} }, { label: 'Warm', look: { warm: 45, colour: 10 } }, { label: 'Cool', look: { warm: -40, contrast: 10 } }, { label: 'Vivid', look: { colour: 45, contrast: 25 } },
  { label: 'Faded', look: { colour: -35, contrast: -25 } }, { label: 'Night', look: { bright: -45, warm: -35, contrast: 15 } }, { label: 'Black and white', look: { colour: -100, contrast: 20 } },
];

export class ClipPanel {
  readonly root = el('div.panel');
  private readonly body = el('div.panel-body');
  private readonly h: ClipHost;
  private seen = '';
  private sync: (() => void)[] = [];
  constructor(h: ClipHost) { this.h = h; this.root.append(this.body); }
  private get doc(): ProjectDocument { return this.h.doc(); }
  private scene(): Scene | undefined { const id = this.h.selected(); return id?.startsWith(SCENE) ? scenesOf(this.doc).find(s => SCENE + s.key === id) : undefined; }
  /** The playhead's clip, when none is chosen. */
  take(): void { if (this.scene() || !this.doc.footage) return; const l = scenesOf(this.doc), s = l[sceneAt(l, this.h.time())]; if (s) this.h.select(SCENE + s.key); }
  open(p: Page): void { page = p; this.show(); }
  show(): void { this.take(); this.build(); }
  private key(): string { return [JSON.stringify(this.doc.footage), this.h.selected(), this.doc.metadata.aspectRatio, scenesOf(this.doc).length, page, everyone].join('|'); }
  tick(): void {
    if (this.key() !== this.seen) { if (!hands.dragging && !this.body.querySelector(':active, input[type=search]:focus')) this.build(); } else this.sync.forEach(f => f());
  }
  /** One undo step; `then` = the clip that is chosen afterwards. */
  private edit(what: string, change: () => string | null | void, again = true): void {
    let to: string | null | void = null;
    this.h.edit('clip' + what + (again ? Date.now() : ''), () => { to = change(); });
    if (to) this.h.select(SCENE + (to as string));
    if (again) this.build(); else { this.seen = this.key(); this.sync.forEach(f => f()); }
  }
  build(): void { keepScroll(this.body, () => this.fill()); }
  private fill(): void {
    const f = this.doc.footage, s = this.scene();
    this.sync = [];
    this.seen = this.key();
    this.body.replaceChildren();
    if (s) this.head(s);
    else if (f) this.body.append(el('p.muted', 'Tap a clip on the timeline to change it.'));
    else this.body.append(el('p.muted', 'Tap a clip: it covers your video, behind the text.'));
    const pages: { value: Page; label: string }[] = [{ value: 'library', label: 'Clips' }, ...(s ? [{ value: 'picture' as const, label: 'Picture' }, { value: 'colours' as const, label: 'Colours' }, { value: 'change' as const, label: 'Transition' }] : []), ...(f ? [{ value: 'timing' as const, label: 'Timing' }] : [])];
    const now = pages.some(p => p.value === page) ? page : 'library';
    if (pages.length > 1) this.body.append(choices(pages, () => now, p => { page = p; this.build(); this.body.scrollTop = 0; }, 'chips'));
    if (now === 'library') this.library(s); else if (now === 'timing') this.timing(); else if (s) { this.whom(); this[now](s); }
  }
  private head(s: Scene): void {
    const doc = this.doc, says = () => { const list = scenesOf(doc), i = list.findIndex(x => x.key === s.key), x = list[i]; return x ? `Clip ${i + 1} of ${list.length}, ${tenths(x.start)} to ${tenths(x.end)}` : ''; }, when = el('span.value', says()), locked = !!doc.footage!.hand[s.key]?.locked;
    this.sync.push(() => setText(when, says()));
    this.body.append(el('div.part-head', el('h3', clipName(doc, s.clip)), iconButton('Delete this clip', 'trash', () => { this.edit('gone', () => removeScene(doc, s.key)); this.h.select(null); this.build(); }, 'sq red')), when, el('div.pills.clip-acts',
      button('Split', () => { let k: string | null = null; this.edit('split', () => (k = splitAt(doc, this.h.time()))); if (!k) notice("Can't split", 'Move the playhead a little further into the clip.'); }, '', 'split'),
      button('Copy', () => { let k: string | null = null; this.edit('copy', () => (k = duplicate(doc, s.key))); if (!k) notice("Can't copy", 'This clip is too short to share its time with a copy.'); }, '', 'duplicate'),
      button(locked ? 'Unlock' : 'Lock', () => { this.edit('lock', () => lock(doc, s.key, !locked)); if (!locked) toast('Locked: shuffle and other groups leave this clip alone.'); }, locked ? 'on' : '', 'lock')));
  }
  // ---------------------------------------------------------------- the library
  private library(s: Scene | undefined): void {
    const doc = this.doc, f = doc.footage, own = f?.own ?? [], find = el<'input'>('input.field'), tiles = el('div.tiles.clips');
    const groups = [...(own.length ? [OWN] : []), ALL, ...SETS];
    if (!groups.includes(group)) group = f && groups.includes(f.set) ? f.set : ALL;
    const use = (id: string) => this.edit('use', () => { if (!doc.footage) return begin(doc, id); if (s) replaceClip(doc, s.key, id); return null; });
    const fill = () => {
      const ids = words.trim() ? findStock(words) : clipsOf(doc, group);
      tiles.replaceChildren(...ids.map(id => {
        const mine = id.startsWith(MINE), b = el<'button'>('button.tile' + (id === s?.clip ? '.on' : '')), pic = el<'img'>('img'), still = mine && isStill(doc, id) ? this.h.still(id.slice(MINE.length)) : null;
        if (mine) { if (still) { const c = el<'canvas'>('canvas'), k = Math.max(160 / still.width, 100 / still.height); Object.assign(c, { width: 160, height: 100 }); c.getContext('2d')!.drawImage(still as CanvasImageSource, (160 - still.width * k) / 2, (100 - still.height * k) / 2, still.width * k, still.height * k); b.append(c); } b.append(el('span', clipName(doc, id))); }
        else { pic.src = posterOf(id); pic.alt = ''; pic.loading = 'lazy'; b.append(pic); b.title = `Filmed by ${STOCK.find(x => x.id === id)!.by}, Pixabay`; }
        b.type = 'button';
        b.ariaLabel = mine ? clipName(doc, id) : `${clipName(doc, id)}: ${STOCK.find(x => x.id === id)!.tags.split(',').slice(0, 3).join(',')}`;
        b.onclick = () => use(id);
        return b;
      }), ...(ids.length ? [] : [el('p.muted', 'Nothing found. Try another word, for example sea, snow or mosque.')]));
    };
    Object.assign(find, { type: 'search', value: words, placeholder: 'Search clips: snow, sea, mosque' });
    find.ariaLabel = 'Search clips';
    find.oninput = () => { words = find.value; fill(); };
    fill();
    this.body.append(...(offered ? [find, choices(groups.map(g => ({ value: g, label: g })), () => (words.trim() ? '' : group), g => { group = g; words = ''; this.build(); }, 'chips')] : []), tiles,
      el('div.pills', button('My video or photo', () => this.h.pickMedia(id => this.edit('own', () => { const first = !doc.footage; if (first) begin(doc, MINE + id); doc.footage!.own.push(id); group = OWN; if (first) return 's#0'; if (s) replaceClip(doc, s.key, MINE + id); return null; })), '', 'video'),
        ...(f ? [button(`Use ${group === ALL ? 'all groups' : group} everywhere`, () => this.edit('set', () => chooseSet(doc, group))), button('Shuffle', () => this.edit('shuffle', () => shuffle(doc)), '', 'swap')]
          : [button(`${group === ALL ? 'All groups' : group}, new clip every ayah`, () => { this.edit('begin', () => { begin(doc, clipsOf(doc, group)[0]!); doc.footage!.set = group; doc.footage!.hand = {}; doc.footage!.every = 1; }); this.show(); })])));
    const by = s && STOCK.find(x => x.id === s.clip);
    if (by) this.body.append(el('p.muted', `This clip: filmed by ${by.by}, Pixabay`));
  }
  // ---------------------------------------------------------------- how it looks
  private whom(): void { this.body.append(choices([{ value: false, label: 'This clip' }, { value: true, label: 'All clips' }], () => everyone, v => { everyone = v; this.build(); }, 'tabs')); }
  private set(s: Scene, change: ClipLook, again = false): void { this.edit('look' + Object.keys(change).join() + (everyone ? '' : s.key), () => setLook(this.doc, everyone ? null : s.key, change), again); }
  private number(s: Scene, label: string, k: 'speed' | 'zoom' | 'x' | 'y' | 'dark' | 'bright' | 'contrast' | 'colour' | 'warm' | 'length', min: number, max: number, text: (v: number) => string, by = 1, step = 1): HTMLElement {
    const r = numberRow(label, min, max, step, () => Math.round(lookOf(this.doc, s.key)[k] * by * 100) / 100, v => this.set(s, { [k]: v / by }), text);
    this.sync.push(() => r.refresh());
    return r;
  }
  private back(s: Scene, keys: (keyof ClipLook)[], look: ClipLook = {}): HTMLElement { return button('Reset', () => this.set(s, Object.fromEntries(keys.map(k => [k, look[k] ?? USUAL[k]])), true), '', 'undo'); }
  private picture(s: Scene): void {
    const doc = this.doc, g = el('section.group'), len = clipLength(doc, s.clip), pc = (v: number) => Math.round(v) + '%', still = len === Infinity;
    if (!still && !everyone) {
      const r = numberRow('Starts at', 0, Math.max(0.1, len - 1), 0.1, () => lookOf(doc, s.key).from, v => { this.edit('from' + s.key, () => setLook(doc, s.key, { from: v }), false); const x = scenesOf(doc).find(q => q.key === s.key); if (x) this.h.seek(Math.min(x.start + (lookOf(doc, s.key).change ? lookOf(doc, s.key).length : 0), x.end - 0.05)); }, v => v.toFixed(1) + ' s');
      this.sync.push(() => r.refresh());
      g.append(r);
    }
    if (!still) g.append(this.number(s, 'Speed', 'speed', 25, 300, v => (v / 100).toFixed(2).replace(/0$/, '') + 'x', 100, 5));
    g.append(this.number(s, 'Zoom', 'zoom', 100, 400, pc, 100));
    const k = lookOf(doc, s.key), [w, h] = clipSize(doc, s.clip), r = ratioOf(doc.metadata.aspectRatio), { room } = lie(w, h, r, 1, k), side = this.number(s, 'Left, right', 'x', -100, 100, v => String(Math.round(v)), 100), up = this.number(s, 'Up, down', 'y', -100, 100, v => String(Math.round(v)), 100);
    const free = () => { const { room: q } = lie(w, h, r, 1, lookOf(doc, s.key)); side.hidden = q[0] < 0.002; up.hidden = q[1] < 0.002; };
    side.hidden = room[0] < 0.002; up.hidden = room[1] < 0.002;
    this.sync.push(free);
    g.append(side, up, el('p.muted', 'Zoom in, then drag the picture on the video to move it.'), el('div.pills', this.back(s, everyone ? ['speed', 'zoom', 'x', 'y'] : ['from', 'speed', 'zoom', 'x', 'y'])));
    this.body.append(g);
  }
  private colours(s: Scene): void {
    const all: (keyof ClipLook)[] = ['bright', 'contrast', 'colour', 'warm'], pc = (v: number) => String(Math.round(v)), whole = (l: ClipLook) => Object.fromEntries(all.map(k => [k, l[k] ?? 0])) as ClipLook, now = JSON.stringify(whole(lookOf(this.doc, s.key)));
    this.body.append(choices(COLOURS.map(c => ({ value: JSON.stringify(whole(c.look)), label: c.label })), () => now, v => this.set(s, JSON.parse(v) as ClipLook, true), 'chips'),
      el('section.group', this.number(s, 'Darkness', 'dark', 0, 90, v => Math.round(v) + '%'), this.number(s, 'Brightness', 'bright', -100, 100, pc), this.number(s, 'Contrast', 'contrast', -100, 100, pc), this.number(s, 'Colour', 'colour', -100, 100, pc), this.number(s, 'Warmth', 'warm', -100, 100, pc),
        el('div.pills', this.back(s, [...all, 'dark']), ...(everyone ? [] : [button('Effects on this clip', () => { const x = this.scene(); if (x) this.h.effectsOver(x.start, x.end >= this.h.end() - 0.02 ? -1 : x.end); }, '', 'effects')]))));
  }
  private change(s: Scene): void {
    const doc = this.doc, first = scenesOf(doc)[0]?.key === s.key, see = () => { const x = (everyone && first ? scenesOf(doc)[1] : this.scene()) ?? s; if (x.start > 0) this.h.watch(Math.max(0, x.start - 0.8), x.start + lookOf(doc, x.key).length + 0.6); };
    if (first && !everyone) { this.body.append(el('p.muted', 'This is the first clip: nothing changes into it. Choose the next clip, or All clips.')); return; }
    this.body.append(el('section.group', row('Into the clip', choices(CHANGES, () => lookOf(doc, s.key).change, v => { this.set(s, { change: v }, true); see(); })), ...(lookOf(doc, s.key).change ? [this.number(s, 'Length', 'length', 2, 20, v => (v / 10).toFixed(1) + ' s', 10), el('div.pills', button('Watch', see, '', 'play'))] : [])));
  }
  private timing(): void {
    const doc = this.doc, f = doc.footage!, own = timedByHand(doc);
    const set = (every: number, seconds = f.seconds) => { this.edit('timing' + (every === SECONDS ? seconds : ''), () => rhythm(doc, every, seconds)); this.show(); };
    const g = el('section.group', row('New clip', choices(OFTEN, () => f.every, v => set(v))));
    if (f.every === SECONDS) { const r = numberRow('Seconds', 2, 20, 0.5, () => f.seconds, v => { this.h.edit('clipseconds', () => rhythm(doc, SECONDS, v)); this.take(); this.seen = this.key(); }, v => v + ' s'); g.append(r); }
    if (own && f.every !== NEVER) g.append(el('p.muted', 'You moved, added or deleted some clips. Those stay as you left them, the others follow.'), el('div.pills', button('Undo my timing', () => set(f.every), '', 'undo')));
    else if (f.every > 0) g.append(el('p.muted', 'When you move the captions, the clips move with them.'));
    this.body.append(g);
  }
}
