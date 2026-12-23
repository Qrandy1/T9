#!/usr/bin/env python3
"""Generate deterministic synthetic RU/EN train/validation/test datasets."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import read_json
from ned.generator import generate_and_save
from ned.splits import load_and_verify_dataset


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", type=str, default="", help="optional config JSON providing data sizes")
    ap.add_argument("--out-dir", type=str, default=str(ROOT / "artifacts" / "data"))
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--train-size", type=int, default=None)
    ap.add_argument("--val-size", type=int, default=None)
    ap.add_argument("--test-size", type=int, default=None)
    ap.add_argument("--val-ratio", type=float, default=None)
    ap.add_argument("--test-ratio", type=float, default=None)
    args = ap.parse_args()

    cfg = read_json(args.config) if args.config else {}
    dcfg = cfg.get("data") or {}
    seed = args.seed if args.seed is not None else int(cfg.get("seed", 1337))
    train_size = args.train_size if args.train_size is not None else int(dcfg.get("train_size", 8000))
    val_size = args.val_size if args.val_size is not None else int(dcfg.get("val_size", 2000))
    test_size = args.test_size if args.test_size is not None else int(dcfg.get("test_size", 2000))
    val_ratio = args.val_ratio if args.val_ratio is not None else float(dcfg.get("val_ratio", 0.15))
    test_ratio = args.test_ratio if args.test_ratio is not None else float(dcfg.get("test_ratio", 0.15))

    manifest = generate_and_save(
        args.out_dir,
        seed=seed,
        train_size=train_size,
        val_size=val_size,
        test_size=test_size,
        val_ratio=val_ratio,
        test_ratio=test_ratio,
    )
    splits, verified = load_and_verify_dataset(args.out_dir)
    summary = {
        "out_dir": str(Path(args.out_dir)),
        "seed": seed,
        "sizes": {k: len(v) for k, v in splits.items()},
        "unique_tokens": {k: len({r["token"].casefold() for r in v}) for k, v in splits.items()},
        "lexicon_entries": manifest.get("lexicon_entries"),
        "lexicon_hash": manifest.get("lexicon_hash"),
        "leakage_free": verified["audit"]["leakage_free"],
        "files": verified["files"],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
