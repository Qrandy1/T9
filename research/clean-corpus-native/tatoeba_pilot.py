"""Exact four-member Tatoeba pilot; no downloader, no production outputs.

Real admission requires an out-of-band pinned post-review authorization receipt.
The trusted operator must obtain it from the owner/independent reviewer, not
generate it locally from this program. This is not a signature or hostile-user
sandbox. Frozen, private local directory and nofollow input primitives required.
"""
from __future__ import annotations

import argparse
import bz2
from collections import Counter
from datetime import datetime
import gzip
import io
from email.utils import parsedate_to_datetime
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile

import intake as i
import process as g2
import ngrams as g3
import run_native as native

G0 = "306672d0b8dd4139207ccb7037d3dd131e8629c7"
BASE = "fddb5838b50336ae38fb08ba83fc6c5b9f7736de"
GENERATION = "2026-12-19"
REAL = "real-tatoeba-pilot"
SYN = "synthetic"
SOURCE = "tatoeba-cc0-originals-ru-en"
FIXTURE = "synthetic-tatoeba-official-format"
FIXTURE_DATE = "2000-01-01 00:00:00"
FIXTURE_ID = 900000000000000000
CAP = 250_000
ADAPTER = "tatoeba_cc0_official"
MEMBERS = {
    "ru_cc0": ("rus/rus_sentences_CC0.tsv.bz2", 518547, "2026-12-19 06:35"),
    "en_cc0": ("eng/eng_sentences_CC0.tsv.bz2", 1288887, "2026-12-19 06:35"),
    "ru_base": ("rus/rus_sentences_base.tsv.bz2", 6823416, "2026-12-19 06:53"),
    "en_base": ("eng/eng_sentences_base.tsv.bz2", 6813047, "2026-12-19 06:53"),
}
ORIGIN = "https://downloads.tatoeba.org/exports/per_language/"
LICENSE_URLS = [
    "https://tatoeba.org/en/terms_of_use",
    "https://en.wiki.tatoeba.org/articles/show/cc0-contributions",
    "https://tatoeba.org/en/downloads",
    "https://creativecommons.org/publicdomain/zero/1.0/legalcode.en",
]
ALLOWED = ["text_use", "dataset_assembly", "cache_storage",
           "dictionary_derivation", "ngram_derivation"]
DENIED = ["model_training", "morphology_derivation", "distribution",
          "dictionary_distribution", "ngram_distribution", "morphology_distribution",
          "weights_distribution", "dataset_distribution"]
CODE_FILES = ["intake.py", "process.py", "ngrams.py", "vo_adapter.py", "run_native.py",
              "tatoeba_pilot.py", "tatoeba_fixture.py", "tatoeba_dev.js", "make_fixtures.py"]
REPO = native.PARENT
STAMP = re.compile(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\Z", re.ASCII)
ISO_UTC = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\Z", re.ASCII)
QUOTE = re.compile(r'["«»“”„]|\b(?:quote|quoted from|copyright|all rights reserved|lyrics|excerpt|quotation|цитата|цитирую|авторские права|отрывок|из книги)\b', re.I)
PRIVATE = re.compile(r"\b(?:my (?:name|address|phone|email|password|passport)|меня зовут|мой адрес|мой телефон|моя почта|мой паспорт|мой пароль)\b", re.I)
QFILE = "quality_receipt.json"
DONE = "tatoeba_pilot_receipt.json"


def require(ok, reason):
    i.check(ok, reason)


def hash_bytes(data):
    return hashlib.sha256(data).hexdigest()


def valid_date(value):
    require(type(value) is str and STAMP.fullmatch(value), "invalid last_modified encoding")
    try:
        return datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
    except ValueError as exc:
        raise i.IntakeError("invalid last_modified date") from exc


def utc(value):
    require(type(value) is str and ISO_UTC.fullmatch(value), "invalid acquisition UTC")
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError as exc:
        raise i.IntakeError("invalid acquisition UTC") from exc


def official_code():
    refs = {f: native.digest(native.ROOT / f) for f in CODE_FILES}
    for rel in ("scripts/build_ngrams.py", "src/engine/04e_binary_ngrams.js",
                "engine.js", "scripts/benchmark_predict.js", "scripts/benchmark_ksr.js"):
        refs[rel] = native.digest(REPO / rel)
    return refs


def private_path(path):
    p = i.absolute(path)
    require(not p.is_relative_to(REPO), "private pilot input/output must be outside checkout")
    # Prevent accidental outputs in another worktree, even an unrelated branch.
    # Some managed sandboxes install empty read-only .git guard directories
    # at scratch roots. They are not worktrees. Refuse actual gitfile, links,
    # or directory with any Git metadata; allow only genuinely empty guards.
    for ancestor in (p,*p.parents):
        marker=ancestor/".git"
        if os.path.lexists(marker):
            require(marker.is_dir() and not marker.is_symlink() and
                    not getattr(marker.lstat(),"st_file_attributes",0)&0x400 and
                    not any(marker.iterdir()), "private pilot path must be outside every Git checkout")
    return p


def require_canonical(path):
    raw = i.safe_read(path)
    data = i.json_value(raw, "pilot metadata")
    require(i.canonical(data) == raw, "noncanonical pilot metadata")
    return data, raw


class Admission:
    def __init__(self, manifest, *, mode, authorization=None, authorization_sha256=None):
        self.manifest = private_path(manifest)
        self.root = self.manifest.parent
        self.mode = mode
        self.quota = CAP
        self.dev_exact = frozenset()
        self.dev_five = []
        self.m, self.raw = require_canonical(self.manifest)
        self.manifest_sha = hash_bytes(self.raw)
        m = self.m
        i.exact(m, ("schema_version", "mode", "source_id", "generation", "g0_packet",
                    "license_expression", "license_evidence", "license_urls", "members"), "pilot manifest")
        require(type(m["schema_version"]) is int and m["schema_version"] == 1 and m["mode"] == mode,
                "explicit pilot mode mismatch")
        real = mode == REAL
        require(mode in (REAL, SYN), "unknown pilot mode")
        require(m["g0_packet"] == G0 and m["generation"] == (GENERATION if real else "fixture-2000-01-01"),
                "G0 packet or generation mismatch")
        require(m["source_id"] == (SOURCE if real else FIXTURE), "source identity mismatch")
        require(m["license_expression"] == ("CC0-1.0" if real else "LicenseRef-SyntheticOnly"),
                "source license mismatch")
        require(m["license_urls"] == (LICENSE_URLS if real else []), "license evidence URLs mismatch")
        self.evidence = i.file_ref(m["license_evidence"], "license-evidence.txt", "license", i.MAX_METADATA)
        i.exact(m["members"], MEMBERS, "exact member allowlist")
        self.artifacts = {}
        seen = set()
        for role, (path, size, modified) in MEMBERS.items():
            ref = m["members"][role]
            i.exact(ref, ("path", "bytes", "sha256", "decoded_bytes", "decoded_sha256",
                          "url", "index_last_modified", "index_before", "index_after", "retrieved_at_utc",
                          "http_last_modified", "etag"), "member")
            plain = {k: ref[k] for k in ("path", "bytes", "sha256")}
            self.artifacts[role] = i.file_ref(plain, path, role, i.MAX_ARTIFACT)
            require(ref["sha256"] not in seen, "duplicate member bytes")
            seen.add(ref["sha256"])
            require(type(ref["decoded_bytes"]) is int and 0 < ref["decoded_bytes"] <= i.MAX_DECODED,
                    "invalid decoded member size")
            i.sha(ref["decoded_sha256"], role + " decoded")
            # Both directory-index observations must independently bind the exact
            # compressed size and generation. Receipts authenticate the assertion,
            # not the publisher's mutable index; acquisition is outside this tool.
            expected_index = {"bytes": ref["bytes"], "last_modified": ref["index_last_modified"]}
            require(ref["index_before"] == ref["index_after"] == expected_index,
                    "index changed across acquisition")
            if real:
                require(ref["url"] == ORIGIN + path and ref["bytes"] == size
                        and ref["index_last_modified"] == modified, "G0 exact member metadata mismatch")
                require(utc(ref["retrieved_at_utc"]).date() >= datetime.fromisoformat(GENERATION).date(),
                        "acquisition precedes generation")
                # Publisher HTTP headers may be missing, but are never invented.
                for k in ("http_last_modified", "etag"):
                    v = ref[k]
                    require(v is None or (type(v) is str and 0 < len(v) <= 256 and
                                          not any(ord(c) < 32 for c in v)), "invalid acquisition header")
                if ref["http_last_modified"] is not None:
                    try:
                        http_time = parsedate_to_datetime(ref["http_last_modified"])
                        require(http_time is not None and http_time.utcoffset() is not None
                                and http_time.strftime("%Y-%m-%d %H:%M") == modified,
                                "HTTP Last-Modified differs from approved index")
                    except (TypeError, ValueError, OverflowError) as exc:
                        raise i.IntakeError("invalid HTTP Last-Modified") from exc
            else:
                require(ref["url"] == "https://example.invalid/fixture/" + path and
                        ref["index_last_modified"] == "2000-01-01 00:00" and
                        all(ref[k] is None for k in ("retrieved_at_utc", "http_last_modified", "etag")),
                        "synthetic metadata cannot claim publisher provenance")
        self.codes = official_code()
        self.auth_path = None
        self.auth_raw = None
        self.review_path = self.review_raw = None
        if real:
            # The digest is conveyed by the independent reviewer/owner out of
            # band; this program has no issuance command or default approval.
            require(authorization is not None and authorization_sha256 is not None,
                    "independent post-review authorization required")
            i.sha(authorization_sha256, "authorization pin")
            self.auth_path = private_path(authorization)
            require(self.auth_path != self.manifest, "authorization must be separate")
            a, self.auth_raw = require_canonical(self.auth_path)
            require(hash_bytes(self.auth_raw) == authorization_sha256, "authorization digest mismatch")
            i.exact(a, ("schema_version", "mode", "decision", "review_commit", "reviewed_code",
                        "review_receipt_sha256", "g0_packet", "manifest_sha256", "scope",
                        "denied_scope", "train_token_cap_per_language", "approved_at_utc"), "authorization")
            require(type(a["schema_version"]) is int and a["schema_version"] == 1 and
                    a["mode"] == REAL and a["decision"] == "owner-approved-after-independent-adapter-review" and
                    a["g0_packet"] == G0 and a["manifest_sha256"] == self.manifest_sha and
                    a["reviewed_code"] == self.codes and a["scope"] == ALLOWED and a["denied_scope"] == DENIED and
                    type(a["train_token_cap_per_language"]) is int and a["train_token_cap_per_language"] == CAP,
                    "authorization binding or scope mismatch")
            require(type(a["review_commit"]) is str and re.fullmatch(r"[0-9a-f]{40}", a["review_commit"])
                    and a["review_commit"] != "0"*40, "review commit missing")
            i.sha(a["review_receipt_sha256"], "independent review receipt")
            self.review_path = private_path(self.auth_path.parent / "review-receipt.json")
            require(self.review_path not in (self.auth_path,self.manifest), "review receipt must be separate")
            review, self.review_raw = require_canonical(self.review_path)
            require(hash_bytes(self.review_raw)==a["review_receipt_sha256"], "review receipt hash mismatch")
            i.exact(review, ("schema_version","decision","g0_packet","review_commit","reviewed_code",
                             "reviewed_at_utc"), "independent reviewer receipt")
            require(type(review["schema_version"]) is int and review["schema_version"]==1 and
                    review["decision"]=="adapter-accepted-synthetic-only-before-acquisition" and
                    review["g0_packet"]==G0 and review["review_commit"]==a["review_commit"] and
                    review["reviewed_code"]==self.codes,"independent review binding mismatch")
            review_time=utc(review["reviewed_at_utc"])
            require(all(review_time <= utc(r["retrieved_at_utc"]) for r in m["members"].values()),
                    "acquisition precedes independent adapter acceptance")
            approved_at = utc(a["approved_at_utc"])
            require(all(approved_at >= utc(r["retrieved_at_utc"]) for r in m["members"].values()),
                    "actual-byte authorization must postdate acquisition")
            self.admission_sha256 = authorization_sha256
        else:
            require(authorization is None and authorization_sha256 is None,
                    "real authorization cannot be used on synthetic fixture")
            self.admission_sha256 = hash_bytes(i.canonical({"mode": SYN, "manifest": self.manifest_sha,
                                                           "cap": CAP, "fixture_only": True}))
        evidence = i._read_ref(self.root, self.evidence)
        require((evidence == i.FIXTURE_LICENSE) if not real else
                (evidence != i.FIXTURE_LICENSE and bool(evidence.strip())),
                "license evidence missing or mislabeled")
        # Restrict corpus file reads to exact inventory. Reject extra files under
        # language folders (including ordinary CC BY export, symlink, or metadata).
        for code in ("rus", "eng"):
            with i.safe_directory(self.root / code) as folder:
                require({p.name for p in folder.iterdir()} ==
                        {Path(path).name for path, _, _ in MEMBERS.values() if path.startswith(code + "/")},
                        "unexpected language member inventory")

    def unchanged(self):
        require(i.safe_read(self.manifest) == self.raw and official_code() == self.codes,
                "manifest or reviewed code changed")
        require(i._read_ref(self.root, self.evidence) is not None, "license evidence changed")
        if self.auth_path is not None:
            require(i.safe_read(self.auth_path) == self.auth_raw, "authorization changed")
            require(i.safe_read(self.review_path) == self.review_raw, "independent review changed")

    def preflight(self, manifest):
        require(i.absolute(manifest) == self.manifest, "incorrect manifest path")
        self.unchanged()
        src = {"source_id": self.m["source_id"], "adapter": ADAPTER,
               "revision": self.manifest_sha, "snapshot": {"sha256": self.manifest_sha},
               "license": self.evidence, "artifacts": self.artifacts}
        return self.root, {"mode": self.mode, "sources": [src]}, self.manifest_sha, self.admission_sha256

    def validate_row(self, row, fields):
        i.exact(row, fields | {"last_modified", "base", "base_source_sha256"}, "official source row")
        self.check_date_id(row["doc_id"], row["last_modified"])
        require(row["family_id"] == "tatoeba:" + row["doc_id"] and
                type(row["base"]) is int and row["base"] == 0, "source family/base mismatch")
        lang = row["lang"]
        require(lang in ("ru", "en") and
                row["base_source_sha256"] == self.artifacts[lang + "_base"]["sha256"],
                "base member identity mismatch")

    def check_date_id(self, sid, stamp):
        require(type(sid) is str and i.NUM_ID.fullmatch(sid), "invalid sentence ID")
        d = valid_date(stamp)
        if self.mode == SYN:
            require(int(sid) >= FIXTURE_ID and stamp == FIXTURE_DATE,
                    "non-fixture ID/date cannot be passed off as synthetic")
        else:
            require(int(sid) < FIXTURE_ID and d.date() <= datetime.fromisoformat(GENERATION).date(),
                    "fixture or post-generation row in real input")

    def validate_g1(self, r):
        i.exact(r, g2.RECEIPT_FIELDS, "G1 receipt")
        require(r["schema_version"] == 1 and r["stage"] == "G1" and r["mode"] == self.mode and
                r["manifest_sha256"] == self.manifest_sha and r["scope_sha256"] == self.admission_sha256,
                "G1 authorization chain mismatch")
        i.sha(r["intake_sha256"], "intake")
        g2.count(r["intake_bytes"], "intake bytes", 1, g2.MAX_INPUT_BYTES)
        for k in ("accepted_records", "rejected_records", "input_records"):
            g2.count(r[k], k, 0, i.MAX_RECORDS)
        require(r["input_records"] == r["accepted_records"] + r["rejected_records"], "G1 totals mismatch")
        require(type(r["sources"]) is list and len(r["sources"]) == 1, "G1 source count")
        src = r["sources"][0]
        i.exact(src, g2.SOURCE_FIELDS | {"publisher_observations"}, "G1 source")
        require(src["source_id"] == self.m["source_id"] and src["adapter"] == ADAPTER and
                src["revision"] == src["snapshot_sha256"] == self.manifest_sha and
                src["license_sha256"] == self.evidence["sha256"], "G1 source metadata mismatch")
        require(src["artifacts"] == [{"role": role, "sha256": ref["sha256"], "bytes": ref["bytes"]}
                                     for role, ref in self.artifacts.items()], "G1 four members mismatch")
        for k in ("accepted_records", "rejected_records", "input_records"):
            require(src[k] == r[k], "G1 inventory totals mismatch")
        require(type(src["rejections"]) is dict and
                all(type(v) is int and v >= 0 for v in src["rejections"].values()) and
                sum(src["rejections"].values()) == src["rejected_records"], "G1 rejection accounting")
        obs = src["publisher_observations"]
        require(set(obs) == {"members", "languages"}, "G1 observations missing")
        for role, exact_ref in self.m["members"].items():
            observed = obs["members"][role]
            require(observed["decoded_sha256"] == exact_ref["decoded_sha256"] and
                    observed["decoded_bytes"] == exact_ref["decoded_bytes"], "G1 decoded identity mismatch")
        require(sum(v["accepted"] for v in obs["languages"].values()) == r["accepted_records"] and
                sum(v["rows"] for v in obs["languages"].values()) == r["input_records"],
                "G1 language counts mismatch")
        return {(src["source_id"], src["revision"]):
                ({lang: self.artifacts[lang+"_cc0"]["sha256"] for lang in ("ru", "en")},
                 src["accepted_records"])}

    def validate_g2(self, r):
        require(r.get("mode") == self.mode and r.get("manifest_sha256") == self.manifest_sha and
                r.get("scope_sha256") == self.admission_sha256 and
                r.get("pilot_admission_sha256") == self.admission_sha256 and
                r.get("config", {}).get("max_train_lexical_tokens_per_language") == CAP and
                r.get("config", {}).get("blocked_dev_exact_sha256") == sorted(self.dev_exact) and
                r.get("config", {}).get("blocked_5grams") == self.dev_five,
                "G2 admission chain mismatch")
        train = r["counts"]["train"]["lexical_tokens"]
        require(all(type(train[l]) is int and 0 < train[l] <= CAP for l in ("ru", "en")),
                "G2 train cap or minimum language gate")

    def stream(self, base, src, writer):
        db = writer.db
        db.execute("CREATE TABLE bases(id TEXT PRIMARY KEY, lang TEXT NOT NULL, base TEXT NOT NULL) WITHOUT ROWID")
        db.execute("PRAGMA cache_size=-8192")
        db.execute("PRAGMA temp_store=FILE")
        page_size = db.execute("PRAGMA page_size").fetchone()[0]
        db.execute(f"PRAGMA max_page_count={2*1024**3//page_size}")
        observations = {}
        db.execute("CREATE TABLE eligible_forms(lang TEXT,word TEXT,PRIMARY KEY(lang,word)) WITHOUT ROWID")

        def decoded(role):
            h, size, count = hashlib.sha256(), 0, 0
            def observe(buf):
                nonlocal size
                h.update(buf)
                size += len(buf)
            with i.verified_input(base, self.artifacts[role]) as f:
                for line in i.lines(f, compressed=True, observer=observe):
                    count += 1
                    yield line
            ref = self.m["members"][role]
            require((size, h.hexdigest()) == (ref["decoded_bytes"], ref["decoded_sha256"]),
                    "decoded bytes/hash differ")
            observations[role] = {"decoded_bytes": size, "decoded_sha256": h.hexdigest(), "rows": count}

        for lang in ("ru", "en"):
            for line in decoded(lang + "_base"):
                sid, parent = i.tsv_row(line, 2)
                require(i.NUM_ID.fullmatch(sid) and (i.BASE_ID.fullmatch(parent) or parent == r"\N"),
                        "invalid publisher base encoding")
                require(parent != sid, "self-referential base")
                if self.mode == SYN:
                    require(int(sid) >= FIXTURE_ID and
                            (parent in ("0", r"\N") or int(parent) >= FIXTURE_ID), "non-fixture base ID")
                else:
                    require(int(sid) < FIXTURE_ID and
                            (parent in ("0", r"\N") or int(parent) < FIXTURE_ID), "fixture base in real input")
                try:
                    db.execute("INSERT INTO bases VALUES(?,?,?)", (sid, lang, parent))
                except sqlite3.IntegrityError as exc:
                    raise i.IntakeError("duplicate/conflicting base ID across members") from exc
        language_counts = {}
        for lang, code in (("ru", "rus"), ("en", "eng")):
            role = lang + "_cc0"
            counts = {"rows": 0, "accepted": 0, "rejected": {}, "eligible_tokens": 0,
                      "short_rows": 0, "length_histogram": {}}
            hist = Counter()
            rejects = Counter()
            def reject(reason):
                rejects[reason] += 1
                writer.mark_rejected(reason)
            for line in decoded(role):
                sid, declared, text, stamp = i.tsv_row(line, 4)
                self.check_date_id(sid, stamp)
                require(declared == code, "CC0 member language mismatch")
                i.text_check(text)
                writer.mark_seen(sid, "global")
                counts["rows"] += 1
                row = db.execute("SELECT lang,base FROM bases WHERE id=?", (sid,)).fetchone()
                if row is None:
                    reject("missing_base")
                    continue
                b_lang, parent = row
                require(b_lang == lang, "base/CC0 language conflict")
                if parent == r"\N":
                    reject("unknown_base")
                    continue
                if parent != "0":
                    reject("translation")
                    continue
                # Avoid writing obviously unsafe raw text to even G1 output.
                # This is conservative screening, not a proof of rights/privacy.
                if QUOTE.search(text) or PRIVATE.search(text):
                    reject("potential_quote_or_personal_text")
                    continue
                tokens, runs, reason, _ = g2.normalize(text, lang)
                if reason:
                    reject(reason)
                    if reason == "document_too_short":
                        counts["short_rows"] += 1
                    continue
                counts["accepted"] += 1
                counts["eligible_tokens"] += len(tokens)
                hist[len(tokens)] += 1
                db.executemany("INSERT OR IGNORE INTO eligible_forms VALUES(?,?)",
                               ((lang,word) for word in tokens))
                writer.emit(sid, "tatoeba:" + sid, lang, text, role,
                            metadata={"last_modified": stamp, "base": 0,
                                      "base_source_sha256": self.artifacts[lang+"_base"]["sha256"]})
            counts["eligible_unique_forms_by_declared_language"] = db.execute(
                "SELECT COUNT(*) FROM eligible_forms WHERE lang=?", (lang,)).fetchone()[0]
            counts["rejected"] = dict(rejects)
            counts["length_histogram"] = {str(k): v for k, v in sorted(hist.items())}
            language_counts[lang] = counts
        writer.extra_receipt = {"publisher_observations": {"members": observations, "languages": language_counts}}
        self.unchanged()


def node_call(*args):
    result = subprocess.run(["node", str(native.ROOT / "tatoeba_dev.js"), *map(str, args)],
                            cwd=REPO, capture_output=True, timeout=60, check=False)
    require(result.returncode == 0 and len(result.stdout) <= 64*1024*1024,
            "DEV/JS parser diagnostic failed")
    return i.json_value(result.stdout, "DEV/parser result")


def dev_cases():
    dev = node_call("cases")
    i.exact(dev, ("predict", "ksr"), "DEV case file")
    require(type(dev["predict"]) is list and type(dev["ksr"]) is list, "DEV case shape")
    return dev


def lexical(text):
    text = __import__("unicodedata").normalize("NFC", text).lower().replace("ё", "е")
    return [m.group() for m in g2.WORD.finditer(text) if g2.token_language(m.group()) in ("ru", "en")]


def dev_sequences(dev):
    # Immutable DEV KSR whole sentences and known Predict context + expected
    # continuations, not used in scoring/selection of training data except exclusion.
    # 5-gram overlap is conservative and incomplete (especially short phrases).
    texts = [x["text"] for x in dev["ksr"]]
    for x in dev["predict"]:
        for expected in x["expected"]:
            texts.append(" ".join([x.get("prev2Word") or "", x.get("prevWord") or "", expected]))
    seq = []
    for text in texts:
        words = lexical(text)
        if words:
            seq.append(words)
            votes = g2.lexical_counts(words)
            lang = "ru" if votes["ru"] >= votes["en"] else "en"
            normalized, _, reason, _ = g2.normalize(text, lang)
            if not reason:
                seq.append(normalized)
    return seq


def dev_blocklist(dev):
    return sorted({g2.hexdigest("\x1f".join(words[k:k+5]).encode("utf-8"))
                   for words in dev_sequences(dev) for k in range(len(words)-4)})


def dev_exact_hashes(dev):
    return frozenset(g2.hexdigest(g2.jbytes(words)) for words in dev_sequences(dev) if len(words)>=3)


def split_audit(output, r2, blocklist, exact_blocklist):
    """Independent disk-backed overlap and train count check; no text in output."""
    keys = ("family", "declared_family", "doc", "normalized_exact")
    totals = {split: {"records": 0, "ru": 0, "en": 0} for split in ("train", "validation")}
    with tempfile.TemporaryDirectory(prefix=".t9-q1-", dir=output.parent) as td:
        db = sqlite3.connect(Path(td)/"audit.sqlite")
        try:
            db.execute("PRAGMA cache_size=-8192")
            db.execute("CREATE TABLE keys(kind TEXT,k TEXT,mask INTEGER,PRIMARY KEY(kind,k)) WITHOUT ROWID")
            db.execute("CREATE TABLE forms(lang TEXT,word TEXT,PRIMARY KEY(lang,word)) WITHOUT ROWID")
            for split, bit in (("train", 1), ("validation", 2)):
                with i.safe_input(output / "g2" / (split+".jsonl")) as f:
                    for raw in f:
                        row = i.json_value(raw, "split row")
                        require(row["split"] == split, "split label mismatch")
                        tokens = row["tokens"]
                        require(tokens == [w for run in row["token_runs"] for w in run],
                                "lexical run mismatch")
                        counts = g2.lexical_counts(tokens)
                        totals[split]["records"] += 1
                        for lang in ("ru", "en"):
                            totals[split][lang] += counts[lang]
                        if split == "train":
                            require(g2.hexdigest(g2.jbytes(tokens)) not in exact_blocklist,
                                    "DEV exact sequence leaked into train")
                            require(not any(g2.hexdigest("\x1f".join(tokens[k:k+5]).encode("utf-8")) in blocklist
                                            for k in range(len(tokens)-4)), "DEV 5-gram leaked into train")
                        values = (row["family_id"], row["declared_family_id"],
                                  hash_bytes(i.canonical([row["source_id"], row["doc_id"]])),
                                  hash_bytes(i.canonical(tokens)))
                        db.executemany("INSERT INTO keys VALUES(?,?,?) ON CONFLICT(kind,k) DO UPDATE SET mask=mask|excluded.mask",
                                       [(kind, key, bit) for kind, key in zip(keys, values)])
                        db.executemany("INSERT OR IGNORE INTO forms VALUES(?,?)",
                                       ((g2.token_language(w), w) for w in tokens))
                db.commit()
            overlap = {key: db.execute("SELECT COUNT(*) FROM keys WHERE kind=? AND mask=3", (key,)).fetchone()[0]
                       for key in keys}
            require(not any(overlap.values()), "cross-split family/identity/exact overlap")
            distinct = dict(db.execute("SELECT lang,COUNT(*) FROM forms GROUP BY lang"))
        finally:
            db.close()
    for split, t in totals.items():
        declared = r2["counts"][split]
        require(t["records"] == declared["records"] and
                all(t[l] == declared["lexical_tokens"][l] for l in ("ru","en")), "split count mismatch")
    require(all(totals["train"][l] <= CAP for l in ("ru","en")), "independent train cap failed")
    return {"totals": totals, "cross_split_overlap": overlap, "kept_split_unique_forms": distinct,
            "dev_5gram_overlap_train": 0, "dev_exact_overlap_train":0,
            "dev_blocked_digest_count": len(blocklist), "dev_exact_digest_count":len(exact_blocklist),
            "remaining_to_cap": {l: CAP-totals["train"][l] for l in ("ru","en")},
            "near_dedup_method": r2["policy"]["near"],
            "dedup_work": r2["dedup_work"], "quota_excluded": r2["counts"]["quota_excluded"]}


def median(hist):
    n = sum(hist.values())
    if not n:
        return None
    wanted = [(n-1)//2, n//2]
    found, cum = [], 0
    for length, count in sorted((int(k), v) for k,v in hist.items()):
        cum += count
        while len(found) < 2 and wanted[len(found)] < cum:
            found.append(length)
    return sum(found)/2


def diagnostic(root, r3, dev):
    if r3["status"] != "complete":
        return {"status": r3["status"], "parser": "not_run_no_candidate",
                "dev": "not_run_no_candidate", "production_quality_claim": False}
    path = root / "g3" / "ngrams.bin.gz"
    data = i.safe_read(path, g3.MAX_GZ_BYTES)
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as gz:
        raw = gz.read(64*1024*1024+1)
    require(len(raw)<=64*1024*1024,"candidate decoded byte cap exceeded")
    parsed = g3.decode_t9ng(raw)
    js = node_call("parse", path)
    expected = {"words": parsed["words"], "bi": parsed["meta"]["bi_entries"],
                "tri": parsed["meta"]["tri_entries"], "vo": 0, "version": 2}
    require(js == expected, "independent decoder and shipped JS parser disagree")
    vocab = set(parsed["words"])
    bi, tri = dict(parsed["bi_rows"]), dict(parsed["tri_rows"])
    # Diagnostic of candidate-only quantized followers, not the production engine
    # query/rank or KSR. No legacy baseline is loaded; compare against DEV targets.
    def followers(a,b,prefix=""):
        choices = {}
        for word, weight in bi.get((b,), []):
            if word.startswith(prefix):
                choices[word] = (0, weight)
        for word, weight in tri.get((a,b), []):
            if word.startswith(prefix):
                choices[word] = (1, weight)
        return sorted(choices, key=lambda w: (-choices[w][0], -choices[w][1], w))
    pred = Counter()
    rr_sum = 0.0
    for case in dev["predict"]:
        targets = {w.lower().replace("ё","е") for w in case["expected"]}
        pred["cases"] += 1
        pred["target_in_ngram_vocab"] += bool(targets & vocab)
        choices = followers((case.get("prev2Word") or "").lower().replace("ё","е"),
                            (case.get("prevWord") or "").lower().replace("ё","е"),
                            (case.get("prefix") or "").lower().replace("ё","е"))
        pred["cases_with_ngram_candidates"] += bool(choices)
        rank = next((k+1 for k,w in enumerate(choices) if w in targets), None)
        if rank is not None:
            pred["target_top1"] += rank <= 1
            pred["target_top3"] += rank <= 3
            pred["target_top5"] += rank <= 5
            rr_sum += 1/rank
    for k in ("target_in_ngram_vocab","cases_with_ngram_candidates","target_top1","target_top3","target_top5"):
        pred.setdefault(k,0)
    # Candidate observed-word coverage (not a production KSR simulation).
    forms = set()
    with i.safe_input(root/"g3"/"observed_forms.tsv") as f:
        next(f)
        for line in f:
            lang, word, *_ = line.decode("utf-8").rstrip("\n").split("\t")
            forms.add(word)
    ksr = Counter()
    for case in dev["ksr"]:
        words = lexical(case["text"])
        ksr["sentences"] += 1
        ksr["lexical_tokens"] += len(words)
        ksr["observed_form_hits"] += sum(w in forms for w in words)
        ksr["ngram_vocab_hits"] += sum(w in vocab for w in words)
        for k in range(1,len(words)):
            choices = followers(words[k-2] if k>=2 else "",words[k-1])
            ksr["next_token_contexts"] += 1
            ksr["next_token_top3"] += words[k] in choices[:3]
    return {"status": "diagnostic_only", "parser": "production_js_and_independent_decoder_agree",
            "t9ng": parsed["meta"], "gzip_sha256": hash_bytes(data),
            "dev": {"predict_ngram_only": {**pred, "mrr": rr_sum/pred["cases"]},
                    "ksr_coverage_only": dict(ksr),
                    "not_full_predict_or_ksr": True},
            "production_baseline_loaded": False, "production_quality_claim": False,
            "vo_gate": r3["vo_gate"]}


def output_inventory(root, *, committed=False, binary=True):
    stages = {k:set(v) for k,v in native.STAGES.items()}
    if not binary:
        stages["g3"].remove("ngrams.bin.gz")
    with i.safe_directory(root):
        require({p.name for p in root.iterdir()} == set(stages)|{QFILE}|({DONE} if committed else set()),
                "pilot output inventory mismatch")
        result = {QFILE:native.digest(root/QFILE)}
        for stage, files in stages.items():
            with i.safe_directory(root/stage):
                require({p.name for p in (root/stage).iterdir()} == files, "stage file inventory mismatch")
                result.update({stage+"/"+f:native.digest(root/stage/f) for f in sorted(files)})
        return result


def run(manifest, output, *, mode, authorization=None, authorization_sha256=None, fault_after=None):
    admission = Admission(manifest, mode=mode, authorization=authorization,
                          authorization_sha256=authorization_sha256)
    output = private_path(output)
    require(not output.is_relative_to(admission.root), "output may not be inside quarantine")
    # DEV literals are immutable, never part of the train corpus. No test files
    # outside the two allowlisted script paths are opened.
    dev = dev_cases()
    blocked = dev_blocklist(dev)
    admission.dev_exact = dev_exact_hashes(dev)
    admission.dev_five = blocked
    output = native.make_root(output)
    r1 = i.prepare(admission.manifest, output/"g1", preflight_fn=admission.preflight,
                   adapters={ADAPTER: admission.stream})
    admission.validate_g1(r1)
    if fault_after == "g1":
        raise RuntimeError("simulated interruption after G1")
    r2 = g2.run(output/"g1", output/"g2", blocked_5grams=blocked, pilot=admission)
    admission.validate_g2(r2)
    audit = split_audit(output,r2,frozenset(blocked),admission.dev_exact)
    if fault_after == "g2":
        raise RuntimeError("simulated interruption after G2")
    r3 = g3.run(output/"g2", output/"g3", pilot=admission)
    obs = r1["sources"][0]["publisher_observations"]
    quality = {"schema_version":1,"mode":mode,"manifest_sha256":admission.manifest_sha,
               "scope_sha256":admission.admission_sha256,"Q0":{
                   "publisher_rows_and_filter_counts":obs["languages"],
                   "median_eligible_tokens_by_language":{l:median(v["length_histogram"]) for l,v in obs["languages"].items()},
                   "members":obs["members"],"normalized_counts":r2["counts"],
                   "privacy_and_rights_certified":False},
               "Q1":audit,"Q2":diagnostic(output,r3,dev),
               "not_production_approval":True,"real_corpus_downloaded_by_tool":False,
               "model_training":False,"morphology_derivation":False,"distribution":False}
    i._exclusive_file(output/QFILE, i.canonical(quality))
    binary = r3["status"] == "complete"
    outputs = output_inventory(output,binary=binary)
    require(outputs["g1/intake.jsonl"]["sha256"] == r1["intake_sha256"] == r2["intake_sha256"] and
            outputs["g1/intake_receipt.json"]["sha256"] == r2["intake_receipt_sha256"] and
            outputs["g2/process_receipt.json"]["sha256"] == r3["process_receipt_sha256"] and
            all(outputs["g2/"+s+".jsonl"]["sha256"] == r2[s+"_sha256"] == r3[s+"_sha256"]
                for s in ("train","validation")) and
            all(r["manifest_sha256"]==admission.manifest_sha and r["scope_sha256"]==admission.admission_sha256
                for r in (r1,r2,r3)), "pipeline receipt chain mismatch")
    require(set(r3["artifacts"]) == {p.split("/",1)[1] for p in outputs if p.startswith("g3/") and
                                     not p.endswith("/ngram_receipt.json")} and
            all(all(val[k]==outputs["g3/"+name][k] for k in ("bytes","sha256"))
                for name,val in r3["artifacts"].items()),"G3 output identity mismatch")
    admission.unchanged()
    # Preflight hashes must still match all exact source bytes before completion.
    for ref in admission.artifacts.values():
        require(i.file_digest(admission.root/ref["path"]) == (ref["bytes"],ref["sha256"]), "input changed before completion")
    receipt = {"schema_version":1,"state":"complete" if binary else "diagnostic_blocked",
               "mode":mode,"base_commit":BASE,"g0_packet":G0,
               "manifest_sha256":admission.manifest_sha,"scope_sha256":admission.admission_sha256,
               "code":admission.codes,"toolchain":native.toolchain(),"outputs":outputs,
               "train_cap":CAP,"distribution_allowed":False,"model_training_allowed":False,
               "morphology_derivation_allowed":False,"production_replacement_allowed":False,
               "closed_release_test_accessed":False}
    i._exclusive_file(output/DONE,i.canonical(receipt))
    require(output_inventory(output,committed=True,binary=binary)==outputs and
            i.safe_read(output/DONE)==i.canonical(receipt),"post-publication integrity mismatch")
    return receipt


def verify(manifest, existing, replay_output, *, mode, authorization=None, authorization_sha256=None):
    admission = Admission(manifest,mode=mode,authorization=authorization,authorization_sha256=authorization_sha256)
    existing = private_path(existing)
    receipt, raw = require_canonical(existing/DONE)
    require(receipt.get("state") in ("complete","diagnostic_blocked") and receipt.get("mode")==mode and
            receipt.get("manifest_sha256")==admission.manifest_sha and receipt.get("scope_sha256")==admission.admission_sha256 and
            receipt.get("code")==admission.codes, "run not committed or admission/code changed")
    binary=receipt["state"]=="complete"
    require(receipt["outputs"]==output_inventory(existing,committed=True,binary=binary),"prior run tampered")
    replay=run(manifest,replay_output,mode=mode,authorization=authorization,authorization_sha256=authorization_sha256)
    require(replay==receipt and raw==i.safe_read(existing/DONE) and
            receipt["outputs"]==output_inventory(existing,committed=True,binary=binary),"deterministic replay mismatch")
    return replay



def capture_real_manifest(quarantine, review_path, review_sha256):
    """Hash staged local members after independent acceptance; never download.

    No owner actual-byte authorization is issued here. The operator supplies
    canonical acquisition.json (exact G0 index before/after + HTTPS metadata)
    and archived license-evidence.txt. The reviewer receipt must be trusted
    and pinned out of band before the four files are acquired.
    """
    root=private_path(quarantine)
    review_path=private_path(review_path)
    i.sha(review_sha256,"review pin")
    review, review_raw=require_canonical(review_path)
    require(hash_bytes(review_raw)==review_sha256,"independent review pin mismatch")
    i.exact(review,("schema_version","decision","g0_packet","review_commit","reviewed_code","reviewed_at_utc"),
            "review receipt")
    codes=official_code()
    require(type(review["schema_version"]) is int and review["schema_version"]==1
            and review["decision"]=="adapter-accepted-synthetic-only-before-acquisition"
            and review["g0_packet"]==G0 and review["reviewed_code"]==codes
            and type(review["review_commit"]) is str and re.fullmatch(r"[0-9a-f]{40}",review["review_commit"])
            and review["review_commit"]!="0"*40,"review receipt does not accept current adapter")
    review_time=utc(review["reviewed_at_utc"])
    acq,acq_raw=require_canonical(root/"acquisition.json")
    i.exact(acq,("schema_version","g0_packet","generation","members"),"acquisition metadata")
    require(type(acq["schema_version"]) is int and acq["schema_version"]==1 and
            acq["g0_packet"]==G0 and acq["generation"]==GENERATION,"wrong acquisition generation")
    i.exact(acq["members"],MEMBERS,"acquisition members")
    for role,(path,size,modified) in MEMBERS.items():
        r=acq["members"][role]
        i.exact(r,("path","bytes","url","index_last_modified","index_before","index_after",
                   "retrieved_at_utc","http_last_modified","etag"),"acquisition member")
        require(r["path"]==path and r["url"]==ORIGIN+path and type(r["bytes"]) is int and r["bytes"]==size and
                r["index_last_modified"]==modified and
                r["index_before"]==r["index_after"]=={"bytes":size,"last_modified":modified} and
                utc(r["retrieved_at_utc"])>=review_time and
                utc(r["retrieved_at_utc"]).date()>=datetime.fromisoformat(GENERATION).date(),
                "acquisition metadata outside exact reviewed G0")
        for k in ("http_last_modified","etag"):
            v=r[k]
            require(v is None or (type(v) is str and 0<len(v)<=256 and not any(ord(c)<32 for c in v)),
                    "invalid acquisition header")
        if r["http_last_modified"] is not None:
            d=parsedate_to_datetime(r["http_last_modified"])
            require(d is not None and d.utcoffset() is not None and
                    d.strftime("%Y-%m-%d %H:%M")==modified,"HTTP metadata differs from G0")
    for code in ("rus","eng"):
        with i.safe_directory(root/code) as folder:
            require({x.name for x in folder.iterdir()}==
                    {Path(path).name for path,_,_ in MEMBERS.values() if path.startswith(code+"/")},
                    "unexpected language folder contents")
    evidence=i.safe_read(root/"license-evidence.txt")
    require(evidence!=i.FIXTURE_LICENSE and bool(evidence.strip()),"actual license evidence required")
    require(not os.path.lexists(root/"manifest.json"),"manifest already exists")
    manifest={"schema_version":1,"mode":REAL,"source_id":SOURCE,"generation":GENERATION,
              "g0_packet":G0,"license_expression":"CC0-1.0","license_urls":LICENSE_URLS,
              "license_evidence":{"path":"license-evidence.txt","bytes":len(evidence),"sha256":hash_bytes(evidence)},
              "members":{}}
    for role,(path,size,_) in MEMBERS.items():
        with i.safe_input(root/path) as stream:
            require(os.fstat(stream.fileno()).st_size==size,"compressed byte count not G0")
            n,sha=i._digest(stream)
            require(n==size,"compressed byte count changed")
            stream.seek(0)
            decoded_sha,decoded_size=hashlib.sha256(),0
            def observer(buf):
                nonlocal decoded_size
                decoded_size+=len(buf)
                decoded_sha.update(buf)
            for _line in i.lines(stream,compressed=True,observer=observer):
                pass
            stream.seek(0)
            require(i._digest(stream)==(n,sha),"compressed bytes changed during capture")
        manifest["members"][role]={**acq["members"][role],"sha256":sha,
                                   "decoded_sha256":decoded_sha.hexdigest(),"decoded_bytes":decoded_size}
    require(i.safe_read(review_path)==review_raw and i.safe_read(root/"acquisition.json")==acq_raw and
            i.safe_read(root/"license-evidence.txt")==evidence and official_code()==codes,"capture evidence changed")
    # Exact manifest identity, not a scope grant; a separate authorization
    # referring to this digest is still necessary to open corpus in pilot.
    payload=i.canonical(manifest)
    i._exclusive_file(root/"manifest.json",payload)
    return {"mode":REAL,"state":"manifest_captured_no_permission_to_process",
            "manifest_sha256":hash_bytes(payload)}


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest="command",required=True)
    for cmd in ("run","verify","preflight"):
        s=sub.add_parser(cmd)
        s.add_argument("--mode",required=True,choices=(SYN,REAL))
        s.add_argument("--manifest",required=True,type=Path)
        s.add_argument("--authorization",type=Path)
        s.add_argument("--authorization-sha256")
        if cmd=="run":
            s.add_argument("--output",required=True,type=Path)
        elif cmd=="verify":
            s.add_argument("--run",required=True,type=Path)
            s.add_argument("--replay-output",required=True,type=Path)
    capture=sub.add_parser("capture-real-manifest")
    capture.add_argument("--quarantine",required=True,type=Path)
    capture.add_argument("--review",required=True,type=Path)
    capture.add_argument("--review-sha256",required=True)
    args=p.parse_args(argv)
    if args.command=="capture-real-manifest":
        try:
            print(json.dumps(capture_real_manifest(args.quarantine,args.review,args.review_sha256),sort_keys=True))
            return 0
        except Exception:
            print("Manifest capture refused; no actual-byte authorization issued",file=sys.stderr)
            return 1
    kw={"mode":args.mode,"authorization":args.authorization,"authorization_sha256":args.authorization_sha256}
    try:
        if args.command=="preflight":
            a=Admission(args.manifest,**kw)
            result={"mode":a.mode,"state":"metadata_valid_only_no_data_processed",
                    "manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256}
        elif args.command=="run":
            result=run(args.manifest,args.output,**kw)
        else:
            result=verify(args.manifest,args.run,args.replay_output,**kw)
        print(json.dumps({"mode":result["mode"],"state":result["state"],
                          "receipt_sha256":hash_bytes(i.canonical(result))},sort_keys=True))
        return 2 if result["state"]=="diagnostic_blocked" else 0
    except Exception:
        # Never pass exception text, paths, IDs, or source text into public logs.
        print("Tatoeba pilot refused; invalid evidence, inputs, diagnostics or output; no reusable partial run",file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main())
