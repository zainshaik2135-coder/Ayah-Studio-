// The website's Nano against the same Kotlin in Java, on the same sound.
//   node tests/nano.check.mjs <folder with <id>.f32 (16 kHz mono) and <id>.json (PcNano's result)> [fast]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { hear, letterFile, unpack } from '../src/finder/nanoEngine.ts';
const [, , dir, fast] = process.argv, root = fileURLToPath(new URL('../../', import.meta.url)), V = join(root, 'Tools/aligner/web/vendor/'), N = join(root, 'AssetSources/models/cohere-transcribe-2.0-nano/'), M = join(root, 'AssetSources/models/mfa-quran-hafs/phone/');
const raw = f => new Uint8Array(readFileSync(f)), buf = f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, quran = raw(join(root, 'Assets/AyahStudio/Quran/Resources/quran-uthmani.json'));
const files = { 'assets/quran-uthmani.json': quran, 'assets/v3_ref.bin': letterFile(JSON.parse(new TextDecoder().decode(quran))), 'assets/tokens.txt': new TextEncoder().encode('- 0\n'), 'assets/quran-plain.txt': raw(join(root, 'Tools/v3-aligner-app/app/src/main/assets/quran-plain.txt')) };
for (const f of ['nano_config.json', 'nano_mel.f32', 'nano_vocab.txt', 'ctc_vocab.txt', 'ctc_merges.txt']) files['nano/' + f] = raw(join(N, 'phone', f));
for (const f of ['mfa_model.bin', 'mfa_dict.txt', 'mfa_ayahs.txt', 'mfa_rules.txt']) files['mfa/' + f] = raw(M + f);
if (process.env.LETTERS) console.log('letter file ' + (Buffer.compare(Buffer.from(files['assets/v3_ref.bin']), readFileSync(process.env.LETTERS)) ? 'DIFFERENT' : 'same as make_assets.py'));
const ort = await import(pathToFileURL(V + 'ort.wasm.min.mjs').href), kept = {};
Object.assign(ort.env.wasm, { wasmPaths: pathToFileURL(V).href, numThreads: 1, wasmBinary: buf(V + 'ort-wasm-simd-threaded.wasm') });
const open = n => (kept[n] ??= n === 'decoder.onnx' && fast ? ort.InferenceSession.create(raw(N + 'web/decoder-graph.bin'), { externalData: [{ path: 'weights', data: unpack(raw(N + 'phone/' + n), JSON.parse(readFileSync(N + 'web/decoder-recipe.json', 'utf8'))) }] }) : ort.InferenceSession.create(raw(N + 'phone/' + n)));
let bad = 0;
for (const id of readdirSync(dir).filter(f => f.endsWith('.f32')).map(f => f.slice(0, -4))) {
  const wave = new Float32Array(buf(join(dir, id + '.f32'))), pc = JSON.parse(readFileSync(join(dir, id + '.json'), 'utf8')), t = performance.now(), { result: r, heard } = await hear(ort, files, open, wave, { heard: null, range: null }, () => {}), took = (performance.now() - t) / 1000;
  const names = x => x.words.map(w => `${w.surah}:${w.ayah}:${w.word}`).join(' '), same = names(r) === names(pc), off = same ? Math.max(0, ...r.words.map((w, i) => Math.max(Math.abs(w.start - pc.words[i].start), Math.abs(w.end - pc.words[i].end)))) : NaN;
  const parts = ['letters', 'madds'].map(k => [k, r.words.reduce((n, w) => n + w[k].length, 0) / (k === 'letters' ? 2 : 1), !same || !r.words.every((w, i) => isDeepStrictEqual(w[k], pc.words[i][k]))]);
  const again = (await hear(ort, files, open, wave, { heard, range: null }, () => {})).result, twice = isDeepStrictEqual(again.words, r.words);
  if (!same || off > 0.03 || !twice || parts.some(p => p[2])) bad++;
  console.log(`${id}: ${(wave.length / 16000).toFixed(0)} s in ${took.toFixed(0)} s, ${r.words.length} words ${same ? 'SAME' : 'DIFFERENT'}, times at most ${Math.round(off * 1000)} ms apart, ${parts.map(([k, n, wrong]) => `${n} ${k} ${wrong ? 'DIFFERENT' : 'SAME'}`).join(', ')}, from memory ${twice ? 'same' : 'DIFFERENT'}` + (same ? '' : `\n  web  ${names(r)}\n  java ${names(pc)}`));
}
console.log(bad ? bad + ' FAILED' : 'all the same');
process.exit(bad ? 1 : 0);
