# Fine-tuning the aligner's acoustic model

Continues training the shipped `quran-asr-tiny` model (MIT; its model/features/augmentation code is reused here,
see `LICENSE-quran-asr-tiny.txt`) on the cases where the aligner fails: a reciter stopping and going back,
a word said twice, ayahs run together, hall/mosque echo, PA speakers, crowds and music.

The shipped model was trained on one clean ayah per clip, so it **completes ayahs from memory**: cut a
recording right after a word and it still "hears" the rest of the ayah, and it drops one copy of a repeat.
`compose.py` builds clips that stop, go back and repeat, labelled with exactly the words said.

## Run on Kaggle (driven from this PC)

```
set PY=%LOCALAPPDATA%\AyahStudio\training-venv\Scripts\python.exe
%PY% kaggle\drive.py start [--fresh] [--set train.hours=0.2 ...]   # upload code (+ last state), start a run (2x T4)
%PY% kaggle\drive.py status
%PY% kaggle\drive.py fetch          # state -> %LOCALAPPDATA%\AyahStudio\training-state (current\ + runs\<n>\)
%PY% kaggle\drive.py log 80
```
One run (<= 12 h): download recordings (first run: also time every word with the shipped model), fine-tune
until the budget, export `state/export/model.int8.onnx`. The next `start` continues from the fetched state.
Fetched models appear in the aligner page's **Model** menu (`Tools/aligner/web/serve.py`) and work with
`Tools/aligner/align.py --model` / `evaluate.py --model`.

`start` first verifies the uploaded dataset, then runs `run.py` in check mode on a CPU kernel (`ayah-train-check`,
minutes, no GPU quota) and only then queues the GPU run; it refuses while `ayah-train` is queued/running
(`--force`, `--skip-check`; `drive.py check` = the check alone). Kaggle UNZIPS uploaded `.zip` files
(`code.zip` arrives as `code/`): `run.py` accepts both.

## Run on Colab (free T4, from the browser)

```
%PY% kaggle\drive.py colab                     # -> %LOCALAPPDATA%\AyahStudio\colab\ (bundle zip + ayah_train.ipynb)
%PY% kaggle\drive.py colab-import <zip|dir>    # downloaded Drive ayah-train/state -> runs\<n> (current\ untouched)
%PY% kaggle\drive.py adopt <n>                 # make runs\<n> what the next Kaggle run continues from
```
Upload `ayah_train.ipynb` to Colab, T4 runtime, Run all, give it the bundle once (kept in Drive `ayah-train/`).
State lives in Drive `ayah-train/state` (checkpoints every few minutes): after a disconnect, Run all continues.
Cell 4 exports if the session was cut off first. Same `run.py` (AYAH_* env vars). A Colab run and a Kaggle run
are separate lines: compare with `evaluate.py --model`, then `adopt` the better one.

## Files

| file | what |
|---|---|
| `config.yaml` | reciters, hours, composition mix, degradations, learning rate (override with `--set key=value`) |
| `prepare.py` | download (everyayah.com), labels from the app's bundled Quran (`Tools/aligner/qalign/quran.py`), word times by forced alignment (`qalign/ctc.py`) |
| `train.py` | fine-tune (DDP over all GPUs, fp16, exact resume, stops on time); validation letter error on clean / hard / repeat clips |
| `export.py` | ONNX + int8, same interface as the shipped model; parity check against PyTorch |
| `quran_asr/recover.py` | PyTorch weights rebuilt from the shipped int8 ONNX (start of fine-tuning) |
| `quran_asr/compose.py` | stop-and-go-back, repeated word, restart, multi-ayah clips |
| `quran_asr/hard.py` | hall reverb 0.8-3 s, slap echoes, PA colouring, crowd murmur, music-like beds |
| `kaggle/run.py`, `kaggle/drive.py` | Kaggle entry point; local driver |
| `tests/` | `python -m unittest discover -s tests` (labels match the composed audio) |

Local smoke test (CPU, minutes): `prepare.py`/`train.py`/`export.py --config config.yaml --set paths.state_dir=... --set data.surahs=[1,112] --set data.hours_per_reciter=0.2 --set train.hours=0.03 --set train.fp16=false`.

Data: everyayah.com recordings (personal-use terms; check before shipping a model trained on them).
