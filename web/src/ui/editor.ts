// The editor of one project: preview, timeline, clip tools, import, the Others tool, the captions screen and export.
import { LEVELS, Pace, type Level } from './pace.ts';
import { Backdrop, CapKind, MediaKind, clipEnd, findMedia, newClip, type Caption, type EffectMask, type OverlayEffect, type Placement, type ProjectDocument, type ProjectElement, type TapTake, type Target, type TimelineClip } from '../model/document.ts';
import * as T from '../rules/timeline.ts';
import { ClipMap, captionsOf, shownAt } from '../rules/captions.ts';
import { look, resolveStyle, writeStyle } from '../rules/style.ts';
import { EFFECTS, TEMPLATES, addedBy, brought, applyTemplate, coversAll, frameShape, isFrame, shapeFrame, effectDef, effectKey, effectLabel, effectShows, inOthers, isCamera, placedEffects, removeEffect, wholeMask } from '../rules/effects.ts';
import { FX, drawOrder, moveThing, roomFor, settleLayers, thingLayers } from '../rules/layers.ts';
import { cameraBox, keysOf, moveKey, shapeCamera } from '../rules/camera.ts';
import { keepPoints, movePoint, placeOf, putThing, type Place } from '../rules/moves.ts';
import { elementFonts, filmOn, filmRect, layoutCaption, thingRect, type Layout, type Rect } from '../render/captionDraw.ts';
import { Compositor, type FrameInput } from '../render/compositor.ts';
import { fontReady, fonts, quran, scriptOf } from '../quran/quran.ts';
import { ImportError, type Library } from '../media/library.ts';
import { cutOut } from '../media/cutout.ts';
import { Player } from '../media/player.ts';
import { store } from '../media/store.ts';
import { FootagePlayer, offered, posterOf } from '../media/footage.ts';
import { MINE, SCENE, clipName, clipSize, lie, lookOf, moveCut, removeScene, reorder, sceneAt, scenesOf, setLook, splitAt } from '../rules/footage.ts';
import { mixWhole } from '../render/mixer.ts';
import { TransitionsPanel, type TransitionHost } from './transitionsPanel.ts';
import { ClipPanel, type ClipHost } from './clipPanel.ts';
import { defaultEdge, defaultRate, exportSupported, exportVideo, framesAt, type Exported } from '../media/export.ts';
import { CaptionsScreen } from './captionsScreen.ts';
import { Modal, button, choices, colourPicker, colourRow, el, hands, iconButton, modalOpen, notice, numberRow, row, setIcon, setText, show, toast, toggle } from './kit.ts';
import { EffectsPanel, NUMBER_ID, effectSpan, ElementsPanel, chooseEffect, elementName, independent, type ElementHost, type PanelHost } from './panels.ts';
import { MainTimeline, THING, rowCount, zoomButtons, type Drag, type Things } from './timelines.ts';
import { framePose, type Pose } from '../rules/motion.ts';

/** Sizes that are not a size: shut, and all the room there is. */
const SHUT = -9999, FULL = 9999;
const ACCEPT = 'video/*,audio/*,image/*,.mkv,.m4a,.opus,.flac';

export class Editor {
  readonly root = el('div.editor');
  readonly doc: ProjectDocument;
  readonly lib: Library;
  readonly player: Player;
  captions: CaptionsScreen | null = null;
  private readonly footage: FootagePlayer;
  private readonly gpu: Compositor;
  private readonly canvas = el<'canvas'>('canvas.picture');
  get canvas_(): HTMLElement { return this.canvas; }
  private readonly stage = el('div.stage');
  private readonly frame: Frame;
  private readonly timeline: MainTimeline;
  private readonly head = el('header.bar');
  private readonly title = el('div.title');
  private readonly status = el('small', 'Saved on this device');
  private readonly empty: HTMLElement;
  private readonly banner = el('div.banner', el('span', 'Select the recitation to caption'), button('Cancel', () => this.setPicking(false)));
  private readonly lower = el('div.lower');
  private readonly divider = el('div.divider', el('i'));
  /** Between the timeline and the panel with captions, effects and the rest. */
  private readonly splitter = el('div.splitter', el('i'));
  /** The text or logo that is selected, on the picture and on both timelines. */
  thing: string | null = null;
  private readonly mainPane = el('div.main-pane');
  private readonly tools = el('nav.tools');
  private readonly play = iconButton('Play', 'play', () => this.toggle(), 'round');
  private readonly undoB = iconButton('Undo', 'undo', () => this.undo());
  private readonly redoB = iconButton('Redo', 'redo', () => this.redo());
  private readonly time = el('span.time');
  private readonly backdropVideo = el<'video'>('video');
  private elements: ElementsPanel | null = null;
  private effects: EffectsPanel | null = null;
  private clips: ClipPanel | null = null;
  private cuts: TransitionsPanel | null = null;
  private selected: string | null = null;
  private picking = false;
  private past: string[] = [];
  private future: string[] = [];
  private burst = { key: '', at: 0 };
  private saving = 0;
  private dirty = false;
  private stale = true;
  private raf = 0;
  private last = 0;
  /** How finely the preview is worked out: coarser only while it moves and only as far as this device needs. */
  private readonly pace = new Pace();
  private quality: Level = LEVELS[1]!;
  private drewAt = 0;
  private movedAt = -1e9;
  private wasPlaying = false;
  private warmed = -1;
  private placing: Placement | null = null;
  private picker: ((hex: string) => void) | null = null;
  private importing = false;
  private readonly leave: () => void;
  private readonly off = new AbortController();

  readonly things: Things = {
    things: () => { const { rows, count } = thingLayers(this.doc), mine = addedBy(this.doc).effects, row = (id: string) => rows.get(id) ?? 0; return [...this.doc.elements.map(e => ({ row: row(e.id), id: e.id, start: e.start, end: e.end, made: !!this.doc.templateId && brought(this.doc, e), name: elementName(e), icon: e.kind === 'logo' ? 'image' as const : 'style' as const, effect: false, marks: e.move?.path.map(m => e.start + m.t) ?? [] })),
      ...placedEffects(this.doc).map(o => ({ row: row(FX + effectKey(o)), id: FX + effectKey(o), start: o.start ?? 0, end: o.path && (o.end ?? -1) >= 0 ? Math.min(o.end!, Math.max(this.player.end, (o.start ?? 0) + 0.2)) : o.end ?? -1, marks: o.path?.map(k => k.t) ?? [], bare: !!o.path, made: mine.includes(effectKey(o)), name: effectLabel(this.doc, effectKey(o)), icon: 'effects' as const, effect: true })),
      ...scenesOf(this.doc).map(s => ({ row: count, id: SCENE + s.key, start: s.start, end: s.end, name: clipName(this.doc, s.clip), icon: this.doc.footage!.hand[s.key]?.locked ? 'lock' as const : 'video' as const, effect: false, clip: true, made: !!this.doc.footage!.made, ...(s.clip.startsWith(MINE) ? {} : { poster: posterOf(s.clip) }) }))]; },
    last: () => this.player.end, thing: () => this.thing, pickThing: id => this.pickThing(id), trimThing: (id, edge) => this.trimThing(id, edge), tapMark: (id, i) => this.tapMark(id, i), dragMark: (id, i) => this.dragMark(id, i),
    holdThing: id => { this.player.pause(); this.selected = null; if (id.startsWith(FX)) chooseEffect(id.slice(FX.length)); this.thingHost.select(id); }, moveThing: (id, start, end, row, fresh) => this.moveThing(id, start, end, row, fresh),
  };
  readonly thingHost: ElementHost = {
    still: id => this.lib.still(id), picture: () => this.rawPicture(), openFollow: () => { if (!this.captions) this.openCaptions(); this.captions?.openFollow(); },
    doc: () => this.doc, edit: (k, f) => this.editThing(k, f), time: () => this.player.time, pickLogo: d => this.pickLogo(d), pickVideo: d => this.pickImage('video/*', d, MediaKind.Video), cutOut: (id, quiet, d) => void this.cutOut(id, quiet, d), selected: () => this.thing,
    seek: t => { this.stopWatch(); this.player.pause(); this.player.seekTo(T.clamp(t, 0, this.player.end)); this.stale = true; }, watch: (from, to) => this.watch(from, to), playing: () => this.player.playing, end: () => this.player.end,
    select: id => { this.thing = id; this.redraw(); this.timeline.dirty = true; if (this.captions) this.captions.timeline.dirty = true; },
  };
  readonly cutHost: TransitionHost = { ...this.thingHost, edit: (k, f) => { this.editThing(k, f); this.player.edited(); }, chosenClip: () => this.selected, chooseClip: id => this.select(id) };
  readonly clipHost: ClipHost = { ...this.cutHost, edit: this.thingHost.edit, pickMedia: d => this.pickImage('image/*,video/*', d), effectsOver: (from, to) => { this.thingHost.select(null); effectSpan.on = null; if (this.captions) this.captions.openEffect(); else this.section('effects'); effectSpan.on = { from, to }; (this.captions?.effectsPanel ?? this.effects)?.rebuild(); } };
  /** The effects panel outside the captions screen: whole project, the timeline's own undo. */
  private readonly effectHost: PanelHost = {
    doc: () => this.doc, current: () => null, mark: () => this.remember(this.snap()), edited: () => this.touched(), play: () => {}, playing: () => this.player.playing, layout: () => null, place: () => {},
    elements: this.thingHost, effectChosen: t => this.effectChosen(t), clientLook: () => void this.clientLook(), picture: () => this.rawPicture(), pickColour: d => this.pickColour(d),
  };
  constructor(doc: ProjectDocument, lib: Library, leave: () => void) {
    this.doc = doc;
    settleLayers(doc);
    this.lib = lib;
    this.leave = leave;
    this.player = new Player(doc, lib);
    this.gpu = new Compositor(this.canvas, lib.still);
    this.footage = new FootagePlayer(lib);
    this.footage.onchange = () => { this.stale = true; };
    this.footage.onfail = why => { if (this.lostClip++ === 0) toast(why, true); };
    this.player.onstop = why => { if (why) toast(why, true); this.stale = true; };
    lib.onchange = () => { this.timeline.dirty = true; if (this.captions) this.captions.timeline.dirty = true; this.stale = true; };
    Object.assign(this.backdropVideo, { muted: true, loop: true, playsInline: true });
    this.frame = new Frame(this);
    this.empty = el('div.empty', el('b', 'Add a video, image or recitation'), button('Add media', () => this.import(), 'primary', 'plus'));
    this.timeline = new MainTimeline({
      time: () => this.player.time, from: () => 0, to: () => this.player.end, begin: () => this.beginScrub(), scrub: t => this.scrubTo(t), done: () => this.endScrub(),
      ...this.things, doc: () => doc, lib, selected: () => this.selected, select: id => this.select(id), picking: () => this.picking, pick: c => this.pickClip(c),
      trim: (id, edge) => this.trim(id, edge), openCut: id => { this.select(id); this.section('cuts'); }, reorder: (id, to) => this.run('Move clip', () => T.reorder(doc, id, to)), moveAudio: (id, start, layer, fresh) => this.run('Move clip', () => T.moveAudio(doc, id, start, layer, fresh)),
    });
    this.stage.append(this.canvas, this.frame.root, this.empty);
    const add = button('Add media', () => this.import(), 'add', 'plus');
    add.title = 'Add media to the timeline';
    this.mainPane.append(el('div.controls', this.play, this.undoB, this.redoB, this.time, el('span.grow'), zoomButtons(() => this.timeline), add), this.timeline.root, this.banner);
    this.root.append(this.head, this.stage, this.lower);
    this.stage.addEventListener('pointerdown', e => this.stageDown(e));
    this.stage.addEventListener('wheel', e => { if (!this.sceneKey) return; e.preventDefault(); this.sizeClip(Math.exp(-e.deltaY / 600)); }, { passive: false });
    // While a slider of a panel moves, nothing lies over the picture; let go = the box is back.
    this.root.addEventListener('input', e => { if ((e.target as HTMLElement).matches('.panel-body .slider')) this.frame.root.classList.add('away'); });
    for (const k of ['change', 'pointerup', 'pointercancel']) addEventListener(k, () => this.frame.root.classList.remove('away'), { signal: this.off.signal, capture: true }); // also when the slider itself has gone meanwhile
    this.dragSizes();
    show(this.banner, false);
    this.section('main');
    const on = { signal: this.off.signal };
    addEventListener('keydown', e => this.keys(e), on);
    addEventListener('pagehide', () => void this.save(), on);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.player.pause(); void this.save(); } }, on);
    // Only real files are dropped here. The browser also "drags" marked text and pictures when something is moved: never that.
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files'), drop = (on: boolean) => this.root.classList.toggle('dropping', on);
    this.root.addEventListener('dragstart', e => e.preventDefault(), on);
    this.root.addEventListener('dragover', e => { if (files(e)) { e.preventDefault(); drop(true); } }, on);
    this.root.addEventListener('dragleave', e => { if (!this.root.contains(e.relatedTarget as Node | null)) drop(false); }, on);
    this.root.addEventListener('drop', e => { drop(false); if (files(e)) { e.preventDefault(); void this.addFiles([...e.dataTransfer!.files]); } }, on);
    fonts.onload.add(this.fontArrived);
    new ResizeObserver(() => this.relayout()).observe(this.stage);
    elementFonts(doc).forEach(fontReady);
    this.raf = requestAnimationFrame(this.tick);
  }
  private lostClip = 0;
  private readonly fontArrived = () => { this.stale = true; this.captions?.fontsChanged(); };

  // ---------------------------------------------------------------- screens
  private section(what: 'main' | 'text' | 'effects' | 'captions' | 'clips' | 'cuts'): void {
    this.effects?.close();
    this.effects = null;
    if (what === 'main' && this.thing) this.thing = null;
    const help = button('Shortcuts', () => shortcuts(), 'plain pc');
    const icons = button('Export', () => this.exportSheet(), 'export', 'export');
    this.root.dataset['section'] = what === 'effects' || what === 'clips' || what === 'cuts' ? 'text' : what; // the same layout
    setText(this.title, '');
    if (what === 'captions') {
      this.title.append(el('b', 'Captions'));
      this.head.replaceChildren(iconButton('Back to timeline', 'back', () => this.closeCaptions()), this.title, iconButton('Caption another media', 'swap', () => { this.closeCaptions(); this.setPicking(true); }), help, this.canvasB, icons);
      this.lower.replaceChildren(this.divider, this.captions!.timelineBox, this.splitter, this.captions!.root);
      this.placeUndo();
    } else {
      this.title.append(el('b', this.doc.metadata.name), this.status);
      this.head.replaceChildren(iconButton('Back to projects', 'back', () => void this.exit()), this.title, help, this.canvasB, icons);
      this.elements = what === 'text' ? new ElementsPanel(this.thingHost) : null;
      if (what === 'effects') { this.effects = new EffectsPanel(this.effectHost); this.effects.rebuild(); }
      this.clips = what === 'clips' ? new ClipPanel(this.clipHost) : null;
      this.clips?.show();
      this.cuts = what === 'cuts' ? new TransitionsPanel(this.cutHost) : null;
      this.cuts?.show();
      const panel = this.elements ?? this.effects ?? this.clips ?? this.cuts;
      this.lower.replaceChildren(this.divider, this.mainPane, ...(panel ? [this.splitter, el('div.section', el('div.section-head', el('b', this.effects ? 'Effects' : this.clips ? 'Stock clips' : this.cuts ? 'Transitions' : 'Others'), iconButton('Close', 'close', () => this.section('main'))), panel.root)] : []), this.tools);
      this.fillTools();
    }
    this.relayout();
  }
  private fillTools(): void {
    const f = T.findClip(this.doc, this.selected), tool = (label: string, ic: Parameters<typeof iconButton>[1], act: () => void, on = false) => { const b = button(label, act, 'tool' + (on ? ' on' : ''), ic); return b; };
    show(this.tools, !this.picking);
    if (!f) { this.tools.replaceChildren(tool('Quran captions', 'captions', () => this.openCaptions()), tool('Others', 'more', () => this.section(this.elements ? 'main' : 'text'), !!this.elements), tool('Effects', 'effects', () => this.section(this.effects ? 'main' : 'effects'), !!this.effects), tool('Transitions', 'transition', () => this.section(this.cuts ? 'main' : 'cuts'), !!this.cuts), ...(offered || this.doc.footage ? [tool('Stock clips', 'video', () => { if (this.player.end <= 0) { notice('No media yet', 'Add your recitation first. Stock clips then lie over it, behind the text.'); return; } this.section(this.clips ? 'main' : 'clips'); }, !!this.clips)] : [])); return; }
    const m = findMedia(this.doc, f.clip.mediaAssetId), id = f.clip.id, has = (x: string) => this.lib.has(x);
    this.tools.replaceChildren(
      ...(m && m.kind !== MediaKind.Image ? [tool('Captions', 'captions', () => this.pickClip(f.clip))] : []),
      tool('Split', 'split', () => this.run("Can't split", () => T.split(this.doc, id, this.player.time, has))),
      tool('Duplicate', 'duplicate', () => this.run("Can't duplicate", () => T.duplicate(this.doc, id, has))),
      ...(m && m.kind !== MediaKind.Image ? [tool('Volume', 'volume', () => this.volume(f.clip))] : []),
      ...(f.lane === 'video' ? [tool('Transitions', 'transition', () => this.section(this.cuts ? 'main' : 'cuts'), !!this.cuts)] : []),
      tool('Delete', 'trash', () => this.run("Can't delete", () => T.remove(this.doc, id))));
  }
  private select(id: string | null): void { if (id) this.thing = null; this.selected = id; this.timeline.dirty = true; if (!this.captions) this.fillTools(); }
  /** The grips: picture against timeline, timeline against the panel. Each side can be made as small as one likes and shut;
   * a click on the grip of something shut opens it again, a double click puts the usual size back. Sizes are kept. */
  private readonly wide = matchMedia('(min-width: 700px) and (min-aspect-ratio: 1/1)');
  private sizes: Record<string, number> = {};
  private timeKey(): string {
    const s = this.root.dataset['section'], caps = s === 'captions';
    return (this.wide.matches ? '--w-' : '--p-') + (caps ? (this.captions?.styling ? 'strip' : 'caps') : this.wide.matches ? 'main' : 'text');
  }
  private stageKey(): string { return this.root.dataset['section'] === 'captions' ? '--stage-caps' : '--stage-main'; }
  /** px, SHUT or null = the usual size. */
  private setSize(key: string, v: number | null): void {
    if (v === null) { delete this.sizes[key]; this.root.style.removeProperty(key); } else { this.sizes[key] = Math.round(v); this.root.style.setProperty(key, Math.round(v) + 'px'); }
    this.markShut();
  }
  private markShut(): void {
    const w = this.wide.matches, main = this.root.dataset['section'] === 'main', put = (name: string, on: boolean) => this.root.classList.toggle(name, on);
    put('time-shut', (w || !main) && this.sizes[this.timeKey()] === SHUT);
    put('side-shut', w && !main && this.sizes['--side'] === SHUT);
    put('stage-shut', w ? this.sizes[this.timeKey()] === FULL : this.sizes[this.stageKey()] === SHUT);
  }
  private dragSizes(): void {
    const KEY = 'ayah.panes';
    try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>)) this.setSize(k, v); } catch { /* usual sizes */ }
    const keep = () => localStorage.setItem(KEY, JSON.stringify(this.sizes)), time = () => (this.captions ? this.captions.timelineBox : this.mainPane), rows = () => (this.root.dataset['section'] === 'main' && !this.wide.matches ? 0 : this.thingRoom);
    /** What the main timeline keeps when shut: the play and undo row. */
    const floor = () => (this.captions ? 0 : 38);
    const setTime = (h: number, most: number) => this.setSize(this.timeKey(), h < floor() + 26 ? SHUT : h > most - 60 && this.wide.matches ? FULL : Math.min(h, most) - rows());
    const grip = (d: HTMLElement, tip: string, key: () => string, begin: () => (dx: number, dy: number) => void) => {
      let moved = false;
      Object.assign(d, { title: tip, tabIndex: 0, role: 'separator', ariaLabel: tip });
      d.onpointerdown = e => {
        if (e.button) return;
        e.preventDefault();
        d.setPointerCapture(e.pointerId);
        const at = begin(), { clientX: x, clientY: y } = e;
        moved = false;
        d.classList.add('on');
        d.onpointermove = m => { if (!moved && Math.hypot(m.clientX - x, m.clientY - y) < 4) return; moved = true; at(m.clientX - x, m.clientY - y); };
      };
      d.onpointerup = d.onpointercancel = () => { d.onpointermove = null; d.classList.remove('on'); if (!moved && (this.sizes[key()] === SHUT || this.sizes[key()] === FULL)) this.setSize(key(), null); keep(); };
      d.ondblclick = () => { this.setSize(key(), null); keep(); };
      d.onkeydown = e => {
        const by = { ArrowUp: [0, -24], ArrowDown: [0, 24], ArrowLeft: [-24, 0], ArrowRight: [24, 0] }[e.key];
        if (by) { e.preventDefault(); e.stopPropagation(); begin()(by[0]!, by[1]!); keep(); }
      };
    };
    grip(this.divider, 'Drag to resize the video and the timeline. Double-click: usual size', () => (this.wide.matches ? this.timeKey() : this.stageKey()), () => {
      const stage = this.stage.offsetHeight, h = time().offsetHeight, all = stage + h, main = this.root.dataset['section'] === 'main', below = this.lower.offsetHeight;
      if (this.wide.matches) return (_x, dy) => setTime(h - dy, all);
      const most = stage + below - this.divider.offsetHeight - (main ? this.tools.offsetHeight + 38 : 18);
      return (_x, dy) => this.setSize(this.stageKey(), stage + dy < 50 ? SHUT : Math.min(most, stage + dy));
    });
    grip(this.splitter, 'Drag to resize the panel. Double-click: usual size', () => (this.wide.matches ? '--side' : this.timeKey()), () => {
      const side = this.splitter.nextElementSibling as HTMLElement, w = side.offsetWidth, h = side.offsetHeight, tall = time().offsetHeight;
      if (this.wide.matches) return dx => this.setSize('--side', w - dx < 170 ? SHUT : T.clamp(w - dx, 270, Math.max(270, this.root.clientWidth - 200)));
      return (_x, dy) => setTime(tall + dy, tall + h);
    });
    this.wide.addEventListener('change', () => { this.placeUndo(); this.relayout(); }, { signal: this.off.signal });
  }
  /** On a computer undo and redo of the settings stand in the header, on a phone beside the tabs. */
  private placeUndo(): void { const c = this.captions; if (!c) return; if (this.wide.matches) this.title.after(c.extra); else c.modes.append(c.extra); }

  // ---------------------------------------------------------------- edits, undo, saving
  private snap(): string { return JSON.stringify({ ...this.doc, metadata: { aspectRatio: this.doc.metadata.aspectRatio } }); }
  private remember(before: string): void { this.past.push(before); if (this.past.length > 60) this.past.shift(); this.future = []; this.burst.key = ''; }
  /** Undo can take away what is selected: Delete must not reach for it. */
  dropGone(): void { if (this.thing && !this.things.things().some(t => t.id === this.thing)) this.thingHost.select(null); }
  /** One undo step per setting per gesture. */
  private edit(key: string, change: () => void): void {
    const now = performance.now();
    if (key !== this.burst.key || now - this.burst.at > 1500) this.remember(this.snap());
    this.burst = { key, at: now };
    change();
    this.touched();
  }
  private run(title: string, act: () => T.EditResult): void {
    const before = this.snap(), r = act();
    if (!r.ok) { if (!/already/.test(r.reason)) notice(title, r.reason); this.timeline.dirty = true; return; }
    this.remember(before);
    this.selected = r.select;
    this.clipsChanged();
  }
  private clipsChanged(): void { this.player.edited(); this.touched(); if (!this.captions) this.fillTools(); }
  private travel(from: string[], to: string[]): void {
    const s = from.pop();
    if (!s) return;
    to.push(this.snap());
    const { metadata, ...rest } = JSON.parse(s) as ProjectDocument;
    Object.assign(this.doc, rest);
    this.doc.metadata.aspectRatio = metadata.aspectRatio;
    if (!T.findClip(this.doc, this.selected)) this.selected = null;
    this.burst.key = ''; // what comes next is a step of its own
    this.dropGone();
    look.touch();
    this.elements?.build();
    this.effects?.rebuild();
    this.clips?.build();
    this.cuts?.build();
    this.relayout();
    this.clipsChanged();
  }
  private undo(): void { this.travel(this.past, this.future); }
  private redo(): void { this.travel(this.future, this.past); }
  /** Something worth saving changed. */
  touched(): void {
    if (this.off.signal.aborted) return; // left while something was still arriving: a newer save must not be written over
    settleLayers(this.doc);
    this.dirty = true;
    this.stale = true;
    this.timeline.dirty = true;
    this.undoB.disabled = !this.past.length;
    this.redoB.disabled = !this.future.length;
    setText(this.status, 'Saving');
    clearTimeout(this.saving);
    this.saving = window.setTimeout(() => void this.save(), 600);
  }
  async save(): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    clearTimeout(this.saving);
    try { await store.save(this.doc); if (!this.dirty) setText(this.status, 'Saved on this device'); }
    catch (e) { this.dirty = true; setText(this.status, 'Not saved'); if (!modalOpen()) notice('Not saved', (e as Error).message); }
  }
  private async exit(): Promise<void> {
    this.player.pause();
    await this.save();
    if (this.dirty) return; // the message about it is open: nothing is thrown away
    this.close();
    this.leave();
  }
  close(): void { cancelAnimationFrame(this.raf); this.off.abort(); fonts.onload.delete(this.fontArrived); this.player.close(); this.footage.close(); this.backdropVideo.removeAttribute('src'); this.lib.close(); this.gpu.dispose(); this.root.remove(); }

  // ---------------------------------------------------------------- time
  beginScrub(): void { this.player.beginScrub(); }
  scrubTo(t: number): void { this.player.seekTo(t); this.stale = true; }
  endScrub(): void { this.player.endScrub(); this.stale = true; }
  redraw(): void { this.stale = true; }
  /** Play also while the timeline still glides. */
  private toggle(): void { this.timeline.stop(); this.player.toggle(); }

  // ---------------------------------------------------------------- import
  private import(): void {
    const i = el<'input'>('input');
    Object.assign(i, { type: 'file', multiple: true, accept: ACCEPT });
    i.onchange = () => void this.addFiles([...(i.files ?? [])]);
    i.click();
  }
  private async addFiles(files: File[]): Promise<void> {
    if (this.importing || !files.length) return;
    if (this.captions) { toast('Go back to the timeline to add files.', true); return; }
    this.importing = true;
    this.player.pause();
    const bad: { title: string; message: string }[] = [];
    for (const [n, f] of files.entries()) {
      try {
        setText(this.status, files.length > 1 ? `Adding ${n + 1} of ${files.length}` : 'Adding ' + f.name);
        const a = await this.lib.add(f);
        if (this.off.signal.aborted) return;
        const before = this.snap(), first = !this.doc.videoClips.some(c => findMedia(this.doc, c.mediaAssetId)?.pixelWidth);
        this.remember(before);
        this.doc.media.push(a);
        const c = newClip({ mediaAssetId: a.id, sourceOut: a.kind === MediaKind.Image ? 5 : a.durationSeconds });
        if (a.kind === MediaKind.Audio) {
          c.timelineStart = this.doc.audioClips.length || this.doc.videoClips.length ? Math.min(this.player.time, this.player.end) : 0;
          c.layerIndex = T.freeLayer(this.doc, c.timelineStart, clipEnd(c));
          this.doc.audioClips.push(c);
        } else {
          this.doc.videoClips.push(c);
          T.layoutVideo(this.doc);
          const shape = T.detectAspect(a.pixelWidth, a.pixelHeight);
          if (first && shape !== null) { this.doc.metadata.aspectRatio = shape; this.relayout(); }
          else if (shape !== null && shape !== this.doc.metadata.aspectRatio) toast(`This clip has another shape than the ${T.ratioName(this.doc.metadata.aspectRatio)} canvas: it shows whole. Canvas, at the top, changes the size or fills the sides.`);
        }
        this.selected = null;
        this.clipsChanged();
      } catch (e) { bad.push({ title: e instanceof ImportError ? e.title : 'Import failed', message: (e as Error).message }); } // the other files still come
    }
    this.importing = false;
    this.touched();
    if (bad.length && !this.off.signal.aborted) notice(bad.length > 1 ? `${bad.length} files were not added` : bad[0]!.title, bad.map(b => b.message).join('\n'));
  }
  private pickImage(accept: string, done: (mediaId: string) => void, kind?: number): void {
    const i = el<'input'>('input');
    Object.assign(i, { type: 'file', accept });
    i.onchange = async () => {
      const f = i.files?.[0];
      if (!f) return;
      try {
        const a = await this.lib.add(f);
        if (this.off.signal.aborted) return;
        if (kind === undefined ? a.kind === MediaKind.Audio : a.kind !== kind) { notice('Another kind of file', kind === MediaKind.Image ? 'Choose an image (PNG keeps a see-through background).' : 'Choose a video.'); return; }
        this.doc.media.push(a);
        done(a.id);
      } catch (e) { notice(e instanceof ImportError ? e.title : 'Import failed', (e as Error).message); }
    };
    i.click();
  }
  private async cutOut(id: string, quiet: boolean, done: (id: string) => void): Promise<void> {
    const blob = this.lib.blob(id), m = new Modal('Removing the background', true), bar = el('i'), words = el('p.muted', 'Reading the picture'), stop = new AbortController();
    if (!blob) { m.close(); notice('Background not removed', 'The picture is missing on this device.'); return; }
    m.body.append(el('div.progress', bar), words);
    m.actions.append(button('Cancel', () => stop.abort(new DOMException('Cancelled', 'AbortError'))));
    try {
      const cut = await cutOut(blob, (p, w) => { bar.style.width = p * 100 + '%'; setText(words, w); }, stop.signal);
      if (!cut) { if (!quiet) notice('Nothing to remove', 'This picture already has a see-through background.'); return; }
      const a = await this.lib.add(new File([cut], (findMedia(this.doc, id)?.fileName ?? 'picture').replace(/\.\w+$/, '') + ' cut out.png', { type: 'image/png' }));
      this.doc.media.push(a);
      done(a.id);
    } catch (e) { if (!stop.signal.aborted) notice('Background not removed', (e as Error).message); } finally { m.close(); }
  }
  private pickLogo(done: (id: string) => void): void { this.pickImage('image/*', done, MediaKind.Image); }

  // ---------------------------------------------------------------- clip tools
  private trim(id: string, edge: T.Edge): Drag | null {
    const before = this.snap(), s = T.beginTrim(this.doc, id, edge, x => this.lib.has(x));
    if (typeof s === 'string') { notice("Can't trim", s); return null; }
    this.player.pause();
    const at0 = edge === 'start' ? s.from.timelineStart : s.from.timelineStart + s.from.sourceOut - s.from.sourceIn;
    let by = 0;
    return {
      move: t => { by = T.applyTrim(this.doc, s, t - at0); this.timeline.dirty = true; },
      end: ok => { if (!ok || Math.abs(by) < 0.001) T.applyTrim(this.doc, s, 0); else this.remember(before); this.clipsChanged(); },
    };
  }
  private volume(c: TimelineClip): void {
    const m = new Modal('Volume'), before = this.snap(), change = (f: () => void) => { f(); this.player.edited(); this.touched(); };
    m.body.append(numberRow('Clip volume', 0, 100, 1, () => Math.round(c.volume * 100), v => change(() => { c.volume = v / 100; }), v => v + '%'), toggle('Mute', c.muted, on => change(() => { c.muted = on; })));
    m.actions.append(button('Done', () => m.close(), 'primary'));
    m.onclose = () => { if (this.snap() !== before) { this.remember(before); this.touched(); } };
  }
  /** The canvas: its shape, how a video of another shape stands in it, and the colour behind everything. Always in the header. */
  private readonly canvasB = button('', () => this.canvasSheet(), 'canvas-b', 'canvas');
  private canvasSheet(): void {
    const b = this.doc.captionBackdrop, m = new Modal('Canvas', false, 'side'), before = this.snap(), hex = '#' + [b.colour.r, b.colour.g, b.colour.b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase(), done = () => { this.stale = true; this.touched(); };
    const shapes = el('div.shapes', ...T.SHAPES.map(({ value, label, use }) => {
      const r = T.ratioOf(value), pic = el('i'), x = el<'button'>('button.shape', el('span.shape-box', pic), el('b', label), el('small', use));
      Object.assign(pic.style, { width: Math.round(r >= 1 ? 30 : 30 * r) + 'px', height: Math.round(r >= 1 ? 30 / r : 30) + 'px' });
      x.type = 'button';
      x.onclick = () => { this.doc.metadata.aspectRatio = value; this.relayout(); done(); light(); };
      x.dataset['shape'] = String(value);
      return x;
    })), light = () => shapes.childNodes.forEach(x => (x as HTMLElement).classList.toggle('on', (x as HTMLElement).dataset['shape'] === String(this.doc.metadata.aspectRatio)));
    light();
    const film = this.doc.videoClips.length > 0 && !this.doc.footage, body = el('div.canvas-rows'), fill = () => {
      const colour = colourPicker(hex, h => { b.colour = { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) }; if (b.kind === Backdrop.None) b.kind = Backdrop.Colour; done(); }), set = (kind: number, id = '') => { b.kind = kind; b.mediaAssetId = id; done(); fill(); };
      const behind = !this.doc.videoClips.length && !this.doc.footage, inside = film || (behind && b.kind >= Backdrop.Image);
      body.replaceChildren(
        ...(behind ? [row('Behind the text', el('div.pills', button('Colour', () => set(Backdrop.Colour), b.kind <= Backdrop.Colour ? 'on' : ''), button('Image', () => this.pickImage('image/*', id => set(Backdrop.Image, id), MediaKind.Image), b.kind === Backdrop.Image ? 'on' : '', 'image'), button('Video', () => this.pickImage('video/*', id => set(Backdrop.Video, id), MediaKind.Video), b.kind === Backdrop.Video ? 'on' : '', 'video')))] : []),
        ...(inside ? [row(film ? 'Your video' : 'Picture', choices([{ value: false, label: 'Show all of it' }, { value: true, label: 'Fill the screen' }], () => !!b.cover, v => { if (v) b.cover = true; else delete b.cover; done(); fill(); }))] : []),
        ...(inside && !b.cover ? [row('Empty sides', choices([{ value: false, label: 'Colour' }, { value: true, label: 'Blurred video' }], () => !!b.blur, v => { if (v) b.blur = true; else delete b.blur; done(); fill(); }))] : []),
        ...(this.doc.footage ? [el('p.muted', 'Stock clips cover the whole screen, so a colour behind them is not seen.')] : inside && (b.cover || b.blur) ? [] : [el('div.row', el('div.row-head', el('span.label', 'Fill colour')), colour)]));
    };
    fill();
    m.body.append(shapes, body);
    m.actions.append(button('Done', () => m.close(), 'primary'));
    m.onclose = () => { if (this.snap() === before) return; if (this.captions) this.captions.changed = true; /* undone with the visit */ else { this.remember(before); this.touched(); } };
  }

  // ---------------------------------------------------------------- captions
  private setPicking(on: boolean): void { this.picking = on; this.selected = null; show(this.banner, on); this.fillTools(); this.timeline.dirty = true; }
  private openCaptions(): void {
    const sounds = [...this.doc.videoClips, ...this.doc.audioClips].filter(c => { const m = findMedia(this.doc, c.mediaAssetId); return m && m.kind !== MediaKind.Image && this.lib.has(m.id); });
    if (!sounds.length) { notice('No media yet', 'Add a video or audio recitation first, then caption it.'); return; }
    const here = T.captionClipAt(this.doc, this.player.time), now = sounds.find(c => c === here && this.doc.manualCaptions.some(k => k.mediaId === c.id)) ?? sounds.find(c => c.id === this.doc.activeCaptionMediaId) ?? (sounds.length === 1 ? sounds[0] : undefined);
    if (now) this.pickClip(now); else this.setPicking(true);
  }
  private pickClip(c: TimelineClip): void {
    const m = findMedia(this.doc, c.mediaAssetId);
    if (!m || !this.lib.has(m.id)) { notice('Media missing', "That clip's source file is missing, so it can't be captioned."); return; }
    if (m.kind === MediaKind.Image) { notice('Pick a recitation', 'Captions are timed against video or audio, not a still image.'); return; }
    this.setPicking(false);
    this.timeline.stop();
    this.player.pause();
    this.opened = this.snap();
    this.doc.activeCaptionMediaId = c.id;
    this.player.solo = c.id;
    this.player.edited();
    this.captions = new CaptionsScreen(this, c);
    this.touched();
    this.section('captions');
  }
  private opened = '';
  private closeCaptions(): void {
    const s = this.captions;
    if (!s) return;
    this.player.pause();
    s.close();
    this.captions = null;
    this.player.solo = null;
    const tapped = (l: TapTake[]) => JSON.stringify(l.filter(t => t.taps.length || t.gaps.length).map(t => [t.mediaId, t.taps, t.gaps])); // tapped words too, or an older undo would lose them
    if (s.changed || tapped(this.doc.tapTakes) !== tapped((JSON.parse(this.opened) as ProjectDocument).tapTakes)) this.remember(this.opened); // the whole visit is one step for the timeline's undo
    this.player.edited();
    this.stage.querySelector('.ask')?.remove();
    this.section('main');
    this.touched();
  }
  ask(bar: HTMLElement): void { this.stage.querySelector('.ask')?.remove(); this.stage.append(bar); }
  pickColour(done: (hex: string) => void): void { this.picker = done; this.stage.classList.add('picking'); toast('Tap a colour on the picture'); }
  private stageDown(e: PointerEvent): void {
    if (this.picker) {
      const r = this.canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, done = this.picker;
      this.picker = null;
      this.stage.classList.remove('picking');
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1) { this.draw(); done(this.gpu.pick(x, y)); }
      e.preventDefault();
      return;
    }
    if (e.target !== this.canvas && e.target !== this.stage && e.target !== this.frame.root) return;
    if (this.sceneKey && !e.button) this.dragClip(e, () => this.tapStage()); else this.tapStage();
  }
  private tapStage(): void {
    const was = this.frame.selected ?? this.thing;
    this.frame.select(null);
    this.thingHost.select(null);
    if (!was && !this.captions?.styling && !this.elements && !this.effects && !this.clips && !this.cuts && this.player.end > 0) { if (this.captions) this.captions.toggle(); else this.player.toggle(); }
  }

  // ---------------------------------------------------------------- drawing
  get layout(): Layout | null { return this.gpu.layout; }
  layoutOf(c: Caption): Layout | null { return layoutCaption(this.doc, c, this.canvas.width, this.canvas.height); }
  get box(): { w: number; h: number; k: number } { const r = this.canvas.getBoundingClientRect(); return { w: r.width, h: r.height, k: r.width / Math.max(1, this.canvas.width) }; }
  get canvasSize(): { width: number; height: number } { return this.canvas; }
  place(p: Placement | null): void { this.placing = p; this.stale = true; }
  relayout(): void {
    this.markShut();
    const w = this.stage.clientWidth, h = this.stage.clientHeight, r = T.ratioOf(this.doc.metadata.aspectRatio);
    setText(this.canvasB.lastElementChild as HTMLElement, T.ratioName(this.doc.metadata.aspectRatio));
    if (!w || !h) return;
    const fw = Math.min(w, h * r), fh = fw / r, d = Math.min(devicePixelRatio || 1, 3), k = Math.min(this.quality.fine ? d * 2 : d, 1080 / Math.min(fw, fh));
    Object.assign(this.canvas.style, { width: fw + 'px', height: fh + 'px' });
    Object.assign(this.frame.root.style, { width: fw + 'px', height: fh + 'px' });
    this.gpu.resize(Math.max(2, Math.round(fw * k)), Math.max(2, Math.round(fh * k)));
    this.stale = true;
  }
  private backdrop(): { picture: TexImageSource | null; size: [number, number]; serial: number } {
    const b = this.doc.captionBackdrop, v = this.backdropVideo;
    if (b.kind === Backdrop.Image) { const i = this.lib.still(b.mediaAssetId); if (i) return { picture: i, size: [i.width, i.height], serial: -1 }; }
    if (b.kind === Backdrop.Video) {
      const url = this.lib.url(b.mediaAssetId);
      if (url && v.src !== url) { v.src = url; v.onseeked = v.onloadeddata = () => { this.stale = true; }; }
      const len = v.duration || 1, want = this.player.time % len;
      if (this.player.playing) { if (v.paused) void v.play().catch(() => {}); } else { if (!v.paused) v.pause(); if (!v.seeking && Math.abs(v.currentTime - want) > 0.05) v.currentTime = want; }
      if (url && v.readyState >= 2) return { picture: v, size: [v.videoWidth, v.videoHeight], serial: -2 - Math.round(v.currentTime * 1000) };
    }
    return { picture: null, size: [1, 1], serial: 0 };
  }
  private readonly mixed = document.createElement('canvas').getContext('2d', { alpha: false })!;
  private mixKey = '';
  private mixCount = 0;
  rawPicture(): Pick<FrameInput, 'picture' | 'pictureSize' | 'serial' | 'back' | 'cover' | 'blur'> | null {
    const { colour: b, cover, blur } = this.doc.captionBackdrop, back = '#' + [b.r, b.g, b.b].map(v => v.toString(16).padStart(2, '0')).join('');
    if (this.doc.footage) { const f = this.footage.picture(this.doc, this.player.time, this.canvas.width, this.canvas.height, this.player.playing, this.player.speed); return { picture: f?.source ?? null, pictureSize: [this.canvas.width, this.canvas.height], serial: f?.serial ?? 0, back: '#000000' }; }
    const p = this.player.picture(), from = p && this.player.leaving();
    if (p && from?.source) {
      const { width: w, height: h } = this.canvas, g = this.mixed;
      if (g.canvas.width !== w || g.canvas.height !== h) { g.canvas.width = w; g.canvas.height = h; }
      const key = [p.serial, from.mix.id, from.mix.p, from.mix.colour, w, h, back, cover, blur].join();
      if (key !== this.mixKey) { this.mixKey = key; this.mixCount++; mixWhole(g, { source: from.source as CanvasImageSource, w: from.size[0], h: from.size[1] }, { source: p.source as CanvasImageSource, w: p.size[0], h: p.size[1] }, from.mix, { back, cover, blur }); }
      return { picture: g.canvas, pictureSize: [w, h], serial: 3e9 + this.mixCount, back: '#000000' };
    }
    if (p) return { picture: p.source, pictureSize: p.size, serial: p.serial, back, cover, blur };
    const d = this.backdrop();
    return { picture: d.picture, pictureSize: d.size, serial: d.serial, back, cover, blur };
  }
  private shown(): { c: Caption | null; local: number | null } {
    if (this.captions) return this.captions.shown();
    const t = this.player.time, chosen = T.findClip(this.doc, this.doc.activeCaptionMediaId)?.clip, clip = T.captionClipAt(this.doc, t) ?? (chosen && Math.abs(t - clipEnd(chosen)) < 0.02 ? chosen : null);
    if (!clip) return { c: null, local: null };
    const m = new ClipMap(clip).toMedia(t), c = shownAt(captionsOf(this.doc, clip.id), m, this.player.playing);
    return { c: c?.kind === CapKind.Silence ? null : c, local: c && c.kind !== CapKind.Silence && (this.player.playing || filmOn(this.doc, c)) ? m - c.start : null };
  }
  private pose(): Pose | null {
    if (this.captions) return this.captions.pose();
    const t = this.player.time, clip = T.captionClipAt(this.doc, t);
    if (!clip || !this.player.playing) return null;
    return framePose(this.doc, captionsOf(this.doc, clip.id).filter(x => x.kind !== CapKind.Silence), new ClipMap(clip).toMedia(t));
  }
  /** The camera whose view is being chosen: then the whole picture shows, with a box on it. */
  private get view(): string | null { const k = this.thing?.startsWith(FX) ? this.thing.slice(FX.length) : ''; return k && isCamera(k) && !this.player.playing && !!this.effectOf(this.thing)?.enabled ? k : null; }
  /** Plays one stretch once and goes back to where it was. */
  private watched: { to: number; back: number } | null = null;
  private watch(from: number, to: number): void {
    const back = this.watched?.back ?? this.player.time;
    this.player.pause();
    this.player.seekTo(from);
    this.watched = { to: Math.min(to, this.player.end), back };
    this.player.play();
  }
  private stopWatch(): void { this.watched = null; }
  private draw(): void {
    const { c, local } = this.shown();
    const view = this.view;
    this.gpu.render({ still: !this.player.playing, skip: view ?? undefined, doc: this.doc, time: this.player.time, ...this.rawPicture()!, caption: c, local, placement: this.placing ?? undefined, pose: this.pose() });
  }
  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const serial = this.player.serial, before = this.player.time;
    this.player.tick(now);
    if (this.watched && (!this.player.playing || this.player.time >= this.watched.to)) { const w = this.watched; this.watched = null; const ran = this.player.time >= w.to - 0.02; this.player.pause(); if (ran) this.player.seekTo(w.back); }
    if (this.captions) this.captions.tick(dt); else { this.timeline.tick(dt); this.elements?.tick(); this.effects?.tick(); this.clips?.tick(); this.cuts?.tick(); }
    if (this.player.playing || serial !== this.drawn || before !== this.player.time) this.stale = true;
    const gap = now - this.drewAt, busy = this.heavy;
    if (busy && !this.player.playing && this.warmed !== look.version && !this.gpu.warm(this.doc)) this.warmed = look.version;
    if (this.player.playing && !this.wasPlaying) this.pace.start();
    this.wasPlaying = this.player.playing;
    if (this.stale && gap < 250) this.movedAt = now; // scrubbing, dragging, a slider
    const moving = this.player.playing || now - this.movedAt < 300;
    this.setQuality(moving ? LEVELS[this.pace.level]! : LEVELS[busy ? Math.min(1, this.pace.level) : 1]!);
    // Slowed-down pictures come evenly, 30 a second: every second screen frame, never now one and then two.
    if (this.stale && !(this.player.playing && busy && this.pace.level > 1 && gap < 27)) {
      this.stale = false;
      this.drawn = serial;
      this.drewAt = now;
      try { this.draw(); } catch (e) { console.error(e); if (!modalOpen()) notice('Preview stopped', (e as Error).message); }
      if (this.player.playing && busy && gap < 2000) this.pace.drew(gap);
    }
    this.frame.follow();
    this.roomForThings();
    const end = this.player.end;
    show(this.empty, !this.doc.videoClips.length && !this.doc.audioClips.length);
    setIcon(this.play, this.player.playing ? 'pause' : 'play', this.player.playing ? 'Pause' : 'Play');
    setText(this.time, `${T.clock(this.player.time)} / ${T.clock(end)}`);
    this.play.disabled = end <= 0;
  };
  private drawn = -1;
  /** Something is on that has to be worked out anew for every picture. */
  private get heavy(): boolean {
    const on = this.doc.overlays.filter(o => o.enabled).map(o => o.type).sort().join() + (this.doc.elements.some(e => e.spin || e.move?.loop) ? '+' : '');
    this.pace.use(on);
    return !!on;
  }
  private setQuality(q: Level): void {
    if (q === this.quality) return;
    const size = q.fine !== this.quality.fine;
    this.quality = q;
    this.gpu.detail = q.detail;
    if (size) this.relayout();
    this.stale = true;
  }
  // For tests/browser.mjs.
  testEffects(): unknown { return EFFECTS.map(d => ({ type: d.type, sample: d.sample })); }
  touchLook(): void { look.touch(); }
  testTemplate(n: number | string = 0): void { applyTemplate(this.doc, TEMPLATES.find((t, i) => t.id === n || i === n)!, 20); }
  testFrames(c: TimelineClip, at: number[]): Promise<number[]> { return framesAt(c, this.lib.blob(c.mediaAssetId)!, at); }
  testExport(edge: 720 | 1080, rate: number): Promise<Exported> { return exportVideo(this.doc, this.lib, { edge, rate, signal: new AbortController().signal, progress: () => {} }); }

  // ---------------------------------------------------------------- texts and logos, wherever they are touched
  private editThing(key: string, change: () => void): void { if (this.captions) this.captions.editThing(key, change); else this.edit(key, change); }
  /** A new gesture = a new undo step, however soon it follows. */
  newGesture(): void { this.burst.key = ''; this.captions?.newGesture(); }
  /** Moved, sized or turned on the picture; with points of its own, this moment gets one. */
  putThing(id: string, to: Partial<Place>): void { const t = NUMBER_ID[id]; if (t) { this.editThing(id + 'drag', () => { for (const [k, v] of [['numX', to.x], ['numY', to.y], ['numSize', to.size]] as const) if (v !== undefined) writeStyle(this.doc, null, t, k, String(v * 100)); }); return; } this.editThing(id + 'drag', () => { const e = this.doc.elements.find(q => q.id === id); if (e) putThing(e, this.player.time, to); }); }
  numberPlace(t: Target): { x: number; y: number; size: number; angle: number } { const s = resolveStyle(this.doc, null, t); return { x: s.num('numX') / 100, y: s.num('numY') / 100, size: s.num('numSize') / 100, angle: 0 }; }
  /** Selected with a tap: its settings open. */
  pickThing(id: string | null): void {
    this.thingHost.select(id);
    if (!id) return;
    this.selected = null;
    this.showThing(id);
    if (id.startsWith(SCENE)) { if (this.captions) this.captions.openClip(); else if (this.clips) this.clips.build(); else if (this.cuts) this.cuts.build(); else this.section('clips'); this.fillTools(); return; }
    if (id.startsWith(FX) && !inOthers(id.slice(FX.length))) { chooseEffect(id.slice(FX.length)); if (this.captions) this.captions.openEffect(); else if (this.effects) this.effects.rebuild(); else this.section('effects'); this.fillTools(); return; }
    if (this.captions) this.captions.openOthers(); else if (this.elements) this.elements.build(); else this.section('text');
  }
  private timesOf(id: string): { start?: number; end?: number } | undefined { if (id.startsWith(SCENE)) return scenesOf(this.doc).find(s => SCENE + s.key === id); return this.effectOf(id) ?? this.doc.elements.find(x => x.id === id); }
  /** Picked while the playhead is elsewhere: it goes to where the thing shows, so that its box stands on the picture. */
  private showThing(id: string): void {
    const e = this.timesOf(id), t = this.player.time, clip = this.captions?.clip, last = clip ? clipEnd(clip) : this.player.end;
    if (!e) return;
    const key = id.startsWith(SCENE) ? id.slice(SCENE.length) : '', l = key ? lookOf(this.doc, key) : null, come = (l ? (l.change && e.start ? Math.min(l.length, (e.end! - e.start) * 0.8) : 0) : this.doc.elements.find(x => x.id === id)?.fadeIn ?? 0) + 0.02, // after the change into it, else the one before still shows
      from = Math.max((e.start ?? 0) + (come > 0.02 ? come : 0), clip?.timelineStart ?? 0), to = Math.min((e.end ?? -1) < 0 ? last : e.end!, last);
    if ((t >= from && (t < to || (e.end ?? -1) < 0)) || to <= from) return;
    this.player.pause();
    this.player.seekTo(t < from ? from : Math.max(from, to - 0.05));
    this.stale = true;
  }
  /** Let go on the timeline: another time, another layer. One undo step. */
  private moveThing(id: string, start: number, end: number, row: number, fresh: boolean): void {
    const e = this.timesOf(id), before = this.snap(), caps = this.captions;
    if (!e) return;
    if (id.startsWith(SCENE)) { let to: string | null = null; this.editThing(id + 'move' + performance.now(), () => { to = reorder(this.doc, id.slice(SCENE.length), sceneAt(scenesOf(this.doc), start + 0.001)); }); if (to) this.pickThing(SCENE + to); return; }
    if (start < 0.02) start = 0;
    if (end >= this.player.end - 0.02) end = -1; // to the very end, however long the video gets
    if (caps) caps.session.mark();
    if (!moveThing(this.doc, id, start, end, row, fresh)) { if (caps) caps.session.unmark(); this.redraw(); return; }
    look.touch();
    if (caps) caps.changed = true; else this.remember(before);
    this.touched();
  }
  /** A keyframe of a text, a picture or the camera, taken on its block. */
  private dragMark(id: string, i: number): Drag | null {
    const fx = this.effectOf(id), key = fx?.path ? id.slice(FX.length) : null, e = key ? null : this.doc.elements.find(x => x.id === id), was = structuredClone(key ? fx! : e), before = this.snap(), caps = this.captions;
    if (!was) return null;
    let marked = false;
    this.thingHost.select(id);
    this.player.pause();
    const at = () => (key ? keysOf(this.doc, key)[i]?.t : e!.start + (e!.move?.path[i]?.t ?? 0)) ?? 0;
    return {
      scroll: true,
      move: t => { if (!marked) { marked = true; if (caps) caps.session.mark(); } if (key) moveKey(this.doc, key, i, t); else movePoint(e!, e!.move!.path[i]!, t - e!.start); look.touch(); this.redraw(); }, // the playhead waits: the timeline would slide away under the pointer
      end: ok => { if (!marked) { this.tapMark(id, i); return; } if (!ok) { Object.assign(key ? fx! : e!, was); if (caps) caps.session.unmark(); this.redraw(); return; } if (caps) caps.changed = true; else this.remember(before); this.player.seekTo(at()); this.touched(); },
    };
  }
  private tapMark(id: string, i: number): void {
    const t = this.things.things().find(x => x.id === id)?.marks?.[i];
    if (t === undefined) return;
    this.player.pause(); this.player.seekTo(t); this.stale = true; this.pickThing(id);
  }
  private trimThing(id: string, edge: T.Edge): Drag | null {
    if (id.startsWith(SCENE)) return this.trimScene(id, edge);
    const e = this.timesOf(id) as { start: number; end: number } | undefined;
    if (!e) return null;
    e.start ??= 0; e.end ??= -1;
    const path = this.doc.elements.find(x => x.id === id)?.move?.path.map(m => ({ ...m })); // its points stay at their moments of the video
    const was = { start: e.start, end: e.end }, last = Math.max(this.player.end, e.start + 0.2), to = e.end < 0 ? last : e.end, before = this.snap(), caps = this.captions, room = roomFor(this.doc, id);
    let marked = false;
    this.thingHost.select(id);
    this.player.pause();
    return {
      scroll: true,
      move: t => {
        if (!marked) { marked = true; if (caps) caps.session.mark(); }
        if (edge === 'start') { e.start = T.clamp(t, room.from, to - 0.2); if (e.start < 0.02) e.start = 0; if (path) keepPoints(e, was.start, path); }
        else { e.end = T.clamp(t, was.start + 0.2, Math.min(last, room.to)); if (e.end >= last - 0.02) e.end = -1; }
        this.redraw();
      },
      end: ok => {
        if (!ok) { Object.assign(e, was); if (path) keepPoints(e, was.start, path); }
        if (!marked) return;
        if (e.start === was.start && e.end === was.end) { if (caps) caps.session.unmark(); this.redraw(); return; }
        if (caps) caps.changed = true; else this.remember(before);
        this.touched();
      },
    };
  }
  /** Another moment for the change at one end of a stock clip. */
  private trimScene(id: string, edge: T.Edge): Drag | null {
    const list = scenesOf(this.doc), i = list.findIndex(s => SCENE + s.key === id) + (edge === 'end' ? 1 : 0), key = list[i]?.key, was = structuredClone(this.doc.footage), before = this.snap(), caps = this.captions;
    if (!was || i < 1 || !key) return null; // the video's own start and end
    let marked = false;
    this.thingHost.select(id);
    this.player.pause();
    return {
      scroll: true,
      move: t => { if (!marked) { marked = true; if (caps) caps.session.mark(); } moveCut(this.doc, key, t); this.redraw(); },
      end: ok => { if (!marked) return; if (!ok) { this.doc.footage = was; if (caps) caps.session.unmark(); this.redraw(); return; } if (caps) caps.changed = true; else this.remember(before); this.touched(); },
    };
  }
  /** The stock clip that is chosen, moved and sized on the picture. */
  private get sceneKey(): string | null { return this.thing?.startsWith(SCENE) && this.doc.footage ? this.thing.slice(SCENE.length) : null; }
  private sizeClip(k: number): void { const key = this.sceneKey; if (key) this.editThing('clipzoom' + key, () => setLook(this.doc, key, { zoom: T.clamp(lookOf(this.doc, key).zoom * k, 1, 4) })); }
  private dragClip(e: PointerEvent, tap: () => void): void {
    const key = this.sceneKey!, s = scenesOf(this.doc).find(x => x.key === key), at = { x: e.clientX, y: e.clientY }, was = lookOf(this.doc, key), box = this.box, stage = this.stage;
    const [w, h] = s ? clipSize(this.doc, s.clip) : [1, 1], { room } = lie(w, h, box.w, box.h, was);
    let moved = false;
    this.player.pause();
    stage.setPointerCapture(e.pointerId);
    this.newGesture();
    const move = (m: PointerEvent) => {
      const dx = m.clientX - at.x, dy = m.clientY - at.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved && room[0] < 1 && room[1] < 1) toast('Zoom in first, then there is room to move the picture.');
      moved = true;
      hands.dragging = true;
      const to = (v: number, d: number, r: number) => (r < 1 ? v : T.clamp(v + d / r, -1, 1));
      if (room[0] >= 1 || room[1] >= 1) this.editThing('clipmove' + key, () => setLook(this.doc, key, { x: to(was.x, dx, room[0]), y: to(was.y, dy, room[1]) }));
    }, end = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', end); stage.removeEventListener('pointercancel', end); hands.dragging = false; if (!moved) tap(); };
    stage.addEventListener('pointermove', move); stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  }
  private effectOf(id: string | null): OverlayEffect | undefined { return id?.startsWith(FX) ? this.doc.overlays.find(o => effectKey(o) === id.slice(FX.length)) : undefined; }
  /** The effects panel shows this one's settings: its block and its mask are the selected ones. */
  effectChosen(type: string): void {
    const id = type && this.effectOf(FX + type)?.enabled ? FX + type : null;
    if (id !== this.thing && (id || (this.thing?.startsWith(FX) && !inOthers(this.thing.slice(FX.length))))) this.thingHost.select(id);
  }
  private get aspect(): number { return T.ratioOf(this.doc.metadata.aspectRatio); }
  /** Everything that can be held on the picture now, the front one first. An effect without a mask covers the whole picture. */
  held(): Held[] {
    const { width: W, height: H } = this.canvas, side = Math.min(W, H), o = drawOrder(this.doc, this.player.time), l = this.captions ? this.layout : null, film = l?.follow?.film ? filmRect(l, this.shown().local) : null, out: Held[] = [];
    const effect = (e: OverlayEffect) => { if (effectDef(e.type)!.section === 'text') return; /* lies on the captions: they are held themselves */ if (isCamera(e.type)) { const k = effectKey(e); if (this.view === k) { const m = cameraBox(this.doc, k, this.player.time); out.push({ id: FX + k, mask: m, whole: false, corners: true, rect: { x: m.x * W - (m.w * side) / 2, y: m.y * H - (m.h * side) / 2, w: m.w * side, h: m.h * side } }); } return; } const frame = isFrame(e.type), m = frame ? frameShape(this.doc, effectKey(e)) : e.mask ?? wholeMask(this.aspect); out.push({ id: FX + effectKey(e), mask: m, whole: frame || !e.mask || m.invert, rect: { x: m.x * W - (m.w * side) / 2, y: m.y * H - (m.h * side) / 2, w: m.w * side, h: m.h * side } }); };
    const steps = (list: typeof o.below) => { for (const s of [...list].reverse()) if (s.effect) effect(s.effect); else { const r = thingRect(this.doc, s.element, W, H, this.lib.still, this.player.time); if (r) out.push({ id: s.element.id, rect: r.rect, turn: r.turn, mask: null, whole: false }); } };
    const view = this.view, cam = view && this.effectOf(this.thing);
    for (const [id, b] of [['tn', l?.tr], ['an', l?.ar]] as const) if (b?.free) out.push({ id, rect: { x: b.rect.x + b.free.x, y: b.rect.y + b.free.y, w: b.free.w, h: b.free.h }, mask: null, whole: false });
    if (cam && !effectShows(cam, this.player.time)) effect(cam); // its view is chosen at any time
    steps(o.above);
    [...o.text].reverse().forEach(effect);
    if (l?.follow?.film) { if (film) out.push({ id: 'ar', rect: film, mask: null, whole: false }); } // the words the camera shows: moved and sized like any text
    else if (l?.tr) out.push({ id: 'tr', rect: l.tr.rect, mask: null, whole: false });
    if (l && !l.follow?.film) out.push({ id: 'ar', rect: l.ar.rect, mask: null, whole: false });
    steps(o.below);
    [...o.video].reverse().forEach(effect);
    return out;
  }
  /** Moved or sized on the picture: an effect on the whole video gets a shape of its own with the first move. */
  changeMask(id: string, change: (m: EffectMask) => void): void { this.editThing(id + 'drag', () => { const o = this.effectOf(id); if (o && isCamera(o.type)) { const k = effectKey(o), m = cameraBox(this.doc, k, this.player.time); change(m); shapeCamera(this.doc, k, this.player.time, m); look.touch(); } else if (o && isFrame(o.type)) { const k = effectKey(o), m = frameShape(this.doc, k); change(m); shapeFrame(this.doc, k, m); } else if (o) { change((o.mask ??= wholeMask(this.aspect))); look.touch(); } }); }
  /** Let go over the whole picture again = the whole video again. */
  settleMask(id: string): void { const o = this.effectOf(id); if (o?.mask && coversAll(o.mask, this.aspect)) { delete o.mask; look.touch(); this.touched(); } }
  private removeThing(): void { const id = this.thing, fx = this.effectOf(id); if (id?.startsWith(SCENE)) { this.editThing('delete' + id + performance.now(), () => removeScene(this.doc, id.slice(SCENE.length))); this.thingHost.select(null); return; } this.editThing('delete' + id, () => { if (fx) removeEffect(this.doc, effectKey(fx)); else this.doc.elements = this.doc.elements.filter(x => x.id !== id); }); this.thingHost.select(null); }
  private thingRoom = -1;
  /** The timelines grow by the rows of texts and logos (three at most, more scroll). */
  private roomForThings(): void { const n = Math.min(3, rowCount(this.things.things())) * THING; if (n !== this.thingRoom) { this.thingRoom = n; this.root.style.setProperty('--things', n + 'px'); } }

  private keys(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    if (modalOpen() || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && (t as HTMLInputElement).type !== 'range' && (t as HTMLInputElement).type !== 'checkbox') return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), caps = this.captions;
    const go = (f: () => void) => { e.preventDefault(); f(); };
    if (ctrl && k === 'z') go(() => { if (caps) { if (e.shiftKey) caps.redo(); else caps.undo(); } else if (e.shiftKey) this.redo(); else this.undo(); });
    else if (ctrl && k === 'y') go(() => { if (caps) caps.redo(); else this.redo(); });
    else if (ctrl) return;
    else if (k === ' ' && !e.repeat) { if (t.tagName === 'BUTTON') t.blur(); go(() => { if (caps) caps.space(); else this.toggle(); }); }
    else if (k === 'delete' || k === 'backspace') go(() => { if (this.thing) this.removeThing(); else if (caps) caps.delete(); else if (this.selected) { const id = this.selected; this.run("Can't delete", () => T.remove(this.doc, id)); } });
    else if ((k === 'arrowleft' || k === 'arrowright') && (t as HTMLInputElement).type !== 'range') go(() => { const by = (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1); if (caps) caps.seek(caps.now + by, false); else { this.player.pause(); this.player.seekTo(this.player.time + by); } });
    else if (k === '+' || k === '=' || k === '-') go(() => { const t = caps ? caps.timeline : this.timeline; t.zoom(t.pps * (k === '-' ? 1 / 1.4 : 1.4)); });
    else if (k === '?') go(shortcuts);
    else if (k === 's' && this.sceneKey) go(() => { let n: string | null = null; this.editThing('clipsplit' + performance.now(), () => { n = splitAt(this.doc, this.player.time); }); if (n) this.pickThing(SCENE + n); else toast('Move the playhead a little further into the clip.'); });
    else if (k === 's' && !caps && this.selected) go(() => { const id = this.selected!; this.run("Can't split", () => T.split(this.doc, id, this.player.time, x => this.lib.has(x))); });
  }

  // ---------------------------------------------------------------- export
  private exportSheet(): void {
    this.player.pause();
    if (this.player.end <= 0) { notice('Nothing to export', 'Add a video, image or audio clip first.'); return; }
    if (!exportSupported()) { notice("This browser can't export", 'Making MP4 videos needs a newer browser: Chrome, Edge, or Safari 17 and later. Your project stays saved here.'); return; }
    const m = new Modal('Export'), own = defaultRate(this.doc), usual = [24, 30, 60], size = el('p.muted');
    let edge = defaultEdge(this.doc), rate = own;
    const say = () => { const [w, h] = T.videoSize(this.doc.metadata.aspectRatio, edge); setText(size, `${T.clock(this.player.end)}, ${w} x ${h}, MP4`); };
    m.body.append(size, row('Resolution', choices([{ value: 720 as const, label: '720p' }, { value: 1080 as const, label: '1080p' }], () => edge, v => { edge = v; say(); })),
      row('Frame rate', choices([...new Set([own, ...usual])].sort((a, b) => a - b).map(v => ({ value: v, label: String(Math.round(v * 100) / 100) })), () => rate, v => { rate = v; })));
    m.actions.append(button('Cancel', () => m.close()), button('Export', () => { m.close(); void this.export(edge, rate); }, 'primary'));
    say();
  }
  private async export(edge: 720 | 1080, rate: number): Promise<void> {
    const m = new Modal('Exporting', true), bar = el('i'), words = el('p.muted', 'Preparing'), stop = new AbortController();
    m.body.append(el('div.progress', bar), words, el('p.muted', 'Keep this tab open.'));
    m.actions.append(button('Cancel', () => stop.abort()));
    const awake = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      const r = await exportVideo(this.doc, this.lib, { edge, rate, signal: stop.signal, progress: (p, w) => { bar.style.width = p * 100 + '%'; setText(words, `${w}  ${Math.floor(p * 100)}%`); } });
      m.close();
      this.exported(r);
    } catch (e) {
      m.close();
      if (stop.signal.aborted) toast('Export cancelled'); else { console.error(e); notice('Export failed', `${(e as Error).message} No video was saved.`); }
    } finally { void awake?.release(); }
  }
  async clientLook(): Promise<void> {
    if (!this.doc.job) return;
    try { await (await import('../cloud/desk.ts')).saveLook(this.doc, this.lib); toast(`${this.doc.job.client}'s next videos open with this look.`); } catch (e) { console.error(e); notice('Template not saved', (e as Error).message); }
  }
  /** Only in a project made from a client's job. */
  private async sendBack(r: Exported): Promise<void> {
    const job = this.doc.job!, m = new Modal('Sending to ' + job.client, true), bar = el('i'), words = el('p.muted', '0%'), stop = new AbortController();
    m.body.append(el('div.progress', bar), words, el('p.muted', 'Keep this tab open.'));
    m.actions.append(button('Cancel', () => stop.abort()));
    try {
      await (await import('../cloud/desk.ts')).sendBack(job, r.blob, r.name, (phase, p) => { bar.style.width = p * 100 + '%'; setText(words, phase === 'waiting' ? 'Waiting for the Nano helper on your PC. Is it running?' : phase === 'checking' ? 'Checking that all of it arrived' : Math.floor(p * 100) + '%'); }, stop.signal);
      m.close();
      toast(`Sent. ${job.client} can watch it in the portal now.`);
    } catch (e) {
      m.close();
      if (stop.signal.aborted) toast('Not sent'); else console.error(e);
      this.exported(r); // the finished video is not lost: send it again or download it
      if (!stop.signal.aborted) notice('The video was not sent', (e as { why?: string }).why === 'full' ? 'The storage is full. Delete old jobs in Clients first.' : (e as Error).message);
    }
  }
  private exported(r: Exported): void {
    const m = new Modal('Your video is ready'), url = URL.createObjectURL(r.blob), v = el<'video'>('video.result'), file = new File([r.blob], r.name, { type: 'video/mp4' });
    Object.assign(v, { src: url, controls: true, playsInline: true });
    const save = () => { const a = el<'a'>('a'); a.href = url; a.download = r.name; a.click(); };
    m.body.append(v, el('p.muted', `${(r.blob.size / 1e6).toFixed(1)} MB`));
    if (navigator.canShare?.({ files: [file] })) m.actions.append(button('Share', () => void navigator.share({ files: [file] }).catch(() => {}), '', 'export'));
    m.actions.append(button('Download', save, this.doc.job ? '' : 'primary'));
    if (this.doc.job) m.actions.append(button('Send to client', () => { m.close(); void this.sendBack(r); }, 'primary'));
    m.onclose = () => setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

function shortcuts(): void {
  const m = new Modal('Keyboard and mouse');
  for (const [k, what] of [['Space', 'Play or pause. While tapping: this word ends now'], ['Left / Right', 'Move a little (with Shift: 1 second)'], ['Ctrl Z / Ctrl Y', 'Undo / redo'], ['Delete', 'Delete what is selected'], ['S', 'Split the selected clip'], ['+ / -', 'Zoom the timeline (or Ctrl + mouse wheel)'],
    ['Mouse wheel', 'Scroll the timeline'], ['Hold, then drag', 'Move anything on the timeline: in time, or up and down to another layer. The top layer is in front'], ['Double-click a grip', 'Usual size again']] as const) m.body.append(el('div.keys', el('b', k), el('span', what)));
}
// ---------------------------------------------------------------- boxes on the preview: drag to move, corners size, sides width
/** Something on the picture (canvas px). whole = an effect that lies on all of it: whatever has a place of its own is taken before it. */
interface Held { id: string; rect: Rect; mask: EffectMask | null; whole: boolean; /** Degrees a text or picture is turned. */ turn?: number; /** Keeps its shape: no grips at its sides. */ corners?: boolean }
class Frame {
  readonly root = el('div.frames');
  selected: string | null = null;
  private readonly ed: Editor;
  private boxes = new Map<string, HTMLElement>();
  /** The way of the selected thing, with its points. */
  private readonly way = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private drag: { angle: number; id: string; how: string; x: number; y: number; base: Placement | null; mask: EffectMask | null; ex: number; ey: number; size: number; top: number; far: number; live: Placement | null; moved: boolean; /** Only a tap counts: it lies on the whole video and is not selected. */ still: boolean } | null = null;
  constructor(ed: Editor) {
    this.ed = ed;
    this.way.setAttribute('class', 'way');
    this.root.append(this.way);
    this.root.addEventListener('pointerdown', e => this.down(e));
    this.root.addEventListener('pointermove', e => this.move(e));
    this.root.addEventListener('pointerup', e => this.end(true, e));
    this.root.addEventListener('pointercancel', e => this.end(false, e));
  }
  select(id: string | null): void { this.selected = id; }
  private get on(): string | null { return this.ed.thing ?? this.selected; }
  /** Keeps the boxes on what they hold (called every frame). Effects have one only while selected; a click finds them without. */
  follow(): void {
    const on = this.on, list = this.ed.held().filter(q => !q.mask || q.id === on), k = list.length ? this.ed.box.k : 1, live = new Set(list.map(q => q.id)), { width: W, height: H } = this.ed.canvasSize;
    for (const [id, b] of this.boxes) if (!live.has(id)) { b.remove(); this.boxes.delete(id); }
    this.showWay(k);
    for (const { id, rect: r, mask, turn, corners } of list) {
      const angle = mask?.angle ?? turn ?? 0;
      let b = this.boxes.get(id);
      if (!b) {
        b = el('div.frame', ...(mask && !corners ? ['nw', 'ne', 'sw', 'se', 'w', 'e', 'n', 's', 'spin'] : id.length < 3 ? ['nw', 'ne', 'sw', 'se', 'w', 'e'] : ['nw', 'ne', 'sw', 'se', 'spin']).map(h => { const x = el('i.' + h); x.dataset['how'] = h; return x; }));
        if (mask) b.classList.add('mask');
        this.boxes.set(id, b);
        this.root.append(b);
      }
      // Grips of a side that reaches past the picture stand just inside it, always in reach.
      const foot = (H - r.y - r.h) * k, inset = (v: number) => (angle ? 0 : Math.max(0, 16 - v * k)).toFixed(1) + 'px';
// How far a grip reaches into the box: on a small one hardly at all, or a drag in its middle would size it instead of moving it.
      const cut = [r.x, r.y, W - r.x - r.w, H - r.y - r.h].some(v => v * k < 16) && !angle, inside = cut ? 20 : Math.min(14, Math.max(2, Math.min(r.w, r.h) * k * 0.16));
      const css = `left:${(r.x * k).toFixed(1)}px;top:${(r.y * k).toFixed(1)}px;width:${(r.w * k).toFixed(1)}px;height:${(r.h * k).toFixed(1)}px;--l:${inset(r.x)};--t:${inset(r.y)};--r:${inset(W - r.x - r.w)};--b:${inset(H - r.y - r.h)};--s:${angle || foot >= 54 ? '0px' : (68 + Math.max(0, 16 - foot)).toFixed(1) + 'px'}${mask || angle ? `;rotate:${angle}deg` : ''};--in:${inside.toFixed(1)}px`;
      if (b.dataset['css'] !== css) { b.style.cssText = css; b.dataset['css'] = css; }
      b.classList.toggle('on', id === on);
    }
  }
  private wayKey = '';
  private showWay(k: number): void {
    const e = this.ed.doc.elements.find(x => x.id === this.on), path = e?.move?.path ?? [], { width: W, height: H } = this.ed.canvasSize, on = path.length > 1 && !this.ed.player.playing, key = on ? JSON.stringify([path, e!.move!.feel, k, W, H]) : '';
    if (key === this.wayKey) return;
    this.wayKey = key;
    this.way.innerHTML = '';
    if (!on) return;
    const from = path[0]!.t, to = path.at(-1)!.t, at = (t: number) => { const p = placeOf(e!, e!.start + t); return `${(p.x * W * k).toFixed(1)},${(p.y * H * k).toFixed(1)}`; };
    this.way.innerHTML = `<polyline points="${Array.from({ length: 61 }, (_, i) => at(from + ((to - from) * i) / 60)).join(' ')}"/>` + path.map(m => { const [x, y] = at(m.t).split(','); return `<circle cx="${x}" cy="${y}" r="4"/>`; }).join('');
  }
  private at(e: PointerEvent): (q: Held) => boolean {
    const c = this.ed.canvas_.getBoundingClientRect(), k = this.ed.box.k, X = (e.clientX - c.x) / k, Y = (e.clientY - c.y) / k;
    return ({ rect: r, mask, turn }) => {
      const a = (-(mask?.angle ?? turn ?? 0) * Math.PI) / 180, dx = X - r.x - r.w / 2, dy = Y - r.y - r.h / 2, near = (mask ? 0 : 10) / k;
      return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= r.w / 2 + near && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= r.h / 2 + near;
    };
  }
  /** The front one under the pointer. While words are tapped or captions edited, a click on the bare picture stays play and pause. */
  private under(e: PointerEvent, held = this.ed.held()): Held | undefined {
    const hit = held.filter(this.at(e));
    return hit.find(q => !q.whole) ?? (this.ed.captions && !this.ed.captions.styling ? undefined : hit[0]);
  }
  private down(e: PointerEvent): void {
    if (this.drag) { e.stopPropagation(); return; }
    if (e.button || this.root.parentElement?.classList.contains('picking')) return;
    const held = this.ed.held(), grip = (e.target as HTMLElement).dataset['how'], mine = held.find(q => q.id === this.on), top = this.under(e, held);
    const q = mine && (grip || this.at(e)(mine)) ? mine : top;
    if (!q) return; // the stage takes it: nothing selected, play or pause
    e.stopPropagation();
    this.root.setPointerCapture(e.pointerId);
    const l = this.ed.layout, thing = this.ed.doc.elements.find(x => x.id === q.id), number = NUMBER_ID[q.id], el0 = number ? this.ed.numberPlace(number) : thing && placeOf(thing, this.ed.player.time), text = !el0 && !q.mask, r = q.id === 'tr' ? l?.tr?.rect : l?.ar.rect, c = this.ed.canvas_.getBoundingClientRect(), k = this.ed.box.k;
    if (thing) this.ed.player.pause();
    this.drag = {
      angle: el0?.angle ?? 0,
      id: q.id, how: (q === mine && grip) || 'move', x: e.clientX, y: e.clientY, mask: q.mask ? { ...q.mask } : null, base: text && l ? independent(l) : null, ex: el0?.x ?? 0, ey: el0?.y ?? 0, size: el0?.size ?? 1, top: r?.y ?? 0,
      far: Math.hypot(e.clientX - c.x - (q.rect.x + q.rect.w / 2) * k, e.clientY - c.y - (q.rect.y + q.rect.h / 2) * k), live: null, moved: false, still: q !== mine && q.whole,
    };
  }
  private choose(id: string): void { const text = id === 'ar' || id === 'tr'; this.ed.thingHost.select(text ? null : id); this.selected = text ? id : null; }
  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const { w, h } = this.ed.box, dx = (e.clientX - d.x) / w, dy = (e.clientY - d.y) / h, one = (v: number) => T.clamp(v, 0, 1);
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    if (!d.moved && !d.still && this.on !== d.id) this.choose(d.id);
    if (!d.moved) this.ed.newGesture();
    d.moved = true;
    hands.dragging = !d.still;
    this.root.classList.toggle('dragging', !d.still); // only the outline, no grips over what is being sized
    if (d.still) return;
    if (d.mask) { // sizes are measured along the shape's own sides; the side or corner across stays where it is
      const m = d.mask, s = Math.min(w, h), size = (v: number) => T.clamp(v, 0.03, 4), a = (m.angle * Math.PI) / 180, X = e.clientX - d.x, Y = e.clientY - d.y, u = (X * Math.cos(a) + Y * Math.sin(a)) / s, v = (Y * Math.cos(a) - X * Math.sin(a)) / s;
      const c = this.ed.canvas_.getBoundingClientRect(), sx = /e$/.test(d.how) ? 1 : /w$/.test(d.how) ? -1 : 0, sy = /^s[ew]?$/.test(d.how) ? 1 : /^n/.test(d.how) ? -1 : 0;
      this.ed.changeMask(d.id, q => {
        if (d.how === 'move') { q.x = T.clamp(m.x + dx, -0.2, 1.2); q.y = T.clamp(m.y + dy, -0.2, 1.2); return; }
        if (d.how === 'spin') { let g = (Math.atan2(e.clientY - c.y - m.y * h, e.clientX - c.x - m.x * w) * 180) / Math.PI - 90; g = ((((g + 180) % 360) + 360) % 360) - 180; const near = Math.round(g / 45) * 45; q.angle = Math.abs(g - near) < 4 ? near : Math.round(g * 10) / 10; return; }
        let W = m.w, H = m.h;
        if (sx && sy) { const k = T.clamp(1 + (u * sx * m.w + v * sy * m.h) / (m.w * m.w + m.h * m.h), 0.03 / Math.min(m.w, m.h), 4 / Math.max(m.w, m.h)); W = m.w * k; H = m.h * k; } else if (sx) W = size(m.w + u * sx); else H = size(m.h + v * sy);
        const px = (sx * (W - m.w)) / 2, py = (sy * (H - m.h)) / 2;
        Object.assign(q, { w: W, h: H, x: m.x + ((px * Math.cos(a) - py * Math.sin(a)) * s) / w, y: m.y + ((px * Math.sin(a) + py * Math.cos(a)) * s) / h });
      });
      return;
    }
    if (!d.base) {
      const c = this.ed.canvas_.getBoundingClientRect(), k = (Math.hypot(e.clientX - c.x - d.ex * w, e.clientY - c.y - d.ey * h) + 20) / (d.far + 20);
      if (d.how === 'spin') { let g = (Math.atan2(e.clientY - c.y - d.ey * h, e.clientX - c.x - d.ex * w) * 180) / Math.PI - 90; g = d.angle + ((((g - d.angle + 180) % 360) + 360) % 360) - 180; const near = Math.round(g / 45) * 45; this.ed.putThing(d.id, { angle: Math.abs(g - near) < 4 ? near : Math.round(g * 10) / 10 }); return; }
      this.ed.putThing(d.id, d.how === 'move' ? { x: one(d.ex + dx), y: one(d.ey + dy) } : { size: T.clamp(d.size * k, 0.2, 4) });
      return;
    }
    const p = { ...d.base }, tr = d.id === 'tr';
    if (d.how === 'move') { if (tr) { p.trX = one(p.trX + dx); p.trY = one(p.trY + dy); } else { p.centerX = one(p.centerX + dx); p.centerY = one(p.centerY + dy); } }
    else if (d.how === 'w' || d.how === 'e') { // the top line stays, narrower text grows down
      const v = T.clamp((tr ? p.trWidth : p.width) + 2 * dx * (d.how === 'w' ? -1 : 1), 0.1, 1);
      if (tr) p.trWidth = v; else p.width = v;
      const c = this.ed.layout?.caption, l = c && layoutCaption(this.ed.doc, c, this.ed.canvasSize.width, this.ed.canvasSize.height, p), r = tr ? l?.tr?.rect : l?.ar.rect;
      if (r && !l?.follow?.film) { const y = one((d.top + r.h / 2) / this.ed.canvasSize.height); if (tr) p.trY = y; else p.centerY = y; }
    } else {
      const b = this.boxes.get(d.id)!.getBoundingClientRect(), k = (Math.hypot(e.clientX - b.x - b.width / 2, e.clientY - b.y - b.height / 2) + 40) / (d.far + 40);
      if (tr) p.trScale = T.clamp(p.trScale * k, 0.1, 3); else p.scale = T.clamp(p.scale * k, 0.1, 3);
    }
    d.live = p;
    this.ed.place(p);
  }
  private end(commit: boolean, e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    hands.dragging = false;
    this.root.classList.remove('dragging');
    if (!d) return;
    this.ed.place(null);
    if (d.moved) { if (commit && d.live) this.ed.captions?.placed(d.live); if (d.mask && !d.still) this.ed.settleMask(d.id); return; }
    if (!commit || d.how !== 'move') return;
    const q = this.under(e) ?? this.ed.held().find(x => x.id === d.id); // a tap: the front one, also when another is selected
    if (!q) return;
    this.ed.player.pause();
    if (q.id === 'ar' || q.id === 'tr') this.choose(q.id);
    else if (q.whole && q.id === this.on) this.ed.pickThing(null);
    else { this.selected = null; this.ed.pickThing(q.id); }
  }
}
export { scriptOf, quran };
