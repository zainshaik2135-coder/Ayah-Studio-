"""Any audio/video file -> float32 mono 16 kHz, via ffmpeg (the app will use MediaCodec)."""
import subprocess

import numpy as np

from .fbank import SAMPLE_RATE


def load(path: str) -> np.ndarray:
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
           "-f", "f32le", "-"]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()
