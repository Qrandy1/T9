"""Separate offline G1 real-quarantine reader for the exact approved G0 snapshot.

No network, no downloader, no training or production/distribution. Requires
an externally authenticated independent review, a pinned retrieval receipt,
and its private evidence on a clean exact reviewed Git commit/tree. Hashes
verify identity, not reviewer authenticity or legal rights. G2/G3 intentionally
reject the distinct real-quarantine receipt until a separate reviewed bridge.
"""
from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile

import intake as g1
import publisher_g0 as g0

MODE = "tatoeba-approved-pilot"
REPO = Path(__file__).resolve().parents[2]
MAX_REAL_DECODED_MEMBER = 256 * 1024 * 1024
EVIDENCE_FILES = {"review.json", "retrieval.json", "reviewer-evidence.bin", "owner-scope-evidence.bin",
                  "license-evidence.bin", "catalog-evidence.bin"}


def disjoint_paths(*paths):
    p = tuple(g1.absolute(value) for value in paths)
    for value in p:
        g1.check(not value.is_relative_to(REPO), "private evidence/input/output must be outside repository")
    for i, a in enumerate(p):
        for b in p[i+1:]:
            g1.check(not a.is_relative_to(b) and not b.is_relative_to(a), "private paths must be disjoint")
    return p


def git_identity():
    def run(*args):
        result = subprocess.run(["git", "-C", str(REPO), *args], check=False,
                                capture_output=True, text=True, timeout=30)
        g1.check(result.returncode == 0, "reviewed Git identity unavailable")
        return result.stdout.strip()
    g1.check(Path(run("rev-parse", "--show-toplevel")) == REPO,
             "not the reviewed repository root")
    commit, tree = run("rev-parse", "HEAD"), run("rev-parse", "HEAD^{tree}")
    g1.check(not run("status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"),
             "reviewed checkout must be clean")
    return commit, tree


def evidence_packet(directory, review_sha, retrieval_sha, *, expected_commit, expected_tree):
    # No real text artifact is opened until all pinned consent/review metadata
    # and underlying evidence bytes have been checked.
    directory = g1.absolute(directory)
    with g1.safe_directory(directory):
        g1.check(set(os.listdir(directory)) == EVIDENCE_FILES, "unexpected/missing private evidence inventory")
        review_data = g1.safe_read(directory/"review.json")
        retrieval_data = g1.safe_read(directory/"retrieval.json")
        review = g0.validate_review(review_data, review_sha, expected_commit=expected_commit, expected_tree=expected_tree)
        retrieved = g0.validate_retrieval(retrieval_data, retrieval_sha, review_data=review_data,
                                          review_sha=review_sha, expected_commit=expected_commit,
                                          expected_tree=expected_tree)
        for filename, expected in (("reviewer-evidence.bin", review["reviewer_evidence_sha256"]),
                                   ("owner-scope-evidence.bin", review["owner_scope_evidence_sha256"]),
                                   ("license-evidence.bin", retrieved["license_evidence_sha256"]),
                                   ("catalog-evidence.bin", retrieved["catalog_evidence_sha256"])):
            evidence = g1.safe_read(directory/filename)
            g1.check(bool(evidence) and hashlib.sha256(evidence).hexdigest() == expected,
                     "private evidence bytes do not match detached receipt")
    return review, retrieved


def member_refs(retrieval):
    return {role: {"path": g1.PUBLISHER_FILES[role], "bytes": m["compressed_bytes"],
                   "sha256": m["compressed_sha256"]} for role,m in retrieval["members"].items()}


def check_quarantine_inventory(root):
    with g1.safe_directory(root):
        g1.check(set(os.listdir(root)) == {"rus", "eng"}, "quarantine has unexpected root members")
        for lang in ("rus", "eng"):
            folder = root/lang
            expected = {Path(p).name for p in g1.PUBLISHER_FILES.values() if p.startswith(lang + "/")}
            with g1.safe_directory(folder):
                g1.check(set(os.listdir(folder)) == expected, "quarantine has unexpected language members")


def verify_decoded_member(root, ref, expected_size, expected_sha):
    """Bounded exact compressed and decompressed-byte verification on same descriptor."""
    g1.sha(expected_sha, "decoded SHA")
    g1.check(type(expected_size) is int and 0 < expected_size <= MAX_REAL_DECODED_MEMBER,
             "decoded byte budget not met")
    size, h = 0, hashlib.sha256()
    with g1.verified_input(root, ref) as stream:
        for part in g1._decoded_chunks(stream, True):
            size += len(part)
            g1.check(size <= expected_size, "decoded member exceeds exact declared bytes")
            h.update(part)
        g1.check(size == expected_size and h.hexdigest() == expected_sha, "decoded member hash/size mismatch")
    return size, h.hexdigest()


def prepare(quarantine, evidence, output, *, review_sha, retrieval_sha, expected_commit, expected_tree):
    root, evidence, out = disjoint_paths(quarantine, evidence, output)
    g1.check(git_identity() == (expected_commit, expected_tree), "execution not on reviewed clean Git identity")
    review, retrieval = evidence_packet(evidence, review_sha, retrieval_sha,
                                        expected_commit=expected_commit, expected_tree=expected_tree)
    refs = member_refs(retrieval)
    check_quarantine_inventory(root)
    with g1.safe_directory(out.parent):
        g1.check(not os.path.lexists(out), "output must be a new private directory")
        # All members validated before any text is emitted, including bases.
        for role, ref in refs.items():
            m = retrieval["members"][role]
            verify_decoded_member(root, ref, m["decompressed_bytes"], m["decompressed_sha256"])
        stage = Path(tempfile.mkdtemp(prefix="." + out.name + ".partial-", dir=out.parent))
        try:
            with g1.safe_directory(stage):
                db_path = stage/"join.sqlite"
                src = {"source_id":g0.SOURCE, "adapter":"tatoeba_publisher_real",
                       "revision":retrieval_sha, "snapshot":{"sha256":retrieval_sha},
                       "license":{"sha256":retrieval["license_evidence_sha256"]}, "artifacts":refs}
                db = sqlite3.connect(db_path)
                try:
                    db.execute("PRAGMA journal_mode=OFF")
                    db.execute("PRAGMA synchronous=OFF")
                    db.execute("CREATE TABLE seen(source TEXT, doc TEXT, lang TEXT, "
                               "PRIMARY KEY(source,doc,lang)) WITHOUT ROWID")
                    with (stage/"intake.jsonl").open("xb") as stream:
                        writer = g1.SourceWriter(src, stream, db)
                        g1.stream_publisher_members(root, src, writer)
                        g1.check(writer.accepted > 0, "no matched original records")
                        stream.flush(); os.fsync(stream.fileno())
                finally:
                    db.close()
                db_path.unlink()
                out_bytes, out_sha = g1.file_digest(stage/"intake.jsonl", g1.MAX_DECODED)
                # Bind final evidence to the exact admitted input bytes and keep
                # raw text/ID-level output private. No G2 authorization created.
                check_quarantine_inventory(root)
                evidence_packet(evidence, review_sha, retrieval_sha,
                                expected_commit=expected_commit, expected_tree=expected_tree)
                g1.check(git_identity() == (expected_commit, expected_tree), "reviewed Git identity changed")
                receipt = {"schema_version":1, "stage":"G1", "mode":MODE,
                           "status":"quarantined-heuristic-screen-only", "g0_revision":g0.G0_REVISION,
                           "review_sha256":review_sha, "retrieval_sha256":retrieval_sha,
                           "adapter_commit":expected_commit, "adapter_tree":expected_tree,
                           "intake_sha256":out_sha, "intake_bytes":out_bytes,
                           "input_records":writer.accepted+writer.rejected, "accepted_records":writer.accepted,
                           "rejected_records":writer.rejected, "sources":[writer.receipt()],
                           "authorized_experiment_scopes":review["scopes"],
                           "g2_allowed":False, "training_allowed":False, "distribution_allowed":False,
                           "production_replacement_allowed":False,
                           "sanitation":"marker pre-screen only; separate privacy/rights review still required"}
                g1._exclusive_file(stage/"intake_receipt.json", g1.canonical(receipt))
            g1.publish_output(stage, out)
            return receipt
        except BaseException:
            if stage.is_dir():
                try:
                    g1._cleanup_stage(stage)
                except (OSError, g1.IntakeError):
                    pass
            raise


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("quarantine", "evidence", "output", "review-sha", "retrieval-sha", "expected-commit", "expected-tree"):
        p.add_argument("--"+key, required=True)
    args = p.parse_args(argv)
    try:
        result = prepare(args.quarantine, args.evidence, args.output, review_sha=args.review_sha,
                         retrieval_sha=args.retrieval_sha, expected_commit=args.expected_commit,
                         expected_tree=args.expected_tree)
    except (g1.IntakeError, OSError, sqlite3.Error, UnicodeError, ValueError, subprocess.SubprocessError):
        # Do not log paths, text, member rows, IDs, exception details, raw evidence.
        print("Real G1 refused (identity, evidence, data, access or output)", file=sys.stderr)
        return 1
    print(g1.canonical({"status":result["status"], "accepted_records":result["accepted_records"],
                        "rejected_records":result["rejected_records"], "g2_allowed":False}).decode(),end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
