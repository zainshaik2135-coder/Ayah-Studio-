# Ayah Studio on the web
The whole app as a website: TypeScript, no framework, three small libraries (esbuild, typescript, mediabunny). Runs in the browser; projects and media stay on the user's device (IndexedDB), nothing is uploaded.

```sh
npm install                      # once
python tools/assets.py           # once: Quran data + fonts (WOFF2) -> %LOCALAPPDATA%/AyahStudio/web-assets (needs fonttools, brotli)
npm run dev                      # http://localhost:8790, rebuilt on every change
npm run check && npm test        # types, rules
node tests/browser.mjs editor    # real Chrome; also effects | export | gestures | together | finder | ai | compact | compact_pc | template | film | fades | fades_pc | fades_export | light | copies | copies_export | steady | monkey | trimmed | capture (each may run beside another)
npm run build                    # finished site -> %LOCALAPPDATA%/AyahStudio/web-dist (any static host, https)
node tools/preview.mjs           # try the finished build: http://localhost:8791
npm run gen                      # after NodeEffects.cs changed; shaders: sh tools/unity-shaders/run.sh (Unity's own compiler -> GLSL)
```
In the cloud (Linux): `sh web/tools/cloud-setup.sh` once, then the tests. `finder` and `ai` also need recordings that are only on the PC (`%TEMP%/AyahTapParity`).

| Folder | What |
|---|---|
| `src/model` | The project document: same fields and schema version as the Unity app |
| `src/rules` | Pure rules ported from `Assets/AyahStudio/Runtime/Editor` (timeline, captions, tapping, styles, effects, motion). Tests: `tests/rules.test.ts` |
| `src/quran` | Verified text, scripts, translations, fonts (one mushaf page at a time; until it is there the same word shows in Hafs) |
| `src/render` | `captionDraw` (2D canvas text) + `compositor` (WebGL 2, the app's shaders): ONE path for preview and export |
| `src/finder` | Finds the recited ayah by itself: Tajweed-v2 in a worker + a search of the whole Quran (port of `Tools/tap-captions/find_passage.py`; check: `node tests/finder.check.mjs`) and AI captions: words, repeats and letters with their times (port of `Tools/v3-aligner-app`; check: `node tests/recite.check.mjs <sound>`) |
| `src/media` | Storage, import, the player (one clock), MP4 export (WebCodecs through mediabunny) |
| `src/ui` | Screens. `kit` = building blocks, `timelines` = both timelines on canvas |

Rules: everything that moves is worked out from the timeline time only. Anything new that changes the picture calls `look.touch()`. Never draw a page font's glyph codes in another font.
