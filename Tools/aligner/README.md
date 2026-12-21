# Quran recitation aligner (Phase 1 spike, Python)

Audio in, timed Quran captions out, fully offline. It finds the surah, ayah and word positions, and the
times of every recited word, including repeats, going back, skips, surah jumps, isti'adha and basmala.
Quran text always comes from the bundled `quran-uthmani.json`; the model only supplies timings.
This prototype is the reference for the C# / Unity port.

## Pipeline
| Step | File | Port to C# |
|---|---|---|
| Decode to 16 kHz mono | `qalign/audio.py` (ffmpeg) | MediaCodec (as `WaveformExtractor`) |
| Cut at pauses (breath/waqf): loudness, plus a re-cut where the model heard no letters (music/echo); both are aligned, the better result is kept (`pipeline.quality`) | `qalign/vad.py`, `acoustic.segmentations` | yes, plain code |
| 80-bin Kaldi fbank | `qalign/fbank.py` | yes, must match bit for bit |
| Acoustic model, per pause-piece | `qalign/acoustic.py` | Unity Inference Engine or onnxruntime |
| Greedy CTC -> heard words | `acoustic.greedy_words` | yes |
| Locate in the Quran (Viterbi) | `qalign/locate.py` | yes, the core |
| Re-hear letter-less holes (≥1 s) alone | `acoustic.fill_holes` | yes |
| Runs + forced alignment + captions | `qalign/pipeline.py`, `qalign/ctc.py` | yes |
| Word edges: lead after pauses, voice onset/offset, madd tails | `pipeline.refine_boundaries` | yes |
| Re-hear weak spots alone (several windows, per-spot acceptance) | `pipeline.Aligner._best_hearing`, `weak_regions` | yes |
| Echo scraps after a word extend it; barely-heard 1-2 word runs dropped | `pipeline.absorb_tails`, `drop_weak_runs` | yes |

**Model:** `quran-asr-tiny` (Conformer-CTC, 16M params, MIT, int8 ONNX 19 MB, 29 Arabic letters plus a
word separator, one frame per 40 ms) in `AssetSources/models/quran-asr-tiny/` (from Hugging Face
`Abdou/quran-asr-tiny`; its training code is under `code/`). It was trained on single-ayah clips:
a window holding several phrases loses whole phrases, so the model runs once per pause-piece
(at most 12 s), never on long windows.

**Locate moves** (`locate.py` docstring): next, repeat, back up to 40 words, skip up to 30 (missed
words are recovered and get timings from forced alignment), jump, start, opener (isti'adha or
basmala, then a surah or ayah start), insert (noise or non-Quran speech), merge/split of 2–3 words.
Only regions the heard bigrams point to are searched (about 7k of 77k positions).
**Runs:** every repeat, back, jump or opener starts a new run, so each recited occurrence becomes its own caption.
**Ambiguity:** a run whose exact words occur elsewhere (for example the Ar-Rahman refrain, 31 times)
with nothing else from that surah in the recording is flagged `ambiguous`, with its alternatives listed.
**Confidence:** word = median letter probability x (1 - 0.5 x letter distance); a recovered word
gets x 0.5. A caption is flagged when its mean is below 0.6 or more than 25% of its words are weak.
Word word index = app index (ayah text split on spaces, 0-based); ۞/۩ are silent and added to ayah-edge captions.

## Use
```
pip install --user rapidfuzz onnxruntime numpy           # plus ffmpeg on PATH
python Tools/aligner/align.py recitation.mp3 --json out.json
python Tools/aligner/make_testset.py                      # EveryAyah, reciters unseen by the model
python Tools/aligner/evaluate.py                          # score against known answers
python -m unittest discover -s Tools/aligner/tests        # decoder + CTC cases (C# port must pass them)
python Tools/aligner/debug_one.py recitation.mp3          # pieces, heard words, every decoder move
python Tools/aligner/preview.py a.mp4 b.aac               # align, ADD to one preview page (switch recordings at the top),
                                                          # captions appear word by word; ✓/✗, F = flag, export review JSON; --fresh starts over
```

## Results (2026-12-03, i5-10210U laptop CPU, 2 threads)
10 test recitations, 590 s: **54/54 ayah occurrences** (ayah repeat, going back two ayahs,
cross-surah with basmala, surah jump, long ayahs 2:255 and 2:282, 10 dB noise). No caption edge spills
more than 0.25 s outside its ayah. About 19x real time with both cuttings and hole re-hearing (5 min of audio in about 16 s here; a phone
is slower, still to be measured). The refrain-only clip is flagged ambiguous. One "extra": 2:282
contains a genuine phrase repeat by the reciter (the model hears "الله ربه" twice, 0:31–0:38),
which the answer key (file boundaries) cannot know.

User recordings (Downloads, 2026-12-03; no answer key, needs listening): WhatsApp audio = 32:21–22,
one clean run. Video "今夜…" = Luqman 31:33 with three go-backs (from words 18, 22 and 26). Video "的现场表演…" =
Al-Ahzab 33:64–68, live recitation with echo and many go-backs; captions between 0:37 and 1:52 are flagged low.

User review round 1 (`reviews/2026-12-03-user-flags.json`): a missed repeat with no pause before it, late "إِنَّ"/"إِنَّا" starts, and a held final madd cut short. All fixed.

Round 2 (`reviews/2026-12-03-user-flags-round2.json`, video 3: live, echo): fixed late خالدين, held النار cut short
(echo tail), early النار, من العذاب missing. Not fixed (the model does not hear these through the echo in any window):
the stopped يليتنا at 0:43, the stretched الله at 0:53, the repeat at 1:13.

## In the browser (no Python needed to align)

`python Tools/aligner/web/serve.py` opens `http://127.0.0.1:8765/`. Add videos or audio, press **Align**
(or **Align all**); the model runs inside the browser (onnxruntime-web 1.31.1, MIT, vendored in
`web/vendor/`, wasm on 1-4 threads; the server sends the cross-origin isolation headers threads need).
Same review UI as the preview (words appear as recited, switcher, ✓/✗, flags per recording, export).
Recordings and captions are kept in the browser's IndexedDB; flags in localStorage keyed by file name + size.

- `web/aligner/*.js` is a line-for-line port of `qalign/` (fbank, vad, acoustic, quran, locate, ctc, pipeline);
  keep them in step. `node Tools/aligner/web/compare.mjs <media...>` runs the JS port in Node (ffmpeg decode)
  against `align.py`: identical captions on all 13 files (test set + user files).
- `web/index.html` is GENERATED from `preview_template.html` + `web/page_align.js` by `web/build_page.py`.
- In the browser Chrome decodes and resamples the audio itself (not ffmpeg), so borderline spots in noisy
  recordings can differ slightly from Python. Speed here: ~2-4x real time (Python ~19x).

## Known gaps / next
- Truth is ayah-level only: word timing accuracy is unmeasured (needs hand-timed words, e.g. captions made in the app).
- Live/echo recordings: a few heard fragments stay "unrecognised" (likely partial repeats).
- Hafs only (the text). The model also hears Warsh, but the Warsh text is not bundled.
- Held madd under noise: the unheard tail is not timed (the caption ends where the reciter was last heard).
- Next: real user recitations (phone mic, echo, music), then the on-device benchmark (Huawei STK), then the C# port.

## Audio clean-up (default)

Every tool cleans the audio before the model hears it: `--clean voice` = WPE dereverb (echo/reverb removed) -> level boost. Spleeter (music) and GTCRN (noise) are opt-in (`--clean spleeter+dereverb+level`): on the live video they removed parts of the recitation and the captions went wrong. Playback/export keep the original; timings are unchanged. `--clean none` turns it off; any chain like `dereverb+level` also works. preview.py saves the cleaned audio as `*.cleaned.wav` next to the JSON.

## Stop words before a go-back

A reciter who stops and goes back often stops on a held word the model mishears; the decoder glued it to the word before or to the restart, so its first reading never showed. Before every go-back the stretch from the run's last word to the restart is force-aligned with and without the next 1-2 Quran words, both as heard in the recording and heard alone; the words are added when the model really fired their letters (`STOP_*` in pipeline.py; same in web/aligner/pipeline.js). Held madd at a pause may now last up to 5 s past the last heard letter (was 2.5 s).
