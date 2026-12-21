// The bundled Quran as one sequence of SPOKEN words: port of qalign/quran.py.
// Word index = app index (ayah text split on spaces, 0-based); ۞/۩ are silent and never enter the sequence.

const LETTERS = new Set("ءابتثجحخدذرزسشصضطظعغفقكلمنهوي");
const FOLD = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ٲ": "ا", "ٳ": "ا", "ى": "ي", "ئ": "ي", "ے": "ي", "ی": "ي", "ؤ": "و", "ة": "ه", "ک": "ك" };
export const KIND_QURAN = 0, KIND_ISTIADHA = 1, KIND_BASMALA = 2, KIND_TASDIQ = 3;
export const KIND_NAMES = ["quran", "istiadha", "basmala", "tasdiq"];
const SPECIALS = [
  [KIND_ISTIADHA, "أعوذ بالله من الشيطان الرجيم"],
  [KIND_BASMALA, "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ"],
  [KIND_TASDIQ, "صدق الله العظيم"],
];

function isMark(c) {
  const o = c.codePointAt(0);
  return (o >= 0x064b && o <= 0x065f) || o === 0x0670 || (o >= 0x06d6 && o <= 0x06ed) || o === 0x0640 || o === 0x200f
    || o === 0x06de || (o >= 0x0660 && o <= 0x0669) || (o >= 0x06f0 && o <= 0x06f9) || (c >= "0" && c <= "9");
}

export function normalizeWord(word) {
  let out = "";
  for (let c of word) {
    if (isMark(c)) continue;
    c = FOLD[c] || c;
    if (LETTERS.has(c)) out += c;
  }
  return out;
}

export const skeleton = w => w.replace(/[اء]/g, "");

export class Quran {
  constructor(data) {
    const kind = [], surah = [], ayah = [], word = [], norm = [], cont = [], ayahStart = [], surahStart = [];
    this.ayahWords = new Map();
    this.ayahText = new Map();
    this.surahNames = new Map();
    this.specialText = new Map(SPECIALS.map(([k, t]) => [k, t.split(/\s+/)]));
    const add = (k, s, a, w, n, c, fa, fs) => { kind.push(k); surah.push(s); ayah.push(a); word.push(w); norm.push(n); cont.push(c); ayahStart.push(fa); surahStart.push(fs); };
    for (const [k, txt] of SPECIALS) txt.split(/\s+/).forEach((w, i) => add(k, 0, 0, i, normalizeWord(w), i > 0, i === 0, i === 0));
    this.mushafStart = norm.length;
    for (const s of data.surahs) {
      this.surahNames.set(s.number, s.transliteration);
      for (const a of s.ayahs) {
        const words = a.text.split(/\s+/).filter(Boolean);
        const key = s.number * 1000 + a.ayah;
        this.ayahWords.set(key, words.length);
        this.ayahText.set(key, words);
        let first = true;
        words.forEach((w, i) => {
          const n = normalizeWord(w);
          if (!n) return;
          add(KIND_QURAN, s.number, a.ayah, i, n, norm.length > this.mushafStart, first, first && a.ayah === 1);
          first = false;
        });
      }
    }
    this.kind = Int8Array.from(kind); this.surah = Int16Array.from(surah); this.ayah = Int16Array.from(ayah);
    this.word = Int16Array.from(word); this.norm = norm; this.cont = Uint8Array.from(cont, Number);
    this.ayahStart = Uint8Array.from(ayahStart, Number); this.surahStart = Uint8Array.from(surahStart, Number);
    this.size = norm.length;
    this.skel = norm.map(skeleton);
    this.bigrams = new Map();
    this.unigrams = new Map();
    for (let g = 0; g < this.size; g++) {
      push(this.unigrams, this.skel[g], g);
      if (g + 1 < this.size && this.cont[g + 1]) push(this.bigrams, this.skel[g] + "|" + this.skel[g + 1], g);
    }
  }

  text(g) {
    const k = this.kind[g], w = this.word[g];
    if (k !== KIND_QURAN) return this.specialText.get(k)[w];
    return this.ayahText.get(this.surah[g] * 1000 + this.ayah[g])[w];
  }

  describe(g) {
    const k = this.kind[g];
    if (k !== KIND_QURAN) return `${KIND_NAMES[k]}#${this.word[g]}`;
    return `${this.surah[g]}:${this.ayah[g]}#${this.word[g]}`;
  }
}

function push(map, key, v) { const a = map.get(key); if (a) a.push(v); else map.set(key, [v]); }
