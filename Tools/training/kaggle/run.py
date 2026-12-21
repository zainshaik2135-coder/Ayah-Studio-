"""
Kaggle entry point (pushed as the kernel's script by drive.py; never run locally).

Inputs (Kaggle datasets, found by their marker files anywhere under /kaggle/input):
  ayah-train-code    code.zip (Tools/training + the aligner's qalign), model.int8.onnx, quran-uthmani.json
  ayah-train-state   optional: the previous run's state (latest.pt, manifest.jsonl, valid.jsonl, log.csv, status.json)
Output (/kaggle/working/state): the same state files plus export/model.int8.onnx, for the next run and the aligner.

One run = fetch recordings (first run: download + align them) -> fine-tune on every GPU until the time budget
-> export. Kaggle stops a GPU session at 12 h, so the budget leaves room for export.

Check mode (drive.py prepends CHECK_ONLY = True, pushed as the CPU kernel ayah-train-check): unpack, verify every
input, install deps, import the training modules, print "AYAH CHECK OK". Minutes on CPU, no GPU quota.
"""
import glob
import json
import os
import shutil
import subprocess
import sys
import time
import zipfile

T0 = time.time()
# Defaults are Kaggle's; Colab (colab/ayah_train.ipynb) sets the AYAH_* variables (state on Google Drive).
SESSION_HOURS = float(os.environ.get("AYAH_SESSION_HOURS", 11.6))   # Kaggle's limit is 12 h; keep a margin
EXPORT_HOURS = 0.35
INPUT = os.environ.get("AYAH_INPUT", "/kaggle/input")
WORK = os.environ.get("AYAH_WORK", "/kaggle/working")
STATE = os.environ.get("AYAH_STATE", os.path.join(WORK, "state"))
CODE = "/tmp/ayah-code"
DATA = os.environ.get("AYAH_DATA", "/tmp/ayah-data")
CHECK_ONLY = globals().get("CHECK_ONLY", False)
REQUIRED_CODE = ("training/train.py", "training/prepare.py", "training/export.py", "training/config.yaml",
                 "training/quran_asr/model.py", "training/quran_asr/recover.py", "aligner/qalign/pipeline.py")
REQUIRED_INPUTS = ("model.int8.onnx", "quran-uthmani.json")
# AYS-2.0 line (code dataset has line.txt = "ays2"): ays2/ trainer, ASR-2.0 teacher, sound-unit labels
AYS2_CODE = ("training/prepare.py", "training/ays2/train.py", "training/ays2/export.py", "training/ays2/config.yaml",
             "training/ays2/teacher.py", "training/ays2/zipformer2/zipformer.py", "aligner/qalign/pipeline.py")
AYS2_INPUTS = ("asr2.int8.onnx", "v3_ref.bin", "tokens.txt", "quran-uthmani.json")
# Tajweed-v2 fine-tune line (line.txt = "tajweed"): tajweed/ trainer, start = Tajweed-v2 fp32 ONNX
TAJ_CODE = ("training/prepare.py", "training/tajweed/train.py", "training/tajweed/export.py", "training/tajweed/config.yaml",
            "training/tajweed/net.py", "training/tajweed/data.py", "training/ays2/data.py", "training/ays2/labels.py",
            "aligner/qalign/pipeline.py")
TAJ_INPUTS = ("tajweed-v2.fp32.onnx", "v3_ref.bin", "tokens.txt", "quran-uthmani.json")


def log(msg):
    print(f"[run {(time.time() - T0) / 60:5.1f} min] {msg}", flush=True)


def find_marker(name):
    hits = glob.glob(f"{INPUT}/**/{name}", recursive=True)
    return os.path.dirname(hits[0]) if hits else None


def sh(cmd, **kw):
    log("$ " + " ".join(cmd))
    return subprocess.run(cmd, **kw).returncode


def tree(root, limit=80):
    out = []
    for dirpath, _, files in os.walk(root):
        out += [os.path.relpath(os.path.join(dirpath, f), root) for f in files]
    return "\n  ".join(sorted(out)[:limit]) + ("\n  ..." if len(out) > limit else "")


def fail(msg, root=None):
    raise SystemExit(f"AYAH CHECK FAILED: {msg}" + (f"\nfound under {root}:\n  {tree(root)}" if root else ""))


def main():
    code_in = find_marker("ayah_code_marker.txt")
    if not code_in:
        fail("ayah-train-code dataset not attached (no ayah_code_marker.txt)", INPUT)
    shutil.rmtree(CODE, ignore_errors=True)
    os.makedirs(CODE, exist_ok=True)
    zipped = os.path.join(code_in, "code.zip")
    if os.path.exists(zipped):
        with zipfile.ZipFile(zipped) as z:
            z.extractall(CODE)
    elif os.path.isdir(os.path.join(code_in, "code")):  # Kaggle unpacks an uploaded .zip into a folder
        shutil.copytree(os.path.join(code_in, "code"), CODE, dirs_exist_ok=True)
    else:
        fail("neither code.zip nor code/ in the code dataset", code_in)
    line = open(os.path.join(code_in, "line.txt")).read().strip() if os.path.exists(os.path.join(code_in, "line.txt")) else "finetune"
    ays2, taj = line == "ays2", line == "tajweed"
    need_code, need_in = ((AYS2_CODE, AYS2_INPUTS) if ays2 else (TAJ_CODE, TAJ_INPUTS) if taj
                          else (REQUIRED_CODE, REQUIRED_INPUTS))
    missing = [f for f in need_code if not os.path.exists(os.path.join(CODE, f))]
    missing += [f for f in need_in if not os.path.exists(os.path.join(code_in, f))]
    if missing:
        fail(f"missing {missing}", code_in)
    log(f"code ok ({len(need_code)} key files, line {line}) from {code_in}")
    os.makedirs(os.path.join(STATE, "ckpt"), exist_ok=True)
    state_in = find_marker("ayah_state_marker.txt")
    if state_in:
        if not os.path.exists(os.path.join(state_in, "manifest.jsonl")):
            fail("state dataset attached but has no manifest.jsonl", state_in)
        for f in os.listdir(state_in):  # never over a file already in STATE (Colab reconnect: Drive state is newer)
            dst = (os.path.join(STATE, "ckpt", f) if f.endswith(".pt") else os.path.join(STATE, f)
                   if f.endswith((".jsonl", ".csv", ".json")) and f != "dataset-metadata.json" else None)
            if dst and not os.path.exists(dst):
                shutil.copy(os.path.join(state_in, f), dst)
        log(f"previous state: {sorted(os.listdir(state_in))}")
    else:
        log("no previous state: first run (download + align, then train from the shipped model)")

    sh([sys.executable, "-m", "pip", "install", "-q", "soxr", "soundfile", "onnx", "onnxruntime", "pyyaml"])
    import torch

    gpus = torch.cuda.device_count()
    log(f"GPUs: {gpus} x {torch.cuda.get_device_name(0) if gpus else 'none'}")
    sets = ["--set", f"paths.init_onnx={code_in}/model.int8.onnx", "--set", f"paths.data_dir={DATA}",
            "--set", f"paths.state_dir={STATE}", "--set", f"paths.quran_json={code_in}/quran-uthmani.json"]
    if ays2:
        sets += ["--set", f"paths.teacher_onnx={code_in}/asr2.int8.onnx", "--set", f"paths.ref_bin={code_in}/v3_ref.bin",
                 "--set", f"paths.tokens={code_in}/tokens.txt"]
    if taj:
        sets += ["--set", f"paths.init_onnx={code_in}/tajweed-v2.fp32.onnx", "--set", f"paths.ref_bin={code_in}/v3_ref.bin",
                 "--set", f"paths.tokens={code_in}/tokens.txt"]
    extra = json.load(open(os.path.join(code_in, "overrides.json"))) if os.path.exists(os.path.join(code_in, "overrides.json")) else []
    for o in extra:
        sets += ["--set", o]
    train_dir = os.path.join(CODE, "training")
    sub = "ays2" if ays2 else "tajweed" if taj else ""
    cfg = os.path.join(train_dir, sub, "config.yaml")
    train_py = os.path.join(sub, "train.py") if sub else "train.py"
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONDONTWRITEBYTECODE": "1",
           # run 1 died of CUDA OOM (fragmentation, 14.5 of 14.56 GiB) at 9.9 h: expandable segments + smaller batches
           "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True"}
    probe = ("import json, sys, prepare" + (", importlib; sys.path.insert(0, 'ays2'); import teacher, net, labels, data"
                                            if ays2 else "; sys.path.insert(0, 'tajweed'); import net, data, features"
                                            if taj else ", train, export") + "; from quran_asr import config; "
             "cfg = config.load(sys.argv[1], sys.argv[2:]); "
             "assert len(json.load(open(cfg.paths.quran_json, encoding='utf-8'))) > 0; print('imports + config ok')")
    if sh([sys.executable, "-c", probe, cfg] + sets[1::2], cwd=train_dir, env=env):
        fail("training modules do not import / config does not load")
    if ays2:  # the teacher must rebuild from ASR-2.0's ONNX (CPU, ~2 min): proves the GPU run's first step
        tprobe = ("import sys; sys.path.insert(0, 'ays2'); import teacher; m, r = teacher.build(sys.argv[1]); "
                  "assert r['loaded'] == r['params'] - 16, r; print('teacher ok', r['loaded'])")
        if sh([sys.executable, "-c", tprobe, f"{code_in}/asr2.int8.onnx"], cwd=train_dir, env=env):
            fail("ASR-2.0 teacher did not rebuild")
    if taj:  # Tajweed-v2 must rebuild exactly from its ONNX (CPU, seconds) and the labels must load
        tprobe = ("import sys; sys.path.insert(0, 'tajweed'); import net, data; m, r = net.build(sys.argv[1]); "
                  "assert r['loaded'] == r['params'] == 100, r; l = data.labeler(sys.argv[2], sys.argv[3]); "
                  "u = l.clip_units([(1, 2, 0), (1, 2, 1)]); assert u and max(u) <= 42, u; print('tajweed ok', len(u))")
        if sh([sys.executable, "-c", tprobe, f"{code_in}/tajweed-v2.fp32.onnx", f"{code_in}/v3_ref.bin",
               f"{code_in}/tokens.txt"], cwd=train_dir, env=env):
            fail("Tajweed-v2 did not rebuild / labels did not load")
    if CHECK_ONLY:
        log("AYAH CHECK OK")
        return

    export_only = os.environ.get("AYAH_EXPORT_ONLY") == "1"  # Colab cell 4: a session cut off before its export
    if not export_only and sh([sys.executable, "prepare.py", "--config", cfg] + sets, cwd=train_dir, env=env):
        raise SystemExit("prepare failed")
    hours = SESSION_HOURS - EXPORT_HOURS - (time.time() - T0) / 3600
    if not any("train.hours=" in s for s in sets):
        sets += ["--set", f"train.hours={hours:.2f}"]
    if not any("train.num_workers=" in s for s in sets):
        sets += ["--set", f"train.num_workers={max(1, (os.cpu_count() or 4) // max(1, gpus))}"]
    log("export only" if export_only else f"training for {hours:.2f} h")
    if export_only:
        rc = 0
    elif gpus > 1:
        rc = sh(["torchrun", "--standalone", f"--nproc_per_node={gpus}", train_py, "--config", cfg] + sets, cwd=train_dir, env=env)
    else:
        rc = sh([sys.executable, train_py, "--config", cfg] + sets, cwd=train_dir, env=env)
    log(f"train exit {rc}")
    if os.path.exists(os.path.join(STATE, "ckpt", "latest.pt")):
        if ays2:
            sh([sys.executable, os.path.join("ays2", "export.py"), os.path.join(STATE, "ckpt", "latest.pt"),
                os.path.join(STATE, "export")], cwd=train_dir, env=env)
            fp32 = os.path.join(STATE, "export", "ays2.onnx")
            if os.path.exists(fp32):
                os.remove(fp32)  # 260 MB; the int8 file is the model
            tpt = os.path.join(STATE, "teacher.pt")
            if os.path.exists(tpt):
                os.remove(tpt)  # rebuilt each run; never part of the output
        elif taj:
            sh([sys.executable, os.path.join("tajweed", "export.py"), os.path.join(STATE, "ckpt", "latest.pt"),
                os.path.join(STATE, "export"), "--init", f"{code_in}/tajweed-v2.fp32.onnx"], cwd=train_dir, env=env)
            fp32 = os.path.join(STATE, "export", "tajweed-ft.fp32.onnx")
            if os.path.exists(fp32):
                os.remove(fp32)  # 82 MB; the int8 file is the model
        else:
            sh([sys.executable, "export.py", "--config", cfg] + sets, cwd=train_dir, env=env)
    if "AYAH_DATA" not in os.environ:
        shutil.rmtree(DATA, ignore_errors=True)
    log("done")


if __name__ == "__main__":
    main()
