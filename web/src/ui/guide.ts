// The short way to a finished video on a phone: the files chosen, the captions made and checked, a look picked from pictures
// of the user's own video, export. It is the usual project and the usual captions screen underneath: "All tools" goes there.
import { CapKind, clone, type ProjectDocument } from '../model/document.ts';
import { TEMPLATES, applyPreset, applyTemplate, capturePreset } from '../rules/effects.ts';
import { ratioOf } from '../rules/timeline.ts';
import { look } from '../rules/style.ts';
import { quran } from '../quran/quran.ts';
import { Compositor, type FrameInput } from '../render/compositor.ts';
import type { Pictures } from '../render/captionDraw.ts';
import type { CaptionsScreen } from './captionsScreen.ts';
import { button, el, toast } from './kit.ts';

const ENGLISH = 20; // Saheeh International
export interface GuideHost {
  doc(): ProjectDocument; stills: Pictures; picture(): Pick<FrameInput, 'picture' | 'pictureSize' | 'serial' | 'back'>;
  /** Other files (in place of a recitation that could not be captioned), then the captions from the start. */ add(): void; words(): void; background(): void; exportVideo(): void; step(title: string): void;
}
export class Guide {
  readonly root = el('div.guide');
  private readonly h: GuideHost;
  /** null = nothing with sound yet. */
  private readonly screen: CaptionsScreen | null;
  private readonly plain: ReturnType<typeof capturePreset>;
  private readonly sound: boolean;
  private looks = false;
  private drawing = 0;
  constructor(h: GuideHost, screen: CaptionsScreen | null, sound: boolean) {
    this.h = h;
    this.screen = screen;
    this.sound = sound;
    this.plain = capturePreset(h.doc(), 'Plain');
  }
  /** Step 1: listens, then shows what it heard. */
  start(): void {
    if (!this.screen) { this.missing(); return; }
    this.h.step('Captions');
    this.root.replaceChildren(el('div.guide-say', el('b', 'Listening to the recitation'), el('p.muted', 'This happens on your device. The first time, about 40 MB is downloaded.')));
    this.screen.ai(made => { if (made) this.check(); else this.failed(); });
  }
  /** false = there is no step before this one. */
  back(): boolean { if (!this.looks) return false; this.check(); return true; }
  close(): void { this.drawing++; }

  private say(title: string, text: string, ...buttons: HTMLElement[]): void { this.root.replaceChildren(el('div.guide-say', el('b', title), el('p.muted', text), ...buttons)); }
  private missing(): void { this.h.step('Captions'); this.say('Add a recitation', 'Choose a video with sound, or an audio file of the recitation.', button('Choose a file', () => this.h.add(), 'primary', 'plus')); }
  private failed(): void {
    this.say('No captions yet', 'The recitation was not captioned. Try again, use another recording, or tap the words yourself.', button('Try again', () => this.start(), 'primary', 'spark'), button('Use another recording', () => this.h.add(), '', 'plus'), button('Tap the words myself', () => this.h.words(), '', 'words'));
  }
  private check(): void {
    const s = this.screen!;
    this.close();
    this.looks = false;
    this.h.step('1 of 2: Check the captions');
    this.root.replaceChildren(s.transport, el('div.guide-row', el('p.muted', 'Tap a line to hear it. Check that the words match the recitation.'), s.checkB), s.size, s.list, button('Next: choose a look', () => this.choose(), 'primary next'));
  }

  // ---------------------------------------------------------------- step 2: looks, shown on the user's own picture
  private choose(): void {
    const s = this.screen!, first = s.session.captions.find(c => c.kind !== CapKind.Silence);
    if (!first) { toast('There are no captions yet.'); return; }
    this.looks = true;
    this.h.step('2 of 2: Choose a look');
    s.seek((first.start + first.end) / 2, false);
    const doc = this.h.doc(), list = [{ id: '', name: 'Plain' }, ...TEMPLATES], r = ratioOf(doc.metadata.aspectRatio), tiles = list.map(t => {
      const c = el<'canvas'>('canvas'), b = el<'button'>('button.tile', c, el('span', t.name)), side = 200;
      c.width = Math.round(side * Math.max(1, r));
      c.height = Math.round(side / Math.min(1, r));
      b.type = 'button';
      b.onclick = () => void this.use(t.id).then(mark);
      return { id: t.id, b, c };
    }), mark = () => { for (const t of tiles) { t.b.classList.toggle('on', t.id === this.h.doc().templateId); t.b.ariaPressed = String(t.id === this.h.doc().templateId); } };
    mark();
    this.root.replaceChildren(s.transport, el('div.looks' + (r < 1 ? '.upright' : ''), ...tiles.map(t => t.b)), ...(this.sound ? [button('Change background', () => this.h.background(), '', 'background')] : []), button('Export', () => this.h.exportVideo(), 'primary next', 'export'));
    void this.draw(tiles);
  }
  private dress(doc: ProjectDocument, id: string): void { const t = TEMPLATES.find(x => x.id === id); if (t) applyTemplate(doc, t, ENGLISH); else applyPreset(doc, clone(this.plain)); }
  private async use(id: string): Promise<void> {
    if (id === this.h.doc().templateId) return;
    if (id) await quran.loadTranslation(ENGLISH).catch(() => toast('The translation could not be loaded.', true));
    this.screen!.change(() => this.dress(this.h.doc(), id));
  }
  /** Drawn a few times: the pictures and fonts of a template arrive a little later. */
  private async draw(tiles: readonly { id: string; c: HTMLCanvasElement }[]): Promise<void> {
    const me = ++this.drawing, rest = (ms: number) => new Promise(r => setTimeout(r, ms));
    await quran.loadTranslation(ENGLISH).catch(() => {});
    let gpu: Compositor | null = null;
    try {
      for (const pause of [250, 700, 1500]) {
        await rest(pause);
        for (const t of tiles) {
          if (me !== this.drawing) return;
          const doc = clone(this.h.doc()), c = this.screen!.session.captions.find(x => x.kind !== CapKind.Silence);
          if (!c) return;
          gpu ??= new Compositor(document.createElement('canvas'), this.h.stills);
          gpu.resize(t.c.width, t.c.height);
          this.dress(doc, t.id);
          look.touch(); // the sizes and styles kept belong to the other document
          gpu.render({ doc, time: this.screen!.map.toTimeline((c.start + c.end) / 2), ...this.h.picture(), caption: doc.manualCaptions.find(x => x.id === c.id)!, local: null });
          t.c.getContext('2d')!.drawImage(gpu.canvas, 0, 0);
          look.touch();
          await rest(0);
        }
      }
    } catch (e) { console.error(e); /* the names still say which is which */ } finally { gpu?.dispose(); }
  }
}
