#!/usr/bin/env python3
"""Audit dataset quality: metadata balance, tokenization, leakage and feature shortcuts."""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ned.calibration import roc_auc
from ned.common import write_json
from ned.features import FEATURE_NAMES, EngineFeatureExtractor
from ned.splits import load_and_verify_dataset
from ned.vocab import CHAR_TO_ID, UNK_ID, VOCAB_SIZE, encode


def _ratio_map(records: list[dict], key: str, label: int) -> dict[str, int]:
    return dict(sorted(Counter(str(r.get(key, "")) for r in records if int(r["label"]) == label).items()))


def _length_summary(records: list[dict]) -> dict:
    vals = sorted(len(r["token"]) for r in records)
    if not vals:
        return {"n": 0, "mean": 0.0, "min": 0, "p50": 0.0, "p90": 0.0, "max": 0, "bins": {}}
    n = len(vals)

    def q(p: float) -> float:
        idx = min(n - 1, max(0, int(round((n - 1) * p))))
        return float(vals[int(idx)])

    bins = {
        "2-3": sum(1 for x in vals if 2 <= x <= 3),
        "4-5": sum(1 for x in vals if 4 <= x <= 5),
        "6-8": sum(1 for x in vals if 6 <= x <= 8),
        "9-12": sum(1 for x in vals if 9 <= x <= 12),
        "13+": sum(1 for x in vals if x >= 13),
    }
    return {
        "n": n,
        "mean": round(sum(vals) / n, 3),
        "min": vals[0],
        "p50": q(0.5),
        "p90": q(0.9),
        "max": vals[-1],
        "bins": bins,
    }


def _script_bucket(token: str) -> str:
    has_ru = any("а" <= ch.lower() <= "я" or ch.lower() == "ё" for ch in token)
    has_en = any("a" <= ch.lower() <= "z" for ch in token)
    if has_ru and has_en:
        return "mixed"
    if has_ru:
        return "ru"
    if has_en:
        return "en"
    return "other"


def audit_quality(data_dir: str) -> dict:
    splits, manifest = load_and_verify_dataset(data_dir)
    out: dict = {
        "data_dir": str(Path(data_dir)),
        "protocol_version": manifest.get("protocol_version"),
        "generator_version": manifest.get("generator_version"),
        "lexicon_version": manifest.get("lexicon_version"),
        "lexicon_entries": manifest.get("lexicon_entries"),
        "seed": manifest.get("seed"),
        "leakage_free": manifest.get("audit", {}).get("leakage_free"),
        "forbidden_sources_used": manifest.get("forbidden_sources_used"),
        "splits": {},
        "warnings": [],
    }
    warnings: list[str] = out["warnings"]

    for split in ("train", "val", "test"):
        recs = splits[split]
        labels = Counter(int(r["label"]) for r in recs)
        pos = [r for r in recs if int(r["label"]) == 1]
        neg = [r for r in recs if int(r["label"]) == 0]
        pos_cat = _ratio_map(recs, "category", 1)
        neg_cat = _ratio_map(recs, "category", 0)
        balance = {}
        max_gap = 0.0
        for cat in sorted(set(pos_cat) | set(neg_cat)):
            p = pos_cat.get(cat, 0)
            n = neg_cat.get(cat, 0)
            total = p + n
            rate = p / total if total else 0.0
            balance[cat] = {"positives": p, "negatives": n, "positive_rate": rate, "delta_count": p - n}
            max_gap = max(max_gap, abs(rate - (labels.get(1, 0) / max(1, len(recs)))))
        if max_gap > 0.12:
            warnings.append(f"{split}: category positive-rate gap {max_gap:.3f} > 0.12")

        tokens = [r["token"] for r in recs]
        cf = [t.casefold() for t in tokens]
        exact_dup = len(tokens) - len(set(tokens))
        cf_dup = len(cf) - len(set(cf))
        if exact_dup > 0:
            warnings.append(f"{split}: {exact_dup} exact duplicate tokens within split")
        if cf_dup > 0:
            warnings.append(f"{split}: {cf_dup} casefold duplicate tokens within split")
        cf_labels: dict[str, set[int]] = {}
        exact_labels: dict[str, set[int]] = {}
        for r in recs:
            cf_labels.setdefault(r["token"].casefold(), set()).add(int(r["label"]))
            exact_labels.setdefault(r["token"], set()).add(int(r["label"]))
        conflicts = sum(1 for v in cf_labels.values() if len(v) > 1)
        exact_conflicts = sum(1 for v in exact_labels.values() if len(v) > 1)
        if conflicts:
            warnings.append(f"{split}: {conflicts} tokens appear with conflicting labels")
        if exact_conflicts:
            warnings.append(f"{split}: {exact_conflicts} exact tokens appear with conflicting labels")

        unknown_chars = sorted({ch for t in tokens for ch in t if ch not in CHAR_TO_ID})
        truncated = 0
        max_encoded = 0
        for t in tokens:
            ids = encode(t, max_len=36)
            max_encoded = max(max_encoded, len(ids))
            if len(t) + 2 > 36:
                truncated += 1
        if unknown_chars:
            warnings.append(f"{split}: chars outside vocab: {unknown_chars!r}")
        if truncated:
            warnings.append(f"{split}: {truncated} tokens truncated at max_len=36")

        ops_counts = Counter(str(r.get("error_count", 0)) for r in recs if int(r["label"]) == 1)
        out["splits"][split] = {
            "examples": len(recs),
            "labels": {"positives": labels.get(1, 0), "negatives": labels.get(0, 0)},
            "category_label_balance": balance,
            "max_category_rate_gap": max_gap,
            "positive_error_types": dict(sorted(Counter(r["error_type"] for r in pos).items())),
            "positive_error_count_distribution": dict(sorted(ops_counts.items())),
            "subcategories_negative": dict(sorted(Counter(r.get("subcategory", "") for r in neg).items())),
            "subcategories_positive": dict(sorted(Counter(r.get("subcategory", "") for r in pos).items())),
            "length_by_class": {"0": _length_summary(neg), "1": _length_summary(pos)},
            "script_by_class": {
                "0": dict(sorted(Counter(_script_bucket(r["token"]) for r in neg).items())),
                "1": dict(sorted(Counter(_script_bucket(r["token"]) for r in pos).items())),
            },
            "declared_language_by_class": {
                "0": dict(sorted(Counter(r.get("language", "") for r in neg).items())),
                "1": dict(sorted(Counter(r.get("language", "") for r in pos).items())),
            },
            "tokenization": {
                "max_token_length": max((len(t) for t in tokens), default=0),
                "max_encoded_length_with_bos_eos": max_encoded,
                "vocab_size": VOCAB_SIZE,
                "tokens_with_unknown_chars": sum(1 for t in tokens if any(ch not in CHAR_TO_ID for ch in t)),
                "unknown_char_examples": [
                    {"token": t, "unk_count": sum(1 for ch in t if ch not in CHAR_TO_ID)}
                    for t in tokens
                    if any(ch not in CHAR_TO_ID for ch in t)
                ][:5],
                "truncated_at_36": truncated,
                "exact_duplicates_within_split": exact_dup,
                "casefold_duplicates_within_split": cf_dup,
                "exact_label_conflicts_within_split": exact_conflicts,
                "label_conflicts_within_split": conflicts,
            },
        }

    # Feature shortcut / generator-artifact audit (dictionary features read-only).
    data_root = ROOT.parents[1] / "data"
    if (data_root / "ru_dict.txt.gz").exists() and (data_root / "en_dict.txt.gz").exists():
        extractor = EngineFeatureExtractor()
        test_recs = splits["test"]
        y = np.asarray([int(r["label"]) for r in test_recs], dtype=np.int64)
        feats = np.asarray([extractor.extract(r["token"]) for r in test_recs], dtype=np.float64)
        aucs = []
        for j, name in enumerate(FEATURE_NAMES):
            auc = roc_auc(y, feats[:, j])
            aucs.append({"feature": name, "auc": float(auc), "abs_gap_from_0_5": float(abs(auc - 0.5))})
        aucs.sort(key=lambda x: -x["abs_gap_from_0_5"])
        ki = FEATURE_NAMES.index("known_whole")
        known = feats[:, ki]
        known_pos = float(np.mean(known[y == 1])) if np.sum(y == 1) else 0.0
        known_neg = float(np.mean(known[y == 0])) if np.sum(y == 0) else 0.0
        known_by_cat = {}
        for cat in sorted({r["category"] for r in test_recs}):
            mask_pos = np.array([int(r["label"]) == 1 and r["category"] == cat for r in test_recs])
            mask_neg = np.array([int(r["label"]) == 0 and r["category"] == cat for r in test_recs])
            known_by_cat[cat] = {
                "positives_known_rate": float(np.mean(known[mask_pos])) if mask_pos.any() else 0.0,
                "negatives_known_rate": float(np.mean(known[mask_neg])) if mask_neg.any() else 0.0,
                "positives": int(mask_pos.sum()),
                "negatives": int(mask_neg.sum()),
            }
        oov_mask = known == 0
        oov_pos = int(np.sum((y == 1) & oov_mask))
        oov_neg = int(np.sum((y == 0) & oov_mask))
        feature_audit = {
            "note": (
                "Features are legitimate runtime signals, but on synthetic data dictionary membership is a "
                "shortcut because corrupted tokens are almost never dictionary words. Use the OOV-only "
                "slice and treat absolute metrics with caution."
            ),
            "top_single_feature_auc_test": aucs[:10],
            "known_whole": {
                "auc_test": float(roc_auc(y, known)),
                "positive_rate_positive_label": known_pos,
                "positive_rate_negative_label": known_neg,
                "by_category": known_by_cat,
            },
            "oov_only_test_subset": {
                "positives": oov_pos,
                "negatives": oov_neg,
                "total": oov_pos + oov_neg,
                "positive_rate": oov_pos / max(1, oov_pos + oov_neg),
            },
        }
        out["feature_shortcut_audit"] = feature_audit
        if abs(known_neg - known_pos) > 0.25:
            warnings.append(
                "feature shortcut: known_whole differs strongly by label "
                f"(neg={known_neg:.3f}, pos={known_pos:.3f}); synthetic label leakage via dictionary membership"
            )
        if aucs and aucs[0]["abs_gap_from_0_5"] > 0.25:
            warnings.append(
                f"feature shortcut: single feature {aucs[0]['feature']} AUC={aucs[0]['auc']:.3f}"
            )
    else:
        out["feature_shortcut_audit"] = {"skipped": "engine dictionaries not present"}

    out["contextual_typos"] = manifest.get("contextual_typos")
    out["tokenization_ok"] = all(
        v["tokenization"]["tokens_with_unknown_chars"] == 0
        and v["tokenization"]["truncated_at_36"] == 0
        and v["tokenization"]["exact_duplicates_within_split"] == 0
        and v["tokenization"]["casefold_duplicates_within_split"] == 0
        and v["tokenization"]["exact_label_conflicts_within_split"] == 0
        and v["tokenization"]["label_conflicts_within_split"] == 0
        for v in out["splits"].values()
    )
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", type=str, required=True)
    ap.add_argument("--out", type=str, default="")
    args = ap.parse_args()
    report = audit_quality(args.data_dir)
    if args.out:
        write_json(args.out, report)
    summary = {
        "data_dir": report["data_dir"],
        "generator_version": report["generator_version"],
        "leakage_free": report["leakage_free"],
        "tokenization_ok": report["tokenization_ok"],
        "max_category_rate_gaps": {
            k: round(v["max_category_rate_gap"], 4) for k, v in report["splits"].items()
        },
        "feature_shortcut_audit": report.get("feature_shortcut_audit"),
        "warnings": report["warnings"],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
