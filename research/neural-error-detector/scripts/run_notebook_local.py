#!/usr/bin/env python3
"""Execute all notebook code cells sequentially in a local smoke configuration."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.check_notebook_encoding import check_notebook


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--notebook",
        type=str,
        default=str(ROOT / "colab" / "colab_train_neural_error_detector.ipynb"),
    )
    ap.add_argument("--profile", type=str, default="smoke")
    ap.add_argument("--drive-root", type=str, default=str(ROOT / "artifacts" / "notebook_local_drive"))
    ap.add_argument("--log", type=str, default=str(ROOT / "artifacts" / "_notebook_local_run.log"))
    ap.add_argument("--clean", action="store_true", help="remove local drive root before running")
    args = ap.parse_args()

    enc = check_notebook(args.notebook)
    if not enc["ok"]:
        print(json.dumps(enc, ensure_ascii=False, indent=2))
        return 1
    drive_root = Path(args.drive_root).resolve()
    if args.clean and drive_root.exists():
        shutil.rmtree(drive_root)
    drive_root.mkdir(parents=True, exist_ok=True)
    os.environ.update(
        {
            "NED_PROFILE": args.profile,
            "NED_ALLOW_CPU": "1",
            "NED_LOCAL_REPO": str(ROOT.parents[1]),
            "NED_LOCAL_DRIVE_ROOT": str(drive_root),
            "MPLBACKEND": "Agg",
        }
    )
    nb = json.loads(Path(args.notebook).read_text(encoding="utf-8"))
    ns: dict = {"__name__": "__main__"}
    log_lines: list[str] = []
    reports = []
    for idx, cell in enumerate(nb.get("cells", [])):
        if cell.get("cell_type") != "code":
            continue
        src = "".join(cell.get("source", [])) if isinstance(cell.get("source"), list) else str(cell.get("source", ""))
        print(f"\n===== EXEC CELL {idx} =====", flush=True)
        t0 = time.time()
        try:
            exec(compile(src, f"notebook-cell-{idx}", "exec"), ns)
        except Exception:
            tb = traceback.format_exc()
            print(tb, flush=True)
            log_lines.append(f"CELL {idx} FAILED after {time.time() - t0:.2f}s\n{tb}")
            reports.append({"cell": idx, "ok": False, "elapsed_sec": round(time.time() - t0, 3)})
            Path(args.log).write_text("\n".join(log_lines), encoding="utf-8")
            return 1
        elapsed = time.time() - t0
        print(f"===== CELL {idx} OK ({elapsed:.2f}s) =====", flush=True)
        reports.append({"cell": idx, "ok": True, "elapsed_sec": round(elapsed, 3)})
        log_lines.append(f"CELL {idx} OK elapsed={elapsed:.2f}s")
    summary = {
        "ok": True,
        "notebook": args.notebook,
        "profile": args.profile,
        "drive_root": str(drive_root),
        "cells_executed": len(reports),
        "total_sec": round(sum(r["elapsed_sec"] for r in reports), 3),
        "reports": reports,
    }
    log_lines.append(json.dumps(summary, ensure_ascii=False, indent=2))
    Path(args.log).write_text("\n".join(log_lines) + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
