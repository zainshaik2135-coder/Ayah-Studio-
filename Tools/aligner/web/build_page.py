"""Builds web/index.html from ../preview_template.html (one review UI for both pages). Run after editing the template."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, "..", "preview_template.html"), encoding="utf-8").read()


def rep(old, new):
    global src
    assert src.count(old) == 1, old[:80]
    src = src.replace(old, new)


rep('src: url(data:font/ttf;base64,__FONT_B64__)', 'src: url(/hafs.ttf)')
rep("<title>Aligner preview</title>", '<title>Quran aligner</title><link rel="icon" href="data:,">')
rep(".drop { position: fixed;", """.status { color: var(--muted); font-size: 12px; min-width: 150px; }
.status.err { color: var(--bad); }
.bar { width: 120px; height: 6px; background: var(--elevated); border-radius: 3px; overflow: hidden; display: none; }
.bar i { display: block; height: 100%; width: 0; background: var(--accent-hi); }
.bar.on { display: block; }
#align.ready { background: var(--accent); border-color: var(--accent-hi); }
.btn:disabled { opacity: .45; cursor: default; border-color: var(--line); }
.drop { position: fixed;""")
rep('<h1>Aligner preview</h1>', '<h1>Quran aligner</h1>')
rep('''    <label class="btn pick" title="Attach captions to the selected recording">Captions JSON…<input id="pickJson" type="file" accept=".json,application/json"></label>''',
    '''    <button class="btn" id="align" title="Run the model on this recording (in this browser)">Align</button>
    <button class="btn" id="alignAll" title="Align every recording that has no captions yet">Align all</button>
    <span class="bar" id="bar"><i></i></span><span class="status" id="status"></span>
    <button class="btn" id="remove" title="Remove this recording from the list">Remove</button>
    <label class="btn pick" title="Load captions made elsewhere (aligner JSON) for this recording">JSON…<input id="pickJson" type="file" accept=".json,application/json"></label>''')
rep('Add a media file (+ Media… or drop it here), then its captions JSON.', 'Add a video or audio (+ Media… or drop it here), then press Align.')
rep('<div class="drop">Drop a video/audio file and/or its aligner JSON</div>', '<div class="drop">Drop videos / audio to add them</div>')
rep('const ITEMS = __ITEMS_JSON__;', '''const ITEMS = [];  // { key, name, size, url, file, data }; kept in IndexedDB between visits''')
rep('''function storageKey() { return "aligner-review-v2|" + MEDIA_NAME + "|" + (DATA ? DATA.duration : ""); }''',
    '''function storageKey() { return "aligner-review-v3|" + (ITEMS[current] ? ITEMS[current].key : MEDIA_NAME); }''')
rep('''        const what = caps.length ? [...new Set(caps)].slice(0, 4).join(", ") + (new Set(caps).size > 4 ? "…" : "") : "no captions yet";''',
    '''        const what = busy && busy.key === it.key ? "aligning…" : caps.length ? [...new Set(caps)].slice(0, 4).join(", ") + (new Set(caps).size > 4 ? "…" : "")
          : it.data ? "nothing recognised" : "not aligned";''')
rep('''  renderSwitcher(); loadReview(); rebuild();
}''', '''  renderSwitcher(); loadReview(); rebuild(); renderAlignUi();
}''')
rep('''      if (current < 0) { ITEMS.push({ name: f.name, url: null, data: obj }); selectItem(ITEMS.length - 1); return; }
      ITEMS[current].data = obj; selectItem(current);''',
    '''      if (current < 0) { alert("Add the media first, then load its JSON."); return; }
      ITEMS[current].data = obj; dbPut(ITEMS[current]); selectItem(current);''')
rep(r'''    ITEMS.push({ name: f.name, url: URL.createObjectURL(f), data: null });
    selectItem(ITEMS.length - 1);''', r'''    if (!/^(video|audio)\//.test(f.type) && !isAudioName(f.name) && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(f.name)) { alert(f.name + " is not a video or audio file."); return; }
    const key = f.name + "|" + f.size;
    const have = ITEMS.findIndex(it => it.key === key);
    if (have >= 0) { selectItem(have); return; }
    const it = { key, name: f.name, size: f.size, file: f, url: URL.createObjectURL(f), data: null };
    ITEMS.push(it); dbPut(it);
    selectItem(ITEMS.length - 1);''')
rep('''    media: MEDIA_NAME, duration: DATA && DATA.duration, unit: state.unit, exported: new Date().toISOString(),''',
    '''    media: MEDIA_NAME, duration: DATA && DATA.duration, unit: state.unit, exported: new Date().toISOString(), engine: "browser",''')
rep('''    flags: state.review.flags,
  };''', '''    flags: state.review.flags,
    aligner: DATA,
  };''')
rep(r'''// page.html#r=2&t=42.5 opens recording 2 at 42.5 s
const startItem = /[#&]r=(\d+)/.exec(location.hash);
renderSwitcher();
if (ITEMS.length) selectItem(startItem ? Math.min(ITEMS.length, +startItem[1]) - 1 : 0); else rebuild();
const startAt = /[#&]t=([\d.]+)/.exec(location.hash);
if (startAt) video.addEventListener("loadedmetadata", () => seek(+startAt[1]), { once: true });''',
    open(os.path.join(HERE, "page_align.js"), encoding="utf-8").read())
assert "__" not in src.replace("__proto__", ""), "placeholder left"
open(os.path.join(HERE, "index.html"), "w", encoding="utf-8").write(src)
print("wrote", os.path.join(HERE, "index.html"))
