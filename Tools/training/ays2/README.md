# AYS-2.0: our own speech model, trained to behave like ASR-2.0

ASR-2.0 (the aligner app's model, `AssetSources/models/ayahstudio-v3/ayahstudio_v3.1.int8.onnx`) is icefall's
Zipformer2 "medium" (65 M parameters, causal streaming CTC, 0.48 s chunks, 256-frame left context at 50 Hz,
80-dim fbank in, one prediction per 40 ms over 250 sound units + blank). Its package has the weights, the unit
set and per-ayah pronunciations, but **no training audio and no training script**.

AYS-2.0 = the same network (icefall code vendored in `zipformer2/`, Apache-2.0, `k2` replaced by `k2.py`),
**random start**, trained on our recordings with two signals per clip:

- **labels**: the sound units of the words heard (`labels.py`, from the aligner's word map `v3_ref.bin`; stop forms
  at cuts: final short vowel silent, ة -> ه, ibtida hamza after a stop, wasl sounds only when reading on).
  ASR-2.0 itself scores 1.2 % unit error against them on clean ayahs, 4.9 % on stop/repeat clips;
- **teacher**: ASR-2.0's per-frame predictions on the CLEAN clip, while AYS-2.0 hears it degraded (hall, PA,
  crowd, music, phone; `quran_asr/hard.py`, `audio.py`) and composed (stop, go back, repeat: `compose.py`).
  Loss = 0.3 CTC + 1.0 KL(ASR-2.0 || AYS-2.0).

`teacher.py` rebuilds ASR-2.0 in PyTorch from its own ONNX (our export of the same network gives an identical
graph: 10,461 nodes, same tensor names; folded tensors inverted: slices, exp, softmax). Parity with the ONNX:
99.0-99.6 % of frames, identical unit sequence on clean audio (`parity.py`). The teacher is rebuilt at the start
of every run and never shipped. `export.py` writes ASR-2.0's exact ONNX interface (same inputs, 98 states,
metadata), so the aligner app and `Tools/aligner/v3` run AYS-2.0 by swapping the file (72 MB int8).

## Run (Kaggle, driven from this PC)

```
set PY=%LOCALAPPDATA%\AyahStudio\training-venv\Scripts\python.exe
%PY% kaggle\drive.py start --line ays2      # CPU check (incl. teacher rebuild) then the GPU run (2x T4, ~11 h)
%PY% kaggle\drive.py status --line ays2
%PY% kaggle\drive.py fetch --line ays2      # -> %LOCALAPPDATA%\AyahStudio\ays2-state\runs\<n>\state\export\ays2.int8.onnx
```
Own Kaggle objects (`ays2-train`, `ays2-train-check`, datasets `ays2-train-code` / `ays2-train-state`, private) and
local state (`%LOCALAPPDATA%\AyahStudio\ays2-state`). The first run is seeded with the fine-tuning line's manifest
(15 everyayah reciters, ~210 h, word times): it only downloads. Each run continues from the last fetched one.

The log prints, per evaluation, unit error AYS-2.0 / ASR-2.0 on clean, hard and repeat clips and the share of
frames where AYS-2.0's best unit equals ASR-2.0's. Done = AYS-2.0 within reach of ASR-2.0 on clean, better on hard
and repeat; then the aligner benchmark (`Tools/aligner/v3/tune_costs.py` with `V3_MODEL=<ays2.int8.onnx>`, against
`V3_MODEL=<ayahstudio_v3.1.int8.onnx>`) and the phone replays decide whether it replaces ASR-2.0.

Local CPU smoke test (minutes): `train.py --config config.yaml --set paths.state_dir=... --set paths.data_dir=...
--set train.hours=0.05 --set train.fp16=false --set train.num_workers=0 --set train.max_batch_seconds=40`.

Data: everyayah.com recordings (personal-use terms): AYS-2.0 stays a test model until that is cleared or replaced.
