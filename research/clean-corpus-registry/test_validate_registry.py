#!/usr/bin/env python3
"""Only invented bytes: no trainer imports, external URLs, or real datasets."""
import copy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

from make_synthetic_fixture import build_fixture, json_bytes, npy
import validate_registry as v

HERE = Path(__file__).resolve().parent


class RegistryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "fixture"
        build_fixture(self.root)
        self.m = json.loads((self.root / "registry.json").read_text())

    def structure(self, m=None):
        return v.validate_structure(self.m if m is None else m, allow_synthetic=True)

    def verify(self):
        return v.verify_files(self.m, self.structure(), self.root)

    def reject_structure(self, pattern):
        with self.assertRaisesRegex(v.RegistryError, pattern):
            self.structure()

    def reject_files(self, pattern):
        with self.assertRaisesRegex(v.RegistryError, pattern):
            self.verify()

    def file(self, fid):
        return next(x for x in self.m["files"] if x["id"] == fid)

    def source(self, sid):
        return next(x for x in self.m["sources"] if x["id"] == sid)

    def shard(self, sid):
        return next(x for x in self.m["shards"] if x["id"] == sid)

    def stage(self, sid):
        return next(x for x in self.m["stages"] if x["id"] == sid)

    def path(self, fid):
        return self.root / self.file(fid)["path"]

    def rewrite(self, fid, value):
        data = value if isinstance(value, bytes) else json_bytes(value)
        self.path(fid).write_bytes(data)
        self.file(fid).update(bytes=len(data), sha256=hashlib.sha256(data).hexdigest())

    def load(self, fid):
        return json.loads(self.path(fid).read_text())

    def refresh_stage_reports(self):
        # Reflect the changed bytes in every observation; a semantic test must
        # not accidentally fail merely because an earlier independent hash gate
        # caught the mutation.
        for stage in self.m["stages"]:
            report = self.load(stage["observation_file"])
            report["inputs_sha256"] = [{"file": fid, "sha256": self.file(fid)["sha256"]}
                                        for fid in stage["inputs"]]
            report["outputs_sha256"] = [{"file": fid, "sha256": self.file(fid)["sha256"]}
                                         for fid in stage["outputs"]]
            report["selection_sha256"] = [{"file": use["selection_file"],
                                           "sha256": self.file(use["selection_file"])["sha256"]}
                                           for use in stage["uses"]]
            report["uses"], report["totals"] = stage["uses"], stage["totals"]
            report["run_context"] = {
                k: ({"file": value, "sha256": self.file(value)["sha256"]}
                    if k in v.CONTEXT_ROLES else value)
                for k, value in self.m["run_context"].items()
            }
            self.rewrite(stage["observation_file"], report)

    def mutate_m2(self, change):
        cache = self.load("cache-manifest")
        change(cache["manifest"])
        digest = hashlib.sha256(v.canonical(cache["manifest"])).hexdigest()
        cache["inputs_manifest_hash"] = digest
        vocab = self.load("cache-vocab")
        vocab["inputs_manifest_hash"] = digest
        vocab["protocol_version"] = cache["manifest"]["protocol_version"]
        self.rewrite("cache-manifest", cache)
        self.rewrite("cache-vocab", vocab)
        self.refresh_stage_reports()

    def change_npz(self, replacements):
        with zipfile.ZipFile(self.path("packed-cache")) as z:
            members = {name: z.read(name) for name in z.namelist()}
        members.update(replacements)
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as z:
            for name, value in members.items():
                z.writestr(name, value)
        self.rewrite("packed-cache", out.getvalue())
        self.refresh_stage_reports()

    def test_synthetic_snapshot_and_file_verification(self):
        self.assertEqual(self.m, json.loads((HERE / "example.synthetic.json").read_text()))
        self.assertEqual(len(self.m["files"]), 50)
        self.assertEqual(self.verify(), sum(x["bytes"] for x in self.m["files"]))

    def test_optional_standard_json_schema_example(self):
        if importlib.util.find_spec("jsonschema") is None:
            self.skipTest("optional jsonschema not installed; stdlib semantic validator still tested")
        import jsonschema
        schema = json.loads((HERE / "registry.schema.json").read_text())
        jsonschema.Draft202012Validator.check_schema(schema)
        jsonschema.Draft202012Validator(schema).validate(self.m)

    def test_synthetic_not_allowed_by_default(self):
        with self.assertRaisesRegex(v.RegistryError, "--allow-synthetic"):
            v.validate_structure(self.m)

    def test_synthetic_not_mixable_with_candidate(self):
        self.m["purpose"] = "release_candidate"
        self.reject_structure("must not be mixed")

    def test_cli_distinct_modes(self):
        path = self.root / "registry.json"
        def run(*args):
            return subprocess.run([sys.executable, "-B", str(HERE / "validate_registry.py"),
                                   str(path), *args], capture_output=True, text=True)
        a = run("--schema-only", "--allow-synthetic")
        self.assertEqual(a.returncode, 0, a.stderr)
        self.assertIn("SYNTHETIC-SCHEMA-ONLY", a.stdout)
        self.assertIn("file_bytes_not_checked", a.stdout)
        b = run("--verify-files", "--root", str(self.root), "--allow-synthetic")
        self.assertEqual(b.returncode, 0, b.stderr)
        self.assertIn("SYNTHETIC-FILES-VERIFIED", b.stdout)
        self.assertIn("NOT rights clearance", b.stdout)
        self.assertEqual(run("--schema-only").returncode, 1)
        self.assertEqual(run("--verify-files", "--allow-synthetic").returncode, 2)

    def test_reject_duplicate_json_keys(self):
        with self.assertRaisesRegex(v.RegistryError, "duplicate JSON key"):
            v.strict_json(b'{"a":1,"a":2}', "fixture")

    def test_unsupported_schema_and_bool_version(self):
        for version in (0, 2, True, "1"):
            with self.subTest(version=version):
                self.m["schema_version"] = version
                self.reject_structure("unsupported version")

    def test_missing_field_rejected(self):
        del self.source("ru-example")["license"]
        self.reject_structure("missing")

    def test_plan_not_actual_use(self):
        self.m["state"] = "planned"
        self.reject_structure("actual-use report")

    def test_invalid_timestamp_or_rights_decision_after_start(self):
        self.source("ru-example")["rights"]["decided_at"] = "2026-12-24T00:02:30Z"
        self.reject_structure("after actual run started")

    def test_active_unresolved_revision_rejected(self):
        src = self.source("ru-example")
        src["revision"], src["version"] = {"kind": "unresolved", "value": None}, None
        self.reject_structure("unresolved source revision")

    def test_content_addressed_revision_mismatch(self):
        self.source("ru-example")["revision"]["value"] = "a" * 64
        self.reject_structure("snapshot SHA-256")

    def test_unknown_license_in_composite_rejected(self):
        self.source("en-example")["license"]["expression"] = "MIT OR NOASSERTION"
        self.reject_structure("unresolved license")

    def test_unknown_license_version_rejected(self):
        self.source("en-example")["license"]["version"] = "unknown"
        self.reject_structure("unresolved license")

    def test_missing_primary_license_evidence_rejected(self):
        self.source("en-example")["license"]["primary_evidence"] = []
        self.reject_structure("unresolved license")

    def test_rejected_rights_cannot_appear_in_configured_input(self):
        self.shard("excluded")["neural_input"] = {
            "name": "excluded", "url": "https://example.invalid/rejected.parquet",
            "kind": "synthetic", "token_budget": 1, "repeat": 1}
        self.reject_structure("must not be configured")

    def test_mutable_configured_url_rejected(self):
        self.shard("ru-text")["neural_input"]["url"] = "https://example.invalid/main/file"
        self.reject_structure("mutable configured URL")

    def test_url_credentials_rejected(self):
        self.source("en-example")["primary_url"] = "https://example.invalid/a?access_token=SYNTHETIC"
        self.reject_structure("credential-like")

    def test_missing_training_scope_blocked(self):
        self.source("ru-example")["rights"]["scopes"]["model_training"] = "unresolved"
        self.reject_structure("scope model_training is unresolved")

    def test_transitive_weight_distribution_scope_blocked(self):
        self.source("ru-example")["rights"]["scopes"]["weights_distribution"] = "blocked"
        self.reject_structure("release output weights.*weights_distribution")

    def test_conditional_rights_cannot_pass(self):
        self.source("ru-example")["rights"]["scopes"]["text_use"] = "conditional"
        self.reject_structure("expected one of")

    def test_pending_obligations_blocked(self):
        rights = self.source("ru-example")["rights"]
        rights["obligations"] = ["SYNTHETIC missing attribution"]
        rights["obligations_status"] = "pending"
        self.reject_structure("obligations pending")

    def test_privacy_and_upstream_reviews_required(self):
        for key in ("privacy_review", "upstream_review"):
            with self.subTest(key=key):
                original = self.source("ru-example")["rights"][key]
                self.source("ru-example")["rights"][key] = "unresolved"
                self.reject_structure("review unresolved|rights unresolved")
                self.source("ru-example")["rights"][key] = original

    def test_duplicate_raw_hash_rejected(self):
        self.file("raw-ru-text")["sha256"] = self.file("raw-en-text")["sha256"]
        self.reject_structure("admitted shard SHA-256 values.*duplicates")

    def test_duplicate_file_id_rejected(self):
        self.m["files"].append(copy.deepcopy(self.m["files"][0]))
        self.reject_structure("duplicate id")

    def test_casefold_path_collision_rejected(self):
        self.file("raw-ru-text")["path"] = self.file("raw-en-text")["path"].upper()
        self.reject_structure("paths.*duplicates")

    def test_duplicate_source_member_rejected(self):
        self.shard("ru-morph")["member"] = self.shard("ru-text")["member"]
        self.reject_structure("source/member pairs.*duplicates")

    def test_excluded_shard_cannot_supply_bytes(self):
        self.shard("excluded")["file"] = "raw-ru-text"
        self.reject_structure("excluded shards must not supply")

    def test_excluded_shard_cannot_contribute(self):
        self.stage("dictionary")["uses"][0]["shard"] = "excluded"
        self.reject_structure("unknown or excluded shard")

    def test_unused_admitted_shard_rejected(self):
        record = copy.deepcopy(self.file("raw-ru-text"))
        record.update(id="extra-raw", path="raw/extra.txt", sha256="d"*64)
        self.m["files"].append(record)
        shard = copy.deepcopy(self.shard("ru-text"))
        shard.update(id="extra", member="different.txt", file="extra-raw", neural_input=None)
        self.m["shards"].append(shard)
        self.reject_structure("admitted shard has no recorded actual use")

    def test_missing_input_ref_rejected(self):
        self.stage("dictionary")["inputs"][0] = "missing-id"
        self.reject_structure("unknown file")

    def test_future_generated_input_cycle_rejected(self):
        self.stage("dictionary")["inputs"].append("weights")
        self.reject_structure("not produced earlier")

    def test_train_requires_frozen_cache(self):
        self.stage("train")["inputs"].remove("packed-cache")
        self.reject_structure("missing frozen cache")

    def test_missing_morphology_reference_rejected(self):
        stage = self.stage("ngram")
        stage["inputs"].remove("morphology")
        stage["inputs"].remove("raw-ru-morph")
        stage["uses"] = stage["uses"][:-1]
        stage["totals"] = v.aggregate(stage["uses"])
        self.reject_structure("missing morphology dependency")

    def test_token_count_language_sum_rejected(self):
        self.stage("tokenize")["uses"][0]["total_tokens"] += 1
        self.reject_structure("language token sum mismatch")

    def test_aggregate_count_mismatch_rejected(self):
        self.stage("tokenize")["totals"]["packed_token_ids"]["records_seen"] += 1
        self.reject_structure("aggregate counts")

    def test_estimated_counts_rejected(self):
        self.stage("tokenize")["uses"][0]["measurement"] = "estimated"
        self.reject_structure("estimated/planned")

    def test_zero_tokens_cannot_claim_contributing_records(self):
        u = self.stage("tokenize")["uses"][0]
        u["total_tokens"] = u["tokens_by_language"]["ru"] = 0
        u["status"] = "processed_zero"
        self.reject_structure("contributing records")

    def test_repeats_and_reference_units_not_combined(self):
        self.structure()
        t = self.stage("ngram")["totals"]
        self.assertEqual(t["ngram_valid_tokens"]["total_tokens"], 8)
        self.assertEqual(t["ngram_valid_tokens"]["records_seen"], 3)
        self.assertEqual(t["ngram_valid_tokens"]["unique_records_seen"], 2)
        self.assertEqual(t["reference_lookups"]["total_tokens"], 2)

    def test_pilot_cannot_release_artifacts(self):
        for f in self.m["files"]:
            f["classification"] = ("approved_nonpersonal" if f["role"] == "shard" or
                                       f["role"] in v.GENERATED else "public_evidence")
        self.m["purpose"] = "pilot"
        for source in self.m["sources"]:
            if source["primary_url"]:
                source["primary_url"] = "https://www.example.edu/source"
            for evidence in source["license"]["primary_evidence"]:
                evidence["url"] = "https://www.example.edu/license"
        for shard in self.m["shards"]:
            if shard["neural_input"]:
                shard["neural_input"]["url"] = "https://www.example.edu/version/file"
        self.reject_structure("pilot cannot declare release distribution")

    def test_unsafe_paths_rejected(self):
        for path in ("../outside", "/absolute", "raw/../file", "raw\\file",
                     "C:/file", "raw/CON.txt", "raw/file. ", "raw//file"):
            with self.subTest(path=path):
                self.file("raw-ru-text")["path"] = path
                self.reject_structure("unsafe|reserved Windows|trimmed string")

    def test_schema_mode_does_not_read_absent_file(self):
        self.path("raw-ru-text").unlink()
        self.structure()
        self.reject_files("cannot securely open/read")

    def test_tampered_shard_rejected_even_same_size(self):
        p = self.path("raw-ru-text")
        data = p.read_bytes()
        p.write_bytes(bytes([data[0] ^ 1]) + data[1:])
        self.reject_files("SHA-256 mismatch")

    def test_symlink_file_rejected_even_if_bytes_match(self):
        p = self.path("raw-ru-text")
        outside = Path(self.temp.name) / "outside.txt"
        outside.write_bytes(p.read_bytes())
        p.unlink()
        try:
            p.symlink_to(outside)
        except (OSError, NotImplementedError):
            self.skipTest("symlink not available")
        self.reject_files("symlink|securely open/read|symbolic")

    def test_symlink_directory_rejected(self):
        raw = self.root / "raw"
        outside = Path(self.temp.name) / "outside-raw"
        raw.rename(outside)
        try:
            raw.symlink_to(outside, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("directory symlink not available")
        self.reject_files("symlink|securely open/read|symbolic")

    def test_hardlink_rejected(self):
        try:
            os.link(self.path("raw-ru-text"), Path(self.temp.name) / "outside.txt")
        except (OSError, NotImplementedError):
            self.skipTest("hard links not available")
        self.reject_files("hard-linked")

    @unittest.skipUnless(hasattr(os, "mkfifo"), "FIFO unavailable")
    def test_fifo_rejected_without_blocking(self):
        p = self.path("raw-ru-text")
        p.unlink()
        os.mkfifo(p)
        self.reject_files("not a regular file")

    def test_rehashed_wrong_decision_evidence_rejected(self):
        meta = self.load("ru-example-decision")
        meta["primary_evidence"][0]["sha256"] = "c" * 64
        self.rewrite("ru-example-decision", meta)
        self.reject_files("does not bind source revision")

    def test_rehashed_wrong_stage_observation_rejected(self):
        meta = self.load("tokenize-report")
        meta["run_id"] = "different-run"
        self.rewrite("tokenize-report", meta)
        self.reject_files("observation sidecar disagrees")

    def test_rehashed_wrong_selection_evidence_rejected(self):
        sf = self.stage("tokenize")["uses"][0]["selection_file"]
        meta = self.load(sf)
        meta["raw_sha256"] = "c" * 64
        self.rewrite(sf, meta)
        self.refresh_stage_reports()
        self.reject_files("selection evidence disagrees")

    def test_closed_release_test_flag_rejected(self):
        fid = self.m["run_context"]["decontamination_file"]
        meta = self.load(fid)
        meta["closed_release_test_accessed"] = True
        self.rewrite(fid, meta)
        self.refresh_stage_reports()
        self.reject_files("closed release test accessed")

    def test_packed_token_totals_even_if_manifest_and_stage_report_agree(self):
        stage = self.stage("tokenize")
        stage["uses"][0]["total_tokens"] += 1
        stage["uses"][0]["tokens_by_language"]["ru"] += 1
        stage["totals"] = v.aggregate(stage["uses"])
        self.refresh_stage_reports()
        self.reject_files("actual npz numeric metadata differs")

    def test_packed_document_language_counts_recomputed(self):
        self.change_npz({"doc_langs.npy": npy("|u1", [1, 0], "2B")})
        self.reject_files("numeric metadata differs from tokens_by_language")

    def test_malformed_packed_offsets_rejected(self):
        self.change_npz({"doc_starts.npy": npy("<i8", [0, 8, 7], "<3q")})
        self.reject_files("nonmonotone doc offset")

    def test_out_of_vocab_packed_id_rejected(self):
        self.change_npz({"tokens.npy": npy("<u2", [2, 5, 6, 65535, 2, 7, 8], "<7H")})
        self.reject_files("token ID outside vocabulary")

    def test_vocab_count_histogram_mismatch_rejected(self):
        meta = self.load("cache-vocab")
        meta["counts"][2] = 900
        self.rewrite("cache-vocab", meta)
        self.refresh_stage_reports()
        self.reject_files("counts differ from actual packed token histogram")

    def test_vocab_order_bound_to_exact_file(self):
        self.rewrite("vocab-order", b"wrong order\n")
        self.refresh_stage_reports()
        self.reject_files("vocab order bytes/hash mismatch")

    def test_legacy_m2_missing_ngram_input_rejected(self):
        self.mutate_m2(lambda m: m.pop("ngram_priority_input"))
        self.reject_files("ngram_priority_input")

    def test_m2_selected_ngram_hash_mismatch(self):
        self.mutate_m2(lambda m: m["ngram_priority_input"].update(sha256="c"*64))
        self.reject_files("mismatched effective N-gram input")

    def test_m2_configured_corpus_mismatch(self):
        self.mutate_m2(lambda m: m["corpus_sources"][0].update(url="https://example.invalid/different"))
        self.reject_files("configured corpus_sources differ")

    def test_unknown_m2_protocol_rejected(self):
        self.mutate_m2(lambda m: m.update(protocol_version=999))
        self.reject_files("unknown trainer cache protocol")

    def test_m2_token_budget_mismatch(self):
        usage = self.stage("vocab-scan")["uses"][0]
        usage["token_budget"] += 1
        sf = usage["selection_file"]
        data = self.load(sf)
        data["token_budget"] = usage["token_budget"]
        self.rewrite(sf, data)
        self.refresh_stage_reports()
        self.reject_files("token budget disagrees")

    def test_checkpoint_cache_hash_mismatch_rejected(self):
        meta = self.load("checkpoint-manifest")
        meta["cache_sha256"]["packed_cache"] = "b" * 64
        self.rewrite("checkpoint-manifest", meta)
        self.refresh_stage_reports()
        self.reject_files("checkpoint evidence not bound")

    def test_export_hash_mismatch_rejected(self):
        meta = self.load("export-manifest")
        meta["gz_sha256"] = "b" * 64
        self.rewrite("export-manifest", meta)
        self.refresh_stage_reports()
        self.reject_files("export manifest disagrees")


if __name__ == "__main__":
    unittest.main(verbosity=2)
