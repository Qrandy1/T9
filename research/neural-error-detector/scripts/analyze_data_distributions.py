#!/usr/bin/env python3
"""Compare distributions of length, frequency, layout, language and category by class."""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections import Counter
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.common import write_json, ensure_dir
from ned.features import FEATURE_NAMES, EngineFeatureExtractor
from ned.splits import load_and_verify_dataset


def _summary(vals: list[float]) -> dict:
    if not vals:
        return {"n": 0}
    arr = np.asarray(vals, dtype=np.float64)
    return {
        "n": int(arr.size),
        "mean": float(np.mean(arr)),
        "p50": float(np.median(arr)),
        "p90": float(np.quantile(arr, 0.9)),
        "min": float(np.min(arr)),
        "max": float(np.max(arr)),
    }


def _script(token: str) -> str:
    ru = any("а" <= ch.lower() <= "я" or ch.lower() == "ё" for ch in token)
    en = any("a" <= ch.lower() <= "z" for ch in token)
    if ru and en:
        return "mixed"
    if ru:
        return "ru"
    if en:
        return "en"
    return "other"


def _layout_class(token: str) -> str:
    return f"{_script(token)}"


def analyze(data_dir: str, extractor: EngineFeatureExtractor | None) -> dict:
    splits, manifest = load_and_verify_dataset(data_dir)
    report: dict = {
        "data_dir": str(Path(data_dir)),
        "generator_version": manifest.get("generator_version"),
        "lexicon_version": manifest.get("lexicon_version"),
        "seed": manifest.get("seed"),
        "splits": {},
    }
    feature_idx = {name: i for i, name in enumerate(FEATURE_NAMES)}
    for split in ("train", "val", "test"):
        recs = splits[split]
        by_class: dict[str, dict] = {}
        feats = None
        if extractor is not None:
            feats = np.asarray([extractor.extract(r["token"]) for r in recs], dtype=np.float64)
        for label in (0, 1):
            subset = [r for r in recs if int(r["label"]) == label]
            lengths = [float(len(r["token"])) for r in subset]
            info: dict = {
                "count": len(subset),
                "length": _summary(lengths),
                "length_hist": dict(sorted(Counter(str(len(r["token"])) for r in subset).items(), key=lambda kv: int(kv[0]))),
                "category": dict(sorted(Counter(r["category"] for r in subset).items())),
                "language_declared": dict(sorted(Counter(r["language"] for r in subset).items())),
                "script": dict(sorted(Counter(_script(r["token"]) for r in subset).items())),
                "layout_class": dict(sorted(Counter(_layout_class(r["token"]) for r in subset).items())),
                "subcategory_top": dict(sorted(Counter(r.get("subcategory", "") for r in subset).items())),
            }
            if feats is not None:
                mask = np.asarray([int(r["label"]) == label for r in recs], dtype=bool)
                sub = feats[mask]
                whole_log = sub[:, feature_idx["whole_freq_log"]]
                known = sub[:, feature_idx["known_whole"]]
                max_seg = sub[:, feature_idx["max_seg_freq_log"]]
                info["known_whole_rate"] = float(np.mean(known)) if len(known) else 0.0
                info["known_whole_count"] = int(np.sum(known >= 0.5))
                info["unknown_whole_count"] = int(np.sum(known < 0.5))
                info["whole_freq_log"] = _summary(whole_log.tolist())
                info["max_seg_freq_log"] = _summary(max_seg.tolist())
                info["freq_bins_log10"] = {
                    "0 (unknown)": int(np.sum(whole_log <= 0.0)),
                    "0-1": int(np.sum((whole_log > 0.0) & (whole_log <= 1.0))),
                    "1-2": int(np.sum((whole_log > 1.0) & (whole_log <= 2.0))),
                    "2-3": int(np.sum((whole_log > 2.0) & (whole_log <= 3.0))),
                    "3+": int(np.sum(whole_log > 3.0)),
                }
                info["layout_fix_valid_rate"] = float(np.mean(sub[:, feature_idx["layout_fix_valid"]]))
                info["edit1_possible_rate"] = float(np.mean(sub[:, feature_idx["edit1_possible"]]))
                info["keyboard_neighbor_fix_rate"] = float(np.mean(sub[:, feature_idx["neighbor_fix_valid"]]))
                info["mean_vowel_ratio"] = float(np.mean(sub[:, feature_idx["vowel_ratio"]]))
            by_class[str(label)] = info
        report["splits"][split] = {
            "examples": len(recs),
            "class_0": by_class["0"],
            "class_1": by_class["1"],
        }
        if feats is not None:
            y = np.asarray([int(r["label"]) for r in recs], dtype=np.int64)
            # Univariate AUC for key continuous features (positive label = error).
            from ned.calibration import roc_auc

            report["splits"][split]["feature_auc"] = {
                name: float(roc_auc(y, feats[:, j]))
                for name, j in (
                    ("length", feature_idx["length"]),
                    ("known_whole", feature_idx["known_whole"]),
                    ("whole_freq_log", feature_idx["whole_freq_log"]),
                    ("max_seg_freq_log", feature_idx["max_seg_freq_log"]),
                    ("layout_fix_valid", feature_idx["layout_fix_valid"]),
                    ("edit1_possible", feature_idx["edit1_possible"]),
                    ("is_mixed_script", feature_idx["is_mixed_script"]),
                )
            }
    return report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", type=str, required=True)
    ap.add_argument("--out", type=str, default="")
    args = ap.parse_args()
    data_root = ROOT.parents[1] / "data"
    extractor = (
        EngineFeatureExtractor()
        if (data_root / "ru_dict.txt.gz").exists() and (data_root / "en_dict.txt.gz").exists()
        else None
    )
    rep = analyze(args.data_dir, extractor)
    if args.out:
        write_json(args.out, rep)
        md_path = Path(args.out).with_suffix(".md")
        lines = [
            f"### Data distribution audit `{rep['data_dir']}` ({rep['generator_version']})",
            "",
            "| Split | Class | n | len mean/p50/p90 | known_whole | freq>0 | script ru/en/mixed | top categories |",
            "|---|---|---:|---|---:|---:|---|---|",
        ]
        for split, s in rep["splits"].items():
            for cls in ("class_0", "class_1"):
                c = s[cls]
                L = c["length"]
                top = ", ".join(f"{k}:{v}" for k, v in sorted(c["category"].items(), key=lambda kv: -kv[1])[:4])
                lines.append(
                    f"| {split} | {cls[-1]} | {c['count']} | "
                    f"{L['mean']:.2f}/{L['p50']:.1f}/{L['p90']:.1f} | "
                    f"{c.get('known_whole_rate', 0):.3f} | "
                    f"{100 - 100 * c.get('freq_bins_log10', {}).get('0 (unknown)', 0) / max(1, c['count']):.1f}% | "
                    f"{c['script'].get('ru', 0)}/{c['script'].get('en', 0)}/{c['script'].get('mixed', 0)} | {top} |"
                )
        md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({
        "data_dir": rep["data_dir"],
        "generator_version": rep["generator_version"],
        "splits": {
            k: {
                "n": v["examples"],
                "known_whole_rate_class0": v["class_0"].get("known_whole_rate"),
                "known_whole_rate_class1": v["class_1"].get("known_whole_rate"),
                "feature_auc": v.get("feature_auc"),
            }
            for k, v in rep["splits"].items()
        },
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
