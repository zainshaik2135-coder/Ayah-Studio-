// Effects, transitions, word by word, templates and presets: ported from the app's OverlayCatalog, OverlayRules,
// CaptionTransitions, CaptionWordEffects, CaptionTemplates, LookPresets, ElementRules.
// Types, keys and option names are stored in projects: never rename.
import { LINE_SHAPES } from './curve.ts';
import { OWN, SETS, newFootage } from './footage.ts';
import {
  CapKind, clone, getOv, newId, overrides, removeOv, setOv,
  openCameras, openFootage, type CameraKey, type Caption, type ClipLook, type EffectMask, type Footage, type OverlayEffect, type Placement, type TemplateLook, type ProjectDocument, type ProjectElement,
} from '../model/document.ts';
import { cho, col, look, normalize, num, styleFrom, Values, type Field } from './style.ts';
import { placeAll } from './captions.ts';
import { nearShape, ratioOf } from './timeline.ts';
import { WAVE } from './wave.ts';
import { clipEnd, findMedia } from '../model/document.ts';
import { NODE_EFFECTS } from '../generated/nodeEffects.ts';
import { NATURE_EFFECTS } from './natureEffects.ts';

export interface EffectDef {
  type: string; label: string; group: string; fields: readonly Field[]; section: 'video' | 'text';
  /** Drawing order of video effects. */ slot: number; moves: boolean; sample: Record<string, string>;
  /** Shader pass: file and number. */ pass: number; node: boolean;
}
/** Meanings of the single words: these four languages have them (quran.com). */
export const WORD_LANG = ['As the translation', 'English', 'Urdu', 'Bengali', 'Indonesian'];
export const wordLang = (choice: string, translation: string | undefined): string => ['', 'en', 'ur', 'bn', 'id'][WORD_LANG.indexOf(choice)] || translation || 'en';
const OFF_ON = ['Off', 'On'] as const, M = '';
const pct = (key: string, label: string, def: number, min = 0, max = 100): Field => num(key, label, M, def, min, max, 1, '%');
const colour = (hex: string, label = 'Colour', key = 'color'): Field => col(key, label, M, hex);
const onAr = cho('arabic', 'Arabic', M, OFF_ON, 1), onTr = cho('translation', 'Translation', M, OFF_ON, 1);
const text = (type: string, label: string, group: string, moves: boolean, sample: Record<string, string>, ...fields: Field[]): EffectDef =>
  ({ type, label, group, fields: [onAr, onTr, ...fields], section: 'text', slot: 0, moves, sample, pass: -1, node: false });
const video = (type: string, label: string, group: string, slot: number, pass: number, moves: boolean, sample: Record<string, string>, ...fields: Field[]): EffectDef =>
  ({ type, label, group, fields, section: 'video', slot, moves, sample, pass, node: false });

/** The type of a frame. */
export const FRAME = 'fxFilmFrame', CAMERA = 'fxCamera';
/** How something goes from one place to the next. */
export const FEELS = ['Smooth', 'Steady', 'Fast', 'Bouncy'] as const;
export type Feel = (typeof FEELS)[number];
const LIST: readonly EffectDef[] = [
  video('fxDim', 'Dim layer', 'Basics', 6500, 15, false, { shape: 'Bottom' }, pct('amount', 'Strength', 50), colour('#000000'),
    cho('shape', 'Shape', M, ['Even', 'Bottom', 'Top', 'Middle', 'Left', 'Right'], 0), pct('size', 'Reach', 75, 5), pct('softness', 'Softness', 100)),
  { type: 'nvGlow', label: 'Glow', group: 'Shine', section: 'video', slot: 6080, moves: false, sample: {}, pass: -1, node: true, fields: [cho('video', 'Video', M, OFF_ON, 1), onAr, onTr,
    num('scattering', 'Scattering', M, 7, 1, 10, 0.01), num('low', 'Threshold low', M, 0.3, 0, 1, 0.01), num('high', 'Threshold high', M, 1, 0, 1, 0.01), num('intensity', 'Intensity', M, 1, 0, 10, 0.05), colour('#FFFFFF', 'Glow colour')] },
  text('textGlow', 'Text glow', 'Shine', false, {}, num('scattering', 'Scattering', M, 10, 1, 10, 0.01), num('low', 'Threshold low', M, 0.1, 0, 1, 0.01),
    num('high', 'Threshold high', M, 1, 0, 1, 0.01), num('intensity', 'Intensity', M, 0.6, 0, 10, 0.1), colour('#FFFFFF', 'Glow colour')),
  text('textSweep', 'Text light sweep', 'Shine', true, { every: '2' }, pct('strength', 'Strength', 80), pct('width', 'Width', 35, 5),
    num('every', 'Every', M, 4, 1.5, 12, 0.5, ' s'), colour('#FFD166')),
  text('textGold', 'Gold text', 'Colour correction', false, {}, pct('strength', 'Strength', 100), colour('#FFF1B8', 'Light gold', 'light'), colour('#B9812A', 'Dark gold', 'dark')),
  text('textGlitch', 'Text glitch', 'Glitch', true, { often: '100', strength: '80' }, pct('strength', 'Strength', 45), pct('often', 'How often', 60), pct('split', 'Colour split', 50)),
  video('fxZoom', 'Slow zoom', 'Camera', 500, 12, true, { speed: '40' }, num('speed', 'Speed', M, 2.5, 0.5, 40, 0.5, '%'), pct('amount', 'Largest', 12, 1, 40)),
  video('fxStreak', 'Light streak', 'Shine', 4100, 14, false, { amount: '100' }, pct('amount', 'Strength', 60, 0, 200), pct('reach', 'Length', 60, 10),
    pct('threshold', 'Brightest only', 70, 0, 95), colour('#5CC8FF')),
  video('fxCuts', 'Cuts and fades', 'Cuts and fades', 7000, 13, true, {}, cho('cut', 'At cuts', M, ['None', 'Flash', 'Dip to black', 'Glitch'], 1),
    cho('atCaptions', 'Also when a caption changes', M, OFF_ON, 0), num('length', 'Cut length', M, 0.7, 0.1, 2, 0.05, ' s'), colour('#EAF2FF', 'Flash colour'),
    cho('fadeIn', 'Fade in at start', M, OFF_ON, 1), cho('fadeOut', 'Fade out at end', M, OFF_ON, 1), num('fade', 'Fade length', M, 0.5, 0.1, 3, 0.05, ' s')),
  video('fxSnow', 'Snowfall', 'Nature', 3000, 8, true, { shape: 'Flakes', amount: '60' }, cho('shape', 'Shape', M, ['Dots', 'Flakes'], 0), pct('amount', 'Amount', 45),
    pct('size', 'Size', 100, 30, 300), pct('speed', 'Speed', 100, 10, 300), colour('#FFFFFF')),
  video('fxRain', 'Rain', 'Nature', 3100, 9, true, { strength: '100' }, pct('amount', 'Amount', 60), pct('strength', 'Strength', 70), pct('size', 'Drop length', 100, 30, 300),
    pct('speed', 'Speed', 100, 30, 200), pct('wind', 'Wind', 12, -60, 60), colour('#DCE8F5')),
  video('fxDots', 'Glowing dots', 'Nature', 3200, 10, true, { amount: '60', speed: '250' }, pct('amount', 'Amount', 35), pct('size', 'Size', 100, 30, 300),
    pct('speed', 'Speed', 100, 10, 400), colour('#FFFFFF')),
  video('fxDust', 'Rising dust', 'Nature', 3300, -1, true, { size: '250' }, pct('amount', 'Amount', 40), pct('size', 'Size', 100, 30, 400), pct('speed', 'Speed', 100, 0, 400), pct('wind', 'Sideways', 8, -100, 100), pct('glow', 'Shine', 100, 0, 200), colour('#FFFFFF')),
  video('fxBw', 'Black and white', 'Colour correction', 2000, 1, false, {}, pct('amount', 'Amount', 100), pct('brightness', 'Brightness', 0, -100), pct('contrast', 'Contrast', 10, -50),
    colour('#FFFFFF', 'Shadow tint', 'tint'), cho('clips', 'Clips', M, ['All clips', 'First clip only'], 0)),
  video('fxVignette', 'Soft vignette', 'Stylize', 2100, 2, false, { amount: '100' }, pct('amount', 'Amount', 75), pct('size', 'Size', 50)),
  video('fxBlur', 'Soft blur', 'Blur', 1000, 6, false, { amount: '70' }, pct('amount', 'Amount', 40)),
  video('fxLeak', 'Light leak', 'Shine', 4000, 4, true, { speed: '250' }, pct('strength', 'Strength', 50), pct('speed', 'Speed', 100, 10, 400), colour('#FF6A2B')),
  video('fxFilm', 'Film scratches', 'Stylize', 5000, 3, true, { amount: '100', strength: '100' }, pct('strength', 'Strength', 70), pct('amount', 'Amount', 50), pct('grain', 'Grain', 30)),
  // The whole picture as old film. Its frame is a thing of its own (Text > Frames); fxOldFilm = both in one, from before 2026-12-25.
  video('fxFilmLook', 'Old film', 'Stylize', 5500, -1, true, {}, pct('fade', 'Faded colours', 100), colour('#2D2824', 'Black becomes', 'black'), colour('#A39681', 'White becomes', 'white'), pct('grain', 'Grain', 50), pct('flicker', 'Flicker', 35),
    cho('cuts', 'Fade between clips', M, OFF_ON, 1), cho('ending', 'Fade out at end', M, OFF_ON, 1), num('length', 'Fade length', M, 0.6, 0.1, 2, 0.05, ' s')),
  video('fxOldFilm', 'Old film with frame', 'Stylize', 5500, -1, true, {}, pct('wide', 'Window width', 98, 20), pct('high', 'Window height', 88, 20), pct('round', 'Corners', 50), pct('soft', 'Soft edge', 50),
    pct('shake', 'Shake', 50), pct('fade', 'Faded colours', 100), colour('#2D2824', 'Black becomes', 'black'), colour('#A39681', 'White becomes', 'white'), pct('grain', 'Grain', 50), pct('flicker', 'Flicker', 35),
    colour('#030303', 'Frame colour', 'border'), cho('cuts', 'Fade between clips', M, OFF_ON, 1), cho('ending', 'Fade out at end', M, OFF_ON, 1), num('length', 'Fade length', M, 0.6, 0.1, 2, 0.05, ' s')),
  // The frames of the Text section: they close the video from all sides. Never a box in Effects.
  video(FRAME, 'Frame', 'Frames', 5600, -1, true, {}, cho('form', 'Shape', M, ['Rectangle', 'Oval'], 0), pct('wide', 'Width', 98, 5), pct('high', 'Height', 88, 5), pct('x', 'Left / right', 0, -50, 50), pct('y', 'Up / down', 0, -50, 50), num('tilt', 'Rotation', M, 0, -180, 180, 1, '°'),
    pct('round', 'Corners', 50), pct('soft', 'Softness', 50, 0, 400), pct('strength', 'Opacity', 100), pct('shake', 'Shake', 50), colour('#030303', 'Colour', 'border')),
  // The camera (rules/camera.ts), also a thing of the Others section.
  video(CAMERA, 'Camera', 'Camera moves', 5400, -1, true, {}, cho('feel', 'Feel', M, FEELS, 0), pct('shake', 'Shake', 0), pct('speed', 'Shake speed', 100, 20, 300), cho('come', 'Glide in before the first keyframe', M, OFF_ON, 1), cho('back', 'Go back after the last keyframe', M, OFF_ON, 1), num('backTime', 'Takes', M, 0.8, 0, 4, 0.1, ' s'),
    cho('window', 'Window', M, ['None', 'Rounded', 'Square', 'Circle'], 0), pct('winSize', 'Window size', 85, 20), pct('winRound', 'Corners', 15), pct('winSoft', 'Soft edge', 0), cho('behind', 'Around it', M, ['Blurred video', 'Black', 'Colour'], 0), colour('#101012', 'Colour', 'around')),
  video('fxFaded', 'Faded colours', 'Colour correction', 2200, -1, false, {}, pct('fade', 'Strength', 100), colour('#2D2824', 'Black becomes', 'black'), colour('#A39681', 'White becomes', 'white')),
  video('fxGlitch', 'Glitch', 'Glitch', 6000, 5, true, { often: '100', strength: '100' }, pct('strength', 'Strength', 50), pct('often', 'How often', 60), pct('split', 'Colour split', 50)),
  // Node smears these two on purpose; the switch is ours.
  ...NODE_EFFECTS.map(d => (d.type === 'nvGlitchPrism' || d.type === 'nvGlitchWind' ? { ...d, fields: [...d.fields, cho('blur', 'Blur', M, OFF_ON, 1)] } : d)), ...NATURE_EFFECTS,
];
/** Offered only where a project already uses them: our first guesses, replaced by effects that match Node's, and what the user
 *  took out as of no use for Quran videos (2026-12-25). */
export const REPLACED: ReadonlySet<string> = new Set(['fxSnow', 'fxRain', 'fxDots', 'fxGlitch', 'fxZoom', 'fxCuts', 'textGlow', 'fxOldFilm',
  'nvTwirl', 'nvWaveWarp', 'nvSpinBlur', 'nvDirectionalBlur', 'nvPolarCoordinates', 'nvHalftone', 'nvTileShift', 'nvInvert', 'nvFindEdges', 'nvEmboss', 'nvToon', 'nvManga', 'nv8Bit', 'nvBasicCorrection',
  'nvWaterCaustics', 'nvWaterCaustics2', 'nvWaterCaustics3', 'nvIceCaustics', 'nvCrackedGlass']);
/** The picture and everything written on it are one: an effect lies on both, unless the user keeps the text apart. */
export const TOGETHER = 'Video and text', VIDEO_ONLY = 'Video only', TEXT_ONLY = 'Text only';
const targeted = (fields: readonly Field[]): boolean => fields.some(f => f.key === 'video');
export const EFFECTS: readonly EffectDef[] = LIST.map(d => (d.section === 'text' ? d
  : { ...d, fields: [...d.fields, cho('layer', 'Apply to', M, targeted(d.fields) ? [TOGETHER, VIDEO_ONLY, TEXT_ONLY] : [TOGETHER, VIDEO_ONLY], d.type === 'fxDim' || d.type === 'fxFilmLook' || d.type === FRAME || d.type === CAMERA ? 1 : 0)] }));

// ---------------------------------------------------------------- transitions and word by word: settings, not cards
export const NONE = 'None';
export const TRANSITIONS = [NONE, 'Fade', 'Appear', 'Slide up', 'Slide down', 'Slide left', 'Slide right', 'Zoom in', 'Zoom out', 'Pop', 'Bounce',
  'Elastic', 'Spin', 'Swing', 'Roll', 'Flip', 'Unfold', 'Stretch', 'Flicker', 'Soft zoom', 'Settle'] as const;
export const HIGHLIGHTS = [NONE, WAVE, 'Colour', 'Box', 'Underline', 'Glow', 'Grow', 'Pop', 'Lift', 'Bounce', 'Swing', 'Dim others', 'Only this word'] as const;
export const usesColour = (h: string): boolean => h === 'Colour' || h === 'Box' || h === 'Underline' || h === 'Glow' || h === WAVE;
const secs = (key: string, def: number, min = 0.1, label = 'Duration'): Field => num(key, label, M, def, min, 2, 0.05, ' s');
const setting = (type: string, label: string, ...fields: Field[]): EffectDef =>
  ({ type, label, group: '', fields, section: 'text', slot: 0, moves: false, sample: {}, pass: -1, node: false });
export const TRANSITION = setting('transition', 'Transition', cho('in', 'In', M, TRANSITIONS, 0), secs('inTime', 0.4), cho('out', 'Out', M, TRANSITIONS, 0), secs('outTime', 0.4), onAr, onTr, cho('layer', 'Apply to', M, [TOGETHER, TEXT_ONLY], 0));
export const WORDS = setting('words', 'Word by word', cho('appear', 'Appear', M, TRANSITIONS, 0), secs('appearTime', 0.3), cho('appearWhen', 'Timing', M, ['As recited', 'One by one'], 0),
  cho('highlight', 'Highlight', M, HIGHLIGHTS, 0), colour('#FFD27A', 'Colour', 'colour'), cho('reach', 'Highlighted', M, ['Current word', 'All recited words'], 0),
  secs('ramp', 0.12, 0.05, 'Light up time'), cho('accents', 'Key word colours', M, ['Off', 'Every other word'], 0), colour('#39FF14', 'Key colour 1', 'accent1'), colour('#D4F03C', 'Key colour 2', 'accent2'),
  pct('waveGlow', 'Glow', 100, 0, 200), pct('waveSoft', 'Soft edge', 50, 5, 100), pct('waveRest', 'Other words glow', 60, 0, 100), // Glow wave (rules/wave.ts)
  cho('leave', 'Disappear', M, TRANSITIONS, 0), secs('leaveTime', 0.3), cho('leaveWhen', 'Timing', M, ['After each word', 'One by one'], 0),
  onAr, cho('translation', 'Translation', M, OFF_ON, 0), cho('number', 'Ayah number', M, OFF_ON, 1),
  // Follow camera (rules/follow.ts)
  cho('follow', 'Follow camera', M, OFF_ON, 0), pct('followZoom', 'Zoom', 220, 30, 600), cho('followBy', 'Goes to', M, ['Every word', '2 words', '3 words', 'Line by line'], 1), cho('followMove', 'Movement', M, ['Smooth', 'Quick', 'Always moving', 'Film camera'], 0),
  num('followStart', 'Whole ayah first', M, 1, 0, 4, 0.1, ' s'), num('followEnd', 'Whole ayah at the end', M, 1, 0, 4, 0.1, ' s'), cho('followOthers', 'Other words', M, ['Normal', 'Dimmed', 'Blurred', 'Hidden', 'Come when recited'], 1),
  cho('followBack', 'Background', M, ['Still', 'A little depth', 'Moves with the text'], 0), pct('followDepth', 'How far it goes along', 80, 10, 100), cho('followLine', 'Ayah on one line', M, OFF_ON, 0), cho('followCurve', 'Shape of the line', M, LINE_SHAPES, 0), pct('followBend', 'How curved', 60, 10, 100), pct('followTurn', 'Camera turns with it', 50, 0, 100), cho('followHold', 'On a stretched word', M, ['Still', 'Slow drift', 'Push in', 'Breathe', 'Sway', 'Float', 'Word grows', 'Word glows'], 1), pct('followHoldMuch', 'How strong', 100, 20, 250), cho('followFly', 'Fly through into the next caption', M, OFF_ON, 0), cho('followWords', 'Meaning under each word', M, OFF_ON, 0), cho('followWordLang', 'Their language', M, WORD_LANG, 0), pct('followWordSize', 'Size of the meanings', 100, 40, 250), pct('followBlur', 'Motion blur', 60), cho('followTr', 'Translation', M, ['At the bottom', 'Hidden', 'Meaning of the word'], 0));

const BY_TYPE = new Map([...EFFECTS, TRANSITION, WORDS].map(d => [d.type, d]));
/** What an effect is called everywhere: its type, and for another one of the same its copy too ("nvGlow~ab12"). Whatever takes a type takes this. */
export const effectKey = (o: OverlayEffect): string => (o.copy ? o.type + '~' + o.copy : o.type);
export const effectType = (key: string): string => key.split('~', 1)[0]!;
export const effectDef = (key: string): EffectDef | undefined => BY_TYPE.get(effectType(key));
export const picksTarget = (d: EffectDef): boolean => d.section === 'video' && d.fields.some(f => f.key === 'video');

// ---------------------------------------------------------------- rules
export class Effect extends Values {
  readonly def: EffectDef; readonly enabled: boolean;
  readonly mask: EffectMask | undefined; readonly start: number; readonly end: number; readonly key: string; path: readonly CameraKey[] | undefined;
  constructor(def: EffectDef, enabled: boolean, map: Record<string, string>, mask?: EffectMask, start = 0, key = def.type, end = -1) { super(map); this.key = key; this.end = end; this.def = def; this.enabled = enabled; this.mask = mask; this.start = start; }
  get onArabic(): boolean { return this.enabled && this.map['arabic'] !== 'Off'; }
  get onTranslation(): boolean { return this.enabled && this.map['translation'] !== 'Off'; }
}
const find = (doc: ProjectDocument, type: string): OverlayEffect | undefined => doc.overlays.find(o => effectKey(o) === type);
const captionKey = (type: string, key: string): string => type + '/' + key;

/** Default, then the project's value, then the caption's own (null = project level). */
export function resolveEffect(doc: ProjectDocument, type: string, c: Caption | null = null): Effect {
  const def = effectDef(type)!, o = find(doc, type), map: Record<string, string> = {};
  for (const f of def.fields) {
    let v = normalize(f, getOv(o?.values, f.key));
    if (v === null && f.key === 'arabic' && getOv(o?.values, 'target') === 'Translation only') v = 'Off'; // older projects
    map[f.key] = normalize(f, getOv(c?.overlayStyle, captionKey(type, f.key))) ?? v ?? f.def;
  }
  if (targeted(def.fields) && getOv(o?.values, 'layer') === undefined) map['layer'] = map['video'] === 'Off' ? TEXT_ONLY : map['arabic'] === 'Off' && map['translation'] === 'Off' ? VIDEO_ONLY : TOGETHER; // set in the phone app
  const own = getOv(c?.overlayStyle, captionKey(type, 'on'));
  const e = new Effect(def, own !== undefined ? own === '1' : !!o?.enabled, map, o?.mask, o?.start, type, o?.end);
  e.path = o?.path;
  return e;
}
export function sampleEffect(def: EffectDef): Effect {
  return new Effect(def, true, { ...Object.fromEntries(def.fields.map(f => [f.key, f.def])), ...def.sample });
}
function project(doc: ProjectDocument, type: string): OverlayEffect {
  let o = find(doc, type);
  if (!o) { const [t, copy] = type.split('~') as [string, string?]; doc.overlays.push((o = { type: t, enabled: false, values: overrides(), ...(copy ? { copy } : {}) })); }
  return o;
}
const clearOwn = (doc: ProjectDocument, key: string): void => { for (const c of doc.manualCaptions) removeOv(c.overlayStyle, key); };

export function setEffect(doc: ProjectDocument, type: string, on: boolean, c: Caption | null = null): void {
  if (c) setOv(c.overlayStyle, captionKey(type, 'on'), on ? '1' : '0');
  else { const o = project(doc, type); if (on && !o.enabled) delete o.layer; /* switched on = in front */ o.enabled = on; clearOwn(doc, captionKey(type, 'on')); }
  look.touch();
}
/** Every one of an effect that is on (for a caption: also what only this caption has), in the order they were added. */
export const effectKeys = (doc: ProjectDocument, type: string, c: Caption | null = null): string[] =>
  [...new Set([...(find(doc, type) ? [] : [type]), ...doc.overlays.filter(o => o.type === type).map(effectKey)])].filter(k => resolveEffect(doc, k, c).enabled);
/** All effects that are on, copies side by side. */
export const activeEffects = (doc: ProjectDocument, c: (d: EffectDef) => Caption | null = () => null): string[] => EFFECTS.flatMap(d => effectKeys(doc, d.type, c(d)));
/** Its name, with a number from the second one on. */
export function effectLabel(doc: ProjectDocument, key: string, c: Caption | null = null): string {
  const n = effectKeys(doc, effectType(key), c).indexOf(key);
  return effectDef(key)!.label + (n > 0 ? ' ' + (n + 1) : '');
}
/** One more of an effect, with its own settings, place, time and layer. Gives its key. */
export function addEffect(doc: ProjectDocument, type: string, c: Caption | null = null): string {
  if (!effectKeys(doc, type, c).length) { setEffect(doc, type, true, c); return type; }
  if (!resolveEffect(doc, type, c).enabled) { resetEffect(doc, type, c); setEffect(doc, type, true, c); return type; } // the first was taken away: a fresh one in its place
  const key = type + '~' + newId().slice(0, 8);
  project(doc, key);
  setEffect(doc, key, true, c);
  return key;
}
// ---------------------------------------------------------------- frames
export const isFrame = (key: string): boolean => effectType(key) === FRAME;
export const isCamera = (key: string): boolean => effectType(key) === CAMERA;
/** Lives in the Others section, never a box in Effects. */
export const inOthers = (key: string): boolean => isFrame(key) || isCamera(key);
/** A new frame: black, a little in from every side, still. Gives its key. */
export function addFrame(doc: ProjectDocument): string {
  const key = addEffect(doc, FRAME);
  resetEffect(doc, key);
  for (const [k, v] of Object.entries({ border: '#000000', shake: '0', round: '30' })) writeEffect(doc, key, k, v);
  closeFrame(doc, key, 0.06);
  return key;
}
/** Canvas in short sides. */
const sides = (doc: ProjectDocument): [number, number] => { const a = ratioOf(doc.metadata.aspectRatio); return [Math.max(a, 1), Math.max(1 / a, 1)]; };
/** How far it comes in from above and below, in short sides. */
export const frameIn = (doc: ProjectDocument, key: string): number => ((1 - resolveEffect(doc, key).num('high') / 100) * sides(doc)[1]) / 2;
/** Comes in equally far from all four sides. */
export function closeFrame(doc: ProjectDocument, key: string, by: number): void {
  const [w, h] = sides(doc);
  writeEffect(doc, key, 'wide', String((1 - (2 * by) / w) * 100));
  writeEffect(doc, key, 'high', String((1 - (2 * by) / h) * 100));
}
/** Its window as a shape on the picture, so that it is moved, sized and turned there like a mask. */
export function frameShape(doc: ProjectDocument, key: string): EffectMask {
  const e = resolveEffect(doc, key), [w, h] = sides(doc);
  return { ...newMask('rect'), x: 0.5 + e.num('x') / 100, y: 0.5 + e.num('y') / 100, w: (e.num('wide') / 100) * w, h: (e.num('high') / 100) * h, angle: e.num('tilt'), feather: 0 };
}
export function shapeFrame(doc: ProjectDocument, key: string, m: EffectMask): void {
  const [w, h] = sides(doc), put = (k: string, v: number) => writeEffect(doc, key, k, String(Math.round(v * 100) / 100));
  put('wide', (m.w / w) * 100); put('high', (m.h / h) * 100); put('x', (m.x - 0.5) * 100); put('y', (m.y - 0.5) * 100); put('tilt', m.angle);
}
/** Takes one away; a copy leaves nothing behind. */
export function removeEffect(doc: ProjectDocument, key: string, c: Caption | null = null): void {
  setEffect(doc, key, false, c);
  const o = find(doc, key), own = (x: Caption) => x.overlayStyle.values.some(v => v.key.startsWith(key + '/'));
  if (!o?.copy) return;
  if (c && !o.enabled) c.overlayStyle.values = c.overlayStyle.values.filter(v => !v.key.startsWith(key + '/'));
  if (!o.enabled && !(c && doc.manualCaptions.some(own))) {
    doc.overlays = doc.overlays.filter(x => x !== o);
    for (const x of doc.manualCaptions) x.overlayStyle.values = x.overlayStyle.values.filter(v => !v.key.startsWith(key + '/'));
  }
  look.touch();
}
export function writeEffect(doc: ProjectDocument, type: string, key: string, value: string, c: Caption | null = null): void {
  const f = effectDef(type)?.fields.find(x => x.key === key), v = f ? normalize(f, value) : null;
  if (!f || v === null) return;
  if (c) setOv(c.overlayStyle, captionKey(type, key), v);
  else {
    const o = project(doc, type);
    if (key === 'arabic') removeOv(o.values, 'target');
    if (v === f.def) removeOv(o.values, key); else setOv(o.values, key, v);
    clearOwn(doc, captionKey(type, key));
  }
  look.touch();
}
export function resetEffect(doc: ProjectDocument, type: string, c: Caption | null = null): void {
  for (const f of effectDef(type)?.fields ?? []) if (c) removeOv(c.overlayStyle, captionKey(type, f.key)); else clearOwn(doc, captionKey(type, f.key));
  const o = find(doc, type);
  if (!c && o) { o.values = overrides(); delete o.mask; delete o.start; delete o.end; }
  look.touch();
}
/** An effect has its time on the timeline, like a text. */
export const effectShows = (o: OverlayEffect, t: number): boolean => t >= (o.start ?? 0) && ((o.end ?? -1) < 0 || t < o.end!);
/** The effects that are on for the whole project: blocks on the timelines. */
export const placedEffects = (doc: ProjectDocument): OverlayEffect[] => doc.overlays.filter(o => o.enabled && EFFECTS.some(d => d.type === o.type));
/** Text effects have their time too; one that only a caption has shows with it. */
export const effectOnNow = (doc: ProjectDocument, key: string, t: number): boolean => { const o = find(doc, key); return !o || effectShows(o, t); };
/** The whole canvas as a shape: how an effect without a mask is held on the picture (aspect = width / height). */
export const wholeMask = (aspect: number): EffectMask => ({ ...newMask('rect'), w: Math.max(1, aspect), h: Math.max(1, 1 / aspect), feather: 0 });
/** A plain rectangle over the whole canvas is no mask at all. */
export const coversAll = (m: EffectMask, aspect: number, near = 0.015): boolean => {
  const a = wholeMask(aspect), w = (m.w / a.w) / 2, h = (m.h / a.h) / 2;
  return m.shape === 'rect' && !m.invert && !m.angle && !m.feather && !m.round && m.opacity === 1 && m.x - w <= near && m.x + w >= 1 - near && m.y - h <= near && m.y + h >= 1 - near;
};
export const newMask = (shape: EffectMask['shape']): EffectMask => ({ shape, x: 0.5, y: 0.5, w: 0.6, h: 0.6, angle: 0, feather: 0.1, round: 0, sides: 5, opacity: 1, invert: false });
/** Where an effect lies; also says it in the phone app's own settings. */
export function setLayer(doc: ProjectDocument, type: string, layer: string, c: Caption | null = null): void {
  writeEffect(doc, type, 'layer', layer, c);
  if (targeted(effectDef(type)!.fields)) for (const k of ['video', 'arabic', 'translation']) writeEffect(doc, type, k, layer === TOGETHER || (k === 'video') === (layer === VIDEO_ONLY) ? 'On' : 'Off', c);
}

// ---------------------------------------------------------------- templates
export interface Template {
  id: string; name: string; arabic: Record<string, string>; translation: Record<string, string>; wantsTranslation: boolean;
  /** Effects with their settings and where they lie. */
  effects: [string, Record<string, string>, EffectMask?][];
  /** Where things stand, by the shape of the canvas (16:9, 1:1, 4:5, 9:16). */
  places: readonly TemplatePlace[];
  /** first = when the first caption starts, null = there is none yet. */
  elements(p: TemplatePlace, first?: number | null): Partial<ProjectElement>[];
  /** Stock clips behind the text: the group they come from and how they all look. */ footage?: { set: string; look: ClipLook };
  /** The video goes on and off like an old television. */ tv?: boolean;
  /** The rows of its effects, 0 = in front; its elements bring their own. */ rows?: Record<string, number>;
}
/** Text: centre, width, size; translation: centre height, width. */
interface TemplatePlace { /** Arabic and translation as one block around x, y. */ together?: boolean; /** The person: centre, bottom edge, height in short sides. */ person?: [number, number, number]; /** Earphones: height of the picture and its line, size. */ intro?: [number, number, number]; x: number; y: number; w: number; size: number; trY: number; trW: number; surahY?: number; flower?: [number, number, number]; clear?: [number, number, number, number]; /** Old film: the window's width and height, %. */ film?: [number, number]; /** Outline of the Arabic text and the translation: it goes by the canvas's height, the text by its short side. */ outline?: [number, number] }
const BOTH = { arabic: 'On', translation: 'On' };
export const FLOWER = 'builtin:flower', EARPHONES = 'builtin:earphones', PERSON = 'builtin:person', HINT = 'USE EARPHONES FOR THE BEST EXPERIENCE';
/** Pictures that come with the app: the Stickers of the Text tool. */
export const STICKERS: readonly { id: string; name: string; look: Partial<ProjectElement> }[] = [
  { id: EARPHONES, name: 'Earphones', look: { x: 0.5, y: 0.44, size: 0.7, glow: 1, fadeIn: 0.8, fadeOut: 0.8 } },
  { id: FLOWER, name: 'Flower', look: { x: 0.2, y: 0.75, size: 2, spin: 6.5, color: '#5A34D8' } },
];
export const builtIn = (id: string): boolean => id.startsWith('builtin:');
export const TEMPLATES: readonly Template[] = [
  {
    // From the user's reference video (2026-12-24), measured: the flower turns 6.45 degrees a second, the heat wave moves things 2 px of 720.
    id: 'flower', name: 'Purple flower', wantsTranslation: true,
    arabic: { bar: '1', barColor: '#2E1470', barHeight: '46', barLength: '36', barRadius: '7', shadowOn: '0' },
    translation: { font: 'Copperplate', size: '115', letterSpacing: '1.5', lineSpacing: '125', shadowOn: '0' },
    places: [
      { x: 0.6, y: 0.375, w: 0.66, size: 0.84, trY: 0.515, trW: 0.68, surahY: 0.15, flower: [0.17, 0.735, 2.25], clear: [0.6, 0.34, 0.8, 0.8] },
      { x: 0.6, y: 0.36, w: 0.74, size: 0.72, trY: 0.475, trW: 0.72, surahY: 0.15, flower: [0.24, 0.77, 2], clear: [0.6, 0.32, 0.95, 0.68] },
      { x: 0.57, y: 0.36, w: 0.8, size: 0.76, trY: 0.46, trW: 0.8, surahY: 0.17, flower: [0.28, 0.79, 2.15], clear: [0.57, 0.32, 1, 0.56] },
      { x: 0.5, y: 0.4, w: 0.92, size: 0.9, trY: 0.475, trW: 0.92, surahY: 0.24, flower: [0.34, 0.79, 2.7], clear: [0.5, 0.36, 1.2, 0.5] },
    ],
    elements: p => [
      { kind: 'logo', mediaAssetId: FLOWER, x: p.flower![0], y: p.flower![1], size: p.flower![2], spin: 6.45, opacity: 0.72, shadow: false, color: '#5A34D8' },
      { kind: 'surah', x: p.x, y: p.surahY!, size: 1.35 * p.size, color: '#4A3A92', showLatin: false, shadow: false },
    ],
    effects: [
      ['nvFillColor', { layer: VIDEO_ONLY, fill_color2: '#000000', fill_blend: 'Alpha' }],
      ['nvSnowFlake', { layer: TOGETHER, color: '#7C78E8', opacity: '0.5', size: '0.4' }],
      ['nvHeatWave', { layer: TOGETHER, speed: '0.2', amplitude: '0.025' }],
      ['nvRaindropPro', { layer: TOGETHER, amount: '8', intensity: '0.5' }],
      ['nvGlow', { layer: TOGETHER, scattering: '7', low: '0.1', high: '1', intensity: '0.3', color: '#A67CFF' }],
      ['transition', { in: 'Fade', inTime: '0.5', out: 'Fade', outTime: '0.5', ...BOTH }],
    ],
  },
  {
    // From the user's reference video (2026-12-25): the user's own clips behind the window of a film gate (render/filmFx.ts), cream text that stands still on them.
    id: 'film', name: 'Old film', wantsTranslation: true,
    arabic: { color: '#D5CBBB', maxLines: '1', shadowOn: '0', outlineOn: '1', outlineColor: '#332C25' },
    translation: { color: '#CBC1B1', size: '116', maxLines: '2', shadowOn: '0', outlineOn: '1', outlineColor: '#332C25' },
    places: [
      { x: 0.5, y: 0.665, w: 0.8, size: 0.73, trY: 0.775, trW: 0.62, film: [98, 88], outline: [1.5, 1] },
      { x: 0.5, y: 0.615, w: 0.84, size: 0.73, trY: 0.725, trW: 0.72, film: [98, 66], outline: [1.5, 1] },
      { x: 0.5, y: 0.605, w: 0.84, size: 0.73, trY: 0.693, trW: 0.74, film: [98, 60], outline: [1, 1] },
      { x: 0.5, y: 0.61, w: 0.84, size: 0.8, trY: 0.676, trW: 0.76, film: [98, 60], outline: [1, 0.5] },
    ],
    elements: () => [],
    effects: [
      ['fxFilmLook', { layer: VIDEO_ONLY }],
      [FRAME, { layer: VIDEO_ONLY, x: '-1' }],
      ['transition', { in: 'Fade', inTime: '0.5', out: 'Fade', outTime: '0.5', ...BOTH }],
    ],
  },
  {
    // From the user's reference video (2026-12-25, 720 x 404), measured: black, a person cut out in black and white on the right, white text on the
    // left, everything with the same glow and in one calm heat wave (3.5 px, 2.95 s), dust that rises in front; earphones before the recitation.
    id: 'light', name: 'Light on black', wantsTranslation: true,
    arabic: { shadowOn: '0', lineSpacing: '95', maxLines: '3' }, translation: { size: '92', maxLines: '3', bold: '1', italic: '1', shadowOn: '0', gap: '2' },
    places: [
      { x: 0.313, y: 0.472, w: 0.58, size: 1, trY: 0, trW: 0.5, together: true, person: [0.754, 1.02, 0.86], intro: [0.44, 0.562, 0.64] },
      { x: 0.5, y: 0.215, w: 0.92, size: 0.75, trY: 0, trW: 0.9, together: true, person: [0.5, 1.02, 0.57], intro: [0.44, 0.555, 0.7] },
      { x: 0.5, y: 0.215, w: 0.92, size: 0.82, trY: 0, trW: 0.9, together: true, person: [0.5, 1.016, 0.7], intro: [0.45, 0.55, 0.75] },
      { x: 0.5, y: 0.26, w: 0.92, size: 1.05, trY: 0, trW: 0.9, together: true, person: [0.5, 1.012, 0.88], intro: [0.46, 0.53, 0.85] },
    ],
    elements: (p, first) => {
      // The earphones show until the recitation starts; when it starts at once there is no time for them.
      const till = Math.min(4.6, (first ?? 5) - 0.3), intro = till >= 1.5, [x, bottom, high] = p.person!, [y, lineY, size] = p.intro!;
      return [
        { kind: 'logo', part: 'person', mediaAssetId: PERSON, x, y: bottom, size: high, start: intro ? till + 0.2 : 0, tint: true, color: '#FFFFFF', shadow: false, fadeIn: 0.7, fadeOut: 0.7, layer: 4 },
        ...(intro ? [{ kind: 'logo', part: 'earphones', mediaAssetId: EARPHONES, x: 0.5, y, size, start: Math.min(0.5, till / 6), end: till, shadow: false, fadeIn: 0.9, fadeOut: 0.8, layer: 5 },
          { kind: 'text', part: 'hint', text: HINT, x: 0.5, y: lineY, size: size * 0.9, opacity: 0.6, start: Math.min(0.5, till / 6), end: till, shadow: false, fadeIn: 0.9, fadeOut: 0.8, layer: 6 }] as const : []),
      ];
    },
    rows: { fxDust: 1, nvHeatWave: 2, nvGlow: 3, nvFillColor: 7 },
    effects: [
      ['nvFillColor', { layer: VIDEO_ONLY, fill_color2: '#000000', fill_blend: 'Alpha' }],
      ['nvGlow', { layer: TOGETHER, scattering: '7.5', low: '0.3', high: '1', intensity: '0.3', color: '#FFFFFF' }],
      ['nvHeatWave', { layer: TOGETHER, form: 'Even', speed: '0.5', scale: '1', amplitude: '0.009' }],
      ['fxDust', { layer: TOGETHER, amount: '60' }],
      ['transition', { in: 'Fade', inTime: '0.6', out: 'Fade', outTime: '0.6', ...BOTH }],
    ],
  },
  {
    // The user's own idea (2026-12-26): only the ayah and its translation in the middle, stock footage behind them that changes with every ayah.
    id: 'footage', name: 'Changing footage', wantsTranslation: true, footage: { set: 'Nature', look: { dark: 45 } },
    arabic: { maxLines: '3', shadowOn: '1', shadowBlur: '14', shadowDistance: '1' }, translation: { size: '100', maxLines: '4', shadowOn: '1', shadowBlur: '10', shadowDistance: '1' },
    places: [
      { x: 0.5, y: 0.5, w: 0.8, size: 1.3, trY: 0, trW: 0.7, together: true },
      { x: 0.5, y: 0.5, w: 0.88, size: 0.95, trY: 0, trW: 0.82, together: true },
      { x: 0.5, y: 0.5, w: 0.88, size: 1, trY: 0, trW: 0.82, together: true },
      { x: 0.5, y: 0.5, w: 0.9, size: 1.15, trY: 0, trW: 0.84, together: true },
    ],
    elements: () => [],
    effects: [
      ['transition', { in: 'Fade', inTime: '0.5', out: 'Fade', outTime: '0.4', ...BOTH }],
    ],
  },
  {
    // From the user's three reference videos (@f_ahmy2, 2026-12-27): a camera that flies along the ayah, the words coming as they are recited.
    id: 'cinema', name: 'Moving camera', wantsTranslation: true, footage: { set: 'Nature', look: { dark: 38, contrast: 22, colour: -10, change: 'black', length: 0.6 } }, tv: true,
    arabic: { shadowOn: '1', shadowColor: '#FFFFFF', shadowBlur: '9', shadowDistance: '0', ayahSign: "Script's sign" }, translation: { maxLines: '3' },
    places: [
      { x: 0.5, y: 0.5, w: 0.9, size: 1, trY: 0, trW: 0.7, together: true }, { x: 0.5, y: 0.5, w: 0.9, size: 1, trY: 0, trW: 0.82, together: true },
      { x: 0.5, y: 0.5, w: 0.9, size: 1, trY: 0, trW: 0.82, together: true }, { x: 0.5, y: 0.5, w: 0.9, size: 1, trY: 0, trW: 0.84, together: true },
    ],
    elements: () => [],
    effects: [
      ['fxFilm', { layer: TOGETHER, strength: '45', amount: '35', grain: '25' }],
      ['fxVignette', { layer: VIDEO_ONLY, amount: '70' }],
      ['transition', { in: 'Fade', inTime: '0.35', out: 'Fade', outTime: '0.3', ...BOTH }],
      ['words', { follow: 'On', followZoom: '600', followMove: 'Film camera', followLine: 'On', followOthers: 'Come when recited', followBack: 'Moves with the text', followDepth: '80', followWords: 'On', followBlur: '60', followEnd: '1', followTr: 'Hidden' }],
    ],
  },
];
/** Height of a picture for its width. */
const tall = (doc: ProjectDocument, id: string): number => { const m = findMedia(doc, id); return m?.pixelWidth ? m.pixelHeight / m.pixelWidth : 1; };
/** A person stands: as high as asked (in short sides) and with the feet at `bottom`, whatever shape the picture has. */
function stand(doc: ProjectDocument, e: ProjectElement, high: number, bottom: number): void {
  const k = tall(doc, e.mediaAssetId), side = Math.min(1, ratioOf(doc.metadata.aspectRatio)); // short side / height
  e.high = high;
  e.size = Math.min(4, Math.max(0.2, high / k / 0.22));
  e.y = bottom - (e.size * 0.22 * k * side) / 2;
}
/** Another picture in its place; a person keeps height and feet. */
export function changePicture(doc: ProjectDocument, e: ProjectElement, id: string): void {
  if (e.part === 'person') {
    const side = Math.min(1, ratioOf(doc.metadata.aspectRatio)), now = e.size * 0.22 * tall(doc, e.mediaAssetId), bottom = e.y + (now * side) / 2;
    e.mediaAssetId = id;
    stand(doc, e, e.size >= 4 && e.high ? e.high : now, bottom);
  } else e.mediaAssetId = id;
}
/** When the first caption starts on the timeline. */
export function firstCaption(doc: ProjectDocument): number | null {
  let first: number | null = null;
  for (const c of [...doc.videoClips, ...doc.audioClips]) for (const k of doc.manualCaptions) {
    const t = c.timelineStart + k.start - c.sourceIn;
    if (k.mediaId === c.id && k.kind !== CapKind.Silence && k.end > c.sourceIn && t < clipEnd(c)) first = Math.min(first ?? Infinity, Math.max(c.timelineStart, t));
  }
  return first;
}
const madeOwn = (e: ProjectElement): boolean => (e.kind === 'logo' ? !builtIn(e.mediaAssetId) : e.text !== HINT);
const dropOwnLooks = (doc: ProjectDocument): void => {
  for (const c of doc.manualCaptions) { c.arabicStyle = overrides(); c.translationStyle = overrides(); c.overlayStyle = overrides(); }
};
/** The television at both ends comes and goes with the template that has it; fades the user set stay. */
function televise(doc: ProjectDocument, t: Template, before: Template | undefined): void {
  if (t.tv && !doc.ends.fadeIn && !doc.ends.fadeOut) doc.ends = { ...doc.ends, fadeIn: 0.8, fadeOut: 0.6, tv: true };
  else if (!t.tv && before?.tv && doc.ends.tv) { const { tv: _, ...ends } = doc.ends; doc.ends = { ...ends, fadeIn: 0, fadeOut: 0 }; }
}
/** Replaces the whole look for every caption. The caller makes it one undo step. */
export function applyTemplate(doc: ProjectDocument, t: Template, english: number): void {
  const p = t.places[nearShape(doc.metadata.aspectRatio)] ?? t.places[0]!, things = t.elements(p, firstCaption(doc)), before = TEMPLATES.find(x => x.id === doc.templateId);
  const names = [things, before?.elements(before.places[0]!) ?? []].some(l => l.some(e => e.kind === 'surah')); // a surah name goes only for a new one, or with the template it came from
  doc.captionLook = { arabic: styleFrom({ ...t.arabic, ...(p.outline ? { outlineWidth: String(p.outline[0]) } : {}) }, 'arabic'), translation: styleFrom({ ...t.translation, ...(p.outline ? { outlineWidth: String(p.outline[1]) } : {}) }, 'translation'), translationId: doc.captionLook.translationId || (t.wantsTranslation ? english : 0) };
  dropOwnLooks(doc);
  doc.overlays = [];
  for (const [type, values, mask] of t.effects) {
    if (type !== 'transition' && type !== 'words') setEffect(doc, type, true);
    if (effectDef(type)!.section === 'video') setLayer(doc, type, values['layer'] ?? VIDEO_ONLY); else if (type === 'transition') writeEffect(doc, type, 'layer', TEXT_ONLY); // made for text that stands still
    for (const [k, v] of Object.entries(values)) writeEffect(doc, type, k, v);
    if (type === FRAME && p.film) { writeEffect(doc, type, 'wide', String(p.film[0])); writeEffect(doc, type, 'high', String(p.film[1])); }
    const o = doc.overlays.find(x => x.type === type);
    if (o && t.rows?.[type] !== undefined) o.layer = t.rows[type]!;
    if (o && mask) o.mask = { ...mask };
    else if (o && type === 'nvRaindropPro' && p.clear) o.mask = { ...newMask('ellipse'), x: p.clear[0], y: p.clear[1], w: p.clear[2], h: p.clear[3], feather: 0.3, invert: true }; // everywhere but on the words
  }
  placeAll(doc, { ...doc.captionPlacement, centerX: p.x, centerY: p.y, width: p.w, scale: p.size, trDetached: !p.together, trX: p.x, trY: p.trY, trWidth: p.trW, trScale: p.size });
  const name = doc.elements.find(e => e.kind === 'surah')?.surah ?? 0; // the surah somebody chose stays chosen
  const parts = doc.elements.filter(e => e.part), made = things.map(e => { // what the user put into a part of a template stays in it
    const x: ProjectElement = { ...newElement(e.kind!), ...e, made: t.id, ...(e.kind === 'surah' ? { surah: name } : {}) }, old = parts.find(q => q.part && q.part === x.part && madeOwn(q));
    if (old) Object.assign(x, { text: old.text, mediaAssetId: old.mediaAssetId, ...(old.cutFrom ? { cutFrom: old.cutFrom } : {}) });
    if (x.part === 'person') stand(doc, x, x.size, x.y);
    return x;
  });
  doc.elements = [...doc.elements.filter(e => !(names && e.kind === 'surah') && !(e.mediaAssetId === FLOWER && !e.part) && !(e.part && (!madeOwn(e) || things.some(x => x.part === e.part)))), ...made];
  // Footage somebody added themself stays; what a template brought goes with it. Put on again, the set and the own clips stay chosen.
  if (t.footage) doc.footage = { ...newFootage(doc.footage?.set ?? t.footage.set, t.id, t.footage.look), own: doc.footage?.own ?? [] }; else if (doc.footage?.made) doc.footage = null;
  televise(doc, t, before);
  doc.templateId = t.id;
  look.touch();
}

/** The surah name a template brings, by its own first place. */
const bringsSurah = (id: string): boolean => { const t = TEMPLATES.find(x => x.id === id); return !!t?.elements(t.places[0]!).some(e => e.kind === 'surah'); };
/** Brought by the template that is on (older projects: known by what it is). */
export const brought = (doc: ProjectDocument, e: ProjectElement): boolean => !!e.made || !!e.part || e.mediaAssetId === FLOWER || (e.kind === 'surah' && bringsSurah(doc.templateId));
/** What the template that is on put into the project and is still there: its elements, its effects (keys), stock clips. */
export function addedBy(doc: ProjectDocument): { elements: ProjectElement[]; effects: string[]; transition: boolean; footage: boolean } {
  const t = TEMPLATES.find(x => x.id === doc.templateId), has = (type: string) => !!t && (t.effects.some(x => x[0] === type) || (type === 'fxOldFilm' && t.id === 'film'));
  return { elements: t ? doc.elements.filter(e => brought(doc, e)) : [], effects: activeEffects(doc).filter(k => has(effectType(k)) && !k.includes('~')), transition: has('transition'), footage: !!t && !!doc.footage?.made };
}
/** Keeps how the template that is on looks now, with everything the user changed. */
export function leaveTemplate(doc: ProjectDocument): void {
  const { templateId: id, captionLook, captionPlacement, overlays, elements, footage } = doc;
  if (!id) return;
  const captions = doc.manualCaptions.map(({ id, arabicStyle, translationStyle, overlayStyle, hasPlacement, placement }) => ({ id, arabicStyle, translationStyle, overlayStyle, hasPlacement, placement }));
  doc.templateLooks = [...doc.templateLooks.filter(l => l.id !== id), clone({ id, captionLook, captionPlacement, overlays, elements: elements.filter(e => brought(doc, e)), footage: footage?.made ? footage : null, captions })];
}
/** Chosen by the user: as it was left the last time, else as it was made. The one that is on stays exactly as it is. */
export function chooseTemplate(doc: ProjectDocument, t: Template, english: number): void {
  if (doc.templateId === t.id) return;
  leaveTemplate(doc);
  const was: TemplateLook | undefined = clone(doc.templateLooks.find(l => l.id === t.id));
  if (!was) { applyTemplate(doc, t, english); return; }
  const mine = doc.elements.filter(e => !brought(doc, e)), parts = doc.elements.filter(e => e.part && madeOwn(e));
  doc.captionLook = { ...was.captionLook, translationId: doc.captionLook.translationId || was.captionLook.translationId };
  doc.captionPlacement = was.captionPlacement;
  doc.overlays = was.overlays;
  dropOwnLooks(doc);
  for (const c of doc.manualCaptions) { const { id: _, ...own } = was.captions.find(x => x.id === c.id) ?? { id: '', hasPlacement: false, placement: null }; Object.assign(c, own); }
  for (const e of was.elements) { const now = parts.find(q => q.part === e.part); if (now && !madeOwn(e)) { if (e.part === 'person') { doc.elements = [...mine, ...was.elements]; changePicture(doc, e, now.mediaAssetId); if (now.cutFrom) e.cutFrom = now.cutFrom; } else Object.assign(e, { text: now.text, mediaAssetId: now.mediaAssetId }); } }
  doc.elements = [...mine, ...was.elements];
  if (was.footage || doc.footage?.made) doc.footage = was.footage ?? null;
  televise(doc, t, TEMPLATES.find(x => x.id === doc.templateId));
  doc.templateId = t.id;
  look.touch();
}
/** Back to how it was made. What the user put into its parts (the person's picture, own words) stays, as do own texts. */
export function originalTemplate(doc: ProjectDocument, t: Template, english: number): void {
  doc.templateLooks = doc.templateLooks.filter(l => l.id !== t.id);
  applyTemplate(doc, t, english);
}

// ---------------------------------------------------------------- the user's own presets
export interface Preset {
  id: string; name: string; captionLook: ProjectDocument['captionLook']; overlays: OverlayEffect[]; captionPlacement: Placement; captionScript: number; elements: ProjectElement[]; footage?: Footage | null;
}
export const capturePreset = (doc: ProjectDocument, name: string): Preset => clone({
  id: newId(), name: name.trim().slice(0, 40) || 'My look', captionLook: doc.captionLook, overlays: doc.overlays, captionPlacement: doc.captionPlacement,
  footage: doc.footage && { ...doc.footage, own: [], hand: {}, set: doc.footage.set === OWN ? SETS[0]! : doc.footage.set }, captionScript: doc.captionScript, elements: doc.elements.filter(e => e.kind !== 'logo' || builtIn(e.mediaAssetId) || e.part === 'person').map(e => (builtIn(e.mediaAssetId) || e.kind !== 'logo' ? e : { ...e, mediaAssetId: PERSON, cutFrom: '' })),
});
export function applyPreset(doc: ProjectDocument, preset: Preset): void {
  leaveTemplate(doc);
  const p = clone(preset);
  openCameras(p.overlays, [...doc.videoClips, ...doc.audioClips].reduce((n, c) => Math.max(n, clipEnd(c)), 0) || 10);
  if (p.footage) doc.footage = { ...openFootage(p.footage)!, own: doc.footage?.own ?? [] }; else if (doc.footage?.made) doc.footage = null;
  doc.captionLook = p.captionLook;
  doc.captionScript = p.captionScript;
  dropOwnLooks(doc);
  doc.overlays = p.overlays;
  placeAll(doc, p.captionPlacement);
  const person = doc.elements.find(e => e.part === 'person' && madeOwn(e)), takes = !!person && p.elements.some(e => e.part === 'person'); // the user's person steps into the preset's place
  doc.elements = [...doc.elements.filter(e => e.kind === 'logo' && !builtIn(e.mediaAssetId) && !(takes && e === person)), ...p.elements.map(e => ({ ...e, id: newId() }))];
  if (takes) for (const e of doc.elements) if (e.part === 'person') { changePicture(doc, e, person!.mediaAssetId); if (person!.cutFrom) e.cutFrom = person!.cutFrom; }
  doc.templateId = '';
  look.touch();
}

// ---------------------------------------------------------------- elements (surah name, reciter, own text, logo)
export const ELEMENT_LABEL = { surah: 'Surah name', reciter: 'Reciter', text: 'Text', logo: 'Logo' } as const;
export function newElement(kind: ProjectElement['kind']): ProjectElement {
  const e: ProjectElement = {
    id: newId(), kind, text: '', arabic: '', surah: 0, showArabic: true, showLatin: true, mediaAssetId: '', start: 0, end: -1,
    x: 0.5, y: 0.12, size: 1, opacity: 1, color: '#FFFFFF', font: 'Default', bold: false, shadow: true,
  };
  if (kind === 'reciter') Object.assign(e, { y: 0.88, size: 0.9, opacity: 0.85 });
  if (kind === 'logo') Object.assign(e, { x: 0.88, y: 0.08, size: 0.6, shadow: false });
  if (kind === 'text') Object.assign(e, { y: 0.25, text: 'Your text' });
  return e;
}
/** Its own choice, else the first captioned ayah's surah (0 = none yet). */
export const surahOf = (doc: ProjectDocument, e: ProjectElement): number =>
  e.surah >= 1 && e.surah <= 114 ? e.surah : doc.manualCaptions.find(c => c.kind === CapKind.Words && c.surah >= 1)?.surah ?? 0;
/** How much of a thing that comes and goes is there, 0..1. videoEnd = where it stops when it shows to the end. */
export function elementLight(e: ProjectElement, t: number, videoEnd: number): number {
  const k = Math.min(1, e.fadeIn ? (t - e.start) / e.fadeIn : 1, e.fadeOut ? ((e.end < 0 ? videoEnd : e.end) - t) / e.fadeOut : 1);
  return k <= 0 ? 0 : k * k * (3 - 2 * k);
}
export const elementShows = (e: ProjectElement, t: number): boolean => t >= e.start && (e.end < 0 || t < e.end);
