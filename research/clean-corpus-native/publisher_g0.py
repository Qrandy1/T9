"""Exact G0 Tatoeba metadata contract, NOT an acquisition/real-mode launcher.

This module never performs network I/O or reads text artifacts. It checks a
would-be detached metadata/approval packet; no receipt is fabricated or saved.
A matching hash proves byte identity, not authorization or a legal conclusion.
Independent adapter review and actual acquisition evidence remain external gates.
"""
from __future__ import annotations

from datetime import datetime, timezone
from hashlib import sha256
import re

from intake import (PUBLISHER_REAL_SOURCE, PUBLISHER_FILES, PUBLISHER_SCOPES, MAX_DECODED, MAX_METADATA,
                    IntakeError, canonical, exact, check, sha, json_value)

G0_REVISION = "306672d0b8dd4139207ccb7037d3dd131e8629c7"
SOURCE = PUBLISHER_REAL_SOURCE
LICENSE = "CC0-1.0"
BASE_URL = "https://downloads.tatoeba.org/exports/per_language/"
SNAPSHOT = "2026-12-19"
# Exact catalog observations, not hashes of content and not actual HTTP headers.
CATALOG = {
    "ru_cc0": (518547, "19-Dec-2026 06:35"),
    "en_cc0": (1288887, "19-Dec-2026 06:35"),
    "ru_base": (6823416, "19-Dec-2026 06:53"),
    "en_base": (6813047, "19-Dec-2026 06:53"),
}
REVIEW_FIELDS = {"schema_version", "purpose", "mode", "g0_revision", "adapter_commit",
                 "adapter_tree", "reviewer_evidence_sha256", "owner_scope_evidence_sha256",
                 "source_id", "snapshot", "license", "scopes", "members"}
RETRIEVAL_FIELDS = {"schema_version", "mode", "review_sha256", "g0_revision", "source_id",
                    "snapshot", "members", "license_evidence_sha256", "catalog_evidence_sha256"}
GIT_SHA = re.compile(r"[0-9a-f]{40}\Z")
UTC = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\Z")


def expected_members():
    return {role: {"url": BASE_URL + PUBLISHER_FILES[role], "compressed_bytes": size,
                   "catalog_modified": modified} for role, (size, modified) in CATALOG.items()}


def packet_object(data, expected_sha, fields, label):
    sha(expected_sha, label + " expected hash")
    check(type(data) is bytes and 0 < len(data) <= MAX_METADATA, label + " byte limit")
    check(sha256(data).hexdigest() == expected_sha, label + " hash mismatch")
    obj = exact(json_value(data, label), fields, label)
    check(canonical(obj) == data, label + " is not canonical")
    check(type(obj["schema_version"]) is int and obj["schema_version"] == 1,
          label + " unknown schema")
    check(obj["g0_revision"] == G0_REVISION and obj["source_id"] == SOURCE and
          obj["snapshot"] == SNAPSHOT, label + " source or generation outside exact G0")
    return obj


def validate_review(data, expected_sha, *, expected_commit, expected_tree):
    """Require an externally supplied identity, not a self-approval generator."""
    for value in (expected_commit, expected_tree):
        check(type(value) is str and GIT_SHA.fullmatch(value) and value != "0" * 40,
              "invalid independently reviewed Git identity")
    r = packet_object(data, expected_sha, REVIEW_FIELDS, "review")
    check(r["mode"] == "tatoeba-approved-pilot" and r["purpose"] == "independent-adapter-review",
          "review mode or purpose mismatch")
    check(r["adapter_commit"] == expected_commit and r["adapter_tree"] == expected_tree,
          "review not bound to expected tested adapter identity")
    for k in ("reviewer_evidence_sha256", "owner_scope_evidence_sha256"):
        sha(r[k], k)
    check(r["license"] == LICENSE and r["scopes"] == PUBLISHER_SCOPES,
          "review permission escalation or license mismatch")
    check(r["members"] == expected_members(), "review member catalog mismatch")
    return r


def parse_utc(value):
    check(type(value) is str and UTC.fullmatch(value), "invalid retrieval UTC syntax")
    try:
        stamp = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise IntakeError("invalid retrieval UTC") from exc
    # Only the approved weekly generation; do not silently admit future exports.
    check(datetime(2026, 12, 19, 6, 53, tzinfo=timezone.utc) <= stamp <
          datetime(2026, 12, 26, 6, 30, tzinfo=timezone.utc),
          "retrieval outside approved weekly snapshot window")
    return stamp


def validate_retrieval(data, expected_sha, *, review_data, review_sha, expected_commit, expected_tree):
    """Validate complete metadata binding; no download or raw byte verification here."""
    review = validate_review(review_data, review_sha, expected_commit=expected_commit, expected_tree=expected_tree)
    r = packet_object(data, expected_sha, RETRIEVAL_FIELDS, "retrieval")
    check(r["mode"] == "tatoeba-approved-pilot" and r["review_sha256"] == review_sha,
          "retrieval not bound to reviewed receipt")
    for k in ("license_evidence_sha256", "catalog_evidence_sha256"):
        sha(r[k], k)
    exact(r["members"], review["members"], "retrieval members")
    hashes = set()
    for role, expected in review["members"].items():
        m = exact(r["members"][role], {"url", "final_url", "compressed_bytes", "catalog_before",
                  "catalog_after", "compressed_sha256", "decompressed_sha256", "decompressed_bytes",
                  "retrieved_at_utc", "http_last_modified", "http_etag"}, role)
        check(m["url"] == m["final_url"] == expected["url"], role + " unexpected URL/redirect")
        check(type(m["compressed_bytes"]) is int and m["compressed_bytes"] == expected["compressed_bytes"] and
              m["catalog_before"] == m["catalog_after"] == expected["catalog_modified"],
              role + " changed catalog or byte size")
        check(type(m["decompressed_bytes"]) is int and 0 < m["decompressed_bytes"] <= MAX_DECODED,
              role + " invalid decoded byte count")
        for k in ("compressed_sha256", "decompressed_sha256"):
            sha(m[k], role + " " + k)
        check(m["compressed_sha256"] not in hashes, "duplicate compressed member hash")
        hashes.add(m["compressed_sha256"])
        parse_utc(m["retrieved_at_utc"])
        # HTTP headers may be absent, but must be explicitly present in metadata.
        for k in ("http_last_modified", "http_etag"):
            v = m[k]
            check(v is None or (type(v) is str and 0 < len(v) <= 1024 and all(32 <= ord(c) < 127 for c in v)),
                  role + " invalid HTTP metadata")
    return r
