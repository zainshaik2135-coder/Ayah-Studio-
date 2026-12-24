// Tap captioning: the recitation plays and the user taps the big arrow at the end of every word (or segment). Rules in
// rules/tap.ts; the taps are kept in the project, captions are only made when the user adds them.
import { AUZU, BISMILLAH, CapKind, PHRASES, phraseByBook, type Caption, type TapItem, type TapTake } from '../model/document.ts';
import { Grouping, findSilences, isNone, isOpener, itemAt, same, segmentFirst, shape, target, type Segment } from '../rules/captions.ts';
import { HOLD, TapTimer, reaction, silenceBefore, type Grab } from '../rules/tap.ts';
import { clamp, type Edge } from '../rules/timeline.ts';
import { PEAKS_PER_SECOND } from '../media/library.ts';
import { findStart } from '../media/listen.ts';
import { quran } from '../quran/quran.ts';
import { button, el, icon, iconButton, numberRow, pickList, setIcon, setText, show, sizeBox, toast, type IconName } from './kit.ts';

export interface TapScreen {
  floor(): number; ceiling(): number; now(): number; playing(): boolean; play(): void; speed(): number;
  selected(): string | null; select(id: string | null): void; seek(t: number): void; sound(): Blob | null; ai(): void; changed(edit: boolean): void; add(captions: Caption[]): void;
}
const SIZE = 'ayah.wordsPerSegment';
const asked = new Set<string>(); // media listened to by itself in this visit
/** A key that acts when the finger lands: that moment is the time. Enter / Space work too. */
function key(text: string, ic: IconName | null, cls: string, down: (e: Event) => void): HTMLButtonElement {
  const b = el<'button'>('button.key.' + cls, ic && icon(ic), text && el('span', text));
  b.type = 'button';
  b.onpointerdown = e => { if (e.button || b.disabled) return; b.setPointerCapture(e.pointerId); b.classList.add('down'); e.preventDefault(); down(e); };
  b.onlostpointercapture = () => b.classList.remove('down');
  b.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); down(e); } };
  return b;
}
export function pickSurah(current: number, pick: (n: number) => void): void {
  pickList('Choose a surah', quran.surahs.map(s => ({ value: s.number, lead: String(s.number), title: s.transliteration, sub: `${s.nameEnglish} - ${s.ayahCount} ayahs`, key: s.nameArabic })), current, pick, 'Search surah: name or number');
}

export class TapPanel {
  readonly root = el('div.tap');
  /** Segments and silences as blocks for the caption timeline. */
  blocks: Caption[] = [];
  private readonly s: TapScreen;
  private readonly take: TapTake;
  private readonly timer = new TapTimer(quran.text);
  private segments: Segment[] = [];
  private delay = 0;
  private hold: { at: number; time: number; pass: number } | null = null;
  private setupOpen = true;
  private grab: { g: Grab; moved: boolean } | null = null;
  private readonly main = el('div.tap-main');
  private readonly setup = el('div.tap-setup');
  private readonly list = el('div.tap-words');
  private readonly opener = el('div.tap-opener');
  private readonly where = button('Surah', () => this.showSetup(true));
  private readonly amount = button('1 word', () => this.showSetup(true));
  private readonly undoB = iconButton('Undo', 'undo', () => this.travel(() => this.timer.undo()), 'sq');
  private readonly redoB = iconButton('Redo', 'redo', () => this.travel(() => this.timer.redo()), 'sq');
  private readonly deleteB = iconButton('Delete the selected segment', 'trash', () => this.remove(), 'sq red');
  private readonly doneB = iconButton('Done: make the captions', 'check', () => this.add(), 'sq primary done');
  private readonly phrases = el('div.tap-row.tap-phrases');
  private readonly next = key(' ', 'arrowleft', 'tap-next', e => this.nextPressed(e));
  private readonly nextWord = el('span.quran');
  private readonly prev = key('Last word', null, 'tap-prev', () => this.back());
  private readonly says: Record<'auz' | 'bis' | 'more' | 'quiet', HTMLButtonElement>;
  private readonly surahB = button('Choose the surah', () => pickSurah(this.target().book, n => this.choose(n, 1)));
  private readonly ayah = el<'input'>('input.field.ayah');
  private readonly ayahBox: HTMLElement;
  private readonly size = sizeBox('Words per segment', () => this.timer.size, n => { this.timer.size = n; localStorage.setItem(SIZE, String(n)); this.update(); }, () => quran.text.longest(this.target().book));
  private readonly sample = el('div.tap-sample.quran');
  private readonly delayRow = numberRow('Tap delay', -100, 500, 10, () => Math.round(this.delay * 1000), v => { this.take.ownDelay = true; this.take.delay = v / 1000; this.update(); }, v => `${v} ms`);
  private readonly auto = button('Auto', () => { this.take.ownDelay = false; this.update(); });
  private readonly begin = button('Start', () => { this.showSetup(false); if (!this.s.playing()) this.s.play(); }, 'primary wide');
  private readonly findB = button('Find the ayah', () => void this.find(), '', 'spark');
  private readonly findFill = el('i');
  private readonly findBox = el('div.finding', el('span.label', 'Finding the ayah'), el('div.progress', this.findFill), button('Cancel', () => this.stopFinding()));
  private readonly passageRow: HTMLElement;
  private finding: AbortController | null = null;
  private built = { book: 0, from: 0, to: -1, opener: 0 };
  private tiles = new Map<number, HTMLElement>();
  private openerTiles: HTMLElement[] = [];
  private lit: HTMLElement[] = [];
  private seen = '';
  private focus: HTMLElement | null = null;
  private ownScroll = 0;

  constructor(screen: TapScreen, take: TapTake) {
    this.s = screen;
    this.take = take;
    if (!take.taps.length && isNone(take.cursor)) { take.from = screen.floor(); take.size = Math.max(0, Number(localStorage.getItem(SIZE) ?? 1)); }
    this.timer.load(take);
    const more = key('More', 'more', 'say', () => { show(this.phrases, !!this.phrases.hidden); });
    this.says = { auz: key("A'udhu", 'shield', 'say', () => this.open(AUZU)), bis: key('Bismillah', 'book', 'say', () => this.open(BISMILLAH)), more, quiet: key('Silence', 'mute', 'say', () => this.silence()) };
    this.phrases.append(...PHRASES.filter(p => p.prayer).map(p => key(p.label, null, 'say', () => { this.open(p.book); show(this.phrases, false); })));
    show(this.phrases, false);
    this.next.append(this.nextWord);
    this.next.addEventListener('pointerup', () => this.letGo());
    this.next.addEventListener('pointercancel', () => { this.hold = null; });
    this.prev.title = 'Go back to the last word';
    this.list.addEventListener('pointerdown', () => { this.ownScroll = performance.now() + 2500; });
    this.list.addEventListener('wheel', () => { this.ownScroll = performance.now() + 2500; }, { passive: true });
    this.main.append(el('div.nav', this.where, this.amount, el('span.grow'), this.undoB, this.redoB, this.deleteB, this.doneB), this.opener, this.list,
      el('div.tap-row', this.says.auz, this.says.bis, this.says.more, this.says.quiet), this.phrases, el('div.tap-row', this.next, this.prev));
    this.ayah.inputMode = 'numeric';
    this.ayah.ariaLabel = 'Ayah';
    this.ayah.onchange = () => this.choose(this.target().book, Number(this.ayah.value) || 1);
    this.ayahBox = el('div.nav', iconButton('Previous ayah', 'back', () => this.choose(this.target().book, this.ayahNow() - 1), 'sq'), el('span.label', 'Ayah'), this.ayah, iconButton('Next ayah', 'next', () => this.choose(this.target().book, this.ayahNow() + 1), 'sq'));
    this.passageRow = el('div.nav.passage', this.surahB, this.findB, el('span.grow'), this.ayahBox);
    this.setup.append(button('AI captions', () => this.s.ai(), 'wide ai', 'spark'), this.findBox, this.passageRow, this.size, this.sample, this.delayRow, this.auto, this.begin);
    this.root.append(this.main, this.setup);
    this.update(false);
    this.showSetup(!take.taps.length);
  }

  passage(): { surah: number; ayah: number } { const t = this.target(); return { surah: Math.max(0, t.book), ayah: this.ayahNow() }; }
  get hasTaps(): boolean { return this.timer.taps.length > 0; }
  /** Where to go on: just after the last tap. */
  get resumeAt(): number { const x = this.timer.taps.at(-1); return x ? Math.min(this.s.ceiling(), x.t + 0.1) : Math.max(this.s.floor(), this.timer.from - 2); }
  private get ended(): boolean { return !this.s.playing() && this.s.now() >= this.s.ceiling() - 0.02; }
  private get waiting(): boolean { return !this.s.playing() && !this.ended; }
  private get held(): boolean { return !!this.hold && this.s.playing() && performance.now() / 1000 - this.hold.at >= HOLD; }
  private get late(): number { return this.delay * this.s.speed(); }
  private target(): TapItem { return target(this.timer.next(this.s.now())); }
  private ayahNow(): number { const t = this.target(); return isNone(t) ? 1 : quran.text.word(t).ayah; }

  private showSetup(on: boolean): void {
    if (on && this.s.playing()) this.s.play();
    this.setupOpen = on;
    show(this.setup, on);
    show(this.main, !on);
    this.seen = '';
    this.ownScroll = 0;
    if (on) this.refreshSetup();
  }
  private choose(surah: number, ayah: number): void {
    if (surah < 1) return;
    this.timer.pick(quran.text.find(surah, clamp(ayah, 1, quran.surah(surah)!.ayahCount)));
    this.update();
  }
  private refreshSetup(): void {
    if (!this.setupOpen) return;
    const t = this.target(), known = !isNone(t), ayah = this.ayahNow(), last = known ? quran.surah(t.book)!.ayahCount : 1;
    setText(this.surahB.lastElementChild as HTMLElement, known ? quran.surah(t.book)!.transliteration : 'Choose the surah');
    this.ayah.value = String(ayah);
    show(this.ayahBox, known);
    (this.ayahBox.firstChild as HTMLButtonElement).disabled = ayah <= 1;
    (this.ayahBox.lastChild as HTMLButtonElement).disabled = ayah >= last;
    show(this.findBox, !!this.finding);
    show(this.passageRow, !this.finding);
    this.findB.classList.toggle('primary', !known);
    show(this.size, known);
    this.size.refresh();
    show(this.delayRow, this.hasTaps);
    show(this.auto, this.hasTaps && this.take.ownDelay);
    this.delayRow.refresh();
    const due = this.timer.due(this.s.now());
    setText(this.sample, due ? quran.text.book(due.first.book).slice(due.first.word, due.last.word + 1).map(w => w.text).join(' ') : '');
    setText(this.begin.lastElementChild as HTMLElement, this.hasTaps ? 'Continue' : 'Start');
    this.begin.disabled = !known || !!this.finding;
  }
  // ---------------------------------------------------------------- finding the ayah
  /** By itself, once per media, while nothing is known about it yet. */
  findOnce(): void {
    if (this.hasTaps || !isNone(this.target()) || asked.has(this.take.mediaId)) return;
    asked.add(this.take.mediaId);
    void this.find(true);
  }
  stopFinding(): void { this.finding?.abort(new DOMException('Cancelled', 'AbortError')); this.finding = null; this.refreshSetup(); }
  private async find(byItself = false): Promise<void> {
    const blob = this.s.sound();
    if (!blob || this.finding) return;
    if (this.s.playing()) this.s.play();
    const stop = (this.finding = new AbortController()), done = () => { if (this.finding === stop) this.finding = null; };
    this.findFill.style.width = '0';
    this.refreshSetup();
    try {
      const r = await findStart(blob, this.hasTaps ? this.s.now() : this.s.floor(), this.s.ceiling(), p => { this.findFill.style.width = p * 100 + '%'; }, stop.signal);
      done();
      if (!r.ok) { this.refreshSetup(); toast('The ayah was not recognised. Choose it here.', true); return; }
      const text = quran.text;
      let item = r.ayah < 1 ? text.opener(BISMILLAH, text.find(r.surah, 1)) : text.find(r.surah, r.ayah, r.word);
      if (r.auzubillah) item = text.opener(AUZU, item);
      // It hears the first word a little late: it started where the silence before it ended.
      const quiet = this.take.foundGaps.findLast(g => g.end <= r.time), start = quiet && r.time - quiet.end < 3 ? quiet.end : r.time;
      this.s.seek(Math.max(this.s.floor(), start - 2));
      this.timer.from = start;
      this.timer.pick(item);
      this.update();
      toast(`Found: ${quran.surah(r.surah)!.transliteration} ${Math.max(1, r.ayah)}`);
    } catch (e) {
      done();
      this.refreshSetup();
      if (!stop.signal.aborted) toast(byItself ? 'The ayah could not be found by itself. Choose it here.' : (e as Error).message, true);
    }
  }
  /** The waveform is there. Its silences only measure how late the user taps; they are never added as segments. */
  setPeaks(p: Float32Array): void {
    if (this.take.gapsKnown) return;
    this.take.foundGaps = findSilences(p, PEAKS_PER_SECOND);
    this.take.gapsKnown = true;
    this.update(false);
  }

  // ---------------------------------------------------------------- tapping
  /** The user moved the clock by hand. */
  seeked(media: number): void { this.hold = null; this.timer.seeked(media); this.seen = ''; }
  private record(item: TapItem, t: number): boolean {
    if (isNone(item)) return false;
    if (this.waiting) { this.timer.pick(item); this.update(); return false; }
    if (!this.timer.tap(item, t, this.s.speed())) return false;
    this.ownScroll = 0;
    this.s.select(null);
    this.update();
    return true;
  }
  /** The arrow (also the space bar while words are shown). */
  nextPressed(e?: Event): void {
    if (this.waiting) { this.s.play(); return; }
    const t = this.s.now(), due = this.timer.due(t);
    if (due && this.record(due.last, t) && e instanceof PointerEvent) this.hold = { at: performance.now() / 1000, time: t, pass: this.timer.pass };
  }
  private letGo(): void {
    const h = this.hold, silent = this.held && h!.pass === this.timer.pass;
    this.hold = null;
    this.seen = '';
    if (!silent) return;
    this.timer.silence(Math.max(0, h!.time - this.late), this.s.now() - this.late);
    this.update();
  }
  private back(): void { if (this.timer.back(this.s.now())) { this.ownScroll = 0; this.update(); } }
  /** The reciter says an opener now; again = not an opener after all. */
  private open(book: number): void {
    const cur = this.timer.next(this.s.now());
    if (isNone(cur)) return;
    this.timer.pick(cur.book === book ? target(cur) : quran.text.opener(book, target(cur)));
    this.update();
  }
  /** One tap = a silence that ends now and reaches back to the segment before. Paused, it is selected so it can be sized. */
  private silence(): void {
    const playing = this.s.playing(), t = playing ? Math.max(0, this.s.now() - this.late) : this.s.now(), at = () => this.timer.gaps.findIndex(g => g.start < t && t <= g.end);
    if (at() < 0) {
      const start = silenceBefore(this.timer.gaps, this.segments, t);
      if (start === null) { toast(playing ? 'Tap Silence when the silence ends.' : 'No room for a silence here.', true); return; }
      this.timer.quiet(start, t);
      this.hold = null;
      this.update();
    }
    this.s.select(playing ? null : 'g' + at());
  }
  private travel(go: () => boolean): void { if (go()) { this.s.select(null); this.update(); } }
  private add(): void {
    if (this.s.playing()) this.s.play();
    const caps = Grouping.fromSegments(quran.text, this.segments, this.s.floor(), this.s.ceiling(), this.take.group);
    if (caps.length) this.s.add(caps);
  }

  // ---------------------------------------------------------------- segments on the timeline
  private locate(id: string | null): { gap: boolean; i: number } | null {
    if (!id) return null;
    const gap = id[0] === 'g', n = Number(id.slice(1)), i = gap ? (n < this.timer.gaps.length ? n : -1) : this.segments.findIndex(s => s.id === n);
    return i < 0 ? null : { gap, i };
  }
  beginTrim(id: string): boolean {
    if (this.s.playing()) this.s.play();
    const l = this.locate(id);
    if (l) this.grab = { g: this.timer.grab(this.segments, l.gap, l.i), moved: false };
    return !!l;
  }
  moveTrim(edge: Edge, t: number): void {
    if (!this.grab) return;
    if (!this.grab.moved) this.timer.remember();
    this.grab.moved = true;
    this.timer.resize(this.grab.g, edge, t, this.s.ceiling());
    this.update();
  }
  endTrim(commit: boolean): void { const undo = this.grab?.moved && !commit; this.grab = null; if (undo) { this.timer.cancel(); this.update(); } }
  remove(): void {
    const l = this.locate(this.s.selected());
    if (!l) return;
    this.timer.remove(this.segments, l.gap, l.i);
    this.s.select(null);
    this.update();
  }

  private update(edit = true): void {
    this.delay = this.take.ownDelay ? this.take.delay : reaction(this.timer.taps, this.take.foundGaps) ?? 0;
    this.segments = this.timer.segments(this.delay, this.s.ceiling());
    this.timer.save(this.take);
    const quiet = this.timer.gaps.map((g, i) => ({ ...shape(quran.text, itemAt(BASE, 0), itemAt(BASE, 0)), id: 'g' + i, kind: CapKind.Silence, start: g.start, end: g.end }));
    this.blocks = [...quiet, ...this.segments.map(s => Object.assign(shape(quran.text, segmentFirst(s), s.item), { id: 't' + s.id, start: s.start, end: s.end }))];
    this.doneB.disabled = !this.hasTaps;
    this.undoB.disabled = !this.timer.canUndo;
    this.redoB.disabled = !this.timer.canRedo;
    this.seen = '';
    this.markDone();
    this.refreshSetup();
    this.s.changed(edit);
  }
  private shown: { key: string; c: Caption } | null = null;
  /** What the preview shows: the timed segment under the playhead, else the one being recited. */
  shownAt(t: number): Caption | null {
    const s = this.segments.findLast(x => x.start <= t && t < x.end), due = s ? null : this.held ? null : this.timer.due(t);
    let first: TapItem, last: TapItem;
    if (s) { first = segmentFirst(s); last = s.item; }
    else if (due && this.timer.live(this.segments, t, due.n) !== null) { first = due.first; last = due.last; } else return null;
    const k = `${first.book}:${first.word}-${last.word}`;
    if (this.shown?.key !== k) this.shown = { key: k, c: Object.assign(shape(quran.text, first, last), { id: 'tap:' + k, end: 1e9 }) };
    return this.shown.c;
  }

  // ---------------------------------------------------------------- the words
  private tile(item: TapItem): HTMLElement {
    const b = el<'button'>('button.word.quran', quran.text.word(item).text);
    b.type = 'button';
    let at = 0;
    b.onpointerdown = () => { at = this.s.now(); }; // the moment the finger landed
    b.onclick = () => { const cur = this.timer.next(at); this.record(isOpener(item) ? itemAt(cur, item.word) : item, at || this.s.now()); };
    return b;
  }
  /** A window of ayahs around the word: a long surah is never built whole. */
  private build(it: TapItem): void {
    const words = quran.text.book(it.book), b = this.built;
    if (it.book !== b.book || it.word < b.from || it.word >= b.to || (b.to - b.from > 400 && b.to - it.word < 40 && b.to < words.length)) {
      this.list.replaceChildren();
      this.tiles.clear();
      this.lit = [];
      let from = Math.max(0, it.word - 40);
      while (from > 0 && words[from - 1]!.ayah === words[from]!.ayah) from--;
      Object.assign(b, { book: it.book, from, to: from });
      this.ownScroll = 0;
    }
    const before = b.to;
    while (b.to < words.length && b.to - it.word < 60) {
      const ayah = words[b.to]!.ayah, line = el('div.tap-ayah', el('span.num', String(ayah)));
      for (; b.to < words.length && words[b.to]!.ayah === ayah; b.to++) { const t = this.tile({ book: it.book, word: b.to, thenSurah: 0, thenWord: 0 }); this.tiles.set(b.to, t); line.append(t); }
      this.list.append(line);
    }
    if (b.to !== before) this.markDone();
  }
  private showOpener(book: number): void {
    if (book === this.built.opener) return;
    this.built.opener = book;
    this.openerTiles = book ? quran.text.book(book).map((_, i) => this.tile({ book, word: i, thenSurah: 0, thenWord: 0 })) : [];
    this.opener.replaceChildren(...this.openerTiles);
    show(this.opener, !!book);
    this.markDone();
  }
  private markDone(): void {
    const done = new Set<string>();
    for (const x of this.timer.taps) for (let i = x.item.word - x.n + 1; i <= x.item.word; i++) done.add(x.item.book + ':' + i);
    this.tiles.forEach((t, i) => t.classList.toggle('done', done.has(this.built.book + ':' + i)));
    this.openerTiles.forEach((t, i) => t.classList.toggle('done', done.has(this.built.opener + ':' + i)));
  }
  /** Once per frame. Returns where the segment being recited started, for the growing block. */
  tick(t: number, playing: boolean): number | null {
    const due = this.timer.due(t), silent = this.held;
    if (!this.setupOpen) this.refreshKeys(due, silent);
    return due && !silent && (playing || this.hasTaps) ? this.timer.live(this.segments, t, due.n) : null;
  }
  private refreshKeys(due: ReturnType<TapTimer['due']>, silent: boolean): void {
    const wait = this.waiting, k = [wait, this.ended, silent, this.hasTaps, due?.n, due?.first.book, due?.first.word, due?.first.thenSurah, due?.first.thenWord].join();
    this.deleteB.disabled = !this.s.selected();
    if (k === this.seen) return;
    this.seen = k;
    const goal = due ? target(due.first) : null;
    this.showOpener(due && isOpener(due.first) ? due.first.book : 0);
    if (goal && !isNone(goal)) this.build(goal);
    this.lit.forEach(e => e.classList.remove('seg', 'now'));
    this.lit = [];
    if (due) for (let i = due.first.word; i <= due.last.word; i++) {
      const e = isOpener(due.first) ? this.openerTiles[i] : this.tiles.get(i);
      if (e) { e.classList.add(i === due.last.word ? 'now' : 'seg'); this.lit.push(e); } // the tap comes at the end of the green word
    }
    const focus = goal && !isNone(goal) ? this.tiles.get(goal.word) ?? null : null;
    if (focus && (focus !== this.focus || !this.ownScroll) && performance.now() >= this.ownScroll) {
      const y = focus.offsetTop - this.list.offsetTop - this.list.scrollTop, h = this.list.clientHeight;
      if (y < h * 0.05 || y + focus.offsetHeight > h * 0.72) this.list.scrollTo({ top: Math.max(0, focus.offsetTop - this.list.offsetTop - h * 0.25), behavior: focus === this.focus || !this.focus?.isConnected ? 'instant' : 'smooth' });
    }
    this.focus = focus;
    setIcon(this.next, wait ? 'play' : 'arrowleft', wait ? 'Play' : 'This word ends now');
    setText(this.next.querySelector('span')!, wait ? (this.hasTaps ? 'Continue' : 'Start') : silent ? 'Silence' : '');
    setText(this.nextWord, due ? (due.n > 1 ? '… ' : '') + quran.text.word(due.last).text : '');
    this.next.disabled = !due && !wait;
    this.prev.disabled = due ? due.first.word === 0 : !this.hasTaps;
    this.says.auz.classList.toggle('on', due?.first.book === AUZU);
    this.says.bis.classList.toggle('on', due?.first.book === BISMILLAH);
    this.says.more.classList.toggle('on', !!due && !!phraseByBook(due.first.book)?.prayer);
    setText(this.where.lastElementChild as HTMLElement, goal && !isNone(goal) ? `${quran.surah(goal.book)!.transliteration} ${quran.text.word(goal).ayah}` : 'Surah');
    setText(this.amount.lastElementChild as HTMLElement, this.timer.size === 0 ? 'Full ayah' : this.timer.size === 1 ? '1 word' : this.timer.size + ' words');
  }
  closed(): void { this.hold = null; if (this.finding) this.stopFinding(); }
  get showsWords(): boolean { return !this.setupOpen; }
}
const BASE: TapItem = { book: 1, word: 0, thenSurah: 0, thenWord: 0 };
export { same };
