// ---- in-browser alignment (inserted into index.html by build_page.py) ----
let busy = null;            // the item being aligned
const queue = [];           // keys waiting to be aligned
let worker = null, jobId = 0;
const THREADS = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;

// IndexedDB: recordings (the file itself) and their captions survive a reload. Local to this browser.
const dbOpen = new Promise((resolve, reject) => {
  const r = indexedDB.open("ayah-aligner", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("items", { keyPath: "key" });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
function dbTx(mode, fn) {
  return dbOpen.then(db => new Promise((resolve, reject) => {
    const tx = db.transaction("items", mode), out = fn(tx.objectStore("items"));
    tx.oncomplete = () => resolve(out && out.result);
    tx.onerror = () => reject(tx.error);
  }));
}
function dbPut(it) {
  return dbTx("readwrite", s => s.put({ key: it.key, name: it.name, size: it.size, file: it.file, data: it.data, added: it.added || Date.now() }))
    .catch(e => setStatus("Could not save to browser storage: " + e.message, true));
}
const dbDelete = key => dbTx("readwrite", s => s.delete(key));
const dbAll = () => dbTx("readonly", s => s.getAll());

function setStatus(text, err) { $("status").textContent = text; $("status").classList.toggle("err", !!err); }
function setBar(f) { $("bar").classList.toggle("on", f !== null); $("bar").firstElementChild.style.width = `${Math.round((f || 0) * 100)}%`; }

function renderAlignUi() {
  const it = ITEMS[current];
  $("align").disabled = !it || !!busy || queue.includes(it.key);
  // A result made by another model than the one picked: say so on the button (results are never redone silently).
  const stale = !!(it && it.data && (it.data.model || "shipped") !== chosenModel());
  $("align").textContent = !it || !it.data ? "Align" : stale ? "Align with " + modelLabel(chosenModel()).replace(" (default)", "") : "Align again";
  $("align").classList.toggle("ready", !!it && (!it.data || stale) && !busy);
  $("alignAll").disabled = !ITEMS.some(x => !x.data && x !== busy && !queue.includes(x.key));
  $("remove").disabled = !it || busy === it;
  if (!busy) {
    if (!it) setStatus(ITEMS.length ? "" : "Add videos or audio, then press Align. Everything runs in this browser.");
    else if (queue.includes(it.key)) setStatus("Waiting to align…");
    else if (it.data) {
      const tm = it.data.timing || {};
      setStatus(`${it.data.ayahs.length} captions` + (tm.total_s ? ` · aligned in ${tm.total_s.toFixed(1)} s` : "")
        + ` · made by ${modelLabel(it.data.model || "shipped").replace(" (default)", "")}`
        + (stale ? " (not the model picked: press the green button to align with it)" : ""));
    } else setStatus("Not aligned yet");
  }
}

/**
 * Decode any media the browser can play to 16 kHz mono (the browser resamples). A fragmented MP4 (moof pieces,
 * common in downloaded videos) is refused by decodeAudioData: its AAC is then taken out as ADTS
 * (aligner/mp4audio.js) and decoded, with the file's edit list applied so caption times stay exact.
 */
async function decodeAudio(file) {
  const buf = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, 16000);
  let audio, shift = 0;
  if (!buf.byteLength) throw new Error(`could not read ${file.name} (0 bytes: the file may have moved or changed since it was added; add it again)`);
  try { audio = await ctx.decodeAudioData(buf.slice(0)); } catch (e) {
    let why = `browser: ${e.name} ${e.message}`.trim();
    try {
      const { mp4ToAdts } = await import("./aligner/mp4audio.js");
      const r = mp4ToAdts(buf);
      if (!r) why += "; no AAC audio track found in the MP4";
      else { audio = await ctx.decodeAudioData(r.adts.buffer); shift = r.shift; }
    } catch (e2) { why += `; AAC fallback: ${e2.name} ${e2.message}`; }
    if (!audio) { console.error("decode failed", file.name, file.size, why); throw new Error(`cannot decode the audio of ${file.name} (${file.size} bytes; ${why})`); }
    console.info("decoded through the MP4 AAC fallback:", file.name);
  }
  const n = audio.length, out = new Float32Array(n);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const ch = audio.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += ch[i] / audio.numberOfChannels;
  }
  const k = Math.round(shift * 16000);
  if (k > 0) return out.slice(Math.min(k, n));
  if (k < 0) { const pad = new Float32Array(n - k); pad.set(out, -k); return pad; }
  return out;
}

const STAGES = { cleaning: "Removing echo, boosting voice", "loading model": "Loading model (18 MB)…", features: "Reading audio…", listening: "Listening", matching: "Matching to the Quran…", "re-hearing": "Re-hearing unclear spots" };

function runWorker(wave, onProgress) {
  if (!worker) worker = new Worker("aligner/worker.js", { type: "module" });
  const id = ++jobId;
  return new Promise((resolve, reject) => {
    worker.onmessage = e => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === "progress") onProgress(m.stage, m.fraction);
      else if (m.type === "done") resolve(m.result);
      else reject(new Error(m.message));
    };
    worker.onerror = e => reject(new Error(e.message || "aligner failed to start"));
    worker.postMessage({ id, wave, threads: THREADS, model: chosenModel() }, [wave.buffer]);
  });
}

async function alignNext() {
  if (busy || !queue.length) { renderAlignUi(); return; }
  const it = ITEMS.find(x => x.key === queue[0]);
  queue.shift();
  if (!it) return alignNext();
  busy = it;
  renderSwitcher(); renderAlignUi();
  const label = `${ITEMS.indexOf(it) + 1}. `;
  try {
    setStatus(label + "Decoding audio…"); setBar(0);
    const wave = await decodeAudio(it.file);
    const t0 = performance.now();
    const result = await runWorker(wave, (stage, f) => {
      const pct = stage === "listening" || stage === "re-hearing" || stage === "cleaning";
      setStatus(label + (STAGES[stage] || stage) + (pct ? ` ${Math.round(f * 100)}%` : ""));
      setBar(pct ? f : stage === "matching" ? 1 : 0);
    });
    result.timing.total_s = (performance.now() - t0) / 1000;
    result.media = it.name;
    it.data = result;
    await dbPut(it);
    busy = null; setBar(null);
    if (ITEMS[current] === it) selectItem(current); else renderSwitcher();
  } catch (e) {
    busy = null; setBar(null);
    if (worker) { worker.terminate(); worker = null; }
    renderSwitcher(); renderAlignUi();
    setStatus(`${label}${it.name}: ${e.message}`, true);
    return;  // stop the queue on an error so it is seen
  }
  alignNext();
}

function enqueue(keys) {
  for (const k of keys) if (!queue.includes(k) && (!busy || busy.key !== k)) queue.push(k);
  alignNext();
}

$("align").onclick = () => { const it = ITEMS[current]; if (it) enqueue([it.key]); };
$("alignAll").onclick = () => enqueue(ITEMS.filter(x => !x.data).map(x => x.key));
$("remove").onclick = () => {
  const it = ITEMS[current];
  if (!it || busy === it) return;
  if (!confirm(`Remove "${it.name}" and its captions from this page? (Your flags for it are kept.)`)) return;
  const q = queue.indexOf(it.key); if (q >= 0) queue.splice(q, 1);
  URL.revokeObjectURL(it.url);
  ITEMS.splice(current, 1); dbDelete(it.key);
  video.removeAttribute("src"); video.load();
  current = -1; DATA = null; MEDIA_NAME = "";
  if (ITEMS.length) selectItem(Math.min(ITEMS.length - 1, ITEMS.indexOf(it) >= 0 ? 0 : 0)); else { renderSwitcher(); rebuild(); renderAlignUi(); $("emptyStage").style.display = ""; }
};

// Model picker: the shipped model and every fine-tuned run the server has (/models.json). The choice is kept;
// each result remembers which model made it, so "Align again" with another model compares them.
let MODELS = [{ name: "shipped", label: "Shipped model" }];
// Default = the model the server marks (the newest fine-tuned run); a model the user picked wins.
const defaultModel = () => (MODELS.find(x => x.default) || MODELS[0] || { name: "shipped" }).name;
const chosenModel = () => { const m = localStorage.getItem("aligner-model") || defaultModel(); return MODELS.some(x => x.name === m) ? m : defaultModel(); };
const modelLabel = name => (MODELS.find(x => x.name === name) || { label: name }).label;
async function loadModels() {
  try { const r = await fetch("/models.json"); if (r.ok) MODELS = await r.json(); } catch (e) { /* older server: shipped only */ }
  const sel = document.createElement("select");
  sel.id = "model"; sel.className = "btn"; sel.title = "Which acoustic model aligns (press Align again to compare)";
  for (const m of MODELS) sel.add(new Option(m.label, m.name, false, m.name === chosenModel()));
  sel.onchange = () => { localStorage.setItem("aligner-model", sel.value); renderAlignUi(); };
  $("align").before(sel);
}

// start: restore saved recordings. page#r=2&t=42.5 opens recording 2 at 42.5 s.
(async () => {
  await loadModels();
  renderSwitcher(); rebuild(); renderAlignUi();
  try {
    const saved = (await dbAll()).sort((a, b) => a.added - b.added);
    for (const s of saved) if (s.file) ITEMS.push({ ...s, url: URL.createObjectURL(s.file) });
  } catch (e) { setStatus("Browser storage unavailable: recordings will not be kept after a reload.", true); }
  const startItem = /[#&]r=(\d+)/.exec(location.hash);
  if (ITEMS.length) selectItem(startItem ? Math.min(ITEMS.length, +startItem[1]) - 1 : 0); else renderSwitcher();
  renderAlignUi();
  const startAt = /[#&]t=([\d.]+)/.exec(location.hash);
  if (startAt) video.addEventListener("loadedmetadata", () => seek(+startAt[1]), { once: true });
  if (!self.crossOriginIsolated) console.warn("not cross-origin isolated: the model runs on 1 thread (open the page through serve.py)");
})();
