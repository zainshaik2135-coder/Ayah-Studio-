// The captions screen of one clip: its caption timeline, transport, and the tabs (captions, style, effects, transition,
// word by word, templates). The Captions tab shows the words to tap, or the captions made of them.
import { CapKind, newTake, type Caption, type Placement, type TapTake, type TimelineClip } from '../model/document.ts';
import { CaptionSession, ClipMap, Grouping, captionsFrom, captionsOf, placeAll, shownAt, tapsOf, wordCount } from '../rules/captions.ts';
import { look, resolveStyle } from '../rules/style.ts';
import { Motions, demo, framePose, type Part, type Pose } from '../rules/motion.ts';
import { clock } from '../rules/timeline.ts';
import { quran, scriptOf } from '../quran/quran.ts';
import { filmOn, type Layout } from '../render/captionDraw.ts';
import type { Editor } from './editor.ts';
import { button, choices, confirmBox, el, iconButton, notice, pickList, setIcon, setSlider, setText, show, sizeBox, slider, toast, type IconName } from './kit.ts';
import { EffectsPanel, Panel, StylePanel, TemplatePanel, TransitionPanel, WordPanel, type PanelHost } from './panels.ts';
import { aiCaptions, type AiResult } from './aiCaptions.ts';
import { ClipPanel } from './clipPanel.ts';
import { TapPanel } from './tapPanel.ts';
import { CaptionTimeline, zoomButtons } from './timelines.ts';

type Tab = 'captions' | 'style' | 'effects' | 'transition' | 'words' | 'templates' | /** No tab of its own: picking a stock clip opens it. */ 'clip';
/** What Nano says about the words of a caption: why to listen again, and madds held longer than two counts, as the Nano checker shows them. */
const WHY: Record<string, (x: string) => string> = { heard: x => `Nano wrote \u201c${x}\u201d here.`, silent: () => 'Nano wrote no word at this moment.', guessed: () => 'Its time is a guess.', short: () => 'It is very short.', stretch: () => 'Its stretch was measured much longer or shorter than the rule.' };
function noteLines(c: Caption): string[] {
  const many = (c.notes?.length ?? 0) > 1;
  return (c.notes ?? []).flatMap((n, i) => {
    if (!n) return [];
    const word = many && c.kind === CapKind.Words ? (quran.text.book(c.surah).find(w => w.ayah === c.ayah && c.startWord + i >= w.first && c.startWord + i <= w.last)?.text ?? '') + ': ' : '';
    return [...(n.why ?? []).map(x => { const k = x.indexOf(':'); return WHY[k < 0 ? x : x.slice(0, k)]?.(x.slice(k + 1)) ?? ''; }), ...(n.madds ?? []).filter(([rule, held]) => rule > 2 || held > 5).map(([rule, held]) => `Stretch: held about ${held} counts, the rule says ${rule}.`)].filter(Boolean).map(t => word + t);
  });
}
const TABS: readonly { value: Tab; icon: IconName; label: string; tip: string }[] = [
  { value: 'captions', icon: 'captions', label: 'Captions', tip: 'Captions' }, { value: 'style', icon: 'style', label: 'Text', tip: 'Text' }, { value: 'effects', icon: 'effects', label: 'Effects', tip: 'Effects' },
  { value: 'transition', icon: 'transition', label: 'Transition', tip: 'Transition' }, { value: 'words', icon: 'words', label: 'Words', tip: 'Word by word' }, { value: 'templates', icon: 'templates', label: 'Templates', tip: 'Templates and presets' },
];
let tab: Tab = 'captions';

export class CaptionsScreen {
  readonly root = el('div.captions');
  readonly timelineBox = el('div.cap-timeline');
  readonly session: CaptionSession;
  readonly timeline: CaptionTimeline;
  readonly clip: TimelineClip;
  /** Saved states before the first edit here: the editor makes them one undo step when this screen closes. */
  changed = false;
  private readonly ed: Editor;
  private readonly host: PanelHost;
  private readonly tabs: ReturnType<typeof choices<Tab>>;
  private readonly panels: Record<Exclude<Tab, 'captions'>, StylePanel | EffectsPanel | TransitionPanel | WordPanel | TemplatePanel | ClipPanel>;
  private tap: TapPanel | null = null;
  private take: TapTake | null;
  private tapping: boolean;
  private selected: string | null = null;
  private word = -1;
  private groupSize = -1;
  private groupBase: Caption[] | null = null;
  private playing: { part: Part; c: Caption; from: number; to: number; at: number } | null = null;
  private readonly play = iconButton('Play', 'play', () => this.toggle(), 'round');
  private readonly bar: HTMLInputElement;
  private readonly time = el('span.time', '0:00');
  private readonly speedB = button('1x', () => this.pickSpeed(), 'speed');
  private readonly undoB = iconButton('Undo', 'undo', () => this.undo(), 'sq');
  private readonly redoB = iconButton('Redo', 'redo', () => this.redo(), 'sq');
  private readonly undoC = iconButton('Undo', 'undo', () => this.undo(), 'sq');
  private readonly redoC = iconButton('Redo', 'redo', () => this.redo(), 'sq');
  private readonly deleteB = iconButton('Delete the selected caption', 'trash', () => this.delete(), 'sq red');
  private readonly groups = el('div.groups');
  private readonly list = el('div.cap-list');
  private readonly size = sizeBox('Words per caption', () => this.groupSize, (n, first) => this.regroup(n, first), () => Grouping.longest(quran.text, this.session.captions));
  private readonly content = el('div.cap-content');
  /** Captions or the words to tap: always one tap away from each other. */
  private readonly pages = choices<boolean>([{ value: false, label: 'Captions' }, { value: true, label: 'Tap words' }], () => this.tapping, on => { if (on !== this.tapping) this.showWords(on); }, 'tabs cap-pages');
  /** Undo and redo of the settings tabs: in the header on a computer. */
  readonly extra = el('span.mode-extra');
  readonly modes = el('div.modes');
  private readonly checkB = button('Check', () => this.nextDoubt(), 'check');
  private burst = { key: '', at: 0 };

  constructor(ed: Editor, clip: TimelineClip) {
    this.ed = ed;
    this.clip = clip;
    this.session = new CaptionSession(ed.doc, clip.id, () => look.touch());
    const map = this.map;
    this.session.floor = map.from;
    this.session.ceiling = map.to;
    this.take = ed.doc.tapTakes.find(t => t.mediaId === clip.id) ?? null;
    this.tapping = !this.session.captions.length || (!!this.take?.open && this.take.taps.length > 0 && !this.ours); // with captions there is always a way to them
    this.groupSize = Grouping.sizeOf(quran.text, this.session.captions);
    this.host = {
      doc: () => ed.doc, current: () => this.current(), mark: () => { this.session.mark(); this.refreshHistory(); }, edited: () => this.edited(),
      play: p => this.showPart(p), clientLook: () => void ed.clientLook(), playing: () => ed.player.playing, layout: () => ed.layout, place: (p, all) => this.place(p, all), picture: () => ed.rawPicture(), pickColour: d => ed.pickColour(d), elements: ed.thingHost, effectChosen: t => ed.effectChosen(t),
    };
    this.timeline = new CaptionTimeline({
      time: () => this.now, from: () => this.map.from, to: () => this.map.to, begin: () => ed.beginScrub(), scrub: t => ed.scrubTo(this.map.toTimeline(this.map.clamp(t))), done: () => { ed.endScrub(); this.moved(); },
      blocks: () => (this.showsTaps ? this.tap!.blocks : this.session.captions), runs: c => quran.runs(c, scriptOf(ed.doc.captionScript)), units: c => (this.showsTaps ? [] : quran.units(c, scriptOf(ed.doc.captionScript))),
      get translation() { const id = ed.doc.captionLook.translationId; return id ? (c: Caption) => quran.line(c, id).text : null; },
      peaks: () => { const m = ed.doc.media.find(x => x.id === clip.mediaAssetId); return m ? ed.lib.peaks(m) : null; },
      growing: () => this.grow, compact: () => tab !== 'captions', reached: c => Panel.scope === 'all' || c.id === this.current()?.id,
      shift: () => this.map.toMedia(0), things: ed.things.things, last: () => ed.player.end, thing: () => ed.thing, pickThing: id => ed.pickThing(id),
      trimThing: (id, edge) => { const d = ed.things.trimThing(id, edge), by = this.map.toMedia(0); return d && { ...d, move: (t, y, x) => d.move(t - by, y, x) }; }, tapMark: ed.things.tapMark, dragMark: (id, i) => { const d = ed.things.dragMark(id, i), by = this.map.toMedia(0); return d && { ...d, move: (t, y, x) => d.move(t - by, y, x) }; }, holdThing: ed.things.holdThing, moveThing: ed.things.moveThing,
      selected: () => this.selected, word: () => this.word, select: (id, w) => this.select(id, w),
      trim: (id, cut, side) => this.trim(id, cut, side),
    });
    this.timelineBox.append(this.timeline.root, zoomButtons(() => this.timeline));
    this.bar = slider(0, 1, 0.0001, 0, v => { ed.scrubTo(this.map.toTimeline(this.map.from + v * this.map.length)); });
    this.bar.ariaLabel = 'Position in the recitation';
    this.bar.addEventListener('pointerdown', () => { this.timeline.stop(); ed.beginScrub(); });
    for (const k of ['pointerup', 'pointercancel']) this.bar.addEventListener(k, () => ed.endScrub()); // pressed but not moved: no change is told
    this.bar.addEventListener('change', () => { ed.endScrub(); this.moved(); });
    this.tabs = choices<Tab>(TABS, () => tab, t => this.setTab(t), 'segments icons');
    this.panels = { style: new StylePanel(this.host), effects: new EffectsPanel(this.host), transition: new TransitionPanel(this.host), words: new WordPanel(this.host), templates: new TemplatePanel(this.host), clip: new ClipPanel(ed.clipHost) };
    this.extra.append(this.undoB, this.redoB);
    this.modes.append(this.tabs, el('span.grow'), this.extra);
    this.groups.append(this.size, el('div.nav', button('AI captions', () => this.ai(), '', 'spark'), this.checkB, el('span.grow'), this.undoC, this.redoC, this.deleteB), this.list);
    this.root.append(el('div.transport', this.play, iconButton('Back 3 seconds', 'rewind', () => this.seek(this.now - 3, true), 'round'), this.bar, this.time, this.speedB), this.modes, this.content);
    if (this.tapping) { this.makeTap(); this.tapEdited = this.session.inClip.length === 0 || !this.ours; }
    this.ownTaps = this.tapping;
    this.setTab(tab === 'clip' ? 'templates' : tab);
    const last = this.session.captions.at(-1);
    this.seek(this.tapping ? this.tap!.resumeAt : last ? last.end : map.from, false, false);
    if (this.tapping) this.tap!.findOnce();
  }

  get map(): ClipMap { return new ClipMap(this.clip); }
  /** The playhead in media seconds. */
  get now(): number { const m = this.map; return m.clamp(m.toMedia(this.ed.player.time)); }
  /** The tapped words stand in for the captions only while there are none, or while these captions are being tapped anew.
   *  Captions made another way (AI) stay in sight. */
  private get showsTaps(): boolean { return this.tapping && !!this.tap && (!this.session.captions.length || (tab === 'captions' && this.ownTaps && !!this.take?.taps.length)); }
  private ownTaps = false;
  private grow: number | null = null;

  // ---------------------------------------------------------------- what shows
  /** The caption under the playhead and how far into it, or the part being shown on the paused preview. */
  shown(): { c: Caption | null; local: number | null } {
    const t = this.now;
    if (this.playing) return { c: this.playing.c, local: Math.min(this.playing.to, this.playing.from + (performance.now() - this.playing.at) / 1000) };
    const c = this.showsTaps ? this.tap!.shownAt(t) : shownAt(this.session.captions, t, this.ed.player.playing);
    return { c, local: c && !this.showsTaps && (this.ed.player.playing || filmOn(this.ed.doc, c)) ? t - c.start : null };
  }
  /** How the whole frame stands while caption transitions move the video and the text as one. */
  pose(): Pose | null {
    const p = this.playing, t = p ? this.shown().local! + p.c.start : this.ed.player.playing ? this.now : null;
    return t === null || this.showsTaps ? null : framePose(this.ed.doc, captionsOf(this.ed.doc, this.clip.id).filter(c => c.kind !== CapKind.Silence), t);
  }
  /** The texts and logos in the Text tab. */
  openOthers(): void { if (this.ed.player.playing) this.ed.player.pause(); (this.panels.style as StylePanel).openOthers(); this.setTab('style'); }
  /** Words > Follow camera, from elsewhere. */
  openFollow(): void { (this.panels.words as WordPanel).showFollow(); this.setTab('words'); }
  /** The settings of the effect that was picked. */
  openEffect(): void { if (this.ed.player.playing) this.ed.player.pause(); this.setTab('effects'); }
  get effectsPanel(): EffectsPanel { return this.panels.effects as EffectsPanel; }
  /** The stock clip that was picked, or the library. */
  openClip(): void { if (this.ed.player.playing) this.ed.player.pause(); this.setTab('clip'); }
  newGesture(): void { this.burst.key = ''; }
  /** An edit of a text or logo: part of this screen's undo. */
  editThing(key: string, change: () => void): void {
    const now = performance.now();
    if (key !== this.burst.key || now - this.burst.at > 1500) this.session.mark();
    this.burst = { key, at: now };
    change();
    this.edited();
  }

  // ---------------------------------------------------------------- AI captions
  private ai(): void {
    const sound = this.ed.lib.blob(this.clip.mediaAssetId), at = this.tap?.passage() ?? { surah: 0, ayah: 1 }, first = this.session.captions.find(c => c.kind === CapKind.Words);
    if (!sound) return;
    if (this.ed.player.playing) this.ed.player.pause();
    this.tap?.closed();
    aiCaptions({ key: this.clip.mediaAssetId, sound, from: this.map.from, to: this.map.to, replaces: this.session.inClip.length, surah: at.surah || first?.surah || 0, ayah: at.surah ? at.ayah : first?.ayah ?? 1 }, r => this.recited(r));
  }
  private recited(r: AiResult): void {
    const caps = captionsFrom(quran.text, r.words, this.map.from, this.map.to, 1, r.left); // word by word; the bar joins them
    if (!caps.length) { toast('No words were recognised.', true); return; }
    this.session.replaceAll(caps);
    this.tapEdited = false; // what was tapped before is replaced
    this.groupSize = Grouping.sizeOf(quran.text, this.session.captions);
    if (this.take) this.take.group = 1;
    this.showWords(false);
    this.after();
    this.seek(caps[0]!.start, false);
    const doubts = caps.filter(c => c.doubts).length;
    toast(`${caps.length} ${caps.length === 1 ? 'caption' : 'captions'} added` + (doubts ? `, ${doubts} to check` : ''));
    if (r.again) notice('Check these captions well', 'Nano could not write this clearly at first, so it tried again with only the words of the Quran.');
  }
  /** To the next caption the listening was not sure of; its mark goes with the first look. */
  private nextDoubt(): void {
    const caps = this.session.captions.filter(c => c.doubts?.length), c = caps.find(x => x.start > this.now + 0.05) ?? caps[0];
    if (!c) return;
    const word = quran.units(c, scriptOf(this.ed.doc.captionScript)).findIndex(([a, b]) => c.doubts!.some(d => d >= a && d <= b));
    this.select(c.id, word);
    this.seek(c.start + 0.01, false);
    delete c.doubts;
    this.ed.touched();
    this.fillList();
    this.ed.player.play();
  }

  private current(): Caption | null {
    const s = this.session.find(this.selected);
    return s && s.kind !== CapKind.Silence ? s : null;
  }
  /** The caption the preview shows now. */
  private under(): Caption | null {
    const c = shownAt(this.session.captions, this.now, this.ed.player.playing);
    return c && c.kind !== CapKind.Silence ? c : null;
  }
  private showPart(part: Part): void {
    const c = this.current() ?? this.under() ?? this.session.captions.find(x => x.kind !== CapKind.Silence);
    if (!c || this.ed.player.playing) return;
    if (this.now < c.start || this.now >= c.end) this.seek(c.start + Math.min(0.1, (c.end - c.start) / 2), false);
    const starts = this.ed.layoutOf(c)?.starts ?? [], [from, to] = demo(part, new Motions(this.ed.doc, c), c.end - c.start, starts);
    this.playing = { part, c, from, to, at: performance.now() };
  }
  /** A box moved, sized or set with a slider: for this caption, or for all. */
  place(p: Placement, all: boolean, c = this.current()): void {
    if (all) placeAll(this.ed.doc, p);
    else { if (!c) return; c.placement = { ...p }; c.hasPlacement = true; }
    look.touch();
  }
  /** A finished drag on the preview: this caption's own place, then offered for all. */
  placed(p: Placement): void {
    if (this.showsTaps || this.session.captions.length < 2) { this.session.mark(); placeAll(this.ed.doc, p); this.edited(); return; }
    this.session.mark();
    this.place(p, false, this.under());
    this.edited();
    const bar = el('div.ask', el('span', 'Same position for all captions?'), button('Yes', () => { bar.remove(); this.session.mark(); placeAll(this.ed.doc, p); look.touch(); this.edited(); }, 'primary'), button('No', () => bar.remove()));
    this.ed.ask(bar);
  }

  // ---------------------------------------------------------------- moving in time
  toggle(): void {
    this.timeline.stop();
    this.playing = null;
    if (!this.ed.player.playing && this.now >= this.map.to - 0.05) this.seek(this.map.from, false);
    this.ed.player.toggle();
  }
  /** Space: the next word while tapping, else play. */
  space(): void { if (tab === 'captions' && this.tapping && this.tap?.showsWords && this.ed.player.playing) this.tap.nextPressed(); else this.toggle(); }
  seek(media: number, keep: boolean, byHand = true): void {
    const on = this.ed.player.playing;
    this.timeline.stop();
    this.playing = null;
    if (on && !keep) this.ed.player.pause();
    this.ed.player.seekTo(this.map.toTimeline(this.map.clamp(media)));
    if (byHand) this.moved();
  }
  private moved(): void { this.playing = null; if (this.tapping) this.tap?.seeked(); }
  private pickSpeed(): void {
    pickList('Playback speed', [0.5, 0.75, 1, 1.25, 1.5, 2].map(v => ({ value: v, title: v + 'x' + (v === 1 ? '  (normal)' : '') })), this.ed.player.speed, v => { this.ed.player.setSpeed(v); setText(this.speedB.lastElementChild as HTMLElement, v + 'x'); });
  }

  // ---------------------------------------------------------------- editing
  private edited(): void { this.changed = true; this.playing = null; this.timeline.dirty = true; this.ed.touched(); this.refreshHistory(); }
  private after(): void { this.edited(); this.fillList(); }
  undo(): void { if (tab === 'captions' && this.tapping) { this.tap?.undo(); return; } if (this.session.undo()) this.traveled(); }
  redo(): void { if (tab === 'captions' && this.tapping) { this.tap?.redo(); return; } if (this.session.redo()) this.traveled(); }
  private traveled(): void { this.burst.key = ''; this.ed.dropGone(); this.groupSize = Grouping.sizeOf(quran.text, this.session.captions); if (this.take && this.groupSize >= 0) this.take.group = this.groupSize; this.after(); }
  delete(): void {
    if (this.showsTaps) { this.tap!.remove(); return; }
    if (!this.selected) { toast('Tap a caption to select it first.'); return; }
    if (this.chosen.size) { const n = this.chosen.size; this.selected = this.session.deleteWords(this.selected, this.chosen); this.choose(-1); this.after(); toast(n === 1 ? 'Word deleted' : `${n} words deleted`); return; }
    const problem = this.session.delete(this.selected, this.now);
    if (problem) { toast(problem, true); return; }
    this.selected = null;
    this.choose(-1);
    this.after();
  }
  /** Words of the selected caption that Delete takes away; none = the whole caption. */
  private readonly chosen = new Set<number>();
  private choose(from: number, to = from): void {
    if (from < 0) this.chosen.clear();
    else { const off = this.chosen.has(from); for (let i = from; i <= to; i++) if (off) this.chosen.delete(i); else this.chosen.add(i); }
    this.deleteB.title = this.deleteB.ariaLabel = this.chosen.size ? 'Delete the chosen words' : 'Delete the selected caption';
  }
  private select(id: string | null, w: number): void {
    if (id !== this.selected || w < 0) this.choose(-1);
    const c = this.session.find(id);
    this.selected = id;
    this.word = w;
    if (c && w >= 0 && wordCount(c) > 1) { const u = quran.units(c, scriptOf(this.ed.doc.captionScript)).find(([a, b]) => w >= a && w <= b) ?? [w, w]; this.choose(-1); this.choose(u[0], u[1]); } // a word tapped on the timeline
    this.timeline.dirty = true;
    if (tab !== 'captions') { // who the settings reach; the preview goes there
      Panel.scope = c ? 'one' : 'all';
      if (c && (this.now < c.start || this.now >= c.end)) this.seek(c.start + Math.min(0.1, (c.end - c.start) / 2), false);
    } else if (!this.showsTaps) this.fillList();
  }
  private trim(id: string, cut: number, side: 'start' | 'end'): { move(t: number): void; end(commit: boolean): void } | null {
    if (this.showsTaps) { const t = this.tap!; return t.beginTrim(id) ? { move: x => t.moveTrim(side, x), end: ok => t.endTrim(ok) } : null; }
    if (!this.session.beginTrim(id, cut, side)) return null;
    return { move: x => { this.session.moveTrim(side, x); look.touch(); }, end: ok => { if (this.session.endTrim(ok)) this.after(); look.touch(); } };
  }
  private regroup(n: number, first: boolean): void {
    if (first || !this.groupBase) this.groupBase = this.session.captions;
    const ours = !!this.take && Grouping.fingerprint(this.session.inClip) === this.take.added;
    this.groupSize = n;
    this.selected = null;
    this.session.rearrange(Grouping.regroup(quran.text, this.groupBase, n), first);
    if (ours) { this.take!.group = n; this.take!.added = Grouping.fingerprint(this.session.inClip); }
    this.after();
  }
  private resize(c: Caption, by: number): void {
    this.session.rearrange(Grouping.resize(quran.text, this.session.captions, c.id, by, Math.max(0, this.groupSize)), true);
    this.selected = this.session.captions.find(x => Math.abs(x.start - c.start) < 1e-6)?.id ?? null;
    this.after();
  }

  // ---------------------------------------------------------------- words <-> captions
  private makeTap(): void {
    if (this.tap) return;
    if (!this.take) this.ed.doc.tapTakes.push((this.take = newTake(this.clip.id)));
    this.tap = new TapPanel({
      floor: () => this.map.from, ceiling: () => this.map.to, now: () => this.now, playing: () => this.ed.player.playing, play: () => this.toggle(), speed: () => this.ed.player.speed,
      selected: () => (this.tapping ? this.selected : null), select: id => { this.selected = id; this.word = -1; if (this.timeline) this.timeline.dirty = true; },
      seek: t => this.seek(t, false), sound: () => this.ed.lib.blob(this.clip.mediaAssetId), ai: () => this.ai(),
      changed: edit => { if (edit) this.ownTaps = this.tapEdited = true; if (this.timeline) this.timeline.dirty = true; if (edit) this.ed.touched(); }, done: () => this.showWords(false),
    }, this.take);
  }
  showWords(on: boolean): void {
    if (this.ed.player.playing) this.ed.player.pause();
    this.timeline.stop();
    this.selected = null;
    if (!on) { this.keepTaps(); this.tap?.closed(); }
    this.tapping = on;
    if (this.take) this.take.open = on;
    this.ed.touched();
    this.setTab('captions');
    if (on) this.tap!.findOnce();
  }
  /** The tapped words changed since the captions were made of them. */
  private tapEdited = false;
  private get ours(): boolean { return !!this.take && Grouping.fingerprint(this.session.inClip) === this.take.added; }
  /** The words to tap are the words of the captions there are: nothing has to be found or tapped again. */
  private openTaps(): void {
    const caps = this.session.inClip, fresh = !this.tap;
    if (caps.length && !this.ours && !this.tapEdited) {
      const t = this.take ?? newTake(this.clip.id);
      if (!this.take) this.ed.doc.tapTakes.push((this.take = t));
      Object.assign(t, { taps: tapsOf(quran.text, caps), gaps: [], cursor: { book: 0, word: 0, thenSurah: 0, thenWord: 0 }, from: -1, group: Math.max(0, this.groupSize), added: Grouping.fingerprint(caps) });
      if (!fresh) this.tap!.reload();
    }
    this.makeTap();
    this.ownTaps = true;
  }
  /** They become the captions by themselves: one undo step, and only when something is different. */
  private keepTaps(): void {
    if (!this.tapping || !this.tap || !this.tapEdited) return;
    this.tapEdited = false;
    const old = this.session.inClip, caps = this.tap.made(old);
    if ((!old.length && !caps.length) || Grouping.fingerprint(caps) === Grouping.fingerprint(old)) { this.take!.added = Grouping.fingerprint(old); return; }
    this.session.replaceAll(caps);
    this.take!.added = Grouping.fingerprint(this.session.inClip);
    this.groupSize = Grouping.sizeOf(quran.text, this.session.captions);
    this.after();
  }
  private setTab(t: Tab): void {
    if (t !== 'captions') this.keepTaps();
    tab = t;
    this.tabs.refresh();
    if (t !== 'captions') this.tap?.closed();
    if (t !== 'effects') { (this.panels.effects as EffectsPanel).close(); this.ed.effectChosen(''); }
    this.root.dataset['tab'] = this.timelineBox.dataset['tab'] = t;
    show(this.extra, t !== 'captions');
    if (t === 'captions') { if (this.tapping) this.openTaps(); this.pages.refresh(); this.content.replaceChildren(this.pages, this.tapping ? this.tap!.root : this.groups); if (!this.tapping) this.fillList(); }
    else { const p = this.panels[t]; this.content.replaceChildren(p.root); if (p instanceof Panel) p.rebuild(); else if (p instanceof TemplatePanel || p instanceof ClipPanel) p.show(); }
    this.refreshHistory();
    this.timeline.dirty = true;
    this.ed.relayout();
  }
  private refreshHistory(): void {
    this.undoB.disabled = this.undoC.disabled = !this.session.canUndo;
    this.redoB.disabled = this.redoC.disabled = !this.session.canRedo;
  }
  private fillList(): void {
    if (this.tapping) return;
    const caps = this.session.captions, script = scriptOf(this.ed.doc.captionScript), room = this.selected ? Grouping.room(quran.text, caps, this.selected) : null, top = this.list.scrollTop, from = this.map.from;
    show(this.size, this.groupSize >= 0);
    const doubts = caps.filter(c => c.doubts?.length).length;
    show(this.checkB, doubts > 0);
    setText(this.checkB.lastElementChild as HTMLElement, `Check ${doubts}`);
    this.size.refresh();
    const said = new Set<string>(), rows = caps.flatMap(c => {
      const words = el('span.cap-words.quran');
      if (c.kind === CapKind.Silence) words.append(el('small', 'Silence'));
      else {
        const units = quran.units(c, script), on = c.id === this.selected; let k = 0;
        words.append(...quran.runs(c, script).map(r => {
          const w = el('i', r.text), u = r.marker ? undefined : units[k++];
          w.style.fontFamily = `"${r.font}"`;
          if (on && u && wordCount(c) > 1) { w.classList.add('pick'); w.classList.toggle('chosen', this.chosen.has(u[0])); w.onclick = ev => { ev.stopPropagation(); this.choose(u[0], u[1]); this.fillList(); }; }
          return w;
        }));
      }
      const e = el('div.cap-row' + (c.id === this.selected ? '.on' : '') + (c.doubts?.length ? '.doubt' : ''), el('span.time', clock(c.start - from)), words);
      if (c.id === this.selected && room && (room.less || room.more)) {
        const less = iconButton('One word less', 'minus', () => this.resize(c, -1), 'sq'), plus = iconButton('One word more', 'plus', () => this.resize(c, 1), 'sq');
        less.disabled = !room.less;
        plus.disabled = !room.more;
        e.append(less, plus);
      }
      e.onclick = ev => { if ((ev.target as HTMLElement).closest('button')) return; this.select(c.id, -1); this.seek(c.start + 0.01, false); this.ed.player.play(); };
      const out = [e], names = c.kind === CapKind.Words ? Array.from({ length: wordCount(c) }, (_, i) => `${c.surah}:${c.ayah}:${c.startWord + i}`) : [];
      if (names.length && names.every(n => said.has(n))) { e.classList.add('again'); e.title = 'Said again'; }
      for (const n of names) said.add(n);
      if (c.id === this.selected && c.kind !== CapKind.Silence && wordCount(c) > 1) out.push(el('p.muted.cap-hint', this.chosen.size ? `${this.chosen.size === 1 ? '1 word' : this.chosen.size + ' words'} chosen: the bin deletes only that.` : 'Tap words to delete only those. The bin alone deletes the whole caption.'));
      const notes = c.id === this.selected ? noteLines(c) : [];
      if (notes.length) out.push(el('div.cap-note', ...notes.map(t => el('p', t))));
      for (const x of c.left ?? []) { // in media time, like the captions
        const l = el('div.cap-row.left', el('span.time', clock(x.start - from)), el('span.cap-words', '+ ' + x.text));
        l.title = 'Nano heard this, but it is not in the captions.';
        l.onclick = () => { this.seek(x.start + 0.01, false); this.ed.player.play(); };
        out.push(l);
      }
      return out;
    });
    this.list.replaceChildren(...(rows.length ? rows : [el('p.muted.center', 'No captions yet. Use AI captions, or Tap words.')]));
    this.list.scrollTop = top;
  }

  // ---------------------------------------------------------------- frames
  tick(dt: number): void {
    const p = this.ed.player, m = this.map, t = this.now;
    if (p.playing && m.toMedia(p.time) >= m.to - 0.02) { p.pause(); p.seekTo(m.toTimeline(m.to)); } // only this media plays
    if (this.playing && performance.now() - this.playing.at > (this.playing.to - this.playing.from) * 1000 + 250) this.playing = null;
    if (this.playing) this.ed.redraw();
    setIcon(this.play, p.playing ? 'pause' : 'play', p.playing ? 'Pause' : 'Play');
    setSlider(this.bar, m.length ? (t - m.from) / m.length : 0);
    setText(this.time, clock(t - m.from));
    if (this.tapping && this.tap && tab === 'captions') {
      const g = this.tap.tick(t, p.playing), media = this.ed.doc.media.find(x => x.id === this.clip.mediaAssetId), peaks = media && this.ed.lib.peaks(media);
      if (peaks) this.tap.setPeaks(peaks);
      if (g !== this.grow) { this.grow = g; this.timeline.dirty = true; }
    } else {
      this.grow = null;
      if (tab !== 'captions') this.panels[tab].tick();
    }
    this.timeline.tick(dt);
  }
  get styling(): boolean { return tab !== 'captions'; }
  fontsChanged(): void { this.timeline.dirty = true; if (tab === 'captions' && !this.tapping) this.fillList(); }
  close(): void { this.keepTaps(); if (this.take && this.session.captions.length) this.take.open = false; /* next time the captions show */ this.timeline.stop(); this.tap?.closed(); (this.panels.effects as EffectsPanel).close(); this.ed.player.setSpeed(1); }
}
export type { Layout };
export { resolveStyle, wordCount };
