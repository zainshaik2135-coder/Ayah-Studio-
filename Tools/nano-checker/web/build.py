"""One HTML file with the whole checker and Nano's chain in it; only the two big model files are chosen once from the disk.
    sh build.sh <out.html>      (runs this)    argument: <work dir> <out.html>"""
import base64, gzip, hashlib, json, re, sys
from pathlib import Path

W = Path(__file__).resolve().parent; APP = W.parent; ROOT = APP.parents[1]; B = Path(sys.argv[1]); O = B / "node_modules/onnxruntime-web/dist"
sys.path.insert(0, str(APP)); import serve
M = ROOT / "AssetSources/models"; N = M / "cohere-transcribe-2.0-nano/phone"
parts = {"ort.wasm": O / "ort-wasm-simd-threaded.wasm", "ort.mjs": O / "ort-wasm-simd-threaded.mjs", "decoder.onnx": B / "dec/decoder.onnx", "recipe.json": B / "dec/recipe.json"}
for f in ("nano_config.json", "nano_mel.f32", "nano_vocab.txt", "ctc_vocab.txt", "ctc_merges.txt"): parts["nano/" + f] = N / f
for f in ("mfa_model.bin", "mfa_dict.txt", "mfa_ayahs.txt", "mfa_rules.txt"): parts["mfa/" + f] = M / "mfa-quran-hafs/phone" / f
for f in ("quran-plain.txt", "quran-uthmani.json", "tokens.txt", "v3_ref.bin"): parts["assets/" + f] = B / "assets" / f
z = lambda b: base64.b64encode(gzip.compress(b, 9, mtime=0)).decode(); uri = lambda f, k: f"data:{k};base64," + base64.b64encode(serve.FILES[f][0].read_bytes()).decode()
page = (APP / "page.html").read_text(encoding="utf-8")


def put(a, b, n=1):
    global page
    if page.count(a) != n: raise SystemExit(f"page.html changed, build.py must follow: {page.count(a)}x {a}")
    page = page.replace(a, b)


for f in ("inter.ttf", "inter-bold.ttf", "hafs.ttf"): put(f"url(/{f})", f"url({uri('/' + f, 'font/ttf')})")
page = page.replace('"/logo.svg"', f'"{uri("/logo.svg", "image/svg+xml")}"')
put("async function get(u,o){", "async function get(u,o){return CLOUD(u,o);")
put("a.src=r.file?'/'+r.file:r.url;", "sound(r,()=>my===opening);")
put("a.play().catch(", "soundReady.then(()=>a.play()).catch(")
put("fetch('/check?id='+rec.id,{method:'POST',keepalive:true,", "CLOUD('/check?id='+rec.id,{method:'POST',")
put("rec.file?'The sound of this recording could not be played.':'The sound could not be fetched from Wikimedia. Is the internet connected?'", "'This browser cannot play this file, but its captions are below.'")
put("'Your recording is saved and has no captions yet.'", "'Nano will caption this recording.'"); put("if(r.own&&!res)askButton(r);", "if(r.own&&(!res||res.failed))askButton(r);"); put("'Nano failed on this recording: '+", "")
put("Add my videos", "Add videos or audio"); put('accept="video/mp4,video/webm"', 'accept="video/*,audio/*,.mkv,.opus,.m4a"')
put("MP4 or WebM, up to 32 MB each. Then press Caption it. Audio, iPhone .mov or bigger videos: attach them to Claude in the chat; they appear here too.", "Or drop them on this page. Everything stays on this computer.")
put('<div id="addmsg"', '<button id="savechecks" hidden>Save my marks as a file</button><button id="hearagain" class="main" hidden style="height:auto;padding:9px 12px"></button><div id="addmsg"')
put("$('ttl').textContent='There are no recordings yet.'", "begin()")
put('<div id="work" hidden', '''<section id="setup" class="note" hidden style="padding:18px;display:grid;gap:12px"><h2 style="font-size:18px">First, choose the Nano model (only once)</h2><div>It is on your computer already, in your Ayah Studio project:<br><b style="overflow-wrap:anywhere">AssetSources \\ models \\ cohere-transcribe-2.0-nano \\ phone</b><br>Choose <b>encoder.onnx</b> and <b>decoder.onnx</b> together: click one, hold Ctrl, click the other.</div><div><button id="pickmodel" class="main">Choose the two files</button><input id="modelfile" type="file" accept=".onnx" multiple hidden></div><div id="modelmsg" class="dim" role="status"></div></section>
<section id="start" class="note" hidden style="padding:18px;display:grid;gap:12px"><div>Nano is ready. Add a video or a sound with Quran recitation, and it writes the captions here on your computer.</div><div><button id="add2" class="main">Add videos or audio</button></div></section>
<div id="work" hidden''')
mp4 = (ROOT / "Tools/aligner/web/aligner/mp4audio.js").read_text(encoding="utf-8").replace("export function", "function")
local = (W / "local.js").read_text(encoding="utf-8").replace("ENCODER_BYTES", str((N / "encoder.onnx").stat().st_size)).replace("DECODER_BYTES", str((N / "decoder.onnx").stat().st_size))
code = "\n".join([(O / "ort.wasm.min.js").read_text(encoding="utf-8"), (B / "nano.js").read_text(encoding="utf-8"), (W / "engine.js").read_text(encoding="utf-8")])
safe = lambda s: re.sub(r"</(script)", r"<\\/\1", s, flags=re.I)
data = "".join(f'<script type="text/plain" data-part="{k}">{z(p.read_bytes())}</script>\n' for k, p in parts.items()) + f'<script type="text/plain" id="worker">{z(code.encode())}</script>\n'
put("<script>\nconst $=", f"<script>\nconst CHAIN={json.dumps(hashlib.sha256((B / 'nano.js').read_bytes()).hexdigest()[:10])}\nconst SURAHS={json.dumps(serve.H.surahs(), ensure_ascii=False)}\nconst mp4ToAdts=(()=>{{{safe(mp4)}\nreturn mp4ToAdts}})()\n{safe(local)}</script>\n{data}<script>\nconst $=")
Path(sys.argv[2]).write_text(page, encoding="utf-8", newline="\n"); print(f"{sys.argv[2]}: {len(page.encode()) / 1e6:.0f} MB")
