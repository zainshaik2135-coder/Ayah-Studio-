// The transport. ONE clock: while playing it follows the element that is really playing (the clip's video, else the first
// sound) and holds while that one loads, so picture, sound, playhead and captions never drift apart. Everything else
// reads `time`. The next clip is loaded ahead of its cut.
import { MediaKind, clipEnd, findMedia, gain, type ProjectDocument, type TimelineClip } from '../model/document.ts';
import { clamp, goesOn as follows, projectEnd, sourceTime, videoAt } from '../rules/timeline.ts';
import { mixAt, mixOf } from '../rules/transitions.ts';
import type { Library } from './library.ts';

/** want = the place in the file it should stand at. */
interface Lane { want: number; clip: TimelineClip; el: HTMLVideoElement | HTMLAudioElement; asked: number; frame: number; failed: boolean; started: boolean; /** When it was told to play in the course of playing (0 = with the Play button). */ since: number }
/** One player goes on into the other part of a split clip, unless a transition shows both at once. */
const goesOn = (a: TimelineClip, b: TimelineClip): boolean => follows(a, b) && !mixOf(b.transition);
const AHEAD = 4, RUN_UP = 0.3;

export class Player {
  time = 0;
  playing = false;
  speed = 1;
  /** Only this clip plays (captioning a sound: that sound alone; captioning a video: no sounds over it). */
  solo: string | null = null;
  /** Changes whenever the picture under the captions may look different. */
  serial = 1;
  onstop: (reason: string | null) => void = () => {};
  private readonly lanes = new Map<string, Lane>();
  private readonly lib: Library;
  private doc: ProjectDocument;
  private last = 0;
  private stuck = 0;
  private scrubbing = false;
  private shown: { serial: number; el: HTMLVideoElement | null } = { serial: 0, el: null };

  constructor(doc: ProjectDocument, lib: Library) { this.doc = doc; this.lib = lib; }
  setDocument(doc: ProjectDocument): void { this.doc = doc; this.edited(); }

  get end(): number { return projectEnd(this.doc); }
  private clips(): TimelineClip[] {
    const all = [...this.doc.videoClips, ...this.doc.audioClips];
    if (!this.solo) return all;
    return this.doc.audioClips.some(c => c.id === this.solo) ? all.filter(c => c.id === this.solo) : [...this.doc.videoClips];
  }
  private kind(c: TimelineClip): number | undefined { return findMedia(this.doc, c.mediaAssetId)?.kind; }

  /** Clips changed (trim, split, delete, volume): elements follow. */
  edited(): void {
    const live = new Map(this.clips().map(c => [c.id, c]));
    for (const [id, l] of this.lanes) { const c = live.get(id); if (!c || c.mediaAssetId !== l.clip.mediaAssetId) this.drop(id); else l.clip = c; }
    this.time = clamp(this.time, 0, this.end);
    this.serial++;
    if (!this.playing) this.seekLanes();
  }
  private drop(id: string): void {
    const l = this.lanes.get(id);
    this.lanes.delete(id);
    if (!l) return;
    l.el.pause();
    l.el.removeAttribute('src');
    l.el.load();
  }
  private lane(c: TimelineClip): Lane | null {
    let l = this.lanes.get(c.id);
    if (l) return l.failed ? null : l;
    const url = this.lib.url(c.mediaAssetId), kind = this.kind(c);
    if (!url || kind === MediaKind.Image) return null;
    const el = document.createElement(kind === MediaKind.Video ? 'video' : 'audio');
    l = { want: c.sourceIn, clip: c, el, asked: -1, frame: 0, failed: false, started: false, since: 0 };
    const lane = l;
    el.preload = 'auto';
    if (el instanceof HTMLVideoElement) { el.playsInline = true; el.disableRemotePlayback = true; }
    el.preservesPitch = true;
    const fresh = () => { lane.frame++; this.serial++; };
    el.onseeked = () => { fresh(); if (lane.asked >= 0 && !this.playing) { const t = lane.asked; lane.asked = -1; this.seek(lane, t); } };
    el.onloadeddata = fresh;
    el.onerror = () => { if (el.getAttribute('src')) { lane.failed = true; fresh(); } };
    if ('requestVideoFrameCallback' in el) { const v = el as HTMLVideoElement, next = () => { fresh(); if (this.lanes.get(lane.clip.id) === lane) v.requestVideoFrameCallback(next); }; v.requestVideoFrameCallback(next); }
    el.onloadedmetadata = () => { if (Math.abs(el.currentTime - lane.want) > 0.05) el.currentTime = lane.want; }; // a phone's load() puts it back to 0
    el.src = url;
    lane.want = Math.max(0, c.sourceIn - (this.playing ? RUN_UP : 0));
    el.currentTime = lane.want;
    this.lanes.set(c.id, l);
    return l;
  }
  /** One seek at a time per element: a newer one waits for the one under way. */
  private seek(l: Lane, t: number): void {
    t = Math.max(0, Math.min(t, (l.el.duration || Infinity) - 0.02));
    l.want = t;
    if (l.el.seeking) { l.asked = t; return; }
    if (Math.abs(l.el.currentTime - t) < 0.004) return;
    l.el.currentTime = t;
  }
  private seekLanes(): void {
    const near = this.clips().filter(c => this.time >= c.timelineStart - 0.001 && this.time <= clipEnd(c) + 0.001), shown = this.at();
    const tail = this.tail(), back = tail && this.lane(tail.before);
    if (back) this.seek(back, tail.at);
    for (const c of near) { if (c === tail?.before) continue; const l = this.lane(c); if (l && (c === shown || this.kind(c) !== MediaKind.Video)) this.seek(l, sourceTime(c, this.time)); }
  }
  /** The clip in the picture; parked at the very end, the last one keeps showing its last frame. */
  private at(): TimelineClip | undefined {
    if (this.solo && this.doc.audioClips.some(c => c.id === this.solo)) return undefined;
    const last = this.doc.videoClips.at(-1);
    return videoAt(this.doc, this.time) ?? (last && Math.abs(this.time - clipEnd(last)) < 0.001 ? last : undefined);
  }

  /** The clip before, while a transition is under way. */
  private tail(): ReturnType<typeof mixAt> { return this.solo && this.doc.audioClips.some(c => c.id === this.solo) ? null : mixAt(this.doc, this.time); }
  /** The picture of the clip before, and the transition out of it. */
  leaving(): { source: TexImageSource | null; size: [number, number]; mix: NonNullable<ReturnType<typeof mixAt>>['mix'] } | null {
    const t = this.tail();
    if (!t) return null;
    if (this.kind(t.before) === MediaKind.Image) { const b = this.lib.still(t.before.mediaAssetId); return { source: b, size: b ? [b.width, b.height] : [1, 1], mix: t.mix }; }
    const el = this.lane(t.before)?.el as HTMLVideoElement | undefined, ok = !!el && el.readyState >= 2 && !!el.videoWidth;
    return { source: ok ? el : null, size: ok ? [el.videoWidth, el.videoHeight] : [1, 1], mix: t.mix };
  }
  /** What to draw under the captions now. null = no picture here (the backdrop). */
  picture(): { source: TexImageSource; size: [number, number]; serial: number } | null {
    const c = this.at(), m = c && findMedia(this.doc, c.mediaAssetId);
    if (!c || !m) return null;
    if (m.kind === MediaKind.Image) { const b = this.lib.still(m.id); return b ? { source: b, size: [b.width, b.height], serial: this.serial } : null; }
    const el = this.lane(c)?.el as HTMLVideoElement | undefined;
    if (el && el.readyState >= 2 && el.videoWidth) { this.shown = { serial: this.serial, el }; return { source: el, size: [el.videoWidth, el.videoHeight], serial: this.serial }; }
    const held = this.shown.el; // the next clip is not there yet: the last frame stays rather than a black flash
    return held && this.playing && held.videoWidth && held.readyState >= 2 ? { source: held, size: [held.videoWidth, held.videoHeight], serial: this.shown.serial } : null;
  }

  seekTo(t: number): void {
    this.time = clamp(Number.isFinite(t) ? t : 0, 0, this.end);
    this.serial++;
    if (this.playing) for (const l of this.lanes.values()) { l.el.pause(); l.started = false; }
    this.seekLanes();
  }
  beginScrub(): void { this.pause(); this.scrubbing = true; }
  endScrub(): void { this.scrubbing = false; this.seekLanes(); }
  setSpeed(s: number): void { this.speed = s; for (const l of this.lanes.values()) l.el.playbackRate = s; }

  toggle(): void { if (this.playing) this.pause(); else this.play(); }
  play(): void {
    if (this.playing || this.scrubbing || this.end <= 0) return;
    if (this.time >= this.end - 0.05) this.seekTo(0);
    this.playing = true;
    this.stuck = 0;
    this.last = performance.now();
    this.start(); for (const l of this.lanes.values()) l.since = 0; // inside the tap: phones only allow sound that starts there
    // Phones also need every later sound to have been touched by a tap once.
    for (const c of this.clips()) if (c.timelineStart > this.time && c.timelineStart < this.time + 60) { if (this.clips().some(x => goesOn(x, c))) continue; const l = this.lane(c); if (l?.el.paused && !l.started) { l.want = Math.max(0, c.sourceIn - RUN_UP); void l.el.load(); } }
  }
  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    for (const l of this.lanes.values()) { l.el.pause(); l.started = false; }
    this.seekLanes();
    this.serial++;
  }
  private start(): void {
    const near = this.clips();
    // The other part of a split clip: the same player simply goes on, no second one has to start.
    for (const c of near) {
      if (this.time < c.timelineStart || this.time >= clipEnd(c) || this.lanes.get(c.id)?.started) continue;
      const from = [...this.lanes.values()].find(l => l.started && !l.failed && goesOn(l.clip, c));
      if (!from) continue;
      this.drop(c.id);
      this.lanes.delete(from.clip.id);
      from.clip = c;
      this.lanes.set(c.id, from);
    }
    for (const c of this.clips()) {
      const on = this.time >= c.timelineStart && this.time < clipEnd(c), l = on ? this.lane(c) : this.lanes.get(c.id);
      if (!l || l.failed) continue;
      const g = gain(c);
      l.el.volume = g;
      l.el.muted = g === 0;
      const tail = !on && this.time >= clipEnd(c) ? this.tail() : null;
      if (tail?.before === c) { // it goes on unheard behind the transition; at the end of its file it stands still
        l.el.muted = true;
        if (!l.started && !l.el.ended && (l.el.duration || 0) - tail.at > 0.1) { this.seek(l, tail.at); l.el.playbackRate = this.speed; l.started = true; l.el.play().catch(() => { l.started = false; }); }
        continue;
      }
      if (!on) {
        const wait = c.timelineStart - this.time;
        if (wait > 0 && wait < RUN_UP && c.sourceIn >= RUN_UP && !near.some(x => goesOn(x, c)) && l.el.readyState >= 3 && !l.el.seeking) { // a run-up, unheard: it is in full flow when its turn comes
          l.el.muted = true;
          if (!l.started && Math.abs(l.el.currentTime - (c.sourceIn - wait)) < 0.12) { l.el.playbackRate = this.speed; l.started = true; l.el.play().catch(() => { l.started = false; }); }
          continue;
        }
        if (l.started) { l.el.pause(); l.started = false; }
        continue;
      }
      if (l.started) continue;
      l.since = performance.now();
      const want = sourceTime(c, this.time);
      if (Math.abs(l.el.currentTime - want) > 0.03) this.seek(l, want);
      l.el.playbackRate = this.speed;
      l.started = true;
      l.el.play().catch((e: unknown) => {
        l.started = false;
        if (e instanceof DOMException && e.name === 'NotAllowedError' && this.playing) { this.pause(); this.onstop('The browser needs a tap to start sound. Press Play again.'); }
      });
    }
  }
  /** Once per screen frame. */
  tick(now = performance.now()): void {
    const dt = clamp((now - this.last) / 1000, 0, 0.25);
    this.last = now;
    if (!this.playing) return;
    this.start();
    const on = this.clips().filter(c => this.time >= c.timelineStart && this.time < clipEnd(c)).map(c => this.lanes.get(c.id)).filter((l): l is Lane => !!l && !l.failed);
    const lead = on.find(l => l.el instanceof HTMLVideoElement) ?? on[0];
    if (lead) {
      const el = lead.el, at = lead.clip.timelineStart + el.currentTime - lead.clip.sourceIn, off = at - this.time;
      if (el.ended) this.time += dt * this.speed; // a file a little shorter than its header says
      else if (el.seeking || el.readyState < 3 || el.paused) {
        this.stuck += dt;
        if (lead.since && now - lead.since < 400) { this.time += dt * this.speed; return; } // the next clip takes a breath to start: the picture does not stop for it
        if (this.stuck > 8) { this.pause(); this.onstop('This clip stopped loading. Press Play to try again.'); }
        return; // the clock waits
      } else if (Math.abs(off) > 0.3) this.time = clamp(at, lead.clip.timelineStart, clipEnd(lead.clip)); else this.time += dt * this.speed + off * 0.04; // softly: the sound's own clock comes in small steps, the picture would tremble with them
      this.stuck = 0;
      for (const l of on) if (l !== lead && !l.el.seeking && !l.el.paused) { // the other sounds keep to the clock
        const o = l.el.currentTime - sourceTime(l.clip, this.time);
        if (Math.abs(o) > 0.15) this.seek(l, sourceTime(l.clip, this.time)); else l.el.playbackRate = this.speed * (Math.abs(o) > 0.02 ? 1 - clamp(o, -0.04, 0.04) : 1);
      }
    } else this.time += dt * this.speed;
    for (const c of this.clips()) if (c.timelineStart > this.time && c.timelineStart < this.time + AHEAD && !this.clips().some(x => goesOn(x, c) && this.lanes.get(x.id)?.started)) this.lane(c);
    for (const [id, l] of this.lanes) if (this.lanes.size > 6 && (clipEnd(l.clip) < this.time - 2 || l.clip.timelineStart > this.time + 60)) this.drop(id);
    if (this.time >= this.end - 0.001) { this.time = this.end; this.pause(); this.time = this.end; this.onstop(null); }
  }
  close(): void { this.playing = false; for (const id of [...this.lanes.keys()]) this.drop(id); }
}
