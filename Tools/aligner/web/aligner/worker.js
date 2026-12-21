// Cleans the audio (echo/reverb out, voice up: clean.js) then runs the aligner off the page's main thread. Messages in: {id, wave: Float32Array 16 kHz mono, threads, model}
// (model: a name from /models.json; the shipped model when absent).
// Out: {id, type: "progress", stage, fraction} | {id, type: "done", result} | {id, type: "error", message}.
import * as ort from "../vendor/ort.wasm.min.mjs";
import { Aligner } from "./pipeline.js";
import { Quran } from "./quran.js";
import { cleanVoice } from "./clean.js";

let aligner = null, loaded = null;

async function init(id, threads, model) {
  ort.env.wasm.wasmPaths = new URL("../vendor/", import.meta.url).href;
  ort.env.wasm.numThreads = threads;
  postMessage({ id, type: "progress", stage: "loading model", fraction: 0 });
  const [bytes, quran] = await Promise.all([
    fetch("/model/" + encodeURIComponent(model) + ".onnx").then(r => { if (!r.ok) throw new Error("model " + model + " not found (" + r.status + ")"); return r.arrayBuffer(); }),
    fetch("/quran.json").then(r => { if (!r.ok) throw new Error("Quran text not found (" + r.status + ")"); return r.json(); }),
  ]);
  const session = await ort.InferenceSession.create(new Uint8Array(bytes));
  aligner = new Aligner(ort, session, new Quran(quran));
  loaded = model;
}

onmessage = async e => {
  const { id, wave, threads } = e.data, model = e.data.model || "shipped";
  try {
    if (!aligner || loaded !== model) await init(id, threads, model);
    const t0 = performance.now();
    const cleaned = cleanVoice(wave, f => postMessage({ id, type: "progress", stage: "cleaning", fraction: f }));
    const cleanS = (performance.now() - t0) / 1000;
    const result = await aligner.alignWave(cleaned, (stage, fraction) => postMessage({ id, type: "progress", stage, fraction }));
    result.timing.clean_s = cleanS;
    result.clean = "voice";
    result.model = model;
    postMessage({ id, type: "done", result });
  } catch (err) {
    postMessage({ id, type: "error", message: String((err && err.message) || err) });
  }
};
