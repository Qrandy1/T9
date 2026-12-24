#!/usr/bin/env python3
"""Offline actual-use registry validation. No downloads, training, or pickle."""
import argparse
import array
import ast
import collections
import contextlib
import hashlib
import json
import math
import os
from pathlib import Path
import re
import stat
import struct
import sys
import urllib.parse
import zipfile

SCHEMA_VERSION = 1
MAX_JSON = 32 * 1024 * 1024
HASH = re.compile(r"[0-9a-f]{64}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
ID = re.compile(r"[a-z][a-z0-9_.-]{0,95}\Z")
UTC = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\Z")
LANGS = ("ru", "en", "other")
CLASSES = {"synthetic", "approved_nonpersonal", "public_evidence", "restricted_evidence"}
CONTEXT_ROLES = {
    "code_file": "code_manifest", "config_file": "configuration",
    "tokenizer_file": "tokenizer", "environment_file": "environment",
    "admission_file": "admission_policy", "decontamination_file": "decontamination",
}
GENERATED = {
    "dictionary", "morphology", "ngram", "vocab_order",
    "cache_vocab", "cache_manifest", "packed_cache",
    "checkpoint", "checkpoint_manifest", "weights", "export_manifest",
}
JSON_ROLES = {"rights_decision", "stage_report", "selection_manifest", "decontamination",
              "cache_vocab", "cache_manifest", "checkpoint_manifest", "export_manifest"}
ROLES = GENERATED | JSON_ROLES | set(CONTEXT_ROLES.values()) | {
    "source_snapshot", "license_text", "shard", "selection_manifest"
}
SCOPES = (
    "text_use", "dataset_assembly", "cache_storage",
    "dictionary_derivation", "morphology_derivation", "ngram_derivation",
    "model_training", "dictionary_distribution", "morphology_distribution",
    "ngram_distribution", "weights_distribution", "dataset_distribution",
)
DECISIONS = {"approved", "blocked", "unresolved", "not_applicable"}
EXCLUDED_REASONS = {"rights_blocked", "privacy_blocked", "unavailable_optional",
                    "hash_mismatch_rejected", "not_selected", "duplicate_rejected"}
# Scope checks are deliberately conservative along ALL content-input ancestry.
# They are policy gates, not a legal conclusion derived from an SPDX string.
STAGES = {
    "dictionary_build": ("lexical_tokens", {"dictionary"}, {"text_use", "dataset_assembly", "dictionary_derivation"}),
    "morphology_build": ("lexical_tokens", {"morphology"}, {"text_use", "dataset_assembly", "morphology_derivation"}),
    "ngram_build": ("ngram_valid_tokens", {"ngram"}, {"text_use", "dataset_assembly", "ngram_derivation"}),
    "neural_vocab_scan": ("vocab_scan_tokens", {"vocab_order"}, {"text_use", "dataset_assembly", "cache_storage", "model_training"}),
    "neural_tokenize": ("packed_token_ids", {"cache_vocab", "cache_manifest", "packed_cache"}, {"text_use", "dataset_assembly", "cache_storage", "model_training"}),
    "neural_train": (None, {"checkpoint", "checkpoint_manifest"}, {"cache_storage", "model_training"}),
    "neural_export": (None, {"weights", "export_manifest"}, {"model_training"}),
}
RELEASE_SCOPES = {
    "dictionary": "dictionary_distribution", "morphology": "morphology_distribution",
    "ngram": "ngram_distribution", "weights": "weights_distribution",
}
MUTABLE_NAMES = {"latest", "main", "master", "head", "current", "unknown", "unverified"}


class RegistryError(ValueError):
    pass


def require(ok, where, msg):
    if not ok:
        raise RegistryError(f"{where}: {msg}")


def obj(value, keys, where):
    require(type(value) is dict, where, "expected object")
    missing, extra = set(keys) - value.keys(), value.keys() - set(keys)
    require(not missing and not extra, where, f"missing={sorted(missing)}, unexpected={sorted(extra)}")
    return value


def arr(value, where, minimum=0):
    require(type(value) is list and len(value) >= minimum, where, f"expected array of length >= {minimum}")
    return value


def string(value, where):
    require(type(value) is str and bool(value.strip()) and value == value.strip(), where,
            "expected nonempty trimmed string")
    return value


def match(value, pattern, where):
    require(type(value) is str and bool(pattern.fullmatch(value)), where, "invalid format")
    return value


def integer(value, where, minimum=0):
    require(type(value) is int and value >= minimum, where, f"expected integer >= {minimum}")
    return value


def choice(value, options, where):
    require(type(value) is str and value in options, where, f"expected one of {sorted(options)}")
    return value


def timestamp(value, where):
    from datetime import datetime
    match(value, UTC, where)
    try:
        datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        raise RegistryError(f"{where}: invalid UTC time") from None


def relative_path(value, where):
    string(value, where)
    pieces = value.split("/")
    require(not value.startswith("/") and "\\" not in value and ":" not in value and
            not any(x in ("", ".", "..") or x.endswith((".", " ")) or
                    any(ord(c) < 32 or ord(c) == 127 for c in x) for x in pieces),
            where, "unsafe noncanonical relative POSIX path")
    # Reject Win32 aliases even on POSIX to keep manifests portable.
    require(not any(x.split(".")[0].upper() in
                    {"CON", "PRN", "AUX", "NUL", *[f"COM{i}" for i in range(1, 10)],
                     *[f"LPT{i}" for i in range(1, 10)]} for x in pieces),
            where, "reserved Windows path component")
    return value


def https_url(value, where, synthetic=False):
    string(value, where)
    try:
        p = urllib.parse.urlsplit(value)
        hostname = p.hostname
        port = p.port
    except ValueError:
        raise RegistryError(f"{where}: invalid URL") from None
    require(p.scheme == "https" and hostname and not p.username and not p.password and
            port in (None, 443) and not any(c.isspace() for c in value), where,
            "expected HTTPS primary URL without credentials")
    forbidden_query = {"token", "access_token", "apikey", "api_key", "signature",
                       "x-amz-signature", "x-goog-signature", "credential", "auth"}
    require(not any(k.lower() in forbidden_query for k, _ in urllib.parse.parse_qsl(p.query)),
            where, "credential-like URL parameters forbidden")
    if not synthetic:
        require(not (hostname.endswith(".invalid") or hostname in {"example.com", "example.org", "example.net", "localhost"}),
                where, "synthetic/example URL forbidden outside synthetic run")
    return value


def distinct(values, where):
    require(len(values) == len(set(values)), where, "duplicates")


def index_records(records, where):
    result = {}
    for i, record in enumerate(arr(records, where, 1)):
        require(type(record) is dict and "id" in record, f"{where}[{i}]", "missing id")
        identifier = match(record["id"], ID, f"{where}[{i}].id")
        require(identifier not in result, where, f"duplicate id {identifier}")
        result[identifier] = record
    return result


def refs(value, where):
    ids = arr(value, where)
    for identifier in ids:
        match(identifier, ID, where)
    distinct(ids, where)
    return ids


def strict_json(data, where):
    def pairs(items):
        result = {}
        for key, val in items:
            require(key not in result, where, f"duplicate JSON key {key!r}")
            result[key] = val
        return result

    def reject_constant(value):
        raise RegistryError(f"{where}: nonfinite JSON number {value}")

    try:
        return json.loads(data, object_pairs_hook=pairs, parse_constant=reject_constant)
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise RegistryError(f"{where}: invalid JSON ({exc})") from None


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def read_bounded(path):
    with open(path, "rb") as f:
        data = f.read(MAX_JSON + 1)
    require(len(data) <= MAX_JSON, str(path), "JSON exceeds size limit")
    return data


def aggregate(rows):
    by_unit = {}
    for row in rows:
        unit = row["unit"]
        t = by_unit.setdefault(unit, dict(tokens_by_language=dict.fromkeys(LANGS, 0),
                                         total_tokens=0, records_seen=0,
                                         unique_records_seen=0, records_contributing=0))
        for lang in LANGS:
            t["tokens_by_language"][lang] += row["tokens_by_language"][lang]
        for fld in ("total_tokens", "records_seen", "unique_records_seen", "records_contributing"):
            t[fld] += row[fld]
    return by_unit


def counts(t, where):
    keys = ("tokens_by_language", "total_tokens", "records_seen",
            "unique_records_seen", "records_contributing")
    obj(t["tokens_by_language"], LANGS, where + ".tokens_by_language")
    nums = [integer(t["tokens_by_language"][lang], where + ".tokens_by_language." + lang)
            for lang in LANGS]
    for k in keys[1:]:
        integer(t[k], where + "." + k)
    require(t["total_tokens"] == sum(nums), where, "language token sum mismatch")
    require(t["unique_records_seen"] <= t["records_seen"] and
            t["records_contributing"] <= t["records_seen"], where, "inconsistent record counts")
    require((t["total_tokens"] > 0) == (t["records_contributing"] > 0), where,
            "token contribution disagrees with contributing records")
    require((t["records_seen"] > 0) == (t["unique_records_seen"] > 0), where,
            "nonzero records seen require distinct actual record observations")


def validate_structure(m, allow_synthetic=False):
    obj(m, ("schema_version", "purpose", "run_id", "created_at", "state",
            "run_context", "files", "sources", "shards", "stages", "release_outputs"), "registry")
    require(type(m["schema_version"]) is int and m["schema_version"] == SCHEMA_VERSION,
            "schema_version", "unsupported version")
    purpose = choice(m["purpose"], {"synthetic", "pilot", "release_candidate"}, "purpose")
    synthetic = purpose == "synthetic"
    require(not synthetic or allow_synthetic, "purpose", "synthetic fixture needs explicit --allow-synthetic")
    match(m["run_id"], ID, "run_id")
    timestamp(m["created_at"], "created_at")
    require(m["state"] == "complete", "state", "actual-use report must be complete (not a plan)")

    files = index_records(m["files"], "files")
    for fid, f in files.items():
        w = f"file {fid}"
        obj(f, ("id", "path", "role", "classification", "bytes", "sha256"), w)
        relative_path(f["path"], w + ".path")
        choice(f["role"], ROLES, w + ".role")
        classification = choice(f["classification"], CLASSES, w + ".classification")
        require((classification == "synthetic") == synthetic, w,
                "synthetic and actual files must not be mixed")
        if f["role"] == "shard" or f["role"] in GENERATED:
            require(synthetic or classification == "approved_nonpersonal", w,
                    "content inputs/outputs must be admitted nonpersonal material")
            integer(f["bytes"], w + ".bytes", 1)
        else:
            integer(f["bytes"], w + ".bytes", 1)
        match(f["sha256"], HASH, w + ".sha256")
    distinct([f["path"].casefold() for f in files.values()], "files paths (case-folded)")
    referenced = set()

    def file_ref(fid, roles, where):
        match(fid, ID, where)
        require(fid in files, where, f"unknown file {fid}")
        f = files[fid]
        require(f["role"] in roles, where, f"file {fid} has role {f['role']}, expected {sorted(roles)}")
        referenced.add(fid)
        return f

    context = m["run_context"]
    obj(context, tuple(CONTEXT_ROLES) + ("repository_commit", "clean_tree", "seed",
                                         "started_at", "completed_at"), "run_context")
    timestamp(context["started_at"], "run_context.started_at")
    timestamp(context["completed_at"], "run_context.completed_at")
    require(context["started_at"] <= context["completed_at"] <= m["created_at"],
            "run_context", "nonchronological run/report timestamps")
    match(context["repository_commit"], COMMIT, "run_context.repository_commit")
    require(any(c != "0" for c in context["repository_commit"]), "run_context", "null Git revision")
    require(context["clean_tree"] is True, "run_context.clean_tree", "must attest a frozen clean working tree")
    integer(context["seed"], "run_context.seed")
    for k, role in CONTEXT_ROLES.items():
        file_ref(context[k], {role}, "run_context." + k)

    sources = index_records(m["sources"], "sources")
    rights_decision_ids = set()
    for sid, source in sources.items():
        w = f"source {sid}"
        obj(source, ("id", "name", "version", "primary_url", "revision",
                     "snapshot_file", "license", "rights"), w)
        string(source["name"], w + ".name")
        rev = obj(source["revision"], ("kind", "value"), w + ".revision")
        kind = choice(rev["kind"], {"git-sha1", "git-sha256", "sha256", "unresolved"}, w + ".revision.kind")
        if kind == "unresolved":
            require(rev["value"] is None and source["version"] is None, w,
                    "unresolved source revision/version must be explicit null, not invented")
            if source["primary_url"] is not None:
                https_url(source["primary_url"], w + ".primary_url", synthetic)
        else:
            version = string(source["version"], w + ".version")
            require(version.lower() not in MUTABLE_NAMES, w, "mutable/unknown version")
            https_url(source["primary_url"], w + ".primary_url", synthetic)
            match(rev["value"], COMMIT if kind == "git-sha1" else HASH, w + ".revision.value")
            require(any(c != "0" for c in rev["value"]), w, "null immutable revision")
        snap = file_ref(source["snapshot_file"], {"source_snapshot"}, w + ".snapshot_file")
        if kind == "sha256":
            require(rev["value"] == snap["sha256"], w, "content revision != source snapshot SHA-256")
        license = obj(source["license"], ("expression", "version", "primary_evidence"), w + ".license")
        string(license["expression"], w + ".license.expression")
        if license["version"] is not None:
            string(license["version"], w + ".license.version")
        evs = arr(license["primary_evidence"], w + ".license.primary_evidence")
        eids = []
        for i, ev in enumerate(evs):
            ww = f"{w}.license.primary_evidence[{i}]"
            obj(ev, ("url", "file"), ww)
            https_url(ev["url"], ww + ".url", synthetic)
            file_ref(ev["file"], {"license_text"}, ww + ".file")
            eids.append(ev["file"])
        distinct(eids, w + ".license.primary_evidence")
        rights = obj(source["rights"], ("decision_file", "reviewer_role", "decided_at", "scopes",
                                         "upstream_review", "privacy_review", "obligations",
                                         "obligations_status"), w + ".rights")
        file_ref(rights["decision_file"], {"rights_decision"}, w + ".rights.decision_file")
        require(rights["decision_file"] not in rights_decision_ids, w, "reused rights decision file")
        rights_decision_ids.add(rights["decision_file"])
        string(rights["reviewer_role"], w + ".rights.reviewer_role")
        timestamp(rights["decided_at"], w + ".rights.decided_at")
        obj(rights["scopes"], SCOPES, w + ".rights.scopes")
        for scope, status in rights["scopes"].items():
            choice(status, DECISIONS, f"{w}.rights.scopes.{scope}")
        for fld in ("upstream_review", "privacy_review"):
            choice(rights[fld], {"approved", "blocked", "unresolved"}, w + ".rights." + fld)
        for obligation in arr(rights["obligations"], w + ".rights.obligations"):
            string(obligation, w + ".rights.obligations item")
        distinct(rights["obligations"], w + ".rights.obligations")
        choice(rights["obligations_status"], {"satisfied", "pending", "none"}, w + ".rights.obligations_status")
        require((rights["obligations_status"] == "none") == (not rights["obligations"]), w,
                "record obligations explicitly or attest none")

    def require_rights(sids, scopes, where):
        for sid in sorted(sids):
            source = sources[sid]
            rights = source["rights"]
            require(source["revision"]["kind"] != "unresolved", where, f"{sid}: unresolved source revision")
            require(not re.search(r"\b(NOASSERTION|NONE|UNKNOWN|UNVERIFIED)\b",
                                  source["license"]["expression"], re.IGNORECASE) and
                    type(source["license"]["version"]) is str and
                    source["license"]["version"].lower() not in MUTABLE_NAMES and
                    bool(source["license"]["primary_evidence"]),
                    where, f"{sid}: unresolved license expression/version/primary evidence")
            require(rights["decided_at"] <= context["started_at"], where,
                    f"{sid}: rights decision dated after actual run started")
            require(rights["upstream_review"] == "approved", where, f"{sid}: upstream rights unresolved")
            require(rights["privacy_review"] == "approved", where, f"{sid}: privacy review unresolved")
            require(rights["obligations_status"] in {"satisfied", "none"}, where, f"{sid}: obligations pending")
            for scope in sorted(scopes):
                require(rights["scopes"][scope] == "approved", where,
                        f"{sid}: scope {scope} is {rights['scopes'][scope]}, not approved")

    shards = index_records(m["shards"], "shards")
    raw_to_shard, raw_hashes, members, seen_sources = {}, [], [], set()
    configured_names = []
    for shard_id, shard in shards.items():
        w = f"shard {shard_id}"
        obj(shard, ("id", "source", "member", "disposition", "file", "reason_code", "reason",
                    "neural_input"), w)
        sid = match(shard["source"], ID, w + ".source")
        require(sid in sources, w, f"unknown source {sid}")
        seen_sources.add(sid)
        member = relative_path(shard["member"], w + ".member")
        members.append((sid, member))
        string(shard["reason"], w + ".reason")
        disposition = choice(shard["disposition"], {"admitted", "excluded"}, w + ".disposition")
        reason = choice(shard["reason_code"], {"approved_processed"} if disposition == "admitted"
                        else EXCLUDED_REASONS, w + ".reason_code")
        configured = shard["neural_input"]
        if configured is not None:
            obj(configured, ("name", "url", "kind", "token_budget", "repeat"), w + ".neural_input")
            configured_names.append(string(configured["name"], w + ".neural_input.name"))
            url = https_url(configured["url"], w + ".neural_input.url", synthetic)
            rev = sources[sid]["revision"]
            url_path = urllib.parse.urlsplit(url).path.lower().split("/")
            require(not any(piece in MUTABLE_NAMES for piece in url_path), w, "mutable configured URL")
            require(not rev["kind"].startswith("git-") or rev["value"] in url_path, w,
                    "Git-backed neural shard URL must name exact commit")
            string(configured["kind"], w + ".neural_input.kind")
            integer(configured["token_budget"], w + ".neural_input.token_budget", 1)
            integer(configured["repeat"], w + ".neural_input.repeat", 1)
            if disposition == "excluded":
                require(reason == "unavailable_optional", w,
                        "excluded rights/privacy/rejected shards must not be configured for training")
                require_rights({sid}, {"text_use", "dataset_assembly", "cache_storage", "model_training"}, w)
        if disposition == "excluded":
            require(shard["file"] is None, w, "excluded shards must not supply raw bytes")
            continue
        require_rights({sid}, {"text_use", "dataset_assembly"}, w)
        f = file_ref(shard["file"], {"shard"}, w + ".file")
        raw = f["id"]
        require(raw not in raw_to_shard, w, "raw file registered by multiple shards")
        raw_to_shard[raw] = shard_id
        raw_hashes.append(f["sha256"])
    distinct(members, "source/member pairs")
    distinct(configured_names, "configured neural source names")
    distinct(raw_hashes, "admitted shard SHA-256 values")
    require(seen_sources == set(sources), "sources", "each source must have a disposition record")
    require(raw_to_shard, "shards", "no admitted raw input")
    require(set(raw_to_shard) == {fid for fid, f in files.items() if f["role"] == "shard"}, "shards",
            "unregistered raw input file")
    lineage = {raw: {shards[sid]["source"]} for raw, sid in raw_to_shard.items()}
    stages = index_records(m["stages"], "stages")
    used_raw, produced, report_ids, selection_ids = set(), set(), set(), set()
    neural = {}
    for stage_id, stage in stages.items():
        w = f"stage {stage_id}"
        obj(stage, ("id", "kind", "inputs", "outputs", "uses", "totals", "observation_file"), w)
        kind = choice(stage["kind"], set(STAGES), w + ".kind")
        unit, output_roles, scopes = STAGES[kind]
        if kind.startswith("neural_"):
            require(kind not in neural, w, "one stage of each neural kind per run")
            neural[kind] = stage
        inputs = refs(stage["inputs"], w + ".inputs")
        outputs = refs(stage["outputs"], w + ".outputs")
        require(inputs and outputs, w, "empty inputs or outputs")
        require(not set(inputs) & set(outputs), w, "input/output self-reference")
        parents = set()
        for fid in inputs:
            file_ref(fid, GENERATED | {"shard"}, w + ".inputs")
            require(fid in lineage, w, f"input {fid} not produced earlier (missing lineage or cycle)")
            parents.update(lineage[fid])
        require(parents, w, "no source ancestry")
        require_rights(parents, scopes, w)
        input_roles = {files[fid]["role"] for fid in inputs}
        raw_inputs = [fid for fid in inputs if fid in raw_to_shard]

        # A training phase consumes the frozen cache, never raw shard bytes.
        if unit is None:
            require(not raw_inputs, w, "training/export must consume previous generated artifacts")
        if kind == "ngram_build":
            require("dictionary" in input_roles, w, "N-gram build missing dictionary dependency")
        if kind == "morphology_build":
            require("dictionary" in input_roles, w, "morphology build missing dictionary dependency")
        if kind == "neural_vocab_scan":
            require("dictionary" in input_roles and raw_inputs, w, "vocab scan missing dictionary or corpus")
        if kind == "neural_tokenize":
            require({"vocab_order", "dictionary"} <= input_roles and raw_inputs, w,
                    "tokenize missing vocab order, dictionary or corpus")
            prev = neural.get("neural_vocab_scan")
            require(prev is not None, w, "missing vocab scan")
            # Actual usage rows are validated below before comparing the two passes.
            require(set(prev["outputs"]) <= set(inputs), w, "tokenize is not bound to prior vocab scan")
        if kind == "neural_train":
            prev = neural.get("neural_tokenize")
            require(prev is not None and set(prev["outputs"]) <= set(inputs), w, "train missing frozen cache outputs")
        if kind == "neural_export":
            prev, packed = neural.get("neural_train"), neural.get("neural_tokenize")
            require(prev is not None and packed is not None and set(prev["outputs"]) <= set(inputs),
                    w, "export missing checkpoint/sidecar")
            require(any(fid in inputs and files[fid]["role"] == "cache_vocab" for fid in packed["outputs"]), w,
                    "export missing exact cache vocabulary")

        actual_out_roles = []
        for fid in outputs:
            f = file_ref(fid, output_roles, w + ".outputs")
            require(fid not in lineage and fid not in produced, w, f"duplicate producer for {fid}")
            produced.add(fid)
            lineage[fid] = set(parents)
            actual_out_roles.append(f["role"])
        require(set(actual_out_roles) == output_roles, w, "missing required output roles")
        if kind.startswith("neural_"):
            distinct(actual_out_roles, w + ".outputs roles")

        obs = file_ref(stage["observation_file"], {"stage_report"}, w + ".observation_file")["id"]
        require(obs not in report_ids, w, "reused stage observation file")
        report_ids.add(obs)
        uses = arr(stage["uses"], w + ".uses")
        observed_raw = []
        for i, u in enumerate(uses):
            ww = f"{w}.uses[{i}]"
            obj(u, ("shard", "role", "unit", "measurement", "coverage", "selection_file",
                    "token_budget", "repeat", "weight", "status", "tokens_by_language",
                    "total_tokens", "records_seen", "unique_records_seen", "records_contributing"), ww)
            sid = match(u["shard"], ID, ww + ".shard")
            require(sid in shards and shards[sid]["disposition"] == "admitted", ww,
                    "unknown or excluded shard")
            raw = shards[sid]["file"]
            observed_raw.append(raw)
            used_raw.add(raw)
            role = choice(u["role"], {"counted", "reference"}, ww + ".role")
            require(unit is not None and u["unit"] == (unit if role == "counted" else "reference_lookups"),
                    ww, "incorrect stage count unit")
            require(u["measurement"] == "actual", ww, "estimated/planned counts rejected")
            choice(u["coverage"], {"full", "prefix", "sample"}, ww + ".coverage")
            sf = file_ref(u["selection_file"], {"selection_manifest"}, ww + ".selection_file")["id"]
            require(sf not in selection_ids, ww, "reused selection manifest (must be specific to stage and shard)")
            selection_ids.add(sf)
            if u["token_budget"] is not None:
                integer(u["token_budget"], ww + ".token_budget", 1)
            integer(u["repeat"], ww + ".repeat", 1)
            require(type(u["weight"]) is str and bool(re.fullmatch(r"(?:[0-9]+)(?:\.[0-9]+)?", u["weight"])) and
                    any(c in "123456789" for c in u["weight"]), ww, "positive decimal-string weight required")
            counts(u, ww)
            require(u["status"] == ("contributed" if u["total_tokens"] else "processed_zero"), ww,
                    "status disagrees with token contribution")
        distinct(observed_raw, w + ".uses")
        require(observed_raw == raw_inputs, w, "actual-use rows must match admitted raw inputs in processing order")
        if kind in {"ngram_build", "neural_vocab_scan", "neural_tokenize"}:
            require(any(u["role"] == "counted" for u in uses), w, "missing counted corpus shard")
        if kind == "ngram_build":
            require("morphology" in input_roles or any(u["role"] == "reference" for u in uses),
                    w, "N-gram build missing morphology dependency/reference")
        if kind in {"neural_vocab_scan", "neural_tokenize"}:
            actual = [u for u in uses if u["role"] == "counted"]
            configured = [shard for shard in shards.values()
                          if shard["disposition"] == "admitted" and shard["neural_input"] is not None]
            require([u["shard"] for u in actual] == [shard["id"] for shard in configured], w,
                    "actual counted shard order differs from admitted configured neural inputs")
            for u, shard in zip(actual, configured):
                require(u["repeat"] == shard["neural_input"]["repeat"], w,
                        "actual repeated-exposure policy differs from configured neural input")
        totals = stage["totals"]
        require(type(totals) is dict, w + ".totals", "expected per-unit object")
        expected = aggregate(uses)
        for key, value in totals.items():
            obj(value, ("tokens_by_language", "total_tokens", "records_seen", "unique_records_seen",
                        "records_contributing"), w + ".totals." + key)
            counts(value, w + ".totals." + key)
        require(totals == expected, w, "aggregate counts differ from per-shard actual usage")
        if kind in {"ngram_build", "neural_vocab_scan", "neural_tokenize"}:
            require(expected[unit]["total_tokens"] > 0, w, "empty counted corpus")

    require(not configured_names or "neural_vocab_scan" in neural, "shards",
            "configured neural input without a vocab preparation stage")
    require(used_raw == set(raw_to_shard), "shards", "admitted shard has no recorded actual use")
    require(produced == {fid for fid, f in files.items() if f["role"] in GENERATED}, "files",
            "generated file lacks producer")
    release = refs(m["release_outputs"], "release_outputs")
    require(release or purpose == "pilot", "release_outputs", "expected at least one outward artifact")
    if purpose == "pilot":
        require(not release, "release_outputs", "pilot cannot declare release distribution")
    for fid in release:
        f = file_ref(fid, set(RELEASE_SCOPES), "release_outputs")
        require(fid in produced, "release_outputs", f"{fid}: missing generated lineage")
        require_rights(lineage[fid], {RELEASE_SCOPES[f["role"]]}, f"release output {fid}")
    require(set(files) == referenced, "files", f"unreferenced files: {sorted(set(files)-referenced)}")
    return {"files": files, "sources": sources, "stages": stages, "neural": neural}


class EvidenceRoot:
    """Open only regular files beneath a trusted, read-only snapshot of a run."""
    def __init__(self, path):
        original = Path(path)
        require(not original.is_symlink(), "root", "symlink root forbidden")
        self.root = original.resolve(strict=True)
        require(self.root.is_dir(), "root", "not a directory")

    @contextlib.contextmanager
    def open(self, rel):
        relative_path(rel, "file path")
        fd = None
        dirfds = []
        try:
            if os.open in os.supports_dir_fd and hasattr(os, "O_NOFOLLOW"):
                # Descriptor-relative no-follow path traversal (POSIX).
                dirfd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
                dirfds.append(dirfd)
                parts = rel.split("/")
                for piece in parts[:-1]:
                    dirfd = os.open(piece, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dirfd)
                    dirfds.append(dirfd)
                fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dirfd)
            else:
                # A nonconcurrently writable snapshot is required on platforms
                # lacking openat/O_NOFOLLOW (e.g. Windows).
                p = self.root
                for piece in rel.split("/"):
                    p = p / piece
                    info = p.lstat()
                    require(not stat.S_ISLNK(info.st_mode) and not
                            (getattr(info, "st_file_attributes", 0) & 0x400), rel,
                            "symbolic link/reparse point forbidden")
                require(p.resolve(strict=True).is_relative_to(self.root), rel, "path escaped evidence root")
                require(stat.S_ISREG(p.stat().st_mode), rel, "not a regular file")
                fd = os.open(p, os.O_RDONLY | getattr(os, "O_BINARY", 0))
            before = os.fstat(fd)
            require(stat.S_ISREG(before.st_mode), rel, "not a regular file")
            require(before.st_nlink == 1, rel, "hard-linked evidence files forbidden (use independent snapshot)")
            with os.fdopen(fd, "rb") as fp:
                fd = None
                yield fp
                after = os.fstat(fp.fileno())
                require((before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns,
                         before.st_ctime_ns) == (after.st_dev, after.st_ino, after.st_size,
                                                 after.st_mtime_ns, after.st_ctime_ns),
                        rel, "file changed during verification")
        except OSError as exc:
            raise RegistryError(f"{rel}: cannot securely open/read ({exc})") from None
        finally:
            if fd is not None:
                os.close(fd)
            for dirfd in reversed(dirfds):
                os.close(dirfd)


def read_exact(fp, n, where):
    data = fp.read(n)
    require(len(data) == n, where, "truncated numeric array")
    return data


def npy_header(fp, info, types, where):
    require(read_exact(fp, 6, where) == b"\x93NUMPY", where, "invalid npy magic")
    major, minor = read_exact(fp, 2, where)
    require(minor == 0 and major in (1, 2, 3), where, "unsupported npy version")
    width = 2 if major == 1 else 4
    hsize = int.from_bytes(read_exact(fp, width, where), "little")
    require(0 < hsize <= 64 * 1024, where, "invalid npy header size")
    header = read_exact(fp, hsize, where)
    try:
        meta = ast.literal_eval(header.decode("utf-8" if major == 3 else "latin1"))
    except (ValueError, SyntaxError, UnicodeError, RecursionError):
        raise RegistryError(f"{where}: invalid npy header") from None
    obj(meta, ("descr", "fortran_order", "shape"), where)
    dtype = choice(meta["descr"], types, where + ".descr")
    require(meta["fortran_order"] is False, where, "expected C-contiguous numeric array")
    shape = meta["shape"]
    require(type(shape) is tuple and len(shape) == 1 and type(shape[0]) is int and shape[0] >= 0,
            where, "expected 1-dimensional numeric shape")
    itemsize = int(dtype[-1])
    require(info.file_size == 8 + width + hsize + itemsize * shape[0], where, "npy size/shape mismatch")
    return dtype, shape[0]


def inspect_packed_npz(fp, where):
    """Check packed numeric metadata and RU/EN token counts without numpy/pickle."""
    try:
        with zipfile.ZipFile(fp) as archive:
            require(sorted(archive.namelist()) == ["doc_langs.npy", "doc_starts.npy", "tokens.npy"],
                    where, "unexpected or duplicate packed-cache members")
            with archive.open("tokens.npy") as tok:
                dtype, token_count = npy_header(tok, archive.getinfo("tokens.npy"),
                                                {"<u2", ">u2"}, where + ".tokens")
                payload_bytes = 0
                histogram = collections.Counter()
                swap = (dtype.startswith("<") != (sys.byteorder == "little"))
                while True:
                    data = tok.read(1024 * 1024)
                    if not data:
                        break
                    payload_bytes += len(data)
                    require(len(data) % 2 == 0, where, "unaligned uint16 token payload")
                    ids = array.array("H")
                    require(ids.itemsize == 2, where, "unsupported native unsigned short size")
                    ids.frombytes(data)
                    if swap:
                        ids.byteswap()
                    histogram.update(ids)
                require(payload_bytes == token_count * 2 and sum(histogram.values()) == token_count,
                        where, "token array payload length/count mismatch")
            with archive.open("doc_starts.npy") as starts, archive.open("doc_langs.npy") as langs:
                dtype, offsets = npy_header(starts, archive.getinfo("doc_starts.npy"),
                                            {"<i8", ">i8"}, where + ".doc_starts")
                _, docs = npy_header(langs, archive.getinfo("doc_langs.npy"),
                                      {"|u1"}, where + ".doc_langs")
                require(docs >= 2 and token_count > 0 and offsets == docs + 1,
                        where, "invalid packed-cache dimensions")
                fmt = dtype[0] + "q"
                prev = struct.unpack(fmt, read_exact(starts, 8, where))[0]
                require(prev == 0, where, "doc_starts must begin at zero")
                totals = dict.fromkeys(LANGS, 0)
                # Stream numeric metadata in bounded chunks (not raw texts).
                for base in range(0, docs, 4096):
                    n = min(4096, docs - base)
                    ls = read_exact(langs, n, where)
                    es = read_exact(starts, n * 8, where)
                    for lang, (end,) in zip(ls, struct.iter_unpack(fmt, es)):
                        require(lang in (0, 1) and prev < end <= token_count, where,
                                "invalid language tag or nonmonotone doc offset")
                        totals["ru" if lang == 0 else "en"] += end - prev
                        prev = end
                require(prev == token_count and not starts.read(1) and not langs.read(1),
                        where, "packed-cache trailing data/offset mismatch")
            return {"total_tokens": token_count, "tokens_by_language": totals,
                    "records_contributing": docs, "token_histogram": histogram}
    except (zipfile.BadZipFile, RuntimeError, EOFError, KeyError, NotImplementedError) as exc:
        raise RegistryError(f"{where}: invalid packed cache ({exc})") from None


def expected_decision(source, files):
    return {
        "schema_version": SCHEMA_VERSION,
        "source_id": source["id"], "name": source["name"], "primary_url": source["primary_url"],
        "revision": source["revision"], "version": source["version"],
        "snapshot_sha256": files[source["snapshot_file"]]["sha256"],
        "license_expression": source["license"]["expression"],
        "license_version": source["license"]["version"],
        "primary_evidence": [
            {"url": ev["url"], "sha256": files[ev["file"]]["sha256"]}
            for ev in source["license"]["primary_evidence"]
        ],
        "decision": {k: v for k, v in source["rights"].items() if k != "decision_file"},
    }


def verify_files(m, validated, root):
    reader = EvidenceRoot(root)
    files = validated["files"]
    decoded, packed = {}, {}
    total_bytes = 0
    for fid, f in files.items():
        digest, nbytes = hashlib.sha256(), 0
        with reader.open(f["path"]) as fp:
            while True:
                block = fp.read(1024 * 1024)
                if not block:
                    break
                nbytes += len(block)
                digest.update(block)
            require(nbytes == f["bytes"] and digest.hexdigest() == f["sha256"], f["path"],
                    "byte length/SHA-256 mismatch")
            total_bytes += nbytes
            if f["role"] in JSON_ROLES:
                require(nbytes <= MAX_JSON, f["path"], "JSON evidence exceeds size limit")
                fp.seek(0)
                data = fp.read(MAX_JSON + 1)
                require(len(data) == nbytes and sha256(data) == f["sha256"], f["path"],
                        "JSON evidence changed during verification")
                decoded[fid] = strict_json(data, f["path"])
            elif f["role"] == "packed_cache":
                fp.seek(0)
                packed[fid] = inspect_packed_npz(fp, f["path"])

    for source in validated["sources"].values():
        fid = source["rights"]["decision_file"]
        require(canonical(decoded[fid]) == canonical(expected_decision(source, files)), fid,
                "decision sidecar does not bind source revision/license evidence/scopes")
    verify_decontamination(m, decoded)
    for stage in validated["stages"].values():
        for use in stage["uses"]:
            sf = use["selection_file"]
            evidence = decoded[sf]
            raw_id = next(x["file"] for x in m["shards"] if x["id"] == use["shard"])
            fields = ("coverage", "token_budget", "repeat", "weight", "records_seen",
                      "unique_records_seen", "records_contributing")
            expected_selection = {"schema_version": SCHEMA_VERSION, "run_id": m["run_id"],
                                  "stage_id": stage["id"], "shard_id": use["shard"],
                                  "raw_sha256": files[raw_id]["sha256"],
                                  **{field: use[field] for field in fields}}
            obj(evidence, (*expected_selection, "order_rule", "ordinal_stream_sha256"),
                sf)
            require(canonical({k: evidence[k] for k in expected_selection}) == canonical(expected_selection),
                    sf, "selection evidence disagrees with stage/shard")
            string(evidence["order_rule"], sf + ".order_rule")
            match(evidence["ordinal_stream_sha256"], HASH, sf + ".ordinal_stream_sha256")
        fid = stage["observation_file"]
        expected = {"schema_version": SCHEMA_VERSION, "run_id": m["run_id"],
                    "stage_id": stage["id"], "kind": stage["kind"],
                    "run_context": {k: ({"file": m["run_context"][k], "sha256": files[m["run_context"][k]]["sha256"]}
                                        if k in CONTEXT_ROLES else m["run_context"][k])
                                    for k in m["run_context"]},
                    "inputs_sha256": [{"file": x, "sha256": files[x]["sha256"]} for x in stage["inputs"]],
                    "outputs_sha256": [{"file": x, "sha256": files[x]["sha256"]} for x in stage["outputs"]],
                    "selection_sha256": [{"file": u["selection_file"], "sha256": files[u["selection_file"]]["sha256"]}
                                         for u in stage["uses"]],
                    "uses": stage["uses"], "totals": stage["totals"]}
        require(canonical(decoded[fid]) == canonical(expected), fid,
                "actual observation sidecar disagrees with run/stage/bytes/counts")
    verify_neural(m, validated, decoded, packed)
    return total_bytes


FILTER_INPUTS = ("scripts/benchmark_ksr.js", "scripts/benchmark_predict.js",
                 "scripts/holdout/ksr.json", "scripts/holdout/predict.json")


def verify_decontamination(m, decoded):
    fid = m["run_context"]["decontamination_file"]
    evidence = obj(decoded[fid], ("schema_version", "filter_input_hashes", "decontam_filter_hash",
                                 "closed_release_test_accessed", "policy"), fid)
    require(type(evidence["schema_version"]) is int and evidence["schema_version"] == SCHEMA_VERSION,
            fid, "unknown decontamination evidence version")
    require(evidence["closed_release_test_accessed"] is False, fid, "closed release test accessed")
    string(evidence["policy"], fid + ".policy")
    values = obj(evidence["filter_input_hashes"], FILTER_INPUTS, fid + ".filter_input_hashes")
    digest = hashlib.sha256()
    for rel in FILTER_INPUTS:
        match(values[rel], HASH, fid + "." + rel)
        digest.update((rel + "\n" + values[rel] + "\n").encode("utf-8"))
    require(evidence["decontam_filter_hash"] == digest.hexdigest(), fid,
            "decontamination evidence aggregate mismatch")


def verify_neural(m, validated, decoded, packed):
    files, stages = validated["files"], validated["neural"]
    if "neural_tokenize" not in stages:
        return
    token_stage = stages["neural_tokenize"]

    def output(stage, role):
        ids = [fid for fid in stage["outputs"] if files[fid]["role"] == role]
        require(len(ids) == 1, stage["id"], f"expected exactly one output role {role}")
        return ids[0]

    vocab_id = output(token_stage, "cache_vocab")
    cache_manifest_id = output(token_stage, "cache_manifest")
    packed_id = output(token_stage, "packed_cache")
    vocab, cache = decoded[vocab_id], decoded[cache_manifest_id]
    require(type(vocab) is dict and type(cache) is dict, token_stage["id"], "invalid cache JSON roots")
    expected = token_stage["totals"]["packed_token_ids"]
    for fld in ("total_tokens", "tokens_by_language", "records_contributing"):
        require(expected[fld] == packed[packed_id][fld], packed_id,
                f"actual npz numeric metadata differs from {fld}")
    words = vocab.get("words")
    require(type(words) is list and 0 < len(words) <= 65536 and all(type(w) is str and w and
            "\r" not in w and "\n" not in w for w in words), vocab_id, "invalid ordered words")
    distinct(words, vocab_id + ".words")
    vocab_order = sha256("".join(w + "\n" for w in words).encode("utf-8"))
    order_id = output(stages["neural_vocab_scan"], "vocab_order")
    require(files[order_id]["sha256"] == vocab_order and
            vocab.get("vocab_order_sha256") == vocab_order and cache.get("vocab_order_sha256") == vocab_order,
            vocab_id, "vocab order bytes/hash mismatch")
    manifest = obj(cache.get("manifest"), ("protocol_version", "normalization_version", "corpus_scale",
                                          "special_tokens", "target_ru_vocab", "target_en_vocab",
                                          "corpus_sources", "dict_hashes", "ngram_priority_input",
                                          "decontam_filter_hash"), cache_manifest_id + ".manifest")
    require(manifest["normalization_version"] == "fold_ru_v1_token_scan_v2", cache_manifest_id,
            "unknown trainer normalization protocol")
    require(canonical(manifest["corpus_sources"]) == canonical(
        [x["neural_input"] for x in m["shards"] if x["neural_input"] is not None]),
        cache_manifest_id, "configured corpus_sources differ from shard registry")
    manifest_hash = sha256(canonical(manifest))
    require(cache.get("inputs_manifest_hash") == manifest_hash and
            vocab.get("inputs_manifest_hash") == manifest_hash, cache_manifest_id,
            "trainer M2 manifest digest mismatch")
    protocol = integer(manifest.get("protocol_version"), cache_manifest_id + ".protocol_version", 1)
    require(protocol == 2, cache_manifest_id, "unknown trainer cache protocol")
    require(type(vocab.get("protocol_version")) is int and vocab["protocol_version"] == protocol,
            vocab_id, "cache protocol version mismatch")
    scale = manifest["corpus_scale"]
    require(type(scale) in (float, int) and math.isfinite(scale) and 0 < scale and
            round(scale, 6) == scale and type(vocab.get("corpus_scale")) in (float, int) and
            vocab["corpus_scale"] == scale, vocab_id, "invalid or mismatched corpus scale")
    by_shard = {x["id"]: x for x in m["shards"]}
    for kind, factor in (("neural_vocab_scan", 0.45), ("neural_tokenize", 1.0)):
        for usage in stages[kind]["uses"]:
            if usage["role"] == "counted":
                configured_budget = by_shard[usage["shard"]]["neural_input"]["token_budget"]
                budget = int(configured_budget * scale * factor)
                require(usage["token_budget"] == budget, stages[kind]["id"],
                        "actual token budget disagrees with recorded trainer configuration/scale")
    match(manifest.get("decontam_filter_hash"), HASH, cache_manifest_id + ".decontam_filter_hash")
    require(vocab.get("decontam_filter_hash") == manifest["decontam_filter_hash"] ==
            decoded[m["run_context"]["decontamination_file"]]["decontam_filter_hash"], vocab_id,
            "decontamination digest mismatch")
    ru_count = integer(vocab.get("ru_count"), vocab_id + ".ru_count")
    en_count = integer(vocab.get("en_count"), vocab_id + ".en_count")
    specials = manifest.get("special_tokens")
    require(specials == ["<pad>", "<unk>", "<bos>", "<comma>", "<num>"] and
            words[:len(specials)] == specials and len(words) == ru_count + en_count + len(specials) and
            ru_count <= integer(manifest["target_ru_vocab"], "target_ru_vocab", 1) and
            en_count <= integer(manifest["target_en_vocab"], "target_en_vocab", 1),
            vocab_id, "word partition mismatch")
    histogram = packed[packed_id]["token_histogram"]
    require(max(histogram, default=-1) < len(words), packed_id, "packed token ID outside vocabulary")
    observed_counts = vocab.get("counts")
    require(type(observed_counts) is list and len(observed_counts) == len(words) and
            all(type(value) in (int, float) and math.isfinite(value) and value == 1 + histogram[i]
                for i, value in enumerate(observed_counts)), vocab_id,
            "vocab counts differ from actual packed token histogram (+1 trainer smoothing)")

    # Link every hash in the existing trainer manifest to BOTH preparation stages,
    # including the effective binary/text N-gram input added by M2 regression fix.
    scans = [stages["neural_vocab_scan"], token_stage]
    dict_hashes = manifest.get("dict_hashes")
    expected_names = {"ru_dict.txt.gz", "en_dict.txt.gz", "modern_dict.json",
                      "slang_dict.json", "bigrams.json", "starter_trigrams.json"}
    require(type(dict_hashes) is dict and set(dict_hashes) == expected_names, cache_manifest_id,
            "unknown/incomplete trainer dictionary input list")
    priority = manifest.get("ngram_priority_input")
    require(type(priority) is dict and set(priority) == {"file", "sha256"}, cache_manifest_id,
            "legacy/unbound N-gram priority input (M2)")
    priority_name, priority_hash = priority["file"], priority["sha256"]
    if priority_name is None:
        require(priority_hash is None, cache_manifest_id, "absent N-gram priority input has hash")
    else:
        choice(priority_name, {"ngrams.bin.gz", "ngrams.txt.gz"}, cache_manifest_id + ".ngram_priority_input.file")
        match(priority_hash, HASH, cache_manifest_id + ".ngram_priority_input.sha256")
    for stage in scans:
        by_name = collections.defaultdict(list)
        for fid in stage["inputs"]:
            if files[fid]["role"] in {"dictionary", "ngram"}:
                by_name[Path(files[fid]["path"]).name].append(files[fid]["sha256"])
        for name, digest in dict_hashes.items():
            if digest == "<missing>":
                require(not by_name[name], stage["id"], f"trainer input {name} declared absent but linked")
            else:
                match(digest, HASH, name)
                require(by_name[name] == [digest], stage["id"], f"unbound/ambiguous dictionary input {name}")
        # A fallback may exist elsewhere but must not be linked as effective input.
        for name in ("ngrams.bin.gz", "ngrams.txt.gz"):
            require(by_name[name] == ([priority_hash] if priority_name == name else []), stage["id"],
                    f"unbound/mismatched effective N-gram input {name}")

    if "neural_train" not in stages:
        return
    train = stages["neural_train"]
    checkpoint = output(train, "checkpoint")
    sidecar = output(train, "checkpoint_manifest")
    expected_checkpoint = {"schema_version": SCHEMA_VERSION, "run_id": m["run_id"],
                           "checkpoint_sha256": files[checkpoint]["sha256"],
                           "protocol_version": protocol, "inputs_manifest_hash": manifest_hash,
                           "vocab_order_sha256": vocab_order,
                           "cache_sha256": {role: files[output(token_stage, role)]["sha256"]
                                            for role in ("cache_vocab", "cache_manifest", "packed_cache")}}
    require(canonical(decoded[sidecar]) == canonical(expected_checkpoint), sidecar,
            "checkpoint evidence not bound to exact cache/vocab and run (checkpoint not executed)")
    if "neural_export" not in stages:
        return
    export = stages["neural_export"]
    weights, export_sidecar = output(export, "weights"), output(export, "export_manifest")
    meta = decoded[export_sidecar]
    require(type(meta) is dict and type(meta.get("protocol_version")) is int and
            meta["protocol_version"] == protocol and
            meta.get("out_file") == Path(files[weights]["path"]).name and
            meta.get("gz_sha256") == files[weights]["sha256"] and
            type(meta.get("gz_bytes")) is int and meta["gz_bytes"] == files[weights]["bytes"] and
            meta.get("vocab_order_sha256") == vocab_order and
            type(meta.get("vocab_size")) is int and meta["vocab_size"] == len(words) and
            type(meta.get("ru_count")) is int and meta["ru_count"] == ru_count and
            type(meta.get("en_count")) is int and meta["en_count"] == en_count,
            export_sidecar, "export manifest disagrees with exact gzip or vocabulary")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("registry", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--schema-only", action="store_true", help="structure and declared scope/lineage checks only")
    mode.add_argument("--verify-files", action="store_true", help="also hash and cross-check local evidence files")
    parser.add_argument("--root", type=Path, help="trusted local snapshot root for --verify-files")
    parser.add_argument("--allow-synthetic", action="store_true", help="explicit permission only for synthetic tests")
    args = parser.parse_args(argv)
    if args.verify_files != (args.root is not None):
        parser.error("--root is required with --verify-files and forbidden with --schema-only")
    try:
        m = strict_json(read_bounded(args.registry), str(args.registry))
        validated = validate_structure(m, args.allow_synthetic)
        nbytes = verify_files(m, validated, args.root) if args.verify_files else None
        label = "SYNTHETIC-" if m["purpose"] == "synthetic" else ""
        label += "FILES-VERIFIED" if args.verify_files else "SCHEMA-ONLY"
        print(f"{label}: run={m['run_id']} purpose={m['purpose']} files={len(validated['files'])}" +
              (f" verified_bytes={nbytes}" if nbytes is not None else " file_bytes_not_checked") +
              f" canonical_registry_sha256={sha256(canonical(m))}")
        print("Integrity and recorded review evidence only; NOT rights clearance, measured training proof, or release approval.")
        return 0
    except (RegistryError, OSError, ValueError, RecursionError, TypeError, KeyError, OverflowError) as exc:
        print(f"REJECTED: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
