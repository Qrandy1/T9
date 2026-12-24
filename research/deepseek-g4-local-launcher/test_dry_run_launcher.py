#!/usr/bin/env python3
"""Synthetic dry-run test for the local G4 launcher (lightweight, isolated).

Builds a temporary clean Git checkout containing the current G4 trainer/adapter
plus a small synthetic fixture profile named
mixed_pilot_balanced_gtx1650_fp32 (tiny 512+512 vocab caps, 12 steps, B256,
amp=false, EMA/QAT), invents a small G2 dataset, issues a synthetic test-only
owner authorization in the temp dir, and exercises:

  bridge -> ETA(schedule) -> negative pin/foreign/disk/GPU checks ->
  train -> interrupt after first periodic checkpoint -> same-command resume ->
  export + JS parity -> final hash manifest -> idempotent rerun.

No real corpus, no old weights, no Savant files are modified; all outputs are
outside the Git checkout and removed at the end unless --keep-temp is set.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import random
import re
import shutil
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
RESULTS_DIR = HERE / "measurements"
LAUNCHER = HERE / "g4_local_launcher.py"
RU_RE = re.compile(r"^[а-я]+(?:-[а-я]+)*$")
EN_RE = re.compile(r"^[a-z]+(?:[-'][a-z]+)*$")


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def sha256_file(p):
    h = hashlib.sha256()
    with Path(p).open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def canonical_bytes(obj):
    return (json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                       allow_nan=False) + "\n").encode("utf-8")


def make_words(lang, count, rng, existing=None):
    existing = set(existing or ())
    regex = RU_RE if lang == "ru" else EN_RE
    maker = _ru_word if lang == "ru" else _en_word
    out, seen = [], set(existing)
    for _ in range(count * 1000):
        if len(out) >= count:
            break
        w = maker(rng)
        if 5 <= len(w) <= 20 and regex.fullmatch(w) and w not in seen:
            seen.add(w)
            out.append(w)
    if len(out) != count:
        raise RuntimeError("cannot generate fixture words")
    return out


def _ru_word(rng):
    onset = list("бвгджзклмнпрстфхцчшщ")
    cluster = ["бр", "вл", "гр", "др", "кл", "кр", "пл", "пр", "сн", "ст", "тр", "фр"]
    vowel = list("аеиоуыэюя")
    parts = []
    for _ in range(rng.choice((2, 3))):
        o = rng.choice(cluster) if rng.random() < 0.3 else rng.choice(onset)
        s = o + rng.choice(vowel)
        if rng.random() < 0.3:
            s += rng.choice("нрклст")
        parts.append(s)
    w = "".join(parts)
    if rng.random() < 0.02:
        w = rng.choice(onset) + rng.choice(vowel) + "-" + rng.choice(onset) + rng.choice(vowel) + "ка"
    return w


def _en_word(rng):
    onset = list("bcdfghjklmnpqrstvwxz") + ["br", "cl", "dr", "fl", "gr", "kl", "pl", "pr", "st", "tr"]
    vowel = ["a", "e", "i", "o", "u", "ai", "ea", "io", "ou"]
    coda = ["", "", "n", "r", "l", "s", "t", "m", "nd", "st"]
    parts = []
    for _ in range(rng.choice((2, 3))):
        parts.append(rng.choice(onset) + rng.choice(vowel) + rng.choice(coda))
    w = "".join(parts)
    if rng.random() < 0.025:
        w = rng.choice(onset) + rng.choice(vowel) + rng.choice(("-", "'")) + rng.choice(onset) + rng.choice(vowel) + "n"
    return w


def make_rows(pool, lang, split, start_idx, rng, source_id, revision):
    rows = []
    i = 0
    row_no = start_idx
    while i < len(pool):
        rem = len(pool) - i
        n = rem if rem <= 56 else rng.randint(28, 48)
        toks = pool[i:i + n]
        i += n
        if len(toks) < 6:
            if rows:
                rows[-1]["tokens"].extend(toks)
                rows[-1]["token_runs"][-1].extend(toks)
                continue
        runs, p = [], 0
        while p < len(toks):
            rem_t = len(toks) - p
            if rem_t <= 14:
                rlen = rem_t
            else:
                rlen = rng.randint(6, 14)
                if rem_t - rlen < 6:
                    rlen = rem_t - 6
            runs.append(toks[p:p + rlen])
            p += rlen
        flat = [t for run in runs for t in run]
        doc_id = f"drydoc-{split}-{row_no:06d}"
        rows.append({
            "source_id": source_id,
            "revision": revision,
            "doc_id": doc_id,
            "declared_family_id": f"drydecl-{split}-{row_no // 6:06d}",
            "family_id": f"dryfam-{split}-{row_no // 4:06d}",
            "lang": lang,
            "source_sha256": sha256_bytes(f"{source_id}:{doc_id}".encode("utf-8")),
            "tokens": flat,
            "token_runs": runs,
            "split": split,
        })
        row_no += 1
    return rows


def counts(rows):
    ru = en = 0
    for row in rows:
        for t in row["tokens"]:
            if RU_RE.fullmatch(t):
                ru += 1
            elif EN_RE.fullmatch(t):
                en += 1
            else:
                raise AssertionError("invalid fixture token")
    return {
        "records": len(rows),
        "groups": len({r["family_id"] for r in rows}),
        "lexical_tokens": {"ru": ru, "en": en, "total": ru + en},
    }


def make_small_g2(output_dir, seed=20261224):
    import numpy as np

    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=False)
    py_rng = random.Random(seed)
    np_rng = np.random.default_rng(seed + 1)
    ru_vocab = make_words("ru", 512, py_rng)
    en_vocab = make_words("en", 512, py_rng)
    ru_oov = make_words("ru", 8, py_rng, existing=set(ru_vocab) | set(en_vocab))
    en_oov = make_words("en", 8, py_rng, existing=set(ru_vocab) | set(en_vocab) | set(ru_oov))

    def pool(vocab, target, oov=None):
        ranks = np.arange(1, len(vocab) + 1, dtype=np.float64)
        w = 1.0 / np.power(ranks, 1.05)
        w /= w.sum()
        sample = np_rng.choice(np.asarray(vocab, dtype=object), size=target - len(vocab), p=w).tolist()
        p = list(vocab) + sample
        if oov:
            idxs = np_rng.choice(len(p), size=len(oov), replace=False).tolist()
            for idx, w in zip(idxs, oov):
                p[idx] = w
        np_rng.shuffle(p)
        return p

    source_id = "dryrun-synthetic-source-v1"
    revision = sha256_bytes(b"dryrun-synthetic-source-revision-v1")
    train_rows = (
        make_rows(pool(ru_vocab, 50000), "ru", "train", 0, py_rng, source_id, revision)
        + make_rows(pool(en_vocab, 50000), "en", "train", 1_000_000, py_rng, source_id, revision)
    )
    val_rows = (
        make_rows(pool(ru_vocab, 10000, ru_oov), "ru", "validation", 2_000_000, py_rng, source_id, revision)
        + make_rows(pool(en_vocab, 10000, en_oov), "en", "validation", 3_000_000, py_rng, source_id, revision)
    )
    py_rng.shuffle(train_rows)
    py_rng.shuffle(val_rows)
    tc, vc = counts(train_rows), counts(val_rows)
    assert not ({r["family_id"] for r in train_rows} & {r["family_id"] for r in val_rows})
    assert not ({r["declared_family_id"] for r in train_rows} & {r["declared_family_id"] for r in val_rows})
    assert not ({(r["source_id"], r["doc_id"]) for r in train_rows}
                & {(r["source_id"], r["doc_id"]) for r in val_rows})

    def write_split(path, rows):
        h = hashlib.sha256()
        n = 0
        with path.open("xb") as f:
            for row in rows:
                raw = canonical_bytes(row)
                f.write(raw)
                h.update(raw)
                n += len(raw)
            f.flush()
        return h.hexdigest(), n

    tsha, tbytes = write_split(out / "train.jsonl", train_rows)
    vsha, vbytes = write_split(out / "validation.jsonl", val_rows)
    scope = sha256_bytes(b"dryrun-scope-v1")
    src = {"source_id": source_id, "revision": revision, "train": tc, "validation": vc}
    receipt = {
        "schema_version": 1,
        "stage": "G2",
        "mode": "real-unpc-large-pilot",
        "intake_sha256": sha256_bytes(b"dryrun-intake-v1"),
        "intake_receipt_sha256": sha256_bytes(b"dryrun-intake-receipt-v1"),
        "manifest_sha256": sha256_bytes(b"dryrun-manifest-v1"),
        "scope_sha256": scope,
        "train_sha256": tsha,
        "validation_sha256": vsha,
        "train_bytes": tbytes,
        "validation_bytes": vbytes,
        "counts": {"train": tc, "validation": vc},
        "sources": [src],
        "config": {"max_train_lexical_tokens_per_language": 5_000_000, "blocked_5grams": []},
        "policy": {
            "version": "g2-native-large-domain-v1",
            "real_product_decontamination": False,
            "boundary": "token_runs_preserve_gap",
        },
        "dedup_work": {"mode": "dryrun-synthetic-fixture"},
        "pilot_admission_sha256": scope,
        "domain_train_lexical_tokens": {
            "synthetic": {
                "ru": tc["lexical_tokens"]["ru"],
                "en": tc["lexical_tokens"]["en"],
                "total": tc["lexical_tokens"]["total"],
            }
        },
    }
    (out / "process_receipt.json").write_bytes(canonical_bytes(receipt))
    return {"train": tc, "validation": vc}


def fixture_config():
    # Deliberately tiny, fast, synthetic dry-run fixture with the agreed profile
    # name/shape (B256, FP32, EMA 0.999, QAT, K_GLOBAL 2048) and small vocab/steps.
    return {
        "schema_version": 1,
        "profile": "mixed_pilot_balanced_gtx1650_fp32",
        "description": "DRY-RUN SYNTHETIC FIXTURE ONLY (not the production agreed config; tiny vocab caps and 12 steps).",
        "adapter": {
            "allowed_g2_modes": ["real-unpc-large-pilot"],
            "allowed_g2_policy_versions": ["g2-native-large-domain-v1"],
            "train_token_target_per_language": None,
            "train_token_hard_cap_per_language": None,
            "vocab_caps": {"ru": 512, "en": 512},
            "require_dev_clean": True,
            "forbid_closed_sets": True,
            "max_g2_receipt_bytes": 16777216,
        },
        "architecture": {
            "format": "T9NL", "format_version": 1, "dim": 128, "ffn_dim": 512,
            "num_layers": 4, "num_heads": 4, "topic_hidden_dim": 128,
            "max_attn_window": 9, "seq_len": 32, "rope_base": 1000.0,
            "special_tokens": ["<pad>", "<unk>", "<bos>", "<comma>", "<num>"],
            "ru_vocab_cap": 512, "en_vocab_cap": 512,
        },
        "training": {
            "epochs": 1, "batch_size": 256, "amp": False, "grad_accum_steps": 1,
            "lr": 0.003, "weight_decay": 0.015, "ema_decay": 0.999,
            "k_global": 2048, "warmup_fraction": 0.0, "warmup_steps_min": 0,
            "qat_start_fraction": 0.5, "grad_clip_norm": 1.5,
            "eval_every_steps": 4, "save_every_steps": 1,
            "eval_validation_max_steps": 1, "topic_keep_prob": 0.55,
            "topic_mode": "causal_left", "seed": 42, "max_steps": 12,
        },
    }


def copy_repo(tmp):
    repo = tmp / "repo"
    repo.mkdir()
    ignore = shutil.ignore_patterns("__pycache__", "*.pyc")
    shutil.copytree(REPO / "research" / "training", repo / "research" / "training", ignore=ignore)
    shutil.copytree(REPO / "research" / "clean-corpus-native",
                    repo / "research" / "clean-corpus-native", ignore=ignore)
    for rel in (
        "scripts/train_neural_lm.py", "scripts/benchmark_ksr.js", "scripts/benchmark_predict.js",
        "scripts/holdout/ksr.json", "scripts/holdout/predict.json",
        "engine.js", "languages.js", "settings.js",
    ):
        src = REPO / rel
        if not src.is_file():
            raise RuntimeError(f"missing repo file for dry-run fixture: {rel}")
        dst = repo / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
    cfg_rel = "research/training/configs/mixed_pilot_balanced_gtx1650_fp32.json"
    cfg_path = repo / cfg_rel
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    cfg_path.write_text(json.dumps(fixture_config(), ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8")
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "config", "core.autocrlf", "false"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.email", "dryrun@example.invalid"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.name", "dryrun-fixture"], cwd=repo, check=True)
    subprocess.run(["git", "add", "-A"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "commit", "-q", "-m", "synthetic dry-run fixture (not production)"],
                   cwd=repo, check=True, capture_output=True)
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=repo, capture_output=True,
                            text=True, check=True).stdout.strip()
    cfg_sha = sha256_file(cfg_path)
    return repo, cfg_rel, cfg_sha, commit


def run_cmd(cmd, timeout=None):
    t0 = time.perf_counter()
    cp = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8",
                        errors="replace", timeout=timeout)
    return {
        "cmd": [str(c) for c in cmd],
        "returncode": cp.returncode,
        "seconds": round(time.perf_counter() - t0, 3),
        "stdout": cp.stdout,
        "stderr": cp.stderr,
    }


def parse_last_json(stdout, require_status=True):
    dec = json.JSONDecoder()
    found = None
    for i, ch in enumerate(stdout):
        if ch == "{":
            try:
                obj, end = dec.raw_decode(stdout[i:])
            except Exception:
                continue
            if isinstance(obj, dict) and (not require_status or "status" in obj):
                found = obj
    if found is None:
        raise ValueError("no JSON status object in stdout")
    return found


def write_owner_auth(path, bindings, mutate=None):
    auth = {
        "schema_version": 1,
        "authorization_kind": "owner-model-training-authorization",
        "decision": "owner-approved-clean-neural-v2-training",
        "scope": ["model_training"],
        "model_training_allowed": True,
        "production_replacement_allowed": False,
        "distribution_allowed": False,
        "dataset_distribution_allowed": False,
        "weights_distribution_allowed": False,
        "approved_at_utc": "2026-12-24T23:00:00Z",
        **bindings,
    }
    if mutate:
        auth.update(mutate)
    raw = canonical_bytes(auth)
    Path(path).write_bytes(raw)
    return sha256_bytes(raw)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--torch-site", default=os.environ.get(
        "T9_TORCH_SITE", r"C:\Users\Aynar\AppData\Local\Temp\opencode\t9_torch_cu130"))
    ap.add_argument("--keep-temp", action="store_true")
    ap.add_argument("--results-out", default=str(RESULTS_DIR / "dry_run_results.json"))
    ap.add_argument("--vram-mb", type=float, default=1200.0,
                    help="threshold for the tiny synthetic fixture (real launcher default is 2000 MB)")
    ap.add_argument("--ram-mb", type=float, default=512.0,
                    help="threshold for the tiny synthetic fixture (real launcher default is 4096 MB)")
    args = ap.parse_args(argv)
    if not Path(args.torch_site).is_dir():
        raise SystemExit(f"CUDA torch site not found: {args.torch_site} (pass --torch-site)")
    base = Path(tempfile.gettempdir()) / "opencode"
    if not base.is_dir():
        base = Path(tempfile.gettempdir())
    tmp = Path(tempfile.mkdtemp(prefix="t9-g4-launcher-dryrun-", dir=str(base)))
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    results = {
        "schema": "t9.g4-local-launcher-dryrun.v1",
        "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "synthetic_only": True,
        "real_corpus_used": False,
        "quality_claim": False,
        "fixture": {
            "note": "tiny synthetic fixture checkout/profile (512+512 vocab, 12 steps, B256 fp32) named like the agreed profile for launcher dry-run only; not production config",
            "temp_root": str(tmp),
        },
        "checks": {},
        "negative_checks": {},
    }
    success = False
    try:
        repo, cfg_rel, cfg_sha, commit = copy_repo(tmp)
        g2_dir = tmp / "g2"
        g2_summary = make_small_g2(g2_dir)
        results["fixture"].update({
            "repo_commit": commit, "config_rel": cfg_rel, "config_sha256": cfg_sha,
            "g2": g2_summary,
        })
        python = sys.executable
        node = shutil.which("node") or "node"
        bridge_dir = tmp / "bridge"
        bridge_state = tmp / "bridge_state"
        common = [
            python, "-B", str(LAUNCHER), "--repo", str(repo),
            "--expected-commit", commit, "--config", cfg_rel,
            "--config-sha256", cfg_sha, "--torch-site", args.torch_site,
            "--python", python, "--bridge-dir", str(bridge_dir),
        ]
        # 1. Bridge preparation command.
        r = run_cmd(common + ["bridge", "--g2-dir", str(g2_dir),
                              "--state-dir", str(bridge_state)])
        results["bridge_cmd"] = {k: r[k] for k in ("returncode", "seconds", "stderr")}
        if r["returncode"] != 0:
            raise RuntimeError(f"bridge command failed: {r['stderr']}\n{r['stdout']}")
        bridge_stdout = parse_last_json(r["stdout"])
        bridge_sha = bridge_stdout["bridge_receipt_sha256"]
        results["bridge"] = {
            "status": bridge_stdout["status"],
            "bridge_receipt_sha256": bridge_sha,
            "identity_sha256": bridge_stdout["identity_sha256"],
            "schedule": bridge_stdout["schedule"],
            "initial_eta": bridge_stdout["initial_eta"],
            "files": sorted(p.name for p in bridge_dir.iterdir()),
        }
        results["checks"]["bridge_prepared_cleanly"] = bool(
            bridge_stdout["status"] == "bridge_ready"
            and sorted(p.name for p in bridge_dir.iterdir()) ==
            ["bridge_receipt.json", "train.npz", "validation.npz", "vocab.json"]
            and (bridge_state / "authorization_bindings.json").is_file()
            and not (tmp / "train_out").exists()
        )
        bindings_doc = json.loads((bridge_state / "authorization_bindings.json").read_text(encoding="utf-8"))
        bindings = bindings_doc["bindings"]
        auth_path = tmp / "owner_auth_dryrun.json"
        auth_sha = write_owner_auth(auth_path, bindings)
        results["fixture"]["synthetic_test_owner_authorization_sha256"] = auth_sha
        results["fixture"]["synthetic_test_owner_authorization_note"] = (
            "canonical test-only authorization generated in temp for synthetic inputs; not a real permission"
        )
        tampered_auth = tmp / "owner_auth_tampered.json"
        tampered_sha = write_owner_auth(tampered_auth, bindings,
                                        mutate={"scope": ["model_training", "distribution"]})

        def base_run_cmd(output_dir, state_dir, auth=auth_path, auth_pin=auth_sha,
                         bridge_pin=bridge_sha, extra=None, command="preflight"):
            cmd = list(common) + [
                "--bridge-sha256", bridge_pin,
                "--owner-authorization", str(auth),
                "--owner-authorization-sha256", auth_pin,
                "--output-dir", str(output_dir), "--state-dir", str(state_dir),
                "--min-free-vram-mb", str(args.vram_mb),
                "--min-free-ram-mb", str(args.ram_mb),
                command,
            ]
            if extra:
                cmd += extra
            return cmd

        # 2. Negative pin/permission/preflight checks (must be fast, no output created).
        neg = results["negative_checks"]
        out_n = tmp / "out_wrong_auth_pin"
        r = run_cmd(base_run_cmd(out_n, tmp / "state_wrong_auth_pin", auth_pin="a" * 64))
        neg["wrong_auth_sha"] = {"returncode": r["returncode"],
                                 "refused": r["returncode"] == 2 and "owner authorization SHA-256 does not match" in r["stderr"],
                                 "output_absent": not out_n.exists()}
        out_n = tmp / "out_tampered_auth"
        r = run_cmd(base_run_cmd(out_n, tmp / "state_tampered_auth",
                                 auth=tampered_auth, auth_pin=tampered_sha))
        neg["tampered_auth_scope"] = {"returncode": r["returncode"],
                                      "refused": r["returncode"] == 2 and "owner authorization refused" in r["stderr"],
                                      "output_absent": not out_n.exists()}
        out_n = tmp / "out_wrong_bridge_pin"
        r = run_cmd(base_run_cmd(out_n, tmp / "state_wrong_bridge_pin", bridge_pin="f" * 64))
        neg["wrong_bridge_sha"] = {"returncode": r["returncode"],
                                   "refused": r["returncode"] == 2 and "bridge receipt SHA-256 mismatch" in r["stderr"],
                                   "output_absent": not out_n.exists()}
        out_n = tmp / "out_wrong_config_pin"
        cmd = [python, "-B", str(LAUNCHER), "--repo", str(repo), "--expected-commit", commit,
               "--config", cfg_rel, "--config-sha256", "e" * 64, "--torch-site", args.torch_site,
               "--python", python, "--bridge-dir", str(bridge_dir), "preflight",
               "--bridge-sha256", bridge_sha, "--owner-authorization", str(auth_path),
               "--owner-authorization-sha256", auth_sha, "--output-dir", str(out_n),
               "--min-free-vram-mb", str(args.vram_mb),
               "--min-free-ram-mb", str(args.ram_mb)]
        r = run_cmd(cmd)
        neg["wrong_config_sha"] = {"returncode": r["returncode"],
                                   "refused": r["returncode"] == 2 and "config SHA-256 mismatch" in r["stderr"],
                                   "output_absent": not out_n.exists()}
        out_n = tmp / "out_low_disk"
        r = run_cmd(base_run_cmd(out_n, tmp / "state_low_disk", extra=["--min-free-disk-mb", "999999999999"]))
        neg["insufficient_disk"] = {"returncode": r["returncode"],
                                    "refused": r["returncode"] == 2 and "insufficient free disk" in r["stderr"],
                                    "output_absent": not out_n.exists()}
        out_n = tmp / "out_wrong_gpu"
        r = run_cmd(base_run_cmd(out_n, tmp / "state_wrong_gpu", extra=["--require-gpu-substring", "NO_SUCH_GPU"]))
        neg["wrong_gpu_substring"] = {"returncode": r["returncode"],
                                      "refused": r["returncode"] == 2 and "GPU mismatch" in r["stderr"],
                                      "output_absent": not out_n.exists()}
        foreign = tmp / "foreign_output"
        foreign.mkdir()
        (foreign / "keep.txt").write_text("do not delete or adopt\n", encoding="utf-8")
        r = run_cmd(base_run_cmd(foreign, tmp / "state_foreign"))
        neg["foreign_output_refused"] = {
            "returncode": r["returncode"],
            "refused": r["returncode"] == 2 and "without matching launcher state" in r["stderr"],
            "foreign_file_intact": (foreign / "keep.txt").read_text(encoding="utf-8") == "do not delete or adopt\n",
        }
        results["checks"]["negative_gates_all_refused"] = all(
            all(v for k, v in item.items() if k in ("refused", "output_absent", "foreign_file_intact"))
            for item in neg.values()
        )

        # 3. Real training run, interrupt after first periodic checkpoint, resume.
        out_dir = tmp / "train_out"
        state_dir = tmp / "train_state"
        run_cmdline = base_run_cmd(out_dir, state_dir, command="run")
        stdout_path = tmp / "run1.stdout"
        stderr_path = tmp / "run1.stderr"
        t0 = time.perf_counter()
        stdout_f = stdout_path.open("w", encoding="utf-8")
        stderr_f = stderr_path.open("w", encoding="utf-8")
        proc = subprocess.Popen(run_cmdline, stdout=stdout_f, stderr=stderr_f)
        ckpt = out_dir / "checkpoints" / "last_clean_v2.pt"
        killed = False
        deadline = time.perf_counter() + 90.0
        while time.perf_counter() < deadline:
            if proc.poll() is not None:
                break
            if ckpt.is_file() and ckpt.stat().st_size > 0:
                if os.name == "nt":
                    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                                   capture_output=True, text=True)
                else:
                    proc.terminate()
                killed = True
                break
            time.sleep(0.005)
        try:
            rc1 = proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
            rc1 = proc.wait(timeout=30)
        stdout_f.close()
        stderr_f.close()
        results["run1_interrupt"] = {
            "killed_after_checkpoint": killed,
            "returncode": rc1,
            "seconds_to_checkpoint": round(time.perf_counter() - t0, 3),
            "checkpoint_exists": ckpt.is_file(),
            "checkpoint_bytes": ckpt.stat().st_size if ckpt.is_file() else None,
            "state_exists": (state_dir / "launch_state.json").is_file(),
            "stdout_tail": stdout_path.read_text(encoding="utf-8", errors="replace").splitlines()[-5:],
            "stderr_tail": stderr_path.read_text(encoding="utf-8", errors="replace").splitlines()[-5:],
        }
        results["checks"]["interrupted_after_checkpoint"] = bool(killed and ckpt.is_file())
        if not killed:
            raise RuntimeError("dry-run could not interrupt before completion (checkpoint race)")

        # 4. Same command again -> auto-resume from matching checkpoint.
        r2 = run_cmd(run_cmdline, timeout=240)
        results["run2_resume"] = {
            "returncode": r2["returncode"], "seconds": r2["seconds"],
            "stderr_tail": r2["stderr"].splitlines()[-5:],
        }
        results["checks"]["same_command_resume_completed"] = bool(r2["returncode"] == 0)
        progress_text = (state_dir / "progress.log").read_text(encoding="utf-8", errors="replace")
        results["checks"]["resume_used_checkpoint"] = bool("validated matching last_clean_v2.pt identity" in progress_text)
        results["checks"]["no_foreign_resume_or_ack"] = bool("REFUSED" not in r2["stderr"])

        # 5. Verify final manifest and hashes.
        final_path = state_dir / "final_manifest.json"
        manifest_out = out_dir / "local_launch_manifest.json"
        final_manifest = json.loads(final_path.read_text(encoding="utf-8"))
        receipt = json.loads((out_dir / "training_receipt.json").read_text(encoding="utf-8"))
        parity = json.loads((state_dir / "parity_result.json").read_text(encoding="utf-8"))
        model_path = out_dir / "neural_lm.bin.gz"
        probe_path = out_dir / "parity_probe.json"
        manifest_model_path = out_dir / "neural_lm.bin.gz.manifest.json"
        results["final"] = {
            "status": final_manifest["status"],
            "profile": final_manifest["exact_checks"]["profile"],
            "identity_sha256": final_manifest["exact_checks"]["identity_sha256"],
            "model_sha256": receipt["model_output"]["sha256"],
            "model_bytes": receipt["model_output"]["bytes"],
            "parity_max_abs_diff": parity["max_abs_diff"],
            "parity_status": parity["status"],
            "output_manifest_matches_state": final_path.read_bytes() == manifest_out.read_bytes(),
            "training_receipt_sha256": final_manifest["training_receipt"]["sha256"],
            "checkpoints": final_manifest["checkpoints"],
            "schedule": final_manifest["schedule"],
            "initial_eta": final_manifest["initial_eta"],
            "training_metrics_summary": {
                k: receipt["training_metrics"].get(k)
                for k in ("steps_measured", "global_step", "first_step_seconds",
                          "mean_step_seconds", "total_training_seconds",
                          "cuda_max_memory_allocated_bytes", "peak_rss_bytes",
                          "amp_enabled", "precision")
            },
            "timing_breakdown": receipt["training_metrics"].get("timing_breakdown_seconds"),
            "throughput": receipt["training_metrics"].get("throughput"),
        }
        results["checks"]["final_manifest_complete"] = bool(
            final_manifest["status"] == "launcher_complete"
            and final_path.read_bytes() == manifest_out.read_bytes()
            and manifest_out.is_file()
            and receipt["status"] == "training-export-complete"
            and receipt["profile"] == "mixed_pilot_balanced_gtx1650_fp32"
            and receipt["training_config"].get("amp") is False
            and receipt["environment"].get("amp_enabled") is False
            and receipt["environment"].get("precision") == "fp32"
            and parity["status"] == "t9nl-js-parity-ok"
            and parity["model_sha256"] == receipt["model_output"]["sha256"] == sha256_file(model_path)
            and sha256_file(probe_path) == receipt["model_output"]["parity_sha256"]
            and sha256_file(manifest_model_path) == receipt["model_output"]["manifest_sha256"]
            and final_manifest["training_receipt"]["sha256"] == sha256_file(out_dir / "training_receipt.json")
        )
        results["checks"]["checkpoints_manifest_hashes_match"] = bool(
            final_manifest["checkpoints"]
            and all(sha256_file(out_dir / "checkpoints" / name) == meta["sha256"]
                    and (out_dir / "checkpoints" / name).stat().st_size == meta["bytes"]
                    for name, meta in final_manifest["checkpoints"].items())
        )
        results["checks"]["schedule_eta_real_chunks"] = bool(
            final_manifest["schedule"]["num_train_chunks"] > 0
            and final_manifest["schedule"]["steps_per_epoch"] >= 12
            and final_manifest["initial_eta"]["remaining_seconds"] > 0
            and final_manifest["schedule"]["validation_batches_per_event"] >= 1
        )
        results["checks"]["progress_log_short_and_complete"] = bool(
            (state_dir / "progress.log").is_file()
            and "[step]" in progress_text and "[val]" in progress_text
            and "[checkpoint]" in progress_text and "[parity]" in progress_text
        )

        # 6. Idempotent same command after completion.
        receipt_mtime = (out_dir / "training_receipt.json").stat().st_mtime_ns
        model_sha_before = sha256_file(model_path)
        r3 = run_cmd(run_cmdline, timeout=120)
        progress_after = (state_dir / "progress.log").read_text(encoding="utf-8", errors="replace")
        results["run3_idempotent"] = {
            "returncode": r3["returncode"], "seconds": r3["seconds"],
            "stderr_tail": r3["stderr"].splitlines()[-5:],
        }
        results["checks"]["idempotent_rerun_verified_complete"] = bool(
            r3["returncode"] == 0
            and "final manifest already complete" in progress_after
            and sha256_file(model_path) == model_sha_before
            and (out_dir / "training_receipt.json").stat().st_mtime_ns == receipt_mtime
        )

        # Copy concise evidence files.
        measurements = RESULTS_DIR
        measurements.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(state_dir / "progress.log", measurements / "dry_run_progress.txt")
        shutil.copyfile(final_path, measurements / "dry_run_final_manifest.json")
        shutil.copyfile(state_dir / "parity_result.json", measurements / "dry_run_parity_result.json")
        results["evidence_files"] = [
            "dry_run_results.json", "dry_run_progress.txt",
            "dry_run_final_manifest.json", "dry_run_parity_result.json",
        ]
        results["fixture"]["repo_commit"] = commit
        results["fixture"]["config_sha256"] = cfg_sha
        results["all_checks_pass"] = bool(all(results["checks"].values())
                                          and results["checks"]["negative_gates_all_refused"])
        results["temp_cleaned"] = not args.keep_temp
        success = results["all_checks_pass"]
        out_path = Path(args.results_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(results, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                            encoding="utf-8")
        print(json.dumps({
            "status": "dry-run-pass" if success else "dry-run-fail",
            "checks": results["checks"],
            "negative_checks": results["negative_checks"],
            "run1_interrupt": results["run1_interrupt"],
            "run2_resume": results["run2_resume"],
            "final_summary": {
                "model_sha256": results["final"]["model_sha256"],
                "parity_max_abs_diff": results["final"]["parity_max_abs_diff"],
                "steps": results["final"]["training_metrics_summary"]["steps_measured"],
            },
            "results_path": str(out_path),
            "temp_cleaned": results["temp_cleaned"],
        }, ensure_ascii=False, indent=2, sort_keys=True))
        return 0 if success else 1
    finally:
        if success and not args.keep_temp:
            shutil.rmtree(tmp, ignore_errors=True)
        else:
            print(f"[dry-run] temp root retained: {tmp}", file=sys.stderr)


if __name__ == "__main__":
    raise SystemExit(main())
