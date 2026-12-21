"""
Step 2: fine-tune.

    python train.py --config config.yaml                          # one GPU or CPU
    torchrun --nproc_per_node=2 train.py --config config.yaml     # both Kaggle T4s

Starts from <state_dir>/ckpt/latest.pt when present (exact resume: step, optimizer, epoch, batch), else
from the shipped model's weights (recover.py). Stops after train.hours, saving on the way out; the next
run continues. Validation (rank 0) reports the letter error rate on three sets, so the gain is visible:

    clean    validation ayahs as recorded              (must not get worse)
    hard     the same ayahs through hall/PA/crowd/music (should improve)
    repeat   stop-and-go-back / repeated word, no pause (should improve most: the shipped model drops a copy)

Writes <state_dir>/log.csv and status.json (step, losses, errors, time left).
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

from quran_asr import compose, config, data, features, hard, model as model_mod, recover, text  # noqa: E402
from quran_asr.audio import SAMPLE_RATE  # noqa: E402


def setup_dist():
    if "WORLD_SIZE" in os.environ and int(os.environ["WORLD_SIZE"]) > 1:
        dist.init_process_group("nccl" if torch.cuda.is_available() else "gloo")
        rank, world = dist.get_rank(), dist.get_world_size()
        local = int(os.environ.get("LOCAL_RANK", 0))
        if torch.cuda.is_available():
            torch.cuda.set_device(local)
        return rank, world, torch.device("cuda", local) if torch.cuda.is_available() else torch.device("cpu")
    return 0, 1, torch.device("cuda" if torch.cuda.is_available() else "cpu")


def batch_features(waves, device, spec=None, gen=None):
    """Kaldi fbank of each wave on the device, padded; optional SpecAugment masks."""
    feats = [features.fbank(w.to(device, non_blocking=True)) for w in waves]
    lens = torch.tensor([f.shape[0] for f in feats], device=device)
    x = torch.zeros(len(feats), int(lens.max()), features.NUM_BINS, device=device)
    for i, f in enumerate(feats):
        x[i, : f.shape[0]] = f
    if spec is not None:
        fill = x.mean()
        for i in range(len(feats)):
            for _ in range(spec.freq_masks):
                w = int(torch.randint(0, spec.freq_mask_max + 1, (1,), generator=gen))
                f0 = int(torch.randint(0, features.NUM_BINS - w + 1, (1,), generator=gen))
                x[i, :, f0:f0 + w] = fill
            for _ in range(spec.time_masks):
                w = int(torch.randint(0, spec.time_mask_max + 1, (1,), generator=gen))
                t0 = int(torch.randint(0, max(1, int(lens[i]) - w), (1,), generator=gen))
                x[i, t0:t0 + w] = fill
    return x, lens


def ctc_loss(log_probs, lens, labels, device):
    targets = torch.cat(labels).to(device)
    tlens = torch.tensor([len(l) for l in labels], device=device)
    loss = F.ctc_loss(log_probs.transpose(0, 1).float(), targets, lens, tlens, blank=0, reduction="sum", zero_infinity=True)
    return loss, int(tlens.sum())


class EvalSet(torch.utils.data.Dataset):
    """Fixed validation clips: clean, hard (fixed degradation per clip) or repeat (back/repeat, no pause)."""

    def __init__(self, items, data_dir, cfg, mode):
        self.base = data.Recitations(items, data_dir, cfg, train=False)
        self.items, self.cfg, self.mode = items, cfg, mode

    def __len__(self):
        return len(self.items)

    def __getitem__(self, k):
        wave, ids = self.base[k]
        it = self.items[k]
        rng = np.random.default_rng((1234, k))
        words = list(it["words"])
        if self.mode == "repeat" and it.get("times") and len(words) >= 2:
            no_pause = type(self.cfg.compose)(**{**vars(self.cfg.compose), "no_pause_prob": 1.0})
            wave, words = compose.compose(rng.choice(["back", "repeat"]), it, wave, rng, no_pause)
        if self.mode == "hard":
            always = type(self.cfg.hard)(**{**vars(self.cfg.hard), "hall_prob": 0.8, "crowd_prob": 0.5, "music_prob": 0.4})
            wave = hard.hard_augment(wave, always, rng)
        return wave.astype(np.float32), data.label_ids(words)


def evaluate(net, loader, device, fp16):
    net.eval()
    edits = total = 0
    with torch.no_grad():
        for waves, labels in loader:
            x, lens = batch_features(waves, device)
            with torch.autocast(device.type, dtype=torch.float16, enabled=fp16 and device.type == "cuda"):
                lp, olens = net(x, lens)
            for hyp, ref in zip(model_mod.greedy_decode(lp.float(), olens), labels):
                h, r = text.decode(hyp).replace(" ", ""), text.decode(ref.tolist()).replace(" ", "")
                edits += text.edit_distance(h, r)
                total += len(r)
    net.train()
    return edits / max(1, total)


class Resumed(torch.utils.data.Sampler):
    """The epoch's batches from `skip` on (exact resume inside an epoch)."""

    def __init__(self, sampler, skip):
        self.sampler, self.skip = sampler, skip

    def __iter__(self):
        return iter(self.sampler._batches()[self.skip:])

    def __len__(self):
        return max(0, len(self.sampler._batches()) - self.skip)


def main():
    args = config.parser(__doc__).parse_args()
    cfg = config.load(args.config, args.set)
    rank, world, device = setup_dist()
    torch.manual_seed(cfg.train.seed + rank)
    state_dir = cfg.paths.state_dir
    ckpt_dir = os.path.join(state_dir, "ckpt")
    os.makedirs(ckpt_dir, exist_ok=True)
    latest = os.path.join(ckpt_dir, "latest.pt")

    items = data.read_manifest(os.path.join(state_dir, "manifest.jsonl"))
    valid = data.read_manifest(os.path.join(state_dir, "valid.jsonl"))[:300]
    fp16 = bool(cfg.train.fp16) and device.type == "cuda"

    if os.path.exists(latest):
        ck = torch.load(latest, map_location="cpu", weights_only=False)
        net = model_mod.QuranCTC(len(text.VOCAB), dropout=0.1, **recover.SHIPPED_SHAPE)
        net.load_state_dict(ck["model"])
        step, epoch, done_in_epoch = ck["step"], ck["epoch"], ck["batches_done"]
        if rank == 0:
            print(f"resuming at step {step} (epoch {epoch}, batch {done_in_epoch})", flush=True)
    else:
        ck = None
        net = recover.model_from_onnx(cfg.paths.init_onnx)
        step, epoch, done_in_epoch = 0, 0, 0
        if rank == 0:
            print(f"starting from the shipped model ({model_mod.count_parameters(net) / 1e6:.1f}M parameters)", flush=True)
    net.to(device).train()
    model = torch.nn.parallel.DistributedDataParallel(net, device_ids=[device.index] if device.type == "cuda" else None) if world > 1 else net
    opt = torch.optim.AdamW(net.parameters(), lr=cfg.train.lr, weight_decay=cfg.train.weight_decay)
    scaler = torch.amp.GradScaler("cuda", enabled=fp16)
    if ck is not None:
        opt.load_state_dict(ck["opt"])
        if "scaler" in ck and fp16:
            scaler.load_state_dict(ck["scaler"])

    def lr_at(s):
        if s < cfg.train.warmup_steps:
            return cfg.train.lr * (s + 1) / cfg.train.warmup_steps
        frac = min(1.0, (s - cfg.train.warmup_steps) / max(1, cfg.train.total_steps - cfg.train.warmup_steps))
        return cfg.train.min_lr + 0.5 * (cfg.train.lr - cfg.train.min_lr) * (1 + math.cos(math.pi * frac))

    workers = getattr(cfg.train, "num_workers", None) or max(1, (os.cpu_count() or 2) // world)
    eval_loaders = {m: torch.utils.data.DataLoader(EvalSet(valid, cfg.paths.data_dir, cfg, m), batch_size=8, num_workers=workers,
                                                   collate_fn=data.collate) for m in ("clean", "hard", "repeat")}

    def save():
        if rank != 0:
            return
        tmp = latest + ".tmp"
        torch.save({"model": net.state_dict(), "opt": opt.state_dict(), "scaler": scaler.state_dict(), "step": step,
                    "epoch": epoch, "batches_done": done_in_epoch, "config": config.as_dict(cfg)}, tmp)
        os.replace(tmp, latest)

    log_path = os.path.join(state_dir, "log.csv")
    t_start = time.time()
    budget = cfg.train.hours * 3600
    last_save = time.time()
    status = {"step": step, "started": time.strftime("%Y-%m-%d %H:%M:%S"), "budget_hours": cfg.train.hours}

    def write_status(**kw):
        if rank != 0:
            return
        status.update(kw, step=step, epoch=epoch, elapsed_hours=round((time.time() - t_start) / 3600, 3),
                      lr=lr_at(step), updated=time.strftime("%Y-%m-%d %H:%M:%S"))
        with open(os.path.join(state_dir, "status.json"), "w") as f:
            json.dump(status, f, indent=1)

    def log_row(row):
        if rank != 0:
            return
        new = not os.path.exists(log_path)
        with open(log_path, "a", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["time", "step", "epoch", "loss", "lr", "audio_h", "clean", "hard", "repeat"])
            if new:
                w.writeheader()
            w.writerow({"time": time.strftime("%H:%M:%S"), "step": step, "epoch": epoch, **row})

    def run_eval():
        if rank == 0:
            errs = {m: round(evaluate(net, l, device, fp16) * 100, 2) for m, l in eval_loaders.items()}
            print(f"step {step}: letter error clean {errs['clean']}%  hard {errs['hard']}%  repeat {errs['repeat']}%", flush=True)
            log_row(errs)
            status.setdefault("eval_history", []).append({"step": step, **errs})
            write_status(last_eval=errs)
        if world > 1:
            dist.barrier()

    if step == 0:
        run_eval()  # the shipped model's scores: the baseline to beat
    stop = False
    gen = torch.Generator().manual_seed(cfg.train.seed * 1000 + rank)
    sum_loss = sum_tok = audio_s = 0.0
    while not stop:
        sampler = data.DurationBatches(items, cfg.train.max_batch_seconds, cfg.train.seed, rank, world)
        sampler.set_epoch(epoch)
        ds = data.Recitations(items, cfg.paths.data_dir, cfg, train=True, epoch=epoch)
        loader = torch.utils.data.DataLoader(ds, batch_sampler=Resumed(sampler, done_in_epoch), num_workers=workers,
                                             collate_fn=data.collate, persistent_workers=False, prefetch_factor=4)
        for waves, labels in loader:
            for g in opt.param_groups:
                g["lr"] = lr_at(step)
            x, lens = batch_features(waves, device, cfg.spec_augment, gen)
            with torch.autocast(device.type, dtype=torch.float16, enabled=fp16):
                lp, olens = model(x, lens)
            loss, ntok = ctc_loss(lp, olens, labels, device)
            opt.zero_grad(set_to_none=True)
            scaler.scale(loss / max(1, ntok)).backward()
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(net.parameters(), cfg.train.grad_clip)
            scaler.step(opt)
            scaler.update()
            step += 1
            done_in_epoch += 1
            sum_loss += loss.item()
            sum_tok += ntok
            audio_s += sum(len(w) for w in waves) / SAMPLE_RATE
            if step % cfg.train.log_every_steps == 0 and rank == 0:
                el = time.time() - t_start
                print(f"step {step} epoch {epoch} loss/letter {sum_loss / max(1, sum_tok):.3f} lr {lr_at(step):.2e} "
                      f"{audio_s * world / 3600 / (el / 3600):.0f} h audio/h, {(budget - el) / 3600:.1f} h left", flush=True)
                log_row({"loss": round(sum_loss / max(1, sum_tok), 4), "lr": lr_at(step), "audio_h": round(audio_s * world / 3600, 2)})
                write_status(loss=round(sum_loss / max(1, sum_tok), 4), audio_hours_this_run=round(audio_s * world / 3600, 2))
                sum_loss = sum_tok = 0.0
            if step % cfg.train.eval_every_steps == 0:
                run_eval()
            out_of_time = time.time() - t_start > budget
            if world > 1:  # every rank stops on the same step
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
