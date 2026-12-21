"""
Drive fine-tuning on Kaggle from this PC (Kaggle CLI, token in %USERPROFILE%\\.kaggle).

    python drive.py start [--set train.hours=0.3 ...]   upload code (+ the last fetched state), check, start a run
           [--skip-check] [--force]                      skip the CPU check / push even if a run is queued or running
    python drive.py check                                upload code + run only the CPU check kernel
    python drive.py status                               running / complete / error
    python drive.py fetch                                download the finished run: state + exported model + log
    python drive.py log [N]                              last N lines of the fetched run's log
    python drive.py colab                                bundle + notebook for Colab (per line: own Drive folder)
    python drive.py colab-import <zip or folder>         a Colab run's downloaded state -> runs/<n> (NOT current/)
    python drive.py adopt <n>                            make runs/<n> what the next run continues from
    --line ays2 (any command)                            AYS-2.0: our own Zipformer2 trained with ASR-2.0 as teacher
                                                         (ays2/README.md); separate datasets, kernel and local state
    --line tajweed (any command)                         Tajweed-v2 fine-tune (tajweed/README.md); own datasets,
                                                         kernel (tajweed-train) and state (tajweed-state)

Kaggle objects (private): datasets <user>/ayah-train-code and <user>/ayah-train-state, kernels <user>/ayah-train
(GPU) and <user>/ayah-train-check (CPU: run.py in check mode, minutes, no GPU quota; a failure stops the GPU push so a
long GPU queue never ends in an instant crash). Kaggle UNZIPS uploaded .zip files: code.zip arrives as code/.
Local state: %LOCALAPPDATA%\\AyahStudio\\training-state (current/ = what the next run continues from;
runs/<n>/ = every fetched run, with export/model.int8.onnx).
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
TRAINING = os.path.dirname(HERE)
ALIGNER = os.path.join(TRAINING, "..", "aligner")
ROOT = os.path.normpath(os.path.join(TRAINING, "..", ".."))
MODEL = os.path.join(ROOT, "AssetSources", "models", "quran-asr-tiny", "model.int8.onnx")
QURAN = os.path.join(ROOT, "Assets", "AyahStudio", "Quran", "Resources", "quran-uthmani.json")
LOCAL = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "training-state")
KAGGLE = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "training-venv", "Scripts", "kaggle.exe")
STATE_FILES = ("latest.pt", "manifest.jsonl", "valid.jsonl", "log.csv", "status.json")
# --line ays2: AYS-2.0 (own kernel/datasets/state; first run seeded with the fine-tuning line's manifest)
_arg = sys.argv[sys.argv.index("--line") + 1] if "--line" in sys.argv else "finetune"
LINE = _arg if _arg in ("ays2", "tajweed") else "finetune"
NAME = {"ays2": "ays2-train", "tajweed": "tajweed-train"}.get(LINE, "ayah-train")
if LINE == "tajweed":  # --line tajweed: Tajweed-v2 fine-tune (own kernel/datasets/state, seeded like ays2)
    FINETUNE_LOCAL = LOCAL
    LOCAL = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "tajweed-state")
    INIT = os.path.join(ROOT, "AssetSources", "models", "hisnlabs-tajweed-v2", "onnx", "model-fp32.onnx")
    TOKENS = os.path.join(ROOT, "AssetSources", "models", "ayahstudio-v3", "tokens.txt")
    REF_BIN = os.path.join(ROOT, "Tools", "v3-aligner-app", "app", "src", "main", "assets", "v3_ref.bin")
if LINE == "ays2":
    FINETUNE_LOCAL = LOCAL
    LOCAL = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "ays2-state")
    MODEL_DIR = os.path.join(ROOT, "AssetSources", "models", "ayahstudio-v3")
    TEACHER = os.path.join(MODEL_DIR, "ayahstudio_v3.1.int8.onnx")  # ASR-2.0
    TOKENS = os.path.join(MODEL_DIR, "tokens.txt")
    REF_BIN = os.path.join(ROOT, "Tools", "v3-aligner-app", "app", "src", "main", "assets", "v3_ref.bin")


def kaggle(*args, check=True):
    r = subprocess.run([KAGGLE, *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode:
        raise SystemExit(f"kaggle {' '.join(args)} failed:\n{r.stdout}\n{r.stderr}")
    return r.stdout + r.stderr


def user():
    out = kaggle("config", "view")
    for line in out.splitlines():
        if line.strip().startswith("- username:"):
            return line.split(":", 1)[1].strip()
    # token-only setups print no username: fall back to the owner of an existing kernel
    out = kaggle("kernels", "list", "--mine", "--page-size", "1")
    for line in out.splitlines()[2:]:
        if "/" in line:
            return line.split("/")[0].strip()
    raise SystemExit("cannot tell the Kaggle username")


def dataset_exists(ref):
    return "403" not in (o := kaggle("datasets", "files", ref, check=False)) and "404" not in o and "not found" not in o.lower()


def publish_dataset(ref, folder, title, message):
    with open(os.path.join(folder, "dataset-metadata.json"), "w") as f:
        json.dump({"title": title, "id": ref, "licenses": [{"name": "other"}]}, f)
    if dataset_exists(ref):
        print(kaggle("datasets", "version", "-p", folder, "-m", message, "--quiet").strip()[-300:])
    else:
        print(kaggle("datasets", "create", "-p", folder, "--quiet").strip()[-300:])
    for _ in range(60):  # a new version is processed before kernels can mount it
        s = kaggle("datasets", "status", ref, check=False).strip().lower()
        if "ready" in s:
            return
        time.sleep(10)
    print(f"warning: {ref} not ready yet ({s})")


def dataset_files(ref):
    out = kaggle("datasets", "files", ref, "--page-size", "500", check=False)
    return {line.split()[0].replace("\\", "/") for line in out.splitlines()[2:] if line.strip() and not line.startswith("Next Page")}


def verify_code_dataset(ref):
    files = dataset_files(ref)
    need = ["ayah_code_marker.txt", "quran-uthmani.json"] + (
        ["asr2.int8.onnx", "v3_ref.bin", "tokens.txt", "line.txt"] if LINE == "ays2" else
        ["tajweed-v2.fp32.onnx", "v3_ref.bin", "tokens.txt", "line.txt"] if LINE == "tajweed" else ["model.int8.onnx"])
    if "code.zip" not in files:
        need += ["code/training/" + f for f in ("train.py", "prepare.py", "export.py", "config.yaml")]
        need += ["code/aligner/qalign/pipeline.py"]
    missing = [f for f in need if f not in files]
    if missing:
        raise SystemExit(f"{ref} is missing {missing} (has {len(files)} files): not starting a run")
    print(f"{ref}: {len(files)} files, layout ok")


def kernel_status(ref):
    s = kaggle("kernels", "status", ref, check=False).lower()
    for k in ("queued", "running", "complete", "error", "cancel"):
        if k in s:
            return k
    return s.strip() or "unknown"


def push_kernel(u, slug, code_file, source, sources, gpu):
    with tempfile.TemporaryDirectory() as kern:
        open(os.path.join(kern, code_file), "w", encoding="utf-8").write(source)
        meta = {"id": f"{u}/{slug}", "title": slug, "code_file": code_file, "language": "python",
                "kernel_type": "script", "is_private": True, "enable_gpu": gpu, "enable_internet": True,
                "dataset_sources": sources, "competition_sources": [], "kernel_sources": []}
        if gpu:
            meta["machine_shape"] = "NvidiaTeslaT4"  # P100 retired (2026): T4 is Kaggle's only GPU
        with open(os.path.join(kern, "kernel-metadata.json"), "w") as f:
            json.dump(meta, f)
        print(kaggle("kernels", "push", "-p", kern).strip())


def run_check(u, sources, minutes=40):
    ref = f"{u}/{NAME}-check"
    src = "CHECK_ONLY = True\n" + open(os.path.join(HERE, "run.py"), encoding="utf-8").read()
    push_kernel(u, f"{NAME}-check", "check.py", src, sources, gpu=False)
    t0 = time.time()
    time.sleep(20)
    while (st := kernel_status(ref)) in ("queued", "running") and time.time() - t0 < minutes * 60:
        print(f"  check: {st} ({(time.time() - t0) / 60:.1f} min)", flush=True)
        time.sleep(30)
    raw = kaggle("kernels", "logs", ref, check=False)
    try:
        text = "".join(e.get("data", "") for e in json.loads(raw))
    except ValueError:
        text = raw
    if st == "complete" and "AYAH CHECK OK" in text:
        print(f"check passed in {(time.time() - t0) / 60:.1f} min")
        return
    tail = "\n".join(text.splitlines()[-25:])
    raise SystemExit(f"CPU check did not pass (status {st}): GPU run NOT started.\n{tail}")


def bundle_code(folder, overrides):
    z = zipfile.ZipFile(os.path.join(folder, "code.zip"), "w", zipfile.ZIP_DEFLATED)
    for base, arc in ((TRAINING, "training"), (os.path.join(ALIGNER, "qalign"), "aligner/qalign")):
        for dirpath, dirs, files in os.walk(base):
            dirs[:] = [d for d in dirs if d not in ("__pycache__", "kaggle", "tests")]
            for f in files:
                if f.endswith((".py", ".yaml", ".txt")) or f == "LICENSE":
                    p = os.path.join(dirpath, f)
                    z.write(p, os.path.join(arc, os.path.relpath(p, base)))
    z.close()
    if LINE == "ays2":
        shutil.copy(TEACHER, os.path.join(folder, "asr2.int8.onnx"))
        shutil.copy(TOKENS, os.path.join(folder, "tokens.txt"))
        shutil.copy(REF_BIN, os.path.join(folder, "v3_ref.bin"))
        open(os.path.join(folder, "line.txt"), "w").write("ays2\n")
    elif LINE == "tajweed":
        shutil.copy(INIT, os.path.join(folder, "tajweed-v2.fp32.onnx"))
        shutil.copy(TOKENS, os.path.join(folder, "tokens.txt"))
        shutil.copy(REF_BIN, os.path.join(folder, "v3_ref.bin"))
        open(os.path.join(folder, "line.txt"), "w").write("tajweed\n")
    else:
        shutil.copy(MODEL, os.path.join(folder, "model.int8.onnx"))
    shutil.copy(QURAN, os.path.join(folder, "quran-uthmani.json"))
    with open(os.path.join(folder, "overrides.json"), "w") as f:
        json.dump(overrides, f)
    open(os.path.join(folder, "ayah_code_marker.txt"), "w").write("Tools/training bundle\n")


def start(overrides, fresh, check=True, force=False, check_only=False):
    u = user()
    if not force and not check_only and (st := kernel_status(f"{u}/{NAME}")) in ("queued", "running"):
        raise SystemExit(f"{NAME} is {st}: pushing now would replace it (use --force to do that anyway)")
    if LINE != "finetune" and kernel_status(f"{u}/ayah-train") in ("queued", "running"):
        print("note: ayah-train is also running: both draw on the same weekly GPU quota")
    current = os.path.join(LOCAL, "current")
    if LINE != "finetune" and not os.path.exists(os.path.join(current, "manifest.jsonl")):
        os.makedirs(current, exist_ok=True)  # seed: the fine-tuning line's recordings + word times (no checkpoint)
        for f in ("manifest.jsonl", "valid.jsonl"):
            shutil.copy(os.path.join(FINETUNE_LOCAL, "current", f), os.path.join(current, f))
        print(f"{LINE} state seeded with the fine-tuning line's manifest")
    sources = [f"{u}/{NAME}-code"]
    with tempfile.TemporaryDirectory() as tmp:
        code = os.path.join(tmp, "code")
        os.makedirs(code)
        bundle_code(code, overrides)
        publish_dataset(f"{u}/{NAME}-code", code, f"{NAME}-code", time.strftime("code %Y-%m-%d %H:%M"))
        verify_code_dataset(f"{u}/{NAME}-code")
        if not fresh and os.path.exists(os.path.join(current, "manifest.jsonl")):
            st = os.path.join(tmp, "state")
            os.makedirs(st)
            for f in STATE_FILES:
                if os.path.exists(os.path.join(current, f)):
                    shutil.copy(os.path.join(current, f), os.path.join(st, f))
            open(os.path.join(st, "ayah_state_marker.txt"), "w").write("previous run state\n")
            publish_dataset(f"{u}/{NAME}-state", st, f"{NAME}-state", time.strftime("state %Y-%m-%d %H:%M"))
            sources.append(f"{u}/{NAME}-state")
            print("continuing from", current)
        else:
            print("first run: prepares the data and starts from the shipped model")
    if check or check_only:
        run_check(u, sources)
    if check_only:
        return
    push_kernel(u, NAME, "run.py", open(os.path.join(HERE, "run.py"), encoding="utf-8").read(), sources, gpu=True)
    print("GPU run queued: check `drive.py status` in a few minutes (an early crash shows there as error)")


def status():
    print(kaggle("kernels", "status", f"{user()}/{NAME}").strip())


def fetch():
    u = user()
    s = kaggle("kernels", "status", f"{u}/{NAME}").lower()
    if "complete" not in s and "error" not in s:
        raise SystemExit("run not finished: " + s.strip())
    runs = os.path.join(LOCAL, "runs")
    os.makedirs(runs, exist_ok=True)
    n = 1 + max([int(d) for d in os.listdir(runs) if d.isdigit()] or [0])
    dest = os.path.join(runs, str(n))
    kaggle("kernels", "output", f"{u}/{NAME}", "-p", dest)
    state = os.path.join(dest, "state")
    if os.path.exists(os.path.join(state, "ckpt", "latest.pt")):
        current = os.path.join(LOCAL, "current")
        os.makedirs(current, exist_ok=True)
        shutil.copy(os.path.join(state, "ckpt", "latest.pt"), os.path.join(current, "latest.pt"))
        for f in STATE_FILES[1:]:
            if os.path.exists(os.path.join(state, f)):
                shutil.copy(os.path.join(state, f), os.path.join(current, f))
    print("fetched run", n, "->", dest)
    st = os.path.join(state, "status.json")
    if os.path.exists(st):
        j = json.load(open(st))
        print("step", j.get("step"), "| eval:", json.dumps(j.get("eval_history", [])[:1] + j.get("eval_history", [])[-1:]))
    rep = os.path.join(state, "export", "report.json")
    if os.path.exists(rep):
        print("export:", open(rep).read().strip())


COLAB_OUT = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "colab")


def colab_bundle():
    """Zip = <NAME>-code/ (same files as the Kaggle code dataset, code.zip kept zipped) + <NAME>-state/ (current/, so
    Colab continues from the same point as Kaggle) + run.py. Notebook copy names the line's own Drive folder (NAME)."""
    os.makedirs(COLAB_OUT, exist_ok=True)
    out = os.path.join(COLAB_OUT, f"{NAME}-colab-bundle.zip")
    current = os.path.join(LOCAL, "current")
    with tempfile.TemporaryDirectory() as tmp:
        code = os.path.join(tmp, "code")
        os.makedirs(code)
        bundle_code(code, [])
        with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
            for f in os.listdir(code):
                z.write(os.path.join(code, f), f"{NAME}-code/{f}")
            if os.path.exists(os.path.join(current, "manifest.jsonl")):
                for f in STATE_FILES:
                    if os.path.exists(os.path.join(current, f)):
                        z.write(os.path.join(current, f), f"{NAME}-state/{f}")
                z.writestr(f"{NAME}-state/ayah_state_marker.txt", "previous run state\n")
                print("state: continues from", current)
            z.write(os.path.join(HERE, "run.py"), "run.py")
    nb = open(os.path.join(TRAINING, "colab", "ayah_train.ipynb"), encoding="utf-8").read()
    nb = nb.replace("ayah-colab-bundle", f"{NAME}-colab-bundle").replace("ayah-train", NAME)
    nb_out = os.path.join(COLAB_OUT, f"{NAME}.ipynb")
    open(nb_out, "w", encoding="utf-8").write(nb)
    print(f"bundle:   {out} ({os.path.getsize(out) / 1e6:.0f} MB)\nnotebook: {nb_out}\nDrive folder: MyDrive/{NAME}")


def colab_import(src):
    tmp = None
    if zipfile.is_zipfile(src):
        tmp = tempfile.mkdtemp()
        zipfile.ZipFile(src).extractall(tmp)
        src = tmp
    hits = [d for d, _, fs in os.walk(src) if "status.json" in fs or "manifest.jsonl" in fs]
    if not hits:
        raise SystemExit(f"no Colab state (status.json / manifest.jsonl) under {src}")
    runs = os.path.join(LOCAL, "runs")
    os.makedirs(runs, exist_ok=True)
    n = 1 + max([int(d) for d in os.listdir(runs) if d.isdigit()] or [0])
    dest = os.path.join(runs, str(n))
    shutil.copytree(min(hits, key=len), os.path.join(dest, "state"))
    open(os.path.join(dest, "SOURCE.txt"), "w").write("colab\n")
    if tmp:
        shutil.rmtree(tmp, ignore_errors=True)
    print("imported Colab run", n, "->", dest, "(current/ unchanged: `drive.py adopt", n, "` to continue from it)")
    rep_ = os.path.join(dest, "state", "export", "model.int8.onnx")
    print("model:", rep_ if os.path.exists(rep_) else "none (run cell 4 in Colab first)")


def adopt(n):
    state = os.path.join(LOCAL, "runs", str(n), "state")
    if not os.path.exists(os.path.join(state, "ckpt", "latest.pt")):
        raise SystemExit(f"runs/{n} has no ckpt/latest.pt")
    current = os.path.join(LOCAL, "current")
    os.makedirs(current, exist_ok=True)
    shutil.copy(os.path.join(state, "ckpt", "latest.pt"), os.path.join(current, "latest.pt"))
    for f in STATE_FILES[1:]:
        if os.path.exists(os.path.join(state, f)):
            shutil.copy(os.path.join(state, f), os.path.join(current, f))
    print(f"current/ = runs/{n}: the next `drive.py start` continues from it")


def show_log(n):
    runs = os.path.join(LOCAL, "runs")
    last = max([int(d) for d in os.listdir(runs) if d.isdigit()])
    path = os.path.join(runs, str(last), f"{NAME}.log")
    entries = json.load(open(path, encoding="utf-8"))
    lines = "".join(e.get("data", "") for e in entries).splitlines()
    print("\n".join(lines[-n:]))


if __name__ == "__main__":
    argv = [a for i, a in enumerate(sys.argv) if a != "--line" and (i == 0 or sys.argv[i - 1] != "--line")]
    cmd = argv[1] if len(argv) > 1 else "status"
    rest = argv[2:]
    if cmd == "start":
        sets = [rest[i + 1] for i, a in enumerate(rest) if a == "--set"]
        start(sets, "--fresh" in rest, check="--skip-check" not in rest, force="--force" in rest)
    elif cmd == "check":
        start([rest[i + 1] for i, a in enumerate(rest) if a == "--set"], "--fresh" in rest, check_only=True)
    elif cmd == "status":
        status()
    elif cmd == "fetch":
        fetch()
    elif cmd == "colab":
        colab_bundle()
    elif cmd == "colab-import":
        colab_import(rest[0])
    elif cmd == "adopt":
        adopt(int(rest[0]))
    elif cmd == "log":
        show_log(int(rest[0]) if rest else 60)
    else:
        raise SystemExit(__doc__)
