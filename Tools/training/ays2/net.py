"""AYS-2.0 network: icefall Zipformer2 (Apache-2.0, vendored in ./zipformer2) with a CTC head over the 250 sound
units + blank (id 250). Same layout as ASR-2.0 (its ONNX metadata: icefall's "medium" config, causal, streaming
chunk 48 feature frames = 0.48 s, left context 256 frames at 50 Hz), so the exported ONNX has ASR-2.0's exact
interface and the aligner app / Python aligner run it unchanged.

Frames: 80-dim fbank at 100 Hz -> Conv2dSubsampling (50 Hz) -> Zipformer2 (output_downsampling 2) -> 25 Hz
(one prediction per 40 ms).
"""
import os
import sys

import torch
import torch.nn as nn

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "zipformer2"))
from scaling import ScheduledFloat  # noqa: E402
from subsampling import Conv2dSubsampling  # noqa: E402
from zipformer import Zipformer2  # noqa: E402

VOCAB = 251          # 250 units + blank
BLANK = 250
FEAT_DIM = 80
CHUNK = 24           # 50 Hz frames per streaming chunk (= decode_chunk_len 48 feature frames)
LEFT = 256           # 50 Hz frames of left context (ASR-2.0: 256,128,64,32,64,128 per stack)

CONFIG = dict(       # ASR-2.0's metadata, icefall egs/librispeech/ASR/zipformer defaults otherwise
    num_encoder_layers=(2, 2, 3, 4, 3, 2),
    downsampling_factor=(1, 2, 4, 8, 4, 2),
    feedforward_dim=(512, 768, 1024, 1536, 1024, 768),
    num_heads=(4, 4, 4, 8, 4, 4),
    encoder_dim=(192, 256, 384, 512, 384, 256),
    encoder_unmasked_dim=(192, 192, 256, 256, 256, 192),
    query_head_dim=(32,) * 6,
    value_head_dim=(12,) * 6,
    pos_head_dim=(4,) * 6,
    pos_dim=192,     # ASR-2.0: linear_pos in 192 (Zipformer2 class default; train.py default is 48)
    cnn_module_kernel=(31, 31, 15, 15, 15, 31),
)


class Net(nn.Module):
    """encoder_embed + encoder + ctc_output (names follow icefall's AsrModel, so its exporter fits)."""

    def __init__(self, chunk_sizes=(CHUNK,), left_frames=(LEFT,)):
        super().__init__()
        c = CONFIG
        self.encoder_embed = Conv2dSubsampling(
            in_channels=FEAT_DIM, out_channels=c["encoder_dim"][0],
            dropout=ScheduledFloat((0.0, 0.3), (20000.0, 0.1)))
        self.encoder = Zipformer2(
            output_downsampling_factor=2,
            downsampling_factor=c["downsampling_factor"],
            num_encoder_layers=c["num_encoder_layers"],
            encoder_dim=c["encoder_dim"],
            encoder_unmasked_dim=c["encoder_unmasked_dim"],
            query_head_dim=c["query_head_dim"],
            pos_head_dim=c["pos_head_dim"],
            value_head_dim=c["value_head_dim"],
            pos_dim=c["pos_dim"],
            num_heads=c["num_heads"],
            feedforward_dim=c["feedforward_dim"],
            cnn_module_kernel=c["cnn_module_kernel"],
            dropout=ScheduledFloat((0.0, 0.3), (20000.0, 0.1)),
            warmup_batches=4000.0,
            causal=True,
            chunk_size=tuple(chunk_sizes),
            left_context_frames=tuple(left_frames),
        )
        self.ctc_output = nn.Sequential(nn.Dropout(p=0.1), nn.Linear(max(c["encoder_dim"]), VOCAB),
                                        nn.LogSoftmax(dim=-1))

    def forward(self, feats, feat_lens):
        """feats [N, T, 80] (100 Hz) -> log_probs [N, T', 251] (25 Hz), lens [N]. Training picks a random chunk
        size / left context from the ones given at construction (icefall's dynamic-chunk training)."""
        x, x_lens = self.encoder_embed(feats, feat_lens)
        mask = make_pad_mask(x_lens, x.size(1))
        x = x.permute(1, 0, 2)
        enc, enc_lens = self.encoder(x, x_lens, mask)
        enc = enc.permute(1, 0, 2)
        return self.ctc_output(enc), enc_lens


def make_pad_mask(lens, max_len):
    return torch.arange(max_len, device=lens.device).expand(len(lens), max_len) >= lens.unsqueeze(1)


def count_params(m):
    return sum(p.numel() for p in m.parameters())


if __name__ == "__main__":
    n = Net()
    print("params", count_params(n))
    f = torch.randn(2, 400, FEAT_DIM)
    lp, ln = n.eval()(f, torch.tensor([400, 300]))
    print(lp.shape, ln)
