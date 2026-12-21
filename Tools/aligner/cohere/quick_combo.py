"""One clip, several encoder/decoder combinations: which quantized graph breaks the text.

    python quick_combo.py <wav> enc1:dec1 enc2:dec2 ...
"""
import os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, ".."))
import nano_ref  # noqa
from qalign import audio as qaudio  # noqa

MODEL = r"C:\Users\cyber\OneDrive\Ayah Studio unity\AssetSources\models\cohere-transcribe-2.0-nano"
wave = qaudio.load(sys.argv[1])
for combo in sys.argv[2:]:
    e, d = combo.split(":")
    t = time.time()
    n = nano_ref.Nano(MODEL, e, d)
    r = n.transcribe(wave)
    print(f"{combo}: {time.time() - t:.0f}s | {r['text'][:120]}", flush=True)
