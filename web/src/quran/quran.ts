// Quran text, scripts, translations and fonts. All text comes from the app's verified data files, never from anywhere else;
// a file that fails its check is refused, never guessed. Page fonts load one mushaf page at a time.
import { BISMILLAH, CapKind, phraseByKey, type Caption } from '../model/document.ts';
import { TapText, wordCount } from '../rules/captions.ts';

const AYAHS = 6236;
export interface Surah { number: number; nameArabic: string; transliteration: string; nameEnglish: string; ayahCount: number; ayahs: { ayah: number; text: string; wordCount: number }[] }
interface ScriptAyah { s: number; a: number; w: string[]; p?: number[]; c?: number[]; m: string; mp: number }
export interface TranslationInfo { id: number; name: string; author: string; language: string; rtl: boolean; font: string; wbw: string }

export const SCRIPTS = [{ id: 3, name: 'QPC V2 (1421)' }, { id: 2, name: 'QPC V1 (1405)' }, { id: 1, name: 'IndoPak Nastaleeq' }] as const;
export const scriptOf = (stored: number): 1 | 2 | 3 => (stored === 1 || stored === 2 ? stored : 3);
const SCRIPT_FILE = { 1: 'indopak', 2: 'qpc-v1', 3: 'qpc-v2' } as const;
/** Space between words in em: IndoPak's own space; page fonts have almost none, 0.1 reads like a printed line. */
export const gapEm = (script: number): number => (script === 1 ? 0.295 : 0.1);

/** One drawn word: its text and the font family that draws it. */
export interface Run { text: string; font: string; marker: boolean; basmala?: boolean }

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
export const HAFS = 'hafs', NUMBERS = 'tr-arabic-Regular', COMMON = 'quran-common', SURAH_NAME = 'surah-name';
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
    const f = await json<{ ayahs: ScriptAyah[] }>(`data/scripts/${SCRIPT_FILE[scriptOf(script)]}.json`);
    if (f.ayahs?.length !== AYAHS) throw new Error("This script's data failed its check.");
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
  private readonly loadWords = once(async (lang: string): Promise<void> => {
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

  /** Which canonical words each written word covers (an IndoPak word may cover two). */
  private tiles(script: number, s: number, a: number): [number, number][] {
    const d = this.ayah(script, s, a);
    if (d?.c?.length && d.c.length === d.w.length) { let at = 0; return d.c.map(n => { const f = at; at += Math.max(1, n); return [f, at - 1]; }); }
    return this.hafs(s, a).map((_, i) => [i, i]);
  }
  private family(script: number, page: number): string { return script === 1 ? 'indopak' : page > 0 ? `qpc-v${script === 2 ? 1 : 2}-${page}` : HAFS; }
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
    const out = this.tiles(script, r.s, r.a).flatMap(([from, to], k) => (to < r.from || from > r.to ? [] : [this.wordRun(script, r.s, r.a, k)]));
    if (c.kind === CapKind.Words && r.to >= this.hafs(r.s, r.a).length - 1) {
      const d = this.ayah(script, r.s, r.a), font = this.family(script, d?.mp ?? 0);
      out.push(d && fontReady(font) ? { text: d.m, font, marker: true }
        : { text: String(r.a).replace(/\d/g, x => String.fromCharCode(0x660 + Number(x))), font: HAFS, marker: true });
    }
    return out;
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
  private meaning(lang: string, s: number, a: number, from: number, to: number): string[] | null {
    const w = this.words.get(lang)?.[this.index(s, a)]?.w;
    return !w?.length || from < 0 || to >= w.length || from > to ? null : w.slice(from, to + 1).map(x => x ?? '');
  }
  /** The caption's translation line. glosses = it is made of one meaning per word; meanings = what each word of a sentence means. */
  line(c: Caption, id: number): { text: string; glosses: string[] | null; meanings: string[] | null } {
    const none = { text: '', glosses: null, meanings: null }, info = this.translation(id), r = this.range(c), texts = this.texts.get(id);
    if (!info || c.kind === CapKind.Silence) return none;
    const whole = !!r && (c.kind === CapKind.Phrase ? !c.phraseWords : r.from <= 0 && r.to >= this.hafs(r.s, r.a).length - 1);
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
