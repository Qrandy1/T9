"""G1: fail-closed, synthetic-only offline intake for the clean-corpus pilot.

The caller must explicitly allow a synthetic fixture. A self-asserted manifest is
not a real-data approval; this version has no real-data mode. No downloader,
legacy paths, production resources, network, trainer or model are used.
"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import stat
from typing import Any

SCHEMA_VERSION = 1
MAX_MANIFEST = 2 * 1024 * 1024
MAX_EVIDENCE_FILE = 2 * 1024 * 1024
MAX_SHARD_BYTES = 8 * 1024 * 1024
MAX_TOTAL_BYTES = 32 * 1024 * 1024
MAX_DOC_BYTES = 256 * 1024
MAX_RECORDS = 100_000
SCOPES = (
    "text_use", "dataset_assembly", "cache_storage", "dictionary_derivation",
    "morphology_derivation", "ngram_derivation", "model_training",
    "dictionary_distribution", "morphology_distribution", "ngram_distribution",
    "weights_distribution", "dataset_distribution",
)
PREPARE_SCOPES = frozenset(SCOPES[:7])
FIXTURE_VERSION = "fixture-v1"
FIXTURE_STAMP = "2026-01-01T00:00:00Z"
FIXTURE_LICENSE = b"SYNTHETIC LICENSE FINGERPRINT ONLY. No license grant or real rights decision.\n"
ID = re.compile(r"[a-z][a-z0-9_-]{0,63}\Z")
DOC_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}\Z")
SHA = re.compile(r"[0-9a-f]{64}\Z")
UTC = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\Z")
RESERVED_NAMES = {"con", "prn", "aux", "nul", "clock$"} | {
    f"{prefix}{i}" for prefix in ("com", "lpt") for i in range(1, 10)
}
PROHIBITED_SOURCE_MARKERS = ("legacy", "telegram", "release_test", "release-test",
                             "deepseek", "neural-error-detector", "neural_error_detector")
FILE_ROLES = {"source_snapshot", "license_text", "rights_decision", "shard"}


class IntakeError(ValueError):
    """Rejected intake: caller must abort the run, never emit a full-use receipt."""


def require(condition: Any, message: str) -> None:
    if not condition:
        raise IntakeError(message)


def canonical(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode("utf-8")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def parse_json(data: bytes, where: str) -> Any:
    """UTF-8 only; reject duplicate keys, nonfinite constants and malformed UTF-8."""
    def pairs(items):
        value = {}
        for key, item in items:
            require(key not in value, f"{where}: duplicate JSON key {key!r}")
            value[key] = item
        return value

    def reject_constant(value):
        raise IntakeError(f"{where}: nonfinite JSON number")

    try:
        value = json.loads(data.decode("utf-8", errors="strict"), object_pairs_hook=pairs,
                           parse_constant=reject_constant)
        # Prohibit lone surrogates/other noncanonical values anywhere in the object.
        canonical(value)
        return value
    except (UnicodeError, json.JSONDecodeError, RecursionError, ValueError) as exc:
        if isinstance(exc, IntakeError):
            raise
        raise IntakeError(f"{where}: invalid JSON") from None


def keys(value: Any, expected, where: str) -> dict:
    require(type(value) is dict, f"{where}: expected object")
    require(set(value) == set(expected), f"{where}: missing or unknown fields")
    return value


def valid_id(value: Any, where: str) -> None:
    require(type(value) is str and ID.fullmatch(value) and value not in RESERVED_NAMES,
            f"{where}: invalid or reserved identifier")
    require(not any(marker in value for marker in PROHIBITED_SOURCE_MARKERS),
            f"{where}: prohibited or legacy identifier")


def valid_ref(value: Any, where: str) -> None:
    require(type(value) is str and re.fullmatch(r"[a-z][a-z0-9_-]{0,95}", value),
            f"{where}: invalid file reference")


def valid_hash(value: Any, where: str) -> None:
    require(type(value) is str and SHA.fullmatch(value) is not None and value != "0" * 64,
            f"{where}: exact SHA-256 required")


def valid_text(value: Any, where: str, limit: int = 1024) -> None:
    require(type(value) is str and bool(value.strip()) and len(value.encode("utf-8")) <= limit,
            f"{where}: missing/oversize text metadata")
    require(not any(ord(ch) < 32 or ord(ch) == 127 for ch in value), f"{where}: control characters forbidden")


def valid_timestamp(value: Any, where: str) -> None:
    require(type(value) is str and UTC.fullmatch(value), f"{where}: exact UTC timestamp required")
    try:
        when = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        raise IntakeError(f"{where}: invalid timestamp") from None
    require(when <= datetime.now(timezone.utc), f"{where}: rights decision dated in the future")


def index(records: Any, where: str, file_ids: bool = False) -> dict:
    require(type(records) is list and bool(records), f"{where}: nonempty list required")
    result = {}
    for item in records:
        require(type(item) is dict and "id" in item, f"{where}: missing identifier")
        identifier = item["id"]
        (valid_ref if file_ids else valid_id)(identifier, where)
        require(identifier not in result, f"{where}: duplicate identifier {identifier}")
        result[identifier] = item
    return result


def expected_decision(source: dict, files: dict) -> dict:
    """Exact v1 registry decision binding; not a legal decision generator."""
    return {
        "schema_version": SCHEMA_VERSION,
        "source_id": source["id"], "name": source["name"],
        "primary_url": source["primary_url"], "revision": source["revision"],
        "version": source["version"],
        "snapshot_sha256": files[source["snapshot_file"]]["sha256"],
        "license_expression": source["license"]["expression"],
        "license_version": source["license"]["version"],
        "primary_evidence": [{"url": ev["url"], "sha256": files[ev["file"]]["sha256"]}
                             for ev in source["license"]["primary_evidence"]],
        "decision": {name: value for name, value in source["rights"].items()
                     if name != "decision_file"},
    }


def expected_snapshot(source: dict, shards: list, files: dict) -> dict:
    return {
        "schema_version": SCHEMA_VERSION,
        "kind": "synthetic-member-pin-v1",
        "source_id": source["id"],
        "version": source["version"],
        "members": [{"shard_id": s["id"], "member": s["member"],
                     "bytes": files[s["file"]]["bytes"], "sha256": files[s["file"]]["sha256"]}
                    for s in shards if s["source"] == source["id"]],
    }


def validate_manifest(manifest: dict, allow_synthetic: bool = False) -> tuple[dict, dict, dict]:
    """Pure preflight: validate *all* decisions, paths, and declarations before IO."""
    keys(manifest, ("schema_version", "purpose", "files", "sources", "shards"), "manifest")
    require(type(manifest["schema_version"]) is int and manifest["schema_version"] == SCHEMA_VERSION,
            "manifest: unsupported schema version")
    require(allow_synthetic is True and manifest["purpose"] == "synthetic",
            "manifest: synthetic-only explicit opt-in required; no approved real-data mode")
    files = index(manifest["files"], "files", file_ids=True)
    sources = index(manifest["sources"], "sources")
    shards = index(manifest["shards"], "shards")
    paths, used, total = set(), set(), 0
    for fid, f in files.items():
        keys(f, ("id", "path", "role", "classification", "bytes", "sha256"), f"file {fid}")
        require(type(f["role"]) is str and f["role"] in FILE_ROLES,
                f"file {fid}: unknown/legacy role")
        require(f["classification"] == "synthetic", f"file {fid}: non-synthetic classification")
        lim = MAX_SHARD_BYTES if f["role"] == "shard" else MAX_EVIDENCE_FILE
        require(type(f["bytes"]) is int and 0 < f["bytes"] <= lim, f"file {fid}: invalid byte size")
        total += f["bytes"]
        valid_hash(f["sha256"], f"file {fid}")
        p = f["path"]
        require(type(p) is str and p and p not in paths, f"file {fid}: duplicate or invalid path")
        # Exact relative path shapes are additionally enforced per role/ref below.
        require(all(piece not in ("", ".", "..") and re.fullmatch(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?", piece)
                    and piece.split(".", 1)[0].lower() not in RESERVED_NAMES for piece in p.split("/")),
                f"file {fid}: unsafe path")
        paths.add(p)
    require(total <= MAX_TOTAL_BYTES, "manifest: input fixture exceeds bounded total size")

    def file_ref(fid, role, path, where):
        valid_ref(fid, where)
        require(fid in files, f"{where}: unknown file reference {fid}")
        f = files[fid]
        require(f["role"] == role and f["path"] == path, f"{where}: wrong role or unsafe path")
        require(fid not in used, f"{where}: repeated file reference {fid}")
        used.add(fid)
        return f

    # No protected corpus or metadata bytes can be opened until every source passes.
    for sid, source in sources.items():
        where = f"source {sid}"
        keys(source, ("id", "name", "version", "primary_url", "revision", "snapshot_file", "license", "rights"), where)
        valid_text(source["name"], where)
        require(source["version"] == FIXTURE_VERSION and source["primary_url"] == f"https://example.invalid/{sid}",
                f"{where}: only exact synthetic source version/identity accepted")
        rev = keys(source["revision"], ("kind", "value"), where + ".revision")
        require(rev["kind"] == "sha256", f"{where}: content-addressed revision required")
        valid_hash(rev["value"], where + ".revision")
        snapshot = file_ref(source["snapshot_file"], "source_snapshot", f"sources/{sid}/snapshot.json", where)
        require(rev["value"] == snapshot["sha256"], f"{where}: revision does not match snapshot SHA-256")
        license = keys(source["license"], ("expression", "version", "primary_evidence"), where + ".license")
        require(license["expression"] == "LicenseRef-SyntheticOnly" and license["version"] == FIXTURE_VERSION,
                f"{where}: unresolved/non-synthetic license")
        evs = license["primary_evidence"]
        require(type(evs) is list and len(evs) == 1, f"{where}: missing/ambiguous primary license evidence")
        ev = keys(evs[0], ("url", "file"), where + ".license.primary_evidence")
        require(ev["url"] == f"https://example.invalid/{sid}/license", f"{where}: wrong license evidence URL")
        file_ref(ev["file"], "license_text", f"sources/{sid}/LICENSE.txt", where)
        rights = keys(source["rights"], ("decision_file", "reviewer_role", "decided_at", "scopes",
                                         "upstream_review", "privacy_review", "obligations", "obligations_status"),
                       where + ".rights")
        file_ref(rights["decision_file"], "rights_decision", f"sources/{sid}/decision.json", where)
        require(rights["reviewer_role"] == "synthetic-fixture", f"{where}: explicit synthetic decision required")
        valid_timestamp(rights["decided_at"], where + ".rights.decided_at")
        require(rights["privacy_review"] == "approved" and rights["upstream_review"] == "approved",
                f"{where}: privacy or upstream rights not approved")
        require(rights["obligations_status"] == "none" and rights["obligations"] == [],
                f"{where}: unresolved rights obligations")
        keys(rights["scopes"], SCOPES, where + ".rights.scopes")
        for scope, status in rights["scopes"].items():
            expected = "approved" if scope in PREPARE_SCOPES else "not_applicable"
            require(status == expected, f"{where}: rights scope {scope} must be {expected}")

    # This pilot is all-or-nothing. Disallowed members are rejected, not a coerced receipt.
    members, raw_hashes, source_refs, names = set(), set(), set(), set()
    for shard_id, shard in shards.items():
        where = f"shard {shard_id}"
        keys(shard, ("id", "source", "member", "disposition", "file", "reason_code", "reason", "neural_input"), where)
        sid = shard["source"]
        valid_id(sid, where + ".source")
        require(sid in sources, f"{where}: unknown source")
        source_refs.add(sid)
        require(shard["disposition"] == "admitted" and shard["reason_code"] == "approved_processed",
                f"{where}: not explicitly admitted; rights gate aborted")
        valid_text(shard["reason"], where)
        require(shard["member"] == f"{shard_id}.jsonl", f"{where}: unknown/unsafe member")
        member = (sid, shard["member"])
        require(member not in members, f"{where}: duplicate member")
        members.add(member)
        f = file_ref(shard["file"], "shard", f"raw/{shard_id}.jsonl", where)
        require(f["sha256"] not in raw_hashes, f"{where}: duplicate shard SHA-256")
        raw_hashes.add(f["sha256"])
        neural = keys(shard["neural_input"], ("name", "url", "kind", "token_budget", "repeat"), where + ".neural_input")
        require(neural["name"] == f"synthetic-{shard_id}" and neural["name"] not in names,
                f"{where}: duplicate or unknown configured source name")
        names.add(neural["name"])
        require(neural["kind"] == "synthetic-fixture" and neural["url"] == f"https://example.invalid/{sid}/{shard['member']}",
                f"{where}: non-synthetic or unknown source URL")
        require(type(neural["token_budget"]) is int and 1 <= neural["token_budget"] <= 10_000_000 and
                type(neural["repeat"]) is int and neural["repeat"] == 1,
                f"{where}: invalid budget or repeat (prototype no replay)")
    require(source_refs == set(sources), "manifest: source without admitted shard")
    require(used == set(files), "manifest: unknown/unreferenced file entries")
    return files, sources, shards


class _Root:
    """Pinned POSIX directory descriptor. Fail closed if no no-follow openat.

    Ancestors as well as root components are walked from /. No absolute path,
    symlink or hard link is followed; every declared payload is read once into
    immutable bytes. The bounded proof-of-concept is not an OS sandbox for a
    concurrently hostile process; the caller owns an isolated trusted root.
    """
    def __init__(self, path):
        self.path = Path(path)
        self.fd = None
        self.observed = {}

    def __enter__(self):
        require(os.open in os.supports_dir_fd and hasattr(os, "O_NOFOLLOW") and
                hasattr(os, "O_DIRECTORY") and hasattr(os, "O_NONBLOCK"),
                "input root: secure descriptor-relative open unsupported on platform")
        require(".." not in self.path.parts, "input root: parent traversal forbidden")
        absolute = self.path.absolute()
        flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        fd = None
        try:
            fd = os.open("/", flags)
            for part in absolute.parts[1:]:
                nxt = os.open(part, flags, dir_fd=fd)
                os.close(fd)
                fd = nxt
            self.fd, fd = fd, None
            return self
        except OSError as exc:
            raise IntakeError(f"input root: cannot securely open directory ({exc.strerror})") from None
        finally:
            if fd is not None:
                os.close(fd)

    def __exit__(self, *exc):
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None

    def read(self, rel: str, limit: int, expected_size: int | None = None) -> bytes:
        """Read exact bytes from one nonblocking, no-follow regular-file FD."""
        parts = rel.split("/")
        require(all(piece and piece not in (".", "..") and "\\" not in piece and ":" not in piece for piece in parts),
                "input: unsafe relative path")
        fd = None
        dirs = []
        try:
            current = self.fd
            for piece in parts[:-1]:
                current = os.open(piece, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=current)
                dirs.append(current)
            fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=current)
            before = os.fstat(fd)
            require(stat.S_ISREG(before.st_mode), f"{rel}: non-regular file rejected")
            require(before.st_nlink == 1, f"{rel}: hardlink rejected")
            require(before.st_size <= limit, f"{rel}: file exceeds bound")
            if expected_size is not None:
                require(before.st_size == expected_size, f"{rel}: byte length/SHA-256 mismatch")
            chunks, length = [], 0
            while True:
                block = os.read(fd, min(1024 * 1024, limit + 1 - length))
                if not block:
                    break
                chunks.append(block)
                length += len(block)
                require(length <= limit, f"{rel}: file exceeds bound during read")
            after = os.fstat(fd)
            attrs = ("st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns")
            require(all(getattr(before, k) == getattr(after, k) for k in attrs) and length == after.st_size,
                    f"{rel}: file changed while reading")
            self.observed[rel] = tuple(getattr(after, k) for k in attrs)
            return b"".join(chunks)
        except OSError as exc:
            raise IntakeError(f"{rel}: cannot securely open/read (symlink or inaccessible file: {exc.strerror})") from None
        finally:
            if fd is not None:
                os.close(fd)
            for directory in reversed(dirs):
                os.close(directory)

    def verify_unchanged(self) -> None:
        """Final identity/metadata check, reopening no bytes for interpretation.

        Even if a file is replaced after this check, only the previously verified
        immutable bytes are retained. The final check catches concurrent writes
        or path replacement during intake of other shards.
        """
        attrs = ("st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns")
        for rel, expected in self.observed.items():
            parts = rel.split("/")
            dirs = []
            fd = None
            try:
                current = self.fd
                for piece in parts[:-1]:
                    current = os.open(piece, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=current)
                    dirs.append(current)
                fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=current)
                actual = os.fstat(fd)
                require(tuple(getattr(actual, k) for k in attrs) == expected,
                        f"{rel}: file identity/metadata changed after verification")
            except OSError as exc:
                raise IntakeError(f"{rel}: file changed after verification ({exc.strerror})") from None
            finally:
                if fd is not None:
                    os.close(fd)
                for directory in reversed(dirs):
                    os.close(directory)

    def write_new(self, rel: str, data: bytes) -> None:
        """Fixture-only exclusive write under the already-pinned directory."""
        parts = rel.split("/")
        require(all(piece and piece not in (".", "..") and "\\" not in piece and ":" not in piece for piece in parts),
                "fixture: unsafe relative path")
        dirs = []
        fd = None
        try:
            current = self.fd
            for piece in parts[:-1]:
                try:
                    os.mkdir(piece, mode=0o700, dir_fd=current)
                except FileExistsError:
                    pass
                current = os.open(piece, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=current)
                dirs.append(current)
            fd = os.open(parts[-1], os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                         mode=0o600, dir_fd=current)
            with os.fdopen(fd, "wb") as fp:
                fd = None
                fp.write(data)
        except OSError as exc:
            raise IntakeError(f"{rel}: cannot securely create fixture file ({exc.strerror})") from None
        finally:
            if fd is not None:
                os.close(fd)
            for directory in reversed(dirs):
                os.close(directory)

    def inventory(self, paths: set[str]) -> None:
        """Reject unknown/missing entries using directory metadata, not content."""
        tree = {}
        for rel in paths:
            current = tree
            parts = rel.split("/")
            for part in parts[:-1]:
                current = current.setdefault(part, {})
            current[parts[-1]] = None

        def walk(fd, expected, prefix):
            try:
                observed = set(os.listdir(fd))
                require(observed == set(expected), f"{prefix}: unknown or missing input inventory entries")
                for name, children in expected.items():
                    if children is not None:
                        nxt = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                        try:
                            walk(nxt, children, prefix + name + "/")
                        finally:
                            os.close(nxt)
            except OSError as exc:
                raise IntakeError(f"{prefix}: cannot securely inspect input inventory ({exc.strerror})") from None
        walk(self.fd, tree, "input root/")


def load_manifest(root: Path) -> dict:
    """Safely load only the fixed manifest filename; no payload file reads."""
    with _Root(root) as reader:
        manifest = parse_json(reader.read("manifest.json", MAX_MANIFEST), "manifest.json")
        require(type(manifest) is dict, "manifest: expected object")
        return manifest


def parse_docs(data: bytes, source_id: str, shard_id: str) -> list[dict]:
    """Parse verified bounded JSONL bytes; no revisiting a mutable raw path."""
    records, seen = [], set()
    require(data.endswith(b"\n"), f"shard {shard_id}: JSONL must end in LF")
    for ordinal, line in enumerate(data[:-1].split(b"\n"), start=1):
        where = f"shard {shard_id} record {ordinal}"
        require(ordinal <= MAX_RECORDS and 0 < len(line) <= MAX_DOC_BYTES, f"{where}: record count/bytes exceed bound")
        record = keys(parse_json(line, where), ("doc_id", "family_id", "lang", "text"), where)
        for name in ("doc_id", "family_id"):
            value = record[name]
            require(type(value) is str and DOC_ID.fullmatch(value), f"{where}: invalid {name}")
        require(record["doc_id"] not in seen, f"{where}: duplicate doc_id inside shard")
        seen.add(record["doc_id"])
        require(record["lang"] in ("ru", "en"), f"{where}: unsupported language label")
        require(type(record["text"]) is str, f"{where}: expected text string")
        records.append(dict(record, source_id=source_id, shard_id=shard_id,
                            record_id=record["doc_id"], ordinal=ordinal))
    require(bool(records), f"shard {shard_id}: no records")
    return records


def intake(input_root: Path, manifest: dict, allow_synthetic: bool = False) -> tuple[list[dict], dict]:
    """Validate complete synthetic allowlist, then verify every actual input.

    Returns documents in declared shard and physical record order, and immutable
    *observed* bytes plus metadata for subsequent lineage. Failed attempts return
    no snapshot; callers should record the refusal, not invent actual-use rows.
    """
    # Freeze caller-supplied metadata; no mutable-object TOCTOU after preflight.
    try:
        manifest_data = canonical(manifest)
    except (TypeError, ValueError, UnicodeError, RecursionError):
        raise IntakeError("manifest: invalid canonical JSON") from None
    require(len(manifest_data) <= MAX_MANIFEST, "manifest exceeds size bound")
    frozen = parse_json(manifest_data, "manifest")
    files, sources, shards = validate_manifest(frozen, allow_synthetic)
    verified = {}

    def read_verified(reader, fid):
        entry = files[fid]
        bound = MAX_SHARD_BYTES if entry["role"] == "shard" else MAX_EVIDENCE_FILE
        data = reader.read(entry["path"], bound, expected_size=entry["bytes"])
        require(len(data) == entry["bytes"] and sha256(data) == entry["sha256"],
                f"{entry['path']}: byte length/SHA-256 mismatch")
        verified[fid] = data
        return data

    docs, observations = [], {}
    with _Root(input_root) as reader:
        disk = parse_json(reader.read("manifest.json", MAX_MANIFEST), "manifest.json")
        require(canonical(disk) == manifest_data, "manifest: passed metadata differs from on-disk manifest")
        reader.inventory({"manifest.json", *(file["path"] for file in files.values())})
        # Source evidence is metadata; all rights are already preflighted. Verify
        # every source revision/membership/decision before opening any raw shard.
        for source in sources.values():
            snap = parse_json(read_verified(reader, source["snapshot_file"]), "source snapshot")
            require(canonical(snap) == canonical(expected_snapshot(source, list(shards.values()), files)),
                    f"source {source['id']}: unknown or mismatched shard member pin")
            for ev in source["license"]["primary_evidence"]:
                require(read_verified(reader, ev["file"]) == FIXTURE_LICENSE,
                        f"source {source['id']}: synthetic license evidence marker mismatch")
            decision = parse_json(read_verified(reader, source["rights"]["decision_file"]), "rights decision")
            require(canonical(decision) == canonical(expected_decision(source, files)),
                    f"source {source['id']}: rights evidence does not bind revision/license/scopes")
        for shard in shards.values():
            data = read_verified(reader, shard["file"])
            records = parse_docs(data, shard["source"], shard["id"])
            docs.extend(records)
            require(len(docs) <= MAX_RECORDS, "aggregate fixture exceeds record-count bound")
            observations[shard["id"]] = {"sha256": sha256(data), "bytes": len(data), "records_seen": len(records)}
        # Detect inventory insertion/removal during read. No path is reopened to
        # parse or copy payload; evidence remains the validated immutable bytes.
        reader.inventory({"manifest.json", *(file["path"] for file in files.values())})
        reader.verify_unchanged()
    require(set(verified) == set(files), "incomplete actual input observation")
    return docs, {"manifest_sha256": sha256(manifest_data), "validated_files": files,
                  "verified_bytes": verified, "shard_observations": observations,
                  "manifest": frozen}


def make_synthetic_manifest(root: Path, shard_specs: list[dict]) -> dict:
    """Generate bounded, intentionally fictitious fixture evidence and corpus.

    Writes no real-world corpus; all claims are fixture-only, distribution scopes
    are inapplicable. Use a fresh caller-owned empty directory. Never overwrite.
    """
    require(type(shard_specs) is list and bool(shard_specs), "fixture: nonempty shard specs required")
    files, payloads, sources, shards = {}, {}, [], []

    def add(fid, role, path, payload):
        require(fid not in files, f"fixture: duplicate file {fid}")
        data = payload if isinstance(payload, bytes) else canonical(payload)
        files[fid] = {"id": fid, "path": path, "role": role, "classification": "synthetic",
                      "bytes": len(data), "sha256": sha256(data)}
        payloads[fid] = data
        return fid

    seen_sources = []
    for spec in shard_specs:
        require(type(spec) is dict and set(spec) in ({"id", "source_id", "documents"},
                                                     {"id", "source_id", "documents", "token_budget"}),
                "fixture: invalid spec fields")
        sid, shard_id = spec["source_id"], spec["id"]
        valid_id(sid, "fixture source")
        valid_id(shard_id, "fixture shard")
        documents = spec["documents"]
        require(type(documents) is list and bool(documents), "fixture: nonempty documents required")
        data = b"".join(canonical(doc) + b"\n" for doc in documents)
        parse_docs(data, sid, shard_id)
        raw = add("raw-" + shard_id, "shard", f"raw/{shard_id}.jsonl", data)
        member = f"{shard_id}.jsonl"
        shards.append({"id": shard_id, "source": sid, "member": member, "disposition": "admitted",
                       "file": raw, "reason_code": "approved_processed",
                       "reason": "Fictional synthetic fixture; no real source or grant.",
                       "neural_input": {"name": f"synthetic-{shard_id}", "url": f"https://example.invalid/{sid}/{member}",
                                        "kind": "synthetic-fixture", "token_budget": spec.get("token_budget", 1_000_000),
                                        "repeat": 1}})
        if sid not in seen_sources:
            seen_sources.append(sid)
    for sid in seen_sources:
        version = FIXTURE_VERSION
        source = {"id": sid, "name": f"Fictional synthetic {sid}", "version": version,
                  "primary_url": f"https://example.invalid/{sid}", "revision": None,
                  "snapshot_file": sid + "-snapshot", "license": None, "rights": None}
        add(source["snapshot_file"], "source_snapshot", f"sources/{sid}/snapshot.json",
            expected_snapshot(source, shards, files))
        source["revision"] = {"kind": "sha256", "value": files[source["snapshot_file"]]["sha256"]}
        license_id = add(sid + "-license", "license_text", f"sources/{sid}/LICENSE.txt", FIXTURE_LICENSE)
        source["license"] = {"expression": "LicenseRef-SyntheticOnly", "version": version,
                             "primary_evidence": [{"file": license_id, "url": f"https://example.invalid/{sid}/license"}]}
        source["rights"] = {"decision_file": sid + "-decision", "reviewer_role": "synthetic-fixture",
                            "decided_at": FIXTURE_STAMP,
                            "scopes": {scope: ("approved" if scope in PREPARE_SCOPES else "not_applicable") for scope in SCOPES},
                            "upstream_review": "approved", "privacy_review": "approved",
                            "obligations": [], "obligations_status": "none"}
        add(source["rights"]["decision_file"], "rights_decision", f"sources/{sid}/decision.json",
            expected_decision(source, files))
        sources.append(source)
    manifest = {"schema_version": SCHEMA_VERSION, "purpose": "synthetic", "files": list(files.values()),
                "sources": sources, "shards": shards}
    validate_manifest(manifest, allow_synthetic=True)
    root = Path(root)
    # No overwrite; an explicitly provided empty staging directory is supported.
    # Verify the parent through openat before creating the root; no symlink parents.
    require(root.name and root.name not in (".", "..") and ".." not in root.parts,
            "fixture root: unsafe directory name")
    with _Root(root.parent) as parent:
        try:
            os.mkdir(root.name, mode=0o700, dir_fd=parent.fd)
        except FileExistsError:
            pass
        except OSError as exc:
            raise IntakeError(f"fixture root: cannot create directory ({exc.strerror})") from None
    with _Root(root) as writer:
        writer.inventory(set())
        for fid, entry in files.items():
            writer.write_new(entry["path"], payloads[fid])
        writer.write_new("manifest.json", canonical(manifest) + b"\n")
        writer.inventory({"manifest.json", *(file["path"] for file in files.values())})
    return manifest
