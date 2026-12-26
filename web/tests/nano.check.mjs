// The website's Nano against the PC's (Tools/aligner/pc-nano, the phone's own code), on its saved results.
//   node tests/nano.check.mjs <sound .f32, 16 kHz mono> <result .heard> <result .json> [listen]     listen = the model too, else only the matching
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assets } from '../tools/bundle.mjs';
import { clean } from '../src/finder/clean.ts';
import { Level } from '../src/finder/match.ts';
import { Nano } from '../src/finder/nano.ts';
import { NanoQuran } from '../src/finder/nanoMatch.ts';
const [, , sound, heardFile, resultFile, listen] = process.argv, dir = join(assets, 'finder'), model = fileURLToPath(new URL('../../AssetSources/models/cohere-transcribe-2.0-nano/phone/', import.meta.url));
const buf = f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, text = f => readFileSync(join(model, f), 'utf8'), mid = v => [...v].sort((a, b) => a - b)[v.length >> 1];
const wave = new Float32Array(buf(sound)), theirs = JSON.parse(readFileSync(heardFile, 'utf8')).map(([t, start, end]) => ({ text: t, start, end })), result = JSON.parse(readFileSync(resultFile, 'utf8')), x = clean(wave, () => {}), level = new Level(x);
let heard = theirs;
if (listen) {
  const ort = await import(pathToFileURL(join(dir, 'ort.wasm.min.mjs')));
  Object.assign(ort.env.wasm, { wasmPaths: pathToFileURL(dir).href + '/', numThreads: 1, wasmBinary: buf(join(dir, 'ort-wasm-simd-threaded.wasm')) });
  const open = f => ort.InferenceSession.create(readFileSync(join(model, f)));
  const nano = new Nano(ort, await open('encoder.onnx'), await open('decoder.onnx'), { config: text('nano_config.json'), mel: new Float32Array(buf(join(model, 'nano_mel.f32'))), vocab: text('nano_vocab.txt'), ctcVocab: text('ctc_vocab.txt'), ctcMerges: text('ctc_merges.txt') }), at = performance.now();
  heard = await nano.transcribe(x, level, () => {});
  const same = heard.map(w => w.text).join(' ') === theirs.map(w => w.text).join(' ');
  console.log(`listened to ${(wave.length / 16000).toFixed(0)} s in ${((performance.now() - at) / 1000).toFixed(0)} s; Nano's text ${same ? 'SAME' : 'DIFFERENT'} (${heard.length} / ${theirs.length} words)` + (same ? `, times differ by ${mid(heard.map((w, i) => Math.abs(w.start - theirs[i].start)))} ms (median), ${Math.max(...heard.map((w, i) => Math.abs(w.start - theirs[i].start)))} at most` : `\n  web ${heard.map(w => w.text).join(' ')}\n  pc  ${theirs.map(w => w.text).join(' ')}`));
}
const quran = new NanoQuran(JSON.parse(readFileSync(join(assets, 'data/quran-uthmani.json'), 'utf8')).surahs), ranges = quran.find(heard), mine = quran.recited(heard, ranges, level);
const span = l => l.map(r => `${r.surah}:${r.from}-${r.to}`).join();
const names = l => l.map(w => `${w.surah ?? w.book}:${w.ayah}:${w.word}`), pc = result.words.filter(w => !w.stopWord), a = names(mine.map(w => ({ ...w, book: w.book > 0 ? w.book : '', ayah: w.book > 0 ? w.ayah : w.book === -1 ? -1 : 0, word: w.word + 1 }))), b = names(pc.map(w => ({ ...w, surah: w.ayah > 0 ? w.surah : '' }))), same = a.join() === b.join();
console.log(`ayahs ${span(ranges) === span(result.ranges) ? 'SAME' : 'DIFFERENT ' + JSON.stringify([ranges, result.ranges])}; captions' words ${same ? 'SAME' : 'DIFFERENT'} (${a.length} / ${b.length}), ${mine.filter(w => w.doubt).length} to check, ${result.words.length - pc.length} added by the letter timing on the PC only` + (same ? `; starts differ from the PC's letter timing by ${Math.round(mid(mine.map((w, i) => Math.abs(w.start - pc[i].start))) * 1000)} ms (median)` : `\n  web ${a.join(' ')}\n  pc  ${b.join(' ')}`));
