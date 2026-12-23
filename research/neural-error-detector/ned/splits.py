"""Leakage-resistant family-level splits, audits and verified dataset I/O."""

from __future__ import annotations

import json
import os
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Iterable

from .common import (
    FORBIDDEN_REFERENCE_PATHS,
    PROTOCOL_VERSION,
    ensure_dir,
    is_forbidden_path,
    read_json,
    sha256_file,
    stable_hash_hex,
    stable_uint64,
    write_json,
)


def weighted_quota(weights: dict[str, float], total: int) -> dict[str, int]:
    """Deterministic largest-remainder allocation of `total` integer slots."""
    if total <= 0 or not weights:
        return {}
    positive = {k: float(v) for k, v in weights.items() if float(v) > 0.0}
    if not positive:
        return {}
    s = sum(positive.values())
    raw = {k: total * v / s for k, v in positive.items()}
    floors = {k: int(raw[k]) for k in positive}
    rem = total - sum(floors.values())
    order = sorted(positive.keys(), key=lambda k: (-(raw[k] - floors[k]), k))
    for k in order[:rem]:
        floors[k] += 1
    return floors


def split_lexicon(
    entries: Iterable[Any],
    seed: int,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
) -> dict[str, list[Any]]:
    """Split lexicon entries by whole families, stratified by category.

    All surface forms of one family (lemma, inflectional forms, casing
    variants and all future corruptions) land in exactly one split.  The order
    of families inside each category is a hash of (seed, family), so the split
    is deterministic and independent of iteration order.
    """
    by_family: dict[str, list[Any]] = defaultdict(list)
    family_meta: dict[str, tuple[str, str]] = {}
    for e in entries:
        by_family[e.family].append(e)
        family_meta[e.family] = (e.category, e.language)

    by_cat: dict[str, list[str]] = defaultdict(list)
    for fam, (cat, _lang) in family_meta.items():
        by_cat[cat].append(fam)

    split_families: dict[str, set[str]] = {"train": set(), "val": set(), "test": set()}
    for cat in sorted(by_cat):
        fams = sorted(by_cat[cat], key=lambda f: stable_hash_hex(seed, "family-split", cat, f))
        n = len(fams)
        if n <= 1:
            n_test = 0
            n_val = 0
        elif n == 2:
            n_test = 1
            n_val = 0
        else:
            n_test = max(1, int(round(n * test_ratio)))
            n_val = max(1, int(round(n * val_ratio)))
            while n_test + n_val >= n:
                if n_val >= n_test:
                    n_val -= 1
                else:
                    n_test -= 1
                if n_val < 1 and n_test < 1:
                    break
            n_val = max(0, min(n_val, n - 1 - n_test))
        test_f = set(fams[:n_test])
        val_f = set(fams[n_test : n_test + n_val])
        split_families["test"].update(test_f)
        split_families["val"].update(val_f)
        split_families["train"].update(f for f in fams if f not in test_f and f not in val_f)

    out: dict[str, list[Any]] = {"train": [], "val": [], "test": []}
    for e in entries:
        for split in ("train", "val", "test"):
            if e.family in split_families[split]:
                out[split].append(e)
                break
    return out


def resolve_cross_split_collisions(
    splits: dict[str, list[dict[str, Any]]],
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, int]]:
    """Drop duplicate surface forms from lower-priority splits.

    Priority is test > val > train so that validation and test stay untouched
    by cross-split accidental collisions of corrupted forms.
    """
    priority = ("test", "val", "train")
    claimed: dict[str, str] = {}
    dropped: Counter[str] = Counter()
    kept: dict[str, list[dict[str, Any]]] = {k: [] for k in splits}
    for split in priority:
        for rec in splits.get(split, []):
            key = rec["token"].casefold()
            owner = claimed.get(key)
            if owner is not None and owner != split:
                dropped[split] += 1
                continue
            claimed[key] = split
            kept[split].append(rec)
    for split in splits:
        if split not in kept:
            kept[split] = []
    return kept, {k: int(v) for k, v in dropped.items()}


def _dist(split_records: list[dict[str, Any]], key: str) -> dict[str, int]:
    return dict(sorted(Counter(str(r.get(key, "")) for r in split_records).items()))


def audit_splits(splits: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """Compute split statistics and assert zero cross-split leakage."""
    names = ("train", "val", "test")
    for name in names:
        if name not in splits:
            raise ValueError(f"missing split: {name}")

    tokens_exact: dict[str, set[str]] = {}
    tokens_cf: dict[str, set[str]] = {}
    families: dict[str, set[str]] = {}
    bases_cf: dict[str, set[str]] = {}
    report_splits: dict[str, Any] = {}
    for name in names:
        recs = splits[name]
        if not recs:
            raise ValueError(f"empty split: {name}")
        toks = [r["token"] for r in recs]
        tokens_exact[name] = set(toks)
        tokens_cf[name] = {t.casefold() for t in toks}
        families[name] = {r["family"] for r in recs}
        bases_cf[name] = {str(r.get("base", r["token"])).casefold() for r in recs}
        for r in recs:
            if r.get("label") not in (0, 1):
                raise ValueError(f"invalid label in {name}: {r!r}")
            if not r.get("token") or not r.get("family"):
                raise ValueError(f"missing token/family in {name}: {r!r}")
        labels = Counter(int(r["label"]) for r in recs)
        report_splits[name] = {
            "examples": len(recs),
            "negatives": labels.get(0, 0),
            "positives": labels.get(1, 0),
            "unique_tokens": len(tokens_exact[name]),
            "unique_tokens_casefold": len(tokens_cf[name]),
            "families": len(families[name]),
            "unique_bases_casefold": len(bases_cf[name]),
            "categories": _dist(recs, "category"),
            "languages": _dist(recs, "language"),
            "error_types": _dist(recs, "error_type"),
            "negative_categories": _dist([r for r in recs if r["label"] == 0], "category"),
            "positive_categories": _dist([r for r in recs if r["label"] == 1], "category"),
            "subcategories": _dist(recs, "subcategory"),
        }

    pairs: dict[str, Any] = {}
    any_leak = False
    for i, a in enumerate(names):
        for b in names[i + 1 :]:
            tok_exact = sorted(tokens_exact[a] & tokens_exact[b])
            tok_cf = sorted(tokens_cf[a] & tokens_cf[b])
            fam = sorted(families[a] & families[b])
            bases = sorted(bases_cf[a] & bases_cf[b])
            pairs[f"{a}__{b}"] = {
                "exact_token_overlap": len(tok_exact),
                "casefold_token_overlap": len(tok_cf),
                "family_overlap": len(fam),
                "base_word_overlap": len(bases),
                "sample_casefold_overlap": tok_cf[:10],
            }
            if tok_exact or tok_cf or fam or bases:
                any_leak = True

    report = {
        "splits": report_splits,
        "pairs": pairs,
        "leakage_free": not any_leak,
        "excluded_reference_sets": list(FORBIDDEN_REFERENCE_PATHS),
        "forbidden_sources_used": False,
        "split_unit": "lexical family (lemma / generated pattern); all corruptions inherit the base family",
        "audit_version": 1,
    }
    if any_leak:
        raise AssertionError("cross-split leakage detected: " + json.dumps(pairs, ensure_ascii=False))
    return report


def write_jsonl(path: str | os.PathLike[str], records: Iterable[dict[str, Any]]) -> None:
    p = Path(path)
    ensure_dir(p.parent)
    tmp = p.with_suffix(p.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        for rec in records:
            f.write(json.dumps(rec, ensure_ascii=False, sort_keys=True) + "\n")
    os.replace(tmp, p)


def read_jsonl(path: str | os.PathLike[str]) -> list[dict[str, Any]]:
    if is_forbidden_path(path):
        raise PermissionError(f"refusing to read protected reference set: {path}")
    out: list[dict[str, Any]] = []
    with open(path, "r", encoding="utf-8") as f:
        for line_no, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise ValueError(f"invalid JSONL at {path}:{line_no}: {exc}") from exc
    return out


def save_dataset(
    out_dir: str | os.PathLike[str],
    splits: dict[str, list[dict[str, Any]]],
    manifest: dict[str, Any],
) -> dict[str, Any]:
    out = ensure_dir(out_dir)
    audit = audit_splits(splits)
    files: dict[str, Any] = {}
    for name in ("train", "val", "test"):
        path = out / f"{name}.jsonl"
        write_jsonl(path, splits[name])
        files[name] = {
            "file": path.name,
            "examples": len(splits[name]),
            "sha256": sha256_file(path),
            "bytes": path.stat().st_size,
        }
    full_manifest = dict(manifest)
    contextual_records = full_manifest.pop("_contextual_records", None)
    if contextual_records is not None:
        ctx_path = out / "contextual_typos.jsonl"
        write_jsonl(ctx_path, contextual_records)
        ctx_info = dict(full_manifest.get("contextual_typos") or {})
        ctx_info.update(
            {
                "file": ctx_path.name,
                "examples": len(contextual_records),
                "sha256": sha256_file(ctx_path),
                "bytes": ctx_path.stat().st_size,
            }
        )
        full_manifest["contextual_typos"] = ctx_info
    full_manifest.update(
        {
            "protocol_version": PROTOCOL_VERSION,
            "files": files,
            "audit": audit,
            "excluded_reference_sets": list(FORBIDDEN_REFERENCE_PATHS),
            "forbidden_sources_used": False,
        }
    )
    write_json(out / "manifest.json", full_manifest)
    return full_manifest


def load_and_verify_dataset(data_dir: str | os.PathLike[str]) -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
    d = Path(data_dir)
    if is_forbidden_path(d):
        raise PermissionError(f"refusing to load protected reference set: {d}")
    manifest_path = d / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"dataset manifest not found: {manifest_path}")
    manifest = read_json(manifest_path)
    if int(manifest.get("protocol_version", -1)) != PROTOCOL_VERSION:
        raise RuntimeError(
            f"incompatible dataset protocol_version={manifest.get('protocol_version')} (expected {PROTOCOL_VERSION})"
        )
    if manifest.get("forbidden_sources_used", True) or (
        manifest.get("excluded_reference_sets", []) != list(FORBIDDEN_REFERENCE_PATHS)
    ):
        raise RuntimeError("dataset manifest indicates protected reference sources may have been used")
    splits: dict[str, list[dict[str, Any]]] = {}
    for name in ("train", "val", "test"):
        info = manifest["files"][name]
        path = d / info["file"]
        if not path.exists():
            raise FileNotFoundError(f"missing split file: {path}")
        digest = sha256_file(path)
        if digest != info["sha256"]:
            raise RuntimeError(f"sha256 mismatch for {path}: {digest} != {info['sha256']}")
        splits[name] = read_jsonl(path)
        if len(splits[name]) != int(info["examples"]):
            raise RuntimeError(f"example count mismatch for {path}")
    ctx_info = manifest.get("contextual_typos")
    if isinstance(ctx_info, dict) and ctx_info.get("file"):
        ctx_path = d / str(ctx_info["file"])
        if not ctx_path.exists():
            raise FileNotFoundError(f"missing contextual slice file: {ctx_path}")
        if sha256_file(ctx_path) != ctx_info.get("sha256"):
            raise RuntimeError(f"sha256 mismatch for {ctx_path}")
        ctx_records = read_jsonl(ctx_path)
        if len(ctx_records) != int(ctx_info.get("examples", -1)):
            raise RuntimeError(f"example count mismatch for {ctx_path}")
        for rec in ctx_records:
            if "context" not in rec or rec["token"].casefold() not in rec["context"].casefold():
                raise RuntimeError(f"invalid contextual record in {ctx_path}: {rec!r}")
    fresh_audit = audit_splits(splits)
    if fresh_audit["leakage_free"] is not True:
        raise RuntimeError("dataset failed leakage audit")
    if manifest.get("lexicon_hash"):
        manifest["_verified"] = True
    return splits, manifest
