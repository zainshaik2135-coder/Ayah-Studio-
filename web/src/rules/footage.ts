// Stock footage behind the text (web only): it covers the picture of the person's own clips and changes with every ayah.
// By itself it follows the captions; once a change was moved by hand, all of them stay where they are (`cuts`).
import { CapKind, clipEnd, type Footage, type ProjectDocument } from '../model/document.ts';
import { clamp, projectEnd, ratioOf } from './timeline.ts';
import LIST from '../generated/footage.json' with { type: 'json' };

/** by, page = who filmed it and where it is from. */
export interface Stock { id: string; set: string; s: number; by: string; page: string }
export const STOCK: readonly Stock[] = LIST;
export const SETS: readonly string[] = [...new Set(STOCK.map(s => s.set))];
export const OWN = 'My clips';
/** A clip of the person's own: this and its media id. */
export const MINE = 'own:';
export const SCENE = 'scene:';
/** How often it changes: ayahs a clip stays, 0 = with every caption. */
export const OFTEN: readonly { value: number; label: string }[] = [{ value: 1, label: 'Every ayah' }, { value: 2, label: '2 ayahs' }, { value: 3, label: '3 ayahs' }, { value: 0, label: 'Every caption' }];
/** Seconds one clip melts into the next. */
export const MELT = 0.7;
const LEAST = 0.3, ALONE = 8;

export interface Scene { key: string; start: number; end: number; clip: string }
export const newFootage = (set = SETS[0] ?? OWN, made?: string): Footage => ({ set, every: 1, soft: true, picks: {}, cuts: null, own: [], ...(made ? { made } : {}) });
export const clipsOf = (doc: ProjectDocument, set: string): string[] => (set === OWN ? (doc.footage?.own ?? []).map(id => MINE + id) : STOCK.filter(s => s.set === set).map(s => s.id));
export const clipLength = (doc: ProjectDocument, id: string): number => (id.startsWith(MINE) ? doc.media.find(m => m.id === id.slice(MINE.length))?.durationSeconds : STOCK.find(s => s.id === id)?.s) || 10;
/** Which copy of a clip fits the canvas: wide for 16:9 and 1:1, tall for 4:5 and 9:16. */
export const shapeOf = (doc: ProjectDocument): 'wide' | 'tall' => (ratioOf(doc.metadata.aspectRatio) >= 1 ? 'wide' : 'tall');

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
export function scenesOf(doc: ProjectDocument): Scene[] {
  const f = doc.footage, end = f ? projectEnd(doc) : 0;
  if (!f || end <= 0) return [];
  if (f.cuts) return f.cuts.map((c, i) => ({ key: String(i), start: i ? c.at : 0, end: Math.min(end, f.cuts![i + 1]?.at ?? end), clip: c.clip })).filter(s => s.end - s.start > 1e-3);
  const list = clipsOf(doc, f.set), out: Scene[] = [];
  if (!list.length) return [];
  let said = marks(doc, f.every);
  if (!said.length) said = Array.from({ length: Math.max(1, Math.round(end / ALONE)) }, (_, i) => ({ key: 't' + i, at: i * ALONE })); // no captions yet
  let n = 0;
  said.forEach((m, i) => {
    const to = Math.min(end, said[i + 1]?.at ?? end);
    for (let at = m.at, part = 0; to - at > 1e-3; part++) { // longer than its clip: the next clip takes over
      const key = m.key + (part ? '.' + part : ''), clip = f.picks[key] ?? list[n % list.length]!, has = clipLength(doc, clip), rest = to - at, take = rest <= has ? rest : rest > has * 2 ? has : rest / 2;
      out.push({ key, start: at, end: at + take, clip });
      at += take;
      n++;
    }
  });
  return out;
}
export const sceneAt = (list: readonly Scene[], t: number): number => { const i = list.findIndex(s => t < s.end); return i < 0 ? list.length - 1 : i; };
/** What shows at t: this scene and, while it melts, the one before. at = seconds in the clip. A clip that is too short begins again. */
export function showing(doc: ProjectDocument, list: readonly Scene[], t: number): { now: Shot | null; under: Shot | null; mix: number } {
  const i = sceneAt(list, t), s = list[i], before = list[i - 1];
  if (!s) return { now: null, under: null, mix: 1 };
  const shot = (x: Scene, n: number): Shot => { const len = clipLength(doc, x.clip), gone = Math.max(0, t - x.start); return { scene: n, clip: x.clip, at: x === s ? gone % len : Math.min(gone, len - 0.05) % len, round: x === s ? Math.floor(gone / len) : 0 }; };
  const melt = Math.min(MELT, (s.end - s.start) / 2), mix = before && doc.footage?.soft && t - s.start < melt ? Math.max(0, (t - s.start) / melt) : 1;
  return { now: shot(s, i), under: mix < 1 ? shot(before!, i - 1) : null, mix: mix * mix * (3 - 2 * mix) };
}
export interface Shot { scene: number; clip: string; at: number; round: number }

// ---------------------------------------------------------------- by hand
const fix = (doc: ProjectDocument): NonNullable<Footage['cuts']> => (doc.footage!.cuts ??= scenesOf({ ...doc, footage: { ...doc.footage!, cuts: null } }).map(s => ({ at: s.start, clip: s.clip })));
/** Another moment for the change into scene i. */
export function moveCut(doc: ProjectDocument, i: number, t: number): void {
  if (!doc.footage || i < 1) return;
  const c = fix(doc);
  if (c[i]) c[i].at = clamp(t, c[i - 1]!.at + LEAST, Math.max(c[i - 1]!.at + LEAST, (c[i + 1]?.at ?? projectEnd(doc)) - LEAST));
}
/** A change at t. -1 = too close to another one. */
export function addCut(doc: ProjectDocument, t: number): number {
  const list = scenesOf(doc), i = sceneAt(list, t), s = list[i];
  if (!s || t - s.start < LEAST || s.end - t < LEAST) return -1;
  const all = clipsOf(doc, doc.footage!.set), c = fix(doc), near = [s.clip, list[i + 1]?.clip], next = all.find((x, n) => n > all.indexOf(s.clip) && !near.includes(x)) ?? all.find(x => !near.includes(x)) ?? s.clip;
  c.splice(i + 1, 0, { at: t, clip: next });
  return i + 1;
}
/** The scene goes, the one before it (or, at the start, the next one) takes its time. */
export function removeCut(doc: ProjectDocument, i: number): void {
  const c = doc.footage ? fix(doc) : [];
  if (c.length < 2 || !c[i]) return;
  c.splice(i, 1);
  c[0]!.at = 0;
}
export function swapClip(doc: ProjectDocument, i: number, clip: string): void {
  const f = doc.footage, s = scenesOf(doc)[i];
  if (!f || !s) return;
  if (f.cuts) f.cuts[i]!.clip = clip; else f.picks[s.key] = clip;
}
/** Another set: every scene gets a clip of it, the changes stay where they are. */
export function chooseSet(doc: ProjectDocument, set: string): void {
  const f = doc.footage;
  if (!f) return;
  f.set = set;
  f.picks = {};
  const list = clipsOf(doc, set);
  if (f.cuts && list.length) f.cuts.forEach((c, i) => { c.clip = list[i % list.length]!; });
}
/** Changes with the ayahs again. */
export function followAyahs(doc: ProjectDocument): void { if (doc.footage) doc.footage.cuts = null; }
