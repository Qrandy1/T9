"""G1 native clean-corpus intake. Synthetic fixtures ONLY; no real-data mode.

Trust boundary: the operator controls and freezes input/output parent directories
while running. Descriptor-relative no-follow reads on Linux; Win32 no-reparse
handles with delete/write sharing denied on Windows. No network or downloads.
"""
from __future__ import annotations

import argparse
import bz2
from contextlib import contextmanager, ExitStack
import ctypes
from datetime import datetime
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import sys
import tempfile

MAX_METADATA = 2 * 1024 * 1024
MAX_ARTIFACT = 2 * 1024 * 1024 * 1024
MAX_DECODED = 8 * 1024 * 1024 * 1024
MAX_LINE = 1024 * 1024
MAX_RECORDS = 10_000_000
BLOCK = 1024 * 1024
SCOPES = [
    "text_use", "dataset_assembly", "cache_storage", "dictionary_derivation",
    "morphology_derivation", "ngram_derivation", "model_training",
]
FIXTURE_LICENSE = b"SYNTHETIC LICENSE FINGERPRINT ONLY. No license grant or real rights decision.\n"
FIXTURE_VERSION = "fixture-v1"
SPECS = {
    "synthetic-tatoeba-cc0": ("tatoeba_cc0", "CC0-1.0", {
        "ru_cc0": "rus_cc0.tsv.bz2", "en_cc0": "eng_cc0.tsv.bz2",
        "sentences_base": "sentences_base.tsv.bz2"}),
    "synthetic-un-v1": ("un_parallel", "LicenseRef-UN-v1.0", {
        "parallel_tsv": "parallel.tsv"}),
    "synthetic-project-authored": ("project_local", "LicenseRef-ProjectAuthored", {
        "local_jsonl": "local.jsonl"}),
}
# Separate exact publisher-shaped synthetic lane. Preserve the old synthetic
# fixture catalog/receipts; do not make real source IDs admissible here.
PUBLISHER_SOURCE = "synthetic-tatoeba-publisher-cc0"
# Real identity is NOT in ALL_SPECS; it can only be used by the separately
# authorized real quarantine entry point.
PUBLISHER_REAL_SOURCE = "tatoeba-cc0-ru-en-2026-12-19"
PUBLISHER_SCOPES = ["text_use", "dataset_assembly", "cache_storage",
                    "dictionary_derivation", "ngram_derivation"]
PUBLISHER_CAP = 250_000
PUBLISHER_FILES = {
    "ru_cc0": "rus/rus_sentences_CC0.tsv.bz2",
    "en_cc0": "eng/eng_sentences_CC0.tsv.bz2",
    "ru_base": "rus/rus_sentences_base.tsv.bz2",
    "en_base": "eng/eng_sentences_base.tsv.bz2",
}
ALL_SPECS = {**SPECS, PUBLISHER_SOURCE: ("tatoeba_publisher_fixture", "CC0-1.0", PUBLISHER_FILES)}
SHA_RE = re.compile(r"[0-9a-f]{64}\Z")
ID_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}\Z")
NUM_ID = re.compile(r"[1-9][0-9]{0,17}\Z")
BASE_ID = re.compile(r"(?:0|[1-9][0-9]{0,17})\Z")
SAFE_NAME = re.compile(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\Z")
RESERVED = {"con", "prn", "aux", "nul", "clock$"} | {
    f"{prefix}{i}" for prefix in ("com", "lpt") for i in range(1, 10)}
PROHIBITED = ("release_test", "release-test", "neural-error-detector",
              "neural_error_detector", "legacy", "telegram", "deepseek")


class IntakeError(ValueError):
    """Fail closed. No committed receipt means no accepted intake."""


def check(condition, message):
    if not condition:
        raise IntakeError(message)


def canonical(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False,
                       sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def json_value(data, where):
    def pairs(items):
        result = {}
        for k, v in items:
            check(k not in result, where + ": duplicate JSON key")
            result[k] = v
        return result

    def bad_number(_value):
        raise IntakeError(where + ": nonfinite JSON number")

    try:
        result = json.loads(data.decode("utf-8", errors="strict"),
                            object_pairs_hook=pairs, parse_constant=bad_number)
        canonical(result)  # reject non-encodable Unicode (e.g. lone surrogate)
        return result
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise IntakeError(where + ": invalid UTF-8/JSON") from exc


def exact(obj, names, where):
    check(type(obj) is dict and set(obj) == set(names), where + ": unexpected/missing fields")
    return obj


def sha(value, where):
    check(type(value) is str and SHA_RE.fullmatch(value) and value != "0" * 64,
          where + ": invalid SHA-256")


def clean_id(value, where):
    check(type(value) is str and ID_RE.fullmatch(value), where + ": invalid identifier")
    check(not any(x in value.lower() for x in PROHIBITED), where + ": forbidden identifier")


def absolute(path):
    p = Path(path)
    check(".." not in p.parts, "parent traversal forbidden")
    if os.name == "nt":
        # Reject UNC/extended device/ADS/drive-relative paths before normalization.
        s = os.fspath(path)
        check(not s.startswith(("\\\\", "//")) and (not p.drive or p.is_absolute()),
              "only ordinary local Windows paths are supported")
    p = Path(os.path.abspath(os.fspath(p)))
    check(not any(marker in part.lower() for part in p.parts for marker in
                  ("release_test", "release-test", "neural-error-detector", "neural_error_detector")),
          "forbidden input/output path")
    if os.name == "nt":
        check(re.fullmatch(r"[A-Za-z]:", p.drive) is not None and p.is_absolute(),
              "only drive-letter Windows paths are supported")
        for part in p.parts[1:]:
            check(":" not in part and not part.endswith((" ", ".")) and
                  part.split(".", 1)[0].lower() not in RESERVED,
                  "unsafe Windows path")
    return p


def _fingerprint(st):
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_nlink


@contextmanager
def _linux_dir(p):
    check(sys.platform.startswith("linux") and hasattr(os, "O_NOFOLLOW") and
          hasattr(os, "O_DIRECTORY"), "secure directory APIs unavailable")
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | getattr(os, "O_CLOEXEC", 0)
    fd = os.open("/", flags)
    try:
        for part in p.parts[1:]:
            new_fd = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = new_fd
        check(stat.S_ISDIR(os.fstat(fd).st_mode), "expected directory")
        yield fd
    finally:
        os.close(fd)


# ctypes Win32 wrappers are defined lazily so module imports on Linux.
def _win_api():
    global _WIN, _FILE_INFO
    try:
        return _WIN, _FILE_INFO
    except NameError:
        from ctypes import wintypes as w

        class FILE_INFO(ctypes.Structure):
            _fields_ = [("dwFileAttributes", w.DWORD), ("ftCreationTime", w.FILETIME),
                        ("ftLastAccessTime", w.FILETIME), ("ftLastWriteTime", w.FILETIME),
                        ("dwVolumeSerialNumber", w.DWORD), ("nFileSizeHigh", w.DWORD),
                        ("nFileSizeLow", w.DWORD), ("nNumberOfLinks", w.DWORD),
                        ("nFileIndexHigh", w.DWORD), ("nFileIndexLow", w.DWORD)]

        api = ctypes.WinDLL("kernel32", use_last_error=True)
        api.CreateFileW.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, ctypes.c_void_p,
                                    w.DWORD, w.DWORD, w.HANDLE]
        api.CreateFileW.restype = w.HANDLE
        api.GetFileInformationByHandle.argtypes = [w.HANDLE, ctypes.POINTER(FILE_INFO)]
        api.GetFileInformationByHandle.restype = w.BOOL
        api.GetFileType.argtypes = [w.HANDLE]
        api.GetFileType.restype = w.DWORD
        api.GetDriveTypeW.argtypes = [w.LPCWSTR]
        api.GetDriveTypeW.restype = w.UINT
        api.CloseHandle.argtypes = [w.HANDLE]
        api.CloseHandle.restype = w.BOOL
        api.MoveFileExW.argtypes = [w.LPCWSTR, w.LPCWSTR, w.DWORD]
        api.MoveFileExW.restype = w.BOOL
        _WIN, _FILE_INFO = api, FILE_INFO
        return api, FILE_INFO


def _win_open(p, directory):
    api, info_cls = _win_api()
    # OPEN_REPARSE_POINT for leaf, BACKUP_SEMANTICS for directory.
    access = 0x80 if directory else 0x80000000
    sharing = 0x1 | 0x2 if directory else 0x1
    flags = 0x00200000 | (0x02000000 if directory else 0)
    h = api.CreateFileW(str(p), access, sharing, None, 3, flags, None)
    check(h not in (None, ctypes.c_void_p(-1).value), "secure Win32 open failed")
    try:
        info = info_cls()
        check(api.GetFileInformationByHandle(h, ctypes.byref(info)) != 0,
              "Win32 identity check failed")
        attrs = info.dwFileAttributes
        check(not attrs & 0x400, "Windows reparse point forbidden")
        check(bool(attrs & 0x10) == directory, "unexpected file type")
        check(api.GetFileType(h) == 1, "non-disk object forbidden")
        if not directory:
            check(info.nNumberOfLinks == 1, "hardlinked input forbidden")
        return h
    except BaseException:
        api.CloseHandle(h)
        raise


@contextmanager
def _windows_dir(p):
    api, _ = _win_api()
    check(api.GetDriveTypeW(p.anchor) == 3, "only fixed local Windows drives supported")
    handles = []
    current = Path(p.anchor)
    try:
        handles.append(_win_open(current, True))
        for part in p.parts[1:]:
            current = current / part
            handles.append(_win_open(current, True))
        yield handles[-1]
    finally:
        for handle in reversed(handles):
            api.CloseHandle(handle)


@contextmanager
def safe_directory(path):
    """Validate and hold secure ancestor directory handles for the given path."""
    p = absolute(path)
    if os.name == "nt":
        with _windows_dir(p):
            yield p
    elif sys.platform.startswith("linux"):
        with _linux_dir(p):
            yield p
    else:
        raise IntakeError("secure native file APIs only implemented for Windows/Linux")


@contextmanager
def safe_input(path):
    """Yield an open binary regular, single-link file. Refuse reparse/symlink paths."""
    p = absolute(path)
    if os.name == "nt":
        import msvcrt
        api, _ = _win_api()
        with _windows_dir(p.parent):
            h = _win_open(p, False)
            try:
                fd = msvcrt.open_osfhandle(h, os.O_RDONLY | os.O_BINARY)
            except BaseException:
                api.CloseHandle(h)
                raise
            with os.fdopen(fd, "rb") as f:
                before = os.fstat(f.fileno())
                check(stat.S_ISREG(before.st_mode), "expected regular file")
                yield f
                check(_fingerprint(before) == _fingerprint(os.fstat(f.fileno())),
                      "input changed during read")
    elif sys.platform.startswith("linux"):
        with _linux_dir(p.parent) as parent:
            # O_NONBLOCK prevents hanging on an unexpected FIFO.
            flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | getattr(os, "O_CLOEXEC", 0)
            fd = os.open(p.name, flags, dir_fd=parent)
            with os.fdopen(fd, "rb") as f:
                before = os.fstat(f.fileno())
                check(stat.S_ISREG(before.st_mode) and before.st_nlink == 1,
                      "nonregular or hardlinked input")
                yield f
                check(_fingerprint(before) == _fingerprint(os.fstat(f.fileno())),
                      "input changed during read")
    else:
        raise IntakeError("secure native file APIs only implemented for Windows/Linux")


def safe_read(path, limit=MAX_METADATA):
    with safe_input(path) as f:
        check(os.fstat(f.fileno()).st_size <= limit, "metadata byte limit exceeded")
        data = f.read(limit + 1)
        check(len(data) <= limit, "metadata byte limit exceeded")
        return data


def _digest(f, limit=MAX_ARTIFACT):
    total = 0
    h = hashlib.sha256()
    while True:
        chunk = f.read(BLOCK)
        if not chunk:
            break
        total += len(chunk)
        check(total <= limit, "artifact byte limit exceeded")
        h.update(chunk)
    return total, h.hexdigest()


def file_digest(path, limit=MAX_ARTIFACT):
    with safe_input(path) as f:
        check(os.fstat(f.fileno()).st_size <= limit, "artifact byte limit exceeded")
        return _digest(f, limit)


@contextmanager
def verified_input(base, ref):
    """Hash before reading and rehash the same descriptor after parsing."""
    with safe_input(base / ref["path"]) as f:
        check(os.fstat(f.fileno()).st_size == ref["bytes"], "artifact size mismatch")
        expected = ref["bytes"], ref["sha256"]
        check(_digest(f) == expected, "artifact SHA-256 mismatch")
        f.seek(0)
        yield f
        f.seek(0)
        check(_digest(f) == expected, "artifact bytes changed during processing")


def publish_output(staging, output):
    """Publish a completed same-parent directory atomically without replacement."""
    s, d = absolute(staging), absolute(output)
    check(s.parent == d.parent and s != d, "publish requires distinct sibling directories")
    with safe_directory(s):
        if os.name == "nt":
            # Release the stage directory's no-delete handle before MoveFileExW;
            # secure parent remains held in the next block. No overwrite flag.
            pass
    with safe_directory(d.parent):
        if os.name == "nt":
            api, _ = _win_api()
            check(api.MoveFileExW(str(s), str(d), 0x8) != 0,
                  "atomic output publish failed (possibly already exists)")
        elif sys.platform.startswith("linux"):
            libc = ctypes.CDLL(None, use_errno=True)
            check(hasattr(libc, "renameat2"), "atomic no-replace rename unavailable")
            fn = libc.renameat2
            fn.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int,
                           ctypes.c_char_p, ctypes.c_uint]
            fn.restype = ctypes.c_int
            with _linux_dir(d.parent) as fd:
                rc = fn(fd, os.fsencode(s.name), fd, os.fsencode(d.name), 1)
                check(rc == 0, "atomic output publish failed")
        else:
            raise IntakeError("unsupported platform")


def file_ref(value, path, role, limit):
    exact(value, ("path", "bytes", "sha256"), role)
    check(value["path"] == path, role + ": unexpected path or source")
    check(all(SAFE_NAME.fullmatch(part) and
              part.split(".", 1)[0].lower() not in RESERVED
              for part in path.split("/")), role + ": unsafe path")
    check(type(value["bytes"]) is int and 0 < value["bytes"] <= limit,
          role + ": invalid declared byte size")
    sha(value["sha256"], role)
    return value


def _read_ref(base, ref, limit=MAX_METADATA):
    data = safe_read(base / ref["path"], limit)
    check(len(data) == ref["bytes"] and hashlib.sha256(data).hexdigest() == ref["sha256"],
          "evidence artifact hash/size mismatch")
    return data


def preflight(manifest_path):
    """Validate all structural and synthetic permission evidence before corpus bytes."""
    p = absolute(manifest_path)
    data = safe_read(p)
    obj = exact(json_value(data, "manifest"), ("schema_version", "mode", "scope", "sources"), "manifest")
    check(type(obj["schema_version"]) is int and obj["schema_version"] == 1,
          "unsupported manifest schema version")
    check(obj["mode"] == "synthetic", "real-data mode is not implemented or authorized")
    base = p.parent
    scope = file_ref(obj["scope"], "scope.json", "scope", MAX_METADATA)
    sources = obj["sources"]
    check(type(sources) is list and 0 < len(sources) <= len(ALL_SPECS), "invalid source inventory")
    seen = set()
    scope_sources = []
    all_files = set()
    for src in sources:
        exact(src, ("source_id", "adapter", "version", "primary_url", "revision",
                    "snapshot", "license_expression", "analog_license", "license",
                    "artifacts"), "source")
        sid = src["source_id"]
        check(type(sid) is str and sid in ALL_SPECS and sid not in seen,
              "source is not a unique exact synthetic identity")
        seen.add(sid)
        adapter, analog, files = ALL_SPECS[sid]
        check(src["adapter"] == adapter and src["version"] == FIXTURE_VERSION and
              src["primary_url"] == "https://example.invalid/" + sid,
              "adapter/version/identity mismatch")
        check(src["license_expression"] == "LicenseRef-SyntheticOnly" and
              src["analog_license"] == analog, "synthetic license evidence mismatch")
        prefix = "sources/" + sid + "/"
        snapshot = file_ref(src["snapshot"], prefix + "snapshot.json", "snapshot", MAX_METADATA)
        license_ref = file_ref(src["license"], prefix + "LICENSE.txt", "license", MAX_METADATA)
        sha(src["revision"], "revision")
        check(src["revision"] == snapshot["sha256"], "revision must be exact snapshot SHA-256")
        exact(src["artifacts"], files, "source member inventory")
        role_hashes = set()
        for role, filename in files.items():
            ref = file_ref(src["artifacts"][role], prefix + filename, role, MAX_ARTIFACT)
            check(ref["sha256"] not in role_hashes and ref["sha256"] not in all_files,
                  "duplicate source artifact bytes")
            role_hashes.add(ref["sha256"])
            all_files.add(ref["sha256"])
        scope_sources.append({
            "source_id": sid, "revision": src["revision"],
            "snapshot_sha256": snapshot["sha256"], "license_sha256": license_ref["sha256"],
        })
    check(PUBLISHER_SOURCE not in seen or seen == {PUBLISHER_SOURCE},
          "publisher fixture must be the sole source")
    scope_data = _read_ref(base, scope)
    expected_scope = {
        "schema_version": 1, "mode": "synthetic", "approval_kind": "fixture-only",
        "scopes": PUBLISHER_SCOPES if PUBLISHER_SOURCE in seen else SCOPES, "sources": scope_sources,
    }
    observed_scope = json_value(scope_data, "scope")
    check(canonical(observed_scope) == canonical(expected_scope), "scope binding mismatch")
    for src in sources:
        expected = {
            "schema_version": 1, "mode": "synthetic",
            **{k: v for k, v in src.items() if k not in ("revision", "snapshot")},
        }
        snapshot_data = _read_ref(base, src["snapshot"])
        check(canonical(json_value(snapshot_data, "snapshot")) == canonical(expected),
              "snapshot membership/revision mismatch")
        check(_read_ref(base, src["license"]) == FIXTURE_LICENSE,
              "synthetic fixture license evidence not exact")
    return base, obj, hashlib.sha256(data).hexdigest(), hashlib.sha256(scope_data).hexdigest()



def _decoded_chunks(stream, compressed):
    if not compressed:
        while True:
            chunk = stream.read(BLOCK)
            if not chunk:
                break
            yield chunk
        return
    # A single complete BZ2 member. BZ2File may tolerate trailing garbage;
    # explicitly reject trailing bytes, concatenated members and truncation.
    decoder = bz2.BZ2Decompressor()
    while not decoder.eof:
        data = stream.read(BLOCK) if decoder.needs_input else b""
        check(not decoder.needs_input or bool(data), "truncated BZ2 input")
        part = decoder.decompress(data, max_length=BLOCK)
        if part:
            yield part
    check(not decoder.unused_data and not stream.read(1), "unexpected bytes after BZ2 stream")


def lines(stream, compressed=False):
    """Bounded decoded line and total bytes; require exact complete UTF-8 stream."""
    count = total = 0
    pending = b""
    try:
        for chunk in _decoded_chunks(stream, compressed):
            total += len(chunk)
            check(total <= MAX_DECODED, "decoded artifact limits exceeded")
            parts = chunk.split(b"\n")
            if len(parts) == 1:
                pending += parts[0]
                check(len(pending) < MAX_LINE, "decoded record too long")
                continue
            for i, part in enumerate(parts[:-1]):
                raw = pending + part if i == 0 else part
                count += 1
                check(len(raw) < MAX_LINE and count <= MAX_RECORDS,
                      "decoded artifact limits exceeded")
                if raw.endswith(b"\r"):
                    raw = raw[:-1]
                check(raw, "empty input row")
                try:
                    yield raw.decode("utf-8", errors="strict")
                except UnicodeError as exc:
                    raise IntakeError("invalid UTF-8 source row") from exc
            pending = parts[-1]
            check(len(pending) < MAX_LINE, "decoded record too long")
        check(not pending, "record missing required LF terminator")
    except (EOFError, OSError) as exc:
        raise IntakeError("compressed input could not be decoded completely") from exc

def text_check(text):
    check(type(text) is str and bool(text.strip()), "missing or empty document text")
    check(len(text.encode("utf-8")) <= MAX_LINE, "document text exceeds byte limit")
    check(not any(ord(c) < 32 or ord(c) == 127 for c in text),
          "control characters in document text")


def tsv_row(line, n):
    parts = line.split("\t")
    check(len(parts) == n, "unexpected TSV column count or embedded tab")
    return parts


def id_once(db, source, doc_id, lang):
    try:
        db.execute("INSERT INTO seen(source, doc, lang) VALUES(?, ?, ?)",
                   (source, doc_id, lang))
    except sqlite3.IntegrityError as exc:
        raise IntakeError("ambiguous or repeated document identity") from exc


class SourceWriter:
    def __init__(self, src, output, db):
        self.src = src
        self.output = output
        self.db = db
        self.accepted = 0
        self.rejected = 0
        self.rejections = {}

    def mark_rejected(self, reason):
        self.rejected += 1
        self.rejections[reason] = self.rejections.get(reason, 0) + 1
        check(self.accepted + self.rejected <= MAX_RECORDS, "source record limit exceeded")

    def mark_seen(self, doc_id, lang):
        id_once(self.db, self.src["source_id"], doc_id, lang)

    def emit(self, doc_id, family, lang, text, role, *, last_modified=None):
        clean_id(doc_id, "doc_id")
        clean_id(family, "family_id")
        check(lang in ("ru", "en"), "unsupported document language")
        text_check(text)
        self.accepted += 1
        check(self.accepted + self.rejected <= MAX_RECORDS, "source record limit exceeded")
        row = {
            "source_id": self.src["source_id"], "revision": self.src["revision"],
            "doc_id": doc_id, "family_id": family, "lang": lang, "text": text,
            "source_sha256": self.src["artifacts"][role]["sha256"],
        }
        if self.src["source_id"] in (PUBLISHER_SOURCE, PUBLISHER_REAL_SOURCE):
            row["last_modified"] = publisher_date(last_modified)
        else:
            check(last_modified is None, "unexpected publisher metadata")
        self.output.write(canonical(row))

    def receipt(self):
        return {
            "source_id": self.src["source_id"], "revision": self.src["revision"],
            "adapter": self.src["adapter"], "snapshot_sha256": self.src["snapshot"]["sha256"],
            "license_sha256": self.src["license"]["sha256"],
            "artifacts": [
                {"role": role, "sha256": ref["sha256"], "bytes": ref["bytes"]}
                for role, ref in self.src["artifacts"].items()
            ],
            "input_records": self.accepted + self.rejected,
            "accepted_records": self.accepted, "rejected_records": self.rejected,
            "rejections": self.rejections,
        }


def _stream_tatoeba(base, src, writer):
    """Synthetic analogue of matched CC0 per-language and sentences_base exports."""
    db = writer.db
    db.execute("CREATE TABLE bases(id TEXT PRIMARY KEY, base TEXT NOT NULL)")
    with verified_input(base, src["artifacts"]["sentences_base"]) as f:
        for line in lines(f, compressed=True):
            sid, parent = tsv_row(line, 2)
            check(NUM_ID.fullmatch(sid) and BASE_ID.fullmatch(parent),
                  "ambiguous or unknown sentences_base encoding")
            try:
                db.execute("INSERT INTO bases VALUES(?,?)", (sid, parent))
            except sqlite3.IntegrityError as exc:
                raise IntakeError("duplicate or conflicting sentences_base ID") from exc
    for role, declared, lang in (("ru_cc0", "rus", "ru"), ("en_cc0", "eng", "en")):
        with verified_input(base, src["artifacts"][role]) as f:
            for line in lines(f, compressed=True):
                sid, lang_code, text = tsv_row(line, 3)
                check(NUM_ID.fullmatch(sid) and lang_code == declared,
                      "malformed ID or language conflicts with CC0 member")
                text_check(text)
                # IDs are global in Tatoeba: duplicate across RU/EN is ambiguous.
                writer.mark_seen(sid, "any")
                row = db.execute("SELECT base FROM bases WHERE id=?", (sid,)).fetchone()
                if row is None:
                    writer.mark_rejected("missing_base")
                    continue
                if row[0] != "0":
                    writer.mark_rejected("translation")
                    continue
                writer.emit(sid, "tatoeba:" + sid, lang, text, role)



# Publisher documentation gives the fourth field, not a fully specified date
# wire syntax. Accept this conservative ISO-like fixture representation; raw
# publisher date syntax must be verified before an operational real run.
PUBLISHER_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}\Z")
PUBLISHER_SENSITIVE = re.compile(
    r"(?:@|[a-z][a-z0-9+.-]*://|www\.|[a-z0-9-]+\.(?:com|org|net|edu|gov|ru|io|рф)\b"
    r"|(?:\d[ \-()+.]*){7,}|[0-9a-f]{32,}|[<>`«»“”\"]"
    r"|(?:passport|паспорт|ssn|phone|телефон|address|адрес|email|e-mail|"
    r"api[-_ ]?key|secret|password|пароль|token|токен)\s*[:=])", re.I)


def publisher_date(value):
    check(type(value) is str and PUBLISHER_DATE.fullmatch(value),
          "invalid publisher modification date syntax")
    try:
        datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
    except ValueError as exc:
        raise IntakeError("invalid publisher modification date") from exc
    return value  # preserve literal metadata; do not infer a timezone


def stream_publisher_members(base, src, writer):
    """Parse four exact roles; caller must independently verify its admission mode."""
    db = writer.db
    db.execute("CREATE TABLE publisher_bases(id TEXT PRIMARY KEY, lang TEXT NOT NULL, "
               "parent TEXT NOT NULL) WITHOUT ROWID")
    for role, lang in (("ru_base", "ru"), ("en_base", "en")):
        with verified_input(base, src["artifacts"][role]) as stream:
            for line in lines(stream, compressed=True):
                sid, parent = tsv_row(line, 2)
                check(NUM_ID.fullmatch(sid) and (BASE_ID.fullmatch(parent) or parent == r"\N"),
                      "invalid publisher base member encoding")
                try:
                    db.execute("INSERT INTO publisher_bases VALUES(?,?,?)", (sid, lang, parent))
                except sqlite3.IntegrityError as exc:
                    raise IntakeError("duplicate or cross-language publisher base ID") from exc
    for role, declared, lang in (("ru_cc0", "rus", "ru"), ("en_cc0", "eng", "en")):
        with verified_input(base, src["artifacts"][role]) as stream:
            for line in lines(stream, compressed=True):
                sid, lang_code, text, modified = tsv_row(line, 4)
                check(NUM_ID.fullmatch(sid) and lang_code == declared,
                      "invalid publisher ID or CC0 language")
                publisher_date(modified)
                text_check(text)
                writer.mark_seen(sid, "any")
                row = db.execute("SELECT lang,parent FROM publisher_bases WHERE id=?", (sid,)).fetchone()
                if row is None:
                    writer.mark_rejected("missing_base")
                    continue
                check(row[0] == lang, "publisher base language conflicts with CC0 member")
                if row[1] == r"\N":
                    writer.mark_rejected("unknown_base")
                    continue
                if row[1] != "0":
                    writer.mark_rejected("translation")
                    continue
                # Conservative, non-exhaustive pre-emission screening. Existing
                # G2 normalizer applies independent language/PII/sentence checks.
                if PUBLISHER_SENSITIVE.search(text):
                    writer.mark_rejected("sensitive_or_quotation_marker")
                    continue
                writer.emit(sid, "tatoeba:" + sid, lang, text, role, last_modified=modified)

def _stream_un(base, src, writer):
    """Synthetic parallel TSV: stable provider pair/document ID, RU, EN."""
    role = "parallel_tsv"
    with verified_input(base, src["artifacts"][role]) as f:
        for line in lines(f):
            pair_id, ru, en = tsv_row(line, 3)
            clean_id(pair_id, "UN pair id")
            # Reserve room for the namespace in the output identity.
            clean_id("un-v1:" + pair_id, "UN family id")
            text_check(ru)
            text_check(en)
            writer.mark_seen(pair_id, "any")
            writer.emit(pair_id, "un-v1:" + pair_id, "ru", ru, role)
            writer.emit(pair_id, "un-v1:" + pair_id, "en", en, role)


def _stream_local(base, src, writer):
    """Project-authored synthetic NDJSON with explicit stable document/family IDs."""
    role = "local_jsonl"
    with verified_input(base, src["artifacts"][role]) as f:
        for line in lines(f):
            item = exact(json_value(line.encode("utf-8"), "local row"),
                         ("doc_id", "family_id", "lang", "text"), "local row")
            clean_id(item["doc_id"], "project doc id")
            clean_id(item["family_id"], "project family id")
            check(item["lang"] in ("ru", "en"), "unsupported project document language")
            text_check(item["text"])
            writer.mark_seen(item["doc_id"], item["lang"])
            writer.emit(item["doc_id"], "project:" + item["family_id"],
                        item["lang"], item["text"], role)


ADAPTERS = {
    "tatoeba_cc0": _stream_tatoeba,
    "tatoeba_publisher_fixture": stream_publisher_members,
    "un_parallel": _stream_un,
    "project_local": _stream_local,
}


def _exclusive_file(path, data):
    with open(path, "xb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())


def _cleanup_stage(stage):
    # Never recursively delete; only remove the files exclusively created in
    # this private stage. Unrecognized entries leave the stage for inspection.
    for n in ("intake.jsonl", "intake_receipt.json", "join.sqlite",
              "join.sqlite-journal", "join.sqlite-wal", "join.sqlite-shm"):
        p = stage / n
        try:
            st = p.lstat()
        except FileNotFoundError:
            continue
        check(stat.S_ISREG(st.st_mode) and not getattr(st, "st_file_attributes", 0) & 0x400,
              "unexpected staged object, manual cleanup required")
        p.unlink()
    stage.rmdir()


def prepare(manifest, output):
    """Run the G1 contract and atomically commit exactly intake.jsonl + receipt."""
    base, obj, manifest_sha, scope_sha = preflight(manifest)
    destination = absolute(output)
    check(destination != base and base not in destination.parents,
          "output must be outside the input root")
    with safe_directory(destination.parent):
        check(not destination.exists() and not destination.is_symlink(),
              "output target already exists")
        stage = Path(tempfile.mkdtemp(prefix="." + destination.name + ".partial-",
                                     dir=destination.parent))
        try:
            with safe_directory(stage):
                db_path = stage / "join.sqlite"
                # Private temporary work db, disk-backed for scalable metadata joins.
                db = sqlite3.connect(db_path)
                receipts = []
                accepted_total = rejected_total = 0
                try:
                    db.execute("PRAGMA journal_mode=OFF")
                    db.execute("PRAGMA synchronous=OFF")
                    db.execute("CREATE TABLE seen(source TEXT, doc TEXT, lang TEXT, "
                               "PRIMARY KEY(source,doc,lang)) WITHOUT ROWID")
                    with open(stage / "intake.jsonl", "xb") as f:
                        for src in obj["sources"]:
                            w = SourceWriter(src, f, db)
                            ADAPTERS[src["adapter"]](base, src, w)
                            receipts.append(w.receipt())
                            accepted_total += w.accepted
                            rejected_total += w.rejected
                            check(accepted_total + rejected_total <= MAX_RECORDS,
                                  "global record limit exceeded")
                        check(accepted_total > 0, "no admissible original records")
                        f.flush()
                        os.fsync(f.fileno())
                finally:
                    db.close()
                db_path.unlink()
                # Hash observed output bytes, not an asserted receipt count.
                out_bytes, out_sha = file_digest(stage / "intake.jsonl", MAX_DECODED)
                receipt = {
                    "schema_version": 1, "stage": "G1", "mode": "synthetic",
                    "manifest_sha256": manifest_sha, "scope_sha256": scope_sha,
                    "intake_sha256": out_sha, "intake_bytes": out_bytes,
                    "accepted_records": accepted_total,
                    "rejected_records": rejected_total,
                    "input_records": accepted_total + rejected_total,
                    "sources": receipts,
                }
                _exclusive_file(stage / "intake_receipt.json", canonical(receipt))
            publish_output(stage, destination)
            return receipt
        except BaseException:
            # Do not remove anything after a successful publish.
            if stage.is_dir():
                try:
                    _cleanup_stage(stage)
                except (OSError, IntakeError):
                    pass  # no committed destination; preserve suspicious staging dir
            raise


def main(argv=None):
    parser = argparse.ArgumentParser(description="G1 synthetic-only native corpus intake")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args(argv)
    try:
        receipt = prepare(args.manifest, args.output)
    except (IntakeError, OSError, sqlite3.Error, UnicodeError, ValueError):
        # Never echo source rows, tokens, paths or exception text in CLI errors.
        print('G1 intake refused (invalid evidence, source data, access, or output)', file=sys.stderr)
        return 1
    print(json.dumps({k: receipt[k] for k in
                      ("mode", "accepted_records", "rejected_records", "intake_sha256")},
                     sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
