#!/usr/bin/env python3
"""Short synthetic CPU smoke for the G4 clean Neural V2 bridge.

Builds a small invented UNPC-like G2 via the existing synthetic only fixture,
runs the G4 adapter, trains a few real optimizer steps on CPU with the smoke
config, exports T9NL v1, and verifies the exported bytes with the production
JS parser + parity check.

The output is synthetic smoke evidence only, NOT a quality claim or a new
production model. All outputs are written outside the Git checkout.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
NATIVE = REPO / "research" / "clean-corpus-native"


def run_cmd(cmd, cwd, log_path, env_extra=None):
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    if env_extra:
        env.update(env_extra)
    t0 = time.time()
    proc = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True,
                           text=True, encoding="utf-8", errors="replace")
    out = f"$ {' '.join(str(x) for x in cmd)}\n"
    out += f"[exit={proc.returncode}, seconds={time.time() - t0:.3f}]\n"
    out += proc.stdout
    if proc.stderr:
        out += "\n--- stderr ---\n" + proc.stderr
    log_path.write_text(out, encoding="utf-8")
    if proc.returncode != 0:
        raise RuntimeError(f"command failed ({proc.returncode}): {cmd[0]} {cmd[1] if len(cmd) > 1 else ''}; see {log_path}")
    return proc.stdout


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work-dir", default="",
                        help="fresh output directory outside Git (default: new temp dir)")
    parser.add_argument("--python", default=sys.executable)
    parser.add_argument("--node", default="node")
    args = parser.parse_args(argv)

    if args.work_dir:
        work = Path(args.work_dir).absolute()
        if work.exists():
            raise RuntimeError("--work-dir must be a fresh directory")
        work.parent.mkdir(parents=True, exist_ok=True)
        work.mkdir(parents=True, exist_ok=False)
    else:
        import tempfile
        work = Path(tempfile.mkdtemp(prefix="t9-g4-cpu-smoke-"))
    resolved_repo = REPO.resolve()
    if work.resolve().is_relative_to(resolved_repo):
        raise RuntimeError("work directory must be outside the Git checkout")
    logs = work / "logs"
    logs.mkdir()

    fixture = work / "fixture"
    large_run = work / "large_run"
    bridge = work / "adapter"
    train_out = work / "train"
    smoke_cfg = HERE / "configs" / "smoke.json"

    run_cmd([args.python, "-B", "large_fixture.py", "--root", str(fixture)],
            NATIVE, logs / "01_fixture.txt")
    run_cmd([args.python, "-B", "large_pilot.py", "run",
              "--mode", "synthetic-unpc-large-pilot",
              "--manifest", str(fixture / "manifest.json"),
              "--prior", str(fixture / "prior"),
              "--output", str(large_run)],
            NATIVE, logs / "02_large_pilot_synthetic.txt",
            env_extra={"PYTHONHASHSEED": "11"})
    run_cmd([args.python, "-B", str(HERE / "g2_to_v2_adapter.py"),
              "--g2-dir", str(large_run / "g2"),
              "--output", str(bridge),
              "--config", str(smoke_cfg)],
            REPO, logs / "03_adapter.txt")
    run_cmd([args.python, "-B", str(HERE / "train_clean_v2.py"),
              "--bridge-dir", str(bridge),
              "--output-dir", str(train_out),
              "--config", str(smoke_cfg),
              "--device", "cpu"],
            REPO, logs / "04_train_cpu_smoke.txt")
    parity_stdout = run_cmd([args.node, str(HERE / "check_t9nl_parity.js"),
                              str(train_out / "neural_lm.bin.gz"),
                              str(train_out / "parity_probe.json"),
                              str(REPO)],
                             REPO, logs / "05_js_parity.txt")
    adapter_receipt = json.loads((bridge / "bridge_receipt.json").read_text(encoding="utf-8"))
    training_receipt = json.loads((train_out / "training_receipt.json").read_text(encoding="utf-8"))
    parity = json.loads(parity_stdout)
    summary = {
        "status": "g4-cpu-smoke-complete",
        "quality_claim": False,
        "synthetic_only": True,
        "work_dir": str(work),
        "g2_mode": adapter_receipt["input"]["g2_mode"],
        "adapter": {
            "profile": adapter_receipt["profile"],
            "bridge_receipt_sha256": None,
            "corpus_identity_sha256": adapter_receipt["corpus_identity_sha256"],
            "vocab_size": adapter_receipt["vocab"]["vocab_size"],
            "ru_count": adapter_receipt["vocab"]["ru_count"],
            "en_count": adapter_receipt["vocab"]["en_count"],
            "train": adapter_receipt["train"],
            "validation": adapter_receipt["validation"],
            "validation_used_for_vocab_or_freq": adapter_receipt["vocab"]["validation_used_for_vocab_or_freq"],
            "network_used": adapter_receipt["gates"]["network_used"],
            "old_cache_used": adapter_receipt["gates"]["old_cache_used"],
        },
        "training": {
            "profile": training_receipt["profile"],
            "identity_sha256": training_receipt["identity_sha256"],
            "model": training_receipt["model_output"],
            "metrics": training_receipt["training_metrics"],
            "gates": training_receipt["gates"],
        },
        "js_parity": parity,
        "logs": sorted(p.name for p in logs.iterdir()),
    }
    import hashlib
    summary["adapter"]["bridge_receipt_sha256"] = hashlib.sha256(
        (bridge / "bridge_receipt.json").read_bytes()).hexdigest()
    summary_path = work / "smoke_summary.json"
    summary_path.write_text(
        json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
