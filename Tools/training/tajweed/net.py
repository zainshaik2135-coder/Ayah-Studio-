"""Tajweed-v2 (HisnLabs, Apache-2.0) in PyTorch, rebuilt from its own fp32 ONNX: the fine-tuning start point.

Network (its modeling.py): Whisper-base ENCODER (tarteel-ai/whisper-base-ar-quran; 2 convs, 6 pre-LN layers, d 512,
8 heads, ffn 2048, sinusoid-free learned positions up to 1500 frames = 30 s) + a riwaya vector added to every frame +
the phoneme CTC head (42 symbols + blank, 50 frames/s). Only the phoneme head is in the ONNX (the sifat heads were
dropped at export) and only it is trained here.

Input: Whisper log-mel [B, 80, T] (T even, <= 3000) + real mel lengths; output log-probs [B, T/2, 43] + lengths.
The ONNX keeps bias / norm / embedding names (m.enc.layers.N....) but its MatMul weights are anonymous: build()
names each by following the graph (MatMul -> Add of a named bias; the bias-less 512x512 of a layer is k_proj).
"""
import math

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

D, HEADS, FFN, LAYERS, N_MELS, MAX_POS, VOCAB = 512, 8, 2048, 6, 80, 1500, 43
BLANK = 0


class Layer(nn.Module):
    def __init__(self):
        super().__init__()
        self.self_attn_layer_norm = nn.LayerNorm(D)
        self.q_proj = nn.Linear(D, D)
        self.k_proj = nn.Linear(D, D, bias=False)
        self.v_proj = nn.Linear(D, D)
        self.out_proj = nn.Linear(D, D)
        self.final_layer_norm = nn.LayerNorm(D)
        self.fc1 = nn.Linear(D, FFN)
        self.fc2 = nn.Linear(FFN, D)

    def forward(self, x, key_mask):
        b, t, _ = x.shape
        h = self.self_attn_layer_norm(x)
        q = self.q_proj(h).view(b, t, HEADS, D // HEADS).transpose(1, 2)
        k = self.k_proj(h).view(b, t, HEADS, D // HEADS).transpose(1, 2)
        v = self.v_proj(h).view(b, t, HEADS, D // HEADS).transpose(1, 2)
        a = F.scaled_dot_product_attention(q, k, v, attn_mask=key_mask)
        x = x + self.out_proj(a.transpose(1, 2).reshape(b, t, D))
        return x + self.fc2(F.gelu(self.fc1(self.final_layer_norm(x))))


class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv1 = nn.Conv1d(N_MELS, D, 3, padding=1)
        self.conv2 = nn.Conv1d(D, D, 3, stride=2, padding=1)
        self.embed_positions = nn.Embedding(MAX_POS, D)
        self.layers = nn.ModuleList(Layer() for _ in range(LAYERS))
        self.layer_norm = nn.LayerNorm(D)
        self.riwaya = nn.Embedding(2, D)
        self.head = nn.Linear(D, VOCAB)

    def forward(self, mel, mel_lens=None, riwaya=None):
        x = F.gelu(self.conv1(mel))
        x = F.gelu(self.conv2(x)).transpose(1, 2)
        t = x.shape[1]
        x = x + self.embed_positions.weight[:t]
        rw = riwaya if riwaya is not None else torch.zeros(x.shape[0], dtype=torch.long, device=x.device)
        x = x + self.riwaya(rw)[:, None, :]
        if mel_lens is None:
            out_lens = torch.full((x.shape[0],), t, dtype=torch.long, device=x.device)
            mask = None
        else:
            out_lens = torch.clamp((mel_lens + 1) // 2, max=t)
            valid = torch.arange(t, device=x.device)[None, :] < out_lens[:, None]
            mask = torch.zeros(valid.shape, dtype=x.dtype, device=x.device).masked_fill(~valid, -1e4)[:, None, None, :]
        for layer in self.layers:
            x = layer(x, mask)
        return F.log_softmax(self.head(self.layer_norm(x)).float(), dim=-1), out_lens


def count_params(m):
    return sum(p.numel() for p in m.parameters())


def build(onnx_path):
    """Net with Tajweed-v2's weights from its fp32 ONNX. Returns (net, report)."""
    import onnx
    from onnx import numpy_helper

    g = onnx.load(onnx_path).graph
    init = {t.name: numpy_helper.to_array(t) for t in g.initializer}
    consumers = {}
    for n in g.node:
        for i in n.input:
            consumers.setdefault(i, []).append(n)
    named = {}
    layer_of_mm = []  # (layer index or None, matmul weight name, bias name or None, shape)
    for n in g.node:
        if n.op_type != "MatMul":
            continue
        w = next((i for i in n.input if i in init and not i.startswith("m.")), None)
        if w is None:
            continue
        bias = None
        for c in consumers.get(n.output[0], []):
            if c.op_type == "Add":
                bias = next((i for i in c.input if i.startswith("m.") and i.endswith(".bias")), None)
                if bias:
                    break
        layer_of_mm.append((w, bias, init[w].shape))
    # assign: a biased MatMul takes its bias's module name; the bias-less 512x512 between a layer's ones is k_proj
    cur_layer = 0
    for w, bias, shape in layer_of_mm:
        if bias is not None:
            mod = bias[len("m."):-len(".bias")]
            if ".layers." in mod:
                cur_layer = int(mod.split(".layers.")[1].split(".")[0])
            named[mod + ".weight"] = w
        elif tuple(shape) == (D, D):
            named[f"enc.layers.{cur_layer}.self_attn.k_proj.weight"] = w
        elif tuple(shape) == (D, VOCAB):
            named["heads.phonemes.weight"] = w
    net = Net()
    sd = net.state_dict()
    loaded = 0

    def put(dst, arr):
        nonlocal loaded
        t = torch.from_numpy(np.ascontiguousarray(arr)).float()
        assert sd[dst].shape == t.shape, (dst, sd[dst].shape, t.shape)
        sd[dst] = t
        loaded += 1

    def src_to_dst(src):
        s = src[len("m."):] if src.startswith("m.") else src
        s = s.replace("enc.", "", 1) if s.startswith("enc.") else s
        s = s.replace("self_attn.", "") if ".self_attn." in s else s
        s = s.replace("heads.phonemes.", "head.")
        return s

    for name, arr in init.items():
        if name.startswith("m."):
            put(src_to_dst(name), arr)
    for mod_w, w in named.items():
        put(src_to_dst(mod_w), init[w].T)  # MatMul stores [in, out]
    net.load_state_dict(sd)
    return net.eval(), {"loaded": loaded, "params": len(sd)}


def load(path, device="cpu"):
    net = Net()
    net.load_state_dict(torch.load(path, map_location="cpu"))
    return net.to(device).eval()
