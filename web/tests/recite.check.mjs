// AI captions against the phone aligner's Python twin (Tools/aligner/v3/align_v3.py --model tajweed-v2).
//   node tests/recite.check.mjs <sound: .wav or .f32, 16 kHz mono> [auto | s:a-s:a]  [clean]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assets } from '../tools/bundle.mjs';
import { Finder } from '../src/finder/search.ts';
import { Sounds } from '../src/finder/match.ts';
import { recite } from '../src/finder/recite.ts';
const dir = join(assets, 'finder'), buf = f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
export async function load() {
  const ort = await import(pathToFileURL(join(dir, 'ort.wasm.min.mjs')));
  Object.assign(ort.env.wasm, { wasmPaths: pathToFileURL(dir).href + '/', numThreads: 1, wasmBinary: buf(join(dir, 'ort-wasm-simd-threaded.wasm')) });
  const session = await ort.InferenceSession.create(new Uint8Array(buf(join(dir, 'tajweed-v2.bin')))), phonemes = JSON.parse(readFileSync(join(dir, 'phonemes.json')));
  const surahs = JSON.parse(readFileSync(join(assets, 'data/quran-uthmani.json'), 'utf8')).surahs, sounds = new Sounds(buf(join(dir, 'words.bin')), readFileSync(join(dir, 'tokens.txt'), 'utf8'), surahs), finder = new Finder(buf(join(dir, 'quran.bin')));
  const run = async (mel, frames) => { const o = Object.values(await session.run({ mel: new ort.Tensor('float32', mel, [1, 80, frames]), riwaya: new ort.Tensor('int64', new BigInt64Array(1), [1]) }))[0]; return { data: o.data, width: o.dims[2] }; };
  const text = (b, a, w) => b > 0 ? surahs[b - 1].ayahs[a - 1].text.split(' ')[w] : (b === -1 ? "a'udhu " : 'bismillah ') + w;
  return { text, recite: (file, wave, clean, range, say = () => {}) => recite(file + clean, wave, clean, range, run, phonemes, finder, sounds, say) };
}
export function read(file) {
  const b = buf(file);
  if (file.endsWith('.f32')) return new Float32Array(b);
  const v = new DataView(b); let at = 12;
  while (new TextDecoder().decode(b.slice(at, at + 4)) !== 'data') at += 8 + v.getUint32(at + 4, true);
  return Float32Array.from(new Int16Array(b.slice(at + 8, at + 8 + v.getUint32(at + 4, true))), x => x / 32768);
}
if (process.argv[1].endsWith('recite.check.mjs')) {
  const [, , file, range = 'auto', clean] = process.argv, t = await load(), m = /^(\d+):(\d+)-\d+:(\d+)$/.exec(range), wave = read(file), at = performance.now();
  const r = await t.recite(file, wave, clean === 'clean', m && { surah: +m[1], from: +m[2], to: +m[3] });
  console.log(`# ${(wave.length / 16000).toFixed(0)} s of sound in ${((performance.now() - at) / 1000).toFixed(1)} s, ayahs ${r.ranges.map(x => `${x.surah}:${x.from}-${x.to}`).join(' ') || 'not recognised'}, ${r.words.length} words, ${r.words.filter(w => w.doubt).length} to check`);
  for (const w of r.words) console.log(`${w.start.toFixed(2).padStart(7)}-${w.end.toFixed(2).padStart(7)} ${w.book}:${w.ayah}:${String(w.word + 1).padEnd(3)} ${w.doubt ? '?' : ' '} ${t.text(w.book, w.ayah, w.word)}`);
}
