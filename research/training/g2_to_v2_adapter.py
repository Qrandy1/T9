#!/usr/bin/env python3
"""G4: verified G2 (clean-corpus) -> clean native Neural V2 training inputs.

The adapter consumes exactly the three files of a completed large-pilot G2
directory:
    train.jsonl, validation.jsonl, process_receipt.json

It never downloads data, never reads legacy caches/datasets, never reads the
closed RELEASE_TEST, never uses validation rows to build the vocabulary or
token frequencies, and writes only outside the Git checkout.

Output directory (new, private, outside Git):
    vocab.json          vocabulary with exact language ID blocks (RU then EN)
    train.npz          tokens/doc_starts/doc_langs (train split only)
    validation.npz     tokens/doc_starts/doc_langs (validation split, eval only)
    bridge_receipt.json canonical source/token/config/output receipt
"""
from __future__ import annotations

import argparse
import collections
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import zipfile

import numpy as np
from numpy.lib import format as np_format

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from g4_config import (  # noqa: E402
    ADAPTER_SCHEMA_VERSION,
    BRIDGE_VERSION,
    EN_WORD,
    G4Error,
    RU_WORD,
    SPECIAL_COUNT,
    SPECIAL_TOKENS,
    TOKEN_BOS,
    TOKEN_UNK,
    canonical_bytes,
    check,
    exact_fields,
    is_hex64,
    json_bytes,
    load_config,
    sha256_bytes,
    strict_json,
)

REPO = HERE.parents[1]
NATIVE_DIR = REPO / "research" / "clean-corpus-native"
if str(NATIVE_DIR) not in sys.path:
    sys.path.insert(0, str(NATIVE_DIR))
import intake as native_intake  # noqa: E402

MAX_G2_LINE_BYTES = 1_048_576
MAX_TOKEN_CHARS = 28
RU_RE = re.compile(RU_WORD + r"\Z")
EN_RE = re.compile(EN_WORD + r"\Z")
ID_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,255}\Z")

G2_RECEIPT_FIELDS = {
    "schema_version", "stage", "mode", "intake_sha256", "intake_receipt_sha256",
    "manifest_sha256", "scope_sha256", "train_sha256", "validation_sha256",
    "train_bytes", "validation_bytes", "counts", "sources", "config", "policy",
    "dedup_work", "pilot_admission_sha256", "domain_train_lexical_tokens",
}
G2_ROW_FIELDS = {
    "source_id", "revision", "doc_id", "declared_family_id", "family_id", "lang",
    "source_sha256", "tokens", "token_runs", "split",
}
G2_COUNT_FIELDS = {"records", "groups", "lexical_tokens"}
G2_SOURCE_STATS_FIELDS = {"records", "groups", "lexical_tokens"}
FORBIDDEN_PATH_MARKERS = (
    "release_test", "release-test", "neural-error-detector", "neural_error_detector",
    "neural_cache", "neural_corpora",
)


_TRAIN_MODULE = None


def _load_train_module():
    global _TRAIN_MODULE
    if _TRAIN_MODULE is None:
        path = REPO / "scripts" / "train_neural_lm.py"
        spec = importlib.util.spec_from_file_location("_t9_reference_train_neural_lm", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        _TRAIN_MODULE = module
    return _TRAIN_MODULE


def private_path(value, *, role):
    p = native_intake.absolute(value)
    for part in p.parts:
        low = part.lower()
        check(not any(m in low for m in FORBIDDEN_PATH_MARKERS),
              f"forbidden path component for {role}")
    if p.exists():
        ancestor = p if p.is_dir() else p.parent
    else:
        ancestor = p.parent
    while not ancestor.exists():
        ancestor = ancestor.parent
    with native_intake.safe_directory(ancestor):
        resolved = ancestor.resolve(strict=True)
        check(os.path.normcase(str(resolved)) == os.path.normcase(str(ancestor)),
              f"ambiguous path alias for {role}; use a canonical path")
    return p


def private_path_outside_repo(value, *, role):
    p = private_path(value, role=role)
    resolved_repo = REPO.resolve()
    if p.exists():
        resolved = p if p.is_dir() else p.parent
        candidate = resolved.resolve(strict=True)
        if p.is_file():
            candidate = candidate / p.name
    else:
        resolved = p.parent.resolve(strict=True)
        candidate = resolved / p.name
    check(not candidate.is_relative_to(resolved_repo),
          f"{role} must be outside the Git checkout")
    return p


def _is_int(value):
    return type(value) is int


def _check_counts(obj, where):
    exact_fields(obj, G2_COUNT_FIELDS, where)
    check(_is_int(obj["records"]) and obj["records"] >= 0, where + ": records")
    check(_is_int(obj["groups"]) and obj["groups"] >= 0, where + ": groups")
    lt = exact_fields(obj["lexical_tokens"], ("ru", "en", "total"), where + ".lexical_tokens")
    check(all(_is_int(lt[k]) and lt[k] >= 0 for k in ("ru", "en", "total")),
          where + ": lexical tokens")
    check(lt["ru"] + lt["en"] == lt["total"], where + ": lexical total mismatch")
    return obj


def _check_source_stats(obj, where):
    exact_fields(obj, G2_SOURCE_STATS_FIELDS, where)
    _check_counts(obj, where)
    return obj


def validate_g2_receipt(raw, cfg):
    """Validate the exact G2 large-pilot receipt and return receipt + sha."""
    check(len(raw) <= cfg["adapter"]["max_g2_receipt_bytes"],
          "G2 receipt exceeds configured byte limit")
    rec = strict_json(raw, "G2 receipt")
    exact_fields(rec, G2_RECEIPT_FIELDS, "G2 receipt")
    check(canonical_bytes(rec) == raw, "G2 receipt is not canonical JSONL/JSON")
    check(_is_int(rec["schema_version"]) and rec["schema_version"] == 1
          and rec["stage"] == "G2", "G2 receipt schema/stage")
    check(rec["mode"] in cfg["adapter"]["allowed_g2_modes"],
          "G2 mode is not allowed by this profile")
    for key in ("intake_sha256", "intake_receipt_sha256", "manifest_sha256",
                 "scope_sha256", "train_sha256", "validation_sha256",
                 "pilot_admission_sha256"):
        check(is_hex64(rec[key]), f"G2 receipt invalid {key}")
    check(rec["pilot_admission_sha256"] == rec["scope_sha256"],
          "G2 pilot admission/scope identity mismatch")
    for key in ("train_bytes", "validation_bytes"):
        check(_is_int(rec[key]) and rec[key] > 0, f"G2 receipt invalid {key}")
    check(type(rec["counts"]) is dict and set(rec["counts"]) >= {"train", "validation"},
          "G2 receipt missing split counts")
    _check_counts(rec["counts"]["train"], "G2 counts.train")
    _check_counts(rec["counts"]["validation"], "G2 counts.validation")

    policy = rec["policy"]
    check(type(policy) is dict, "G2 policy must be an object")
    check(policy.get("version") in cfg["adapter"]["allowed_g2_policy_versions"],
          "G2 policy version is not allowed by this profile")
    check(policy.get("real_product_decontamination") is False,
          "G2 policy real_product_decontamination must be false")
    check(policy.get("boundary") == "token_runs_preserve_gap",
          "G2 policy must preserve token runs")

    config = rec["config"]
    check(type(config) is dict, "G2 config must be an object")
    cap = config.get("max_train_lexical_tokens_per_language")
    check(_is_int(cap) and cap > 0, "G2 config missing train token cap")
    check(isinstance(config.get("blocked_5grams"), list)
          and all(is_hex64(x) for x in config["blocked_5grams"]),
          "G2 config blocked_5grams invalid")

    sources = rec["sources"]
    check(isinstance(sources, list) and len(sources) > 0, "G2 sources missing")
    source_keys = set()
    for src in sources:
        check(type(src) is dict, "G2 source entry must be an object")
        check(isinstance(src.get("source_id"), str) and src["source_id"]
              and is_hex64(src.get("revision")), "G2 source identity invalid")
        key = (src["source_id"], src["revision"])
        check(key not in source_keys, "duplicate G2 source")
        source_keys.add(key)
        _check_source_stats(src.get("train"), "G2 source train")
        _check_source_stats(src.get("validation"), "G2 source validation")

    for split in ("train", "validation"):
        records = sum(s[split]["records"] for s in sources)
        ru = sum(s[split]["lexical_tokens"]["ru"] for s in sources)
        en = sum(s[split]["lexical_tokens"]["en"] for s in sources)
        check(records == rec["counts"][split]["records"]
              and ru == rec["counts"][split]["lexical_tokens"]["ru"]
              and en == rec["counts"][split]["lexical_tokens"]["en"],
              f"G2 source {split} counts disagree with top-level counts")
    return rec, sha256_bytes(raw), source_keys


def _token_lang(token):
    if RU_RE.fullmatch(token):
        return "ru"
    if EN_RE.fullmatch(token):
        return "en"
    raise G4Error("G2 token is not a normalized RU/EN lexical form")


def _validate_row(row, split, source_keys):
    exact_fields(row, G2_ROW_FIELDS, "G2 row")
    check(row.get("split") == split, "G2 row split mismatch")
    check(row.get("lang") in ("ru", "en"), "G2 row language invalid")
    for key in ("doc_id", "declared_family_id", "family_id"):
        value = row.get(key)
        check(isinstance(value, str) and bool(ID_RE.fullmatch(value)),
              f"G2 row invalid {key}")
    check(isinstance(row.get("source_id"), str) and row["source_id"]
          and is_hex64(row.get("revision"))
          and (row["source_id"], row["revision"]) in source_keys,
          "G2 row unknown source/revision")
    check(is_hex64(row.get("source_sha256")), "G2 row invalid source_sha256")
    tokens = row.get("tokens")
    check(isinstance(tokens, list) and len(tokens) > 0, "G2 row missing tokens")
    for tok in tokens:
        check(isinstance(tok, str) and 0 < len(tok) <= MAX_TOKEN_CHARS,
              "G2 row token length invalid")
        _token_lang(tok)
    runs = row.get("token_runs")
    check(isinstance(runs, list) and len(runs) > 0, "G2 row missing token_runs")
    flat = []
    for run in runs:
        check(isinstance(run, list) and len(run) > 0, "G2 row empty token run")
        for tok in run:
            check(isinstance(tok, str), "G2 row non-string run token")
            _token_lang(tok)
        flat.extend(run)
    check(flat == tokens, "G2 row token_runs do not flatten to tokens")
    return tokens, runs


def _scan_split(
    path,
    *,
    split,
    rec,
    source_keys,
    forbidden_5grams,
    short_examples,
    collect_counts=False,
    collect_pass1=False,
):
    """Stream and validate one G2 split file against exact receipt bytes/hash."""
    expected_sha = rec[f"{split}_sha256"]
    expected_bytes = rec[f"{split}_bytes"]
    expected_records = rec["counts"][split]["records"]

    stats = {
        "records": 0,
        "runs": 0,
        "lexical_tokens": {"ru": 0, "en": 0, "total": 0},
        "encoded_tokens": 0,
        "families": set(),
        "declared_families": set(),
        "source_doc_keys": set(),
        "exact_hashes": set(),
        "sources": collections.defaultdict(
            lambda: {"records": 0, "lexical_tokens": {"ru": 0, "en": 0, "total": 0}}
        ),
        "source_shas": collections.defaultdict(set),
        "dev_5gram_hits": 0,
        "dev_short_exact_hits": 0,
        "ru_counts": collections.Counter(),
        "en_counts": collections.Counter(),
    }
    seen_doc_keys = set()

    h = hashlib.sha256()
    total_bytes = 0
    with native_intake.safe_input(path) as stream:
        while True:
            raw = stream.readline(MAX_G2_LINE_BYTES + 1)
            if not raw:
                break
            check(len(raw) <= MAX_G2_LINE_BYTES and raw.endswith(b"\n"),
                  "G2 row is oversized or missing LF")
            total_bytes += len(raw)
            check(total_bytes <= expected_bytes, "G2 file exceeds receipt byte count")
            h.update(raw)
            stats["records"] += 1
            check(stats["records"] <= expected_records, "G2 file exceeds receipt row count")
            row = strict_json(raw, "G2 row")
            check(canonical_bytes(row) == raw, "G2 row is not canonical JSON")
            tokens, runs = _validate_row(row, split, source_keys)

            doc_key = (row["source_id"], row["revision"], row["doc_id"], row["lang"])
            check(doc_key not in seen_doc_keys, "duplicate G2 row identity")
            seen_doc_keys.add(doc_key)
            stats["families"].add(row["family_id"])
            stats["declared_families"].add(row["declared_family_id"])
            stats["source_doc_keys"].add((row["source_id"], row["doc_id"]))
            stats["source_shas"][(row["source_id"], row["revision"])].add(row["source_sha256"])
            stats["runs"] += len(runs)

            row_lang_counts = {"ru": 0, "en": 0}
            for tok in tokens:
                lang = _token_lang(tok)
                row_lang_counts[lang] += 1
                if collect_pass1 and collect_counts:
                    (stats["ru_counts"] if lang == "ru" else stats["en_counts"])[tok] += 1
            stats["lexical_tokens"]["ru"] += row_lang_counts["ru"]
            stats["lexical_tokens"]["en"] += row_lang_counts["en"]
            stats["lexical_tokens"]["total"] += len(tokens)
            stats["encoded_tokens"] += len(tokens) + len(runs)  # BOS before every run
            src = stats["sources"][(row["source_id"], row["revision"])]
            src["records"] += 1
            src["lexical_tokens"]["ru"] += row_lang_counts["ru"]
            src["lexical_tokens"]["en"] += row_lang_counts["en"]
            src["lexical_tokens"]["total"] += len(tokens)

            # DEV/validation 5-gram and exact short-example leakage audit.
            if len(tokens) >= 5:
                for i in range(len(tokens) - 4):
                    if tuple(tokens[i:i + 5]) in forbidden_5grams:
                        stats["dev_5gram_hits"] += 1
            for run in runs:
                if " ".join(run) in short_examples:
                    stats["dev_short_exact_hits"] += 1
            if " ".join(tokens) in short_examples:
                stats["dev_short_exact_hits"] += 1
            stats["exact_hashes"].add(
                sha256_bytes(json_bytes(tokens))
            )

    check(stats["records"] == expected_records, "G2 row count differs from receipt")
    check(total_bytes == expected_bytes and h.hexdigest() == expected_sha,
          "G2 split file hash/bytes differ from receipt")
    check(len(stats["families"]) == rec["counts"][split]["groups"],
          "G2 distinct families differ from receipt groups")
    for lang in ("ru", "en"):
        check(stats["lexical_tokens"][lang] == rec["counts"][split]["lexical_tokens"][lang],
              f"G2 {split} {lang} lexical tokens differ from receipt")
    check(stats["dev_5gram_hits"] == 0, "DEV/validation 5-gram leakage detected")
    check(stats["dev_short_exact_hits"] == 0,
          "DEV/validation exact short-example leakage detected")
    return stats


def _encode_split(path, *, split, rec, source_keys, ru_to_id, en_to_id):
    expected_sha = rec[f"{split}_sha256"]
    expected_bytes = rec[f"{split}_bytes"]
    expected_records = rec["counts"][split]["records"]
    h = hashlib.sha256()
    total_bytes = 0
    rows = 0
    unk = 0
    bos = 0
    tokens_out = []
    doc_starts = [0]
    doc_langs = []
    id_counts = collections.Counter()
    with native_intake.safe_input(path) as stream:
        while True:
            raw = stream.readline(MAX_G2_LINE_BYTES + 1)
            if not raw:
                break
            check(len(raw) <= MAX_G2_LINE_BYTES and raw.endswith(b"\n"),
                  "G2 row is oversized or missing LF")
            total_bytes += len(raw)
            check(total_bytes <= expected_bytes, "G2 file exceeds receipt byte count")
            h.update(raw)
            rows += 1
            check(rows <= expected_records, "G2 file exceeds receipt row count")
            row = strict_json(raw, "G2 row")
            check(canonical_bytes(row) == raw, "G2 row is not canonical JSON")
            tokens, runs = _validate_row(row, split, source_keys)
            for run in runs:
                tokens_out.append(TOKEN_BOS)
                bos += 1
                id_counts[TOKEN_BOS] += 1
                for tok in run:
                    if RU_RE.fullmatch(tok):
                        tid = ru_to_id.get(tok)
                    else:
                        tid = en_to_id.get(tok)
                    if tid is None:
                        tid = TOKEN_UNK
                        unk += 1
                    tokens_out.append(tid)
                    id_counts[tid] += 1
            doc_starts.append(len(tokens_out))
            doc_langs.append(0 if row["lang"] == "ru" else 1)
    check(rows == expected_records, "G2 row count differs from receipt")
    check(total_bytes == expected_bytes and h.hexdigest() == expected_sha,
          "G2 split hash changed before encoding")
    tokens_arr = np.asarray(tokens_out, dtype=np.int32)
    starts_arr = np.asarray(doc_starts, dtype=np.int64)
    langs_arr = np.asarray(doc_langs, dtype=np.uint8)
    check(len(tokens_arr) > 0 and len(starts_arr) == len(langs_arr) + 1,
          "encoded split is empty or inconsistent")
    return {
        "tokens": tokens_arr,
        "doc_starts": starts_arr,
        "doc_langs": langs_arr,
        "records": rows,
        "encoded_tokens": int(len(tokens_arr)),
        "unk_tokens": unk,
        "bos_tokens": bos,
        "id_counts": id_counts,
    }


def _save_npz_exclusive(path, arrays):
    """Write a deterministic NPZ archive (fixed zip metadata, sorted keys)."""
    with path.open("xb") as f:
        with zipfile.ZipFile(f, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as zf:
            for name in sorted(arrays):
                buf = io.BytesIO()
                np_format.write_array(buf, np.ascontiguousarray(arrays[name]), allow_pickle=False)
                info = zipfile.ZipInfo(name + ".npy", date_time=(1980, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_STORED
                info.external_attr = 0o600 << 16
                zf.writestr(info, buf.getvalue())
        f.flush()
        os.fsync(f.fileno())


def _cleanup_g4_stage(stage):
    for name in ("vocab.json", "train.npz", "validation.npz", "bridge_receipt.json"):
        p = stage / name
        try:
            if not p.exists():
                continue
            st = p.lstat()
            check((not p.is_symlink()) and not (getattr(st, "st_file_attributes", 0) & 0x400),
                  "unexpected staged object, manual cleanup required")
            p.unlink()
        except FileNotFoundError:
            continue
    stage.rmdir()


def _source_receipts(rec, train_stats, validation_stats):
    out = []
    for src in rec["sources"]:
        key = (src["source_id"], src["revision"])
        tr = train_stats["sources"].get(key)
        va = validation_stats["sources"].get(key)
        check(tr is not None or va is not None, "G2 source has no output rows")
        check(
            (tr or {"records": 0})["records"] == src["train"]["records"]
            and (va or {"records": 0})["records"] == src["validation"]["records"]
            and (tr or {"lexical_tokens": {"ru": 0, "en": 0, "total": 0}})["lexical_tokens"]
            == src["train"]["lexical_tokens"]
            and (va or {"lexical_tokens": {"ru": 0, "en": 0, "total": 0}})["lexical_tokens"]
            == src["validation"]["lexical_tokens"],
            "G2 actual per-source rows disagree with receipt",
        )
        out.append({
            "source_id": src["source_id"],
            "revision": src["revision"],
            "train_records": (tr or {"records": 0})["records"],
            "train_lexical_tokens": (tr or {"lexical_tokens": {"ru": 0, "en": 0, "total": 0}})["lexical_tokens"],
            "validation_records": (va or {"records": 0})["records"],
            "validation_lexical_tokens": (va or {"lexical_tokens": {"ru": 0, "en": 0, "total": 0}})["lexical_tokens"],
            "source_sha256": sorted(
                set(train_stats["source_shas"].get(key, set()))
                | set(validation_stats["source_shas"].get(key, set()))
            ),
        })
    return out


def _split_summary(split_stats, encoded):
    return {
        "records": split_stats["records"],
        "runs": split_stats["runs"],
        "families": len(split_stats["families"]),
        "lexical_tokens": dict(split_stats["lexical_tokens"]),
        "encoded_tokens": int(encoded["encoded_tokens"]),
        "bos_tokens": int(encoded["bos_tokens"]),
        "unk_tokens": int(encoded["unk_tokens"]),
    }


def adapt(g2_dir, output_dir, config_path, *, verbose=True):
    cfg, config_sha = load_config(config_path)
    g2_dir = private_path_outside_repo(g2_dir, role="G2 input")
    out = private_path_outside_repo(output_dir, role="G4 output")
    check(g2_dir.is_dir(), "G2 input directory not found")
    with native_intake.safe_directory(g2_dir):
        names = set(os.listdir(g2_dir))
    check(names == {"train.jsonl", "validation.jsonl", "process_receipt.json"},
          "G2 directory must contain exactly train.jsonl, validation.jsonl, process_receipt.json")
    check(not out.exists() and not out.is_symlink(), "G4 output must be a new directory")
    check(not out.is_relative_to(g2_dir) and not g2_dir.is_relative_to(out),
          "G4 output and G2 input must be disjoint")

    rec_path = g2_dir / "process_receipt.json"
    raw_rec = native_intake.safe_read(rec_path, cfg["adapter"]["max_g2_receipt_bytes"])
    rec, receipt_sha, source_keys = validate_g2_receipt(raw_rec, cfg)

    reference = _load_train_module()
    forbidden_5grams, short_examples = reference.load_benchmark_decontam_sets(str(REPO))
    filter_hash = reference.compute_decontam_filter_hash(str(REPO))

    train_stats = _scan_split(
        g2_dir / "train.jsonl", split="train", rec=rec, source_keys=source_keys,
        forbidden_5grams=forbidden_5grams, short_examples=short_examples,
        collect_counts=True, collect_pass1=True,
    )
    validation_stats = _scan_split(
        g2_dir / "validation.jsonl", split="validation", rec=rec, source_keys=source_keys,
        forbidden_5grams=forbidden_5grams, short_examples=short_examples,
    )

    for field in ("families", "declared_families", "source_doc_keys", "exact_hashes"):
        check(not (train_stats[field] & validation_stats[field]),
              f"train/validation leakage detected in {field}")

    hard_cap = cfg["adapter"]["train_token_hard_cap_per_language"]
    target = cfg["adapter"]["train_token_target_per_language"]
    for lang in ("ru", "en"):
        actual = train_stats["lexical_tokens"][lang]
        check(actual > 0, f"no train tokens for language {lang}")
        if hard_cap is not None:
            check(actual <= hard_cap[lang],
                  f"train {lang} tokens exceed configured hard cap "
                  f"({hard_cap[lang]}); refusing instead of silently truncating")
    target_shortfall = None
    if target is not None:
        target_shortfall = {
            lang: max(0, target[lang] - train_stats["lexical_tokens"][lang])
            for lang in ("ru", "en")
        }

    # Vocabulary is built strictly from the train split.
    ru_cap = cfg["adapter"]["vocab_caps"]["ru"]
    en_cap = cfg["adapter"]["vocab_caps"]["en"]
    ru_vocab = [w for w, _ in sorted(train_stats["ru_counts"].items(),
                                      key=lambda kv: (-kv[1], kv[0]))[:ru_cap]]
    en_vocab = [w for w, _ in sorted(train_stats["en_counts"].items(),
                                      key=lambda kv: (-kv[1], kv[0]))[:en_cap]]
    check(len(ru_vocab) > 0 and len(en_vocab) > 0,
          "vocabulary must contain both RU and EN forms")
    words = SPECIAL_TOKENS + ru_vocab + en_vocab
    check(len(set(words)) == len(words), "vocabulary contains duplicates")
    ru_to_id = {w: SPECIAL_COUNT + i for i, w in enumerate(ru_vocab)}
    en_to_id = {w: SPECIAL_COUNT + len(ru_vocab) + i for i, w in enumerate(en_vocab)}
    ru_count = len(ru_vocab)
    en_count = len(en_vocab)
    vocab_size = len(words)
    vocab_order_sha = sha256_bytes(
        "".join(w + "\n" for w in words).encode("utf-8")
    )

    train_enc = _encode_split(
        g2_dir / "train.jsonl", split="train", rec=rec, source_keys=source_keys,
        ru_to_id=ru_to_id, en_to_id=en_to_id,
    )
    validation_enc = _encode_split(
        g2_dir / "validation.jsonl", split="validation", rec=rec, source_keys=source_keys,
        ru_to_id=ru_to_id, en_to_id=en_to_id,
    )

    for key in ("ru_counts", "en_counts"):
        train_stats.pop(key, None)
    train_out = _split_summary(train_stats, train_enc)
    validation_out = _split_summary(validation_stats, validation_enc)
    check(train_out["lexical_tokens"] == {"ru": train_stats["lexical_tokens"]["ru"],
                                           "en": train_stats["lexical_tokens"]["en"],
                                           "total": train_stats["lexical_tokens"]["total"]},
          "internal train summary mismatch")

    with native_intake.safe_directory(out.parent):
        check(not os.path.lexists(out), "G4 output must be a new directory")
        stage = Path(tempfile.mkdtemp(prefix="." + out.name + ".partial-", dir=out.parent))
        try:
            with native_intake.safe_directory(stage):
                vocab_obj = {
                    "schema_version": 1,
                    "bridge_version": BRIDGE_VERSION,
                    "profile": cfg["profile"],
                    "special_tokens": SPECIAL_TOKENS,
                    "special_count": SPECIAL_COUNT,
                    "ru_count": ru_count,
                    "en_count": en_count,
                    "vocab_size": vocab_size,
                    "ru_start": SPECIAL_COUNT,
                    "en_start": SPECIAL_COUNT + ru_count,
                    "vocab_order_sha256": vocab_order_sha,
                    "train_only": True,
                    "train_token_id_counts": [
                        int(train_enc["id_counts"].get(i, 0)) for i in range(vocab_size)
                    ],
                    "words": words,
                }
                vocab_bytes = canonical_bytes(vocab_obj)
                with (stage / "vocab.json").open("xb") as f:
                    f.write(vocab_bytes)
                    f.flush()
                    os.fsync(f.fileno())
                _save_npz_exclusive(stage / "train.npz", {
                    "tokens": train_enc["tokens"],
                    "doc_starts": train_enc["doc_starts"],
                    "doc_langs": train_enc["doc_langs"],
                })
                _save_npz_exclusive(stage / "validation.npz", {
                    "tokens": validation_enc["tokens"],
                    "doc_starts": validation_enc["doc_starts"],
                    "doc_langs": validation_enc["doc_langs"],
                })

                outputs = {}
                for name in ("vocab.json", "train.npz", "validation.npz"):
                    size, digest = native_intake.file_digest(stage / name)
                    outputs[name] = {"bytes": size, "sha256": digest}

                # Re-check upstream bytes before committing.
                check(native_intake.safe_read(rec_path, cfg["adapter"]["max_g2_receipt_bytes"]) == raw_rec,
                      "G2 receipt changed during adaptation")
                for split in ("train", "validation"):
                    check(native_intake.file_digest(g2_dir / (split + ".jsonl"))
                          == (rec[f"{split}_bytes"], rec[f"{split}_sha256"]),
                          f"G2 {split} changed during adaptation")
                with native_intake.safe_directory(g2_dir):
                    check(set(os.listdir(g2_dir)) ==
                          {"train.jsonl", "validation.jsonl", "process_receipt.json"},
                          "G2 inventory changed during adaptation")

                corpus_identity = sha256_bytes(canonical_bytes({
                    "bridge_version": BRIDGE_VERSION,
                    "profile": cfg["profile"],
                    "g2_receipt_sha256": receipt_sha,
                    "g2_train_sha256": rec["train_sha256"],
                    "g2_validation_sha256": rec["validation_sha256"],
                    "vocab_order_sha256": vocab_order_sha,
                    "adapter_config": cfg["adapter"],
                    "architecture": cfg["architecture"],
                }))
                receipt = {
                    "schema_version": ADAPTER_SCHEMA_VERSION,
                    "stage": "G4",
                    "bridge_version": BRIDGE_VERSION,
                    "status": "adapter_complete_not_trained",
                    "profile": cfg["profile"],
                    "config_sha256": config_sha,
                    "adapter_config": cfg["adapter"],
                    "architecture": cfg["architecture"],
                    "input": {
                        "g2_receipt_sha256": receipt_sha,
                        "g2_mode": rec["mode"],
                        "g2_policy_version": rec["policy"]["version"],
                        "g2_manifest_sha256": rec["manifest_sha256"],
                        "g2_scope_sha256": rec["scope_sha256"],
                        "g2_pilot_admission_sha256": rec["pilot_admission_sha256"],
                        "g2_intake_sha256": rec["intake_sha256"],
                        "g2_intake_receipt_sha256": rec["intake_receipt_sha256"],
                        "g2_train_sha256": rec["train_sha256"],
                        "g2_train_bytes": rec["train_bytes"],
                        "g2_validation_sha256": rec["validation_sha256"],
                        "g2_validation_bytes": rec["validation_bytes"],
                        "g2_config_max_train_lexical_tokens_per_language":
                            rec["config"]["max_train_lexical_tokens_per_language"],
                        "g2_counts": rec["counts"],
                    },
                    "sources": _source_receipts(rec, train_stats, validation_stats),
                    "vocab": {
                        "special_count": SPECIAL_COUNT,
                        "ru_count": ru_count,
                        "en_count": en_count,
                        "vocab_size": vocab_size,
                        "ru_start": SPECIAL_COUNT,
                        "en_start": SPECIAL_COUNT + ru_count,
                        "ru_vocab_cap": ru_cap,
                        "en_vocab_cap": en_cap,
                        "vocab_order_sha256": vocab_order_sha,
                        "built_from": "train_split_only",
                        "validation_used_for_vocab_or_freq": False,
                    },
                    "train": {
                        **train_out,
                        "target_per_language": target,
                        "hard_cap_per_language": hard_cap,
                        "target_shortfall_per_language": target_shortfall,
                    },
                    "validation": {
                        **validation_out,
                        "role": "eval_only_never_vocab_or_freq",
                    },
                    "dev_decontamination": {
                        "method": "train_neural_lm.load_benchmark_decontam_sets",
                        "filter_hash": filter_hash,
                        "forbidden_5gram_count": len(forbidden_5grams),
                        "short_example_count": len(short_examples),
                        "train_5gram_hits": 0,
                        "validation_5gram_hits": 0,
                        "train_short_exact_hits": 0,
                        "validation_short_exact_hits": 0,
                        "closed_release_test_read": False,
                    },
                    "gates": {
                        "network_used": False,
                        "legacy_dataset_used": False,
                        "old_cache_used": False,
                        "validation_used_for_vocab_or_freq": False,
                        "checkpoint_loaded": False,
                        "trained": False,
                        "quality_claim": False,
                        "production_replacement_allowed": False,
                    },
                    "outputs": outputs,
                    "corpus_identity_sha256": corpus_identity,
                }
                body = canonical_bytes(receipt)
                with (stage / "bridge_receipt.json").open("xb") as f:
                    f.write(body)
                    f.flush()
                    os.fsync(f.fileno())
            native_intake.publish_output(stage, out)
            if verbose:
                print(json.dumps({
                    "status": "g4-adapter-complete",
                    "profile": cfg["profile"],
                    "bridge_receipt_sha256": sha256_bytes(body),
                    "corpus_identity_sha256": corpus_identity,
                    "vocab_size": vocab_size,
                    "ru_count": ru_count,
                    "en_count": en_count,
                    "train": train_out,
                    "validation": validation_out,
                }, ensure_ascii=False, sort_keys=True))
            return receipt
        except BaseException:
            if stage.is_dir():
                try:
                    _cleanup_g4_stage(stage)
                except Exception:
                    pass
            raise


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--g2-dir", required=True, help="G2 output directory (3 exact files)")
    parser.add_argument("--output", required=True, help="new G4 output directory outside Git")
    parser.add_argument("--config", required=True, help="research/training/configs/*.json")
    args = parser.parse_args(argv)
    try:
        adapt(args.g2_dir, args.output, args.config)
        return 0
    except (G4Error, OSError, ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        # Never echo raw corpus rows or private paths.
        msg = str(exc) if isinstance(exc, G4Error) else type(exc).__name__
        print("G4 adapter refused: " + msg, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
