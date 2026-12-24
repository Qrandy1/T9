#!/usr/bin/env python3
"""Synthetic CPU smoke for the mixed FP32 GTX1650 G4 profile.

This is invented synthetic data only. It is NOT a real corpus, NOT a genuine
owner authorization and NOT a quality claim. It verifies the exact
mixed_pilot_balanced_gtx1650_fp32 config end-to-end on CPU:
adapter -> fresh train -> resume -> export-only -> production JS parity,
plus refusal when the precision setting is changed.
"""
from __future__ import annotations

import argparse
import collections
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
NATIVE = REPO / "research" / "clean-corpus-native"
if str(NATIVE) not in sys.path:
    sys.path.insert(0, str(NATIVE))

from g4_config import (  # noqa: E402
    G4Error,
    MIXED_G2_MODE,
    MIXED_SOURCE_FAMILIES,
    canonical_bytes,
    sha256_bytes,
)
import intake as native_intake  # noqa: E402
import large_fixture  # noqa: E402
import large_pilot  # noqa: E402
import train_clean_v2 as trainer  # noqa: E402

GTX_CONFIG = HERE / "configs" / "mixed_pilot_balanced_gtx1650_fp32.json"
TIMINGS = HERE / "measurements" / "g4_gtx1650_timings.json"
RU_RE = re.compile(r"[а-я]+(?:-[а-я]+)*\Z")
EN_RE = re.compile(r"[a-z]+(?:[-'][a-z]+)*\Z")


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _count_scripts(rows):
    ru = en = 0
    for row in rows:
        for tok in row["tokens"]:
            if RU_RE.fullmatch(tok):
                ru += 1
            elif EN_RE.fullmatch(tok):
                en += 1
            else:
                raise RuntimeError("non RU/EN synthetic token")
    return {"ru": ru, "en": en, "total": ru + en}


def _read_rows(path):
    return [json.loads(raw) for raw in path.read_bytes().splitlines()]


def write_expanded_mixed_g2(old_g2, dst_g2, *, repeats=3):
    if dst_g2.exists():
        shutil.rmtree(dst_g2)
    dst_g2.mkdir(parents=True)
    old = json.loads((old_g2 / "process_receipt.json").read_text(encoding="utf-8"))
    train_rows = []
    for row in _read_rows(old_g2 / "train.jsonl"):
        for rep in range(repeats):
            r = dict(row)
            r["doc_id"] = f"{row['doc_id']}r{rep}"
            train_rows.append(r)
    val_rows = _read_rows(old_g2 / "validation.jsonl")
    for name, rows in (("train.jsonl", train_rows), ("validation.jsonl", val_rows)):
        (dst_g2 / name).write_bytes(b"".join(canonical_bytes(r) for r in rows))

    by_source = {}
    for row in train_rows + val_rows:
        by_source.setdefault((row["source_id"], row["revision"]), set()).add(row["source_sha256"])
    family_map = {
        large_pilot.SYN_CV: "common_voice_ru",
        large_pilot.SYN_TAT: "tatoeba_cc0",
        large_pilot.SYN_UN_SOURCE: "unpc",
    }
    sources = []
    for src in old["sources"]:
        key = (src["source_id"], src["revision"])
        family = family_map[src["source_id"]]
        assert family in MIXED_SOURCE_FAMILIES
        tr_rows = [r for r in train_rows if (r["source_id"], r["revision"]) == key]
        va_rows = [r for r in val_rows if (r["source_id"], r["revision"]) == key]
        sources.append({
            "source_id": src["source_id"],
            "revision": src["revision"],
            "source_family": family,
            "admission_receipt_sha256": _sha("synthetic-test-only admission:" + src["source_id"]),
            "license_evidence_sha256": _sha("synthetic-test-only license:" + src["source_id"]),
            "artifact_sha256": sorted(by_source[key]),
            "train": {
                "records": len(tr_rows),
                "groups": len({r["family_id"] for r in tr_rows}),
                "lexical_tokens": _count_scripts(tr_rows),
            },
            "validation": {
                "records": len(va_rows),
                "groups": len({r["family_id"] for r in va_rows}),
                "lexical_tokens": _count_scripts(va_rows),
            },
        })
    train_body = b"".join(canonical_bytes(r) for r in train_rows)
    val_body = b"".join(canonical_bytes(r) for r in val_rows)
    receipt = {
        "schema_version": 1,
        "stage": "G2",
        "mode": MIXED_G2_MODE,
        "manifest_sha256": _sha("synthetic-test-only mixed manifest"),
        "scope_sha256": _sha("synthetic-test-only mixed scope"),
        "admission_receipt_sha256": _sha("synthetic-test-only mixed admission"),
        "train_sha256": hashlib.sha256(train_body).hexdigest(),
        "train_bytes": len(train_body),
        "validation_sha256": hashlib.sha256(val_body).hexdigest(),
        "validation_bytes": len(val_body),
        "counts": {
            "train": {
                "records": len(train_rows),
                "groups": len({r["family_id"] for r in train_rows}),
                "lexical_tokens": _count_scripts(train_rows),
            },
            "validation": {
                "records": len(val_rows),
                "groups": len({r["family_id"] for r in val_rows}),
                "lexical_tokens": _count_scripts(val_rows),
            },
        },
        "sources": sources,
        "config": {
            "train_cap_per_language": {"ru": 1_000_000, "en": 1_000_000},
            "validation_percent": 25,
            "seed": 20261224,
        },
        "policy": {
            "version": "t9-mixed-g2-v1",
            "boundary": "token_runs_preserve_gap",
            "normalization": "NFC_lowercase_fold_yo",
            "real_product_decontamination": False,
        },
        "dedup_work": {"synthetic_test_only": True},
    }
    (dst_g2 / "process_receipt.json").write_bytes(canonical_bytes(receipt))
    return receipt


def write_test_only_authorization(br, path):
    auth = {
        "schema_version": trainer.OWNER_AUTH_SCHEMA_VERSION,
        "authorization_kind": trainer.OWNER_AUTH_KIND,
        "decision": trainer.OWNER_AUTH_DECISION,
        "scope": list(trainer.OWNER_AUTH_SCOPE),
        "model_training_allowed": True,
        "production_replacement_allowed": False,
        "distribution_allowed": False,
        "dataset_distribution_allowed": False,
        "weights_distribution_allowed": False,
        "approved_at_utc": "2026-12-24T19:00:00Z",
        **trainer.owner_authorization_bindings(br),
    }
    assert set(auth) == trainer.OWNER_AUTH_FIELDS
    raw = canonical_bytes(auth)
    path.write_bytes(raw)
    return path, hashlib.sha256(raw).hexdigest()


def run_cmd(cmd, log_path, *, cwd=REPO, check=True):
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    t0 = time.time()
    proc = subprocess.run(
        [str(x) for x in cmd], cwd=str(cwd), env=env, capture_output=True,
        text=True, encoding="utf-8", errors="replace",
    )
    body = f"$ {' '.join(str(x) for x in cmd)}\n[exit={proc.returncode}, seconds={time.time() - t0:.3f}]\n"
    body += proc.stdout
    if proc.stderr:
        body += "\n--- stderr ---\n" + proc.stderr
    log_path.write_text(body, encoding="utf-8")
    if check and proc.returncode != 0:
        raise RuntimeError(f"command failed ({proc.returncode}); see {log_path}")
    return proc


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work-dir", required=True,
                        help="fresh output directory outside the Git checkout")
    args = parser.parse_args(argv)
    work = Path(args.work_dir).absolute()
    if work.exists():
        raise RuntimeError("--work-dir must be a fresh directory")
    work.parent.mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True, exist_ok=False)
    if work.resolve().is_relative_to(REPO.resolve()):
        raise RuntimeError("work directory must be outside Git checkout")
    logs = work / "logs"
    logs.mkdir()
    receipts = work / "receipts"
    receipts.mkdir()

    fixture_root = work / "fixture"
    old_run = work / "old_run"
    mixed_g2 = work / "mixed_g2"
    bridge = work / "bridge"
    train_dir = work / "train"

    t0 = time.time()
    manifest = large_fixture.generate(fixture_root)
    large_pilot.run(manifest, fixture_root / "prior", old_run, mode=large_pilot.SYN)
    write_expanded_mixed_g2(old_run / "g2", mixed_g2, repeats=3)
    prep_seconds = time.time() - t0
    (logs / "01_synthetic_g2.txt").write_text(
        json.dumps({"synthetic_only": True, "prep_seconds": prep_seconds,
                    "mixed_g2": str(mixed_g2)}, indent=2) + "\n",
        encoding="utf-8",
    )

    run_cmd([sys.executable, "-B", HERE / "g2_to_v2_adapter.py",
             "--g2-dir", mixed_g2, "--output", bridge, "--config", GTX_CONFIG],
            logs / "02_adapter.txt")
    br = trainer.load_bridge(bridge, GTX_CONFIG)
    auth_path, auth_sha = write_test_only_authorization(
        br, work / "owner_authorization_TEST_ONLY.json"
    )

    # Fresh 1 optimizer step with exact mixed FP32 GTX1650 config (batch=256).
    run_cmd([sys.executable, "-B", HERE / "train_clean_v2.py",
             "--bridge-dir", bridge, "--output-dir", train_dir,
             "--config", GTX_CONFIG, "--device", "cpu", "--max-steps", "1",
             "--owner-authorization", auth_path,
             "--owner-authorization-sha256", auth_sha],
            logs / "03_train_fresh_step1.txt")
    shutil.copyfile(train_dir / "training_receipt.json", receipts / "fresh_step1.json")
    fresh = json.loads((train_dir / "training_receipt.json").read_text(encoding="utf-8"))

    # Resume to step 2 from the checkpoint written by the fresh run.
    run_cmd([sys.executable, "-B", HERE / "train_clean_v2.py",
             "--bridge-dir", bridge, "--output-dir", train_dir,
             "--config", GTX_CONFIG, "--device", "cpu", "--max-steps", "2",
             "--resume",
             "--owner-authorization", auth_path,
             "--owner-authorization-sha256", auth_sha],
            logs / "04_train_resume_step2.txt")
    shutil.copyfile(train_dir / "training_receipt.json", receipts / "resume_step2.json")
    resumed = json.loads((train_dir / "training_receipt.json").read_text(encoding="utf-8"))

    # Export-only from the matching checkpoint.
    run_cmd([sys.executable, "-B", HERE / "train_clean_v2.py",
             "--bridge-dir", bridge, "--output-dir", train_dir,
             "--config", GTX_CONFIG, "--device", "cpu", "--export-only",
             "--owner-authorization", auth_path,
             "--owner-authorization-sha256", auth_sha],
            logs / "05_export_only.txt")
    shutil.copyfile(train_dir / "training_receipt.json", receipts / "export_only.json")
    exported = json.loads((train_dir / "training_receipt.json").read_text(encoding="utf-8"))

    # Production JS parser + parity.
    parity_proc = run_cmd(["node",
                            HERE / "check_t9nl_parity.js",
                            train_dir / "neural_lm.bin.gz",
                            train_dir / "parity_probe.json", REPO],
                           logs / "06_js_parity.txt")
    parity = json.loads(parity_proc.stdout)

    # Precision tamper: same config but amp=true must be refused.
    tampered_cfg = work / "mixed_pilot_balanced_gtx1650_fp32_amp_true.json"
    cfg_obj = json.loads(GTX_CONFIG.read_text(encoding="utf-8"))
    cfg_obj["training"]["amp"] = True
    tampered_cfg.write_bytes(canonical_bytes(cfg_obj))
    tamper_proc = run_cmd([sys.executable, "-B", HERE / "train_clean_v2.py",
                            "--bridge-dir", bridge, "--output-dir", train_dir,
                            "--config", tampered_cfg, "--device", "cpu",
                            "--max-steps", "2", "--resume",
                            "--owner-authorization", auth_path,
                            "--owner-authorization-sha256", auth_sha],
                           logs / "07_precision_tamper_refusal.txt", check=False)
    tamper_refused = tamper_proc.returncode != 0
    tamper_message = (tamper_proc.stderr or tamper_proc.stdout).strip().splitlines()[-1:] or [""]
    tamper_message = tamper_message[0]

    # DeepSeek g4_eta.py schedule-aware ETA on this synthetic bridge.
    eta_proc = run_cmd([sys.executable, "-B", HERE / "g4_eta.py",
                         "--bridge-dir", bridge, "--config", GTX_CONFIG,
                         "--timings", TIMINGS, "--json-out", work / "eta.json"],
                        logs / "08_g4_eta.txt")
    eta = json.loads(eta_proc.stdout)

    bridge_raw = (bridge / "bridge_receipt.json").read_bytes()
    summary = {
        "status": "g4-mixed-fp32-cpu-smoke-complete",
        "synthetic_only": True,
        "quality_claim": False,
        "note": "invented synthetic data and a test-only temporary authorization; NOT real corpus/GPU training",
        "work_dir": str(work),
        "config_profile": br["cfg"]["profile"],
        "config_sha256": br["config_sha"],
        "bridge_receipt_sha256": hashlib.sha256(bridge_raw).hexdigest(),
        "corpus_identity_sha256": br["receipt"]["corpus_identity_sha256"],
        "authorization_test_only_sha256": auth_sha,
        "adapter": {
            "vocab_size": br["vocab"]["vocab_size"],
            "ru_count": br["ru_count"],
            "en_count": br["en_count"],
            "train": br["receipt"]["train"]["lexical_tokens"],
            "validation": br["receipt"]["validation"]["lexical_tokens"],
            "family_reconciliation": br["receipt"]["family_reconciliation"],
        },
        "fresh_step1": {
            "identity_sha256": fresh["identity_sha256"],
            "precision": fresh["precision"],
            "amp_enabled": fresh["amp_enabled"],
            "global_step": fresh["training_metrics"]["global_step"],
            "first_step_seconds": fresh["training_metrics"]["first_step_seconds"],
            "throughput": fresh["training_metrics"]["throughput"],
            "timing_breakdown_seconds": fresh["training_metrics"]["timing_breakdown_seconds"],
            "model_sha256": fresh["model_output"]["sha256"],
        },
        "resume_step2": {
            "identity_sha256": resumed["identity_sha256"],
            "precision": resumed["precision"],
            "amp_enabled": resumed["amp_enabled"],
            "global_step": resumed["training_metrics"]["global_step"],
            "resumed_from_checkpoint": resumed["training_metrics"]["resumed_from_checkpoint"],
            "model_sha256": resumed["model_output"]["sha256"],
        },
        "export_only": {
            "identity_sha256": exported["identity_sha256"],
            "precision": exported["precision"],
            "amp_enabled": exported["amp_enabled"],
            "mode": exported["training_metrics"]["mode"],
            "model_sha256": exported["model_output"]["sha256"],
        },
        "js_parity": parity,
        "precision_tamper": {
            "refused": tamper_refused,
            "returncode": tamper_proc.returncode,
            "message": tamper_message,
        },
        "g4_eta": {
            "schedule": eta["schedule"],
            "eta": eta["eta"],
        },
        "logs": sorted(p.name for p in logs.iterdir()),
    }
    summary_path = work / "smoke_summary.json"
    summary_path.write_text(
        json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
