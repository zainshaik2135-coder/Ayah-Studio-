"""Export CohereLabs/cohere-transcribe-2.0-nano (Apache-2.0) to two ONNX graphs for the phone.

encoder.onnx  feats [1, T, 128] (normalized log-mel, see nano_ref.features)
              -> cross_k, cross_v [L, 1, 8, F, 128]  (decoder cross-attention keys/values, all 4 layers)
                 ctc_logp [1, F, 14965]               (word timestamp head, log-softmax, 80 ms frames)
                 bound_logp [1, T, 2]                 (word boundary head, log-sigmoid, 10 ms frames)
decoder.onnx  ids [1, n], past_k/past_v [L, 1, 4, P, 128], cross_k/cross_v
              -> logits [1, V] (last position), present_k/present_v [L, 1, 4, P+n, 128]

The wrappers call the model's own modules; the 1x1 convolutions of the conformer conv module are run as matrix
multiplies (same weights) so dynamic int8 quantization covers them. Batch 1, no padding (the phone transcribes
one piece at a time).

    <bakeoff-venv>\\Scripts\\python.exe Tools/aligner/cohere/export_nano.py
"""
import json, os, sys
import torch
import torch.nn.functional as F
from torch import nn

ROOT = r"C:\Users\cyber\OneDrive\Ayah Studio unity"
MODEL = os.path.join(ROOT, "AssetSources", "models", "cohere-transcribe-2.0-nano")
OUT = os.path.join(MODEL, "onnx")


def rope(x, cos, sin):
    h = x.shape[-1] // 2
    rot = torch.cat((-x[..., h:], x[..., :h]), dim=-1)
    return x * cos + rot * sin


class Encoder(nn.Module):
    def __init__(self, m):
        super().__init__()
        self.enc = m.model.encoder
        self.proj = m.model.multi_modal_projector
        self.dec_layers = m.model.decoder.layers
        self.head = m.alignment_head
        cfg = m.config.alignment_head_config
        self.ts_layer, self.wb_layer = cfg.word_timestamp_layer, cfg.word_boundary_layer

    def block(self, b, h, cos, sin):
        r = h
        h = r + 0.5 * b.feed_forward1(b.norm_feed_forward1(h))
        # self-attention (bidirectional)
        a = b.self_attn
        x = b.norm_self_att(h)
        T = x.shape[1]
        q = a.q_norm(a.q_proj(x).view(1, T, -1, a.head_dim)).transpose(1, 2)
        k = a.k_norm(a.k_proj(x).view(1, T, -1, a.head_dim)).transpose(1, 2)
        v = a.v_proj(x).view(1, T, -1, a.head_dim).transpose(1, 2)
        q, k = rope(q, cos, sin), rope(k, cos, sin)
        w = torch.softmax(torch.matmul(q, k.transpose(2, 3)) * a.scaling, dim=-1)
        o = torch.matmul(w, v).transpose(1, 2).reshape(1, T, -1)
        h = h + a.o_proj(o)
        # convolution module, pointwise convs as matmuls
        c = b.conv
        x = b.norm_conv(h)
        x = F.linear(x, c.pointwise_conv1.weight.squeeze(-1), c.pointwise_conv1.bias)
        x = F.glu(x, dim=-1).transpose(1, 2)
        x = c.depthwise_conv(x)
        x = c.norm(x)
        x = c.activation(x).transpose(1, 2)
        x = F.linear(x, c.pointwise_conv2.weight.squeeze(-1), c.pointwise_conv2.bias)
        h = h + x
        h = h + 0.5 * b.feed_forward2(b.norm_feed_forward2(h))
        return h

    def forward(self, feats):
        h = self.enc.subsampler(feats, None)
        Fn = h.shape[1]
        pos = torch.arange(Fn)[None]
        cos, sin = self.enc.rotary_emb(h, pos)
        cos, sin = cos[:, None], sin[:, None]
        taps = {}
        for i, b in enumerate(self.enc.layers):
            h = self.block(b, h, cos, sin)
            if i in (self.ts_layer, self.wb_layer):
                taps[i] = h
        h = self.enc.out_norm(h)
        mem = self.proj(h)
        ks, vs = [], []
        for layer in self.dec_layers:
            ca = layer.encoder_attn
            ks.append(ca.k_norm(ca.k_proj(mem).view(1, Fn, -1, ca.head_dim)).transpose(1, 2))
            vs.append(ca.v_proj(mem).view(1, Fn, -1, ca.head_dim).transpose(1, 2))
        ts_head = self.head.word_timestamp_head[str(self.ts_layer)]
        ctc = F.linear(taps[self.ts_layer], ts_head.weight.squeeze(-1), ts_head.bias)
        projected = self.head.projector(taps[self.wb_layer], feats)
        bound = self.head.word_boundary_head(projected, None)
        return (torch.stack(ks), torch.stack(vs), torch.log_softmax(ctc, -1), F.logsigmoid(bound))


class Decoder(nn.Module):
    def __init__(self, m):
        super().__init__()
        self.dec = m.model.decoder
        self.out = m.proj_out

    def forward(self, ids, past_k, past_v, cross_k, cross_v):
        h = self.dec.embed_tokens(ids)
        n = ids.shape[1]
        P = past_k.shape[3]
        pos = (torch.arange(n) + P)[None]
        cos, sin = self.dec.rotary_emb(h, pos)
        cos, sin = cos[:, None], sin[:, None]
        # causal: query i (absolute P+i) sees keys 0..P+i
        kpos = torch.arange(P + n)[None, :]
        qpos = (torch.arange(n) + P)[:, None]
        mask = torch.where(kpos <= qpos, 0.0, float("-inf"))
        new_k, new_v = [], []
        for li, layer in enumerate(self.dec.layers):
            a = layer.self_attn
            x = layer.input_layernorm(h)
            q = a.q_norm(a.q_proj(x).view(1, n, -1, a.head_dim)).transpose(1, 2)
            k = a.k_norm(a.k_proj(x).view(1, n, -1, a.head_dim)).transpose(1, 2)
            v = a.v_proj(x).view(1, n, -1, a.head_dim).transpose(1, 2)
            q, k = rope(q, cos, sin), rope(k, cos, sin)
            k = torch.cat([past_k[li], k], dim=2)
            v = torch.cat([past_v[li], v], dim=2)
            new_k.append(k); new_v.append(v)
            rep = a.num_key_value_groups
            kk = k.repeat_interleave(rep, dim=1)
            vv = v.repeat_interleave(rep, dim=1)
            w = torch.softmax(torch.matmul(q, kk.transpose(2, 3)) * a.scaling + mask, dim=-1)
            o = torch.matmul(w, vv).transpose(1, 2).reshape(1, n, -1)
            h = h + a.o_proj(o)
            ca = layer.encoder_attn
            x = layer.post_attention_layernorm(h)
            q = ca.q_norm(ca.q_proj(x).view(1, n, -1, ca.head_dim)).transpose(1, 2)
            w = torch.softmax(torch.matmul(q, cross_k[li].transpose(2, 3)) * ca.scaling, dim=-1)
            o = torch.matmul(w, cross_v[li]).transpose(1, 2).reshape(1, n, -1)
            h = h + ca.o_proj(o)
            h = h + layer.mlp(layer.final_layernorm(h))
        h = self.dec.norm(h[:, -1:])
        return self.out(h)[:, 0], torch.stack(new_k), torch.stack(new_v)


def main():
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor
    os.makedirs(OUT, exist_ok=True)
    proc = AutoProcessor.from_pretrained(MODEL)
    m = AutoModelForSpeechSeq2Seq.from_pretrained(MODEL, dtype=torch.float32).eval()
    enc, dec = Encoder(m).eval(), Decoder(m).eval()
    L = len(m.model.decoder.layers)
    kvh = m.config.decoder_config.num_key_value_heads
    hd = m.config.decoder_config.head_dim
    feats = torch.randn(1, 800, 128)
    with torch.no_grad():
        ck, cv, ctc, bound = enc(feats)
        torch.onnx.export(enc, (feats,), os.path.join(OUT, "encoder.onnx"), dynamo=False, opset_version=17,
                          input_names=["feats"], output_names=["cross_k", "cross_v", "ctc_logp", "bound_logp"],
                          dynamic_axes={"feats": {1: "T"}, "cross_k": {3: "F"}, "cross_v": {3: "F"},
                                        "ctc_logp": {1: "F"}, "bound_logp": {1: "T"}})
        ids = torch.tensor([[13764, 7, 4, 8, 9, 10]], dtype=torch.long)
        pk = torch.zeros(L, 1, kvh, 0, hd)
        torch.onnx.export(dec, (ids, pk, pk.clone(), ck, cv), os.path.join(OUT, "decoder.onnx"), dynamo=False,
                          opset_version=17,
                          input_names=["ids", "past_k", "past_v", "cross_k", "cross_v"],
                          output_names=["logits", "present_k", "present_v"],
                          dynamic_axes={"ids": {1: "n"}, "past_k": {3: "P"}, "past_v": {3: "P"},
                                        "cross_k": {3: "F"}, "cross_v": {3: "F"},
                                        "present_k": {3: "PN"}, "present_v": {3: "PN"}})
    # prompt ids and vocab for the phone
    conv =[[{"role": "user", "content": [{"type": "audio", "path": "x"},
                                           {"type": "text", "language": "ar", "transcript_mode": "verbatim"}]}]]
    text = proc.apply_chat_template(conv, tokenize=False, add_generation_prompt=True)
    text = text[0] if isinstance(text, list) else text
    ids = [proc.decoder_start_token_id] + proc.tokenizer(text, add_special_tokens=False)["input_ids"]
    cfg = {"prompt_ids": ids, "prompt_tokens": proc.tokenizer.convert_ids_to_tokens(ids),
           "eos_id": m.config.eos_token_id, "max_tokens": 448,
           "ctc_blank": proc.alignment_tokenizer.convert_tokens_to_ids("▁"),
           "layers": L, "kv_heads": kvh, "head_dim": hd}
    json.dump(cfg, open(os.path.join(OUT, "nano_config.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(cfg, ensure_ascii=False))
    print("exported to", OUT)


if __name__ == "__main__":
    main()
