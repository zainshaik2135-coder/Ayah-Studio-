// AI captions: a whole recitation to words and letters with their times. Clean up, hear, find the ayahs, match.
import type { HeardWord, WordNote } from '../model/document.ts';
import { clean } from './clean.ts';
import { RATE, type Model } from './hear.ts';
import { Level, Matcher, hear, type Heard, type RefWord, type Sounds } from './match.ts';
import type { Finder, Range } from './search.ts';
import type { Sound } from './hear.ts';

export interface Recited { book: number; ayah: number; word: number; start: number; end: number; /** Not heard, or heard badly: worth a look. */ doubt: boolean; /** Per letter: how many characters it has and when it starts, 0..1 of the word. */ letters: number[]; note?: WordNote }
/** left = heard, but in no caption; again = unclear at first, written again with only the Quran's words allowed; wrote = what Nano wrote before it was matched. */
export interface Recitation { ok: boolean; ranges: Range[]; words: Recited[]; left?: HeardWord[]; again?: boolean; wrote?: string }
export type Say = (part: number, words: string) => void;
/** What was heard last, so choosing other ayahs does not listen again. */
let kept: { key: string; units: Heard[]; symbols: Sound[]; level: Level } | null = null;
let matcher: Matcher | null = null;

export async function recite(key: string, wave: Float32Array, cleaned: boolean, chosen: Range | null, model: Model, phonemes: readonly string[], finder: Finder, sounds: Sounds, say: Say): Promise<Recitation> {
  if (kept?.key !== key) {
    const x = cleaned ? clean(wave, p => say(p * 0.2, 'Cleaning the sound')) : wave, level = new Level(x), a = cleaned ? 0.2 : 0;
    const h = await hear(x, model, phonemes, sounds.tokens, p => say(a + p * (0.85 - a), 'Listening'));
    kept = { key, units: level.merge(h.units, sounds.tokens), symbols: h.symbols, level };
  }
  const { units, symbols, level } = kept;
  let ranges = chosen ? [chosen] : [];
  if (!chosen) {
    ranges = finder.ranges(symbols, p => say(0.85 + p * 0.1, 'Finding the ayahs')).map(r => ({ surah: r.surah, from: Math.max(1, r.from - 1), to: Math.min(sounds.count(r.surah), r.to + 2) }));
    if (!ranges.length) return { ok: false, ranges, words: [] };
  }
  say(0.96, 'Matching the words');
  const ref = sounds.reference(ranges), length = (wave.length * 1000) / RATE;
  const words = (matcher ??= new Matcher(sounds.tokens)).match(units, ref, level).filter(o => o.start < length).map((o): Recited => {
    const w: RefWord = ref.words[o.word]!, long = Math.max(1, o.end - o.start);
    return {
      book: w.book, ayah: w.ayah, word: w.word, start: o.start / 1000, end: o.end / 1000, doubt: w.groups.length > 0 && (o.guessed || o.sure < 0.5),
      letters: w.groups.flatMap((n, g) => [n, Math.round(Math.min(1, Math.max(0, (o.letters[g]! - o.start) / long)) * 1000) / 1000]),
    };
  });
  return { ok: words.length > 0, ranges, words };
}
