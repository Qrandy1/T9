#!/usr/bin/env python3
"""Isolated G2 for synthetic offline G1 rows.

This module is a pure, deterministic, bounded lexical preparation function: it
opens no files and imports no trainer, network, or old resource. Rights admission
and the actual verified-byte boundary belong to G1. The caller must enforce the
synthetic-only runner gate before invoking G2. A false quota_ok is a stop, never
a partially successful corpus; callers must not pass its rows to G3.

The policy deliberately uses whole-document exclusion where a suspicious syntax
or unsupported alphabet is found. The heuristic is NOT proof of PII absence or
a general HTML/real-corpus parser. Synthetic holdbacks are internal diagnostic
families, not the product validation/test sets.
"""
from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from collections import defaultdict
from itertools import combinations

LANGS = ("ru", "en", "other")
SPLITS = ("train", "internal_val")
VERSION = "g2_synthetic_lexical_v1"
MAX_DOCUMENTS = 2_000  # explicit small-pilot bound; exact pairwise comparisons
MAX_TEXT_CHARS = 100_000
MAX_TOTAL_TEXT_CHARS = 2_000_000  # in-memory synthetic pilot, not production-scale
MAX_TOKEN_CHARS = 28
MIN_SENTENCE_WORDS = 3
NEAR_N = 3
NEAR_NUMERATOR = 4
NEAR_DENOMINATOR = 5
RU_WORD = re.compile(r"[а-я]+(?:-[а-я]+)*\Z")
EN_WORD = re.compile(r"[a-z]+(?:[-'][a-z]+)*\Z")
# Capture mixed-script/alphanumeric forms as whole candidates (do not split
# "t9"/"pривет" into purported clean words). Remaining combining marks and
# unsupported alphabetic codepoints are rejected before this expression.
WORD = re.compile(r"[\w]+(?:[-'][\w]+)*", re.UNICODE)
# Phase 1 qualifies the whole sentence; phase 2 divides qualified text into
# contiguous lexical runs for G3. A comma, quote, numeric value, unsupported
# lexeme, etc. cannot form a cross-boundary N-gram.
SENTENCE_BOUNDARY = re.compile(r"[.;:!?\n\r]+")
PLAIN_GAP = re.compile(r"\s*\Z")
HEX64 = re.compile(r"[0-9a-f]{64}\Z")
# Synthetic guard only, intentionally conservative. '@' includes handles and
# email; do not strip an ambiguous private span and accept the rest.
SUSPICIOUS = re.compile(r"(?:@|https?://|www\.|(?:\d[ \-()+.]*){7,}|\x60|<[^>]*>)", re.I)


def canonical_bytes(value):
    """Canonical JSON bytes without a trailing newline; order of arrays fixed."""
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def sha256(value):
    return hashlib.sha256(canonical_bytes(value)).hexdigest()


def gram_sha256(tokens):
    """Versioned G2 synthetic 5-gram exclusion digest of normalized lexical list."""
    tokens = list(tokens)
    if len(tokens) != 5 or any(token_language(t) not in ("ru", "en") for t in tokens):
        raise ValueError("gram_sha256 needs five normalized lexical tokens")
    # Unit separator cannot occur in a valid lexical token, so unambiguous.
    return hashlib.sha256("\x1f".join(tokens).encode("utf-8")).hexdigest()


def token_language(token):
    if not isinstance(token, str):
        return "other"
    if RU_WORD.fullmatch(token):
        return "ru"
    if EN_WORD.fullmatch(token):
        return "en"
    return "other"


def token_counts(tokens=()):
    counts = dict.fromkeys(LANGS, 0)
    for token in tokens:
        counts[token_language(token)] += 1
    counts["total"] = sum(counts.values())
    return counts


def _counts_add(dst, src):
    for lang in (*LANGS, "total"):
        dst[lang] += src[lang]


def _strict_int(value, label, lo, hi=None):
    if type(value) is not int or value < lo or (hi is not None and value > hi):
        raise ValueError(f"{label}: invalid integer")
    return value


def _default_quotas():
    return {split: {lang: {"min": 1, "max": 100_000} for lang in ("ru", "en")}
            for split in SPLITS}


def resolve_config(config=None):
    """Strictly resolve all defaults and validate quotas before any normalization."""
    if config is None:
        config = {}
    if not isinstance(config, dict):
        raise ValueError("config must be an object")
    allowed = {"seed", "validation_percent", "quotas", "blocked_5grams"}
    if set(config) - allowed:
        raise ValueError("unknown preprocessing config key")
    seed = _strict_int(config.get("seed", 202601), "seed", 0, (1 << 64) - 1)
    val_percent = _strict_int(config.get("validation_percent", 25),
                              "validation_percent", 1, 99)
    quotas = config.get("quotas", _default_quotas())
    if not isinstance(quotas, dict) or set(quotas) != set(SPLITS):
        raise ValueError("quotas must explicitly cover train and internal_val")
    checked = {}
    for split in SPLITS:
        if not isinstance(quotas[split], dict) or set(quotas[split]) != {"ru", "en"}:
            raise ValueError("each split needs exactly ru and en quotas")
        checked[split] = {}
        for lang in ("ru", "en"):
            quota = quotas[split][lang]
            if not isinstance(quota, dict) or set(quota) != {"min", "max"}:
                raise ValueError("each quota needs explicit min and max")
            lower = _strict_int(quota["min"], "quota.min", 0)
            upper = _strict_int(quota["max"], "quota.max", lower)
            checked[split][lang] = {"min": lower, "max": upper}
    blocked = config.get("blocked_5grams", [])
    if not isinstance(blocked, list) or not all(isinstance(s, str) and HEX64.fullmatch(s)
                                               for s in blocked):
        raise ValueError("blocked_5grams must contain only SHA-256 values")
    if len(set(blocked)) != len(blocked):
        raise ValueError("duplicate blocked_5gram")
    return {"seed": seed, "validation_percent": val_percent, "quotas": checked,
            "blocked_5grams": sorted(blocked)}


def _policy(config):
    return {
        "version": VERSION,
        "config": config,
        "normalization": {
            "unicode": "NFC",
            "unicode_database": unicodedata.unidata_version,
            "case": "lower",
            "yo": "fold_ё_to_е",
            "apostrophe": "U+2019_to_ascii",
            "hyphens": "U+2010/U+2011_to_ascii",
            "maximum_token_characters": MAX_TOKEN_CHARS,
            "minimum_sentence_words": MIN_SENTENCE_WORDS,
            "declared_language_rule": "at_least_two_and_at_least_half",
            "unsupported_alpha_or_control": "exclude_document",
            "suspicious_markup_or_identifier": "exclude_document_heuristic",
            "ngrams": "contiguous_lexical_runs_only_no_punctuation_or_number_crossing",
            "model_numeric_or_comma_placeholders": False,
        },
        "deduplication": {
            "exact": "normalized_flattened_lexical_token_array_equality",
            "near": "set_jaccard_contiguous_lexical_trigrams_flattened",
            "jaccard_inclusive_numerator": NEAR_NUMERATOR,
            "jaccard_denominator": NEAR_DENOMINATOR,
            "duplicate_clusters": "connected_components",
            "representative": "lexicographic_source_shard_ordinal_record_id",
            "family_group": "transitive_union_declared_families_and_duplicate_edges",
            "max_documents": MAX_DOCUMENTS,
            "max_text_characters": MAX_TEXT_CHARS,
            "max_total_text_characters": MAX_TOTAL_TEXT_CHARS,
        },
        "split": {
            "ranking": "sha256_canonical_json_domain_seed_component_id",
            "validation_group_count": "floor_percent_clamped_1_to_n_minus_1",
            "component_id": "sha256_canonical_sorted_declared_family_ids",
            "quota_order": "same_rank_order_within_split",
            "quota_unit": "actual_accepted_lexical_tokens_by_script",
            "allocation": "whole_component_greedy_no_repeat_no_backfill_no_partial",
            "shortfall": "quota_ok_false_and_stop_before_G3",
        },
        "decontamination": {
            "blocked_5grams": "synthetic_hex_digest_only_unit_separator_join_flattened_tokens",
            "closed_release_test_accessed": False,
            "real_product_dev_validation_integrated": False,
        },
    }


def _row_key(doc):
    return (doc["source_id"], doc["shard_id"], doc["ordinal"], doc["record_id"])


def _validated_rows(docs):
    if not isinstance(docs, list) or len(docs) > MAX_DOCUMENTS:
        raise ValueError(f"docs must be a list of at most {MAX_DOCUMENTS} rows")
    fields = {"source_id", "shard_id", "doc_id", "record_id", "family_id",
              "lang", "text", "ordinal"}
    seen_ids, seen_ordinals, shard_sources = set(), set(), {}
    for doc in docs:
        if not isinstance(doc, dict) or set(doc) != fields:
            raise ValueError("intake row must have exactly the declared G1 fields")
        for field in ("source_id", "shard_id", "doc_id", "record_id", "family_id"):
            if not isinstance(doc[field], str) or not doc[field].strip():
                raise ValueError("invalid row identifier")
        if doc["doc_id"] != doc["record_id"]:
            raise ValueError("G1 record_id must agree with doc_id")
        if doc["lang"] not in ("ru", "en") or not isinstance(doc["text"], str):
            raise ValueError("invalid declared language/text")
        _strict_int(doc["ordinal"], "ordinal", 1)
        key = (doc["shard_id"], doc["record_id"])
        ordinal_key = (doc["shard_id"], doc["ordinal"])
        if key in seen_ids or ordinal_key in seen_ordinals:
            raise ValueError("duplicate G1 record ID or ordinal")
        if shard_sources.setdefault(doc["shard_id"], doc["source_id"]) != doc["source_id"]:
            raise ValueError("one shard_id cannot belong to multiple sources")
        seen_ids.add(key)
        seen_ordinals.add(ordinal_key)
    if sum(len(doc["text"]) for doc in docs) > MAX_TOTAL_TEXT_CHARS:
        raise ValueError("synthetic G2 total text character budget exceeded")
    return sorted(docs, key=_row_key)


def _drop_add(drops, reason, tokens=(), spans=1):
    row = drops.setdefault(reason, {"spans": 0, "lexical_tokens": token_counts()})
    row["spans"] += spans
    _counts_add(row["lexical_tokens"], token_counts(tokens))


def _normalize(text, lang):
    drops = {}
    if len(text) > MAX_TEXT_CHARS:
        return [], [], "document_too_long", drops
    # NFC must precede ё folding (е + combining diaeresis => ё => е).
    text = unicodedata.normalize("NFC", text).replace("\r\n", "\n").replace("\r", "\n")
    text = text.translate(str.maketrans({"’": "'", "‐": "-", "‑": "-"})).lower()
    for c in text:
        category = unicodedata.category(c)
        if category.startswith("C") and c not in "\t\n":
            return [], [], "unsupported_control", drops
        if category.startswith("M"):
            # NFC did not produce a supported lexical letter; don't emit a
            # corrupted fragment by silently dropping a diacritic.
            return [], [], "unsupported_script", drops
        if c.isalpha() and not ("a" <= c <= "z" or "а" <= c <= "я" or c == "ё"):
            return [], [], "unsupported_script", drops
    if SUSPICIOUS.search(text):
        return [], [], "suspicious_identifier_or_markup", drops
    text = text.replace("ё", "е")
    all_tokens, all_runs = [], []
    for sentence in SENTENCE_BOUNDARY.split(text):
        sentence_tokens, sentence_runs, run = [], [], []
        pos = 0

        def flush():
            if run:
                sentence_runs.append(list(run))
                run.clear()

        for match in WORD.finditer(sentence):
            raw = match.group()
            if not PLAIN_GAP.fullmatch(sentence[pos:match.start()]):
                flush()
            pos = match.end()
            token_lang = token_language(raw)
            if token_lang == "other":
                flush()
                if any(c.isalpha() for c in raw):
                    # An unsupported same-word code-switch is ambiguous; reject
                    # that lexeme, not reconstruct RU/EN substrings from it.
                    _drop_add(drops, "unsupported_word_form")
                else:
                    _drop_add(drops, "nonlexical_numeric_or_symbol")
                continue
            if len(raw) > MAX_TOKEN_CHARS:
                flush()
                _drop_add(drops, "word_too_long", [raw])
                continue
            sentence_tokens.append(raw)
            run.append(raw)
        flush()
        if not sentence_tokens:
            continue
        if len(sentence_tokens) < MIN_SENTENCE_WORDS:
            _drop_add(drops, "sentence_too_short", sentence_tokens)
            continue
        target_count = token_counts(sentence_tokens)[lang]
        if target_count < 2 or 2 * target_count < len(sentence_tokens):
            _drop_add(drops, "sentence_declared_language_mismatch", sentence_tokens)
            continue
        all_tokens.extend(sentence_tokens)
        all_runs.extend(sentence_runs)
    if not all_tokens:
        if "sentence_declared_language_mismatch" in drops:
            reason = "document_declared_language_mismatch"
        elif "sentence_too_short" in drops:
            reason = "document_too_short"
        else:
            reason = "document_no_lexical_tokens"
        return [], [], reason, drops
    assert all_tokens == [word for run in all_runs for word in run]
    return all_tokens, all_runs, None, drops


class _Union:
    def __init__(self, size):
        self.parents = list(range(size))

    def find(self, key):
        while self.parents[key] != key:
            self.parents[key] = self.parents[self.parents[key]]
            key = self.parents[key]
        return key

    def join(self, a, b):
        a, b = self.find(a), self.find(b)
        if a != b:
            # Stable representative independent of union discovery order.
            self.parents[max(a, b)] = min(a, b)

    def clusters(self):
        groups = defaultdict(list)
        for key in range(len(self.parents)):
            groups[self.find(key)].append(key)
        return groups


def _trigrams(tokens):
    return {tuple(tokens[i:i+NEAR_N]) for i in range(len(tokens) - NEAR_N + 1)}


def _near(a, b):
    # Integer arithmetic avoids threshold instability from floating point.
    if not a or not b:
        return False
    # Upper bound on Jaccard by cardinality ratio saves work without approximation.
    if NEAR_DENOMINATOR * min(len(a), len(b)) < NEAR_NUMERATOR * max(len(a), len(b)):
        return False
    common = len(a & b)
    union = len(a) + len(b) - common
    return NEAR_DENOMINATOR * common >= NEAR_NUMERATOR * union


def verify_split_isolation(train, internal_val):
    """Fail closed on direct declared-family/component/exact/near cross edges."""
    if not train or not internal_val:
        raise ValueError("train and internal_val must both be nonempty")
    for field in ("family_id", "component_id"):
        if {doc[field] for doc in train} & {doc[field] for doc in internal_val}:
            raise ValueError(f"cross-split {field}")
    train_ids = {(doc["shard_id"], doc["record_id"]) for doc in train}
    val_ids = {(doc["shard_id"], doc["record_id"]) for doc in internal_val}
    if train_ids & val_ids:
        raise ValueError("cross-split record identity")
    train_tokens = {tuple(doc["tokens"]) for doc in train}
    val_tokens = {tuple(doc["tokens"]) for doc in internal_val}
    if train_tokens & val_tokens:
        raise ValueError("cross-split exact duplicate")
    train_grams = [_trigrams(t) for t in sorted(train_tokens)]
    val_grams = [_trigrams(t) for t in sorted(val_tokens)]
    for a, b in ((t, v) for t in train_grams for v in val_grams):
        if _near(a, b):
            raise ValueError("cross-split near duplicate")
    return True


def _split_counts():
    return {"records": 0, "lexical_tokens": token_counts()}


def _counter_new(source_id):
    return {"source_id": source_id, "records_seen": 0, "unique_records_seen": 0,
            "records_contributing": 0, "train": _split_counts(),
            "internal_val": _split_counts(), "normalized": _split_counts(),
            "exclusions": {}, "normalization_drops": {}}


def _record_counter(target, tokens):
    target["records"] += 1
    _counts_add(target["lexical_tokens"], tokens)


def _exclusion_add(target, reason, counts):
    _record_counter(target.setdefault(reason, _split_counts()), counts)


def _merge_drops(target, drops):
    for reason, drop in drops.items():
        row = target.setdefault(reason, {"spans": 0, "lexical_tokens": token_counts()})
        row["spans"] += drop["spans"]
        _counts_add(row["lexical_tokens"], drop["lexical_tokens"])


def preprocess(docs, config=None):
    """Normalize/deduplicate/group/split/quota; emit actual aggregates and digests.

    The output contains no raw text. Selection is based on stable identifiers and
    content from verified G1 in-memory rows. Input order is not a random source.
    The independent receipt verifier can replay this pure function.
    """
    config = resolve_config(config)
    policy = _policy(config)
    rows = _validated_rows(docs)
    shard_counts = {}
    exclusion_counts = {}
    normalization_drops = {}
    decisions, candidates = [], []
    blocked = set(config["blocked_5grams"])

    for doc in rows:
        meta = {k: doc[k] for k in ("source_id", "shard_id", "doc_id", "record_id",
                                   "family_id", "ordinal", "lang")}
        shard = shard_counts.setdefault(doc["shard_id"], _counter_new(doc["source_id"]))
        shard["records_seen"] += 1
        shard["unique_records_seen"] += 1
        normalized, runs, reason, drops = _normalize(doc["text"], doc["lang"])
        _merge_drops(shard["normalization_drops"], drops)
        _merge_drops(normalization_drops, drops)
        counts = token_counts(normalized)
        decision = {**meta, "component_id": None,
                    "normalized_sha256": sha256(normalized) if normalized else None,
                    "status": "excluded", "reason": reason, "split": None,
                    "token_counts": counts}
        decisions.append(decision)
        if normalized:
            _record_counter(shard["normalized"], counts)
        if reason is not None:
            continue
        if blocked and any(gram_sha256(normalized[i:i+5]) in blocked
                           for i in range(len(normalized)-4)):
            decision["reason"] = "blocked_5gram_overlap"
            continue
        candidates.append({**meta, "tokens": normalized, "sentences": runs,
                           "token_counts": counts, "decision": decision})

    duplicate = _Union(len(candidates))
    families = _Union(len(candidates))
    declared_first, exact_first = {}, {}
    sets = []
    for i, doc in enumerate(candidates):
        family = doc["family_id"]
        families.join(i, declared_first.setdefault(family, i))
        key = tuple(doc["tokens"])
        first = exact_first.setdefault(key, i)
        duplicate.join(i, first)
        families.join(i, first)
        sets.append(_trigrams(doc["tokens"]))

    # Pilot bound MAX_DOCUMENTS keeps the exact all-pairs near-duplicate predicate
    # reproducible and false-negative-free for this defined Jaccard criterion.
    # This is NOT a scalable large-corpus LSH implementation.
    near_edges = 0
    for i, j in combinations(range(len(candidates)), 2):
        if candidates[i]["tokens"] == candidates[j]["tokens"]:
            continue
        if _near(sets[i], sets[j]):
            duplicate.join(i, j)
            families.join(i, j)
            near_edges += 1

    retained = set()
    for indices in duplicate.clusters().values():
        representative = min(indices)
        retained.add(representative)
        for index in indices:
            if index == representative:
                continue
            # Exact duplicates connected indirectly via another representative
            # should still get an exact exclusion reason, not near.
            reason = ("duplicate_exact" if exact_first[tuple(candidates[index]["tokens"])] != index
                      else "duplicate_near")
            candidates[index]["decision"]["reason"] = reason

    groups = {}
    for indices in families.clusters().values():
        component_id = sha256(sorted({candidates[i]["family_id"] for i in indices}))
        eligible = []
        for i in indices:
            candidates[i]["decision"]["component_id"] = component_id
            if i in retained:
                eligible.append(i)
        if eligible:
            if component_id in groups:
                raise ValueError("duplicate component_id")
            groups[component_id] = eligible

    ranks = sorted(groups, key=lambda group: (
        sha256(["g2_family_split_v1", config["seed"], group]), group))
    n = len(ranks)
    val_count = min(n - 1, max(1, n * config["validation_percent"] // 100)) if n >= 2 else 0
    assigned = {group: ("internal_val" if rank < val_count else "train")
                for rank, group in enumerate(ranks)}
    outputs = {split: [] for split in SPLITS}
    accepted_counts = {split: token_counts() for split in SPLITS}
    quotas = config["quotas"]
    for group in ranks:
        split = assigned[group]
        component_counts = token_counts()
        for i in groups[group]:
            _counts_add(component_counts, candidates[i]["token_counts"])
        if any(accepted_counts[split][lang] + component_counts[lang] >
               quotas[split][lang]["max"] for lang in ("ru", "en")):
            for i in groups[group]:
                candidates[i]["decision"]["reason"] = "quota_max_whole_component"
            continue
        _counts_add(accepted_counts[split], component_counts)
        for i in groups[group]:
            doc = candidates[i]
            decision = doc["decision"]
            decision.update(status="accepted", reason=None, split=split)
            out = {k: v for k, v in doc.items() if k != "decision"}
            out.update(component_id=group, split=split)
            outputs[split].append(out)

    # Export canonical G1 order, not declaration order or hash-rank order.
    # The rank determines quota selection only; counts are not oversampled.
    for split in SPLITS:
        outputs[split].sort(key=_row_key)

    quota_failures = []
    for split in SPLITS:
        if not outputs[split]:
            quota_failures.append({"split": split, "reason": "empty_split"})
        for lang in ("ru", "en"):
            got = accepted_counts[split][lang]
            req = quotas[split][lang]
            if not req["min"] <= got <= req["max"]:
                quota_failures.append({"split": split, "language": lang, "actual": got,
                                      "minimum": req["min"], "maximum": req["max"],
                                      "reason": "language_quota_shortfall"})
    quota_ok = not quota_failures
    if outputs["train"] and outputs["internal_val"]:
        verify_split_isolation(outputs["train"], outputs["internal_val"])

    for decision in decisions:
        shard = shard_counts[decision["shard_id"]]
        counts = decision["token_counts"]
        if decision["status"] == "accepted":
            split = decision["split"]
            _record_counter(shard[split], counts)
            if split == "train":
                shard["records_contributing"] += 1
        else:
            reason = decision["reason"]
            if not reason:
                raise AssertionError("unaccounted excluded row")
            _exclusion_add(shard["exclusions"], reason, counts)
            _exclusion_add(exclusion_counts, reason, counts)
    for shard in shard_counts.values():
        classified = sum(shard[split]["records"] for split in SPLITS)
        classified += sum(reason["records"] for reason in shard["exclusions"].values())
        if shard["records_seen"] != classified:
            raise AssertionError("unreconciled document accounting")
        classified_counts = token_counts()
        for detail in (shard["train"], shard["internal_val"], *shard["exclusions"].values()):
            _counts_add(classified_counts, detail["lexical_tokens"])
        if classified_counts != shard["normalized"]["lexical_tokens"]:
            raise AssertionError("unreconciled normalized lexical accounting")
    source_counts = {}
    for shard in shard_counts.values():
        source = source_counts.setdefault(shard["source_id"], _counter_new(shard["source_id"]))
        for counter in ("records_seen", "unique_records_seen", "records_contributing"):
            # unique_records_seen is a sum of distinct shard-local identities;
            # only accepted documents are globally deduplicated.
            source[counter] += shard[counter]
        for split in (*SPLITS, "normalized"):
            source[split]["records"] += shard[split]["records"]
            _counts_add(source[split]["lexical_tokens"], shard[split]["lexical_tokens"])
        for reason, detail in shard["exclusions"].items():
            aggregate = source["exclusions"].setdefault(reason, _split_counts())
            aggregate["records"] += detail["records"]
            _counts_add(aggregate["lexical_tokens"], detail["lexical_tokens"])
        _merge_drops(source["normalization_drops"], shard["normalization_drops"])
    return {
        **outputs,
        "shard_counts": shard_counts,
        "source_counts": source_counts,
        "exclusion_counts": exclusion_counts,
        "normalization_drops": normalization_drops,
        "policy": policy,
        "decisions": decisions,
        "digests": {"train_sha256": sha256(outputs["train"]),
                    "internal_val_sha256": sha256(outputs["internal_val"]),
                    "decisions_sha256": sha256(decisions),
                    "policy_sha256": sha256(policy)},
        "quota_ok": quota_ok,
        "quota_failures": quota_failures,
        "accepted_counts": accepted_counts,
        "group_counts": {
            "normalized_candidates": len(candidates),
            "dedup_clusters": len(retained),
            "near_edges": near_edges,
            "components_before_quota": n,
            "assigned_train": n - val_count,
            "assigned_internal_val": val_count,
            "accepted_train": len({row["component_id"] for row in outputs["train"]}),
            "accepted_internal_val": len({row["component_id"] for row in outputs["internal_val"]}),
        },
    }
