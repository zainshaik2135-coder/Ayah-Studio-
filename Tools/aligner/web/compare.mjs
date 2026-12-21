// Dev check: run the browser aligner in Node on media files and compare with the Python aligner.
//   node Tools/aligner/web/compare.mjs <media...>    (needs ffmpeg and python on PATH)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as ort from "./vendor/ort.wasm.min.mjs";
import { Aligner } from "./aligner/pipeline.js";
import { Quran } from "./aligner/quran.js";
import { cleanVoice } from "./aligner/clean.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(fs.readFileSync(path.join(ROOT, "AssetSources/models/quran-asr-tiny/model.int8.onnx")));
const quran = new Quran(JSON.parse(fs.readFileSync(path.join(ROOT, "Assets/AyahStudio/Quran/Resources/quran-uthmani.json"), "utf8")));
const aligner = new Aligner(ort, session, quran);

const caps = r => r.ayahs.map(s => `${s.kind === "quran" ? `${s.surah}:${s.ayah}` : s.kind}`).join(" ");
let same = 0, total = 0, worst = 0;
for (const f of process.argv.slice(2)) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { maxBuffer: 1 << 30 });
  const wave = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const t0 = performance.now();
  const js = await aligner.alignWave(cleanVoice(wave));
  const secs = (performance.now() - t0) / 1000;
  const out = path.join(process.env.TEMP, "ayah-compare.json");
  execFileSync("python", [path.join(ROOT, "Tools/aligner/align.py"), f, "--json", out], { maxBuffer: 1 << 28 });
  const py = JSON.parse(fs.readFileSync(out, "utf8"));
  const a = caps(js), b = caps(py);
  let dmax = 0, n = 0;
  if (js.words.length === py.words.length) {
    js.words.forEach((w, i) => { const p = py.words[i]; if (w.g === p.g) { n++; dmax = Math.max(dmax, Math.abs(w.start - p.start), Math.abs(w.end - p.end)); } });
  }
  total++; if (a === b) same++; worst = Math.max(worst, dmax);
  console.log(`${path.basename(f).slice(0, 28).padEnd(28)} ${a === b ? "SAME" : "DIFF"}  words ${js.words.length}/${py.words.length} matched ${n}  max edge diff ${dmax.toFixed(2)} s  ${(js.duration / secs).toFixed(1)}x  seg ${js.segmentation}/${py.segmentation}`);
  if (a !== b) console.log(`   js: ${a}\n   py: ${b}`);
}
console.log(`captions identical ${same}/${total}, worst word-edge difference ${worst.toFixed(2)} s`);
