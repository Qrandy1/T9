#!/usr/bin/env python3
"""Audit dataset splits for family/token leakage and print aggregate stats."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.splits import load_and_verify_dataset


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", type=str, default=str(ROOT / "artifacts" / "data" / "smoke_cpu"))
    args = ap.parse_args()
    splits, manifest = load_and_verify_dataset(args.data_dir)
    audit = manifest["audit"]
    out = {
        "data_dir": str(Path(args.data_dir)),
        "verified": True,
        "leakage_free": audit["leakage_free"],
        "forbidden_sources_used": manifest.get("forbidden_sources_used"),
        "sizes": {k: len(v) for k, v in splits.items()},
        "splits": audit["splits"],
        "pairs": audit["pairs"],
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0 if audit["leakage_free"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
