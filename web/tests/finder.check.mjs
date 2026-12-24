// The finder against the app's own answers (Tools/tap-captions/dump_parity.py writes them to %TEMP%/AyahTapParity), with the
// website's model files.  node tests/finder.check.mjs [part of parts]   e.g. 0/2 and 1/2 side by side
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assets } from '../tools/bundle.mjs';
import { Finder } from '../src/finder/search.ts';
const dir = join(assets, 'finder'), parity = join(tmpdir(), 'AyahTapParity'), [part, parts] = (process.argv[2] ?? '0/1').split('/').map(Number), buf = f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const ort = await import(pathToFileURL(join(dir, 'ort.wasm.min.mjs')));
ort.env.wasm.wasmPaths = pathToFileURL(dir).href + '/';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmBinary = buf(join(dir, 'ort-wasm-simd-threaded.wasm'));
const session = await ort.InferenceSession.create(new Uint8Array(buf(join(dir, 'tajweed-v2.bin')))), phonemes = JSON.parse(readFileSync(join(dir, 'phonemes.json'))), finder = new Finder(buf(join(dir, 'quran.bin')));
const run = async (mel, frames) => { const o = Object.values(await session.run({ mel: new ort.Tensor('float32', mel, [1, 80, frames]), riwaya: new ort.Tensor('int64', new BigInt64Array(1), [1]) }))[0]; return { data: o.data, width: o.dims[2] }; };
let bad = 0;
for (const [i, c] of JSON.parse(readFileSync(join(parity, 'cases.json'))).entries()) {
  if (i % parts !== part) continue;
  const t = performance.now(), r = await finder.find(new Float32Array(buf(join(parity, c.file))), run, phonemes), want = c.opener.includes('bismillah') ? 0 : c.ayah;
  const same = r.ok === c.ok && (!c.ok || (r.surah === c.surah && r.ayah === want && r.word === c.word && r.auzubillah === c.opener.includes('auzubillah') && Math.abs(r.time - c.time) < 0.1));
  if (!same) bad++;
  console.log(same ? 'same ' : 'OTHER', c.name.slice(0, 32).padEnd(32), r.ok ? `${r.surah}:${r.ayah} w${r.word} at ${r.time.toFixed(2)}` : 'not sure', `score ${r.score.toFixed(1)} lead ${r.lead.toFixed(1)} (app ${c.score} ${c.lead}) ${((performance.now() - t) / 1000).toFixed(1)} s`);
}
process.exit(bad ? 1 : 0);
