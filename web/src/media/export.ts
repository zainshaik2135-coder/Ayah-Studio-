// MP4 export on the user's own device: every frame drawn by the same Compositor as the preview, encoded by the browser
// (WebCodecs). Real progress, real failures: a file is only offered when it is finished.
import { allClips, paint, type Layer } from './footage.ts';
import { MINE, clipLength, isStill, scenesOf, showing, type Shot } from '../rules/footage.ts';
import { LONGEST, mixAt } from '../rules/transitions.ts';
import { mixWhole, type Picture } from '../render/mixer.ts';
import {
  AudioBufferSink, AudioSample, AudioSampleSource, BufferTarget, CanvasSink, CanvasSource, Mp4OutputFormat, Output, VideoSampleSink, canEncodeAudio,
  getFirstEncodableVideoCodec, type Input, type InputVideoTrack, type VideoSample,
} from 'mediabunny';
import { Backdrop, CapKind, MediaKind, clipEnd, clone, findMedia, gain, type Caption, type ProjectDocument, type TimelineClip } from '../model/document.ts';
import { ClipMap, activeAt, captionsOf } from '../rules/captions.ts';
import { fontKey, resolveStyle } from '../rules/style.ts';
import { captionClipAt, projectEnd, sourceTime, videoAt, videoSize } from '../rules/timeline.ts';
import { effectKey, effectShows, resolveEffect, wordLang } from '../rules/effects.ts';
import { drawOrder } from '../rules/layers.ts';
import { framePose } from '../rules/motion.ts';
import { elementFonts, elementsKey, motionKey, motionOf, wordFont } from '../render/captionDraw.ts';
import { Compositor, hides, movesByItself } from '../render/compositor.ts';
import { BRACKET_FONT, COMMON, NUMBERS, needFonts, quran, scriptOf, translationFont } from '../quran/quran.ts';
import { openInput, type Library, BUILT_IN } from './library.ts';

export interface ExportOptions { edge: 720 | 1080; rate: number; signal: AbortSignal; progress: (part: number, words: string) => void }
export interface Exported { blob: Blob; name: string; seconds: number; took: number }
const RATE = 48000, CHUNK = 0.5;
export const exportSupported = (): boolean => typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

/** The video's own frame rate when it is a usual one, else 30. */
export function defaultRate(doc: ProjectDocument): number {
  const r = doc.videoClips.map(c => findMedia(doc, c.mediaAssetId)).find(m => m?.kind === MediaKind.Video)?.frameRate ?? 0;
  return [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60].find(x => Math.abs(x - r) < 0.006 * x) ?? 30;
}
export const defaultEdge = (doc: ProjectDocument): 720 | 1080 => {
  if (doc.footage) return 1080;
  const m = doc.videoClips.map(c => findMedia(doc, c.mediaAssetId)).find(x => x && x.pixelWidth > 0);
  return m && Math.min(m.pixelWidth, m.pixelHeight) <= 720 ? 720 : 1080;
};
/** The language of the meanings under the words of this caption (Follow camera), null = none. */
function meaningsOf(doc: ProjectDocument, c: Caption, own?: string): string | null { const w = resolveEffect(doc, 'words', c); return w.raw('follow') === 'On' && w.raw('followWords') === 'On' ? wordLang(w.raw('followWordLang'), own) : null; }
export function fontsNeeded(doc: ProjectDocument): string[] {
  const out = elementFonts(doc), info = quran.translation(doc.captionLook.translationId), script = scriptOf(doc.captionScript);
  for (const c of [...doc.videoClips, ...doc.audioClips].flatMap(x => captionsOf(doc, x.id))) {
    out.push(...quran.fontsFor(c, script));
    if (resolveStyle(doc, c, 'arabic').raw('basmalaStyle') === 'Calligraphy') out.push(COMMON);
    if (resolveStyle(doc, c, 'arabic').raw('ayahSign') !== "Script's sign") out.push(NUMBERS);
    if (resolveStyle(doc, c, 'arabic').raw('ayahSign') === 'Brackets' || resolveStyle(doc, c, 'arabic').on('ayBrackets') || resolveStyle(doc, c, 'translation').raw('trNumber') === 'Brackets') out.push(BRACKET_FONT);
    const lang = meaningsOf(doc, c, info?.wbw);
    if (lang) out.push(wordFont(resolveStyle(doc, c, 'translation'), lang));
    if (info) { const s = resolveStyle(doc, c, 'translation'); out.push(translationFont(fontKey(s.raw('font'), info.font), s.on('bold'))); }
  }
  return [...new Set(out)];
}

/** The frames of one clip, asked for in order. */
class ClipFrames {
  readonly clip: TimelineClip;
  private input: Input | null = null;
  private track: InputVideoTrack | null = null;
  private it: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private turned: AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number }, void, unknown> | null = null;
  private cur: { source: TexImageSource; t: number; close: () => void } | null = null;
  private next: { source: TexImageSource; t: number; close: () => void } | null = null;
  private ended = false;
  size: [number, number] = [1, 1];
  constructor(clip: TimelineClip) { this.clip = clip; }
  async open(blob: Blob, name: string): Promise<void> {
    this.input = openInput(blob);
    this.track = await this.input.getPrimaryVideoTrack();
    if (!this.track || !(await this.track.canDecode())) throw new Error(`This browser can play "${name}" but not read its frames for export. Try Chrome or Edge.`);
    this.size = [await this.track.getDisplayWidth(), await this.track.getDisplayHeight()];
    const from = this.clip.sourceIn, to = this.clip.sourceOut + 0.1; // pictures before 0 were cut away (a trimmed video): no player shows them
    // A turned (phone) video is drawn upright first; the others go to the GPU as they are.
    if ((await this.track.getRotation()) !== 0) this.turned = new CanvasSink(this.track, { poolSize: 3 }).canvases(from, to) as NonNullable<typeof this.turned>;
    else this.it = new VideoSampleSink(this.track).samples(from, to);
  }
  private async pull(): Promise<ClipFrames['next']> {
    if (this.turned) { const r = await this.turned.next(); return r.done ? null : { source: r.value.canvas, t: r.value.timestamp, close() {} }; }
    const r = await this.it!.next();
    if (r.done) return null;
    const s = r.value, f = s.toVideoFrame();
    s.close();
    return { source: f, t: r.value.timestamp, close: () => f.close() };
  }
  /** The frame showing at a source time; fresh = another one than last time. */
  async at(t: number): Promise<{ source: TexImageSource | null; fresh: boolean }> {
    t += 1e-4;
    let fresh = false;
    for (;;) {
      if (!this.next && !this.ended) { this.next = await this.pull(); this.ended = !this.next; }
      if (!this.next || (this.cur && this.next.t > t)) break;
      this.cur?.close();
      this.cur = this.next;
      this.next = null;
      fresh = true;
    }
    return { source: this.cur?.source ?? null, fresh };
  }
  get now(): number { return this.cur?.t ?? -1; }
  close(): void { this.cur?.close(); this.next?.close(); void this.it?.return(); void this.turned?.return(); this.input?.dispose(); }
}

/** Which source frame (its time) is used at each moment: for the tests. */
export async function framesAt(clip: TimelineClip, blob: Blob, times: readonly number[]): Promise<number[]> {
  const f = new ClipFrames(clip), out: number[] = [];
  await f.open(blob, 'test');
  for (const t of times) { await f.at(t); out.push(f.now); }
  f.close();
  return out;
}

/** One clip's sound, read in order and brought to 48 kHz stereo. */
class ClipSound {
  private readonly clip: TimelineClip;
  private input: Input | null = null;
  private it: AsyncGenerator<{ buffer: AudioBuffer; timestamp: number }, void, unknown> | null = null;
  private buf: { l: Float32Array; r: Float32Array; from: number; rate: number }[] = [];
  private done = false;
  constructor(clip: TimelineClip) { this.clip = clip; }
  async open(blob: Blob, name: string): Promise<boolean> {
    this.input = openInput(blob);
    const track = await this.input.getPrimaryAudioTrack();
    if (!track) return false;
    if (!(await track.canDecode())) { // older Safari has no streaming sound decoder: its whole-file one, for files that fit in memory
      if (blob.size > 300e6) throw new Error(`"${name}" is too large for this browser to export with sound. Try Chrome or Edge.`);
      const b = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer()).catch(() => null);
      if (!b) throw new Error(`This browser can't read the sound of "${name}" for export. Try Chrome or Edge.`);
      this.buf.push({ l: b.getChannelData(0), r: b.getChannelData(Math.min(1, b.numberOfChannels - 1)), from: 0, rate: b.sampleRate });
      this.done = true;
      return true;
    }
    // Sound before 0 is the encoder's lead-in (115 ms in HE-AAC): no player plays it, 0 is where the media starts.
    this.it = new AudioBufferSink(track).buffers(this.clip.sourceIn - 0.05, this.clip.sourceOut + 0.05);
    return true;
  }
  async mix(out: Float32Array, at: number): Promise<void> { // out = left samples, then right; at = timeline seconds
    const c = this.clip, n = out.length / 2, a = Math.max(0, Math.round((c.timelineStart - at) * RATE)), b = Math.min(n, Math.round((clipEnd(c) - at) * RATE)), g = gain(c);
    if (a >= b) return;
    const src = (i: number) => c.sourceIn + (at + i / RATE - c.timelineStart), until = src(b);
    while (!this.done && (this.buf.length === 0 || this.buf.at(-1)!.from + this.buf.at(-1)!.l.length / this.buf.at(-1)!.rate < until + 0.01)) {
      const r = await this.it!.next();
      if (r.done) { this.done = true; break; }
      const x = r.value.buffer, l = x.getChannelData(0);
      this.buf.push({ l, r: x.numberOfChannels > 1 ? x.getChannelData(1) : l, from: r.value.timestamp, rate: x.sampleRate });
    }
    let k = 0;
    for (let i = a; i < b; i++) {
      const t = src(i);
      while (k + 1 < this.buf.length && this.buf[k + 1]!.from <= t) k++;
      const q = this.buf[k];
      if (!q) break;
      const p = (t - q.from) * q.rate, j = Math.floor(p), f = p - j;
      if (j < 0 || j >= q.l.length) continue;
      const nx = j + 1 < q.l.length ? null : this.buf[k + 1], l1 = nx ? nx.l[0]! : q.l[Math.min(j + 1, q.l.length - 1)]!, r1 = nx ? nx.r[0]! : q.r[Math.min(j + 1, q.r.length - 1)]!;
      out[i]! += (q.l[j]! + (l1 - q.l[j]!) * f) * g;
      out[n + i]! += (q.r[j]! + (r1 - q.r[j]!) * f) * g;
    }
    if (k > 0) this.buf.splice(0, k);
  }
  close(): void { void this.it?.return(); this.input?.dispose(); }
}

export async function exportVideo(live: ProjectDocument, lib: Library, o: ExportOptions): Promise<Exported> {
  const began = performance.now(), doc = clone(live), seconds = projectEnd(doc), [w, h] = videoSize(doc.metadata.aspectRatio, o.edge);
  const stop = () => { if (o.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); };
  if (seconds <= 0) throw new Error('Add a video, image or audio clip first.');
  const missing = [...doc.videoClips, ...doc.audioClips].find(c => !lib.has(c.mediaAssetId));
  if (missing) throw new Error('A clip on the timeline has lost its media file. Delete it, then export again.');
  const scenes = scenesOf(doc);
  if (scenes.length) o.progress(0, 'Loading the background clips');
  const stock = await allClips(doc, lib);
  stop();
  o.progress(0, 'Loading fonts');
  await Promise.all([quran.loadScript(scriptOf(doc.captionScript)), doc.captionLook.translationId ? quran.loadTranslation(doc.captionLook.translationId) : null, ...[...new Set([...doc.videoClips, ...doc.audioClips].flatMap(x => captionsOf(doc, x.id)).map(c => meaningsOf(doc, c, quran.translation(doc.captionLook.translationId)?.wbw)))].map(x => x && quran.loadWords(x))]);
  await Promise.all(doc.elements.filter(e => e.mediaAssetId.startsWith(BUILT_IN)).map(e => lib.builtIn(e.mediaAssetId)));
  await needFonts(fontsNeeded(doc)).catch(() => { throw new Error('A Quran font could not be downloaded. Check your internet connection and try again.'); });
  stop();

  const bitrate = Math.round((o.edge === 1080 ? 10e6 : 5.5e6) * (o.rate > 40 ? 1.5 : 1));
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'av1', 'vp9'], { width: w, height: h, bitrate });
  if (!codec) throw new Error(`This browser can't make a ${o.edge}p video. Try 720p, or Chrome or Edge.`);
  const canvas = new OffscreenCanvas(w, h), gpu = new Compositor(canvas, lib.still), target = new BufferTarget();
  gpu.fixed = true;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }), frames = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2, latencyMode: 'quality' });
  output.addVideoTrack(frames, { frameRate: o.rate });
  const sounds: ClipSound[] = [], videos = new Map<string, ClipFrames>();
  let started = false;
  try {
    for (const c of [...doc.videoClips, ...doc.audioClips]) {
      const m = findMedia(doc, c.mediaAssetId);
      if (!m || m.kind === MediaKind.Image || gain(c) === 0) continue;
      const s = new ClipSound(c);
      sounds.push(s);
      if (!(await s.open(lib.blob(m.id)!, m.fileName))) { s.close(); sounds.pop(); }
    }
    let voice: AudioSampleSource | null = null;
    if (sounds.length) {
      if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 }))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();
      output.addAudioTrack((voice = new AudioSampleSource({ codec: 'aac', bitrate: 192000 })));
    }
    await output.start();
    started = true;

    const spoken = new Map([...doc.videoClips, ...doc.audioClips].map(x => [x.id, { map: new ClipMap(x), caps: captionsOf(doc, x.id).filter(c => c.kind !== CapKind.Silence) }]));
    const b = doc.captionBackdrop, back = '#' + [b.colour.r, b.colour.g, b.colour.b].map(v => v.toString(16).padStart(2, '0')).join(''), total = Math.max(1, Math.round(seconds * o.rate)), moves = movesByItself(doc), hidden = drawOrder(doc, 0).video.some(o => hides(resolveEffect(doc, effectKey(o))) && (o.end ?? -1) < 0);
    const behind = b.kind === Backdrop.Image ? lib.still(b.mediaAssetId) : null;
    const loop = b.kind === Backdrop.Video ? findMedia(doc, b.mediaAssetId) : undefined;
    let sound = 0, last = '', serial = 0, told = 0;
    // Stock footage: the same drawing as in the preview, each scene read in order.
    const sheet = scenes.length ? new OffscreenCanvas(w, h).getContext('2d', { alpha: false })! : null;
    const blend = doc.videoClips.some(x => x.transition) ? new OffscreenCanvas(w, h).getContext('2d', { alpha: false })! : null;
    let melted = '';
    const shotOf = async (s: Shot | null): Promise<Layer | null> => {
      if (!s) return null;
      if (isStill(doc, s.clip)) { const p = lib.still(s.clip.slice(MINE.length)); return p && { source: p as CanvasImageSource, w: p.width, h: p.height, look: s.look }; }
      const key = 'scene' + s.id;
      let v = videos.get(key);
      if (!v) { const len = clipLength(doc, s.clip); v = new ClipFrames({ id: key, mediaAssetId: '', sourceIn: s.at, sourceOut: len, timelineStart: 0, layerIndex: 0, volume: 0, muted: true, transition: '', transitionLength: 0 }); videos.set(key, v); await v.open(stock.get(s.clip)!, 'a background clip'); }
      const r = await v.at(s.at);
      if (r.fresh) serial++;
      return r.source ? { source: r.source as CanvasImageSource, w: v.size[0], h: v.size[1], look: s.look } : null;
    };
    for (let i = 0; i < total; i++) {
      stop();
      const time = i / o.rate, c = videoAt(doc, time);
      let picture: TexImageSource | null = null, size: [number, number] = [1, 1];
      const from = async (key: string, use: TimelineClip, at: number) => {
        let v = videos.get(key);
        if (!v) { const m = findMedia(doc, use.mediaAssetId)!; v = new ClipFrames(use); videos.set(key, v); await v.open(lib.blob(m.id)!, m.fileName); }
        const r = await v.at(at);
        if (r.fresh) serial++;
        picture = r.source;
        size = v.size;
      };
      if (sheet) {
        const s = showing(doc, scenes, time), live = [s.now, s.under].map(x => x && 'scene' + x.id);
        for (const [key, v] of videos) if (key.startsWith('scene') && !live.includes(key)) { v.close(); videos.delete(key); }
        if (!hidden) {
          const under = await shotOf(s.under), over = await shotOf(s.now), at = [serial, s.mix, s.now?.id].join();
          if (at !== melted) { melted = at; serial++; melted = [serial, s.mix, s.now?.id].join(); paint(sheet, under, over, s.mix, s.change); }
          picture = sheet.canvas; size = [w, h];
        }
      } else if (hidden) { /* nothing of the video can be seen: it is not even read */ }
      else if (c) {
        for (const [key, v] of videos) if (key !== c.id && clipEnd(v.clip) <= time && key === v.clip.id) { v.close(); videos.delete(key); serial++; }
        const read = async (x: TimelineClip, at: number): Promise<Picture | null> => { // a little further than the clip goes: a transition may show it behind the next one
          const still = lib.still(x.mediaAssetId);
          if (still) { picture = still; size = [still.width, still.height]; } else await from(x.id, { ...x, sourceOut: x.sourceOut + LONGEST }, at);
          return picture && { source: picture as CanvasImageSource, w: size[0], h: size[1] };
        };
        const change = blend && mixAt(doc, time), before = change ? await read(change.before, change.at) : null, now = await read(c, sourceTime(c, time));
        if (blend && change && before) { mixWhole(blend, before, now, change.mix, { back, cover: b.cover, blur: b.blur }); serial++; picture = blend.canvas; size = [w, h]; }
      } else if (behind) { picture = behind; size = [behind.width, behind.height]; }
      else if (loop && lib.has(loop.id)) {
        const round = Math.floor(time / loop.durationSeconds), key = 'back' + round;
        for (const [k, v] of videos) if (k.startsWith('back') && k !== key) { v.close(); videos.delete(k); }
        await from(key, { id: key, mediaAssetId: loop.id, sourceIn: 0, sourceOut: loop.durationSeconds, timelineStart: 0, layerIndex: 0, volume: 0, muted: true, transition: '', transitionLength: 0 }, time - round * loop.durationSeconds);
      }
      const says = spoken.get(captionClipAt(doc, time)?.id ?? ''), caption = says ? activeAt(says.caps, says.map.toMedia(time)) : null, local = caption ? says!.map.toMedia(time) - caption.start : null;
      const pose = caption && gpu.layout?.caption === caption ? motionKey(motionOf(gpu.layout, local)) : i;
      const whole = says ? framePose(doc, says.caps, says.map.toMedia(time)) : null;
      const key = [c?.id, serial, whole ? JSON.stringify(whole) : '', caption?.id, caption ? pose : '', doc.elements.length ? elementsKey(doc, time) : '', moves ? i : '', doc.overlays.map(o => Number(o.enabled && effectShows(o, time))).join('')].join('|');
      if (key !== last) { gpu.render({ doc, time, picture, pictureSize: size, serial: picture ? serial * 1000 + (c && !sheet ? doc.videoClips.indexOf(c) : 999) : 0, back: sheet ? '#000000' : back, ...(sheet || picture === blend?.canvas ? {} : { cover: b.cover, blur: b.blur }), caption, local, pose: whole }); last = caption && pose === i ? '' : key; }
      if (gpu.lost) throw new Error('The graphics chip stopped. Close other tabs and try again.');
      await frames.add(time, 1 / o.rate);
      while (voice && sound < Math.min(seconds, time + 1)) { await mixed(voice, sounds, sound, Math.min(CHUNK, seconds - sound)); sound += CHUNK; }
      if (performance.now() - told > 100) { told = performance.now(); o.progress((i + 1) / total * 0.98, 'Exporting'); await new Promise(r => setTimeout(r)); }
    }
    while (voice && sound < seconds) { stop(); await mixed(voice, sounds, sound, Math.min(CHUNK, seconds - sound)); sound += CHUNK; }
    o.progress(0.99, 'Finishing');
    await output.finalize();
    if (!target.buffer?.byteLength) throw new Error('The browser made an empty file.');
    const name = doc.metadata.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Ayah Studio';
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), name: name + '.mp4', seconds, took: (performance.now() - began) / 1000 };
  } catch (e) {
    if (started) await output.cancel().catch(() => {});
    throw e;
  } finally {
    videos.forEach(v => v.close());
    sounds.forEach(s => s.close());
    gpu.dispose();
  }
}
async function mixed(to: AudioSampleSource, sounds: ClipSound[], at: number, length: number): Promise<void> {
  const n = Math.max(1, Math.round(length * RATE)), data = new Float32Array(n * 2);
  for (const s of sounds) await s.mix(data, at);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(-1, Math.min(1, data[i]!));
  const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: RATE, timestamp: at });
  await to.add(sample);
  sample.close();
}
