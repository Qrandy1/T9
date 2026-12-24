#!/usr/bin/env python3
"""Separate post-G2 admission and clean RU Verb -> Object T9NG v2 builder.

This module is additive: it does not modify the native G1-G3 pipeline, its
code maps, receipts or verified files.  It explicitly admits an exact future
*real* G2 output only through a pinned owner scope for RU POS/VO derivation
(plus a clearly separated synthetic-integration test mode).  It builds two
profiles from the same G2 train split in one run:

* ``without_vo`` - unchanged clean G3 bi/tri candidate (VO explicitly zero);
* ``with_vo``    - the same clean G3 construction plus the pinned train-only
                   OpenCorpora RU Verb -> Object block.

Validation is never parsed into counts.  Legacy binaries/weights/morphology
and old/disputed VO are never read; a clean G3 base containing any VO is
refused.  No model training, distribution or production replacement occurs.
"""
from __future__ import annotations

import argparse
import collections
from datetime import datetime
import gzip
import hashlib
import io
import json
import re
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

import intake as i
import ngrams as g3
import vo_adapter as vo

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

SCHEMA_VERSION = 1
STAGE = "post-G2-VO"
ADAPTER_ID = "clean-post-g2-ru-vo-v1"
REAL_SCOPE_DECISION = "owner-approved-clean-ru-pos-vo-post-g2"
SYNTHETIC_SCOPE_DECISION = "synthetic-integration-only-not-real"
SYNTHETIC_MODE = "synthetic"
REAL_MODES = (
    "real-unpc-large-pilot",
    "real-tatoeba-common-voice-diagnostic",
    "real-tatoeba-pilot",
)
ALLOWED_REAL_SOURCES = frozenset((
    "opus-unpc-v1.0-en-ru-raw-xces",
    "tatoeba-cc0-originals-ru-en",
    "common-voice-ru-sentence-collector",
))
MODE_REQUIRED_SOURCES = {
    "real-unpc-large-pilot": frozenset(("opus-unpc-v1.0-en-ru-raw-xces",)),
    "real-tatoeba-common-voice-diagnostic": frozenset((
        "tatoeba-cc0-originals-ru-en", "common-voice-ru-sentence-collector")),
    "real-tatoeba-pilot": frozenset(("tatoeba-cc0-originals-ru-en",)),
}
ALLOWED_SCOPE = ["ru_pos_vo_train_only"]
DENIED_SCOPE = [
    "distribution", "g4_training", "legacy_vo_reuse", "model_training",
    "morphology_export", "production_replacement", "validation_counts",
]
SCOPE_FIELDS = (
    "schema_version", "decision", "admission_kind", "mode",
    "g2_receipt_sha256", "g2_receipt_bytes",
    "train_sha256", "train_bytes", "validation_sha256", "validation_bytes",
    "manifest_sha256", "g2_scope_sha256", "pilot_admission_sha256", "intake_sha256",
    "sources_sha256", "config_sha256", "source_ids", "pos_dependency",
    "allowed_scope", "denied_scope", "approved_at_utc",
)
MAX_RECEIPT = 4 * 1024 * 1024
MAX_SCOPE = 2 * 1024 * 1024
MAX_T9NG_RAW = 64 * 1024 * 1024
UTC_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\Z", re.ASCII)
SOURCE_ID_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}\Z", re.ASCII)
ARTIFACTS = ("ru_dict.txt.gz", "en_dict.txt.gz", "observed_forms.tsv",
             "raw_bigrams.tsv", "raw_trigrams.tsv")


class PostG2Error(ValueError):
    """Fail-closed post-G2 admission/build error."""


def require(condition, detail):
    if not condition:
        raise PostG2Error(detail)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def _valid_sha(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def _nonneg_int(value):
    return type(value) is int and value >= 0


def _positive_int(value):
    return type(value) is int and value > 0


def _read_canonical(path, limit, what):
    raw = i.safe_read(path, limit)
    obj = g3.strict_json(raw)
    require(g3.canonical_json(obj) == raw, what + " must be canonical JSON")
    return obj, raw


def _file_sha(path):
    return sha(i.safe_read(path, limit=i.MAX_METADATA))


def _dependency_scope_view(dependency):
    return {
        "id": dependency["id"],
        "package": dependency["package"],
        "version": dependency["version"],
        "data_license": dependency["data_license"],
        "data_manifest_sha256": dependency["data_manifest_sha256"],
        "code_package": dependency["code_package"],
        "code_version": dependency["code_version"],
        "code_license": dependency["code_license"],
    }


def _identity(admission_kind, mode):
    if admission_kind == "synthetic-integration":
        require(mode == SYNTHETIC_MODE,
                "explicit synthetic integration requires a synthetic G2 receipt")
        return SYNTHETIC_SCOPE_DECISION
    require(admission_kind == "real", "unknown admission kind")
    require(mode in REAL_MODES, "unknown or unadmitted real G2 mode")
    return REAL_SCOPE_DECISION


def _validate_sources_and_config(receipt, admission_kind, mode):
    sources = receipt.get("sources")
    require(type(sources) is list and bool(sources), "G2 receipt lacks sources")
    counts = receipt.get("counts")
    require(type(counts) is dict, "G2 receipt lacks counts")
    train_totals = {"records": 0, "lexical_tokens": {"ru": 0, "en": 0, "total": 0}}
    val_totals = {"records": 0, "lexical_tokens": {"ru": 0, "en": 0, "total": 0}}
    seen = set()
    ids = set()
    for entry in sources:
        require(type(entry) is dict, "invalid G2 source entry")
        sid, rev = entry.get("source_id"), entry.get("revision")
        require(isinstance(sid, str) and SOURCE_ID_RE.fullmatch(sid) is not None,
                "invalid G2 source_id")
        if admission_kind == "real":
            require(_valid_sha(rev), "real G2 source revision must be SHA-256")
        else:
            require(isinstance(rev, str) and 0 < len(rev) <= 128, "invalid source revision")
        require((sid, rev) not in seen, "duplicate G2 source/revision")
        seen.add((sid, rev))
        ids.add(sid)
        for split, totals in (("train", train_totals), ("validation", val_totals)):
            stat = entry.get(split)
            require(type(stat) is dict, "G2 source lacks " + split + " stats")
            records = stat.get("records")
            require(_nonneg_int(records), "invalid G2 source records")
            lexical = stat.get("lexical_tokens")
            require(type(lexical) is dict and set(lexical) == {"ru", "en", "total"} and
                    all(_nonneg_int(lexical[k]) for k in ("ru", "en", "total")) and
                    lexical["ru"] + lexical["en"] == lexical["total"],
                    "invalid G2 source lexical counts")
            totals["records"] += records
            for key in ("ru", "en", "total"):
                totals["lexical_tokens"][key] += lexical[key]

    for split, totals in (("train", train_totals), ("validation", val_totals)):
        declared = counts[split]
        require(totals["records"] == declared["records"] and
                totals["lexical_tokens"] == declared["lexical_tokens"],
                "G2 source accounting mismatch for " + split)

    if admission_kind == "real":
        required = MODE_REQUIRED_SOURCES[mode]
        require(required <= ids, "G2 receipt lacks required real source for mode")
        require(ids <= ALLOWED_REAL_SOURCES, "unknown source for real G2 mode")
    else:
        require(all(sid.startswith("synthetic") for sid in ids),
                "synthetic integration sources must be synthetic-named")

    config = receipt.get("config")
    require(type(config) is dict, "G2 receipt lacks config")
    require("blocked_5grams" in config and "blocked_dev_exact_sha256" in config,
            "G2 config lacks DEV exclusion fields")
    require(all(_valid_sha(v) for v in config.get("blocked_5grams", [])) and
            config.get("blocked_5grams") == sorted(set(config.get("blocked_5grams", []))),
            "invalid config blocked_5grams")
    require(all(_valid_sha(v) for v in config.get("blocked_dev_exact_sha256", [])) and
            config.get("blocked_dev_exact_sha256") ==
            sorted(set(config.get("blocked_dev_exact_sha256", []))),
            "invalid config blocked_dev_exact_sha256")
    seed, vp = config.get("seed"), config.get("validation_percent")
    posting, max_db = config.get("posting_limit"), config.get("max_db_bytes")
    min_tokens = config.get("min_lang_tokens_per_split")
    cap = config.get("max_train_lexical_tokens_per_language")
    require(_nonneg_int(seed) and seed < 2**64, "invalid G2 config seed")
    require(type(vp) is int and 1 <= vp <= 99, "invalid G2 config validation_percent")
    require(type(posting) is int and 1 <= posting <= 65536, "invalid G2 config posting_limit")
    require(type(max_db) is int and 16 * 1024**2 <= max_db <= 256 * 1024**3,
            "invalid G2 config max_db_bytes")
    require(_positive_int(min_tokens), "invalid G2 config min_lang_tokens_per_split")
    require(_positive_int(cap), "missing G2 pilot train cap")
    training = counts["train"]["lexical_tokens"]
    for lang in ("ru", "en"):
        require(training[lang] <= cap, "G2 train count exceeds config cap")

    if mode == "real-unpc-large-pilot":
        domain_caps = config.get("domain_caps")
        source_domains = config.get("source_domains")
        require(type(domain_caps) is dict and bool(domain_caps) and
                all(isinstance(k, str) and _positive_int(v) for k, v in domain_caps.items()),
                "missing/invalid G2 domain_caps")
        require(type(source_domains) is dict and set(source_domains) == ids and
                all(isinstance(v, str) and v in domain_caps for v in source_domains.values()),
                "missing/invalid G2 source_domains")
        spend = receipt.get("domain_train_lexical_tokens")
        require(type(spend) is dict and set(spend) == set(domain_caps),
                "missing G2 domain train counts")
        for domain, row in spend.items():
            require(type(row) is dict and set(row) == {"ru", "en", "total"} and
                    all(_nonneg_int(row[k]) for k in ("ru", "en", "total")) and
                    row["ru"] + row["en"] == row["total"],
                    "invalid domain train count")
            for lang in ("ru", "en"):
                require(row[lang] <= domain_caps[domain],
                        "G2 domain train count exceeds cap")
                require(row[lang] <= cap, "G2 domain count exceeds global cap")
        for lang in ("ru", "en"):
            require(sum(spend[d][lang] for d in domain_caps) == training[lang],
                    "G2 domain train counts do not sum to train totals")
    return sorted(ids), sha(g3.canonical_json(sources)), sha(g3.canonical_json(config))


def _validate_scope(scope, scope_raw, scope_pin, admission_kind, mode,
                    receipt, receipt_raw, dependency):
    require(_valid_sha(scope_pin), "invalid owner scope SHA-256 pin")
    require(sha(scope_raw) == scope_pin, "owner scope SHA-256 pin mismatch")
    require(type(scope) is dict, "owner scope must be an object")
    require(set(scope) == set(SCOPE_FIELDS), "owner scope fields mismatch")
    require(type(scope["schema_version"]) is int and scope["schema_version"] == SCHEMA_VERSION,
            "unsupported owner scope schema_version")
    require(scope["decision"] == _identity(admission_kind, mode),
            "owner scope decision mismatch")
    require(scope["admission_kind"] == admission_kind,
            "owner scope admission_kind mismatch")
    require(scope["mode"] == mode, "owner scope mode mismatch")
    require(scope["allowed_scope"] == ALLOWED_SCOPE and
            scope["denied_scope"] == DENIED_SCOPE, "owner scope scope-list mismatch")
    require(type(scope["approved_at_utc"]) is str and
            UTC_RE.fullmatch(scope["approved_at_utc"]) is not None,
            "invalid owner scope approved_at_utc")
    try:
        datetime.strptime(scope["approved_at_utc"], "%Y-%m-%dT%H:%M:%SZ")
    except ValueError as exc:
        raise PostG2Error("invalid owner scope approved_at_utc") from exc
    require(scope["pos_dependency"] == _dependency_scope_view(dependency),
            "owner scope POS dependency pin mismatch")
    require(type(scope["source_ids"]) is list and
            scope["source_ids"] == sorted(set(scope["source_ids"])) and
            all(isinstance(x, str) and SOURCE_ID_RE.fullmatch(x) for x in scope["source_ids"]),
            "invalid owner scope source_ids")
    for field in ("train_sha256", "validation_sha256", "manifest_sha256",
                  "g2_scope_sha256", "pilot_admission_sha256", "intake_sha256",
                  "sources_sha256", "config_sha256"):
        require(_valid_sha(scope[field]), "invalid owner scope " + field)
    require(_positive_int(scope["g2_receipt_bytes"]) and
            scope["g2_receipt_sha256"] == sha(receipt_raw) and
            scope["g2_receipt_bytes"] == len(receipt_raw) and
            scope["train_sha256"] == receipt["train_sha256"] and
            scope["train_bytes"] == receipt["train_bytes"] and
            scope["validation_sha256"] == receipt["validation_sha256"] and
            scope["validation_bytes"] == receipt["validation_bytes"] and
            scope["manifest_sha256"] == receipt["manifest_sha256"] and
            scope["g2_scope_sha256"] == receipt["scope_sha256"] and
            scope["pilot_admission_sha256"] == receipt["pilot_admission_sha256"] and
            scope["intake_sha256"] == receipt["intake_sha256"],
            "owner scope/G2 receipt identity mismatch")
    # Scope contents are bound to the exact receipt-level source/config payloads.
    require(scope["sources_sha256"] == sha(g3.canonical_json(receipt["sources"])) and
            scope["config_sha256"] == sha(g3.canonical_json(receipt["config"])),
            "owner scope source/config digest mismatch")
    require(scope["source_ids"] == sorted({x["source_id"] for x in receipt["sources"]}),
            "owner scope source_ids mismatch")
    require(scope_pin not in {
        sha(receipt_raw), receipt["manifest_sha256"], receipt["scope_sha256"],
        receipt["pilot_admission_sha256"], receipt["train_sha256"],
        receipt["validation_sha256"],
    }, "owner scope must be separate from G2 admission/receipt")
    return scope


class G2Gate:
    """Minimal pilot gate for unchanged ngrams.run (VO disabled base profile)."""

    def __init__(self, admission):
        self.mode = admission.mode
        self._raw = admission.receipt_raw
        self._admission = admission

    def validate_g2(self, receipt):
        require(g3.canonical_json(receipt) == self._raw,
                "G2 receipt changed after admission")
        return None


class Admission:
    def __init__(self, g2_dir, scope_path, scope_pin, *, synthetic_integration=False):
        self.synthetic = bool(synthetic_integration)
        self.admission_kind = "synthetic-integration" if self.synthetic else "real"
        self.real = not self.synthetic
        self.dependency = vo.verify_dependency()
        self.g2_dir = i.absolute(g2_dir)
        self.scope_path = i.absolute(scope_path)
        self.scope_pin = scope_pin
        require(_valid_sha(scope_pin), "invalid owner scope SHA-256 pin")
        require(not self.scope_path.is_relative_to(self.g2_dir),
                "owner scope must be a separate file outside the G2 directory")
        with i.safe_directory(self.g2_dir):
            require({p.name for p in self.g2_dir.iterdir()} ==
                    {"process_receipt.json", "train.jsonl", "validation.jsonl"},
                    "unexpected G2 directory inventory")
            raw = i.safe_read(self.g2_dir / "process_receipt.json", limit=MAX_RECEIPT)
            receipt = g3.strict_json(raw)
            require(g3.canonical_json(receipt) == raw,
                    "G2 process receipt must be canonical JSON")
            require(type(receipt) is dict and
                    type(receipt.get("schema_version")) is int and
                    receipt.get("schema_version") == 1 and
                    receipt.get("stage") == "G2", "invalid G2 receipt header")
            mode = receipt.get("mode")
            require(isinstance(mode, str), "invalid G2 mode")
            own_decision = _identity(self.admission_kind, mode)
            for field in ("manifest_sha256", "scope_sha256", "pilot_admission_sha256",
                          "intake_sha256", "intake_receipt_sha256",
                          "train_sha256", "validation_sha256"):
                require(_valid_sha(receipt.get(field)), "invalid G2 " + field)
            for field in ("train_bytes", "validation_bytes"):
                require(_positive_int(receipt.get(field)), "invalid G2 " + field)
            counts = receipt.get("counts")
            require(type(counts) is dict, "G2 receipt lacks counts")
            train_declared = g3.counts_obj(counts.get("train"), "train")
            val_declared = g3.counts_obj(counts.get("validation"), "validation")
            require(train_declared["records"] > 0 and
                    train_declared["lexical_tokens"]["total"] > 0 and
                    val_declared["records"] > 0 and
                    val_declared["lexical_tokens"]["total"] > 0,
                    "empty G2 train or validation split")
            policy = receipt.get("policy")
            require(type(policy) is dict and
                    policy.get("boundary") == "token_runs_preserve_gap",
                    "G2 boundary policy missing")
            source_ids, sources_sha, config_sha = _validate_sources_and_config(
                receipt, self.admission_kind, mode)
            for split in ("train", "validation"):
                path = self.g2_dir / (split + ".jsonl")
                got = i.file_digest(path, limit=max(1, receipt[split + "_bytes"]))
                require(got == (receipt[split + "_bytes"], receipt[split + "_sha256"]),
                        "G2 " + split + " SHA-256/size mismatch")

        scope_raw = i.safe_read(self.scope_path, limit=MAX_SCOPE)
        scope = g3.strict_json(scope_raw)
        require(g3.canonical_json(scope) == scope_raw,
                "owner scope must be canonical JSON")
        scope = _validate_scope(scope, scope_raw, scope_pin, self.admission_kind,
                                mode, receipt, raw, self.dependency)
        require(scope["decision"] == own_decision, "owner scope decision mismatch")
        self.mode = mode
        self.receipt = receipt
        self.receipt_raw = raw
        self.receipt_sha = sha(raw)
        self.receipt_bytes = len(raw)
        self.scope = scope
        self.scope_raw = scope_raw
        self.scope_sha = sha(scope_raw)
        self.scope_bytes = len(scope_raw)
        self.train_counts = train_declared
        self.validation_counts = val_declared
        self.gate = G2Gate(self)

    def assert_unchanged(self):
        require(i.safe_read(self.g2_dir / "process_receipt.json", limit=MAX_RECEIPT) ==
                self.receipt_raw, "G2 receipt changed before publication")
        for split in ("train", "validation"):
            expected = (self.receipt[split + "_bytes"], self.receipt[split + "_sha256"])
            got = i.file_digest(self.g2_dir / (split + ".jsonl"),
                                limit=max(1, self.receipt[split + "_bytes"]))
            require(got == expected, "G2 " + split + " changed before publication")
        require(i.safe_read(self.scope_path, limit=MAX_SCOPE) == self.scope_raw,
                "owner scope changed before publication")


def _artifact_records(profile_dir, has_binary):
    names = set(ARTIFACTS) | ({"ngrams.bin.gz"} if has_binary else set())
    records = {}
    for name in sorted(names):
        path = profile_dir / name
        size, digest = i.file_digest(path, limit=i.MAX_ARTIFACT)
        record = {"sha256": digest, "bytes": size}
        if name.endswith("_dict.txt.gz"):
            h, n = hashlib.sha256(), 0
            with i.safe_input(path) as compressed, \
                    gzip.GzipFile(fileobj=compressed, mode="rb") as gz:
                for chunk in iter(lambda: gz.read(1024 * 1024), b""):
                    h.update(chunk)
                    n += len(chunk)
            record.update(raw_sha256=h.hexdigest(), raw_bytes=n)
        records[name] = record
    return records


def _read_profile(profile_dir):
    profile_dir = i.absolute(profile_dir)
    with i.safe_directory(profile_dir):
        names = {p.name for p in profile_dir.iterdir()}
        allowed = set(ARTIFACTS) | {"ngrams.bin.gz", "ngram_receipt.json"}
        require(set(ARTIFACTS) | {"ngram_receipt.json"} <= names <= allowed,
                "unexpected G3 profile inventory")
        receipt, raw = _read_canonical(profile_dir / "ngram_receipt.json",
                                       MAX_RECEIPT, "profile receipt")
        has_binary = "ngrams.bin.gz" in names
        records = _artifact_records(profile_dir, has_binary)
        require(records == receipt.get("artifacts"),
                "profile artifact hashes do not match receipt")
        return receipt, raw, records, has_binary


def _read_t9ng(profile_dir):
    compressed = i.safe_read(profile_dir / "ngrams.bin.gz", limit=g3.MAX_GZ_BYTES)
    with gzip.GzipFile(fileobj=io.BytesIO(compressed)) as gz:
        raw = gz.read(MAX_T9NG_RAW + 1)
    require(len(raw) <= MAX_T9NG_RAW, "decoded T9NG exceeds cap")
    return raw, g3.decode_t9ng(raw)


def verify_clean_base_profile(profile_dir, admission):
    """Verify the G3 without-VO profile and explicitly refuse old/any VO."""
    profile_dir = i.absolute(profile_dir)
    receipt, raw, records, has_binary = _read_profile(profile_dir)
    require(receipt.get("schema_version") == 1 and receipt.get("stage") == "G3" and
            receipt.get("mode") == admission.mode,
            "G3 base profile header mismatch")
    require(receipt.get("process_receipt_sha256") == admission.receipt_sha and
            receipt.get("train_sha256") == admission.receipt["train_sha256"] and
            receipt.get("validation_sha256") == admission.receipt["validation_sha256"] and
            receipt.get("manifest_sha256") == admission.receipt["manifest_sha256"] and
            receipt.get("scope_sha256") == admission.receipt["scope_sha256"],
            "G3 base profile is not bound to the admitted G2")
    gate = receipt.get("vo_gate")
    require(type(gate) is dict and gate.get("enabled") is False and
            gate.get("entries") == 0,
            "old/unexpected VO rows in clean G3 base; refusing")
    t9 = receipt.get("t9ng")
    if has_binary:
        require(type(t9) is dict and t9.get("vo_keys") == 0 and
                t9.get("vo_entries") == 0,
                "old/unexpected VO header in clean G3 base; refusing")
        _, parsed = _read_t9ng(profile_dir)
        require(not parsed["vo_rows"] and parsed["meta"]["vo_keys"] == 0 and
                parsed["meta"]["vo_entries"] == 0,
                "old/unexpected VO rows in clean G3 base; refusing")
    else:
        require(t9 is None, "blocked G3 base unexpectedly has t9ng metadata")
    return receipt, raw, records, has_binary


def verify_with_vo_profile(profile_dir, admission):
    profile_dir = i.absolute(profile_dir)
    receipt, raw, records, has_binary = _read_profile(profile_dir)
    require(receipt.get("schema_version") == 1 and receipt.get("stage") == "G3" and
            receipt.get("profile") == "with_vo" and receipt.get("mode") == admission.mode,
            "with-VO profile header mismatch")
    require(receipt.get("process_receipt_sha256") == admission.receipt_sha and
            receipt.get("train_sha256") == admission.receipt["train_sha256"] and
            receipt.get("validation_sha256") == admission.receipt["validation_sha256"] and
            receipt.get("manifest_sha256") == admission.receipt["manifest_sha256"] and
            receipt.get("scope_sha256") == admission.receipt["scope_sha256"],
            "with-VO profile is not bound to the admitted G2")
    gate = receipt.get("vo_gate")
    require(type(gate) is dict and gate.get("enabled") is True and
            gate.get("dependency", {}).get("version") == admission.dependency["version"] and
            gate.get("dependency", {}).get("data_manifest_sha256") ==
            admission.dependency["data_manifest_sha256"],
            "with-VO profile POS dependency/gate mismatch")
    post = receipt.get("post_g2_vo")
    require(type(post) is dict and post.get("real_admission") is admission.real and
            post.get("synthetic_integration") is admission.synthetic and
            post.get("owner_scope_sha256") == admission.scope_pin and
            post.get("g2_receipt_sha256") == admission.receipt_sha and
            post.get("old_vo_used") is False and
            post.get("legacy_assets_used") is False and
            post.get("validation_parsed_for_vo") is False,
            "with-VO profile post-G2 admission mismatch")
    if has_binary:
        t9 = receipt.get("t9ng")
        require(type(t9) is dict, "with-VO profile lacks t9ng metadata")
        _, parsed = _read_t9ng(profile_dir)
        require(parsed["meta"] == {k: t9[k] for k in parsed["meta"]},
                "with-VO decoded/header metadata mismatch")
        for key, entries in parsed["vo_rows"]:
            require(g3.word_lang(key[0]) == "ru" and len(entries) > 0,
                    "with-VO profile contains non-RU or empty VO row")
            for obj, weight in entries:
                require(g3.word_lang(obj) == "ru" and 1 <= weight <= 255,
                        "with-VO profile contains invalid VO object")
    else:
        require(receipt.get("t9ng") is None, "blocked with-VO profile has t9ng metadata")
    return receipt, raw, records, has_binary


def build_base_profile(admission, output_dir):
    """Build the without-VO profile through unchanged G3 (VO disabled)."""
    result = g3.run(admission.g2_dir, output_dir, pilot=admission.gate)
    receipt, raw, records, has_binary = verify_clean_base_profile(
        output_dir, admission)
    require(receipt.get("status") == result.get("status"),
            "G3 base profile status mismatch")
    return receipt, raw, records, has_binary


def _attach_vo_stats(stats, vo_stats):
    stats["vo"] = {
        "rows_seen": vo_stats["rows_seen"],
        **{lang: dict(vo_stats[lang]) for lang in g3.LANGS},
    }


def build_with_vo_profile(admission, output_dir, dependency):
    """Build the clean G3 bi/tri + pinned RU VO profile (one run)."""
    root = admission.g2_dir
    out = i.absolute(output_dir)
    r = admission.receipt
    declared_train = r["counts"]["train"]
    declared_val = r["counts"]["validation"]
    with i.safe_directory(out.parent):
        require(not out.exists() and not out.is_symlink(),
                "output must be a new directory")
        with tempfile.TemporaryDirectory(prefix=".post-vo-scratch-", dir=out.parent) as td, \
                tempfile.TemporaryDirectory(prefix=".post-vo-publish-", dir=out.parent) as staging:
            tmp, target = Path(td), Path(staging)
            vo_dependency = None
            vo_dictionary_meta = None
            with i.safe_directory(target):
                con = g3.new_db(tmp / "counts.sqlite")
                try:
                    actual, sources = g3.ingest_train(
                        con, root, r["train_sha256"], r["train_bytes"], declared_train)
                    g3.build_vocab_and_compatible_counts(con)
                    adapter = vo.open_adapter(dependency=dependency)
                    ru_vocab = {row[0] for row in con.execute(
                        "SELECT w FROM vocab WHERE lang='ru'")}
                    rows = g3.iter_verified_train_rows(
                        root, r["train_sha256"], r["train_bytes"])
                    vo_stats = adapter.collect_compatible(con, rows, ru_vocab)
                    vo_dependency = adapter.dependency
                    vo_dictionary_meta = adapter.dictionary_meta
                    adapter = None
                    rows = ru_vocab = None
                    stats = g3.write_counts(con, target)
                    require(sum(stats["forms"][lang]["raw_occurrences"] for lang in g3.LANGS)
                            == actual["lexical_tokens"]["total"],
                            "raw count reconciliation failed")
                    pack, attempts, status = g3.choose_binary(con)
                finally:
                    con.close()
                binary = None
                parsed_for_vo = None
                if pack is not None:
                    raw_t9, gz, meta, attempt, lim = pack
                    require(status == "complete" and len(gz) <= g3.MAX_GZ_BYTES,
                            "binary gate failure")
                    parsed_for_vo = g3.decode_t9ng(raw_t9)
                    require(meta == parsed_for_vo["meta"], "packed/decoded metadata mismatch")
                    for key, entries in parsed_for_vo["vo_rows"]:
                        require(len(key) == 1 and g3.word_lang(key[0]) == "ru" and
                                bool(entries),
                                "with-VO profile contains non-RU or empty VO row")
                        for obj, weight in entries:
                            require(g3.word_lang(obj) == "ru" and 1 <= weight <= 255,
                                    "with-VO profile contains invalid VO object")
                        vo_stats["ru"]["selected_keys"] += 1
                        vo_stats["ru"]["selected_entries"] += len(entries)
                    require(vo_stats["en"]["selected_keys"] == 0 and
                            vo_stats["en"]["selected_entries"] == 0,
                            "English VO unexpectedly emitted")
                    (target / "ngrams.bin.gz").write_bytes(gz)
                    binary = {**meta, "raw_sha256": g3.sha(raw_t9),
                              "gzip_sha256": g3.sha(gz), "gzip_bytes": len(gz),
                              "selected_attempt": attempt, "limits": lim}
                _attach_vo_stats(stats, vo_stats)
                admission.assert_unchanged()
                references = {}
                for rel in ("scripts/build_ngrams.py", "src/engine/04e_binary_ngrams.js"):
                    b = i.safe_read(REPO / rel)
                    references[rel] = {"sha256": g3.sha(b), "bytes": len(b),
                                       "use": "reference_code_only"}
                records = _artifact_records(target, binary is not None)
                ru_entry = {
                    **vo_stats["ru"],
                    "selected_keys": stats["vo"]["ru"]["selected_keys"],
                    "selected_entries": stats["vo"]["ru"]["selected_entries"],
                }
                en_entry = {
                    "status": "blocked_no_approved_en_pos_dependency",
                    "pair_types": 0, "observations": 0, "weighted_units": 0,
                    "weighted_count": 0.0,
                    "weight_denominator": vo.VO_WEIGHT_DENOMINATOR,
                    "selected_keys": 0, "selected_entries": 0,
                }
                vo_gate = {
                    "status": "enabled_pinned_opencorpora_train_only",
                    "entries": binary["vo_entries"] if binary is not None else 0,
                    "enabled": True,
                    "reason": ("RU Verb->Object computed train-only from admitted G2 train rows "
                               "with pinned pymorphy3 2.0.6 / pymorphy3-dicts-ru "
                               "2.4.417150.4580142 OpenCorpora data (CC BY-SA 3.0); "
                               "EN VO remains blocked; validation is not used for counts."),
                    "scope": {
                        "train_only": True,
                        "synthetic_only": admission.synthetic,
                        "admission_kind": admission.admission_kind,
                        "real_admission": admission.real,
                        "validation_parsed": False,
                        "legacy_assets_used": False,
                    },
                    "languages": {"ru": ru_entry, "en": en_entry},
                    "dependency": {**vo_dependency,
                                   "loaded_dictionary_meta": vo_dictionary_meta},
                    "formula": {
                        "reference": "scripts/build_ngrams.py",
                        "search_window_tokens": 5,
                        "distance_weight_units_denominator": vo.VO_WEIGHT_DENOMINATOR,
                        "distance_weight_units": list(vo.VO_DISTANCE_UNITS),
                        "pmi_min": vo.VO_PMI_MIN,
                        "strength": "c**0.55 * max(0.5, pmi - 0.8)",
                        "document_run_script_gap_crossing": False,
                        "vocabulary": "selected_train_only",
                        "source_weight": "unit",
                        "tie_break": "score_desc_then_lexical_asc",
                        "packing": "global_both_languages_99.5pct_cap_over_200_then_u8_1..255",
                    },
                }
                profile = {
                    "schema_version": 1, "stage": "G3", "profile": "with_vo",
                    "mode": r["mode"], "status": status,
                    "production_replacement_allowed": False, "training_allowed": False,
                    "train_sha256": r["train_sha256"],
                    "validation_sha256": r["validation_sha256"],
                    "process_receipt_sha256": admission.receipt_sha,
                    "manifest_sha256": r.get("manifest_sha256"),
                    "scope_sha256": r.get("scope_sha256"),
                    "input": {
                        "g2_receipt_sha256": admission.receipt_sha,
                        "g2_receipt_bytes": admission.receipt_bytes,
                        "intake_sha256": r["intake_sha256"],
                        "intake_receipt_sha256": r["intake_receipt_sha256"],
                        "train_sha256": r["train_sha256"], "train_bytes": r["train_bytes"],
                        "validation_sha256": r["validation_sha256"],
                        "validation_bytes": r["validation_bytes"],
                        "validation_role": "byte_integrity_only_not_parsed",
                    },
                    "train_counts": actual,
                    "validation_counts_declared_by_g2_unparsed": declared_val,
                    "actual_train_source_usage": sources,
                    "counts": stats, "vo_gate": vo_gate,
                    "dictionary_policy": {
                        "caps": g3.DICT_CAP, "order": "count_desc_then_lexical_asc",
                        "frequency_kind": "raw_observed_lexical_tokens",
                        "single_chars": "production_allowed_observed_only",
                        "domain_weight_policy": "unit_for_all_admitted_train",
                        "no_legacy_fill": True,
                    },
                    "ngram_policy": {
                        "name": "t9ng-v2-native-kn-pmi-lift",
                        "max_gzip_bytes": g3.MAX_GZ_BYTES,
                        "target_gzip_bytes": g3.TARGET_GZ_BYTES,
                        "equivalent_tokens": g3.EQUIV_CORPUS_TOKENS,
                        "discount": g3.D, "max_freq_scale": g3.MAX_FREQ_SCALE,
                        "raw_counts": "contiguous_same_script_runs_no_cross_boundary_including_repeats",
                        "compatible_counts": "observed_selected_vocab_and_production_repeat_and_noise_filters",
                        "tie_break": "score_desc_then_lexical_asc",
                        "no_legacy_frequencies_caches_or_overlays": True,
                    },
                    "attempts": attempts, "t9ng": binary, "artifacts": records,
                    "post_g2_vo": {
                        "adapter_id": ADAPTER_ID,
                        "admission_kind": admission.admission_kind,
                        "real_admission": admission.real,
                        "synthetic_integration": admission.synthetic,
                        "owner_scope_sha256": admission.scope_pin,
                        "g2_receipt_sha256": admission.receipt_sha,
                        "g2_scope_sha256": r.get("scope_sha256"),
                        "pilot_admission_sha256": r.get("pilot_admission_sha256"),
                        "old_vo_used": False,
                        "legacy_assets_used": False,
                        "validation_parsed_for_vo": False,
                        "vo_source": "pinned-opencorpora-train-only",
                        "clean_bi_tri_source": "unchanged G3 ingest/build/scoring/packing",
                        "profile": "with_vo",
                    },
                    "producer": {
                        "sha256": _file_sha(Path(__file__).resolve()),
                        "ngrams_sha256": _file_sha(HERE / "ngrams.py"),
                        "vo_adapter_sha256": _file_sha(HERE / "vo_adapter.py"),
                        "references": references,
                    },
                }
                body = g3.canonical_json(profile)
                (target / "ngram_receipt.json").write_bytes(body)
            i.publish_output(target, out)
            return profile, body, records, binary is not None


def _hash_tree(root):
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_file():
            rel = path.relative_to(root).as_posix()
            size, digest = i.file_digest(path, limit=i.MAX_ARTIFACT)
            result[rel] = {"sha256": digest, "bytes": size}
    return result


def _build_root_receipt(admission, base_receipt, base_raw, base_records, base_binary,
                        with_receipt, with_raw, with_records, with_binary, outputs):
    shared = {}
    for name in ARTIFACTS:
        require(base_records[name] == with_records[name],
                "shared clean G3 artifact differs between profiles: " + name)
        shared[name] = {
            "sha256": base_records[name]["sha256"],
            "bytes": base_records[name]["bytes"],
            "equal": True,
        }
    base_counts = {k: v for k, v in base_receipt["counts"].items() if k != "vo"}
    with_counts = {k: v for k, v in with_receipt["counts"].items() if k != "vo"}
    require(base_counts == with_counts,
            "clean G3 counts differ between profiles")
    status = ("complete" if base_receipt.get("status") == "complete" and
              with_receipt.get("status") == "complete" else "diagnostic_blocked")
    root_receipt = {
        "schema_version": SCHEMA_VERSION,
        "stage": STAGE,
        "adapter_id": ADAPTER_ID,
        "mode": admission.mode,
        "admission_kind": admission.admission_kind,
        "real_admission": admission.real,
        "synthetic_integration": admission.synthetic,
        "status": status,
        "production_replacement_allowed": False,
        "training_allowed": False,
        "distribution_allowed": False,
        "morphology_export_allowed": False,
        "g2": {
            "receipt_sha256": admission.receipt_sha,
            "receipt_bytes": admission.receipt_bytes,
            "train_sha256": admission.receipt["train_sha256"],
            "train_bytes": admission.receipt["train_bytes"],
            "validation_sha256": admission.receipt["validation_sha256"],
            "validation_bytes": admission.receipt["validation_bytes"],
            "manifest_sha256": admission.receipt["manifest_sha256"],
            "scope_sha256": admission.receipt["scope_sha256"],
            "pilot_admission_sha256": admission.receipt["pilot_admission_sha256"],
            "intake_sha256": admission.receipt["intake_sha256"],
            "sources_sha256": sha(g3.canonical_json(admission.receipt["sources"])),
            "config_sha256": sha(g3.canonical_json(admission.receipt["config"])),
            "source_ids": sorted({x["source_id"] for x in admission.receipt["sources"]}),
            "train_counts": admission.train_counts,
            "validation_counts_declared_unparsed": admission.validation_counts,
        },
        "owner_scope": {
            "sha256": admission.scope_pin,
            "bytes": admission.scope_bytes,
            "decision": admission.scope["decision"],
            "admission_kind": admission.scope["admission_kind"],
            "mode": admission.scope["mode"],
            "allowed_scope": admission.scope["allowed_scope"],
            "denied_scope": admission.scope["denied_scope"],
            "approved_at_utc": admission.scope["approved_at_utc"],
            "pos_dependency": admission.scope["pos_dependency"],
            "separate_from_g2_admission": True,
        },
        "dependency": {
            **admission.dependency,
            "loaded_dictionary_meta": with_receipt["vo_gate"]["dependency"]["loaded_dictionary_meta"],
        },
        "old_vo_policy": {
            "old_vo_used": False,
            "old_vo_refused": True,
            "legacy_assets_used": False,
            "base_g3_vo_entries": base_receipt.get("t9ng", {}).get("vo_entries", 0)
            if base_receipt.get("t9ng") is not None else 0,
            "with_vo_entries": with_receipt.get("t9ng", {}).get("vo_entries", 0)
            if with_receipt.get("t9ng") is not None else 0,
            "validation_parsed_for_counts": False,
            "en_vo": "blocked_no_approved_en_pos_dependency",
            "only_pinned_train_vo": True,
        },
        "shared_clean_artifacts": shared,
        "profiles": {
            "without_vo": {
                "directory": "without_vo",
                "status": base_receipt.get("status"),
                "vo_enabled": False,
                "vo_keys": 0,
                "vo_entries": 0,
                "binary": base_binary,
                "receipt": {
                    "path": "without_vo/ngram_receipt.json",
                    "sha256": sha(base_raw),
                    "bytes": len(base_raw),
                },
                "t9ng": base_receipt.get("t9ng"),
                "artifacts": base_receipt["artifacts"],
            },
            "with_vo": {
                "directory": "with_vo",
                "status": with_receipt.get("status"),
                "vo_enabled": True,
                "vo_keys": with_receipt.get("t9ng", {}).get("vo_keys", 0)
                if with_receipt.get("t9ng") is not None else 0,
                "vo_entries": with_receipt.get("t9ng", {}).get("vo_entries", 0)
                if with_receipt.get("t9ng") is not None else 0,
                "binary": with_binary,
                "receipt": {
                    "path": "with_vo/ngram_receipt.json",
                    "sha256": sha(with_raw),
                    "bytes": len(with_raw),
                },
                "t9ng": with_receipt.get("t9ng"),
                "artifacts": with_receipt["artifacts"],
                "vo_counts": with_receipt["vo_gate"]["languages"],
            },
        },
        "outputs": outputs,
        "receipt_chain": [
            {"role": "g2_process_receipt", "sha256": admission.receipt_sha,
             "bytes": admission.receipt_bytes},
            {"role": "owner_scope", "sha256": admission.scope_pin,
             "bytes": admission.scope_bytes},
            {"role": "without_vo_ngram_receipt",
             "path": "without_vo/ngram_receipt.json",
             "sha256": sha(base_raw), "bytes": len(base_raw)},
            {"role": "with_vo_ngram_receipt",
             "path": "with_vo/ngram_receipt.json",
             "sha256": sha(with_raw), "bytes": len(with_raw)},
        ],
        "code": {
            "post_g2_vo.py": {"sha256": _file_sha(Path(__file__).resolve()),
                              "bytes": (Path(__file__).resolve()).stat().st_size},
            "ngrams.py": {"sha256": _file_sha(HERE / "ngrams.py"),
                          "bytes": (HERE / "ngrams.py").stat().st_size},
            "vo_adapter.py": {"sha256": _file_sha(HERE / "vo_adapter.py"),
                              "bytes": (HERE / "vo_adapter.py").stat().st_size},
        },
    }
    return root_receipt


def run(g2_dir, scope_path, scope_sha256, output_dir, *, synthetic_integration=False):
    admission = Admission(g2_dir, scope_path, scope_sha256,
                          synthetic_integration=synthetic_integration)
    out = i.absolute(output_dir)
    require(not out.exists() and not out.is_symlink(),
            "output must be a new directory under an existing parent")
    with i.safe_directory(out.parent):
        with tempfile.TemporaryDirectory(prefix=".post-g2-publish-", dir=out.parent) as staging:
            stage_root = Path(staging)
            base_receipt, base_raw, base_records, base_binary = build_base_profile(
                admission, stage_root / "without_vo")
            with_receipt, with_raw, with_records, with_binary = build_with_vo_profile(
                admission, stage_root / "with_vo", admission.dependency)
            admission.assert_unchanged()
            # Re-verify both profiles and inspect the clean base before chaining.
            verify_clean_base_profile(stage_root / "without_vo", admission)
            verify_with_vo_profile(stage_root / "with_vo", admission)
            outputs = _hash_tree(stage_root)
            root_receipt = _build_root_receipt(
                admission, base_receipt, base_raw, base_records, base_binary,
                with_receipt, with_raw, with_records, with_binary, outputs)
            root_raw = g3.canonical_json(root_receipt)
            with i.safe_directory(stage_root):
                (stage_root / "post_g2_receipt.json").write_bytes(root_raw)
            i.publish_output(stage_root, out)
    require(i.safe_read(out / "post_g2_receipt.json", limit=MAX_RECEIPT) == root_raw,
            "published root receipt changed")
    return root_receipt


def _dev_metrics(profile_dir, dev):
    path = profile_dir / "ngrams.bin.gz"
    compressed = i.safe_read(path, limit=g3.MAX_GZ_BYTES)
    raw, parsed = _read_t9ng(profile_dir)
    # Production JS parser must agree (Node is available in the native environment).
    js = subprocess.run(["node", str(HERE / "tatoeba_dev.js"), "parse", str(path)],
                        capture_output=True, text=True, encoding="utf-8", timeout=30)
    require(js.returncode == 0, "production JS parser rejected candidate")
    parsed_js = json.loads(js.stdout)
    require(parsed_js == {
        "words": parsed["words"], "bi": parsed["meta"]["bi_entries"],
        "tri": parsed["meta"]["tri_entries"], "vo": parsed["meta"]["vo_entries"],
        "version": 2,
    }, "independent decoder and production JS parser disagree")
    vocab = set(parsed["words"])
    bi, tri = dict(parsed["bi_rows"]), dict(parsed["tri_rows"])

    def followers(a, b, prefix=""):
        choices = {}
        for word, weight in bi.get((b,), []):
            if word.startswith(prefix):
                choices[word] = (0, weight)
        for word, weight in tri.get((a, b), []):
            if word.startswith(prefix):
                choices[word] = (1, weight)
        return sorted(choices, key=lambda w: (-choices[w][0], -choices[w][1], w))

    predict = collections.Counter()
    rr = 0.0
    for case in dev.get("predict", []):
        targets = {str(w).lower().replace("ё", "е") for w in case.get("expected", [])}
        predict["cases"] += 1
        predict["target_in_ngram_vocab"] += bool(targets & vocab)
        choices = followers(
            (case.get("prev2Word") or "").lower().replace("ё", "е"),
            (case.get("prevWord") or "").lower().replace("ё", "е"),
            (case.get("prefix") or "").lower().replace("ё", "е"))
        predict["cases_with_ngram_candidates"] += bool(choices)
        rank = next((j + 1 for j, w in enumerate(choices) if w in targets), None)
        if rank is not None:
            for k in (1, 3, 5):
                predict["target_top" + str(k)] += rank <= k
            rr += 1.0 / rank
    for k in ("target_top1", "target_top3", "target_top5"):
        predict.setdefault(k, 0)
    if predict["cases"]:
        predict["mrr"] = rr / predict["cases"]
    else:
        predict["mrr"] = 0.0

    tokens_re = re.compile(r"[а-яё]+(?:-[а-яё]+)*|[a-z]+(?:[-'][a-z]+)*")
    ksr = collections.Counter()
    for case in dev.get("ksr", []):
        words = tokens_re.findall(str(case.get("text", "")).lower().replace("ё", "е"))
        ksr["sentences"] += 1
        ksr["lexical_tokens"] += len(words)
        ksr["ngram_vocab_hits"] += sum(w in vocab for w in words)
        for j in range(1, len(words)):
            ksr["next_token_contexts"] += 1
            ksr["next_token_top3"] += words[j] in followers(
                words[j - 2] if j >= 2 else "", words[j - 1])[:3]
    return {
        "schema_version": 1,
        "mode": "candidate-only-dev-diagnostic",
        "profile": profile_dir.name,
        "parser": "production_js_and_independent_decoder_agree",
        "gzip_sha256": sha(compressed),
        "t9ng": parsed["meta"],
        "dev": {"predict_ngram_only": dict(predict), "ksr_coverage_only": dict(ksr),
                "not_full_predict_or_ksr": True},
        "production_baseline_loaded": False,
        "production_quality_claim": False,
    }


def eval_dev(profile_dir, output_path, *, dev=None):
    profile_dir = i.absolute(profile_dir)
    receipt, receipt_raw, records, has_binary = _read_profile(profile_dir)
    require(receipt.get("status") == "complete" and has_binary,
            "candidate profile is not complete")
    if dev is None:
        import tatoeba_pilot as p
        dev = p.dev_cases()
    report = _dev_metrics(profile_dir, dev)
    report["receipt"] = {"path": "ngram_receipt.json", "sha256": sha(receipt_raw),
                         "bytes": len(receipt_raw)}
    report["vo_gate"] = receipt.get("vo_gate")
    report["production_baseline_loaded"] = False
    report["production_quality_claim"] = False
    out = i.absolute(output_path)
    require(not out.exists() and not out.is_symlink(),
            "DEV report output must be a new file")
    require(not out.is_relative_to(profile_dir),
            "DEV report output must be outside the candidate profile directory")
    i._exclusive_file(out, g3.canonical_json(report))
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    runp = sub.add_parser("run", help="admit exact G2 and build both profiles")
    runp.add_argument("--g2", required=True, type=Path)
    runp.add_argument("--owner-scope", required=True, type=Path)
    runp.add_argument("--owner-scope-sha256", required=True)
    runp.add_argument("--output", required=True, type=Path)
    runp.add_argument("--synthetic-integration", action="store_true",
                      help="explicitly test-only synthetic mode; never real admission")
    evalp = sub.add_parser("eval-dev", help="candidate-only DEV evaluation of one profile")
    evalp.add_argument("--profile", required=True, type=Path)
    evalp.add_argument("--output", required=True, type=Path)
    args = parser.parse_args(argv)
    try:
        if args.command == "run":
            result = run(args.g2, args.owner_scope, args.owner_scope_sha256,
                         args.output, synthetic_integration=args.synthetic_integration)
            print(json.dumps({
                "status": result["status"],
                "mode": result["mode"],
                "admission_kind": result["admission_kind"],
                "real_admission": result["real_admission"],
                "receipt_sha256": sha(g3.canonical_json(result)),
            }, sort_keys=True))
            return 0 if result["status"] == "complete" else 2
        report = eval_dev(args.profile, args.output)
        print(json.dumps({
            "status": "evaluated",
            "profile": report["profile"],
            "dev_mrr": report["dev"]["predict_ngram_only"]["mrr"],
            "vo_entries": report["t9ng"]["vo_entries"],
            "sha256": sha(g3.canonical_json(report)),
        }, sort_keys=True))
        return 0
    except (PostG2Error, g3.GateError, vo.AdapterError, i.IntakeError,
            OSError, sqlite3.Error, ValueError) as exc:
        print("post-G2 VO rejected: " + str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
