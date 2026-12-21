"""Fine-tune Tajweed-v2 on stops / repeats / echo / crowd / music (tajweed/README.md).

    python tajweed/train.py --config tajweed/config.yaml [--set key=value ...]
    torchrun --nproc_per_node=2 tajweed/train.py --config tajweed/config.yaml

Start: Tajweed-v2 rebuilt from its fp32 ONNX (net.build, exact parity). Per batch: degraded clips -> new model;
the same clips CLEAN -> the original (frozen). Loss = ctc * CTC(symbols of the words said)
+ keep * KL(original on clean || new on degraded) per frame. AdamW (encoder / head learning rates), warmup, cosine
over the run's time budget. Resumes from <state_dir>/ckpt/latest.pt; stops on train.hours.

Validation (rank 0) on clean / hard / repeat clips: symbol error vs the labels, new model / original.
"""
import csv
import json
import math
import os
import sys
import time

import numpy as np
import torch
import torch.distributed as dist
import torch.nn.functional as F

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import data as tj_data  # noqa: E402
import features  # noqa: E402
import net as net_mod  # noqa: E402
from quran_asr import compose, config, data as base_data, hard, text  # noqa: E402
from quran_asr.audio import SAMPLE_RATE  # noqa: E402
import importlib.util  # noqa: E402
_spec = importlib.util.spec_from_file_location("finetune_train", os.path.join(os.path.dirname(HERE), "train.py"))
_ft = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_ft)
Resumed, setup_dist = _ft.Resumed, _ft.setup_dist

BLANK = net_mod.BLANK


def greedy(lp, lens):
    best = lp.argmax(-1).cpu()
    out = []
    for row, n in zip(best, lens.cpu()):
        prev, ids = BLANK, []
        for t in row[: int(n)].tolist():
            if t != prev and t != BLANK:
                ids.append(t)
            prev = t
        out.append(ids)
    return out


class EvalSet(torch.utils.data.Dataset):
    """Fixed validation clips: clean, hard (fixed degradation) or repeat (back/repeat with no pause)."""

    def __init__(self, base, cfg, mode):
        self.base, self.cfg, self.mode = base, cfg, mode

    def __len__(self):
        return len(self.base.items)

    def __getitem__(self, k):
        it = self.base.items[k]
        rng = np.random.default_rng((1234, k))
        wave = self.base._load(it)
        keys = list(it["keys"])
        if self.mode == "repeat" and it.get("times") and len(keys) >= 2:
            no_pause = type(self.cfg.compose)(**{**vars(self.cfg.compose), "no_pause_prob": 1.0})
            wave, keys = compose.compose(rng.choice(["back", "repeat"]), self.base._keyed(it), wave, rng, no_pause)
        clean = wave
        if self.mode == "hard":
            always = type(self.cfg.hard)(**{**vars(self.cfg.hard), "hall_prob": 0.8, "crowd_prob": 0.5, "music_prob": 0.4})
            wave = tj_data.same_length(hard.hard_augment(wave, always, rng), len(clean))
        return wave.astype(np.float32), clean.astype(np.float32), self.base.labeler.clip_units(keys)


def evaluate(student, ref, loader, device, fp16):
    student.eval()
    e_s = e_r = total = 0
    with torch.no_grad():
        for noisy, _clean, labs in loader:
            x, xl = features.batch_mel(noisy, device)
            with torch.autocast(device.type, dtype=torch.float16, enabled=fp16):
                lp, ol = student(x, xl)
                rp, rl = ref(x, xl)
            for h, r0, lab in zip(greedy(lp, ol), greedy(rp, rl), labs):
                lab = lab.tolist()
                e_s += text.edit_distance(h, lab)
                e_r += text.edit_distance(r0, lab)
                total += len(lab)
    student.train()
    return 100 * e_s / max(1, total), 100 * e_r / max(1, total)


def kd_loss(lp, tp, lens):
    n = min(lp.shape[1], tp.shape[1])
    mask = (torch.arange(n, device=lp.device)[None] < lens[:, None]).float()
    p = tp[:, :n].exp()
    kl = (p * (tp[:, :n] - lp[:, :n])).sum(-1)
    return (kl * mask).sum(), int(mask.sum())


def main():
    args = config.parser(__doc__).parse_args()
    cfg = config.load(args.config, args.set)
    rank, world, device = setup_dist()
    torch.manual_seed(cfg.train.seed + rank)
    state_dir = cfg.paths.state_dir
    ckpt_dir = os.path.join(state_dir, "ckpt")
    os.makedirs(ckpt_dir, exist_ok=True)
    latest = os.path.join(ckpt_dir, "latest.pt")
    fp16 = bool(cfg.train.fp16) and device.type == "cuda"

    lab = tj_data.labeler(cfg.paths.ref_bin, cfg.paths.tokens)
    items = base_data.read_manifest(os.path.join(state_dir, "manifest.jsonl"))
    valid = base_data.read_manifest(os.path.join(state_dir, "valid.jsonl"))[:300]
    data_hours = sum(it["duration"] for it in items) / 3600

    ref, rep = net_mod.build(cfg.paths.init_onnx)  # the original, frozen
    for p in ref.parameters():
        p.requires_grad_(False)
    ref = ref.to(device).eval()
    student, _ = net_mod.build(cfg.paths.init_onnx)
    ck = torch.load(latest, map_location="cpu", weights_only=False) if os.path.exists(latest) else None
    if ck is not None:
        student.load_state_dict(ck["model"])
        step, epoch, done_in_epoch, hours_seen = ck["step"], ck["epoch"], ck["batches_done"], ck.get("hours_seen", 0.0)
        if rank == 0:
            print(f"resuming at step {step} (epoch {epoch}, batch {done_in_epoch})", flush=True)
    else:
        step, epoch, done_in_epoch, hours_seen = 0, 0, 0, 0.0
        if rank == 0:
            print(f"Tajweed-v2 rebuilt ({rep['loaded']}/{rep['params']} tensors, "
                  f"{net_mod.count_params(student) / 1e6:.1f}M parameters), {len(items)} recordings, {data_hours:.0f} h",
                  flush=True)
    student.to(device).train()
    model = torch.nn.parallel.DistributedDataParallel(
        student, device_ids=[device.index] if device.type == "cuda" else None) if world > 1 else student
    head = [p for n, p in student.named_parameters() if n.startswith("head.")]
    body = [p for n, p in student.named_parameters() if not n.startswith("head.")]
    opt = torch.optim.AdamW([{"params": body, "lr": cfg.train.lr_encoder, "base": cfg.train.lr_encoder},
                             {"params": head, "lr": cfg.train.lr_head, "base": cfg.train.lr_head}],
                            weight_decay=cfg.train.weight_decay)
    scaler = torch.amp.GradScaler("cuda", enabled=fp16)
    if ck is not None:
        opt.load_state_dict(ck["opt"])
        if "scaler" in ck and fp16:
            scaler.load_state_dict(ck["scaler"])
    run_start_step = step

    workers = cfg.train.num_workers
    vbase = tj_data.Clips(valid, cfg.paths.data_dir, cfg, lab, train=False)
    eval_loaders = {m: torch.utils.data.DataLoader(EvalSet(vbase, cfg, m), batch_size=8, num_workers=workers,
                                                   collate_fn=tj_data.collate) for m in ("clean", "hard", "repeat")}
    t_start = time.time()
    budget = cfg.train.hours * 3600

    def set_lr():
        warm = min(1.0, (step - run_start_step + 1) / max(1, cfg.train.warmup_steps))
        frac = min(1.0, (time.time() - t_start) / budget)
        cos = cfg.train.min_lr_fraction + (1 - cfg.train.min_lr_fraction) * 0.5 * (1 + math.cos(math.pi * frac))
        for g in opt.param_groups:
            g["lr"] = g["base"] * warm * cos

    def save():
        if rank != 0:
            return
        tmp = latest + ".tmp"
        torch.save({"model": student.state_dict(), "opt": opt.state_dict(), "scaler": scaler.state_dict(),
                    "step": step, "epoch": epoch, "batches_done": done_in_epoch, "hours_seen": hours_seen,
                    "config": config.as_dict(cfg)}, tmp)
        os.replace(tmp, latest)

    log_path = os.path.join(state_dir, "log.csv")
    last_save = time.time()
    status = {"line": "tajweed", "step": step, "started": time.strftime("%Y-%m-%d %H:%M:%S"), "budget_hours": cfg.train.hours}
    fields = ["time", "step", "epoch", "loss", "ctc", "kd", "lr", "audio_h",
              "clean", "hard", "repeat", "o_clean", "o_hard", "o_repeat"]

    def write_status(**kw):
        if rank != 0:
            return
        status.update(kw, step=step, epoch=epoch, elapsed_hours=round((time.time() - t_start) / 3600, 3),
                      lr=opt.param_groups[0]["lr"], updated=time.strftime("%Y-%m-%d %H:%M:%S"))
        with open(os.path.join(state_dir, "status.json"), "w") as f:
            json.dump(status, f, indent=1)

    def log_row(row):
        if rank != 0:
            return
        new = not os.path.exists(log_path)
        with open(log_path, "a", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields)
            if new:
                w.writeheader()
            w.writerow({"time": time.strftime("%H:%M:%S"), "step": step, "epoch": epoch, **row})

    def run_eval():
        if rank == 0:
            res = {}
            for m, l in eval_loaders.items():
                s, o = evaluate(student, ref, l, device, fp16)
                res[m], res["o_" + m] = round(s, 2), round(o, 2)
            print(f"step {step}: symbol error new / original  clean {res['clean']}/{res['o_clean']}%  "
                  f"hard {res['hard']}/{res['o_hard']}%  repeat {res['repeat']}/{res['o_repeat']}%", flush=True)
            log_row(res)
            status.setdefault("eval_history", []).append({"step": step, **res})
            write_status(last_eval=res)
        if world > 1:
            dist.barrier()

    if step == 0:
        run_eval()
    stop = False
    gen = torch.Generator().manual_seed(cfg.train.seed * 1000 + rank)
    s_loss = s_ctc = s_kd = s_frames = audio_s = 0.0
    while not stop:
        sampler = base_data.DurationBatches(items, cfg.train.max_batch_seconds, cfg.train.seed, rank, world)
        sampler.set_epoch(epoch)
        ds = tj_data.Clips(items, cfg.paths.data_dir, cfg, lab, train=True, epoch=epoch)
        loader = torch.utils.data.DataLoader(ds, batch_sampler=Resumed(sampler, done_in_epoch), num_workers=workers,
                                             collate_fn=tj_data.collate, persistent_workers=False,
                                             prefetch_factor=4 if workers else None)
        for noisy, clean, labs in loader:
            set_lr()
            x, xl = features.batch_mel(noisy, device)
            x = features.spec_augment(x, xl, cfg.spec_augment, gen)
            xc, xcl = features.batch_mel(clean, device)
            with torch.no_grad(), torch.autocast(device.type, dtype=torch.float16, enabled=fp16):
                tp, _ = ref(xc, xcl)
            with torch.autocast(device.type, dtype=torch.float16, enabled=fp16):
                lp, ol = model(x, xl)
            targets = torch.cat(labs).to(device)
            tlens = torch.tensor([len(l) for l in labs], device=device)
            ctc = F.ctc_loss(lp.transpose(0, 1), targets, ol, tlens, blank=BLANK, reduction="sum", zero_infinity=True)
            kd, nf = kd_loss(lp, tp.float(), ol)
            loss = (cfg.loss.ctc * ctc + cfg.loss.keep * kd) / max(1, nf)
            opt.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(student.parameters(), cfg.train.grad_clip)
            scaler.step(opt)
            scaler.update()
            step += 1
            done_in_epoch += 1
            batch_h = sum(len(w) for w in noisy) / SAMPLE_RATE / 3600
            hours_seen += batch_h * world
            s_loss += loss.item() * nf
            s_ctc += ctc.item()
            s_kd += kd.item()
            s_frames += nf
            audio_s += batch_h * 3600
            if step % cfg.train.log_every_steps == 0 and rank == 0:
                el = time.time() - t_start
                row = {"loss": round(s_loss / s_frames, 4), "ctc": round(s_ctc / s_frames, 4),
                       "kd": round(s_kd / s_frames, 4), "lr": opt.param_groups[0]["lr"],
                       "audio_h": round(audio_s * world / 3600, 2)}
                print(f"step {step} epoch {epoch} loss {row['loss']:.3f} (ctc {row['ctc']:.3f} kd {row['kd']:.3f}) "
                      f"lr {row['lr']:.2e} {audio_s * world / 3600 / (el / 3600):.0f} h audio/h, "
                      f"{(budget - el) / 3600:.1f} h left", flush=True)
                log_row(row)
                write_status(loss=row["loss"], kd=row["kd"], audio_hours_this_run=row["audio_h"])
                s_loss = s_ctc = s_kd = s_frames = 0.0
            if step % cfg.train.eval_every_steps == 0:
                run_eval()
            out_of_time = time.time() - t_start > budget
            if world > 1:
                flag = torch.tensor([1.0 if out_of_time else 0.0], device=device)
                dist.all_reduce(flag)
                out_of_time = bool(flag.item())
            if out_of_time:
                stop = True
                break
            if time.time() - last_save > cfg.train.checkpoint_minutes * 60:
                save()
                last_save = time.time()
        else:
            epoch += 1
            done_in_epoch = 0
    run_eval()
    save()
    write_status(finished=True)
    if rank == 0:
        print(f"saved step {step}; run again to continue", flush=True)
    if world > 1:
        dist.destroy_process_group()
    return 0


if __name__ == "__main__":
    sys.exit(main())
