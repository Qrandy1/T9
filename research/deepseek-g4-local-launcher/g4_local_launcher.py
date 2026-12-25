#!/usr/bin/env python3
"""Fail-closed local Windows launcher for the agreed G4 GTX 1650 profile.

Scope:
  * exact Git checkout + pinned config SHA + pinned bridge receipt SHA +
    pinned owner authorization SHA;
  * strict checks through the checkout's own g4_config/train_clean_v2/
    g2_to_v2_adapter modules (no permission substitution, no old checkpoints,
    no downloads, no corpus/weight edits);
  * bridge preparation (local adapter only) -> schedule-aware ETA from real
    chunks -> train with periodic checkpoints -> export -> production JS parity
    -> final hash manifest;
  * fresh output, or automatic identity-matched resume after interruption;
  * concise progress log + raw child logs + final manifest.

The launcher never creates or edits owner authorization, never deletes a
foreign output, never runs synthetic mode, and never invokes any downloader.
"""
from __future__ import annotations

import argparse
import ctypes
import hashlib
import importlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import statistics
import subprocess
import sys
import threading
import time

VERSION = "g4-local-launcher-v2.1"
HERE = Path(__file__).resolve().parent
DEFAULT_PROFILE = "mixed_pilot_balanced_gtx1650_fp32"
DEFAULT_CONFIG_REL = "research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json"
DEFAULT_TIMINGS = HERE / "default_timings.json"
HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
HEX40_RE = re.compile(r"^[0-9a-f]{40}$")
FORBIDDEN_MARKERS = (
    "release_test", "release-test", "neural-error-detector", "neural_error_detector",
    "neural_cache", "neural_corpora",
)
REAL_MODES = ("mixed-approved-clean-corpus-v1", "real-unpc-large-pilot")
PARITY_QUANTIZED_TO_JS_TOLERANCE = 1e-4
PARITY_FP32_TO_QUANTIZED_TOLERANCE = 0.25


class LauncherError(RuntimeError):
    pass


def check(cond, msg):
    if not cond:
        raise LauncherError(msg)


def utc_now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(path: Path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def atomic_write_json(path: Path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = (json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(raw)
    os.replace(tmp, path)


def _win_memory():
    if os.name != "nt":
        return None
    class MEMORYSTATUSEX(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]
    st = MEMORYSTATUSEX()
    st.dwLength = ctypes.sizeof(st)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
        return None
    return {
        "total_bytes": int(st.ullTotalPhys),
        "available_bytes": int(st.ullAvailPhys),
    }


def system_ram():
    info = _win_memory()
    if info:
        return info
    try:
        vals = {}
        with open("/proc/meminfo", "r", encoding="ascii") as f:
            for line in f:
                k, v = line.split(":", 1)
                if k in ("MemTotal", "MemAvailable"):
                    vals[k] = int(v.strip().split()[0]) * 1024
        return {"total_bytes": vals.get("MemTotal"), "available_bytes": vals.get("MemAvailable")}
    except Exception:
        return {"total_bytes": None, "available_bytes": None}


def nvidia_smi():
    try:
        cp = subprocess.run(
            ["nvidia-smi",
             "--query-gpu=name,driver_version,memory.total,memory.free,utilization.gpu",
             "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=15,
        )
        if cp.returncode == 0 and cp.stdout.strip():
            rows = [r.strip() for r in cp.stdout.strip().splitlines() if r.strip()]
            return rows
    except Exception:
        pass
    return []


class Progress:
    def __init__(self, state_dir: Path):
        self.state_dir = Path(state_dir)
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.path = self.state_dir / "progress.log"
        self._lock = threading.Lock()
        self._fh = self.path.open("a", encoding="utf-8")
        self.t0 = time.perf_counter()

    def log(self, tag, message):
        elapsed = time.perf_counter() - self.t0
        line = f"{utc_now()} [+{elapsed:7.2f}s] [{tag}] {message}"
        with self._lock:
            self._fh.write(line + "\n")
            self._fh.flush()
            try:
                print(line, flush=True)
            except Exception:
                print(line.encode("ascii", "replace").decode("ascii"), flush=True)

    def close(self):
        try:
            self._fh.close()
        except Exception:
            pass


def _run_git(repo: Path, args):
    cp = subprocess.run(["git", "-C", str(repo)] + args, capture_output=True, text=True,
                        encoding="utf-8", errors="replace")
    return cp.returncode, cp.stdout, cp.stderr


def canonical_outside_repo(repo: Path, value, role, *, create_parent=False):
    p = Path(value).expanduser().absolute()
    repo_r = repo.resolve()
    for part in p.parts:
        low = part.lower()
        check(not any(m in low for m in FORBIDDEN_MARKERS),
              f"forbidden path marker in {role}: {part}")
    cand = p.resolve(strict=False)
    check(not cand.is_relative_to(repo_r) and cand != repo_r,
          f"{role} must be outside the Git checkout")
    if p.exists() and p.is_symlink():
        raise LauncherError(f"{role} must not be a symlink")
    if not p.parent.exists():
        if create_parent:
            # Re-check the nearest existing ancestor before creating directories.
            anc = p.parent
            while not anc.exists():
                anc = anc.parent
            check(not anc.resolve(strict=True).is_relative_to(repo_r),
                  f"{role} parent must be outside the Git checkout")
            p.parent.mkdir(parents=True, exist_ok=True)
        else:
            raise LauncherError(f"{role} parent directory does not exist: {p.parent}")
    return p


def verify_checkout(repo_arg, expected_commit, config_arg, config_sha_pin, expected_profile):
    repo = Path(repo_arg).expanduser().absolute()
    check(repo.is_dir(), f"repo directory not found: {repo}")
    rc, top, err = _run_git(repo, ["rev-parse", "--show-toplevel"])
    check(rc == 0, f"not a Git checkout: {err.strip()}")
    top_p = Path(top.strip()).resolve()
    check(os.path.normcase(str(top_p)) == os.path.normcase(str(repo.resolve())),
          f"--repo must be the Git checkout root ({top_p})")
    check(bool(HEX40_RE.fullmatch(expected_commit or "")),
          "--expected-commit must be a 40-hex Git commit SHA")
    rc, head, err = _run_git(repo, ["rev-parse", "HEAD"])
    check(rc == 0, "cannot read Git HEAD")
    head = head.strip()
    check(head == expected_commit,
          f"checkout HEAD mismatch: HEAD={head}, expected={expected_commit}")
    rc, status, err = _run_git(repo, ["status", "--porcelain=v1", "--untracked-files=all"])
    check(rc == 0, "cannot read Git status")
    dirty = []
    for line in status.splitlines():
        if not line.strip():
            continue
        path_part = line[3:].strip().strip('"').replace("\\", "/")
        low = path_part.lower()
        if "__pycache__/" in low or low.endswith(".pyc"):
            continue
        dirty.append(line)
    check(not dirty,
          "checkout has tracked/untracked changes (exact checkout required; only __pycache__/.pyc ignored): "
          + "; ".join(d[:160] for d in dirty[:5]))

    raw_arg = Path(config_arg).expanduser()
    cfg_path = raw_arg if raw_arg.is_absolute() else (repo / raw_arg)
    cfg_resolved = cfg_path.resolve(strict=False)
    check(cfg_resolved.is_file(), f"config not found: {cfg_path}")
    check(not cfg_path.is_symlink(), "config must not be a symlink")
    repo_resolved = repo.resolve()
    profile_dir = (HERE / "profiles").resolve()
    if cfg_resolved.is_relative_to(repo_resolved):
        # Agreed built-in profile must be the exact tracked config path.
        rel = cfg_resolved.relative_to(repo_resolved).as_posix()
        rc, tracked, _ = _run_git(repo, ["ls-files", "--error-unmatch", "--", rel])
        check(rc == 0, f"config is not tracked in the exact checkout: {rel}")
        check(rel == DEFAULT_CONFIG_REL,
              f"config must be the exact agreed profile path {DEFAULT_CONFIG_REL}")
    else:
        # A new launcher-owned profile may be pinned externally to a clean
        # Savant checkout without modifying that checkout or its branch.
        check(bool(raw_arg.is_absolute()),
              "external profile --config must be an absolute path")
        check(cfg_resolved.is_relative_to(profile_dir),
              f"external config must live under launcher profiles dir {profile_dir}")
        check(cfg_resolved.name == f"{expected_profile}.json",
              f"external profile filename must be {expected_profile}.json")
        rel = f"launcher-profile:{cfg_resolved.name}"
    raw = cfg_resolved.read_bytes()
    actual_sha = sha256_bytes(raw)
    check(bool(HEX64_RE.fullmatch(config_sha_pin or "")),
          "--config-sha256 must be a 64-hex SHA-256")
    check(actual_sha == config_sha_pin,
          f"config SHA-256 mismatch: actual={actual_sha}, pinned={config_sha_pin}")
    # Working file exact SHA pin + clean tracked checkout above bind the
    # config; avoid Git EOL filters changing the raw byte hash on Windows.
    return repo, cfg_resolved, rel, actual_sha, head


def load_checkout_modules(repo: Path, torch_site: str | None):
    if torch_site:
        ts = str(Path(torch_site).expanduser().absolute())
        check(Path(ts).is_dir(), f"--torch-site directory not found: {ts}")
        if ts not in sys.path:
            sys.path.insert(0, ts)
    tr_dir = repo / "research" / "training"
    native_dir = repo / "research" / "clean-corpus-native"
    for p in (str(tr_dir), str(native_dir)):
        if p in sys.path:
            sys.path.remove(p)
        sys.path.insert(0, p)
    try:
        g4_config = importlib.import_module("g4_config")
        trainer = importlib.import_module("train_clean_v2")
        adapter = importlib.import_module("g2_to_v2_adapter")
        import torch
    except Exception as exc:
        raise LauncherError(
            f"cannot import checkout G4 modules/CUDA torch: {type(exc).__name__}: {exc}"
        ) from exc
    return g4_config, trainer, adapter, torch


def validate_profile_config(g4_config, cfg, expected_profile):
    check(cfg["profile"] == expected_profile,
          f"profile mismatch: config profile={cfg['profile']}, expected={expected_profile}")
    tr = cfg["training"]
    check(tr.get("amp") is False,
          "agreed GTX 1650 profile must set training.amp=false (FP32, no AMP)")
    check(int(tr["batch_size"]) == 256,
          f"agreed GTX 1650 profile must use batch_size=256, got {tr['batch_size']}")
    check(int(tr["grad_accum_steps"]) == 1,
          f"agreed GTX 1650 profile must use grad_accum_steps=1, got {tr['grad_accum_steps']}")
    check(int(tr["save_every_steps"]) >= 1,
          "training.save_every_steps must be >= 1 for periodic checkpoints")
    check(int(tr["k_global"]) == 2048,
          f"agreed GTX 1650 profile must use full k_global=2048, got {tr['k_global']}")
    check(float(tr["ema_decay"]) > 0.0, "agreed profile must enable EMA")
    check(0.0 <= float(tr["qat_start_fraction"]) <= 1.0, "qat_start_fraction invalid")


def verify_bridge_files(repo, adapter, trainer, bridge_dir, config_path, config_sha, cfg,
                        expected_bridge_sha):
    bridge = canonical_outside_repo(repo, bridge_dir, "bridge dir")
    check(bridge.is_dir(), f"bridge dir not found: {bridge}")
    names = set(os.listdir(bridge))
    expected_names = getattr(trainer, "BRIDGE_FILE_NAMES",
                             {"bridge_receipt.json", "vocab.json", "train.npz", "validation.npz"})
    check(names == set(expected_names),
          f"bridge inventory mismatch: got {sorted(names)}, expected {sorted(expected_names)}")
    for name in expected_names:
        check(not (bridge / name).is_symlink(), f"bridge file is symlink: {name}")
    try:
        br = trainer.load_bridge(bridge, config_path)
    except Exception as exc:
        raise LauncherError(f"bridge validation refused: {exc}") from exc
    check(br["config_sha"] == config_sha, "bridge config_sha differs from verified config")
    br_receipt = br["receipt"]
    g2_mode = br_receipt["input"].get("g2_mode")
    check(g2_mode in REAL_MODES,
          f"launcher only runs real/mixed authorized training, got g2_mode={g2_mode!r}")
    raw_receipt = (bridge / "bridge_receipt.json").read_bytes()
    receipt_sha = sha256_bytes(raw_receipt)
    if expected_bridge_sha:
        check(bool(HEX64_RE.fullmatch(expected_bridge_sha)),
              "--bridge-sha256 must be a 64-hex SHA-256")
        check(receipt_sha == expected_bridge_sha,
              f"bridge receipt SHA-256 mismatch: actual={receipt_sha}, pinned={expected_bridge_sha}")
    files = {}
    for name in sorted(expected_names):
        p = bridge / name
        files[name] = {"bytes": p.stat().st_size, "sha256": sha256_file(p)}
    return {
        "dir": str(bridge), "br": br, "receipt_sha256": receipt_sha,
        "files": files, "g2_mode": g2_mode,
        "identity_sha256": trainer.expected_identity(br),
        "profile": cfg["profile"],
    }


def verify_g2_dir_against_bridge(repo, trainer, g2_dir_value, bridge_info, cfg):
    g2 = canonical_outside_repo(repo, g2_dir_value, "G2 dir")
    check(g2.is_dir(), f"G2 dir not found: {g2}")
    check(set(os.listdir(g2)) == {"train.jsonl", "validation.jsonl", "process_receipt.json"},
          "G2 dir must contain exactly train.jsonl, validation.jsonl, process_receipt.json")
    hashes = {}
    for name in ("train.jsonl", "validation.jsonl", "process_receipt.json"):
        p = g2 / name
        check(p.is_file() and not p.is_symlink(), f"invalid G2 file: {name}")
        hashes[name] = {"bytes": p.stat().st_size, "sha256": sha256_file(p)}
    rec = read_json(g2 / "process_receipt.json")
    check(hashes["train.jsonl"]["sha256"] == rec.get("train_sha256")
          and hashes["train.jsonl"]["bytes"] == rec.get("train_bytes"),
          "G2 train.jsonl differs from process_receipt")
    check(hashes["validation.jsonl"]["sha256"] == rec.get("validation_sha256")
          and hashes["validation.jsonl"]["bytes"] == rec.get("validation_bytes"),
          "G2 validation.jsonl differs from process_receipt")
    inp = bridge_info["br"]["receipt"]["input"]
    checks = [
        ("g2_receipt_sha256", hashes["process_receipt.json"]["sha256"]),
        ("g2_train_sha256", hashes["train.jsonl"]["sha256"]),
        ("g2_validation_sha256", hashes["validation.jsonl"]["sha256"]),
    ]
    for key, actual in checks:
        if key in inp:
            check(inp[key] == actual, f"G2 {key} differs from bridge receipt input")
    for key, actual in (("g2_train_bytes", hashes["train.jsonl"]["bytes"]),
                        ("g2_validation_bytes", hashes["validation.jsonl"]["bytes"])):
        if key in inp:
            check(inp[key] == actual, f"G2 {key} differs from bridge receipt input")
    return {"dir": str(g2), "files": hashes}


def run_adapter(repo, python, env, cfg_path, g2_dir, bridge_dir, state_dir, progress):
    check(not bridge_dir.exists(),
          f"bridge dir already exists, refusing to overwrite: {bridge_dir}")
    adapter_py = repo / "research" / "training" / "g2_to_v2_adapter.py"
    cmd = [python, "-B", str(adapter_py), "--g2-dir", str(g2_dir),
           "--output", str(bridge_dir), "--config", str(cfg_path)]
    progress.log("bridge", f"running local adapter (no network) -> {bridge_dir.name}")
    t0 = time.perf_counter()
    cp = subprocess.run(cmd, cwd=str(repo), env=env, capture_output=True, text=True,
                        encoding="utf-8", errors="replace")
    dt = time.perf_counter() - t0
    log_path = state_dir / "adapter.log"
    log_path.write_text(
        "$ " + " ".join(cmd) + f"\n[exit={cp.returncode}, seconds={dt:.3f}]\n"
        + cp.stdout + ("\n--- stderr ---\n" + cp.stderr if cp.stderr else ""),
        encoding="utf-8",
    )
    if cp.returncode != 0:
        tail = (cp.stderr or cp.stdout or "").strip().splitlines()[-3:]
        raise LauncherError(
            "G2->G4 adapter failed (see adapter.log): " + " | ".join(t.strip()[:240] for t in tail)
        )
    progress.log("bridge", f"adapter completed in {dt:.2f}s")
    return round(dt, 4)


def verify_owner_authorization(repo, trainer, path_value, pin, bridge_info):
    check(bool(HEX64_RE.fullmatch(pin or "")),
          "--owner-authorization-sha256 must be a 64-hex SHA-256")
    p = canonical_outside_repo(repo, path_value, "owner authorization")
    check(p.is_file(), f"owner authorization not found: {p}")
    raw = p.read_bytes()
    check(sha256_bytes(raw) == pin,
          "owner authorization SHA-256 does not match externally pinned SHA")
    try:
        loaded = trainer.load_owner_authorization(str(p), pin, bridge_info["br"])
    except Exception as exc:
        raise LauncherError(f"owner authorization refused: {exc}") from exc
    check(loaded["sha256"] == pin, "owner authorization loader returned different SHA")
    return {"path": str(p), "sha256": pin, "profile": loaded["authorization"]["profile"]}


def _count_val_batches(num_val_chunks, batch_size, max_steps):
    batches = 0
    for start in range(0, int(num_val_chunks), batch_size):
        size = min(batch_size, int(num_val_chunks) - start)
        if size < 16 and batches > 0:
            break
        batches += 1
        if batches >= max_steps:
            break
    return batches


def build_sampler_counts(g4_config, trainer, br, cfg):
    t9 = trainer._load_train_module()
    seq_len = int(getattr(g4_config, "SEQ_LEN", getattr(trainer, "SEQ_LEN", 32)))
    words = br["words"]
    content_mask = t9.build_content_mask(words)
    seed = int(cfg["training"]["seed"])
    sampler_cls = getattr(trainer, "CleanDocumentChunkSampler", None)
    check(sampler_cls is not None,
          "checkout lacks CleanDocumentChunkSampler; old short-doc-skipping sampler refused")
    sampler_version = getattr(sampler_cls, "sampler_version", None)
    check(isinstance(sampler_version, str) and sampler_version,
          "CleanDocumentChunkSampler.sampler_version missing")
    train_sampler = sampler_cls(
        br["train"]["tokens"], br["train"]["doc_starts"], br["train"]["doc_langs"],
        content_mask, seq_len=seq_len, seed=seed,
    )
    val_sampler = sampler_cls(
        br["validation"]["tokens"], br["validation"]["doc_starts"], br["validation"]["doc_langs"],
        content_mask, seq_len=seq_len, seed=seed,
    )
    return (int(train_sampler.num_chunks), int(val_sampler.num_chunks), seq_len,
            sampler_version)


def simulate_schedule(cfg, num_chunks, num_val_chunks, seq_len, sampler_version=None):
    tr = cfg["training"]
    batch_size = int(tr["batch_size"])
    grad_accum = int(tr["grad_accum_steps"])
    steps_per_epoch = (num_chunks // batch_size) // grad_accum
    check(steps_per_epoch > 0,
          f"not enough chunks for one optimizer step: chunks={num_chunks}, batch={batch_size}, accum={grad_accum}")
    total_steps = int(tr["epochs"]) * steps_per_epoch
    if int(tr["max_steps"]) > 0:
        total_steps = min(total_steps, int(tr["max_steps"]))
    check(total_steps > 0, "zero total steps")
    eval_every = int(tr["eval_every_steps"])
    save_every = int(tr["save_every_steps"])
    val_batches = _count_val_batches(num_val_chunks, batch_size, int(tr["eval_validation_max_steps"]))
    has_val = val_batches > 0
    qat_start_step = int(total_steps * float(tr["qat_start_fraction"]))

    step = 0
    epoch = 1
    step_in_epoch = 0
    last_eval_step = -1
    qat_active = False
    ordinary_steps = qat_steps = 0
    eval_steps = []
    last_save_steps = []
    best_save_steps_worst = []
    while epoch <= int(tr["epochs"]) and step < total_steps:
        if step_in_epoch * grad_accum * batch_size + batch_size * grad_accum > num_chunks:
            epoch += 1
            step_in_epoch = 0
            continue
        while step_in_epoch < steps_per_epoch and step < total_steps:
            next_step = step + 1
            if not qat_active and next_step >= qat_start_step:
                qat_active = True
            if qat_active:
                qat_steps += 1
            else:
                ordinary_steps += 1
            step = next_step
            step_in_epoch += 1
            if has_val and (step % eval_every == 0 or step == total_steps):
                eval_steps.append(step)
                best_save_steps_worst.append(step)
                last_eval_step = step
            if step % save_every == 0 and step < total_steps:
                last_save_steps.append(step)
        if has_val and step > 0 and step < total_steps and last_eval_step != step:
            eval_steps.append(step)
            best_save_steps_worst.append(step)
            last_eval_step = step
        last_save_steps.append(step)  # unconditional end-of-epoch cursor save
        if step < total_steps:
            epoch += 1
            step_in_epoch = 0
        else:
            break
    schedule = {
        "profile": cfg["profile"],
        "num_train_chunks": int(num_chunks),
        "num_validation_chunks": int(num_val_chunks),
        "batch_size": batch_size,
        "grad_accum_steps": grad_accum,
        "seq_len": int(seq_len),
        "epochs": int(tr["epochs"]),
        "steps_per_epoch": int(steps_per_epoch),
        "total_steps": int(total_steps),
        "qat_first_step": int(max(1, qat_start_step)) if total_steps > 0 else None,
        "qat_start_step_raw": int(qat_start_step),
        "ordinary_steps": int(ordinary_steps),
        "qat_steps": int(qat_steps),
        "evaluation_event_steps": [int(x) for x in eval_steps],
        "last_checkpoint_save_steps": [int(x) for x in last_save_steps],
        "best_checkpoint_worst_steps": [int(x) for x in best_save_steps_worst],
        "validation_batches_per_event": int(val_batches),
        "nominal_tokens_per_step": int(batch_size * grad_accum * seq_len),
        "nominal_tokens_total": int(total_steps * batch_size * grad_accum * seq_len),
        "has_validation": bool(has_val),
    }
    if sampler_version is not None:
        schedule["sampler_version"] = str(sampler_version)
    return schedule


def load_timings(path):
    p = Path(path).expanduser()
    check(p.is_file(), f"timings file not found: {p}")
    t = read_json(p)
    required = (
        "first_step_s", "ordinary_step_steady_s", "qat_step_steady_s",
        "validation_event_s", "validation_batches", "last_checkpoint_s",
        "best_checkpoint_s", "setup_s", "export_s", "loss_bearing_fraction",
    )
    for k in required:
        check(k in t, f"timings file missing {k}")
    return t


def eta_from_schedule(schedule, timings, current_step=0, observed=None):
    """Schedule-aware ETA; observed optionally overrides step/val/ckpt timings."""
    obs = observed or {}
    first_kind = timings.get("first_step_kind", "ordinary")
    first_s = float(timings["first_step_s"])
    ordinary_steady = float(obs.get("ordinary_step_s", timings["ordinary_step_steady_s"]))
    qat_steady = float(obs.get("qat_step_s", timings["qat_step_steady_s"]))
    validation_s = float(obs.get("validation_event_s", timings["validation_event_s"]))
    last_ckpt_s = float(obs.get("last_checkpoint_s", timings["last_checkpoint_s"]))
    best_ckpt_s = float(obs.get("best_checkpoint_s", timings["best_checkpoint_s"]))

    step = int(current_step)
    total = schedule["total_steps"]
    ordinary_total = schedule["ordinary_steps"]
    qat_total = schedule["qat_steps"]
    ordinary_remaining = max(0, ordinary_total - min(step, ordinary_total))
    qat_remaining = max(0, total - max(step, ordinary_total))
    eval_steps = schedule["evaluation_event_steps"]
    last_steps = schedule["last_checkpoint_save_steps"]
    best_steps = schedule["best_checkpoint_worst_steps"]
    eval_remaining = sum(1 for s in eval_steps if s >= max(1, step + 1)) if step >= 1 else len(eval_steps)
    # At a g4-step event printed just before a same-step save/eval, include step itself.
    if step >= 1:
        eval_remaining = sum(1 for s in eval_steps if s >= step)
        last_remaining = sum(1 for s in last_steps if s >= step)
        best_remaining = sum(1 for s in best_steps if s >= step)
    else:
        eval_remaining = len(eval_steps)
        last_remaining = len(last_steps)
        best_remaining = len(best_steps)
    # Step time for the first step is already spent when step>=1.
    if step == 0:
        if ordinary_total > 0:
            first_component = first_s if first_kind == "ordinary" else 0.0
            ord_count = ordinary_total - (1 if first_kind == "ordinary" else 0)
            qat_count = qat_total - (1 if first_kind == "qat" else 0)
            qat_first = first_s if first_kind == "qat" else 0.0
            step_time = first_component + qat_first + max(0, ord_count) * ordinary_steady + max(0, qat_count) * qat_steady
        else:
            step_time = qat_total * qat_steady
    else:
        step_time = ordinary_remaining * ordinary_steady + qat_remaining * qat_steady
    val_time = eval_remaining * validation_s
    ckpt_time = last_remaining * last_ckpt_s + best_remaining * best_ckpt_s
    export_s = float(timings.get("export_s", 0.0))
    setup_s = float(timings.get("setup_s", 0.0)) if step == 0 else 0.0
    remaining = step_time + val_time + ckpt_time + (export_s if step < total else 0.0)
    if step == 0:
        remaining += setup_s
    return {
        "remaining_seconds": round(remaining, 3),
        "step_seconds": round(step_time, 3),
        "validation_seconds": round(val_time, 3),
        "checkpoint_seconds": round(ckpt_time, 3),
        "remaining_ordinary_steps": int(ordinary_remaining),
        "remaining_qat_steps": int(qat_remaining),
        "remaining_validation_events": int(eval_remaining),
        "remaining_last_saves": int(last_remaining),
        "remaining_best_saves_worst": int(best_remaining),
        "basis": {
            "ordinary_step_s": round(ordinary_steady, 6),
            "qat_step_s": round(qat_steady, 6),
            "validation_event_s": round(validation_s, 6),
            "last_checkpoint_s": round(last_ckpt_s, 6),
            "best_checkpoint_s": round(best_ckpt_s, 6),
        },
    }


def preflight_system(repo, torch, g2_config, cfg, args, output_dir):
    name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
    check(torch.cuda.is_available() and torch.version.cuda,
          "CUDA PyTorch is required (torch.cuda.is_available() is false); use --torch-site or install CUDA torch")
    props = torch.cuda.get_device_properties(0)
    if args.require_gpu_substring:
        check(args.require_gpu_substring.lower() in (name or "").lower(),
              f"GPU mismatch: device={name!r}, required substring={args.require_gpu_substring!r}")
    # Tiny runtime sanity allocation.
    try:
        t = torch.zeros(1, device="cuda")
        torch.cuda.synchronize()
        del t
    except Exception as exc:
        raise LauncherError(f"CUDA allocation test failed: {type(exc).__name__}: {exc}") from exc
    torch_free, torch_total = torch.cuda.mem_get_info(0)
    smi = nvidia_smi()
    smi_free = None
    if smi:
        try:
            smi_free = int(float(smi[0].split(",")[3].strip())) * 1024 * 1024
        except Exception:
            smi_free = None
    effective_free = min(torch_free, smi_free) if smi_free is not None else torch_free
    free_mb = effective_free / (1024 * 1024)
    check(free_mb >= float(args.min_free_vram_mb),
          f"insufficient free VRAM: free={free_mb:.0f} MiB, required>={args.min_free_vram_mb:.0f} MiB "
          f"(close desktop GPU apps or lower --min-free-vram-mb only after measuring)")
    ram = system_ram()
    avail_mb = (ram["available_bytes"] or 0) / (1024 * 1024) if ram["available_bytes"] is not None else None
    check(avail_mb is not None and avail_mb >= float(args.min_free_ram_mb),
          f"insufficient free RAM: available={avail_mb if avail_mb is None else round(avail_mb)} MiB, "
          f"required>={args.min_free_ram_mb:.0f} MiB")
    ram_warning = None
    if avail_mb < float(args.recommended_free_ram_mb):
        ram_warning = (
            f"free RAM {avail_mb:.0f} MiB below recommended {args.recommended_free_ram_mb:.0f} MiB; "
            "close heavy apps if training slows/swaps"
        )
    disk = shutil.disk_usage(str(output_dir.parent))
    disk_free_mb = disk.free / (1024 * 1024)
    check(disk_free_mb >= float(args.min_free_disk_mb),
          f"insufficient free disk: free={disk_free_mb:.0f} MiB, required>={args.min_free_disk_mb:.0f} MiB")
    return {
        "python": sys.version.split()[0],
        "platform": platform.platform(),
        "torch": torch.__version__,
        "cuda_version": torch.version.cuda,
        "gpu_name": name,
        "gpu_total_vram_mb": round(props.total_memory / (1024 * 1024), 1),
        "torch_free_vram_mb": round(torch_free / (1024 * 1024), 1),
        "nvidia_smi": smi,
        "effective_free_vram_mb": round(free_mb, 1),
        "min_free_vram_mb_required": float(args.min_free_vram_mb),
        "ram_available_mb": round(avail_mb, 1) if avail_mb is not None else None,
        "ram_total_mb": round((ram["total_bytes"] or 0) / (1024 * 1024), 1) if ram["total_bytes"] else None,
        "ram_recommended_mb": float(args.recommended_free_ram_mb),
        "ram_warning": ram_warning,
        "disk_free_mb_output_drive": round(disk_free_mb, 1),
        "min_free_disk_mb_required": float(args.min_free_disk_mb),
    }


class CheckpointMonitor(threading.Thread):
    def __init__(self, output_dir, progress, known_names=("last_clean_v2.pt", "best_clean_v2.pt")):
        super().__init__(daemon=True)
        self.output_dir = Path(output_dir)
        self.progress = progress
        self.cwd = self.output_dir / "checkpoints"
        self.known_names = set(known_names)
        self.stop_evt = threading.Event()
        self.seen = {}
        self._scan_lock = threading.Lock()

    def scan(self):
        try:
            with self._scan_lock:
                if self.cwd.is_dir():
                    for p in sorted(self.cwd.iterdir()):
                        if p.is_file() and p.name in self.known_names:
                            st = p.stat()
                            key = (st.st_size, st.st_mtime_ns)
                            if self.seen.get(p.name) != key and st.st_size > 0:
                                self.seen[p.name] = key
                                self.progress.log(
                                    "checkpoint",
                                    f"{p.name} bytes={st.st_size} (periodic checkpoint observed)",
                                )
        except Exception:
            pass

    def run(self):
        while not self.stop_evt.is_set():
            self.scan()
            self.stop_evt.wait(0.5)

    def stop(self):
        self.stop_evt.set()
        self.join(timeout=2.0)


def _env_with_torch(python_site):
    env = dict(os.environ)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUNBUFFERED"] = "1"
    env["HF_HUB_OFFLINE"] = "1"
    env["TRANSFORMERS_OFFLINE"] = "1"
    if python_site:
        old = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = python_site + (os.pathsep + old if old else "")
    return env


def _last_nonempty_line(path: Path, limit=3):
    try:
        lines = [ln.strip() for ln in path.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
        return lines[-limit:]
    except Exception:
        return []


def run_trainer_subprocess(command, repo, env, state_dir, progress, schedule, timings, output_dir):
    stdout_path = state_dir / "trainer_stdout.log"
    stderr_path = state_dir / "trainer_stderr.log"
    raw_out = stdout_path.open("a", encoding="utf-8")
    raw_err = stderr_path.open("a", encoding="utf-8")
    err_lines = []
    progress.log("train", "starting trainer subprocess")
    proc = subprocess.Popen(
        command, cwd=str(repo), env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, encoding="utf-8", errors="replace", bufsize=1,
    )
    monitor = CheckpointMonitor(output_dir, progress,
                                known_names=(getattr_ckpt_names()))
    monitor.start()

    def stderr_reader():
        try:
            for line in proc.stderr:
                raw_err.write(line)
                raw_err.flush()
                if line.strip():
                    err_lines.append(line.rstrip())
                    if len(err_lines) > 200:
                        del err_lines[:100]
        except Exception:
            pass

    th = threading.Thread(target=stderr_reader, daemon=True)
    th.start()
    current = {"step": 0, "ordinary_times": [], "qat_times": [],
               "cum_val": 0.0, "cum_ckpt": 0.0, "val_events_done": 0,
               "last_step_log": 0, "train_start": time.perf_counter(),
               "loss_bearing_total": 0, "first_step_s": None}
    t_start = time.perf_counter()
    try:
        for line in proc.stdout:
            raw_out.write(line)
            raw_out.flush()
            s = line.strip()
            if not s.startswith("{"):
                continue
            try:
                ev = json.loads(s)
            except Exception:
                continue
            if not isinstance(ev, dict):
                continue
            etype = ev.get("event")
            if etype == "g4-train-start":
                current["train_start"] = time.perf_counter()
                progress.log(
                    "train",
                    f"start profile={ev.get('profile')} steps={ev.get('total_steps')} "
                    f"steps/ep={ev.get('steps_per_epoch')} batch={ev.get('batch_size')} "
                    f"amp={ev.get('amp_enabled')}/{ev.get('precision')} vocab={ev.get('vocab_size')} "
                    f"sampler={ev.get('sampler_version')}",
                )
                planned_sv = schedule.get("sampler_version")
                if ev.get("sampler_version") != planned_sv:
                    try:
                        proc.terminate()
                        proc.wait(timeout=5)
                    except Exception:
                        try:
                            proc.kill()
                        except Exception:
                            pass
                    raise LauncherError(
                        f"trainer sampler_version={ev.get('sampler_version')!r} differs "
                        f"from planned {planned_sv!r}; refusing mixed sampler run"
                    )
                if int(ev.get("total_steps", -1)) != schedule["total_steps"]:
                    progress.log(
                        "schedule",
                        f"warning: trainer total_steps={ev.get('total_steps')} differs from planned {schedule['total_steps']}",
                    )
            elif etype == "g4-qat-enabled":
                progress.log("qat", f"QAT enabled at step {ev.get('step')}")
            elif etype == "g4-val":
                current["val_events_done"] += 1
                progress.log(
                    "val",
                    f"step {ev.get('step')}: p2={ev.get('p2_top1')} chosen={ev.get('chosen')} "
                    f"validation_seconds={ev.get('validation_seconds')}",
                )
            elif etype == "g4-step":
                step = int(ev.get("step", 0))
                current["step"] = step
                kind = ev.get("step_kind")
                step_s = float(ev.get("step_seconds") or 0.0)
                if step > 1 and step_s > 0:
                    if kind == "qat":
                        current["qat_times"].append(step_s)
                    else:
                        current["ordinary_times"].append(step_s)
                else:
                    current["first_step_s"] = step_s
                current["cum_val"] = float(ev.get("validation_seconds_total") or 0.0)
                current["cum_ckpt"] = float(ev.get("checkpoint_seconds_total") or 0.0)
                current["loss_bearing_total"] += int(ev.get("loss_bearing_targets") or 0)
                obs_ord = (statistics.median(current["ordinary_times"][-20:])
                           if current["ordinary_times"] else None)
                obs_qat = (statistics.median(current["qat_times"][-20:])
                           if current["qat_times"] else None)
                if obs_ord is None and kind == "ordinary" and step > 1 and step_s > 0:
                    obs_ord = step_s
                if obs_qat is None and kind == "qat" and step_s > 0:
                    obs_qat = step_s
                # Calibrate validation/checkpoint from cumulative trainer totals
                # for events completed strictly before the current pending step.
                eval_done = sum(1 for es in schedule["evaluation_event_steps"] if es < step)
                last_done = sum(1 for es in schedule["last_checkpoint_save_steps"] if es < step)
                potential_saves_done = eval_done + last_done
                obs = {}
                if obs_ord:
                    obs["ordinary_step_s"] = obs_ord
                if obs_qat:
                    obs["qat_step_s"] = obs_qat
                if eval_done > 0 and current["cum_val"] > 0:
                    obs["validation_event_s"] = current["cum_val"] / eval_done
                if potential_saves_done > 0 and current["cum_ckpt"] > 0:
                    avg_save = current["cum_ckpt"] / potential_saves_done
                    obs["last_checkpoint_s"] = avg_save
                    obs["best_checkpoint_s"] = avg_save
                eta = eta_from_schedule(schedule, timings, current_step=step, observed=obs)
                wall = max(1e-6, time.perf_counter() - current["train_start"])
                step_rate = float(ev.get("loss_bearing_targets_per_second") or 0.0)
                if step > 0 and (step == 1 or step == schedule["total_steps"]
                                 or step - current["last_step_log"] >= 25):
                    progress.log(
                        "step",
                        f"{step}/{schedule['total_steps']} ({100.0 * step / schedule['total_steps']:.1f}%) "
                        f"{kind} loss={ev.get('loss')} targets={ev.get('loss_bearing_targets')} "
                        f"step={step_s:.3f}s targets/s={step_rate:.0f} "
                        f"val_total={current['cum_val']:.2f}s ckpt_total={current['cum_ckpt']:.2f}s "
                        f"launcher_ETA={eta['remaining_seconds']:.1f}s wall={wall:.1f}s",
                    )
                    current["last_step_log"] = step
                monitor.scan()
        proc.wait()
    except KeyboardInterrupt:
        progress.log("interrupt", "interrupt received; terminating trainer child")
        try:
            proc.terminate()
        except Exception:
            pass
        try:
            proc.wait(timeout=10)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        raise
    finally:
        monitor.stop()
        try:
            raw_out.close()
        except Exception:
            pass
        try:
            raw_err.close()
        except Exception:
            pass
        th.join(timeout=2.0)
    elapsed = time.perf_counter() - t_start
    return {
        "returncode": int(proc.returncode),
        "elapsed_s": round(elapsed, 3),
        "stderr_tail": err_lines[-5:],
        "observed_steps": current["step"],
    }


def getattr_ckpt_names():
    return ("last_clean_v2.pt", "best_clean_v2.pt")


def read_checkpoint_identity_files(output_dir, trainer, br, identity):
    out = {}
    ck_dir = Path(output_dir) / "checkpoints"
    if not ck_dir.is_dir():
        return out
    for name in ("last_clean_v2.pt", "best_clean_v2.pt"):
        p = ck_dir / name
        if p.is_file():
            out[name] = {"bytes": p.stat().st_size, "sha256": sha256_file(p)}
    return out


def validate_existing_checkpoint(trainer, path, br, identity):
    import torch
    try:
        payload = torch.load(str(path), map_location="cpu", weights_only=False)
        trainer.validate_checkpoint_payload(payload, br, identity)
    except Exception as exc:
        raise LauncherError(f"checkpoint identity validation refused: {exc}") from exc
    return payload


def verify_parity_probe_v2(output_dir, receipt):
    """Fresh parity requires probe v2 with FP32 + exact quantized references."""
    mo = receipt.get("model_output") or {}
    probe_path = Path(output_dir) / str(mo.get("parity_file", "parity_probe.json"))
    check(probe_path.is_file(), f"parity probe missing: {probe_path.name}")
    probe = read_json(probe_path)
    check(probe.get("schema_version") == 2,
          "fresh parity requires schema_version=2 probe; old v1 probe is refused")
    f2q = probe.get("fp32_to_quantized")
    check(isinstance(f2q, dict)
          and f2q.get("fp32_to_quantized_pass") is True
          and float(f2q.get("fp32_to_quantized_tolerance")) == PARITY_FP32_TO_QUANTIZED_TOLERANCE
          and float(f2q.get("fp32_to_quantized_max_abs_diff", 1.0)) <= PARITY_FP32_TO_QUANTIZED_TOLERANCE
          and f2q.get("quantized_model_sha256") == mo.get("sha256"),
          "probe v2 fp32_to_quantized reference/fidelity missing or failed")
    probes = probe.get("probes")
    check(isinstance(probes, list) and probes, "probe v2 has no probes")
    for prb in probes:
        check(isinstance(prb, dict) and "topic_ids" in prb,
              "probe v2 missing topic_ids")
        cands = prb.get("cands")
        check(isinstance(cands, list) and cands, "probe v2 probe has no candidates")
        for cand in cands:
            check(isinstance(cand, dict) and "fp32_logit" in cand and "quantized_logit" in cand,
                  "probe v2 candidate missing fp32_logit/quantized_logit")
    return probe


def verify_output_receipt(output_dir, config_sha, bridge_info, identity, expected_profile,
                          is_real=True, require_probe_v2=True):
    out = Path(output_dir)
    rp = out / "training_receipt.json"
    check(rp.is_file(), "training_receipt.json missing from output")
    receipt = read_json(rp)
    check(receipt.get("status") == "training-export-complete",
          f"unexpected training receipt status: {receipt.get('status')}")
    check(receipt.get("profile") == expected_profile, "receipt profile mismatch")
    check(receipt.get("config_sha256") == config_sha, "receipt config_sha256 mismatch")
    check(receipt.get("identity_sha256") == identity, "receipt identity_sha256 mismatch")
    check(receipt.get("adapter_receipt_sha256") == bridge_info["receipt_sha256"],
          "receipt adapter/bridge receipt SHA mismatch")
    check(receipt.get("corpus_identity_sha256") == bridge_info["br"]["receipt"]["corpus_identity_sha256"],
          "receipt corpus_identity_sha256 mismatch")
    mo = receipt.get("model_output") or {}
    model_path = out / str(mo.get("file", "neural_lm.bin.gz"))
    parity_probe = out / str(mo.get("parity_file", "parity_probe.json"))
    manifest_path = out / str(mo.get("manifest_file", "neural_lm.bin.gz.manifest.json"))
    for p, key in ((model_path, "sha256"), (manifest_path, "manifest_sha256"),
                   (parity_probe, "parity_sha256")):
        check(p.is_file(), f"missing exported file: {p.name}")
        check(sha256_file(p) == mo.get(key), f"exported file hash mismatch: {p.name}")
    if require_probe_v2:
        verify_parity_probe_v2(out, receipt)
    gates = receipt.get("gates") or {}
    check(gates.get("closed_release_test_read") is False
          and gates.get("production_replacement_allowed") is False
          and gates.get("distribution_allowed") is False
          and gates.get("quality_claim") is False,
          "receipt safety gates invalid")
    if is_real:
        check(gates.get("owner_model_training_authorization_required") is True
              and gates.get("owner_model_training_authorization_verified") is True,
              "real/mixed receipt does not show verified owner authorization")
    if "parity_reference" in receipt:
        pr = receipt.get("parity_reference") or {}
        check(pr.get("reference_schema_version") == 2
              and pr.get("fp32_reference_preserved") is True
              and pr.get("quantized_model_sha256") == mo.get("sha256")
              and pr.get("fp32_to_quantized_pass") is True
              and float(pr.get("fp32_to_quantized_tolerance")) == PARITY_FP32_TO_QUANTIZED_TOLERANCE
              and float(pr.get("fp32_to_quantized_max_abs_diff", 1.0)) <= PARITY_FP32_TO_QUANTIZED_TOLERANCE,
              "receipt parity_reference v2 missing/invalid or FP32->quantized fidelity failed")
    return receipt, rp


def verify_parity_result(parity, receipt):
    """Validate the v2 nested parity result; legacy flat max_abs_diff is refused."""
    check(isinstance(parity, dict), "parity result must be a JSON object")
    check("max_abs_diff" not in parity,
          "legacy flat parity max_abs_diff is absent in v2; nested result required")
    check(parity.get("status") == "t9nl-js-parity-ok", "JS parity status is not ok")
    check(parity.get("model_sha256") == receipt["model_output"]["sha256"],
          "JS parity model_sha256 differs from training receipt")
    q2j = parity.get("quantized_python_vs_js")
    f2q = parity.get("fp32_to_quantized_fidelity")
    check(isinstance(q2j, dict) and isinstance(f2q, dict),
          "nested parity fields quantized_python_vs_js / fp32_to_quantized_fidelity missing")
    for name, block, tol in (
        ("quantized_python_vs_js", q2j, PARITY_QUANTIZED_TO_JS_TOLERANCE),
        ("fp32_to_quantized_fidelity", f2q, PARITY_FP32_TO_QUANTIZED_TOLERANCE),
    ):
        check(block.get("pass") is True, f"{name}.pass is not true")
        check(float(block.get("tolerance")) == tol,
              f"{name}.tolerance changed: {block.get('tolerance')} != {tol}")
        check("max_abs_diff" in block, f"{name}.max_abs_diff missing")
        diff = float(block.get("max_abs_diff"))
        check(diff >= 0.0 and diff <= tol,
              f"{name}.max_abs_diff {diff} exceeds tolerance {tol}")
    check(f2q.get("fp32_reference_preserved") is True,
          "fp32_to_quantized_fidelity.fp32_reference_preserved is not true")
    return parity


def parity_manifest_block(parity, state_dir):
    return {
        "status": parity["status"],
        "vocab_size": parity["vocab_size"],
        "ru_count": parity["ru_count"],
        "en_count": parity["en_count"],
        "probes": parity["probes"],
        "candidates_checked": parity["candidates_checked"],
        "quantized_python_vs_js": parity["quantized_python_vs_js"],
        "fp32_to_quantized_fidelity": parity["fp32_to_quantized_fidelity"],
        "per_probe": parity.get("per_probe"),
        "file": "parity_result.json",
        "sha256": sha256_file(state_dir / "parity_result.json"),
    }


def run_parity(repo, python, node, output_dir, receipt, state_dir, progress):
    verify_parity_probe_v2(output_dir, receipt)
    cmd = [
        node, str(repo / "research" / "training" / "check_t9nl_parity.js"),
        str(output_dir / receipt["model_output"]["file"]),
        str(output_dir / receipt["model_output"]["parity_file"]),
        str(repo),
    ]
    cp = subprocess.run(cmd, cwd=str(repo), capture_output=True, text=True,
                        encoding="utf-8", errors="replace")
    (state_dir / "parity.log").write_text(
        "$ " + " ".join(cmd) + f"\n[exit={cp.returncode}]\n" + cp.stdout
        + ("\n--- stderr ---\n" + cp.stderr if cp.stderr else ""),
        encoding="utf-8",
    )
    if cp.returncode != 0:
        raise LauncherError("JS parity failed: " + " | ".join((cp.stderr or cp.stdout).strip().splitlines()[-3:]))
    try:
        parity = json.loads(cp.stdout)
    except Exception as exc:
        raise LauncherError("cannot parse JS parity JSON output") from exc
    verify_parity_result(parity, receipt)
    (state_dir / "parity_result.json").write_text(
        json.dumps(parity, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    q2j = parity["quantized_python_vs_js"]
    f2q = parity["fp32_to_quantized_fidelity"]
    progress.log("parity", f"t9nl-js-parity-ok probes={parity.get('probes')} "
                           f"quantized_python_vs_js={q2j['max_abs_diff']}/{q2j['tolerance']} "
                           f"fp32_to_quantized_fidelity={f2q['max_abs_diff']}/{f2q['tolerance']}")
    return parity


def write_final_manifest(output_dir, state_dir, ctx, receipt, parity, attempts):
    model_out = receipt["model_output"]
    ckpts = ctx["checkpoints"]
    final = {
        "manifest_version": 2,
        "launcher_version": VERSION,
        "created_utc": utc_now(),
        "status": "launcher_complete",
        "sampler_version": ctx.get("sampler_version"),
        "g2_mode": ctx["bridge"].get("g2_mode"),
        "quality_claim": False,
        "production_replacement_allowed": False,
        "distribution_allowed": False,
        "exact_checks": {
            "checkout_commit": ctx["commit"],
            "config_relpath": ctx["config_rel"],
            "config_sha256": ctx["config_sha256"],
            "profile": ctx["cfg"]["profile"],
            "bridge_receipt_sha256": ctx["bridge"]["receipt_sha256"],
            "bridge_files": ctx["bridge"]["files"],
            "owner_authorization_sha256": ctx["auth"]["sha256"],
            "identity_sha256": ctx["identity"],
            "sampler_version": ctx.get("sampler_version"),
            "output_dir": str(output_dir),
        },
        "schedule": ctx["schedule"],
        "initial_eta": ctx["initial_eta"],
        "timings": ctx.get("timings"),
        "training_receipt": {
            "file": "training_receipt.json",
            "sha256": sha256_file(output_dir / "training_receipt.json"),
            "status": receipt["status"],
            "profile": receipt["profile"],
            "g2_mode": receipt.get("g2_mode"),
            "precision": receipt.get("precision"),
            "amp_enabled": receipt.get("amp_enabled"),
            "sampler_version": (receipt.get("training_metrics") or {}).get("sampler_version"),
            "training_metrics": receipt.get("training_metrics"),
            "parity_reference": receipt.get("parity_reference"),
            "owner_model_training_authorization_verified":
                bool((receipt.get("owner_model_training_authorization") or {}).get("verified")),
        },
        "model_output": {
            "file": model_out["file"],
            "bytes": model_out["bytes"],
            "sha256": model_out["sha256"],
            "manifest_file": model_out["manifest_file"],
            "manifest_sha256": model_out["manifest_sha256"],
            "parity_file": model_out["parity_file"],
            "parity_sha256": model_out["parity_sha256"],
        },
        "parity": parity_manifest_block(parity, state_dir),
        "checkpoints": ckpts,
        "attempts": attempts,
        "preflight": ctx["preflight"],
        "notes": [
            "Owner authorization was verified against exact bridge/config/profile; launcher never creates or edits it.",
            "No network downloader is invoked by launcher/adapter/trainer.",
            "Validation evaluate_model is the production function (hardcoded AMP eval on CUDA even for fp32 training); timing is recorded in receipt.",
            "Checkpoint/Drive speed and preparation time are separate from measured training ETA.",
        ],
    }
    atomic_write_json(state_dir / "final_manifest.json", final)
    atomic_write_json(output_dir / "local_launch_manifest.json", final)
    try:
        ctx["progress"].log(
            "done",
            f"status=launcher_complete model={model_out['sha256'][:16]}... "
            f"manifest={output_dir / 'local_launch_manifest.json'}",
        )
    except Exception:
        pass
    return final


def manifest_pins(obj):
    ec = obj.get("exact_checks") or {}
    return {
        "checkout_commit": ec.get("checkout_commit"),
        "config_sha256": ec.get("config_sha256"),
        "bridge_receipt_sha256": ec.get("bridge_receipt_sha256"),
        "owner_authorization_sha256": ec.get("owner_authorization_sha256"),
        "identity_sha256": ec.get("identity_sha256"),
        "sampler_version": ec.get("sampler_version"),
        "output_dir": ec.get("output_dir"),
    }


def _optional_outside_file(repo, path_value, role):
    if not path_value:
        return None
    p = canonical_outside_repo(repo, path_value, role)
    check(p.is_file(), f"{role} not found: {p}")
    return {"path": str(p), "bytes": p.stat().st_size, "sha256": sha256_file(p)}


def run_export_only_remediation(args, repo, cfg_path, cfg_rel, config_sha, commit, cfg,
                                bridge_dir, bridge_info, auth_info, identity, sampler_version,
                                schedule, initial_eta, preflight, output_dir, state_dir,
                                progress, env, trainer, pins):
    """Standard trainer --export-only from a verified prior best checkpoint.

    No retrain, no mutation of prior output: the original completed training
    receipt, probe hash and metrics are preserved and bound in the corrected manifest.
    """
    check(bool(args.prior_output_dir), "export-only requires --prior-output-dir")
    prior_out = canonical_outside_repo(repo, args.prior_output_dir, "prior output dir")
    check(prior_out.is_dir(), f"prior output dir not found: {prior_out}")
    check(prior_out.resolve() != output_dir.resolve(),
          "export-only output must be a new directory, not the prior output")
    check(not output_dir.exists(),
          "export-only requires a new --output-dir path (prior output is never touched)")
    check(not prior_out.is_relative_to(output_dir) and not output_dir.is_relative_to(prior_out),
          "export-only output and prior output must be disjoint")
    prior_receipt, prior_receipt_path = verify_output_receipt(
        prior_out, config_sha, bridge_info, identity, cfg["profile"],
        require_probe_v2=False,
    )
    prior_receipt_sha = sha256_file(prior_receipt_path)
    pin = args.prior_training_receipt_sha256
    check(bool(HEX64_RE.fullmatch(pin or "")),
          "--export-only requires --prior-training-receipt-sha256 (64-hex)")
    check(prior_receipt_sha == pin,
          f"original training receipt SHA mismatch: actual={prior_receipt_sha}, pinned={pin}")
    prior_metrics = prior_receipt.get("training_metrics") or {}
    check(prior_metrics.get("mode") == "train"
          and int(prior_metrics.get("global_step") or 0) > 0,
          "prior receipt is not a completed training receipt with original training metrics")
    prior_mo = prior_receipt["model_output"]
    prior_model_sha = prior_mo["sha256"]
    check(bool(HEX64_RE.fullmatch(args.prior_model_sha256 or "")),
          "--export-only requires --prior-model-sha256 (64-hex)")
    check(prior_model_sha == args.prior_model_sha256,
          f"prior exported model SHA mismatch: actual={prior_model_sha}, pinned={args.prior_model_sha256}")
    check(sha256_file(prior_out / prior_mo["file"]) == prior_model_sha,
          "prior exported model file differs from its receipt")
    prior_probe_path = prior_out / prior_mo["parity_file"]
    prior_probe_sha = prior_mo["parity_sha256"]
    check(sha256_file(prior_probe_path) == prior_probe_sha,
          "prior probe file differs from original training receipt")
    prior_probe = read_json(prior_probe_path)
    prior_probe_schema = prior_probe.get("schema_version")

    best_path = prior_out / "checkpoints" / "best_clean_v2.pt"
    check(best_path.is_file(), f"prior best checkpoint not found: {best_path}")
    best_sha = sha256_file(best_path)
    if args.prior_checkpoint_sha256:
        check(bool(HEX64_RE.fullmatch(args.prior_checkpoint_sha256)),
              "--prior-checkpoint-sha256 must be 64-hex")
        check(best_sha == args.prior_checkpoint_sha256,
              f"prior best checkpoint SHA mismatch: actual={best_sha}, pinned={args.prior_checkpoint_sha256}")
    payload = validate_existing_checkpoint(trainer, best_path, bridge_info["br"], identity)
    checkpoint_summary = {
        k: payload.get(k)
        for k in ("checkpoint_family", "checkpoint_schema_version", "bridge_version",
                  "sampler_version", "epoch", "step_in_epoch", "global_step", "qat_active",
                  "best_val_p2", "identity_sha256")
    }
    last_path = prior_out / "checkpoints" / "last_clean_v2.pt"
    original_last = None
    if last_path.is_file():
        original_last = {"path": str(last_path), "bytes": last_path.stat().st_size,
                         "sha256": sha256_file(last_path)}
    prior_parity_log = _optional_outside_file(repo, args.prior_parity_log, "prior parity log")
    prior_diag_zip = _optional_outside_file(repo, args.prior_diagnostic_zip, "prior diagnostic zip")

    # Prepare new private output: copy only the exact best checkpoint and preserve
    # the original training receipt byte-for-byte under a distinct filename.
    output_dir.mkdir(parents=True, exist_ok=False)
    (output_dir / "checkpoints").mkdir()
    dst_ckpt = output_dir / "checkpoints" / "best_clean_v2.pt"
    shutil.copy2(best_path, dst_ckpt)
    check(sha256_file(dst_ckpt) == best_sha,
          "copied best checkpoint SHA differs from source")
    orig_receipt_copy = output_dir / "original_training_receipt.json"
    shutil.copy2(prior_receipt_path, orig_receipt_copy)
    check(sha256_file(orig_receipt_copy) == prior_receipt_sha,
          "copied original training receipt SHA differs from source")
    progress.log("export-only", f"copied verified best checkpoint sha256={best_sha[:12]}...; "
                                f"original training receipt preserved sha256={prior_receipt_sha[:12]}...")

    trainer_py = repo / "research" / "training" / "train_clean_v2.py"
    cmd = [
        args.python, "-B", str(trainer_py),
        "--bridge-dir", str(bridge_dir),
        "--output-dir", str(output_dir),
        "--config", str(cfg_path),
        "--device", "cuda",
        "--export-only",
        "--owner-authorization", str(auth_info["path"]),
        "--owner-authorization-sha256", str(auth_info["sha256"]),
    ]
    progress.log("export-only", "starting standard trainer --export-only (no retrain)")
    t0 = time.perf_counter()
    cp = subprocess.run(cmd, cwd=str(repo), env=env, capture_output=True, text=True,
                        encoding="utf-8", errors="replace")
    export_seconds = round(time.perf_counter() - t0, 3)
    (state_dir / "export_only.log").write_text(
        "$ " + " ".join(cmd) + f"\n[exit={cp.returncode}, seconds={export_seconds}]\n"
        + cp.stdout + ("\n--- stderr ---\n" + cp.stderr if cp.stderr else ""),
        encoding="utf-8",
    )
    progress.log("export-only", f"trainer export-only finished in {export_seconds:.2f}s exit={cp.returncode}")
    if cp.returncode != 0:
        tail = (cp.stderr or cp.stdout or "").strip().splitlines()[-4:]
        raise LauncherError("trainer export-only failed: "
                            + " | ".join(t.strip()[:240] for t in tail))
    export_receipt, export_receipt_path = verify_output_receipt(
        output_dir, config_sha, bridge_info, identity, cfg["profile"]
    )
    check((export_receipt.get("training_metrics") or {}).get("mode") == "export-only",
          "new receipt is not export-only mode")
    pr = export_receipt.get("parity_reference")
    check(isinstance(pr, dict)
          and pr.get("reference_schema_version") == 2
          and pr.get("fp32_reference_preserved") is True
          and pr.get("quantized_model_sha256") == export_receipt["model_output"]["sha256"]
          and pr.get("fp32_to_quantized_pass") is True
          and float(pr.get("fp32_to_quantized_tolerance")) == PARITY_FP32_TO_QUANTIZED_TOLERANCE
          and float(pr.get("fp32_to_quantized_max_abs_diff", 1.0)) <= PARITY_FP32_TO_QUANTIZED_TOLERANCE,
          "new export receipt parity_reference v2 invalid or fidelity gate failed")
    probe_path = output_dir / export_receipt["model_output"]["parity_file"]
    probe = read_json(probe_path)
    check(probe.get("schema_version") == 2, "new parity probe is not schema_version 2")
    f2q = probe.get("fp32_to_quantized") or {}
    check(f2q.get("fp32_to_quantized_pass") is True
          and float(f2q.get("fp32_to_quantized_tolerance")) == PARITY_FP32_TO_QUANTIZED_TOLERANCE
          and float(f2q.get("fp32_to_quantized_max_abs_diff", 1.0)) <= PARITY_FP32_TO_QUANTIZED_TOLERANCE,
          "new parity probe fp32_to_quantized fidelity gate missing/failed")
    for prb in probe.get("probes") or []:
        check("topic_ids" in prb, "probe v2 missing topic_ids")
        for cand in prb.get("cands") or []:
            check("fp32_logit" in cand and "quantized_logit" in cand,
                  "probe v2 candidate missing fp32_logit/quantized_logit")
    export_receipt_sha = sha256_file(export_receipt_path)
    export_probe_sha = sha256_file(probe_path)
    new_model_sha = export_receipt["model_output"]["sha256"]
    model_matches_original = new_model_sha == prior_model_sha
    progress.log("export-only",
                 f"model_sha256={new_model_sha} matches_original={model_matches_original} "
                 f"original_model_sha256={prior_model_sha}")
    node = shutil.which("node") or "node"
    parity = run_parity(repo, args.python, node, output_dir, export_receipt, state_dir, progress)
    copied_checkpoint = validate_existing_checkpoint(trainer, dst_ckpt, bridge_info["br"], identity)
    check(sha256_file(dst_ckpt) == best_sha, "copied best checkpoint changed during export-only")

    original_training_receipt_block = {
        "file": "original_training_receipt.json",
        "source_path": str(prior_receipt_path),
        "sha256": prior_receipt_sha,
        "status": prior_receipt["status"],
        "profile": prior_receipt["profile"],
        "g2_mode": prior_receipt.get("g2_mode"),
        "precision": prior_receipt.get("precision"),
        "amp_enabled": prior_receipt.get("amp_enabled"),
        "model_output": prior_receipt["model_output"],
        "training_metrics": prior_metrics,
        "owner_model_training_authorization_verified":
            bool((prior_receipt.get("owner_model_training_authorization") or {}).get("verified")),
    }
    export_only_receipt_block = {
        "file": "training_receipt.json",
        "sha256": export_receipt_sha,
        "status": export_receipt["status"],
        "profile": export_receipt["profile"],
        "g2_mode": export_receipt.get("g2_mode"),
        "precision": export_receipt.get("precision"),
        "amp_enabled": export_receipt.get("amp_enabled"),
        "mode": (export_receipt.get("training_metrics") or {}).get("mode"),
        "sampler_version":
            (export_receipt.get("training_metrics") or {}).get("sampler_version", sampler_version),
        "resumed_from_checkpoint":
            (export_receipt.get("training_metrics") or {}).get("resumed_from_checkpoint"),
        "training_metrics": export_receipt.get("training_metrics"),
        "parity_reference": pr,
        "owner_model_training_authorization_verified":
            bool((export_receipt.get("owner_model_training_authorization") or {}).get("verified")),
    }
    final = {
        "manifest_version": 2,
        "launcher_version": VERSION,
        "created_utc": utc_now(),
        "status": "launcher_complete",
        "mode": "export-only_parity_remediation",
        "sampler_version": sampler_version,
        "no_retrain": True,
        "original_output_preserved": True,
        "g2_mode": bridge_info.get("g2_mode"),
        "quality_claim": False,
        "production_replacement_allowed": False,
        "distribution_allowed": False,
        "exact_checks": {
            "checkout_commit": commit,
            "config_relpath": cfg_rel,
            "config_sha256": config_sha,
            "profile": cfg["profile"],
            "bridge_receipt_sha256": bridge_info["receipt_sha256"],
            "bridge_files": bridge_info["files"],
            "owner_authorization_sha256": auth_info["sha256"],
            "identity_sha256": identity,
            "sampler_version": sampler_version,
            "output_dir": str(output_dir),
            "prior_output_dir": str(prior_out),
        },
        "original_training_receipt": original_training_receipt_block,
        "export_only_receipt": export_only_receipt_block,
        "original_training_metrics": prior_metrics,
        "model_output": {
            "file": export_receipt["model_output"]["file"],
            "bytes": export_receipt["model_output"]["bytes"],
            "sha256": new_model_sha,
            "manifest_file": export_receipt["model_output"]["manifest_file"],
            "manifest_sha256": export_receipt["model_output"]["manifest_sha256"],
            "parity_file": export_receipt["model_output"]["parity_file"],
            "parity_sha256": export_probe_sha,
            "probe_schema_version": probe.get("schema_version"),
            "original_training_model_sha256": prior_model_sha,
            "model_sha256_matches_original_training_export": model_matches_original,
        },
        "checkpoint_identity": {
            "identity_sha256": identity,
            "checkpoint_identity_verified": True,
            "source_best_checkpoint": {
                "path": str(best_path),
                "bytes": best_path.stat().st_size,
                "sha256": best_sha,
                "validated_payload": checkpoint_summary,
            },
            "copied_best_checkpoint": {
                "path": str(dst_ckpt),
                "bytes": dst_ckpt.stat().st_size,
                "sha256": sha256_file(dst_ckpt),
                "validated_payload_identity_sha256": copied_checkpoint.get("identity_sha256"),
                "validated_payload_sampler_version": copied_checkpoint.get("sampler_version"),
            },
            "source_last_checkpoint_not_copied": original_last,
        },
        "checkpoints": {
            "best_clean_v2.pt": {"bytes": dst_ckpt.stat().st_size, "sha256": sha256_file(dst_ckpt)}
        },
        "parity": parity_manifest_block(parity, state_dir),
        "parity_history": {
            "original_status": "PARITY_FAIL_NO_GO",
            "original_probe_schema_version": prior_probe_schema,
            "original_probe_sha256": prior_probe_sha,
            "original_parity_failure_log": prior_parity_log,
            "original_diagnostic_zip": prior_diag_zip,
            "note": "Historical failure evidence is preserved; this export-only remediation uses "
                    "probe v2 with JS-compatible topic filtering and the unchanged 0.25 fidelity gate "
                    "plus the separate 1e-4 quantized-Python<->JS numerical gate.",
        },
        "export_only": {
            "seconds": export_seconds,
            "trainer_exit_code": cp.returncode,
            "stdout_sha256": sha256_bytes(cp.stdout.encode("utf-8")),
            "stderr_sha256": sha256_bytes(cp.stderr.encode("utf-8")),
        },
        "schedule": schedule,
        "initial_eta": initial_eta,
        "timings": {
            "receipt_metrics": export_receipt.get("training_metrics", {}),
            "original_training_metrics": prior_metrics,
            "launcher_initial_eta": initial_eta,
            "launcher_schedule": schedule,
            "export_only_seconds": export_seconds,
        },
        "preflight": preflight,
        "notes": [
            "No retraining was performed: standard train_clean_v2.py --export-only was run from the exact "
            "saved best checkpoint with the same bridge/config/owner authorization.",
            "Original training receipt, probe, metrics and prior evidence were not modified; "
            "the original receipt is preserved byte-for-byte as original_training_receipt.json.",
            "Owner authorization was verified against exact bridge/config/profile; launcher never creates or edits it.",
            "Both parity branches are checked strictly: quantized Python<->JS <= 1e-4 and FP32->quantized <= 0.25.",
            "No production replacement, publication or distribution is allowed.",
        ],
    }
    atomic_write_json(state_dir / "final_manifest.json", final)
    atomic_write_json(output_dir / "local_launch_manifest.json", final)
    state = {
        "status": "complete",
        "mode": "export-only_parity_remediation",
        "updated_utc": utc_now(),
        "pins": pins,
        "sampler_version": sampler_version,
        "original_training_receipt_sha256": prior_receipt_sha,
        "export_only_receipt_sha256": export_receipt_sha,
        "original_checkpoint_sha256": best_sha,
        "identity_sha256": identity,
        "parity_status": parity["status"],
        "final_manifest_sha256": sha256_file(state_dir / "final_manifest.json"),
        "preflight": preflight,
    }
    atomic_write_json(state_dir / "launch_state.json", state)
    progress.log("done", f"export-only complete; model={new_model_sha[:16]}... "
                         f"manifest={state_dir / 'final_manifest.json'}")
    print(json.dumps({
        "status": "launcher_complete",
        "mode": "export-only_parity_remediation",
        "profile": cfg["profile"],
        "output_dir": str(output_dir),
        "identity_sha256": identity,
        "model_sha256": new_model_sha,
        "original_model_sha256": prior_model_sha,
        "model_sha256_matches_original_training_export": model_matches_original,
        "original_training_receipt_sha256": prior_receipt_sha,
        "export_only_receipt_sha256": export_receipt_sha,
        "checkpoint_sha256": best_sha,
        "parity": {
            "status": parity["status"],
            "quantized_python_vs_js": parity["quantized_python_vs_js"],
            "fp32_to_quantized_fidelity": parity["fp32_to_quantized_fidelity"],
        },
        "manifest_sha256": sha256_file(state_dir / "final_manifest.json"),
        "export_only_seconds": export_seconds,
    }, ensure_ascii=False, indent=2, sort_keys=True))
    progress.close()
    return 0


def make_parser():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("command", choices=("bridge", "preflight", "run", "export-only"))
    ap.add_argument("--repo", default=str(HERE.parents[1]))
    ap.add_argument("--python", default=sys.executable)
    ap.add_argument("--torch-site", default="")
    ap.add_argument("--expected-commit", required=True)
    ap.add_argument("--config", default=DEFAULT_CONFIG_REL)
    ap.add_argument("--config-sha256", required=True)
    ap.add_argument("--expected-profile", default=DEFAULT_PROFILE)
    ap.add_argument("--g2-dir", default="")
    ap.add_argument("--bridge-dir", required=True)
    ap.add_argument("--bridge-sha256", default="")
    ap.add_argument("--owner-authorization", default="")
    ap.add_argument("--owner-authorization-sha256", default="")
    ap.add_argument("--output-dir", default="")
    ap.add_argument("--state-dir", default="")
    ap.add_argument("--timings", default=str(DEFAULT_TIMINGS))
    ap.add_argument("--skip-preflight", action="store_true",
                    help="human dry-run planning only; never use for training")
    ap.add_argument("--require-gpu-substring", default="GTX 1650")
    ap.add_argument("--min-free-vram-mb", type=float, default=2000.0)
    ap.add_argument("--min-free-ram-mb", type=float, default=1024.0)
    ap.add_argument("--recommended-free-ram-mb", type=float, default=4096.0)
    ap.add_argument("--min-free-disk-mb", type=float, default=2048.0)
    ap.add_argument("--prior-output-dir", default="",
                    help="export-only: original training output (read-only provenance)")
    ap.add_argument("--prior-training-receipt-sha256", default="",
                    help="export-only: pinned SHA-256 of original training_receipt.json")
    ap.add_argument("--prior-model-sha256", default="",
                    help="export-only: pinned SHA-256 of the original exported model")
    ap.add_argument("--prior-checkpoint-sha256", default="",
                    help="export-only: pinned SHA-256 of source best_clean_v2.pt")
    ap.add_argument("--prior-parity-log", default="",
                    help="export-only: optional historical parity failure log to bind in manifest")
    ap.add_argument("--prior-diagnostic-zip", default="",
                    help="export-only: optional historical diagnostic ZIP to bind in manifest")
    return ap


def main(argv=None):
    ap = make_parser()
    args = ap.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(errors="replace")
        except Exception:
            pass
    try:
        return main_impl(args)
    except KeyboardInterrupt:
        print("[launcher] interrupted; rerun the same command to resume from the last matching checkpoint", file=sys.stderr)
        return 130
    except LauncherError as exc:
        print(f"[launcher] REFUSED: {exc}", file=sys.stderr)
        return 2
    except Exception as exc:
        print(f"[launcher] ERROR: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1


def main_impl(args):
    timings = load_timings(args.timings)
    repo, cfg_path, cfg_rel, config_sha, commit = verify_checkout(
        args.repo, args.expected_commit, args.config, args.config_sha256, args.expected_profile
    )
    g4_config, trainer, adapter, torch = load_checkout_modules(repo, args.torch_site)
    cfg, cfg_sha_loaded = g4_config.load_config(str(cfg_path))
    check(cfg_sha_loaded == config_sha, "config changed while loading")
    validate_profile_config(g4_config, cfg, args.expected_profile)
    env = _env_with_torch(args.torch_site)

    bridge_dir = canonical_outside_repo(
        repo, args.bridge_dir, "bridge dir",
        create_parent=(args.command == "bridge" or not Path(args.bridge_dir).exists()),
    )
    state_dir_arg = args.state_dir
    if args.command == "bridge":
        state_dir = canonical_outside_repo(
            repo, state_dir_arg or (str(bridge_dir) + ".launcher"), "state dir",
            create_parent=False,
        )
    else:
        check(bool(args.output_dir), "run/preflight/export-only requires --output-dir")
        output_dir = canonical_outside_repo(repo, args.output_dir, "output dir", create_parent=True)
        state_dir = canonical_outside_repo(
            repo, state_dir_arg or (str(output_dir) + ".launcher"), "state dir",
            create_parent=False,
        )
    if args.command == "bridge" and state_dir.exists() and not state_dir.is_dir():
        raise LauncherError("state dir exists and is not a directory")
    if args.command == "export-only":
        check(not (state_dir / "launch_state.json").exists()
              and not (state_dir / "final_manifest.json").exists(),
              "export-only requires a fresh state directory")
    state_dir.mkdir(parents=True, exist_ok=True)
    progress = Progress(state_dir)
    progress.log("start", f"command={args.command} version={VERSION} commit={commit[:12]} "
                          f"profile={cfg['profile']} config_sha={config_sha[:12]}")
    bridge_info = None
    auth_info = None
    schedule = None
    initial_eta = None

    if args.command == "bridge":
        check(bool(args.g2_dir), "bridge requires --g2-dir")
        if bridge_dir.exists():
            bridge_info = verify_bridge_files(
                repo, adapter, trainer, bridge_dir, cfg_path, config_sha, cfg,
                args.bridge_sha256 or None,
            )
            if args.g2_dir:
                g2_info = verify_g2_dir_against_bridge(repo, trainer, args.g2_dir, bridge_info, cfg)
                progress.log("bridge", f"verified existing bridge and G2 hashes ({len(g2_info['files'])} files)")
        else:
            g2_dir = canonical_outside_repo(repo, args.g2_dir, "G2 dir")
            adapter_seconds = run_adapter(repo, args.python, env, cfg_path, g2_dir, bridge_dir, state_dir, progress)
            bridge_info = verify_bridge_files(
                repo, adapter, trainer, bridge_dir, cfg_path, config_sha, cfg,
                args.bridge_sha256 or None,
            )
            g2_info = verify_g2_dir_against_bridge(repo, trainer, g2_dir, bridge_info, cfg)
        bindings = trainer.owner_authorization_bindings(bridge_info["br"])
        num_chunks, num_val_chunks, seq_len, sampler_version = build_sampler_counts(
            g4_config, trainer, bridge_info["br"], cfg
        )
        schedule = simulate_schedule(cfg, num_chunks, num_val_chunks, seq_len, sampler_version)
        initial_eta = eta_from_schedule(schedule, timings)
        atomic_write_json(state_dir / "authorization_bindings.json", {
            "profile": cfg["profile"],
            "config_sha256": config_sha,
            "bridge_receipt_sha256": bridge_info["receipt_sha256"],
            "bindings": bindings,
            "note": "Owner must issue canonical owner authorization externally; launcher never creates it.",
        })
        atomic_write_json(state_dir / "bridge_manifest.json", {
            "bridge_receipt_sha256": bridge_info["receipt_sha256"],
            "files": bridge_info["files"],
            "g2_mode": bridge_info["g2_mode"],
            "identity_sha256": bridge_info["identity_sha256"],
            "sampler_version": sampler_version,
            "schedule": schedule,
            "initial_eta": initial_eta,
        })
        progress.log("eta", f"sampler={sampler_version} real chunks={num_chunks} "
                            f"steps/epoch={schedule['steps_per_epoch']} "
                            f"total_steps={schedule['total_steps']} "
                            f"initial_ETA={initial_eta['remaining_seconds']:.1f}s")
        progress.log("bridge", f"bridge_receipt_sha256={bridge_info['receipt_sha256']}")
        print(json.dumps({
            "status": "bridge_ready",
            "bridge_receipt_sha256": bridge_info["receipt_sha256"],
            "config_sha256": config_sha,
            "identity_sha256": bridge_info["identity_sha256"],
            "authorization_bindings": str(state_dir / "authorization_bindings.json"),
            "schedule": schedule,
            "initial_eta": initial_eta,
            "note": "Issue owner authorization externally for this exact bridge/config, then run the launcher command.",
        }, ensure_ascii=False, indent=2, sort_keys=True))
        progress.close()
        return 0

    # run/preflight
    check(not bridge_dir.exists() or bridge_dir.is_dir(), "bridge dir is not a directory")
    state_manifest_path = state_dir / "launch_state.json"
    existing_state = read_json(state_manifest_path) if state_manifest_path.is_file() else None
    existing_final = read_json(state_dir / "final_manifest.json") if (state_dir / "final_manifest.json").is_file() else None
    output_exists = output_dir.exists() and any(output_dir.iterdir())
    check(not output_dir.exists() or output_dir.is_dir(), "output path exists and is not a directory")
    expected_out = str(output_dir)
    # If bridge is missing, prepare it first and stop for authorization.
    if not bridge_dir.exists():
        check(bool(args.g2_dir), "bridge dir missing and --g2-dir not provided")
        if args.command == "export-only":
            raise LauncherError("export-only requires an existing verified bridge")
        if args.command == "preflight":
            raise LauncherError("bridge missing; run 'bridge' command first")
        g2_dir = canonical_outside_repo(repo, args.g2_dir, "G2 dir")
        adapter_seconds = run_adapter(repo, args.python, env, cfg_path, g2_dir, bridge_dir, state_dir, progress)
        bridge_info = verify_bridge_files(repo, adapter, trainer, bridge_dir, cfg_path, config_sha, cfg,
                                           args.bridge_sha256 or None)
        g2_info = verify_g2_dir_against_bridge(repo, trainer, g2_dir, bridge_info, cfg)
        bindings = trainer.owner_authorization_bindings(bridge_info["br"])
        atomic_write_json(state_dir / "authorization_bindings.json", {
            "profile": cfg["profile"], "config_sha256": config_sha,
            "bridge_receipt_sha256": bridge_info["receipt_sha256"], "bindings": bindings,
            "note": "Owner must issue canonical owner authorization externally; launcher never creates it.",
        })
        progress.log("bridge", f"prepared bridge {bridge_info['receipt_sha256']}; owner authorization required")
        print(json.dumps({
            "status": "authorization_required",
            "bridge_receipt_sha256": bridge_info["receipt_sha256"],
            "authorization_bindings": str(state_dir / "authorization_bindings.json"),
            "note": "Issue owner authorization externally and rerun the same run command with owner SHA pins.",
        }, ensure_ascii=False, indent=2, sort_keys=True))
        progress.close()
        return 3

    bridge_info = verify_bridge_files(repo, adapter, trainer, bridge_dir, cfg_path, config_sha, cfg,
                                       args.bridge_sha256 or None)
    if args.g2_dir:
        verify_g2_dir_against_bridge(repo, trainer, args.g2_dir, bridge_info, cfg)
    check(bool(args.bridge_sha256), "run/preflight requires --bridge-sha256")
    check(bool(args.owner_authorization), "run/preflight requires --owner-authorization")
    check(bool(args.owner_authorization_sha256), "run/preflight requires --owner-authorization-sha256")
    auth_info = verify_owner_authorization(
        repo, trainer, args.owner_authorization, args.owner_authorization_sha256, bridge_info
    )
    if args.bridge_sha256:
        check(bool(HEX64_RE.fullmatch(args.bridge_sha256)), "--bridge-sha256 must be 64-hex")
        check(bridge_info["receipt_sha256"] == args.bridge_sha256, "bridge SHA pin mismatch")
    identity = bridge_info["identity_sha256"]
    num_chunks, num_val_chunks, seq_len, sampler_version = build_sampler_counts(
        g4_config, trainer, bridge_info["br"], cfg
    )
    schedule = simulate_schedule(cfg, num_chunks, num_val_chunks, seq_len, sampler_version)
    initial_eta = eta_from_schedule(schedule, timings)
    progress.log("eta", f"sampler={sampler_version} real chunks={num_chunks} val_chunks={num_val_chunks} "
                        f"steps/epoch={schedule['steps_per_epoch']} total_steps={schedule['total_steps']} "
                        f"ordinary={schedule['ordinary_steps']} qat={schedule['qat_steps']} "
                        f"eval_events={len(schedule['evaluation_event_steps'])} "
                        f"last_saves={len(schedule['last_checkpoint_save_steps'])} "
                        f"initial_ETA={initial_eta['remaining_seconds']:.1f}s")
    pins = {
        "launcher_version": VERSION,
        "checkout_commit": commit,
        "config_relpath": cfg_rel,
        "config_sha256": config_sha,
        "profile": cfg["profile"],
        "bridge_receipt_sha256": bridge_info["receipt_sha256"],
        "owner_authorization_sha256": auth_info["sha256"],
        "identity_sha256": identity,
        "sampler_version": sampler_version,
        "output_dir": expected_out,
    }
    if args.command == "export-only":
        preflight = preflight_system(repo, torch, g4_config, cfg, args, output_dir)
        progress.log("preflight", f"gpu={preflight['gpu_name']} free_vram={preflight['effective_free_vram_mb']}MiB "
                                  f"free_ram={preflight['ram_available_mb']}MiB free_disk={preflight['disk_free_mb_output_drive']}MiB")
        if preflight.get("ram_warning"):
            progress.log("preflight", "WARNING: " + str(preflight["ram_warning"]))
        return run_export_only_remediation(
            args, repo, cfg_path, cfg_rel, config_sha, commit, cfg,
            bridge_dir, bridge_info, auth_info, identity, sampler_version, schedule,
            initial_eta, preflight, output_dir, state_dir, progress, env, trainer, pins,
        )
    if existing_state:
        old_pins = existing_state.get("pins") or {}
        for k in ("checkout_commit", "config_sha256", "bridge_receipt_sha256",
                  "owner_authorization_sha256", "identity_sha256", "sampler_version", "output_dir"):
            check(old_pins.get(k) == pins[k],
                  f"resume pin mismatch for {k}; refusing to mix outputs/checkpoints")
    if output_exists and not existing_state:
        raise LauncherError(
            "output directory already exists without matching launcher state; "
            "refusing to resume foreign files (choose a fresh output dir)"
        )
    if output_exists and existing_state and existing_state.get("pins", {}).get("identity_sha256") != identity:
        raise LauncherError("existing output identity differs; refusing resume")
    # Checkpoint identity validation before deciding resume.
    if existing_final and output_exists:
        final_pins = manifest_pins(existing_final)
        want_pins = {
            "checkout_commit": commit, "config_sha256": config_sha,
            "bridge_receipt_sha256": bridge_info["receipt_sha256"],
            "owner_authorization_sha256": auth_info["sha256"],
            "identity_sha256": identity, "sampler_version": sampler_version,
            "output_dir": expected_out,
        }
        if final_pins == want_pins:
            progress.log("resume", "final manifest already complete; verifying output and parity")
            receipt, _ = verify_output_receipt(output_dir, config_sha, bridge_info, identity, cfg["profile"])
            parity = run_parity(repo, args.python, shutil.which("node") or "node",
                                output_dir, receipt, state_dir, progress)
            progress.log("done", "already complete; verified manifest/parity")
            progress.close()
            return 0
        raise LauncherError("final manifest pins differ from current invocation; refusing")
    if args.command == "preflight":
        pf = None
        if not args.skip_preflight:
            pf = preflight_system(repo, torch, g4_config, cfg, args, output_dir)
        progress.log("preflight", "dry preflight OK"
                     + ("" if pf is None else
                        f" gpu={pf['gpu_name']} free_vram={pf['effective_free_vram_mb']}MiB "
                        f"free_ram={pf['ram_available_mb']}MiB free_disk={pf['disk_free_mb_output_drive']}MiB"))
        print(json.dumps({"status": "preflight_ok", "pins": pins, "schedule": schedule,
                          "initial_eta": initial_eta, "preflight": pf}, ensure_ascii=False, indent=2, sort_keys=True))
        progress.close()
        return 0

    preflight = preflight_system(repo, torch, g4_config, cfg, args, output_dir)
    progress.log("preflight", f"gpu={preflight['gpu_name']} free_vram={preflight['effective_free_vram_mb']}MiB "
                              f"free_ram={preflight['ram_available_mb']}MiB free_disk={preflight['disk_free_mb_output_drive']}MiB")
    if preflight.get("ram_warning"):
        progress.log("preflight", "WARNING: " + str(preflight["ram_warning"]))
    state = {
        "status": "in_progress",
        "updated_utc": utc_now(),
        "pins": pins,
        "bridge_receipt_sha256": bridge_info["receipt_sha256"],
        "identity_sha256": identity,
        "sampler_version": sampler_version,
        "schedule": schedule,
        "initial_eta": initial_eta,
        "preflight": preflight,
        "attempts": int((existing_state or {}).get("attempts", 0)) + 1,
    }
    atomic_write_json(state_manifest_path, state)
    ctx = {
        "commit": commit, "config_rel": cfg_rel, "config_sha256": config_sha,
        "cfg": cfg, "bridge": bridge_info, "auth": auth_info, "identity": identity,
        "schedule": schedule, "initial_eta": initial_eta, "preflight": preflight,
        "progress": progress, "sampler_version": sampler_version,
    }
    resume_used = False
    reset_before_first_ckpt = False
    receipt = None
    parity = None
    trainer_run = None
    if output_dir.exists():
        out_receipt_path = output_dir / "training_receipt.json"
        if out_receipt_path.is_file():
            try:
                receipt, _ = verify_output_receipt(
                    output_dir, config_sha, bridge_info, identity, cfg["profile"]
                )
                progress.log("resume", "existing complete training_receipt verified; skipping training")
            except LauncherError:
                receipt = None
        if receipt is None:
            if not any(output_dir.iterdir()):
                # Empty directory created by a crashed launcher/trainer before any file.
                output_dir.rmdir()
                progress.log("resume", "removed empty output dir left before training started")
            else:
                ck_dir = output_dir / "checkpoints"
                last_p = ck_dir / "last_clean_v2.pt"
                best_p = ck_dir / "best_clean_v2.pt"
                if last_p.is_file():
                    validate_existing_checkpoint(trainer, last_p, bridge_info["br"], identity)
                    progress.log("resume", "validated matching last_clean_v2.pt identity; resuming")
                    resume_used = True
                elif best_p.is_file():
                    raise LauncherError(
                        "output has best_clean_v2.pt but no last_clean_v2.pt; resume needs last checkpoint; refusing"
                    )
                else:
                    files = [p for p in output_dir.rglob("*") if p.is_file()]
                    if files:
                        raise LauncherError(
                            "existing output has files but no matching checkpoint/launcher completion; refusing"
                        )
                    # Only empty directories exist from a crash before first checkpoint.
                    shutil.rmtree(output_dir)
                    progress.log("resume", "removed empty partial output tree before first checkpoint")
                    reset_before_first_ckpt = True
    if receipt is None:
        ckpts = output_dir / "checkpoints" if output_dir.exists() else None
        if resume_used:
            check((output_dir / "checkpoints" / "last_clean_v2.pt").is_file(),
                  "resume selected but last checkpoint disappeared")
        trainer_py = repo / "research" / "training" / "train_clean_v2.py"
        cmd = [
            args.python, "-B", str(trainer_py),
            "--bridge-dir", str(bridge_dir),
            "--output-dir", str(output_dir),
            "--config", str(cfg_path),
            "--device", "cuda",
            "--owner-authorization", str(auth_info["path"]),
            "--owner-authorization-sha256", str(auth_info["sha256"]),
        ]
        if resume_used:
            cmd.append("--resume")
        # If previous state exists but output vanished, start fresh without resume.
        trainer_run = run_trainer_subprocess(
            cmd, repo, env, state_dir, progress, schedule, timings, output_dir
        )
        if trainer_run["returncode"] != 0:
            state["status"] = "interrupted_or_failed"
            state["updated_utc"] = utc_now()
            atomic_write_json(state_manifest_path, state)
            tail = trainer_run["stderr_tail"] or _last_nonempty_line(state_dir / "trainer_stderr.log")
            msg = "trainer failed"
            if output_dir.exists() and (output_dir / "checkpoints").exists():
                msg += "; rerun the same command to resume from matching checkpoint"
            raise LauncherError(msg + (": " + " | ".join(t[:240] for t in tail) if tail else ""))
        receipt, _ = verify_output_receipt(
            output_dir, config_sha, bridge_info, identity, cfg["profile"]
        )
        progress.log("train", f"trainer completed via {'resume' if resume_used else 'fresh'} path")
    node = shutil.which("node") or "node"
    parity = run_parity(repo, args.python, node, output_dir, receipt, state_dir, progress)
    ctx["checkpoints"] = read_checkpoint_identity_files(output_dir, trainer, bridge_info["br"], identity)
    ctx["timings"] = {
        "receipt_metrics": receipt.get("training_metrics", {}),
        "launcher_initial_eta": initial_eta,
        "launcher_schedule": schedule,
    }
    attempts = int((existing_state or {}).get("attempts", 0)) + 1
    final = write_final_manifest(output_dir, state_dir, ctx, receipt, parity, attempts)
    state["status"] = "complete"
    state["updated_utc"] = utc_now()
    state["final_manifest_sha256"] = sha256_file(state_dir / "final_manifest.json")
    atomic_write_json(state_manifest_path, state)
    progress.log("done", f"output={output_dir} final_manifest={state_dir / 'final_manifest.json'}")
    print(json.dumps({
        "status": "launcher_complete",
        "profile": cfg["profile"],
        "output_dir": str(output_dir),
        "sampler_version": sampler_version,
        "identity_sha256": identity,
        "model_sha256": receipt["model_output"]["sha256"],
        "manifest_sha256": sha256_file(state_dir / "final_manifest.json"),
        "parity": {
            "status": parity["status"],
            "quantized_python_vs_js": parity["quantized_python_vs_js"],
            "fp32_to_quantized_fidelity": parity["fp32_to_quantized_fidelity"],
        },
        "output": str(output_dir),
    }, ensure_ascii=False, indent=2, sort_keys=True))
    progress.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
