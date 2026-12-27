// Stock clips behind the text (web only): a row of clips without holes that covers the picture of the person's own video.
// By itself it follows the captions: every clip has a key (its ayah, `1:3#0`), and what the user did to a clip is kept
// under that key (`Footage.hand`). So a clip nobody touched goes on following its ayah, whatever was done to the others.
import { CapKind, MediaKind, clipEnd, clone, findMedia, newId, type ClipLook, type Footage, type Hand, type ProjectDocument } from '../model/document.ts';
import { clamp, projectEnd, ratioOf } from './timeline.ts';
import LIST from '../generated/footage.json' with { type: 'json' };

/** by, page = who filmed it and where it is from; tags = words to find it by. */
export interface Stock { id: string; set: string; s: number; by: string; page: string; tags: string }
export const STOCK: readonly Stock[] = LIST;
export const SETS: readonly string[] = [...new Set(STOCK.map(s => s.set))];
export const OWN = 'My clips', ALL = 'All';
/** A clip of the person's own: this and its media id. */
export const MINE = 'own:';
/** A clip on the timeline: this and its key. */
export const SCENE = 'scene:';
export const SECONDS = -1, NEVER = -2;
export const OFTEN: readonly { value: number; label: string }[] = [{ value: 1, label: 'Every ayah' }, { value: 2, label: '2 ayahs' }, { value: 3, label: '3 ayahs' }, { value: 0, label: 'Every caption' }, { value: SECONDS, label: 'Every few seconds' }, { value: NEVER, label: 'Only by hand' }];
/** How one clip changes into the next. */
export const CHANGES: readonly { value: string; label: string }[] = [{ value: '', label: 'Hard cut' }, { value: 'melt', label: 'Melt' }, { value: 'black', label: 'Through black' }, { value: 'flash', label: 'Flash' }, { value: 'slide', label: 'Slide' }, { value: 'up', label: 'Slide up' }, { value: 'zoom', label: 'Zoom' }, { value: 'wipe', label: 'Wipe' }];
export const USUAL: Readonly<Required<ClipLook>> = { from: 0, speed: 1, zoom: 1, x: 0, y: 0, dark: 0, bright: 0, contrast: 0, colour: 0, warm: 0, change: 'melt', length: 0.7 };
export const LEAST = 0.3;
const ALONE = 8, AGAIN = 0.7;

export interface Scene { key: string; start: number; end: number; clip: string }
export const newFootage = (set = SETS[0] ?? OWN, made?: string, look: ClipLook = {}): Footage => ({ set, every: 1, seconds: 6, seed: 0, look: { ...look }, hand: {}, own: [], ...(made ? { made } : {}) });
export const clipsOf = (doc: ProjectDocument, set: string): string[] => (set === OWN ? (doc.footage?.own ?? []).map(id => MINE + id) : STOCK.filter(s => set === ALL || s.set === set).map(s => s.id));
const media = (doc: ProjectDocument, id: string) => (id.startsWith(MINE) ? findMedia(doc, id.slice(MINE.length)) : undefined);
/** The person's own photo: it stands still. */
export const isStill = (doc: ProjectDocument, id: string): boolean => media(doc, id)?.kind === MediaKind.Image;
export const clipLength = (doc: ProjectDocument, id: string): number => (isStill(doc, id) ? Infinity : (id.startsWith(MINE) ? media(doc, id)?.durationSeconds : STOCK.find(s => s.id === id)?.s) || 10);
/** Which copy of a clip fits the canvas: wide for 16:9 and 1:1, tall for 4:5 and 9:16. */
export const shapeOf = (doc: ProjectDocument): 'wide' | 'tall' => (ratioOf(doc.metadata.aspectRatio) >= 1 ? 'wide' : 'tall');
export const clipSize = (doc: ProjectDocument, id: string): [number, number] => { const m = media(doc, id); return m ? [m.pixelWidth || 16, m.pixelHeight || 9] : shapeOf(doc) === 'wide' ? [1920, 1080] : [1080, 1920]; };
export const clipName = (doc: ProjectDocument, id: string): string => (id.startsWith(MINE) ? media(doc, id)?.fileName ?? OWN : STOCK.find(s => s.id === id)?.set ?? 'Clip');
/** Stock clips with all of these words. */
export function findStock(words: string, set = ALL): string[] {
  const w = words.toLowerCase().split(/[\s,]+/).filter(Boolean);
  return STOCK.filter(s => (set === ALL || s.set === set) && w.every(x => `${s.set} ${s.tags}`.toLowerCase().includes(x))).map(s => s.id);
}

// ---------------------------------------------------------------- by itself
/** When something new begins, in project time; the first one starts the video. */
function marks(doc: ProjectDocument, every: number): { key: string; at: number }[] {
  const said = [...doc.videoClips, ...doc.audioClips].flatMap(c => doc.manualCaptions.filter(k => k.mediaId === c.id && k.kind !== CapKind.Silence && k.end > c.sourceIn && k.start < c.sourceOut)
    .map(k => ({ k, at: Math.max(c.timelineStart, c.timelineStart + k.start - c.sourceIn) }))).sort((a, b) => a.at - b.at);
  const out: { key: string; at: number }[] = [], times = new Map<string, number>();
  let before = '', count = 0;
  for (const { k, at } of said) {
    const ayah = k.kind === CapKind.Words ? `${k.surah}:${k.ayah}` : k.phraseKey, fresh = every === 0 || ayah !== before;
    if (!fresh) continue;
    before = ayah;
    if (every > 1 && count++ % every) continue;
    const name = every === 0 ? 'c' + k.id : ayah, n = times.get(name) ?? 0;
    times.set(name, n + 1);
    if (!out.length || at - out.at(-1)!.at >= LEAST) out.push({ key: `${name}#${n}`, at });
  }
  if (out[0]) out[0].at = 0;
  return out;
}
/** The clips in the order they come. */
function order(list: string[], seed: number): string[] {
  if (!seed) return list;
  const out = [...list];
  let r = seed;
  for (let i = out.length - 1; i > 0; i--) { r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff; const j = (r >> 8) % (i + 1); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}
/** As it is before the user touches anything: when each clip starts, and which one it is. */
function alone(doc: ProjectDocument, end: number): { key: string; at: number; clip: string }[] {
  const f = doc.footage!, list = order(clipsOf(doc, f.set), f.seed || (f.set === ALL ? 1 : 0)), steady = f.every < 0;
  const steps = (by: number, name: string) => Array.from({ length: Math.max(1, Math.ceil(end / by - 0.2)) }, (_, i) => ({ key: name + i, at: i * by }));
  let said = f.every === NEVER ? [{ key: 's#0', at: 0 }] : f.every === SECONDS ? steps(Math.max(1, f.seconds), 'e') : marks(doc, f.every);
  if (!said.length) said = steps(ALONE, 't'); // no captions yet
  const out: { key: string; at: number; clip: string }[] = [];
  said.forEach((m, i) => {
    const to = Math.min(end, said[i + 1]?.at ?? end);
    for (let at = m.at, part = 0; to - at > 1e-3; part++) { // longer than its clip: the next clip takes over
      const clip = list[out.length % Math.max(1, list.length)] ?? '', has = steady || !clip ? Infinity : clipLength(doc, clip), rest = to - at;
      out.push({ key: m.key + (part ? '.' + part : ''), at, clip });
      at += rest <= has ? rest : rest > has * 2 ? has : rest / 2;
    }
  });
  return out;
}
export function scenesOf(doc: ProjectDocument): Scene[] {
  const f = doc.footage, end = f ? projectEnd(doc) : 0;
  if (!f || end <= 0) return [];
  const all = [...alone(doc, end).map(s => ({ ...s, hard: false })), ...Object.entries(f.hand).filter(([k]) => k.startsWith('x')).map(([key, h]) => ({ key, at: h.at ?? 0, clip: h.clip ?? '', hard: true }))].flatMap(s => {
    const h = f.hand[s.key];
    return h?.gone ? [] : [{ key: s.key, at: h?.at ?? s.at, clip: h?.clip ?? s.clip, hard: s.hard || h?.at !== undefined }];
  }).filter(s => s.clip && s.at < end - 0.05).sort((a, b) => a.at - b.at || Number(a.hard) - Number(b.hard));
  const out: typeof all = [];
  for (const s of all) { // too close together: the one set by hand stays
    const last = out.at(-1);
    if (!last || s.at - last.at >= LEAST - 1e-6) out.push(s); else if (s.hard && !last.hard) out[out.length - 1] = out.length === 1 ? { ...s, at: 0 } : s;
  }
  return out.map((s, i) => ({ key: s.key, start: i ? s.at : 0, end: out[i + 1]?.at ?? end, clip: s.clip }));
}
export const sceneAt = (list: readonly Scene[], t: number): number => { const i = list.findIndex(s => t < s.end); return i < 0 ? list.length - 1 : i; };
/** How a clip looks: its own settings, else those of all clips, else the usual ones. */
export const lookOf = (doc: ProjectDocument, key: string): Required<ClipLook> => ({ ...USUAL, ...doc.footage?.look, from: 0, ...doc.footage?.hand[key]?.look });

// ---------------------------------------------------------------- what shows
/** at = seconds in the clip; id = this run of it (a clip that is too short begins again, melting into itself). */
export interface Shot { id: string; clip: string; at: number; look: Required<ClipLook> }
export interface Showing { now: Shot | null; under: Shot | null; /** How far the change is, 0..1. */ mix: number; change: string }
/** The run of a scene at t, and the one before while it begins again. */
function run(doc: ProjectDocument, s: Scene, t: number): { shot: Shot; under: Shot | null; mix: number; left: number } {
  const look = lookOf(doc, s.key), len = clipLength(doc, s.clip), from = len === Infinity ? 0 : clamp(look.from, 0, Math.max(0, len - 1)), has = Math.max(0.2, len - from), melt = Math.min(AGAIN, has / 4), round = has - melt, gone = Math.max(0, t - s.start) * look.speed;
  if (len === Infinity) return { shot: { id: s.key + '/0', clip: s.clip, at: 0, look }, under: null, mix: 1, left: Infinity };
  const n = Math.floor(gone / round), at = gone - n * round, shot = (i: number, x: number): Shot => ({ id: `${s.key}/${i}`, clip: s.clip, at: from + Math.min(x, has - 0.04), look });
  return { shot: shot(n, at), under: n && at < melt ? shot(n - 1, at + round) : null, mix: Math.min(1, at / melt), left: (round - at) / look.speed };
}
export function showing(doc: ProjectDocument, list: readonly Scene[], t: number): Showing {
  const i = sceneAt(list, t), s = list[i], before = list[i - 1];
  if (!s) return { now: null, under: null, mix: 1, change: '' };
  const r = run(doc, s, t), k = r.shot.look, long = Math.min(k.length, (s.end - s.start) * 0.8);
  if (before && k.change && t - s.start < long) return { now: r.shot, under: run(doc, before, t).shot, mix: Math.max(0, (t - s.start) / long), change: k.change };
  return { now: r.shot, under: r.under, mix: r.mix, change: 'melt' };
}
/** What is needed within the next `soon` seconds, so that it is ready before its turn. */
export function coming(doc: ProjectDocument, list: readonly Scene[], t: number, soon = 5): Shot[] {
  const i = sceneAt(list, t), s = list[i], next = list[i + 1], out: Shot[] = [];
  if (!s) return out;
  const r = run(doc, s, t);
  if (r.left < soon && t + r.left < s.end) out.push(run(doc, s, t + r.left + 1e-6).shot);
  if (next && next.start - t < soon) out.push(run(doc, next, next.start).shot);
  return out;
}
/** Where the picture of a clip lies on a canvas; room = how far it reaches past each side. */
export function lie(w: number, h: number, W: number, H: number, look: Pick<Required<ClipLook>, 'zoom' | 'x' | 'y'>): { x: number; y: number; w: number; h: number; room: [number, number] } {
  const k = Math.max(W / w, H / h) * Math.max(1, look.zoom), a = w * k, b = h * k, rx = (a - W) / 2, ry = (b - H) / 2;
  return { x: -rx + look.x * rx, y: -ry + look.y * ry, w: a, h: b, room: [rx, ry] };
}

// ---------------------------------------------------------------- by hand
const handOf = (doc: ProjectDocument, key: string): Hand => (doc.footage!.hand[key] ??= {});
const spot = (doc: ProjectDocument, key: string): { list: Scene[]; i: number; s: Scene | undefined } => { const list = scenesOf(doc), i = list.findIndex(s => s.key === key); return { list, i, s: list[i] }; };
/** Does any clip start at a time of its own, or was one added or taken away? */
export const timedByHand = (doc: ProjectDocument): boolean => Object.entries(doc.footage?.hand ?? {}).some(([k, h]) => k.startsWith('x') || h.gone || h.at !== undefined);
/** Another moment for the change into this clip. */
export function moveCut(doc: ProjectDocument, key: string, t: number): void {
  const { list, i } = spot(doc, key);
  if (i > 0) handOf(doc, key).at = clamp(t, list[i - 1]!.start + LEAST, Math.max(list[i - 1]!.start + LEAST, list[i]!.end - LEAST));
}
/** Cut in two at t: the second part goes on where the first one stops. Its key, null = too close to a change. */
export function splitAt(doc: ProjectDocument, t: number): string | null {
  const list = scenesOf(doc), s = list[sceneAt(list, t)];
  if (!s || t - s.start < LEAST || s.end - t < LEAST) return null;
  const key = 'x' + newId().slice(0, 8), at = isStill(doc, s.clip) ? 0 : run(doc, s, t).shot.at;
  doc.footage!.hand[key] = { at: t, clip: s.clip, look: { ...clone(doc.footage!.hand[s.key]?.look ?? {}), from: at, change: '' } };
  return key;
}
/** The same clip once more right after it; the two share its time. */
export function duplicate(doc: ProjectDocument, key: string): string | null {
  const { s } = spot(doc, key);
  if (!s || s.end - s.start < LEAST * 2) return null;
  const own = doc.footage!.hand[key]?.look, id = 'x' + newId().slice(0, 8);
  doc.footage!.hand[id] = { at: (s.start + s.end) / 2, clip: s.clip, ...(own ? { look: clone(own) } : {}) };
  return id;
}
/** The clip goes, the one before it (or, at the start, the next one) takes its time. The last one takes all of it away. */
export function removeScene(doc: ProjectDocument, key: string): void {
  const f = doc.footage, { list, i } = spot(doc, key);
  if (!f || i < 0) return;
  if (list.length === 1) { doc.footage = null; return; }
  if (key.startsWith('x')) delete f.hand[key]; else f.hand[key] = { gone: true };
}
/** The clips change places; the moments of the changes stay on their ayahs. */
export function reorder(doc: ProjectDocument, key: string, to: number): string | null {
  const { list, i } = spot(doc, key), f = doc.footage;
  if (!f || i < 0 || to === i || !list[to]) return null;
  const what = list.map(s => ({ clip: s.clip, look: f.hand[s.key]?.look, locked: f.hand[s.key]?.locked }));
  what.splice(to, 0, what.splice(i, 1)[0]!);
  for (let n = Math.min(i, to); n <= Math.max(i, to); n++) { const h = handOf(doc, list[n]!.key), w = what[n]!; h.clip = w.clip; if (w.look) h.look = w.look; else delete h.look; if (w.locked) h.locked = true; else delete h.locked; }
  return list[to].key;
}
const put = (h: Hand, clip: string | null): void => { if (clip) h.clip = clip; else delete h.clip; if (h.look) { delete h.look.from; delete h.look.x; delete h.look.y; } };
export function replaceClip(doc: ProjectDocument, key: string, clip: string): void { if (spot(doc, key).s) put(handOf(doc, key), clip); }
/** Locked: another group or a shuffle leaves it alone. */
export function lock(doc: ProjectDocument, key: string, on: boolean): void {
  const { s } = spot(doc, key);
  if (!s) return;
  const h = handOf(doc, key);
  if (on) { h.locked = true; h.clip = s.clip; } else delete h.locked;
}
/** Every clip that is not locked comes anew from the group. */
function deal(doc: ProjectDocument): void {
  const f = doc.footage!, list = order(clipsOf(doc, f.set), f.seed);
  let n = f.seed;
  for (const [k, h] of Object.entries(f.hand)) if (!h.locked && !h.gone) put(h, k.startsWith('x') ? list[(n += 3) % list.length] ?? h.clip ?? null : null);
  for (let i = 1, all = scenesOf(doc); i < all.length; i++) if (all[i]!.clip === all[i - 1]!.clip && list.length > 2) { // never the same twice in a row
    const s = [all[i]!, all[i - 1]!].find(x => !f.hand[x.key]?.locked), clip = s && list.find(c => c !== all[i - 2]?.clip && c !== all[i - 1]!.clip && c !== all[i + 1]?.clip);
    if (s && clip) { handOf(doc, s.key).clip = clip; all = scenesOf(doc); }
  }
}
export function chooseSet(doc: ProjectDocument, set: string): void { if (doc.footage && clipsOf(doc, set).length) { doc.footage.set = set; deal(doc); } }
export function shuffle(doc: ProjectDocument): void { if (doc.footage) { doc.footage.seed = (doc.footage.seed % 9973) + 1; deal(doc); } }
/** How often it changes. The changes follow it again; clips and looks stay, locked clips keep their time too. */
export function rhythm(doc: ProjectDocument, every: number, seconds = doc.footage?.seconds ?? 6): void {
  const f = doc.footage;
  if (!f) return;
  const kept = scenesOf(doc).filter(s => f.hand[s.key]?.locked).map(s => ({ s, h: f.hand[s.key]! })), hand: Record<string, Hand> = {};
  for (const [k, { clip, look }] of Object.entries(f.hand)) if (!k.startsWith('x') && (clip || look) && !f.hand[k]!.locked) hand[k] = { ...(clip ? { clip } : {}), ...(look ? { look } : {}) };
  Object.assign(f, { every, seconds, hand });
  const now = new Map(alone(doc, projectEnd(doc)).map(s => [s.key, s.at]));
  for (const { s, h } of kept) if (now.get(s.key) === s.start) hand[s.key] = { ...h }; else hand[s.key.startsWith('x') ? s.key : 'x' + newId().slice(0, 8)] = { ...h, at: s.start, clip: s.clip };
}
/** One setting: for this clip, or (null) for all of them. */
export function setLook(doc: ProjectDocument, key: string | null, change: ClipLook): void {
  const f = doc.footage;
  if (!f) return;
  if (key) { const h = handOf(doc, key); h.look = { ...h.look, ...change }; return; }
  Object.assign(f.look, change);
  for (const h of Object.values(f.hand)) if (h.look) for (const k of Object.keys(change) as (keyof ClipLook)[]) delete h.look[k];
}
/** The first clip chosen from the library when there is none yet: it covers the video. */
export function begin(doc: ProjectDocument, clip: string): string { doc.footage = { ...newFootage(STOCK.find(s => s.id === clip)?.set ?? ALL), every: NEVER, hand: { 's#0': { clip } }, own: doc.footage?.own ?? [] }; return 's#0'; }
