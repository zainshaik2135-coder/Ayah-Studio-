// Quran text, scripts, translations and fonts. All text comes from the app's verified data files, never from anywhere else;
// a file that fails its check is refused, never guessed. Page fonts load one mushaf page at a time.
import { BISMILLAH, CapKind, phraseByKey, type Caption } from '../model/document.ts';
import { TapText, wordCount, writtenWords, type Written } from '../rules/captions.ts';

const AYAHS = 6236;
export interface Surah { number: number; nameArabic: string; transliteration: string; nameEnglish: string; ayahCount: number; ayahs: { ayah: number; text: string; wordCount: number }[] }
interface ScriptAyah { s: number; a: number; w: string[]; p?: number[]; c?: number[]; m: string; mp: number; /** Riwayat: an ayah of their own ends after word k. */ e?: [number, string][] }
export interface TranslationInfo { id: number; name: string; author: string; language: string; rtl: boolean; font: string; wbw: string }

/** From 4 on web only: the app shows such a project in QPC V2. 7 draws the verified text itself, the others have a data file. */
export const SCRIPTS = [
  { id: 3, name: 'QPC V2 (1421)' }, { id: 2, name: 'QPC V1 (1405)' }, { id: 7, name: 'Uthmanic Hafs' }, { id: 4, name: 'Digital Khatt, new Madinah' },
  { id: 5, name: 'Digital Khatt, old Madinah' }, { id: 1, name: 'IndoPak Nastaleeq' }, { id: 6, name: 'Digital Khatt, IndoPak' },
  { id: 11, name: 'Warsh' }, { id: 12, name: 'Qalun' }, { id: 13, name: 'Ad-Duri' }, { id: 14, name: 'As-Susi' }, { id: 15, name: "Shu'bah" }, { id: 16, name: 'Al-Bazzi' }, { id: 17, name: 'Qunbul' },
] as const;
/** Another reading than Hafs: its own words and its own ayah numbers (Tools/build-riwayat.py), never drawn in Hafs's place or font. */
export const isRiwayah = (script: number): boolean => script > 10;
export type ScriptId = (typeof SCRIPTS)[number]['id'];
export const scriptOf = (stored: number): ScriptId => SCRIPTS.find(s => s.id === stored)?.id ?? 3;
const SCRIPT_FILE = { 1: 'indopak', 2: 'qpc-v1', 3: 'qpc-v2', 4: 'dk-v2', 5: 'dk-v1', 6: 'dk-indopak', 7: '', 11: 'rw-warsh', 12: 'rw-qalun', 13: 'rw-duri', 14: 'rw-susi', 15: 'rw-shubah', 16: 'rw-bazzi', 17: 'rw-qunbul' } as const;
/** Scripts of one font. The others have a font for every mushaf page. */
const ONE_FONT: Partial<Record<number, string>> = { ...SCRIPT_FILE, 2: undefined, 3: undefined, 7: 'hafs' };
/** Space between words in em: IndoPak's own space; page fonts have almost none, 0.1 reads like a printed line. */
export const gapEm = (script: number): number => (script === 1 ? 0.295 : ONE_FONT[script] ? 0.25 : 0.1);

/** 37:130 writes one mushaf word (il yasin) as two in the plain text: its place among the words. The only such ayah. */
const JOINED: Record<number, number> = { 37130: 2 };

/** The IndoPak file cuts these 8 ayahs in the wrong place: one word stands as two pieces and a later piece holds two words, so the
    count fits and every word between is one off. [first half, the piece with two words]; letters and marks stay as they are. */
const RECUT: Record<number, [number, number]> = {
  56045: [3, 4], 59004: [0, 11], 65010: [8, 14], 74046: [0, 3], 93007: [1, 2], 103003: [3, 8], 107003: [0, 4], 109005: [0, 4],
};
function recut(d: ScriptAyah): ScriptAyah {
  const at = RECUT[d.s * 1000 + d.a];
  if (!at || !d.c) return d;
  const w = [...d.w], c = [...d.c], [half, two] = at;
  c[two] = 2;
  w.splice(half, 2, w[half]! + w[half + 1]!);
  c.splice(half, 1);
  return { ...d, w, c };
}

/** One drawn word: its text and the font family that draws it. */
export interface Run { text: string; font: string; marker: boolean; basmala?: boolean; /** The number a marker shows. */ n?: number }

async function json<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
  return (await r.json()) as T;
}
async function gz<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok || !r.body) throw new Error(`Could not load ${path} (${r.status})`);
  return (await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()) as T;
}
function once<K, V>(load: (key: K) => Promise<V>): (key: K) => Promise<V> {
  const kept = new Map<K, Promise<V>>();
  return key => {
    let p = kept.get(key);
    if (!p) { p = load(key); kept.set(key, p); p.catch(() => kept.delete(key)); } // a failed load may be tried again
    return p;
  };
}

// ---------------------------------------------------------------- fonts
/** Bumped when a font arrives: whatever is drawn with it is drawn again. */
export const fonts = { version: 0, onload: new Set<() => void>() };
const ready = new Set<string>(), asked = new Set<string>(), failed = new Set<string>();
function urlOf(family: string): string {
  const page = /^qpc-v([12])-(\d+)$/.exec(family);
  if (page) return `fonts/pages/qpc-v${page[1]}/p${page[2]}.woff2`;
  if (family.startsWith('tr-')) return `fonts/translation/${family.slice(3)}.woff2`;
  return `fonts/${family}.woff2`;
}
const loadFont = once(async (family: string): Promise<void> => {
  // The real Copperplate where the device has it (Windows with Office, Apple); else our light cut of a free one.
  const own = family === 'tr-copper-Regular' ? ['Copperplate Gothic Light', 'CopperplateGothic-Light', 'Copperplate-Light', 'Copperplate Light'].map(n => `local("${n}"), `).join('') : '';
  const face = new FontFace(family, `${own}url(${urlOf(family)})`);
  await face.load();
  document.fonts.add(face);
  ready.add(family);
  failed.delete(family);
  fonts.version++;
  fonts.onload.forEach(f => f());
});
/** True when the font can draw now; asks for it otherwise. */
export function fontReady(family: string): boolean {
  if (ready.has(family)) return true;
  if (!asked.has(family)) {
    asked.add(family);
    loadFont(family).catch(() => { failed.add(family); setTimeout(() => asked.delete(family), 5000); });
  }
  return false;
}
export const needFonts = (families: Iterable<string>): Promise<unknown> => Promise.all([...new Set(families)].map(f => loadFont(f)));
export const HAFS = 'hafs', NUMBERS = 'tr-arabic-Regular', COMMON = 'quran-common', BRACKET_FONT = 'ayah-brackets', SURAH_NAME = 'surah-name';
/** How a surah's name is written. The first has the word surah as a sign of its own, the second none, the third has it in every name. */
export const NAME_STYLES = [{ value: '', label: 'Modern' }, { value: 'v1', label: 'Plain' }, { value: 'v2', label: 'Fine' }] as const;
export type NameStyle = (typeof NAME_STYLES)[number]['value'];
export const nameFont = (style: NameStyle | undefined): string => (style ? `${SURAH_NAME}-${style}` : SURAH_NAME);
export const nameText = (style: NameStyle | undefined, n: number): string =>
  !style ? String.fromCharCode(0xe000 + n) + ' \uE000' : String.fromCharCode(style === 'v2' && n === 102 ? 0xe102 : 0xe000 + n);
export const translationFont = (key: string, bold: boolean): string => `tr-${key || 'latin'}-${bold ? 'Bold' : 'Regular'}`;

// ---------------------------------------------------------------- data
class Quran {
  surahs: Surah[] = [];
  text!: TapText;
  translations: TranslationInfo[] = [];
  private first: number[] = [];
  private scripts = new Map<number, Map<number, ScriptAyah>>();
  private texts = new Map<number, string[]>();
  private words = new Map<string, { w?: string[] }[]>();
  private hafsCache = new Map<number, string[]>();
  private writtenCache = new Map<number, Written[]>();

  async load(): Promise<void> {
    const [q, t] = await Promise.all([json<{ surahs: Surah[] }>('data/quran-uthmani.json'), json<{ items: TranslationInfo[] }>('data/translations/index.json')]);
    if (q.surahs?.length !== 114 || q.surahs.reduce((n, s) => n + s.ayahs.length, 0) !== AYAHS) throw new Error('The Quran text failed its check.');
    this.surahs = q.surahs;
    let at = 0;
    this.first = q.surahs.map(s => { const f = at; at += s.ayahs.length; return f; });
    this.text = new TapText(s => this.surahs[s - 1]!.ayahs.map(a => a.text));
    this.translations = t.items;
  }
  /** The script (and translation) a project draws with. */
  readonly loadScript = once(async (script: number): Promise<void> => {
    const file = SCRIPT_FILE[scriptOf(script)];
    if (!file) return;
    const f = await json<{ ayahs: ScriptAyah[] }>(`data/scripts/${file}.json`);
    if (scriptOf(script) === 1) f.ayahs = f.ayahs?.map(recut);
    if (f.ayahs?.length !== AYAHS || !f.ayahs.every(a => (a.c?.length ? a.c.length === a.w.length && a.c.reduce((n, x) => n + x, 0) : a.w.length) === this.written(a.s, a.a).length))
      throw new Error("This script's data failed its check.");
    this.scripts.set(script, new Map(f.ayahs.map(a => [a.s * 1000 + a.a, a])));
  });
  readonly loadTranslation = once(async (id: number): Promise<void> => {
    const info = this.translation(id);
    if (!info) return;
    await Promise.all([
      gz<{ id: number; ayahs: string[] }>(`data/translations/t${id}.gz.bin`).then(f => {
        if (f.id !== id || f.ayahs?.length !== AYAHS) throw new Error('This translation failed its check.');
        this.texts.set(id, f.ayahs);
      }),
      info.wbw ? this.loadWords(info.wbw) : null,
    ]);
  });
  readonly loadWords = once(async (lang: string): Promise<void> => {
    const f = await gz<{ lang: string; ayahs: { w?: string[] }[] }>(`data/translations/wbw-${lang}.gz.bin`);
    if (f.lang !== lang || f.ayahs?.length !== AYAHS) throw new Error('The word meanings failed their check.');
    this.words.set(lang, f.ayahs);
  });

  surah(n: number): Surah | undefined { return this.surahs[n - 1]; }
  translation(id: number): TranslationInfo | undefined { return this.translations.find(t => t.id === id); }
  hafs(s: number, a: number): string[] {
    const k = s * 1000 + a;
    let w = this.hafsCache.get(k);
    if (!w) this.hafsCache.set(k, (w = this.surah(s)?.ayahs[a - 1]?.text.split(' ').filter(Boolean) ?? []));
    return w;
  }
  private ayah(script: number, s: number, a: number): ScriptAyah | undefined { return this.scripts.get(script)?.get(s * 1000 + a); }

  /** The ayah's printed words in the numbers captions store. Captions count the plain text's pieces, where a sign (rub, sajdah)
      stands alone; scripts and word meanings count printed words. This is the ONE place that goes from one to the other. */
  private written(s: number, a: number): Written[] {
    const k = s * 1000 + a;
    let w = this.writtenCache.get(k);
    if (!w) {
      w = writtenWords(this.hafs(s, a));
      const j = JOINED[k];
      if (j !== undefined) w.splice(j, 2, { ...w[j]!, last: w[j + 1]!.last });
      this.writtenCache.set(k, w);
    }
    return w;
  }
  /** The caption has the ayah's first / last word (the sign beside it may be missing). */
  starts(c: Caption): boolean { return c.kind === CapKind.Words && c.startWord <= (this.written(c.surah, c.ayah)[0]?.index ?? 0); }
  private ends(s: number, a: number, to: number): boolean { return to >= (writtenWords(this.hafs(s, a)).at(-1)?.index ?? 0); }

  /** The basmala in every script, without loading the scripts (one small file, made by tools/assets.py). */
  readonly loadSamples = once(async (_: ''): Promise<void> => { this.samples = await json<Record<string, ScriptAyah>>('data/scripts/samples.json'); });
  private samples: Record<string, ScriptAyah> = {};
  sampleFont(id: ScriptId): string { return this.family(id, this.samples[SCRIPT_FILE[id]]?.p?.[0] ?? 0); }
  /** Nothing until its own font is here. */
  sample(id: ScriptId): Run[] {
    const font = this.sampleFont(id), w = SCRIPT_FILE[id] ? this.samples[SCRIPT_FILE[id]]?.w : this.hafs(1, 1);
    return w && fontReady(font) ? w.map(text => ({ text, font, marker: false })) : [];
  }

  /** Which canonical words each written word covers (an IndoPak word may cover two). */
  private tiles(script: number, s: number, a: number): [number, number][] {
    const d = this.ayah(script, s, a);
    const w = this.written(s, a);
    if (d?.c?.length) { let at = 0; return d.c.map(n => { const f = at; at += n; return [w[f]!.first, w[at - 1]!.last]; }); }
    return w.map(x => [x.first, x.last]);
  }
  private family(script: number, page: number): string { return ONE_FONT[script] ?? (page > 0 ? `qpc-v${script === 2 ? 1 : 2}-${page}` : HAFS); }
  /** Until its page font is here, the same word is drawn from the verified Hafs text, never as another font's glyph. */
  private wordRun(script: number, s: number, a: number, k: number): Run {
    const d = this.ayah(script, s, a), font = this.family(script, d?.p?.[k] ?? 0);
    if (d && fontReady(font)) return { text: d.w[k] ?? '', font, marker: false };
    const [from, to] = this.tiles(script, s, a)[k] ?? [k, k];
    return { text: this.hafs(s, a).slice(from, to + 1).join(' '), font: HAFS, marker: false };
  }
  private range(c: Caption): { s: number; a: number; from: number; to: number } | null {
    if (c.kind === CapKind.Words) return { s: c.surah, a: c.ayah, from: c.startWord, to: c.endWord };
    if (c.kind !== CapKind.Phrase || c.phraseKey !== 'bismillah') return null;
    return { s: 1, a: 1, from: c.phraseWords ? c.startWord : 0, to: c.phraseWords ? c.startWord + c.phraseWords - 1 : 3 };
  }
  /** What a caption shows, word by word, and the ayah sign when it reaches the ayah's end. */
  runs(c: Caption, script: number): Run[] {
    const r = this.range(c);
    if (!r) {
      const words = c.kind === CapKind.Phrase ? phraseByKey(c.phraseKey)?.hafs.split(' ') ?? [] : [];
      return (c.phraseWords ? words.slice(c.startWord, c.startWord + c.phraseWords) : words).map(text => ({ text, font: HAFS, marker: false }));
    }
    const own = isRiwayah(script) ? this.ayah(script, r.s, r.a) : undefined;
    if (isRiwayah(script) && !(own && fontReady(this.family(script, 0)))) return []; // Hafs would be other words: nothing until it is here
    const mark = (text: string): Run => ({ text, font: this.family(script, 0), marker: true, n: Number(text.replace('\u06dd', '').replace(/[٠-٩]/g, x => String(x.charCodeAt(0) - 0x660))) });
    const out = this.tiles(script, r.s, r.a).flatMap(([from, to], k) => {
      if (to < r.from || from > r.to) return [];
      const stop = c.kind === CapKind.Words && to <= r.to ? own?.e?.find(x => x[0] === k) : undefined;
      return [this.wordRun(script, r.s, r.a, k), ...(stop ? [mark(stop[1])] : [])];
    });
    if (own) { if (own.m && c.kind === CapKind.Words && this.ends(r.s, r.a, r.to)) out.push(mark(own.m)); return out; }
    if (c.kind === CapKind.Words && this.ends(r.s, r.a, r.to)) {
      const d = this.ayah(script, r.s, r.a), font = this.family(script, d?.mp ?? 0);
      out.push(d && fontReady(font) ? { text: d.m, font, marker: true }
        : { text: String(r.a).replace(/\d/g, x => String.fromCharCode(0x660 + Number(x))), font: HAFS, marker: true });
    }
    return out;
  }
  /** The caption goes to the end of its ayah. */
  finishes(c: Caption): boolean { const r = this.range(c); return !!r && c.kind === CapKind.Words && this.ends(r.s, r.a, r.to); }
  /** The number sign of the caption's ayah, whether or not the ayah ends in it. */
  markerOf(c: Caption, script: number): Run {
    const r = this.range(c), last = r && this.hafs(r.s, r.a).length - 1, whole = r ? this.runs({ ...c, startWord: 0, endWord: last! }, script).filter(x => x.marker) : [];
    return whole.at(-1) ?? { text: '', font: HAFS, marker: true };
  }
  /** The recited words each drawn word covers, counted from the caption's first word. */
  units(c: Caption, script: number): [number, number][] {
    const n = wordCount(c), r = this.range(c);
    if (!r) return Array.from({ length: n }, (_, k) => [k, k]);
    return this.tiles(script, r.s, r.a).flatMap(([a, b]) => { const from = Math.max(0, a - r.from), to = Math.min(n - 1, b - r.from); return from <= to ? [[from, to] as [number, number]] : []; });
  }
  /** Every font a caption needs to be drawn as chosen (export waits for them). */
  fontsFor(c: Caption, script: number): string[] {
    const r = this.range(c);
    if (!r) return c.kind === CapKind.Phrase ? [HAFS] : [];
    const d = this.ayah(script, r.s, r.a);
    return d ? [...(d.p ?? []), d.mp].map(p => this.family(script, p)) : [HAFS];
  }

  // -------- translation
  private index(s: number, a: number): number { return this.surah(s)?.ayahs[a - 1] ? this.first[s - 1]! + a - 1 : -1; }
  /** One entry per word of the caption; a sign has none, its word's meaning stands at the word. */
  private meaning(lang: string, s: number, a: number, from: number, to: number): string[] | null {
    const w = this.words.get(lang)?.[this.index(s, a)]?.w;
    const own = this.written(s, a);
    if (w?.length !== own.length || from < 0 || to >= this.hafs(s, a).length || from > to) return null;
    const out = Array<string>(to - from + 1).fill('');
    own.forEach((x, k) => { if (x.last >= from && x.first <= to) out[Math.min(to, Math.max(from, x.index)) - from] = w[k] ?? ''; });
    return out;
  }
  /** Is this language's word list here? If not it is fetched, and drawn once it has come (as the fonts are). */
  wordsReady(lang: string): boolean {
    if (this.words.has(lang)) return true;
    if (!this.asked.has(lang)) { this.asked.add(lang); this.loadWords(lang).then(() => { fonts.version++; fonts.onload.forEach(f => f()); }, () => setTimeout(() => this.asked.delete(lang), 5000)); }
    return false;
  }
  private readonly asked = new Set<string>();
  /** What each word of the caption means, with or without a translation. */
  wordMeanings(c: Caption, lang: string): string[] | null { const r = c.kind === CapKind.Silence ? null : this.range(c); return r ? this.meaning(lang, r.s, r.a, r.from, r.to) : null; }
  /** The caption's translation line. glosses = it is made of one meaning per word; meanings = what each word of a sentence means. */
  line(c: Caption, id: number): { text: string; glosses: string[] | null; meanings: string[] | null } {
    const none = { text: '', glosses: null, meanings: null }, info = this.translation(id), r = this.range(c), texts = this.texts.get(id);
    if (!info || c.kind === CapKind.Silence) return none;
    const whole = !!r && (c.kind === CapKind.Phrase ? !c.phraseWords : this.starts(c) && this.ends(r.s, r.a, r.to));
    const meanings = r ? this.meaning(info.wbw, r.s, r.a, r.from, r.to) : null;
    if (c.translationText) return { text: c.translationText, glosses: null, meanings };
    if (!r || !texts) return none;
    const part = !whole && meanings ? meanings.filter(Boolean).join(' ') : '';
    return part ? { text: part, glosses: meanings, meanings: null } : { text: texts[this.index(r.s, r.a)] ?? '', glosses: null, meanings };
  }
}
export const quran = new Quran();
export const label = (c: Caption): string => (c.kind === CapKind.Phrase ? phraseByKey(c.phraseKey)?.label ?? 'Phrase' : c.kind === CapKind.Silence ? 'Silence' : `${quran.surah(c.surah)?.transliteration ?? c.surah} ${c.ayah}`);
export { BISMILLAH };
