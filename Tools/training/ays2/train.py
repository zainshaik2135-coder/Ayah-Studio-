"""Train AYS-2.0 (our own Zipformer2, random start) with ASR-2.0 as the teacher.

    python ays2/train.py --config ays2/config.yaml [--set key=value ...]
    torchrun --nproc_per_node=2 ays2/train.py --config ays2/config.yaml

Per batch: the degraded clips -> AYS-2.0; the same clips CLEAN -> ASR-2.0 (frozen, rebuilt from its ONNX by
teacher.py). Loss = ctc * CTC(AYS-2.0, sound units of the words heard) + teacher * KL(ASR-2.0 || AYS-2.0) per frame.
Dynamic chunks (icefall): each batch draws a chunk size / left context, so the model streams like ASR-2.0.
Optimizer: icefall's ScaledAdam + Eden. Resumes exactly from <state_dir>/ckpt/latest.pt; stops on train.hours.

Validation (rank 0) on clean / hard / repeat clips: unit error vs the labels for AYS-2.0 AND for ASR-2.0
(the target), and the share of frames where AYS-2.0's best unit equals ASR-2.0's (on clean audio).
"""
import csv
import json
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
import data as ays_data  # noqa: E402
import labels  # noqa: E402
import net as net_mod  # noqa: E402
import teacher as teacher_mod  # noqa: E402
from quran_asr import compose, config, data as base_data, hard, text  # noqa: E402
from quran_asr.audio import SAMPLE_RATE  # noqa: E402
import importlib.util  # noqa: E402
_spec = importlib.util.spec_from_file_location("finetune_train", os.path.join(os.path.dirname(HERE), "train.py"))
_ft = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_ft)  # the fine-tuning line's helpers (same features, resume, DDP setup)
Resumed, batch_features, setup_dist = _ft.Resumed, _ft.batch_features, _ft.setup_dist

sys.path.insert(0, os.path.join(HERE, "zipformer2"))
from optim import Eden, ScaledAdam  # noqa: E402

BLANK = net_mod.BLANK


def set_batch_count(model, n):
    """icefall: ScheduledFloat values (dropout, skip rates, balancer limits) follow the adjusted batch count."""
    for name, m in model.named_modules():
        m.batch_count = n
        m.name = name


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
            wave = ays_data._same_length(hard.hard_augment(wave, always, rng), len(clean))
        return wave.astype(np.float32), clean.astype(np.float32), self.base.labeler.clip_units(keys)


def evaluate(student, teach, loader, device, fp16):
    student.eval()
    e_s = e_t = total = agree = frames = 0
    with torch.no_grad():
        for noisy, clean, labs in loader:
            x, lens = batch_features(noisy, device)
            xc, lc = batch_features(clean, device)
            with torch.autocast(device.type, dtype=torch.float16, enabled=fp16):
                lp, ol = student(x, lens)
                tp, tl = teach(xc, lc)
            lp, tp = lp.float(), tp.float()
            for h, t, r in zip(greedy(lp, ol), greedy(tp, tl), labs):
                r = r.tolist()
                e_s += text.edit_distance(h, r)
                e_t += text.edit_distance(t, r)
                total += len(r)
            n = min(lp.shape[1], tp.shape[1])
            mask = torch.arange(n, device=device)[None] < torch.minimum(ol, tl)[:, None]
            agree += int(((lp[:, :n].argmax(-1) == tp[:, :n].argmax(-1)) & mask).sum())
            frames += int(mask.sum())
    student.train()
    return 100 * e_s / max(1, total), 100 * e_t / max(1, total), 100 * agree / max(1, frames)


def kd_loss(lp, tp, lens):
    """Sum over frames of KL(teacher || student); returns (sum, frames)."""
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

    labeler = labels.Labeler(labels.load_ref(cfg.paths.ref_bin), labels.load_tokens(cfg.paths.tokens))
    items = base_data.read_manifest(os.path.join(state_dir, "manifest.jsonl"))
    valid = base_data.read_manifest(os.path.join(state_dir, "valid.jsonl"))[:300]
    data_hours = sum(it["duration"] for it in items) / 3600

    # teacher: rebuilt once per run on rank 0, the others load the file
    tpt = os.path.join(state_dir, "teacher.pt")
    if rank == 0 and not os.path.exists(tpt):
        t, rep = teacher_mod.build(cfg.paths.teacher_onnx)
        print(f"teacher ASR-2.0 rebuilt: {rep['loaded']}/{rep['params']} tensors", flush=True)
        torch.save(t.state_dict(), tpt)
    if world > 1:
        dist.barrier()
    teach = teacher_mod.load(tpt, device)
    if fp16:
        teach = teach.half()

    student = net_mod.Net(tuple(cfg.model.chunk_sizes), tuple(cfg.model.left_frames))
    ck = torch.load(latest, map_location="cpu", weights_only=False) if os.path.exists(latest) else None
    if ck is not None:
        student.load_state_dict(ck["model"])
        step, epoch, done_in_epoch, hours_seen = ck["step"], ck["epoch"], ck["batches_done"], ck.get("hours_seen", 0.0)
        if rank == 0:
            print(f"resuming at step {step} (epoch {epoch}, batch {done_in_epoch})", flush=True)
    else:
        step, epoch, done_in_epoch, hours_seen = 0, 0, 0, 0.0
        if rank == 0:
            print(f"AYS-2.0 from random weights ({net_mod.count_params(student) / 1e6:.1f}M parameters), "
                  f"{len(items)} recordings, {data_hours:.0f} h", flush=True)
    student.to(device).train()
    model = torch.nn.parallel.DistributedDataParallel(
        student, device_ids=[device.index] if device.type == "cuda" else None,
        find_unused_parameters=True) if world > 1 else student
    opt = ScaledAdam(student.named_parameters(), lr=cfg.train.base_lr, clipping_scale=2.0)
    sched = Eden(opt, cfg.train.lr_batches, cfg.train.lr_epochs)
    scaler = torch.amp.GradScaler("cuda", enabled=fp16)
    if ck is not None:
        opt.load_state_dict(ck["opt"])
        sched.load_state_dict(ck["sched"])
        if "scaler" in ck and fp16:
            scaler.load_state_dict(ck["scaler"])
    sched.step_batch(step * cfg.train.max_batch_seconds * world / cfg.train.ref_seconds)  # sets the lr now
    sched.step_epoch(hours_seen / max(1e-6, data_hours))

    workers = getattr(cfg.train, "num_workers", None) or max(1, (os.cpu_count() or 2) // world)
    vbase = ays_data.Clips(valid, cfg.paths.data_dir, cfg, labeler, train=False)
    eval_loaders = {m: torch.utils.data.DataLoader(EvalSet(vbase, cfg, m), batch_size=8, num_workers=workers,
                                                   collate_fn=ays_data.collate) for m in ("clean", "hard", "repeat")}

    def adjusted(s):
        return s * cfg.train.max_batch_seconds * world / cfg.train.ref_seconds

    def save():
        if rank != 0:
            return
        tmp = latest + ".tmp"
        torch.save({"model": student.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(),
                    "scaler": scaler.state_dict(), "step": step, "epoch": epoch, "batches_done": done_in_epoch,
                    "hours_seen": hours_seen, "config": config.as_dict(cfg)}, tmp)
        os.replace(tmp, latest)

    log_path = os.path.join(state_dir, "log.csv")
    t_start = time.time()
    budget = cfg.train.hours * 3600
    last_save = time.time()
    status = {"line": "ays2", "step": step, "started": time.strftime("%Y-%m-%d %H:%M:%S"), "budget_hours": cfg.train.hours}
    fields = ["time", "step", "epoch", "loss", "ctc", "kd", "lr", "audio_h",
              "clean", "hard", "repeat", "t_clean", "t_hard", "t_repeat", "agree"]

    def write_status(**kw):
        if rank != 0:
            return
        status.update(kw, step=step, epoch=epoch, elapsed_hours=round((time.time() - t_start) / 3600, 3),
                      lr=sched.get_last_lr()[0], updated=time.strftime("%Y-%m-%d %H:%M:%S"))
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
                s, t, a = evaluate(student, teach, l, device, fp16)
                res[m], res["t_" + m] = round(s, 2), round(t, 2)
                if m == "clean":
                    res["agree"] = round(a, 2)
            print(f"step {step}: unit error AYS-2.0 / ASR-2.0  clean {res['clean']}/{res['t_clean']}%  "
                  f"hard {res['hard']}/{res['t_hard']}%  repeat {res['repeat']}/{res['t_repeat']}%  "
                  f"frames like ASR-2.0 {res['agree']}%", flush=True)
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
        ds = ays_data.Clips(items, cfg.paths.data_dir, cfg, labeler, train=True, epoch=epoch)
        loader = torch.utils.data.DataLoader(ds, batch_sampler=Resumed(sampler, done_in_epoch), num_workers=workers,
                                             collate_fn=ays_data.collate, persistent_workers=False,
                                             prefetch_factor=4 if workers else None)
        for noisy, clean, labs in loader:
            set_batch_count(student, adjusted(step))
            sched.step_batch(adjusted(step))
            sched.step_epoch(hours_seen / max(1e-6, data_hours))
            x, lens = batch_features(noisy, device, cfg.spec_augment, gen)
            xc, lc = batch_features(clean, device)
            with torch.no_grad(), torch.autocast(device.type, dtype=torch.float16, enabled=fp16):
                tp, _ = teach(xc, lc)
            with torch.autocast(device.type, dtype=torch.float16, enabled=fp16):
                lp, ol = model(x, lens)
            lp, tp = lp.float(), tp.float()
            targets = torch.cat(labs).to(device)
            tlens = torch.tensor([len(l) for l in labs], device=device)
            ctc = F.ctc_loss(lp.transpose(0, 1), targets, ol, tlens, blank=BLANK, reduction="sum", zero_infinity=True)
            kd, nf = kd_loss(lp, tp, ol)
            loss = (cfg.loss.ctc * ctc + cfg.loss.teacher * kd) / max(1, nf)
            opt.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.step(opt)  # ScaledAdam clips gradients itself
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
                row = {"loss": round(s_loss / s_frames, 4), "ctc": round(s_ctc / s_frames, 4), "kd": round(s_kd / s_frames, 4),
                       "lr": sched.get_last_lr()[0], "audio_h": round(audio_s * world / 3600, 2)}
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
