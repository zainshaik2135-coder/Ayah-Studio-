// Caption styles, ported from the app's CaptionStyleSchema.cs, CaptionStyles.cs, CaptionLines.cs. The Style panel is built
// from FIELDS. Lengths are in reference px of a 640 px tall canvas, so preview and export match at any size.
// Keys and option names are stored in projects: never rename.
import { clone, getOv, overrides, removeOv, setOv, type Caption, type Overrides, type ProjectDocument, type Target } from '../model/document.ts';

export type FieldKind = 'number' | 'toggle' | 'color' | 'choice';
export interface Field {
  key: string; label: string; group: string; kind: FieldKind; def: string; trDef: string;
  min: number; max: number; step: number; unit: string; options: readonly string[];
  arabic: boolean; translation: boolean; shownWhen?: string;
}
type Extra = Partial<Pick<Field, 'arabic' | 'translation' | 'shownWhen' | 'trDef'>>;
export const format = (n: number): string => String(Math.round(n * 1000) / 1000);
const base = (key: string, label: string, group: string, kind: FieldKind, def: string, x: Extra): Field =>
  ({ key, label, group, kind, def, trDef: def, min: 0, max: 0, step: 1, unit: '', options: [], arabic: true, translation: true, ...x });
export const num = (key: string, label: string, group: string, def: number, min: number, max: number, step: number, unit = '', x: Extra = {}): Field =>
  ({ ...base(key, label, group, 'number', format(def), x), min, max, step, unit });
export const tog = (key: string, label: string, group: string, on: boolean, x: Extra = {}): Field => base(key, label, group, 'toggle', on ? '1' : '0', x);
export const col = (key: string, label: string, group: string, hex: string, x: Extra = {}): Field => base(key, label, group, 'color', hex, x);
export const cho = (key: string, label: string, group: string, options: readonly string[], def: number, x: Extra = {}): Field =>
  ({ ...base(key, label, group, 'choice', options[def]!, x), options });

export const SIGN = ["Script's sign", 'Brackets', 'Number only', 'Hidden'] as const;
export const DIGITS = ['Arabic', 'Western', 'Persian'] as const;
export const BASMALA = ["Script's text", 'Calligraphy'] as const;
export const TR_NUMBER = ['Off', '(5)', '5.', 's:5'] as const;
export const ALIGN = ['Centre', 'Right', 'Left'] as const;
export const MAX_LINES = ['No limit', '1', '2', '3', '4'] as const;
export const CAPS = ['As written', 'UPPER', 'lower'] as const;
export const POSITION = ['Below Arabic', 'Above Arabic'] as const;
export const FONTS = ['Default', 'Classic serif', 'Book serif', 'Copperplate'] as const;
export const GROUPS = ['Text', 'Lines', 'Ayah number', 'Layout', 'Line behind text', 'Box', 'Shadow', 'Outline'] as const;

const AR: Extra = { translation: false }, TR: Extra = { arabic: false };
export const FIELDS: readonly Field[] = [
  num('size', 'Size', 'Text', 100, 40, 300, 5, '%'),
  col('color', 'Colour', 'Text', '#FFFFFF'),
  cho('font', 'Font', 'Text', FONTS, 0, TR),
  num('opacity', 'Opacity', 'Text', 100, 0, 100, 5, '%'),
  tog('bold', 'Bold', 'Text', false, TR),
  tog('italic', 'Italic', 'Text', false, TR),
  cho('caps', 'Letter case', 'Text', CAPS, 0, TR),
  num('letterSpacing', 'Letter spacing', 'Text', 0, -2, 10, 0.5, '', TR),
  num('wordGap', 'Word gap', 'Text', 100, 0, 400, 10, '%', AR),
  cho('lineAlign', 'Alignment', 'Lines', ALIGN, 0),
  num('lineSpacing', 'Line spacing', 'Lines', 100, 50, 250, 5, '%'),
  num('wordSpacing', 'Word spacing', 'Lines', 0, -5, 30, 0.5, '', TR),
  cho('maxLines', 'Max lines', 'Lines', MAX_LINES, 0),
  cho('ayahSign', 'Ayah number', 'Ayah number', SIGN, 0, AR),
  cho('trNumber', 'Ayah number', 'Ayah number', TR_NUMBER, 0, TR),
  cho('digits', 'Digits', 'Ayah number', DIGITS, 0, { trDef: DIGITS[1] }),
  cho('basmalaStyle', 'Bismillah', 'Ayah number', BASMALA, 0, AR),
  num('basmalaSize', 'Bismillah size', 'Ayah number', 100, 50, 250, 5, '%', AR),
  tog('numberColorOn', 'Own colour', 'Ayah number', false),
  col('numberColor', 'Number colour', 'Ayah number', '#D4AF37', { shownWhen: 'numberColorOn' }),
  tog('show', 'Show translation', 'Layout', true, TR),
  cho('position', 'Position', 'Layout', POSITION, 0, TR),
  num('gap', 'Space from Arabic', 'Layout', 6, 0, 60, 1, '', TR),
  tog('bar', 'Line behind text', 'Line behind text', false),
  col('barColor', 'Line colour', 'Line behind text', '#3B1E86', { shownWhen: 'bar' }),
  num('barOpacity', 'Line opacity', 'Line behind text', 100, 0, 100, 5, '%', { shownWhen: 'bar' }),
  num('barHeight', 'Thickness', 'Line behind text', 50, 5, 200, 1, '%', { shownWhen: 'bar' }),
  num('barLength', 'Longer than the text', 'Line behind text', 40, -40, 200, 1, '', { shownWhen: 'bar' }),
  num('barPlace', 'Up or down', 'Line behind text', 0, -150, 150, 1, '%', { shownWhen: 'bar' }),
  num('barRadius', 'Line roundness', 'Line behind text', 6, 0, 60, 1, '', { shownWhen: 'bar' }),
  tog('textBox', 'Box behind text', 'Box', false),
  col('textBoxColor', 'Box colour', 'Box', '#000000', { shownWhen: 'textBox' }),
  num('textBoxOpacity', 'Box opacity', 'Box', 60, 0, 100, 5, '%', { shownWhen: 'textBox' }),
  num('textBoxRadius', 'Corner roundness', 'Box', 8, 0, 40, 1, '', { shownWhen: 'textBox' }),
  num('textBoxPadding', 'Padding', 'Box', 8, 0, 40, 1, '', { shownWhen: 'textBox', trDef: '6' }),
  tog('shadowOn', 'Shadow', 'Shadow', true),
  col('shadowColor', 'Shadow colour', 'Shadow', '#000000', { shownWhen: 'shadowOn' }),
  num('shadowBlur', 'Shadow blur', 'Shadow', 8, 0, 30, 1, '', { shownWhen: 'shadowOn', trDef: '6' }),
  num('shadowDistance', 'Shadow distance', 'Shadow', 2, 0, 20, 0.5, '', { shownWhen: 'shadowOn', trDef: '1' }),
  tog('outlineOn', 'Outline', 'Outline', false),
  col('outlineColor', 'Outline colour', 'Outline', '#000000', { shownWhen: 'outlineOn' }),
  num('outlineWidth', 'Outline width', 'Outline', 1, 0.5, 6, 0.5, '', { shownWhen: 'outlineOn' }),
];
export const fieldOf = (key: string): Field | undefined => FIELDS.find(f => f.key === key);
const forTarget = (f: Field, t: Target): boolean => (t === 'arabic' ? f.arabic : f.translation);
const defOf = (f: Field, t: Target): string => (t === 'arabic' ? f.def : f.trDef);
export const fieldsIn = (group: string, t: Target): Field[] => FIELDS.filter(f => f.group === group && forTarget(f, t));

/** Value clamped / validated for its field; null when it cannot be used. Never guessed. */
export function normalize(f: Field, value: string | undefined): string | null {
  if (value === undefined || value === null) return null;
  switch (f.kind) {
    case 'number': { const n = Number(value); return value.trim() === '' || !Number.isFinite(n) ? null : format(Math.min(f.max, Math.max(f.min, n))); }
    case 'toggle': return value === '1' || value === 'true' ? '1' : value === '0' || value === 'false' ? '0' : null;
    case 'color': return /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : null;
    default: return f.options.includes(value) ? value : null;
  }
}

export class Values {
  readonly map: Record<string, string>;
  constructor(map: Record<string, string>) { this.map = map; }
  raw(key: string): string { return this.map[key] ?? ''; }
  num(key: string): number { return Number(this.map[key]) || 0; }
  on(key: string): boolean { return this.map[key] === '1' || this.map[key] === 'On'; }
}

/** Bumped by every change that alters how a project looks, incl. undo: drawing and panels follow it. */
export const look = { version: 0, touch(): void { this.version++; } };

export function resolveStyle(doc: ProjectDocument, c: Caption | null, t: Target): Values {
  const own = c && (t === 'arabic' ? c.arabicStyle : c.translationStyle), all = doc.captionLook[t], map: Record<string, string> = {};
  for (const f of FIELDS) if (forTarget(f, t)) map[f.key] = normalize(f, getOv(own, f.key)) ?? normalize(f, getOv(all, f.key)) ?? defOf(f, t);
  return new Values(map);
}
const ownOf = (c: Caption, t: Target): Overrides => (t === 'arabic' ? c.arabicStyle : c.translationStyle);
export const hasOwn = (c: Caption | null, t: Target, key: string): boolean => !!c && getOv(ownOf(c, t), key) !== undefined;

/** caption null = every caption: also clears that setting from each, so "All" really means all. */
export function writeStyle(doc: ProjectDocument, c: Caption | null, t: Target, key: string, value: string): void {
  const f = fieldOf(key), v = f && forTarget(f, t) ? normalize(f, value) : null;
  if (!f || v === null) return;
  if (c) setOv(ownOf(c, t), key, v);
  else {
    if (v === defOf(f, t)) removeOv(doc.captionLook[t], key); else setOv(doc.captionLook[t], key, v);
    for (const x of doc.manualCaptions) removeOv(ownOf(x, t), key);
  }
  look.touch();
}
export function resetStyle(doc: ProjectDocument, c: Caption | null, t: Target, group: string | null): void {
  for (const f of FIELDS) {
    if (!forTarget(f, t) || (group && f.group !== group)) continue;
    if (c) { removeOv(ownOf(c, t), f.key); continue; }
    removeOv(doc.captionLook[t], f.key);
    for (const x of doc.manualCaptions) removeOv(ownOf(x, t), f.key);
  }
  look.touch();
}
export function styleToAll(doc: ProjectDocument, c: Caption): void {
  for (const t of ['arabic', 'translation'] as const) for (const v of clone(ownOf(c, t)).values) writeStyle(doc, null, t, v.key, v.value);
}
export function styleFrom(pairs: Record<string, string>, t: Target): Overrides {
  const o = overrides();
  for (const [k, raw] of Object.entries(pairs)) {
    const f = fieldOf(k), v = f && forTarget(f, t) ? normalize(f, raw) : null;
    if (f && v !== null && v !== defOf(f, t)) setOv(o, k, v);
  }
  return o;
}

export const inDigits = (n: number, digits: string): string =>
  String(n).replace(/\d/g, d => String.fromCharCode((digits === DIGITS[1] ? 0x30 : digits === DIGITS[2] ? 0x6f0 : 0x660) + Number(d)));
/** null = the script's own sign, '' = none. */
export function ayahNumber(sign: string, digits: string, ayah: number): string | null {
  if (sign === SIGN[3]) return '';
  if (sign === SIGN[1]) return '\uFD3F' + inDigits(ayah, digits) + '\uFD3E';
  return sign === SIGN[2] ? inDigits(ayah, digits) : null;
}
export function numbered(text: string, mode: string, digits: string, surah: number, ayah: number): string {
  const n = inDigits(ayah, digits);
  if (!text || ayah <= 0) return text;
  return mode === TR_NUMBER[1] ? `(${n}) ${text}` : mode === TR_NUMBER[2] ? `${n}. ${text}` : mode === TR_NUMBER[3] ? `${inDigits(surah, digits)}:${n} ${text}` : text;
}
export const fontKey = (choice: string, script: string): string =>
  script !== 'latin' ? script : choice === FONTS[1] ? 'cinzel' : choice === FONTS[2] ? 'garamond' : choice === FONTS[3] ? 'copper' : script;
