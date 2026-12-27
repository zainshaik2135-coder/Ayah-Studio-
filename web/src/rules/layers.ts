// The layers of the texts, logos and effects: rows on the timeline, row 0 = the top one = in front. The same rules as the
// app's SubLayers: free in time and across rows, nothing snaps, a drop on something else opens a new row there (behind it when pulled down, in front when pulled up).
import type { OverlayEffect, ProjectDocument, ProjectElement } from '../model/document.ts';
import { fitCamera, shiftKeys } from './camera.ts';
import { TOGETHER, VIDEO_ONLY, effectDef, effectKey, effectShows, elementShows, isFrame, placedEffects, resolveEffect } from './effects.ts';

/** Effects among the texts and logos: this and their key. */
export const FX = 'fx:';
const EPS = 1e-6;
interface Item { id: string; of: ProjectElement | OverlayEffect; start: number; end: number; /** Lies on everything behind it, texts too. */ cover: boolean }
const last = (end: number | undefined): number => (end === undefined || end < 0 ? Infinity : end);
const meet = (a: Item, b: Item): boolean => a !== b && a.start < b.end - EPS && b.start < a.end - EPS;
const free = (row: readonly Item[], it: Item): boolean => !row.some(o => meet(o, it));

/** A text effect: it lies on the captions only, so no text or logo has to go in front of it. */
const onLetters = (i: Item): boolean => i.id.startsWith(FX) && effectDef((i.of as OverlayEffect).type)!.section === 'text';
/** From back to front as they lie when nobody chose: video effects, pictures that turn, texts and logos, effects on everything. */
function items(doc: ProjectDocument): Item[] {
  const fx = placedEffects(doc).map(o => ({ o, d: effectDef(o.type)!, layer: resolveEffect(doc, effectKey(o)).raw('layer') })).sort((a, b) => a.d.slot - b.d.slot);
  const effects = (on: (layer: string) => boolean): Item[] => fx.filter(x => on(x.layer)).map(x => ({ id: FX + effectKey(x.o), of: x.o, start: x.o.start ?? 0, end: last(x.o.end), cover: x.layer === TOGETHER }));
  const things = (turning: boolean): Item[] => doc.elements.filter(e => (e.kind === 'logo' && !!e.spin) === turning).map(e => ({ id: e.id, of: e, start: e.start, end: last(e.end), cover: false }));
  return [...effects(l => l === VIDEO_ONLY), ...things(true), ...things(false), ...effects(l => l !== VIDEO_ONLY && l !== TOGETHER), ...effects(l => l === TOGETHER)];
}
/** Who lies in which row. Things on one row never overlap: one that got longer moves to a row of its own just in front.
 *  New effects come in front of everything (those of the video alone behind its frames), new texts behind the effects that lie on everything (those reach them). */
function rowsOf(doc: ProjectDocument): Item[][] {
  const all = items(doc), rows: Item[][] = [], known = all.filter(i => i.of.layer !== undefined);
  for (const n of [...new Set(known.map(i => i.of.layer!))].sort((a, b) => a - b)) {
    const here: Item[][] = [];
    for (const it of known) if (it.of.layer === n) { const row = here.find(r => free(r, it)); if (row) row.push(it); else here.unshift([it]); }
    rows.push(...here);
  }
  const frame = (i: Item): boolean => i.id.startsWith(FX) && !i.cover && isFrame((i.of as OverlayEffect).type);
  for (const it of all) {
    if (it.of.layer !== undefined) continue;
    const effect = it.id.startsWith(FX), found = rows.findIndex(r => r.some(o => meet(o, it) && (effect ? !frame(o) || it.cover || frame(it) : !(o.cover || onLetters(o))))), k = found < 0 ? rows.length : found;
    if (k > 0 && free(rows[k - 1]!, it)) rows[k - 1]!.push(it); else rows.splice(k, 0, [it]);
  }
  return rows;
}
const keep = (rows: Item[][]): void => { rows.filter(r => r.length).forEach((r, n) => { for (const i of r) i.of.layer = n; }); };
/** Writes down where everything lies, so that later changes elsewhere move nothing. */
export const settleLayers = (doc: ProjectDocument): void => keep(rowsOf(doc));
export function thingLayers(doc: ProjectDocument): { rows: Map<string, number>; count: number } {
  const rows = rowsOf(doc);
  return { rows: new Map(rows.flatMap((r, n) => r.map(i => [i.id, n] as const))), count: rows.length };
}
/** Where something held over the rows lands (as in CapCut on a computer). at = the pointer in rows (1.5 = the middle of row 1);
 *  fresh = a new row opens before `row`: between two rows, or beside one that is taken at that time, on the pointer's side.
 *  alone = nothing else is on its own row `from`. Things (row 0 = top) and sounds use the same rule. */
export function landing(at: number, count: number, from: number, alone: boolean, taken: (row: number) => boolean): { row: number; fresh: boolean } {
  const home = { row: from, fresh: false }, r = Math.floor(at), f = at - r, same = (n: number) => alone && (n === from || n === from + 1);
  if (at < 0) return same(0) ? home : { row: 0, fresh: true };
  if (at >= count) return same(count) ? home : { row: count, fresh: true };
  const full = taken(r);
  if (!full && f >= 0.2 && f <= 0.8) return { row: r, fresh: false };
  const n = f < 0.5 ? r : r + 1;
  if (!same(n)) return { row: n, fresh: true };
  if (r === from) return home;
  return full ? { row: n === r ? r + 1 : r, fresh: true } : { row: r, fresh: false }; // onto the neighbour = past it
}
/** row -1 = a new one in front, count = a new one at the back, fresh = a new one before `row`. False = it is already there. */
export function moveThing(doc: ProjectDocument, id: string, start: number, end: number, row: number, fresh = false): boolean {
  const rows = rowsOf(doc), from = rows.findIndex(r => r.some(i => i.id === id)), it = rows[from]?.find(i => i.id === id);
  if (!it) return false;
  const say = (r: Item[][]) => r.filter(x => x.length).map(x => x.map(i => i.id).sort().join()).join('|'), was = say(rows), moved = Math.abs(start - it.start) > 0.001 || (last(end) !== it.end && !(Math.abs(last(end) - it.end) < 0.001));
  const was0 = it.start;
  rows[from]!.splice(rows[from]!.indexOf(it), 1);
  if (moved) { it.start = start; it.end = last(end); }
  if (row < 0) rows.unshift([it]);
  else if (row >= rows.length) rows.push([it]);
  else if (fresh) rows.splice(row, 0, [it]);
  else if (free(rows[row]!, it)) rows[row]!.push(it);
  else rows.splice(row > from ? row + 1 : row, 0, [it]); // pulled down onto something: behind it; pulled up: in front of it
  if (!moved && say(rows) === was) return false;
  if (moved) { const o = it.of as OverlayEffect; if (o.path) { shiftKeys(o, start - was0); fitCamera(doc, id.slice(FX.length)); } else { it.of.start = start; it.of.end = end; } }
  keep(rows);
  return true;
}
/** How far an edge can go before the neighbours on its row. */
export function roomFor(doc: ProjectDocument, id: string): { from: number; to: number } {
  const row = rowsOf(doc).find(r => r.some(i => i.id === id)) ?? [], it = row.find(i => i.id === id);
  if (!it) return { from: 0, to: Infinity };
  return { from: Math.max(0, ...row.filter(i => i !== it && i.end <= it.start + EPS).map(i => i.end)), to: Math.min(Infinity, ...row.filter(i => i !== it && i.start >= it.end - EPS).map(i => i.start)) };
}

export type Step = { element: ProjectElement; effect?: undefined } | { effect: OverlayEffect; element?: undefined };
/** What shows at a time, each list from back to front: effects of the video alone; what lies under the captions; effects of the
 *  text alone; what lies over the captions (from the first effect on everything on). Preview, export and clicks all ask this. */
export function drawOrder(doc: ProjectDocument, t: number): { video: OverlayEffect[]; below: Step[]; text: OverlayEffect[]; above: Step[] } {
  const out = { video: [] as OverlayEffect[], below: [] as Step[], text: [] as OverlayEffect[], above: [] as Step[] };
  for (const it of rowsOf(doc).reverse().flat()) {
    if (!it.id.startsWith(FX)) { const element = it.of as ProjectElement; if (elementShows(element, t)) (out.above.length ? out.above : out.below).push({ element }); continue; }
    const effect = it.of as OverlayEffect;
    if (!effectShows(effect, t)) continue;
    if (it.cover) out.above.push({ effect }); else if (resolveEffect(doc, effectKey(effect)).raw('layer') === VIDEO_ONLY) out.video.push(effect); else out.text.push(effect);
  }
  return out;
}
