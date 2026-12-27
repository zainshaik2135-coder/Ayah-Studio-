// The project document. Same field names and schema version as the Unity app (Projects/Model/*.cs), so a project can
// move between the two. Stored names, ids and keys: never rename.

export const SCHEMA_VERSION = 4;
export const DEFAULT_SCRIPT = 3;

export const Aspect = { Landscape16x9: 0, Square1x1: 1, Portrait4x5: 2, Portrait9x16: 3, /** Web only from here on. */ Landscape4x3: 4, Portrait3x4: 5, Wide2x1: 6, Cinema21x9: 7 } as const;
export type Aspect = (typeof Aspect)[keyof typeof Aspect];
export const MediaKind = { Video: 0, Audio: 1, Image: 2 } as const;
export type MediaKind = (typeof MediaKind)[keyof typeof MediaKind];
export const CapKind = { Words: 0, Phrase: 1, Silence: 2 } as const;
export type CapKind = (typeof CapKind)[keyof typeof CapKind];
export const Backdrop = { None: 0, Colour: 1, Image: 2, Video: 3 } as const;
export type Target = 'arabic' | 'translation';
export type Lane = 'video' | 'audio';

export interface StyleValue { key: string; value: string }
export interface Overrides { values: StyleValue[] }

export interface MediaAsset {
  id: string; fileName: string; playbackFileName: string; kind: MediaKind;
  durationSeconds: number; fileSizeBytes: number; pixelWidth: number; pixelHeight: number;
  /** Web only: the file's own frame rate, when known. */
  frameRate?: number;
}

export interface TimelineClip {
  id: string; mediaAssetId: string; sourceIn: number; sourceOut: number; timelineStart: number;
  layerIndex: number; volume: number; muted: boolean; transition: string; transitionLength: number;
  /** Web only: the cut's transition leaves the text alone. */
  textApart?: boolean;
  /** Web only: the colour of 'Fade to colour'. */
  transitionColour?: string;
  /** Web only: how fast it goes when (rules/transitions.ts). */ transitionEase?: string;
}
/** Web only: how the whole video begins and ends. Seconds, 0 = no fade. */
export interface VideoEnds { fadeIn: number; fadeOut: number; colour: string; textApart: boolean; /** Web only: as an old television instead of a fade. */ tv?: boolean }

export interface Placement {
  centerX: number; centerY: number; width: number; scale: number;
  trDetached: boolean; trX: number; trY: number; trWidth: number; trScale: number;
}

export interface Caption {
  id: string; kind: CapKind; mediaId: string; surah: number; ayah: number; startWord: number; endWord: number;
  phraseKey: string; phraseWords: number; start: number; end: number;
  hasPlacement: boolean; placement: Placement | null;
  arabicStyle: Overrides; translationStyle: Overrides; overlayStyle: Overrides;
  translationText: string; wordCuts: number[]; wordEnds: number[];
  /** Web only, from AI captions. Per word its letters: how many characters each has and when it starts (0..1 of the word). */
  letters?: number[][];
  /** Web only: words (counted from the first) the listening was not sure of. */
  doubts?: number[];
  /** Web only, from Nano, per word: why it is worth a look, and its madds as [counts of the rule, counts measured]. */
  notes?: (WordNote | null)[];
  /** Web only: words Nano heard here (before the next caption) that are in no caption, in media seconds. */
  left?: HeardWord[];
}
export interface WordNote { why?: string[]; madds?: [number, number][] }
export interface HeardWord { text: string; start: number; end: number }

/** book: 1..114 a surah, negative a phrase (see PHRASES), 0 none. */
export interface TapItem { book: number; word: number; thenSurah: number; thenWord: number }
export interface TapMark {
  id: number; t: number; rate: number; pass: number; shared: boolean; solo: boolean; n: number; item: TapItem;
  from: number; resized: boolean; start: number; end: number;
}
export interface Gap { start: number; end: number }
export interface TapTake {
  mediaId: string; taps: TapMark[]; gaps: Gap[]; foundGaps: Gap[]; gapsKnown: boolean; cursor: TapItem; from: number;
  size: number; group: number; ownDelay: boolean; delay: number; open: boolean; added: string;
}

/** Where an effect shows: x, y = centre (part of the canvas), w, h = size (part of its short side), angle in degrees. */
export interface EffectMask {
  shape: 'rect' | 'ellipse' | 'star' | 'heart' | 'polygon'; x: number; y: number; w: number; h: number; angle: number;
  feather: number; round: number; sides: number; opacity: number; invert: boolean;
}
export interface OverlayEffect {
  type: string; enabled: boolean; values: Overrides;
  /** Web only: another one of the same effect. Together with the type its name everywhere (`effectKey`); the first has none. */
  copy?: string;
  /** Web only. No mask = the whole picture; no times = the whole video (end -1 = to its end). */
  mask?: EffectMask | undefined; start?: number; end?: number;
  /** Web only: the row on the timeline, 0 = the top one = in front (rules/layers.ts). */
  layer?: number;
  /** Web only, the camera: its keyframes. */ path?: CameraKey[];
}
/** Web only: a view of the camera at a second of the video: its middle, how close, turned (rules/camera.ts). */
export interface CameraKey { t: number; x: number; y: number; zoom: number; angle: number }
/** Web only: a place the user gave a thing at a moment. t = seconds since the thing's start. */
export interface MovePoint { t: number; x: number; y: number; size: number; angle: number }
/** Web only (rules/moves.ts): how it comes, what it does while it is there, how it goes, and the points of its own way. */
export interface Move { in?: string; inTime?: number; out?: string; outTime?: number; loop?: string; /** Seconds a round takes. */ every?: number; power?: number; path: MovePoint[]; feel?: string }
export interface CaptionLook { arabic: Overrides; translation: Overrides; translationId: number }
export interface ProjectElement {
  id: string; kind: 'surah' | 'reciter' | 'text' | 'logo'; text: string; arabic: string; surah: number;
  showArabic: boolean; showLatin: boolean; mediaAssetId: string; start: number; end: number;
  /** Web only, surah and reciter: sizes of the two lines (1 = usual), space between them, the second line's own colour. */ arabicSize?: number; latinSize?: number; gap?: number; latinColor?: string;
  /** Web only, the surah's name: which calligraphy (none = the first one). */ nameStyle?: '' | 'v1' | 'v2';
  x: number; y: number; size: number; opacity: number; color: string; font: string; bold: boolean; shadow: boolean;
  /** Web only, pictures: degrees turned per second; drawn in `color`. */
  spin?: number; tint?: boolean;
  /** Web only: the template that brought it. */ made?: string;
  /** Web only: degrees it is turned. */ angle?: number; move?: Move;
  /** Web only: seconds it takes to come and to go; light around it, 0..2. */
  fadeIn?: number; fadeOut?: number; glow?: number;
  /** Web only, pictures: the picture before its background was removed. */
  cutFrom?: string;
  /** Web only: what it is in its template, so that what the user put there stays when a template is put on. */
  part?: 'person' | 'earphones' | 'hint';
  /** Web only, the person: the height it is meant to have, in short sides (a wide picture is too wide for it). */
  high?: number;
  /** Web only: the row on the timeline, 0 = the top one = in front (rules/layers.ts). */
  layer?: number;
}

/** Web only (rules/footage.ts): how a stock clip shows. What is not there is as usual; `Footage.look` = all clips, `Hand.look` = one. */
export interface ClipLook {
  /** Second of the clip it starts at (one clip only). */ from?: number; speed?: number;
  /** The picture: size, and where it stands, -1..1 of the room there is. */ zoom?: number; x?: number; y?: number;
  /** %. */ dark?: number; bright?: number; contrast?: number; colour?: number; warm?: number;
  /** How it comes in, and for how many seconds. */ change?: string; length?: number; ease?: string; /** Colour of a change that has one; '' = its own. */ tint?: string;
}
/** What the user did to one clip, by the clip's key. at = its own start; a key with `x` = a clip added by hand. */
export interface Hand { at?: number; gone?: true; clip?: string; look?: ClipLook; locked?: true }
/** Web only: stock clips behind the text. every = ayahs per clip, 0 = every caption, -1 = every `seconds`, -2 = never. */
export interface Footage { set: string; every: number; seconds: number; /** Another number = another order of the clips. */ seed: number; look: ClipLook; hand: Record<string, Hand>; /** Media ids. */ own: string[]; /** The template that brought it. */ made?: string }
/** The camera before 2026-12-27 went from one view to another in its time: now these are two keyframes, and it looks the same. */
export function openCameras(overlays: OverlayEffect[], videoEnd: number): void {
  for (const o of overlays) {
    if (o.type !== 'fxCamera' || o.path) continue;
    const old = (k: string, usual: number) => { const v = Number(getOv(o.values, k)); return getOv(o.values, k) !== undefined && Number.isFinite(v) ? v : usual; }, view = (side: string) => ({ x: old(side + 'X', 50) / 100, y: old(side + 'Y', 50) / 100, zoom: old(side + 'Zoom', 100) / 100, angle: old(side + 'Turn', 0) });
    const from = o.start ?? 0, whole = (o.end ?? -1) < 0, to = Math.max(from + 0.5, whole ? videoEnd || 10 : o.end!), back = !whole && getOv(o.values, 'back') !== 'Off' ? Math.min(0.8, (to - from) / 3) : 0; // 0 in a time of its own = it ended at once
    o.path = [{ t: from, ...view('from') }, { t: to - back, ...view('to') }];
    for (const side of ['from', 'to']) for (const k of ['X', 'Y', 'Zoom', 'Turn']) removeOv(o.values, side + k);
    setOv(o.values, 'come', 'Off'); // it began at once
    setOv(o.values, 'back', whole ? 'Off' : 'On');
    if (!whole) setOv(o.values, 'backTime', String(back));
    o.end = whole ? -1 : to;
  }
}
/** The first form of it (2026-12-26): `soft`, `picks`, `cuts`. */
export function openFootage(raw: unknown): Footage | null {
  const f = raw as (Footage & { soft?: boolean; picks?: Record<string, string>; cuts?: { at: number; clip: string }[] | null }) | null | undefined;
  if (!f || f.hand) return f ?? null;
  const { soft, picks, cuts, ...rest } = f, hand: Record<string, Hand> = {};
  if (cuts) cuts.forEach((c, i) => { hand[i ? 'xold' + i : 's#0'] = i ? { at: c.at, clip: c.clip } : { clip: c.clip }; }); else for (const [k, clip] of Object.entries(picks ?? {})) hand[k] = { clip };
  return { ...rest, every: cuts ? -2 : f.every, seconds: 6, seed: 0, look: { change: soft === false ? '' : 'melt' }, hand };
}
/** Web only: how the user left a template, for when it is chosen again. */
export interface TemplateLook {
  id: string; captionLook: CaptionLook; captionPlacement: Placement; overlays: OverlayEffect[]; elements: ProjectElement[];
  footage?: Footage | null;
  captions: Pick<Caption, 'id' | 'arabicStyle' | 'translationStyle' | 'overlayStyle' | 'hasPlacement' | 'placement'>[];
}
export interface ProjectDocument {
  schemaVersion: number;
  metadata: { id: string; name: string; aspectRatio: Aspect; createdAtUnixMs: number; updatedAtUnixMs: number };
  media: MediaAsset[];
  videoClips: TimelineClip[];
  ends: VideoEnds;
  audioClips: TimelineClip[];
  captions: unknown[];
  manualCaptions: Caption[];
  tapTakes: TapTake[];
  activeCaptionMediaId: string;
  captionPlacement: Placement;
  captionBackdrop: { kind: number; colour: { r: number; g: number; b: number }; mediaAssetId: string; /** Web only, a video or picture of another shape than the canvas: it fills it (its sides are cut), or the bars show it blurred. */ cover?: boolean; blur?: boolean };
  captionLook: CaptionLook;
  overlays: OverlayEffect[];
  elements: ProjectElement[];
  footage: Footage | null;
  templateId: string;
  templateLooks: TemplateLook[];
  captionScript: number;
  /** Web only: made from a client's job; the finished video can go back to them. */
  job?: { id: string; owner: string; client: string };
}

export const newId = (): string => crypto.randomUUID().replaceAll('-', '');
export const clone = <T>(v: T): T => structuredClone(v);

export const overrides = (): Overrides => ({ values: [] });
export const getOv = (o: Overrides | null | undefined, key: string): string | undefined => o?.values.find(v => v.key === key)?.value;
export function setOv(o: Overrides, key: string, value: string): void {
  const v = o.values.find(x => x.key === key);
  if (v) v.value = value; else o.values.push({ key, value });
}
export function removeOv(o: Overrides | null | undefined, key: string): void {
  if (o) o.values = o.values.filter(v => v.key !== key);
}

export const placement = (): Placement => ({
  centerX: 0.5, centerY: 0.72, width: 0.9, scale: 1, trDetached: false, trX: 0.5, trY: 0.85, trWidth: 0.9, trScale: 1,
});
export const newCaption = (init: Partial<Caption> = {}): Caption => ({
  id: '', kind: CapKind.Words, mediaId: '', surah: 0, ayah: 0, startWord: 0, endWord: 0, phraseKey: '', phraseWords: 0,
  start: 0, end: 0, hasPlacement: false, placement: null, arabicStyle: overrides(), translationStyle: overrides(),
  overlayStyle: overrides(), translationText: '', wordCuts: [], wordEnds: [], ...init,
});
export const newClip = (init: Partial<TimelineClip>): TimelineClip => ({
  id: newId(), mediaAssetId: '', sourceIn: 0, sourceOut: 0, timelineStart: 0, layerIndex: 0, volume: 1, muted: false,
  transition: '', transitionLength: 0.6, ...init,
});
export const NO_ITEM: TapItem = Object.freeze({ book: 0, word: 0, thenSurah: 0, thenWord: 0 });
export const newTake = (mediaId: string): TapTake => ({
  mediaId, taps: [], gaps: [], foundGaps: [], gapsKnown: false, cursor: { ...NO_ITEM }, from: 0, size: 1, group: 1,
  ownDelay: false, delay: 0, open: true, added: '',
});

export function newProject(name: string, now = Date.now()): ProjectDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    metadata: { id: newId(), name: name.trim(), aspectRatio: Aspect.Portrait9x16, createdAtUnixMs: now, updatedAtUnixMs: now },
    media: [], videoClips: [], ends: { fadeIn: 0, fadeOut: 0, colour: '#000000', textApart: false }, audioClips: [], captions: [], manualCaptions: [], tapTakes: [], activeCaptionMediaId: '',
    captionPlacement: placement(), captionBackdrop: { kind: Backdrop.Colour, colour: { r: 0, g: 0, b: 0 }, mediaAssetId: '' },
    captionLook: { arabic: overrides(), translation: overrides(), translationId: 0 }, overlays: [], elements: [],
    footage: null, templateId: '', templateLooks: [], captionScript: DEFAULT_SCRIPT,
  };
}

/** Fills what an older (or the phone's) document lacks; refuses what it cannot understand. Never changes user data silently. */
export function openDocument(raw: unknown): ProjectDocument {
  const d = raw as Partial<ProjectDocument> | null;
  if (!d || typeof d !== 'object' || !d.metadata?.id) throw new Error('This project file is damaged.');
  if (!(typeof d.schemaVersion === 'number' && d.schemaVersion > 0)) throw new Error('This project file is damaged.');
  if (d.schemaVersion > SCHEMA_VERSION) throw new Error('This project was made with a newer version of Ayah Studio.');
  const base = newProject('x');
  const doc = { ...base, ...d } as ProjectDocument;
  for (const key of ['media', 'videoClips', 'audioClips', 'captions', 'manualCaptions', 'tapTakes', 'overlays', 'elements', 'templateLooks'] as const)
    if (!Array.isArray(doc[key])) (doc as unknown as Record<string, unknown>)[key] = [];
  doc.captionPlacement = { ...placement(), ...d.captionPlacement };
  doc.captionBackdrop = { ...base.captionBackdrop, ...d.captionBackdrop };
  doc.captionLook = { ...base.captionLook, ...d.captionLook };
  doc.ends = { ...base.ends, ...d.ends };
  doc.videoClips = doc.videoClips.map(c => ({ ...newClip({}), ...c }));
  doc.audioClips = doc.audioClips.map(c => ({ ...newClip({}), ...c }));
  doc.manualCaptions = doc.manualCaptions.map(c => ({ ...newCaption(), ...c }));
  doc.tapTakes = doc.tapTakes.map(t => ({ ...newTake(t.mediaId), ...t }));
  if (doc.schemaVersion < 4 && !(doc.captionScript > 0)) doc.captionScript = DEFAULT_SCRIPT;
  doc.footage = openFootage(doc.footage);
  const end = [...doc.videoClips, ...doc.audioClips].reduce((n, c) => Math.max(n, clipEnd(c)), 0);
  openCameras(doc.overlays, end);
  for (const l of doc.templateLooks) { openCameras(l.overlays ?? [], end); if (l.footage) l.footage = openFootage(l.footage); }
  doc.schemaVersion = SCHEMA_VERSION;
  return doc;
}

export const findMedia = (doc: ProjectDocument, id: string | null | undefined): MediaAsset | undefined =>
  id ? doc.media.find(m => m.id === id) : undefined;
export const duration = (c: TimelineClip): number => Math.max(0, c.sourceOut - c.sourceIn);
export const clipEnd = (c: TimelineClip): number => c.timelineStart + duration(c);
export const gain = (c: TimelineClip): number => (c.muted ? 0 : Math.max(0, Math.min(1, c.volume)));

/** The phrases a caption can be besides ayah words. Same texts as the app's CaptionPhrases.cs. */
export interface Phrase { key: string; book: number; label: string; hafs: string; prayer: boolean }
export const AUZU = -1, BISMILLAH = -2;
export const PHRASES: readonly Phrase[] = [
  { key: 'auzubillah', book: AUZU, label: "A'udhu", hafs: 'أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيۡطَٰنِ ٱلرَّجِيمِ', prayer: false },
  { key: 'bismillah', book: BISMILLAH, label: 'Bismillah', hafs: '', prayer: false },
  { key: 'amin', book: -3, label: 'Amin', hafs: 'ءَامِين', prayer: true },
  { key: 'takbir', book: -4, label: 'Takbir', hafs: 'ٱللَّهُ أَكۡبَرُ', prayer: true },
  { key: 'tahmid', book: -5, label: "Sami'Allah", hafs: 'سَمِعَ ٱللَّهُ لِمَنۡ حَمِدَهُۥ', prayer: true },
  { key: 'taslim', book: -6, label: 'Taslim', hafs: 'ٱلسَّلَٰمُ عَلَيۡكُمۡ وَرَحۡمَةُ ٱللَّهِ', prayer: true },
  { key: 'sadaqa', book: -7, label: 'Sadaq Allah', hafs: 'صَدَقَ ٱللَّهُ ٱلۡعَظِيمُ', prayer: true },
];
export const phraseByKey = (key: string): Phrase | undefined => PHRASES.find(p => p.key === key);
export const phraseByBook = (book: number): Phrase | undefined => PHRASES.find(p => p.book === book);
export const phraseWordCount = (p: Phrase | undefined): number => (!p || !p.hafs ? 4 : p.hafs.split(' ').length);
