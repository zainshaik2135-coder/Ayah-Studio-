# Ayah Studio v3 / v3.1 speech model

Streaming CTC phoneme recogniser for Quran recitation (int8 ONNX, 40 ms frames, 251 phoneme tokens + blank 250).

| File | What |
|---|---|
| `ayahstudio_v3.int8.onnx`, `ayahstudio_v3.1.int8.onnx` | the models (v3.1 is the default in the aligner app) |
| `tokens.txt`, `phoneme_units.json` | token set |
| `ordered_quran_phonemes.json`, `quran_text2phoneme.json` | the recited sound of every ayah (continuous reading, ayah ends stopped) |
| `config.json` | model config |
| `export_quran_streaming_onnx.py`, `decode_with_confidence.py`, `quran_per_eval.py`, `quran_wer_retrieval.py` | export / evaluation scripts |

Used by `Tools/aligner/v3` (Python reference) and `Tools/v3-aligner-app` (Android). Licence: NO permission to use (user, 2026-12-25). Do not ship, sell or train from it; `LICENSE` here is not a grant.
