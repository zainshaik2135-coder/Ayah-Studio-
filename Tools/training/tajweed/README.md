# Tajweed-v2 fine-tune

Continues HisnLabs Tajweed-v2 (Apache-2.0, `AssetSources/models/hisnlabs-tajweed-v2`) on what its own training
never had (its README: phone-like augmentation only, one ayah per clip): stops, going back, repeats, joined ayahs,
hall reverb 0.8-3 s, PA echo, crowd, music. Same aligner interface after export, so the app and
`Tools/aligner/v3/tajweed_v2.py` take the new file as is.

- `net.py`: Tajweed-v2 rebuilt in PyTorch from its fp32 ONNX (Whisper-base encoder + riwaya vector + phoneme CTC
  head; anonymous MatMul weights named by following the graph). Parity: 100/100 tensors, 100 % of frames, max
  log-prob difference 0.0002 (`parity.py`).
- `features.py`: Whisper log-mel (numpy reference = the aligner's; batch version on the GPU, 1e-6 apart), 0.4 s of
  silence either side as at inference.
- `data.py`: AYS-2.0's clips (`ays2/data.py`: compositions + degradations + the clean clip); labels = ASR-2.0's
  units of the words said (`ays2/labels.py`, waqf/ibtida forms at cuts) split into Tajweed-v2 symbols (all 250
  units split cleanly). The original scores 0.87 % symbol error vs these labels on clean clips: they fit.
- `train.py`: loss = CTC(labels) + 0.3 KL(original on the CLEAN clip || new model on the degraded clip), AdamW
  3e-5 encoder / 3e-4 head, warmup 300, cosine over the run. Eval prints symbol error new / original on clean,
  hard and repeat clips.
- `export.py`: same ONNX interface (mel, riwaya -> logprobs), int8 dynamic MatMul (25 MB; 99.2 % frames vs fp32,
  shipped int8: 99.0 %).

## Run (Kaggle, driven from this PC)

```
set PY=%LOCALAPPDATA%\AyahStudio\training-venv\Scripts\python.exe
%PY% kaggle\drive.py start --line tajweed --set train.hours=2.5   # CPU check, then the GPU run
%PY% kaggle\drive.py status --line tajweed
%PY% kaggle\drive.py fetch --line tajweed   # -> %LOCALAPPDATA%\AyahStudio\tajweed-state\runs\<n>\state\export\tajweed-ft.int8.onnx
```
First run seeded with the fine-tuning line's manifest (15 everyayah reciters, ~210 h): it only downloads.

## Judging a model (go / no-go)

`TajweedV2(toks, path=<int8.onnx>)`; `V3_MODEL=tajweed-v2` in `Tools/aligner/v3/tune_costs.py` hears with the
model in `V3_TAJWEED_ONNX` when set. Baseline (original): clean 1.69 s / echo 5.29 s / live 16.76 s, user checks
4/9. Go = user checks up, clean not worse.

Local CPU smoke test (minutes): a 30-item manifest in `<state>/`, `prepare.py --config tajweed/config.yaml --set
paths...` to download, then `train.py ... --set train.hours=0.04 --set train.fp16=false --set train.num_workers=0
--set train.max_batch_seconds=40`.

Data: everyayah.com recordings (personal-use terms): a model trained here stays a test model until that is cleared.
