"""Actual OPUS UNPC v1.0 schema adapter, separate from synthetic acquisition parser.

XCES syntax, raw TEI structure and ZIP prefix observed from bounded verified English/Russian samples. Independent post-acquisition review remains required before real use.
No network, extraction, training, or authority to process real material.
"""
from __future__ import annotations

import gzip
from decimal import Decimal, InvalidOperation
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import struct
import xml.parsers.expat as expat
import zipfile
import zlib

BLOCK = 64 * 1024
MAX_ARCHIVE_BYTES = 6 * 1024**3
MAX_CENTRAL_BYTES = 128 * 1024**2
MAX_CENTRAL_ENTRIES = 400_000
MAX_DOCUMENTS_PER_LANG = 200_000
MAX_OUTER_MEMBER_BYTES = 64 * 1024**2
# Actual central totals are ~6.94 GB EN and ~9.87 GB RU. Bound each separately.
MAX_OUTER_TOTAL_MEMBER_BYTES = {"en": 7 * 1024**3, "ru": 10 * 1024**3}
MAX_ZIP_RATIO = 400
MAX_GZIP_RATIO = 1000
MAX_XML_LINE_BYTES = 1024**2
MAX_XCES_DECODED = 16 * 1024**3  # per whole alignment pass
MAX_RAW_DECODED = 128 * 1024**2  # per selected document
MAX_HEADER_DECODED = 1024**2
MAX_HEADER_TOTAL_DECODED = 128 * 1024**3
MAX_RAW_TOTAL_DECODED = 32 * 1024**3
MAX_XML_DEPTH = 32
MAX_XML_EVENT_GAP = 1024**2    # incomplete tag/entity/comment buffer bound
MAX_XML_ATTR_CHARS = 16 * 1024
MAX_SENTENCE_CHARS = 100_000
MAX_SENTENCES_PER_DOC = 250_000
MAX_XCES_GROUPS = 400_000
MAX_XCES_LINKS = 100_000_000
MAX_LINK_IDS_PER_SIDE = 512
MAX_SELECTED_REFS = 5_000_000
MAX_SELECTED_FAMILIES = 150_000
MAX_DB_BYTES = 16 * 1024**3

# Preserve exact path components; never infer the bibliographic symbol from paths.
ATOM = r"[A-Za-z0-9._-]{1,127}"
SID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}\Z")
DOC_PATH = re.compile(rf"UNPC/raw/(?P<lang>en|ru)/(?P<year>[0-9]{{4}})/(?:{ATOM}/)*[A-Za-z0-9._-]{{0,127}}\.xml\Z")
SYMBOL_ATOM = r"[A-Za-z0-9][A-Za-z0-9._-]*"
SYMBOL = re.compile(rf"{SYMBOL_ATOM}(?:/{SYMBOL_ATOM})+\Z")
MODIFIER = re.compile(r"/(?:Rev|Corr|Add|Amend)\.[0-9]+\Z", re.I)


class UnpcFormatError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise UnpcFormatError(message)


def integer(value, lo, hi, label):
    require(type(value) is int and lo <= value <= hi, f"invalid {label}")
    return value


def canonical_bytes(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def sha(value):
    return hashlib.sha256(value).hexdigest()


def family_id(symbol):
    return "unpc:opus-v1:" + sha(canonical_bytes(["UNPC", "1.0", symbol]))


def base_symbol(symbol):
    require(isinstance(symbol, str) and 1 <= len(symbol) <= 384,
            "invalid publisher symbol")
    value = symbol.strip()
    require(not value.endswith("**"), "ambiguous reissue marker")
    value = value.removesuffix("*").strip()
    # Only documented terminal edition modifiers, never an internal year.
    while True:
        old = value
        value = MODIFIER.sub("", value)
        value = re.sub(r"/(?:Summary|Resumption)(?:\.[0-9]+)?\Z", "", value, flags=re.I)
        if value == old:
            break
    require(not re.search(r"/(?:Rev|Corr|Add|Amend|Summary|Resumption)(?:\.|[0-9]|\Z)", value, re.I),
            "unknown or embedded edition modifier")
    require(SYMBOL.fullmatch(value) is not None and
            all(x not in (".", "..") and not x.endswith(".") for x in value.split("/")),
            "unknown bibliographic symbol layout")
    return value.upper()


def document(path, expected_lang):
    require(isinstance(path, str) and len(path) <= 384 and "\\" not in path
            and "\0" not in path, "invalid document reference")
    match = DOC_PATH.fullmatch(path)
    require(match is not None and match["lang"] == expected_lang
            and 1990 <= int(match["year"]) <= 2014,
            "unknown UNPC member layout or year")
    require(5 <= len(path.split("/")) <= 16 and
            all(x not in (".", "..") and not x.endswith(".") for x in path.split("/")),
            "invalid path component")
    return ""    # No bibliographic authority until the raw metadata pass.


def ref_document(ref, lang):
    require(isinstance(ref, str) and len(ref) <= 384, "invalid XCES document reference")
    require(ref.startswith(lang + "/") and ref.endswith(".xml.gz"), "invalid XCES reference prefix/suffix")
    path = "UNPC/raw/" + ref.removesuffix(".gz")
    document(path, lang)
    return path


def valid_directory(name, lang):
    if name in ("UNPC/", "UNPC/raw/", f"UNPC/raw/{lang}/"):
        return True
    match = re.fullmatch(rf"UNPC/raw/{lang}/([0-9]{{4}})/(?:{ATOM}/)*", name)
    return bool(match and 1990 <= int(match[1]) <= 2014 and len(name.split("/")) <= 16
                and all(x not in (".", "..") and not x.endswith(".") for x in name.split("/")))


# The full verified XCES metadata scan found link scores up to 1.00024.
# Group scores remain 0..1 when present. Scores are not selection weights.
LINK_SCORE_MAX = Decimal("1.00024")
GROUP_SCORE_MAX = Decimal("1")


def score_ok(value, maximum=GROUP_SCORE_MAX):
    if (not isinstance(value, str) or len(value) > 32 or
            re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?", value) is None):
        return False
    try:
        number = Decimal(value)
        return number.is_finite() and 0 <= number <= maximum
    except (InvalidOperation, ValueError):
        return False



def read_exact_at(stream, at, count):
    require(type(at) is int and at >= 0, "invalid ZIP offset")
    stream.seek(at)
    data = stream.read(count)
    require(isinstance(data, bytes) and len(data) == count, "truncated ZIP metadata")
    return data


def zip_central_preflight(stream):
    """Bound central-directory bytes/entry count before ZipFile parses metadata.

    ZIP64 is necessary for realistic ~150k-entry archives. Explicitly reject
    split archives, prepended payloads/digital signatures and malformed offsets.
    """
    stream.seek(0, os.SEEK_END)
    length = stream.tell()
    require(22 <= length <= MAX_ARCHIVE_BYTES, "ZIP archive size outside policy")
    tail_len = min(length, 22 + 65535)
    tail_at = length - tail_len
    tail = read_exact_at(stream, tail_at, tail_len)
    signature = b"PK\x05\x06"
    offset = tail.rfind(signature)
    eocd = None
    while offset >= 0:
        if offset + 22 <= len(tail):
            candidate = struct.unpack_from("<4sHHHHIIH", tail, offset)
            if offset + 22 + candidate[-1] == len(tail):
                eocd = candidate
                break
        offset = tail.rfind(signature, 0, offset)
    require(eocd is not None, "missing ZIP central directory trailer")
    _, disk, central_disk, disk_entries, entries, cbytes, coff, _ = eocd
    eocd_at = tail_at + offset
    central_end = eocd_at
    require(disk == central_disk == 0, "split ZIP archives are forbidden")
    need64 = (disk_entries == 0xFFFF or entries == 0xFFFF or
              cbytes == 0xFFFFFFFF or coff == 0xFFFFFFFF)
    # Some writers emit a ZIP64 locator with non-sentinel small ordinary
    # fields; accept only consistent ordinary or saturated metadata.
    locator_at = eocd_at - 20
    locator = read_exact_at(stream, locator_at, 20) if locator_at >= 0 else b""
    is64 = locator.startswith(b"PK\x06\x07")
    require(not need64 or is64, "missing required ZIP64 trailer")
    if is64:
        _, z_disk, z_at, n_disks = struct.unpack("<4sIQI", locator)
        require(z_disk == 0 and n_disks == 1 and z_at <= locator_at - 56,
                "invalid ZIP64 location")
        z = read_exact_at(stream, z_at, 56)
        (sig, record_size, _made, _need, disk64, central_disk64, n_disk64,
         n64, size64, off64) = struct.unpack("<4sQHHIIQQQQ", z)
        # Python stdlib's ZIP64 reader supports this fixed layout; reject
        # extensible data for which metadata handling has not been established.
        require(sig == b"PK\x06\x06" and record_size == 44 and
                z_at + 56 == locator_at and disk64 == central_disk64 == 0
                and n_disk64 == n64, "unknown or inconsistent ZIP64 trailer")
        for ordinary, full, sentinel in ((disk_entries, n64, 0xFFFF),
                                         (entries, n64, 0xFFFF),
                                         (cbytes, size64, 0xFFFFFFFF),
                                         (coff, off64, 0xFFFFFFFF)):
            require(ordinary == sentinel or ordinary == full,
                    "ordinary ZIP/ZIP64 metadata disagree")
        entries, cbytes, coff, central_end = n64, size64, off64, z_at
    else:
        require(disk_entries == entries, "ZIP entry count disagreement")
    require(1 <= entries <= MAX_CENTRAL_ENTRIES and
            46 * entries <= cbytes <= MAX_CENTRAL_BYTES and
            0 <= coff < central_end and coff + cbytes == central_end,
            "central directory bounds or offset invalid")
    # Check actual central-record count and framing before stdlib creates
    # ZipInfo objects. A lying EOCD cannot amplify central-directory RAM.
    cursor = coff
    for _ in range(entries):
        require(cursor + 46 <= central_end, "truncated central ZIP record")
        header = read_exact_at(stream, cursor, 46)
        require(header[:4] == b"PK\x01\x02", "invalid central ZIP record")
        name_len, extra_len, comment_len = struct.unpack_from("<HHH", header, 28)
        require(1 <= name_len <= 384, "ZIP name byte length outside policy")
        cursor += 46 + name_len + extra_len + comment_len
        require(cursor <= central_end, "central ZIP record exceeds directory")
    require(cursor == central_end, "actual ZIP central entry count differs")
    require(read_exact_at(stream, 0, 4) == b"PK\x03\x04",
            "ZIP prefixes/concatenated archives forbidden")
    stream.seek(0)
    return entries, coff, cbytes


SQL = """
CREATE TABLE zip_entries(
  lang TEXT NOT NULL, path TEXT NOT NULL, folded TEXT NOT NULL,
  offset INTEGER NOT NULL, compressed INTEGER NOT NULL, decoded INTEGER NOT NULL,
  PRIMARY KEY(lang,path), UNIQUE(lang,folded), UNIQUE(lang,offset)
) WITHOUT ROWID;
CREATE TABLE docs(
  id INTEGER PRIMARY KEY, lang TEXT NOT NULL, path TEXT NOT NULL, symbol TEXT NOT NULL, original_symbol TEXT, rejection TEXT,
  UNIQUE(lang,path)
);
CREATE TABLE pairs(
  id INTEGER PRIMARY KEY, en_doc INTEGER NOT NULL UNIQUE, ru_doc INTEGER NOT NULL UNIQUE,
  symbol TEXT NOT NULL, nonempty_links INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE families(
  symbol TEXT PRIMARY KEY, family_id TEXT NOT NULL UNIQUE, rank TEXT NOT NULL,
  selected INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE TABLE refs(
  doc INTEGER NOT NULL, sentence_id TEXT NOT NULL, aligned INTEGER NOT NULL,
  found INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(doc,sentence_id)
) WITHOUT ROWID;
CREATE TABLE raw_seen(sentence_id TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE records(
  doc INTEGER NOT NULL, sentence_id TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY(doc,sentence_id)
) WITHOUT ROWID;
"""


def setup_db(db_path):
    p = Path(db_path)
    require(not os.path.lexists(p) and p.parent.is_dir(), "UNPC scratch DB must be a new file")
    db = sqlite3.connect(p)
    try:
        db.execute("PRAGMA journal_mode=DELETE")
        db.execute("PRAGMA synchronous=NORMAL")
        db.execute("PRAGMA cache_size=-8192")
        db.execute("PRAGMA temp_store=FILE")
        page = db.execute("PRAGMA page_size").fetchone()[0]
        db.execute(f"PRAGMA max_page_count={MAX_DB_BYTES // page}")
        db.executescript(SQL)
        return db
    except BaseException:
        db.close()
        raise


def index_zip(db, stream, lang):
    declared_count, central_offset, _ = zip_central_preflight(stream)
    total_size = file_count = 0
    # One central directory in memory at a time; no decompressed corpus/member
    # content read here. Metadata cap prevents unbounded ZipInfo allocations.
    with zipfile.ZipFile(stream, "r") as archive:
        infos = archive.infolist()
        require(len(infos) == declared_count, "ZIP central directory count differs")
        for i, info in enumerate(infos, 1):
            name = info.filename
            require(info.orig_filename == name and "\0" not in name
                    and "\\" not in name and len(name) <= 384,
                    "noncanonical ZIP name")
            is_dir = info.is_dir()
            mode = (info.external_attr >> 16) & 0xFFFF
            filetype = stat.S_IFMT(mode) if info.create_system == 3 else 0
            require(filetype in (0, stat.S_IFDIR if is_dir else stat.S_IFREG)
                    and not (info.external_attr & 0x400),
                    "nonregular ZIP member or reparse/symlink metadata")
            require(info.flag_bits & (0x1 | 0x40) == 0 and
                    info.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                    "encrypted or unsupported ZIP compression")
            require(0 <= info.header_offset < central_offset and
                    info.header_offset + 30 + info.compress_size <= central_offset,
                    "ZIP local member offset outside data area")
            require(0 <= info.file_size <= MAX_OUTER_MEMBER_BYTES and
                    0 <= info.compress_size <= MAX_OUTER_MEMBER_BYTES,
                    "oversized ZIP member")
            if is_dir:
                require(valid_directory(name, lang) and info.file_size == 0,
                        "unexpected ZIP directory")
            elif name in {"INFO", "README", "LICENSE", f"UNPC/raw/{lang}/DISCLAIMER",
                          f"UNPC/raw/{lang}/README", f"UNPC/raw/{lang}/UNv1.0.pdf"}:
                require(0 < info.file_size <= 1024**2, "oversized or empty ZIP metadata sidecar")
            else:
                symbol = document(name, lang)
                require((info.file_size == 0 or info.compress_size > 0) and
                        info.file_size <= MAX_ZIP_RATIO * info.compress_size,
                        "ZIP compression ratio outside policy")
                file_count += 1
                total_size += info.file_size
                require(file_count <= MAX_DOCUMENTS_PER_LANG and
                        total_size <= MAX_OUTER_TOTAL_MEMBER_BYTES[lang],
                        "ZIP document inventory outside policy")
                db.execute("INSERT INTO docs(lang,path,symbol) VALUES (?,?,?)",
                           (lang, name, symbol))
            db.execute("INSERT INTO zip_entries VALUES (?,?,?,?,?,?)",
                       (lang, name, name.casefold(), info.header_offset,
                        info.compress_size, info.file_size))
            if i % 4096 == 0:
                db.commit()
        # Reject trivially overlapping minimum local-header + compressed-data
        # spans even for unselected members; ZipFile validates actual local
        # header/name/CRC/overlap again when selected members are read.
        previous_end = 0
        for offset, compressed in db.execute(
                "SELECT offset,compressed FROM zip_entries WHERE lang=? ORDER BY offset", (lang,)):
            require(offset >= previous_end, "overlapping ZIP central members")
            previous_end = offset + 30 + compressed
        require(file_count > 0, "ZIP has no supported documents")
    db.commit()
    stream.seek(0)
    return file_count, total_size


def safe_xml(stream, handler, max_bytes, roots):
    """Bounded SAX-style parsing with explicit declaration/entity policy.

    Known root-name external-only DOCTYPE declarations can be present, but
    are never fetched or resolved. Internal subsets, declarations of entities,
    external entity expansion and arbitrary processing instructions are fatal.
    Expat byte-event progress caps buffering for unfinished tokens/comments.
    """
    parser = expat.ParserCreate("UTF-8")
    parser.buffer_text = False
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    # On older Python the reparse deferral feature may not be exported; no
    # parser configuration is weakened. Token-event/bytes caps still apply.
    total = 0
    last_event = 0
    depth = 0
    line_bytes = 0
    doctype_root = None

    def mark():
        nonlocal last_event
        last_event = max(last_event, parser.CurrentByteIndex)

    def start(tag, attrs):
        nonlocal depth
        mark()
        depth += 1
        require(depth != 1 or doctype_root is None or tag == doctype_root,
                "DOCTYPE/root disagreement")
        require(depth <= MAX_XML_DEPTH and len(attrs) <= 16 and
                sum(len(key) + len(value) for key, value in attrs.items()) <= MAX_XML_ATTR_CHARS,
                "XML depth/attribute bound exceeded")
        handler.start(tag, attrs)

    def end(tag):
        nonlocal depth
        mark()
        handler.end(tag)
        depth -= 1

    def chars(text):
        mark()
        handler.chars(text)

    def doctype(name, system_id, public_id, internal):
        nonlocal doctype_root
        mark()
        doctype_root = name
        require(name in roots and not internal, "internal/unknown XML DTD forbidden")
        # No external parameter entities are parsed (NEVER above); external
        # references also have explicit rejecting handler. Values not surfaced.
        require(len(system_id or "") + len(public_id or "") <= 2048,
                "DTD identifier too large")

    def deny(*_):
        raise UnpcFormatError("XML entity or processing instruction forbidden")

    def xml_decl(version, encoding, _standalone):
        mark()
        require(version == "1.0" and
                (encoding is None or encoding.lower().replace("-", "") == "utf8"),
                "unsupported XML declaration")

    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = chars
    parser.StartDoctypeDeclHandler = doctype
    parser.EntityDeclHandler = deny
    parser.UnparsedEntityDeclHandler = deny
    parser.ExternalEntityRefHandler = deny
    parser.SkippedEntityHandler = deny
    parser.ProcessingInstructionHandler = deny
    parser.XmlDeclHandler = xml_decl
    parser.CommentHandler = lambda _: mark()
    while True:
        data = stream.read(BLOCK)
        require(isinstance(data, bytes) and len(data) <= BLOCK, "invalid XML stream read")
        if not data:
            break
        total += len(data)
        require(total <= max_bytes, "decoded XML byte budget exceeded")
        pieces = data.split(b"\n")
        if len(pieces) == 1:
            line_bytes += len(pieces[0])
            require(line_bytes <= MAX_XML_LINE_BYTES, "XML line byte budget exceeded")
        else:
            require(line_bytes + len(pieces[0]) <= MAX_XML_LINE_BYTES and
                    all(len(p) <= MAX_XML_LINE_BYTES for p in pieces[1:]),
                    "XML line byte budget exceeded")
            line_bytes = len(pieces[-1])
        parser.Parse(data, False)
        require(total - last_event <= MAX_XML_EVENT_GAP,
                "XML unfinished token/event gap exceeds bound")
    parser.Parse(b"", True)
    require(depth == 0, "unbalanced XML elements")
    handler.finish()
    return total


def valid_sid(value):
    require(isinstance(value, str) and SID.fullmatch(value) is not None,
            "invalid publisher sentence identifier")
    return value


def xtargets(value):
    require(isinstance(value, str) and len(value) <= MAX_XML_ATTR_CHARS and
            value.count(";") == 1, "invalid XCES xtargets")
    parts = value.split(";")
    sides = []
    for part in parts:
        ids = part.split()
        require(len(ids) <= MAX_LINK_IDS_PER_SIDE and len(set(ids)) == len(ids),
                "oversized or repeated ID within XCES link")
        sides.append([valid_sid(i) for i in ids])
    return sides


class Xces:
    def __init__(self, db, seed, scan):
        self.db, self.seed, self.scan = db, seed, scan
        self.stack = []
        self.seen_root = False
        self.group = None
        self.groups = self.links = self.nonempty_links = self.empty_links = 0
        self.selected_groups = self.selected_links = self.selected_refs = 0
        self.selected_sentence_ids = {"en": 0, "ru": 0}
        # Second pass uses a fresh seen table to prove complete revision of
        # all first-pass groups, even if XCES order is not sequential.
        if not scan:
            db.execute("CREATE TABLE pass_two_seen(pair INTEGER PRIMARY KEY)")

    def start(self, tag, attrs):
        if not self.stack:
            require(not self.seen_root and tag == "cesAlign" and
                    set(attrs) <= {"version"} and attrs.get("version", "1.0") == "1.0",
                    "unknown XCES root/version")
            self.seen_root = True
        elif self.stack == ["cesAlign"]:
            require(tag == "linkGrp" and {"fromDoc", "toDoc"} <= set(attrs) <=
                    {"fromDoc", "toDoc", "score"} and ("score" not in attrs or score_ok(attrs["score"])),
                    "unknown XCES link group")
            self.groups += 1
            require(self.groups <= MAX_XCES_GROUPS, "XCES group budget exceeded")
            en_path = ref_document(attrs["fromDoc"], "en")
            ru_path = ref_document(attrs["toDoc"], "ru")
            en_row = self.db.execute("SELECT id FROM docs WHERE lang='en' AND path=?", (en_path,)).fetchone()
            ru_row = self.db.execute("SELECT id FROM docs WHERE lang='ru' AND path=?", (ru_path,)).fetchone()
            require(en_row is not None and ru_row is not None, "XCES document missing from raw ZIP")
            en, ru = en_row[0], ru_row[0]
            if self.scan:
                pair = self.db.execute("INSERT INTO pairs(en_doc,ru_doc,symbol) VALUES (?,?,?)",
                                       (en, ru, "")).lastrowid
                selected = False
                expected_nonempty = None
            else:
                row = self.db.execute(
                    "SELECT p.id,p.nonempty_links,COALESCE(f.selected,0) "
                    "FROM pairs p LEFT JOIN families f ON f.symbol=p.symbol "
                    "WHERE p.en_doc=? AND p.ru_doc=?",
                    (en, ru)).fetchone()
                require(row is not None, "XCES pair changed between passes")
                pair, expected_nonempty, selected_flag = row
                self.db.execute("INSERT INTO pass_two_seen VALUES (?)", (pair,))
                selected = bool(selected_flag and expected_nonempty)
                self.selected_groups += int(selected)
            self.group = [pair, en, ru, "", 0, selected, expected_nonempty]
        elif self.stack == ["cesAlign", "linkGrp"]:
            require(tag == "link" and set(attrs) == {"score", "type", "xtargets"}
                    and score_ok(attrs.get("score"), LINK_SCORE_MAX),
                    "unknown XCES alignment link")
            left, right = xtargets(attrs["xtargets"])
            require(attrs["type"] == f"{len(left)}-{len(right)}" and bool(left or right),
                    "XCES link type disagrees with xtargets")
            aligned = bool(left and right)
            self.links += 1
            require(self.links <= MAX_XCES_LINKS, "XCES link budget exceeded")
            self.nonempty_links += int(aligned)
            self.empty_links += int(not aligned)
            self.group[4] += int(aligned)
            if not self.scan and self.group[5]:
                self.selected_links += int(aligned)
                for lang, doc, ids in (("en", self.group[1], left), ("ru", self.group[2], right)):
                    self.selected_refs += len(ids)
                    require(self.selected_refs <= MAX_SELECTED_REFS,
                            "selected sentence reference budget exceeded")
                    # Detect repeats across all links in selected eligible
                    # documents, including unaligned-side references.
                    self.db.executemany("INSERT INTO refs(doc,sentence_id,aligned) VALUES (?,?,?)",
                                        ((doc, sid, int(aligned)) for sid in ids))
                    if aligned:
                        self.selected_sentence_ids[lang] += len(ids)
            if self.links % 8192 == 0:
                self.db.commit()
        else:
            raise UnpcFormatError("unexpected XCES hierarchy")
        self.stack.append(tag)

    def end(self, tag):
        require(self.stack and self.stack[-1] == tag, "invalid XCES XML closure")
        if tag == "linkGrp":
            pair, _en, _ru, symbol, n, selected, expected = self.group
            if self.scan:
                self.db.execute("UPDATE pairs SET nonempty_links=? WHERE id=?", (n, pair))
            else:
                require(expected == n, "XCES pair link counts changed between passes")
            self.group = None
        self.stack.pop()

    def chars(self, text):
        require(not text or text.isspace(), "unexpected XCES character data")

    def finish(self):
        require(self.seen_root and not self.stack and self.group is None and self.groups > 0,
                "empty or incomplete XCES document")
        if not self.scan:
            require(self.db.execute("SELECT COUNT(*) FROM pass_two_seen").fetchone()[0] ==
                    self.db.execute("SELECT COUNT(*) FROM pairs").fetchone()[0],
                    "XCES second-pass groups differ")
        self.db.commit()


class HeaderComplete(Exception):
    pass


class Header:
    """Extract only publication idno text from bounded TEI header."""
    def __init__(self, lang):
        self.lang = lang
        self.stack = []
        self.symbols = []
        self.symbol_parts = None
        self.symbol_chars = 0
        self.header_done = False
        self.root_seen = False
        self.languages = set()

    def start(self, tag, attrs):
        if not self.stack:
            require(not self.root_seen and tag == "TEI.2" and not attrs,
                    "unknown TEI root")
            self.root_seen = True
        elif self.stack == ["TEI.2"]:
            require(not self.header_done and tag == "teiHeader" and not attrs,
                    "TEI header must precede body")
        elif self.stack == ["TEI.2","teiHeader","fileDesc","publicationStmt"] and tag == "idno":
            require(set(attrs) == {"type"}, "unknown TEI identifier metadata")
            if attrs["type"] == "symbol":
                self.symbol_parts = []
                self.symbol_chars = 0
        elif self.symbol_parts is not None:
            raise UnpcFormatError("nested publication symbol metadata")
        elif self.stack == ["TEI.2","teiHeader","profileDesc","langUsage"] and tag == "language":
            require(set(attrs) == {"ident"}, "unknown TEI language metadata")
            self.languages.add(attrs["ident"])
        self.stack.append(tag)

    def chars(self, text):
        if self.symbol_parts is not None:
            self.symbol_chars += len(text)
            require(self.symbol_chars <= 4096, "publication identifier exceeds metadata bound")
            self.symbol_parts.append(text)

    def end(self, tag):
        require(self.stack and self.stack[-1] == tag, "invalid TEI metadata closure")
        if self.symbol_parts is not None and tag == "idno":
            require(len(self.symbols) < 64, "too many publication symbols")
            self.symbols.append("".join(self.symbol_parts).strip())
            self.symbol_parts = None
        self.stack.pop()
        if tag == "teiHeader":
            self.header_done = True
            self.validate_language()

    def validate_language(self):
        # Full selected-document parser remains strict. HeaderOnly below can
        # quarantine a whole pair before selection, never admit wrong language.
        require(not self.languages or self.languages == {self.lang},
                "TEI header language disagrees with member")

    def finish(self):
        require(self.header_done, "missing TEI metadata")

    def identity(self):
        if not self.symbols or not any(self.symbols):
            return None, None, "missing_symbol"
        if len(self.symbols) != 1:
            return None, None, "multiple_symbols"
        original = self.symbols[0]
        try:
            canonical = base_symbol(original)
        except UnpcFormatError:
            return None, None, "noncanonical_symbol"
        return original, canonical, None


class HeaderOnly(Header):
    def validate_language(self):
        self.language_mismatch = bool(self.languages and self.languages != {self.lang})

    def identity(self):
        require(self.header_done, "incomplete TEI metadata")
        if self.language_mismatch:
            return None, None, "header_language_mismatch"
        return super().identity()

    def end(self, tag):
        super().end(tag)
        if self.header_done:
            raise HeaderComplete


def read_raw_symbol(archive, path, lang):
    h = HeaderOnly(lang)
    info = archive.getinfo(path)
    with archive.open(info, "r") as xml:
        try:
            safe_xml(xml, h, min(info.file_size, MAX_HEADER_DECODED), {"TEI.2"})
        except HeaderComplete:
            require(h.header_done, "incomplete TEI metadata")
            return (*h.identity(), min(xml.tell(), MAX_HEADER_DECODED))
        except expat.ExpatError as exc:
            # The verified header-only scan observed invalid-token syntax in
            # two paired documents. Quarantine only this local syntax defect;
            # other XML errors, entity/DTD/security/limit failures remain fatal.
            invalid_token = expat.errors.codes[expat.errors.XML_ERROR_INVALID_TOKEN]
            if exc.code != invalid_token or h.header_done:
                raise
            used = xml.tell()
            require(0 < used <= MAX_HEADER_DECODED, "malformed TEI header read exceeds bound")
            return None, None, "header_invalid_token", used
    raise UnpcFormatError("missing TEI header end")



def metadata_pass(db, stream, lang):
    stream.seek(0)
    n = decoded = 0
    with zipfile.ZipFile(stream, "r") as archive:
        # All referenced document headers, not merely selected paths.
        for doc_id, path in db.execute(
                "SELECT d.id,d.path FROM docs d WHERE d.lang=? AND "
                "EXISTS (SELECT 1 FROM pairs p WHERE p.en_doc=d.id OR p.ru_doc=d.id) "
                "ORDER BY d.path", (lang,)):
            original, canonical, rejection, used = read_raw_symbol(archive, path, lang)
            decoded += used
            require(decoded <= MAX_HEADER_TOTAL_DECODED, "TEI metadata total decoded bound exceeded")
            db.execute("UPDATE docs SET symbol=?,original_symbol=?,rejection=? WHERE id=?",
                       (canonical or "", original, rejection, doc_id))
            n += 1
            if n % 4096 == 0:
                db.commit()
    db.commit()
    return n, decoded


def identify_families(db, seed):
    rejected = {"missing_symbol":0, "multiple_symbols":0, "noncanonical_symbol":0,
                "header_language_mismatch":0, "header_invalid_token":0}
    for pid, en_base, ru_base, en_reject, ru_reject, n in db.execute(
            "SELECT p.id,e.symbol,r.symbol,e.rejection,r.rejection,p.nonempty_links FROM pairs p "
            "JOIN docs e ON p.en_doc=e.id JOIN docs r ON p.ru_doc=r.id ORDER BY p.id"):
        if en_reject or ru_reject:
            for reason in {en_reject, ru_reject} - {None}:
                rejected[reason] += 1
            continue  # Both sides excluded, no orphan language output.
        require(bool(en_base) and en_base == ru_base,
                "paired source metadata does not share an authoritative base symbol")
        db.execute("UPDATE pairs SET symbol=? WHERE id=?", (en_base, pid))
        if n:
            rank = sha(canonical_bytes(["unpc-v1-family-rank", seed, en_base]))
            db.execute("INSERT OR IGNORE INTO families(symbol,family_id,rank) VALUES (?,?,?)",
                       (en_base, family_id(en_base), rank))
    db.commit()
    return rejected


class RawDoc(Header):
    def __init__(self, db, lang, doc):
        super().__init__(lang)
        self.db, self.doc = db, doc
        self.sid = None
        self.fragments = []
        self.chars_count = 0
        self.sentences = 0
        self.emitted = 0
        self.db.execute("DELETE FROM raw_seen")

    def start(self, tag, attrs):
        if not self.header_done:
            return super().start(tag, attrs)
        if self.stack == ["TEI.2"] and tag == "text":
            require(not attrs, "unexpected TEI text attributes")
        elif self.stack == ["TEI.2", "text"] and tag == "body":
            require(not attrs, "unexpected TEI body attributes")
        elif self.stack == ["TEI.2","text","body","p"] and tag == "s":
            self.validate_sentence_attrs(attrs)
            self.sid = valid_sid(attrs["id"])
            self.fragments = []
            self.chars_count = 0
            self.sentences += 1
            require(self.sentences <= MAX_SENTENCES_PER_DOC, "raw sentence count budget exceeded")
            self.db.execute("INSERT INTO raw_seen VALUES (?)", (self.sid,))
        elif self.stack == ["TEI.2","text","body"] and tag == "p":
            require(set(attrs) <= {"id"}, "unknown raw paragraph attributes")
            if "id" in attrs:
                valid_sid(attrs["id"])
        else:
            # Text-only raw sentences: no silent joins of tokenized XML,
            # external inclusions, nested sentences, and unknown tags.
            raise UnpcFormatError("unexpected raw XML hierarchy")
        self.stack.append(tag)

    def validate_sentence_attrs(self, attrs):
        require(set(attrs) == {"id", "lang"} and attrs["lang"] == self.lang,
                "raw sentence needs exact publisher ID/language")

    def end(self, tag):
        if not self.header_done:
            return super().end(tag)
        require(self.stack and self.stack[-1] == tag, "invalid raw XML closure")
        if tag == "s":
            text = "".join(self.fragments)
            row = self.db.execute("SELECT aligned FROM refs WHERE doc=? AND sentence_id=?",
                                  (self.doc, self.sid)).fetchone()
            if row is not None:
                self.db.execute("UPDATE refs SET found=1 WHERE doc=? AND sentence_id=?",
                                (self.doc, self.sid))
                if row[0]:
                    require(bool(text.strip()), "aligned raw sentence is empty")
                    self.db.execute("INSERT INTO records VALUES (?,?,?)", (self.doc, self.sid, text))
                    self.emitted += 1
            self.sid = None
            self.fragments = []
            self.chars_count = 0
            if self.sentences % 4096 == 0:
                self.db.commit()
        self.stack.pop()

    def chars(self, text):
        if not self.header_done:
            return super().chars(text)
        if self.sid is None:
            require(not text or text.isspace(), "unexpected raw XML non-sentence text")
        else:
            self.chars_count += len(text)
            require(self.chars_count <= MAX_SENTENCE_CHARS, "raw sentence character budget exceeded")
            self.fragments.append(text)

    def finish(self):
        require(self.root_seen and self.header_done and not self.stack and self.sid is None and self.sentences > 0,
                "empty or incomplete raw XML document")
        expected = self.db.execute("SELECT original_symbol,symbol FROM docs WHERE id=?", (self.doc,)).fetchone()
        require(self.identity() == (*expected, None), "TEI publication metadata changed between passes")
        missing = self.db.execute("SELECT COUNT(*) FROM refs WHERE doc=? AND found=0",
                                  (self.doc,)).fetchone()[0]
        require(missing == 0, "XCES referenced sentence missing in selected raw document")
        self.db.commit()


class RawLanguageProbe(RawDoc):
    """Selected-document metadata prescreen; never retains or emits text.

    The RawDoc hierarchy, identifiers, header identity and limits still apply.
    A present but mismatching sentence lang marks the *whole family* for
    exclusion before the second XCES pass; it never admits the sentence.
    """
    def __init__(self, db, lang, doc):
        super().__init__(db, lang, doc)
        self.wrong_language = 0

    def validate_sentence_attrs(self, attrs):
        require(set(attrs) == {"id", "lang"}, "raw sentence needs exact publisher ID/language")
        self.wrong_language += int(attrs["lang"] != self.lang)

    def chars(self, text):
        if not self.header_done:
            return Header.chars(self, text)
        if self.sid is None:
            require(not text or text.isspace(), "unexpected raw XML non-sentence text")
        else:
            self.chars_count += len(text)
            require(self.chars_count <= MAX_SENTENCE_CHARS, "raw sentence character budget exceeded")
            # Never retain a sentence fragment.

    def end(self, tag):
        if not self.header_done:
            return Header.end(self, tag)
        require(self.stack and self.stack[-1] == tag, "invalid raw XML closure")
        if tag == "s":
            self.sid = None
            self.chars_count = 0
            if self.sentences % 4096 == 0:
                self.db.commit()
        self.stack.pop()

    def finish(self):
        require(self.root_seen and self.header_done and not self.stack and self.sid is None and self.sentences > 0,
                "empty or incomplete raw XML document")
        expected = self.db.execute("SELECT original_symbol,symbol FROM docs WHERE id=?", (self.doc,)).fetchone()
        require(self.identity() == (*expected, None), "TEI publication metadata changed between passes")
        self.db.commit()


def probe_selected_family_languages(db, stream, lang, rejected):
    """Check every originally selected member, including already flagged families.

    Selection is not modified during scanning. All other failures stay fatal;
    whole canonical family exclusion happens only after both languages finish.
    """
    require(lang in ("ru", "en"), "invalid raw language")
    docs = decoded = sentences = wrong_sentences = wrong_docs = 0
    stream.seek(0)
    with zipfile.ZipFile(stream, "r") as archive:
        for doc_id, path, symbol in db.execute(
                "SELECT d.id,d.path,p.symbol FROM pairs p JOIN families f ON f.symbol=p.symbol "
                "JOIN docs d ON d.id=CASE WHEN ?='ru' THEN p.ru_doc ELSE p.en_doc END "
                "WHERE f.selected=1 AND p.nonempty_links>0 ORDER BY d.path", (lang,)):
            docs += 1
            handler = RawLanguageProbe(db, lang, doc_id)
            info = archive.getinfo(path)
            limit = min(MAX_RAW_DECODED, MAX_RAW_TOTAL_DECODED - decoded, info.file_size)
            require(limit > 0, "selected raw decoded total exceeds policy")
            with archive.open(info, "r") as xml:
                decoded += safe_xml(xml, handler, limit, {"TEI.2"})
                require(not xml.read(1), "trailing ZIP member content")
            require(decoded <= MAX_RAW_TOTAL_DECODED, "selected raw decoded total exceeds policy")
            sentences += handler.sentences
            if handler.wrong_language:
                wrong_docs += 1
                wrong_sentences += handler.wrong_language
                rejected.add(symbol)
                require(len(rejected) <= MAX_SELECTED_FAMILIES, "body language rejection budget exceeded")
    return {"documents":docs, "decoded_bytes":decoded, "sentences":sentences,
            "wrong_language_documents":wrong_docs, "wrong_language_sentences":wrong_sentences}


def raw_pass(db, stream, lang):
    docs = emitted = decoded = 0
    stream.seek(0)
    with zipfile.ZipFile(stream, "r") as archive:
        for (doc_id, path) in db.execute(
                "SELECT d.id,d.path FROM docs d WHERE d.lang=? AND EXISTS "
                "(SELECT 1 FROM refs r WHERE r.doc=d.id AND r.aligned=1) ORDER BY d.path", (lang,)):
            docs += 1
            handler = RawDoc(db, lang, doc_id)
            info = archive.getinfo(path)
            limit = min(MAX_RAW_DECODED, MAX_RAW_TOTAL_DECODED - decoded,
                        info.file_size)
            require(limit > 0, "selected raw decoded total exceeds policy")
            with archive.open(info, "r") as xml:
                decoded += safe_xml(xml, handler, limit, {"TEI.2"})
                require(not xml.read(1), "trailing ZIP member content")
            require(decoded <= MAX_RAW_TOTAL_DECODED, "selected raw decoded total exceeds policy")
            emitted += handler.emitted
    return docs, emitted, decoded


def iter_records(ru_stream, en_stream, xces_stream, db_path, *, max_families,
                 selection_seed, stats):
    """Fully validate selected families before yielding canonical records.

    Yields only aligned, nonempty raw sentences, deterministically ordered by
    symbol, lang, exact member path and publisher sentence ID. A selected
    family contains all eligible aligned document pairs sharing its symbol.
    Unselected raw member contents and inter-link duplicate IDs of unselected
    groups are NOT verified; all XCES document paths and link syntax are.
    """
    integer(max_families, 1, MAX_SELECTED_FAMILIES, "max_families")
    integer(selection_seed, 0, (1 << 64) - 1, "selection_seed")
    require(type(stats) is dict and not stats, "stats must be an empty dict")
    for stream in (ru_stream, en_stream, xces_stream):
        require(stream.seekable(), "approved source stream must be seekable")
    db = setup_db(db_path)
    try:
        members, member_bytes = {}, {}
        for lang, stream in (("ru", ru_stream), ("en", en_stream)):
            members[lang], member_bytes[lang] = index_zip(db, stream, lang)
        xces_stream.seek(0, os.SEEK_END)
        xces_bytes = xces_stream.tell()
        require(1 <= xces_bytes <= MAX_ARCHIVE_BYTES, "XCES compressed byte bound")
        xces_limit = min(MAX_XCES_DECODED, max(1024**2, MAX_GZIP_RATIO * xces_bytes))
        xces_stream.seek(0)
        first = Xces(db, selection_seed, scan=True)
        with gzip.GzipFile(fileobj=xces_stream, mode="rb") as xml:
            first_bytes = safe_xml(xml, first, xces_limit, {"cesAlign"})
        metadata_documents, metadata_bytes = {}, {}
        for lang, stream in (("ru", ru_stream), ("en", en_stream)):
            metadata_documents[lang], metadata_bytes[lang] = metadata_pass(db, stream, lang)
        require(all(n == first.groups for n in metadata_documents.values()),
                "missing raw metadata for referenced XCES groups")
        metadata_rejections = identify_families(db, selection_seed)
        metadata_rejected_total = db.execute("SELECT COUNT(*) FROM pairs WHERE symbol=''").fetchone()[0]
        available = db.execute("SELECT COUNT(*) FROM families").fetchone()[0]
        require(available > 0, "no eligible nonempty aligned families")
        selected = min(available, max_families)
        db.execute("CREATE INDEX families_rank ON families(rank,symbol)")
        db.execute("UPDATE families SET selected=1 WHERE symbol IN "
                   "(SELECT symbol FROM families ORDER BY rank,symbol LIMIT ?)", (selected,))
        db.commit()
        preselected = selected
        body_probe = {}
        body_rejected = set()
        preselected_groups = db.execute("SELECT COUNT(*) FROM pairs p JOIN families f ON f.symbol=p.symbol "
                                        "WHERE f.selected=1 AND p.nonempty_links>0").fetchone()[0]
        for lang, stream in (("ru", ru_stream), ("en", en_stream)):
            body_probe[lang] = probe_selected_family_languages(db, stream, lang, body_rejected)
            require(body_probe[lang]["documents"] == preselected_groups,
                    "selected raw language prescreen document count mismatch")
        db.executemany("UPDATE families SET selected=0 WHERE symbol=? AND selected=1",
                       ((symbol,) for symbol in sorted(body_rejected)))
        db.commit()
        selected = db.execute("SELECT COUNT(*) FROM families WHERE selected=1").fetchone()[0]
        require(selected > 0 and selected == preselected - len(body_rejected),
                "no eligible selected families after language quarantine or accounting mismatch")
        xces_stream.seek(0)
        second = Xces(db, selection_seed, scan=False)
        with gzip.GzipFile(fileobj=xces_stream, mode="rb") as xml:
            second_bytes = safe_xml(xml, second, xces_limit, {"cesAlign"})
        require((first.groups, first.links, first.nonempty_links, first.empty_links, first_bytes) ==
                (second.groups, second.links, second.nonempty_links, second.empty_links, second_bytes),
                "XCES stream counts changed between passes")
        require(second.selected_groups > 0 and second.selected_links > 0,
                "selection contains no aligned documents")
        selected_documents, emitted, raw_bytes = {}, {}, {}
        for lang, stream in (("ru", ru_stream), ("en", en_stream)):
            selected_documents[lang], emitted[lang], raw_bytes[lang] = raw_pass(db, stream, lang)
            require(emitted[lang] == second.selected_sentence_ids[lang] and
                    selected_documents[lang] == second.selected_groups,
                    "missing selected raw documents or aligned record count mismatch")
        require(db.execute("SELECT COUNT(*) FROM refs WHERE found=0").fetchone()[0] == 0,
                "unresolved selected XCES reference")
        # All selected raw members are now verified. Stream accepted records
        # from SQLite; no consumer sees a partial corpus from validation errors.
        actual = {"ru": 0, "en": 0}
        for lang, path, sid, symbol, original, fid, text in db.execute(
                "SELECT d.lang,d.path,r.sentence_id,d.symbol,d.original_symbol,f.family_id,r.text "
                "FROM records r JOIN docs d ON d.id=r.doc "
                "JOIN families f ON f.symbol=d.symbol ORDER BY d.symbol,d.lang,d.path,r.sentence_id"):
            actual[lang] += 1
            yield {"lang": lang, "publisher_doc": path, "sentence_id": sid,
                   "publisher_symbol": original, "publisher_base_symbol": symbol, "family_id": fid, "text": text}
        require(actual == emitted, "record stream count mismatch")
        stats.update({
            "zip_members": members, "zip_member_gzip_bytes": member_bytes,
            "metadata_documents": metadata_documents,
            "metadata_decoded_bytes": metadata_bytes,
            "metadata_rejected_pairs_by_reason": metadata_rejections,
            "metadata_rejected_pairs_total": metadata_rejected_total,
            "xces_groups": first.groups, "xces_links": first.links,
            "xces_nonempty_links": first.nonempty_links,
            "xces_empty_links": first.empty_links,
            "families_available": available, "families_preselected": preselected,
            "families_selected": selected, "body_language_rejected_families": len(body_rejected),
            "body_language_prescreen": body_probe,
            "selected_groups": second.selected_groups,
            "selected_nonempty_links": second.selected_links,
            "selected_all_references": second.selected_refs,
            "selected_documents": selected_documents,
            "selected_sentence_ids": second.selected_sentence_ids,
            "emitted_records": actual,
            "xces_decoded_bytes": {"scan": first_bytes, "selected": second_bytes},
            "raw_decoded_bytes": raw_bytes,
        })
    except (sqlite3.Error, zipfile.BadZipFile, gzip.BadGzipFile, EOFError,
            zlib.error, expat.ExpatError) as exc:
        # Do not leak raw publisher text, paths or artifact contents in errors.
        raise UnpcFormatError("malformed or duplicate UNPC archive/alignment structure") from exc
    finally:
        db.close()
