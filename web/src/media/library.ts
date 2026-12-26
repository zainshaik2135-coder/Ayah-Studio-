// A project's media files: import (copy, look inside, never guess), object URLs, still pictures, first frames, waveforms.
import { fonts } from '../quran/quran.ts';
import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input } from 'mediabunny';
import { MediaKind, newId, type MediaAsset, type ProjectDocument } from '../model/document.ts';
import { mediaKey, store } from './store.ts';

export const PEAKS_PER_SECOND = 100;
export class ImportError extends Error { readonly title: string; constructor(title: string, message: string) { super(message); this.title = title; } }
export const openInput = (blob: Blob): Input => new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
type Picture = ImageBitmap;

const fmt = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Does this browser's own player play it, and how long is it? */
function playable(blob: Blob, video: boolean): Promise<{ seconds: number; w: number; h: number } | null> {
  return new Promise(ok => {
    const el = document.createElement(video ? 'video' : 'audio'), url = URL.createObjectURL(blob);
    const end = (r: { seconds: number; w: number; h: number } | null) => { clearTimeout(timer); el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); ok(r); };
    const timer = setTimeout(() => end(null), 15000);
    el.preload = 'metadata';
    el.muted = true;
    el.onerror = () => end(null);
    el.onloadedmetadata = () => end({ seconds: el.duration, w: el instanceof HTMLVideoElement ? el.videoWidth : 0, h: el instanceof HTMLVideoElement ? el.videoHeight : 0 });
    el.src = url;
  });
}

export async function probe(file: File): Promise<Omit<MediaAsset, 'id'>> {
  const base = { fileName: file.name, playbackFileName: '', fileSizeBytes: file.size, pixelWidth: 0, pixelHeight: 0 };
  if (!file.size) throw new ImportError('Empty file', `"${file.name}" has nothing in it.`);
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name)) {
    try {
      const b = await createImageBitmap(file), size = { pixelWidth: b.width, pixelHeight: b.height };
      b.close();
      return { ...base, ...size, kind: MediaKind.Image, durationSeconds: 0 };
    } catch { throw new ImportError("Can't open this image", `"${file.name}" could not be read. Try a JPG or PNG.`); }
  }
  let seconds = 0, w = 0, h = 0, rate = 0, video = file.type.startsWith('video/'), known = false, codec = '';
  const input = openInput(file);
  try {
    const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
    known = !!(v || a);
    if (known) video = !!v;
    seconds = await input.computeDuration();
    if (v) {
      [w, h] = await Promise.all([v.getDisplayWidth(), v.getDisplayHeight()]);
      rate = (await v.computePacketStats(90)).averagePacketRate;
      codec = String(await v.getCodec() ?? '');
    }
  } catch { /* unknown container: the browser's player may still know it */ } finally { input.dispose(); }
  const p = await playable(file, video);
  if (!p) {
    const why = /hevc/i.test(codec) ? ' It is an HEVC (H.265) video: on iPhone, choose "Most compatible" in Settings > Camera > Formats, or convert it to H.264.' : ' Try an MP4 (H.264) video, or MP3 / M4A audio.';
    throw new ImportError("This browser can't play this file", `"${file.name}" was not added.${why}`);
  }
  if (video && !p.w) video = false; // a video file with only sound
  if (!(seconds > 0)) seconds = p.seconds;
  if (!(seconds > 0) || !Number.isFinite(seconds)) throw new ImportError("Can't read this file", `The length of "${file.name}" could not be found.`);
  return { ...base, kind: video ? MediaKind.Video : MediaKind.Audio, durationSeconds: seconds, pixelWidth: video ? w || p.w : 0, pixelHeight: video ? h || p.h : 0, ...(rate > 0 ? { frameRate: rate } : {}) };
}

export const BUILT_IN = 'builtin:';
export class Library {
  readonly project: string;
  /** Called when a picture, a first frame or a waveform arrives. */
  onchange: () => void = () => {};
  private readonly blobs = new Map<string, Blob>();
  private readonly urls = new Map<string, string>();
  private readonly stills = new Map<string, Picture | null>();
  private readonly frames = new Map<string, Picture | null>();
  private readonly waves = new Map<string, Float32Array | null>();
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(project: string) { this.project = project; }

  async open(doc: ProjectDocument): Promise<void> {
    await Promise.all(doc.media.map(async m => { const b = await store.media(this.project, m.id); if (b) await this.adopt(m, b); }));
  }
  private async adopt(m: MediaAsset, blob: Blob): Promise<void> {
    this.blobs.set(m.id, blob);
    if (m.kind === MediaKind.Image) this.stills.set(m.id, await createImageBitmap(blob).catch(() => null));
  }
  async add(file: File): Promise<MediaAsset> {
    const asset: MediaAsset = { id: newId(), ...(await probe(file)) };
    await store.putMedia(this.project, asset.id, file);
    await this.adopt(asset, file);
    return asset;
  }
  has(id: string): boolean { return this.blobs.has(id); }
  blob(id: string): Blob | null { return this.blobs.get(id) ?? null; }
  url(id: string): string | null {
    const b = this.blobs.get(id);
    if (!b) return null;
    let u = this.urls.get(id);
    if (!u) this.urls.set(id, (u = URL.createObjectURL(b)));
    return u;
  }
  still = (id: string): Picture | null => { if (id.startsWith(BUILT_IN) && !this.stills.has(id)) void this.builtIn(id); return this.stills.get(id) ?? null; };
  private readonly coming = new Map<string, Promise<void>>();
  /** A picture that comes with the app (the template's flower). */
  builtIn(id: string): Promise<void> {
    let p = this.coming.get(id);
    if (!p) this.coming.set(id, (p = fetch(`templates/${id.slice(BUILT_IN.length)}.webp`).then(r => { if (!r.ok) throw new Error('A picture of the template could not be loaded.'); return r.blob(); }).then(createImageBitmap)
      .then(b => { if (this.closed) { b.close(); return; } this.stills.set(id, b); fonts.version++; this.onchange(); }).catch(e => { this.coming.delete(id); throw e; })));
    p.catch(() => {});
    return p;
  }

  // One heavy job at a time, so the preview stays smooth.
  private later<T>(job: () => Promise<T>): Promise<T | null> {
    const p = this.queue.then(() => (this.closed ? null : job())).catch(e => { console.warn('[media]', fmt(e)); return null; });
    this.queue = p;
    return p;
  }
  /** The frame at a clip's start, for the timeline (null = not there yet, or none). */
  frame(m: MediaAsset, at: number): Picture | null {
    if (m.kind === MediaKind.Image) return this.still(m.id);
    const key = m.id + '@' + at.toFixed(1), got = this.frames.get(key), blob = this.blob(m.id);
    if (got !== undefined || !blob || m.kind !== MediaKind.Video) return got ?? null;
    this.frames.set(key, null);
    void this.later(async () => {
      const input = openInput(blob);
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode())) return;
        const c = await new CanvasSink(track, { height: 112 }).getCanvas(Math.max(0, at, await track.getFirstTimestamp()));
        if (c) { this.frames.set(key, await createImageBitmap(c.canvas as HTMLCanvasElement)); this.onchange(); }
      } finally { input.dispose(); }
    });
    return null;
  }
  /** Loudest sample of every 10 ms; null while it is worked out or when there is no sound. */
  peaks(m: MediaAsset): Float32Array | null {
    const got = this.waves.get(m.id), blob = this.blob(m.id);
    if (got !== undefined || !blob || m.kind === MediaKind.Image) return got ?? null;
    this.waves.set(m.id, null);
    void this.later(async () => {
      const key = mediaKey(this.project, m.id) + '~2'; // ~2: without the encoder's lead-in; older ones are made anew
      let v = await store.peaks(key).catch(() => undefined);
      if (!v) { v = (await readPeaks(blob, m.durationSeconds, () => this.closed)) ?? undefined; if (v) void store.putPeaks(key, v).catch(() => {}); }
      if (v) { this.waves.set(m.id, v); this.onchange(); }
    });
    return null;
  }
  close(): void {
    this.closed = true;
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    for (const map of [this.stills, this.frames]) { for (const p of map.values()) p?.close(); map.clear(); }
  }
}

async function readPeaks(blob: Blob, seconds: number, stop: () => boolean): Promise<Float32Array | null> {
  const out = new Float32Array(Math.ceil(seconds * PEAKS_PER_SECOND) + 1);
  const put = (data: Float32Array, rate: number, from: number) => {
    const per = rate / PEAKS_PER_SECOND, at = from * PEAKS_PER_SECOND;
    for (let i = 0; i < data.length; i += 2) { const k = Math.floor(at + i / per), v = Math.abs(data[i]!); if (k >= 0 && k < out.length && v > out[k]!) out[k] = v; }
  };
  const input = openInput(blob);
  try {
    const track = await input.getPrimaryAudioTrack();
    if (track && (await track.canDecode())) {
      let rest = performance.now();
      for await (const b of new AudioBufferSink(track).buffers()) {
        if (stop()) return null;
        put(b.buffer.getChannelData(0), b.buffer.sampleRate, b.timestamp); // before 0 = the encoder's lead-in, never played
        if (performance.now() - rest > 12) { await new Promise(r => setTimeout(r)); rest = performance.now(); }
      }
      return out;
    }
    if (!track) return null;
  } catch (e) { console.warn('[media] waveform', fmt(e)); } finally { input.dispose(); }
  if (blob.size > 60e6) return null; // the browser's own decoder needs the whole file in memory
  const ctx = new OfflineAudioContext(1, 1, 22050), b = await ctx.decodeAudioData(await blob.arrayBuffer());
  put(b.getChannelData(0), b.sampleRate, 0);
  return out;
}
