"""Synthetic integration and negative tests for the post-G2 VO adapter.

All fixtures here are invented test rows in temporary directories.  Synthetic
integration outputs are explicitly marked synthetic-integration-not-real.  No
real corpus, legacy artifact, DEV file or production baseline is read.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import unittest
from unittest import mock

import intake as i
import ngrams as g3
import post_g2_vo as post
import vo_adapter as vo

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
SID = "synthetic-post-g2-fixture"
REV = g3.sha(b"synthetic-revision")
REAL_SID = "opus-unpc-v1.0-en-ru-raw-xces"


def doc(index, runs, *, source_id=SID, revision=REV, split="train"):
    return dict(
        source_id=source_id, revision=revision, doc_id=str(index),
        declared_family_id=str(index),
        family_id=g3.sha(str(index).encode()),
        lang="ru", source_sha256=g3.sha(b"synthetic-source"),
        tokens=[w for run in runs for w in run], token_runs=runs, split=split,
    )


def _counts(rows):
    import collections
    c = collections.Counter(g3.word_lang(w) for row in rows for w in row["tokens"])
    return {
        "records": len(rows),
        "groups": len({r["family_id"] for r in rows}),
        "lexical_tokens": {"ru": c["ru"], "en": c["en"], "total": c["ru"] + c["en"]},
    }


def _rows(source_id=SID, revision=REV):
    rows, next_id = [], 0

    def add(runs, count, *, split="train"):
        nonlocal next_id
        for _ in range(count):
            rows.append(doc(next_id, runs, source_id=source_id, revision=revision,
                            split=split))
            next_id += 1

    # Same positive Verb->Object fixture as the pinned G3 adapter tests.
    add([["отправить", "письмо", "сегодня"]], 12)
    add([["отправить", "новое", "письмо", "сегодня"]], 12)
    add([["проверить", "файл", "сегодня"]], 20)
    add([["создать", "задачу", "сегодня"]], 20)
    add([["открыть", "отчет", "сегодня"]], 20)
    train = list(rows)
    # Validation deliberately contains strong VO-like pairs; counts must ignore it.
    rows, next_id = [], 0
    add([["отправить", "письмо", "сегодня"]], 25, split="validation")
    add([["проверить", "файл", "сегодня"]], 10, split="validation")
    validation = list(rows)
    return train, validation


def _default_config(**overrides):
    cfg = {
        "seed": 202601,
        "validation_percent": 25,
        "posting_limit": 4096,
        "max_db_bytes": 512 * 1024**2,
        "min_lang_tokens_per_split": 1,
        "blocked_5grams": [],
        "max_train_lexical_tokens_per_language": 1000,
        "blocked_dev_exact_sha256": [],
    }
    cfg.update(overrides)
    return cfg


def make_fixture(root, *, mode="synthetic", admission_kind="synthetic-integration",
                 source_id=SID, revision=REV, config=None, source_ids=None,
                 domain_spend=None, train_rows=None, val_rows=None):
    root.mkdir(parents=True, exist_ok=True)
    train, validation = _rows(source_id, revision)
    if train_rows is not None:
        train = train_rows
    if val_rows is not None:
        validation = val_rows
    train_data = b"".join(g3.canonical_json(row) for row in train)
    val_data = b"".join(g3.canonical_json(row) for row in validation)
    (root / "train.jsonl").write_bytes(train_data)
    (root / "validation.jsonl").write_bytes(val_data)
    train_counts, val_counts = _counts(train), _counts(validation)
    cfg = config or _default_config()
    if mode == "real-unpc-large-pilot":
        cfg = dict(cfg)
        cfg.setdefault("domain_caps", {"formal": 500000})
        cfg.setdefault("source_domains", {source_id: "formal"})
    sources = [{
        "source_id": source_id, "revision": revision,
        "train": train_counts, "validation": val_counts,
    }]
    if source_ids:
        sources = [{"source_id": sid, "revision": g3.sha(sid.encode()),
                    "train": train_counts if i == 0 else _counts([]),
                    "validation": val_counts if i == 0 else _counts([])}
                   for i, sid in enumerate(source_ids)]
    receipt = {
        "schema_version": 1, "stage": "G2", "mode": mode,
        "intake_sha256": g3.sha(b"intake"),
        "intake_receipt_sha256": g3.sha(b"intake-receipt"),
        "manifest_sha256": g3.sha(b"manifest"),
        "scope_sha256": g3.sha(b"g2-scope"),
        "pilot_admission_sha256": g3.sha(b"pilot-admission"),
        "train_sha256": g3.sha(train_data), "train_bytes": len(train_data),
        "validation_sha256": g3.sha(val_data), "validation_bytes": len(val_data),
        "counts": {"train": train_counts, "validation": val_counts},
        "sources": sources, "config": cfg,
        "policy": {"version": "fixture-v1", "boundary": "token_runs_preserve_gap",
                   "real_product_decontamination": False},
    }
    if domain_spend is not None:
        receipt["domain_train_lexical_tokens"] = domain_spend
    elif mode == "real-unpc-large-pilot":
        receipt["domain_train_lexical_tokens"] = {
            "formal": dict(train_counts["lexical_tokens"])}
    raw = g3.canonical_json(receipt)
    (root / "process_receipt.json").write_bytes(raw)
    return receipt, raw


def make_scope(root, receipt, raw, *, admission_kind="synthetic-integration",
               mode=None, dependency=None, decision=None, overrides=None):
    dependency = dependency or vo.verify_dependency()
    root.mkdir(parents=True, exist_ok=True)
    if decision is None:
        decision = (post.SYNTHETIC_SCOPE_DECISION
                    if admission_kind == "synthetic-integration"
                    else post.REAL_SCOPE_DECISION)
    scope = {
        "schema_version": 1,
        "decision": decision,
        "admission_kind": admission_kind,
        "mode": mode if mode is not None else receipt["mode"],
        "g2_receipt_sha256": g3.sha(raw),
        "g2_receipt_bytes": len(raw),
        "train_sha256": receipt["train_sha256"],
        "train_bytes": receipt["train_bytes"],
        "validation_sha256": receipt["validation_sha256"],
        "validation_bytes": receipt["validation_bytes"],
        "manifest_sha256": receipt["manifest_sha256"],
        "g2_scope_sha256": receipt["scope_sha256"],
        "pilot_admission_sha256": receipt["pilot_admission_sha256"],
        "intake_sha256": receipt["intake_sha256"],
        "sources_sha256": g3.sha(g3.canonical_json(receipt["sources"])),
        "config_sha256": g3.sha(g3.canonical_json(receipt["config"])),
        "source_ids": sorted({x["source_id"] for x in receipt["sources"]}),
        "pos_dependency": post._dependency_scope_view(dependency),
        "allowed_scope": list(post.ALLOWED_SCOPE),
        "denied_scope": list(post.DENIED_SCOPE),
        "approved_at_utc": "2026-12-24T00:00:00Z",
    }
    if overrides:
        scope.update(overrides)
    raw_scope = g3.canonical_json(scope)
    path = root / "owner-scope.json"
    path.write_bytes(raw_scope)
    return path, g3.sha(raw_scope)


MIXED_OASST2_REV = "179dd21fc55192153d94adb0e0ce8f69e222bf75"
MIXED_SHARED_FAMILY = "mixed-shared-global-family-1"

def make_mixed_fixture(root, *, real_source_names=False, receipt_override=None,
                       source_override=None):
    root.mkdir(parents=True, exist_ok=True)
    sid_a = "oasst2-clean-corpus" if real_source_names else "synthetic-oasst2"
    sid_b = "unpc-clean-corpus" if real_source_names else "synthetic-unpc"
    rev_a, rev_b = MIXED_OASST2_REV, g3.sha(b"mixed-unpc-revision")
    art_a, art_b = g3.sha(b"oasst2-artifact"), g3.sha(b"unpc-artifact")
    adm_a, adm_b = g3.sha(b"oasst2-admission"), g3.sha(b"unpc-admission")
    lic_a, lic_b = g3.sha(b"oasst2-license"), g3.sha(b"unpc-license")
    meta = {
        sid_a: dict(revision=rev_a, source_family="oasst2", artifact=art_a,
                    admission=adm_a, license=lic_a),
        sid_b: dict(revision=rev_b, source_family="unpc", artifact=art_b,
                    admission=adm_b, license=lic_b),
    }
    base_train, base_val = _rows()

    def convert(rows, split):
        result = []
        for i, source_row in enumerate(rows):
            sid = sid_a if i % 2 == 0 else sid_b
            info = meta[sid]
            family = source_row["family_id"]
            declared = source_row["declared_family_id"]
            if split == "train" and i in (0, 1):
                family = MIXED_SHARED_FAMILY
                declared = MIXED_SHARED_FAMILY
            result.append({
                "source_id": sid, "revision": info["revision"],
                "doc_id": f"{split}-doc-{i:05d}",
                "declared_family_id": declared, "family_id": family,
                "lang": "ru", "source_sha256": info["artifact"],
                "tokens": source_row["tokens"], "token_runs": source_row["token_runs"],
                "split": split,
            })
        return result

    train, validation = convert(base_train, "train"), convert(base_val, "validation")
    train_data = b"".join(g3.canonical_json(row) for row in train)
    val_data = b"".join(g3.canonical_json(row) for row in validation)
    (root / "train.jsonl").write_bytes(train_data)
    (root / "validation.jsonl").write_bytes(val_data)
    counts = {"train": _counts(train), "validation": _counts(validation)}
    sources = []
    for sid in (sid_a, sid_b):
        info = meta[sid]
        trows = [r for r in train if r["source_id"] == sid]
        vrows = [r for r in validation if r["source_id"] == sid]
        entry = {
            "source_id": sid, "revision": info["revision"],
            "source_family": info["source_family"],
            "admission_receipt_sha256": info["admission"],
            "license_evidence_sha256": info["license"],
            "artifact_sha256": [info["artifact"]],
            "train": _counts(trows), "validation": _counts(vrows),
        }
        if source_override:
            entry = source_override(sid, entry)
        sources.append(entry)
    receipt = {
        "schema_version": 1, "stage": "G2",
        "mode": post.MIXED_MODE,
        "manifest_sha256": g3.sha(b"mixed-manifest"),
        "scope_sha256": g3.sha(b"mixed-g2-scope"),
        "admission_receipt_sha256": g3.sha(b"mixed-g2-admission"),
        "train_sha256": g3.sha(train_data), "train_bytes": len(train_data),
        "validation_sha256": g3.sha(val_data), "validation_bytes": len(val_data),
        "counts": counts, "sources": sources,
        "config": {"train_cap_per_language": {"ru": None, "en": None},
                   "validation_percent": 25, "seed": 202601},
        "policy": dict(post.MIXED_POLICY),
        "dedup_work": {"exact_duplicate_rows": 0, "near_union_edges": 0},
    }
    if receipt_override:
        receipt = receipt_override(receipt)
    raw = g3.canonical_json(receipt)
    (root / "process_receipt.json").write_bytes(raw)
    return receipt, raw


def make_mixed_scope(root, receipt, raw, *, admission_kind="synthetic-integration",
                     decision=None, overrides=None):
    dependency = vo.verify_dependency()
    if decision is None:
        decision = (post.SYNTHETIC_SCOPE_DECISION
                    if admission_kind == "synthetic-integration"
                    else post.MIXED_SCOPE_DECISION)
    scope = {
        "schema_version": 1, "decision": decision,
        "admission_kind": admission_kind, "mode": receipt["mode"],
        "policy_version": "t9-mixed-g2-v1",
        "g2_receipt_sha256": g3.sha(raw), "g2_receipt_bytes": len(raw),
        "train_sha256": receipt["train_sha256"], "train_bytes": receipt["train_bytes"],
        "validation_sha256": receipt["validation_sha256"],
        "validation_bytes": receipt["validation_bytes"],
        "manifest_sha256": receipt["manifest_sha256"],
        "g2_scope_sha256": receipt["scope_sha256"],
        "admission_receipt_sha256": receipt["admission_receipt_sha256"],
        "sources_sha256": g3.sha(g3.canonical_json(receipt["sources"])),
        "config_sha256": g3.sha(g3.canonical_json(receipt["config"])),
        "source_ids": sorted({x["source_id"] for x in receipt["sources"]}),
        "source_families": sorted({x["source_family"] for x in receipt["sources"]}),
        "pos_dependency": post._dependency_scope_view(dependency),
        "allowed_scope": list(post.ALLOWED_SCOPE),
        "denied_scope": list(post.DENIED_SCOPE),
        "approved_at_utc": "2026-12-24T00:00:00Z",
    }
    if overrides:
        scope.update(overrides)
    raw_scope = g3.canonical_json(scope)
    root.mkdir(parents=True, exist_ok=True)
    path = root / "mixed-owner-scope.json"
    path.write_bytes(raw_scope)
    return path, g3.sha(raw_scope)


def _raw_bi_tri_sections(raw):
    magic, version, flags, ru, en, wb, wp, bk, be, tk, te, vk, ve, logf, res = \
        struct.unpack_from("<4sHH10ifI", raw, 0)
    unit = 2 if flags == 0 else 4

    def pad4(n):
        return (n + 3) & ~3

    offset = 56 + wp
    bi_len = pad4(bk * unit) + pad4(bk) + pad4(be * unit) + pad4(be)
    tri_len = (pad4(tk * unit) + pad4(tk * unit) + pad4(tk) +
               pad4(te * unit) + pad4(te))
    return raw[56:offset], raw[offset:offset + bi_len], \
        raw[offset + bi_len:offset + bi_len + tri_len]


def _node_vo(path, verb="отправить"):
    verb_js = json.dumps(verb)
    js = (
        "const fs=require('fs'),z=require('zlib'),e=require('./engine.js');"
        "const p=e.parseCorpusNgramsBuffer(z.gunzipSync(fs.readFileSync(process.argv[1])));"
        "if(!p)process.exit(3);"
        "const out=[];e.forEachCorpusVerbObject(p," + verb_js + "," + verb_js +
        ",true,new Set(['ru']),(w,s,lang,q)=>out.push([w,Number(s),lang,q]));"
        "console.log(JSON.stringify({version:p.version,words:p.words.length,"
        "bi:p.biEntryCount,tri:p.triEntryCount,vo:p.voEntryCount,objs:out}));"
    )
    run = subprocess.run(["node", "-e", js, str(path)], cwd=REPO,
                         capture_output=True, text=True, encoding="utf-8",
                         timeout=30)
    if run.returncode != 0:
        raise AssertionError("JS parser failed: " + run.stderr)
    return json.loads(run.stdout)


class PostG2Adapter(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.dependency = vo.verify_dependency()
        except vo.AdapterError as exc:
            raise unittest.SkipTest(f"pinned morphology dependency unavailable: {exc}")

    def test_synthetic_integration_profiles_js_parser_and_replay(self):
        with tempfile.TemporaryDirectory(prefix="t9-post-g2-") as td:
            root = Path(td)
            fixture = root / "g2"
            receipt, raw = make_fixture(fixture)
            scope_path, scope_pin = make_scope(root, receipt, raw)
            out1 = root / "out1"
            with mock.patch("sys.stdout"):
                code = post.main([
                    "run", "--g2", str(fixture), "--owner-scope", str(scope_path),
                    "--owner-scope-sha256", scope_pin, "--output", str(out1),
                    "--synthetic-integration",
                ])
            self.assertEqual(code, 0)
            first = json.loads((out1 / "post_g2_receipt.json").read_bytes())
            self.assertEqual(first["status"], "complete")
            self.assertEqual(first["mode"], "synthetic")
            self.assertEqual(first["admission_kind"], "synthetic-integration")
            self.assertFalse(first["real_admission"])
            self.assertTrue(first["synthetic_integration"])
            self.assertFalse(first["production_replacement_allowed"])
            self.assertFalse(first["training_allowed"])
            self.assertEqual(first["g2"]["receipt_sha256"], g3.sha(raw))
            self.assertEqual(first["owner_scope"]["sha256"], scope_pin)
            self.assertEqual(first["dependency"]["version"], "2.4.417150.4580142")
            self.assertEqual((out1 / "post_g2_receipt.json").read_bytes(),
                             g3.canonical_json(first))

            expected_top = {"post_g2_receipt.json", "without_vo", "with_vo"}
            self.assertEqual({p.name for p in out1.iterdir()}, expected_top)
            for profile in ("without_vo", "with_vo"):
                names = {p.name for p in (out1 / profile).iterdir()}
                self.assertEqual(names, set(post.ARTIFACTS) |
                                 {"ngrams.bin.gz", "ngram_receipt.json"})

            base = json.loads((out1 / "without_vo" / "ngram_receipt.json").read_bytes())
            with_vo = json.loads((out1 / "with_vo" / "ngram_receipt.json").read_bytes())
            self.assertEqual(base["status"], "complete")
            self.assertFalse(base["vo_gate"]["enabled"])
            self.assertEqual(base["vo_gate"]["entries"], 0)
            self.assertEqual(base["t9ng"]["vo_keys"], 0)
            self.assertEqual(base["t9ng"]["vo_entries"], 0)
            self.assertEqual(with_vo["status"], "complete")
            self.assertTrue(with_vo["vo_gate"]["enabled"])
            self.assertEqual(with_vo["vo_gate"]["entries"], 4)
            self.assertEqual(with_vo["vo_gate"]["languages"]["ru"]["observations"], 84)
            self.assertEqual(with_vo["vo_gate"]["languages"]["ru"]["weighted_units"], 17640)
            self.assertEqual(with_vo["vo_gate"]["languages"]["en"]["selected_entries"], 0)
            self.assertEqual(with_vo["counts"]["vo"]["ru"]["observations"], 84)
            self.assertEqual(with_vo["counts"]["vo"]["ru"]["weighted_units"], 17640)
            self.assertEqual(with_vo["t9ng"]["vo_keys"], 4)
            self.assertEqual(with_vo["t9ng"]["vo_entries"], 4)
            self.assertFalse(with_vo["post_g2_vo"]["real_admission"])
            self.assertFalse(with_vo["post_g2_vo"]["old_vo_used"])
            self.assertFalse(with_vo["post_g2_vo"]["legacy_assets_used"])
            self.assertTrue(with_vo["post_g2_vo"]["validation_parsed_for_vo"] is False)
            self.assertEqual(first["old_vo_policy"]["old_vo_refused"], True)
            self.assertEqual(first["old_vo_policy"]["base_g3_vo_entries"], 0)
            self.assertEqual(first["old_vo_policy"]["with_vo_entries"], 4)
            for name in post.ARTIFACTS:
                self.assertEqual(first["shared_clean_artifacts"][name]["equal"], True)
                self.assertEqual(
                    base["artifacts"][name], with_vo["artifacts"][name])

            base_raw = gzip.decompress((out1 / "without_vo" / "ngrams.bin.gz").read_bytes())
            with_raw = gzip.decompress((out1 / "with_vo" / "ngrams.bin.gz").read_bytes())
            base_parsed = g3.decode_t9ng(base_raw)
            with_parsed = g3.decode_t9ng(with_raw)
            self.assertEqual(base_parsed["vo_rows"], [])
            self.assertEqual(with_parsed["meta"]["vo_keys"], 4)
            self.assertEqual(with_parsed["meta"]["vo_entries"], 4)
            vo_map = {key[0]: entries for key, entries in with_parsed["vo_rows"]}
            self.assertIn("отправить", vo_map)
            self.assertEqual([w for w, _ in vo_map["отправить"]], ["письмо"])
            self.assertTrue(all(g3.word_lang(key[0]) == "ru"
                                for key, _ in with_parsed["vo_rows"]))
            # Validation contains strong pairs; the exact train counts above prove
            # validation bytes were never used for VO counts.
            self.assertEqual(with_parsed["meta"]["vo_entries"], 4)

            if not shutil.which("node"):
                self.skipTest("Node unavailable")
            verb_js = json.dumps("отправить")
            js = (
                "const fs=require('fs'),z=require('zlib'),e=require('./engine.js');"
                "const p=e.parseCorpusNgramsBuffer(z.gunzipSync(fs.readFileSync(process.argv[1])));"
                "if(!p)process.exit(3);"
                "const out=[];e.forEachCorpusVerbObject(p," + verb_js + "," + verb_js +
                ",true,new Set(['ru']),(w,s,lang,q)=>out.push([w,Number(s),lang,q]));"
                "console.log(JSON.stringify({version:p.version,words:p.words.length,"
                "bi:p.biEntryCount,tri:p.triEntryCount,vo:p.voEntryCount,objs:out}));"
            )
            for profile, parsed in (("without_vo", base_parsed), ("with_vo", with_parsed)):
                run = subprocess.run(
                    ["node", "-e", js, str(out1 / profile / "ngrams.bin.gz")],
                    cwd=REPO, capture_output=True, text=True, encoding="utf-8",
                    timeout=30)
                self.assertEqual(run.returncode, 0, run.stderr)
                result = json.loads(run.stdout)
                self.assertEqual(result["version"], 2)
                self.assertEqual(result["words"], len(parsed["words"]))
                self.assertEqual(result["bi"], parsed["meta"]["bi_entries"])
                self.assertEqual(result["tri"], parsed["meta"]["tri_entries"])
                self.assertEqual(result["vo"], parsed["meta"]["vo_entries"])
                if profile == "without_vo":
                    self.assertEqual(result["objs"], [])
                else:
                    self.assertEqual(len(result["objs"]), 1)
                    self.assertEqual(result["objs"][0][0], "письмо")
                    self.assertEqual(result["objs"][0][2], "ru")
                    self.assertEqual(result["objs"][0][3], vo_map["отправить"][0][1])

            out2 = root / "out2"
            second = post.run(fixture, scope_path, scope_pin, out2,
                              synthetic_integration=True)
            self.assertEqual(first, second)
            self.assertEqual((out1 / "post_g2_receipt.json").read_bytes(),
                             (out2 / "post_g2_receipt.json").read_bytes())
            self.assertEqual(first["outputs"], second["outputs"])

    def test_rejections_scope_integrity_morphology_and_old_vo(self):
        with tempfile.TemporaryDirectory(prefix="t9-post-g2-neg-") as td:
            root = Path(td)
            fixture = root / "g2"
            receipt, raw = make_fixture(fixture)
            scope_path, scope_pin = make_scope(root, receipt, raw)

            # Synthetic G2 cannot run through the real admission path.
            with self.assertRaises(post.PostG2Error):
                post.run(fixture, scope_path, scope_pin, root / "no-flag")
            self.assertFalse((root / "no-flag").exists())
            # Unknown explicit mode is refused.
            with self.assertRaises(post.PostG2Error):
                post._identity("real", "real-made-up-mode")
            with self.assertRaises(post.PostG2Error):
                post._identity("real", "synthetic")
            # Wrong external scope pin.
            with self.assertRaises((post.PostG2Error, g3.GateError)):
                post.run(fixture, scope_path, "0" * 64, root / "bad-pin",
                         synthetic_integration=True)
            self.assertFalse((root / "bad-pin").exists())
            # Scope inside the G2 directory is not separate.
            inside = fixture / "owner-scope.json"
            inside.write_bytes(scope_path.read_bytes())
            with self.assertRaises(post.PostG2Error):
                post.run(fixture, inside, scope_pin, root / "inside-scope",
                         synthetic_integration=True)
            self.assertFalse((root / "inside-scope").exists())
            inside.unlink()

            # Scope claiming real for synthetic receipt/mode is rejected.
            bad_path, bad_pin = make_scope(
                root / "badscope", receipt, raw, admission_kind="real",
                mode="real-unpc-large-pilot")
            with self.assertRaises(post.PostG2Error):
                post.run(fixture, bad_path, bad_pin, root / "fake-real",
                         synthetic_integration=True)
            self.assertFalse((root / "fake-real").exists())

            # Tampered train bytes (hash mismatch against receipt/scope).
            tampered = root / "tampered-train"
            shutil.copytree(fixture, tampered)
            with (tampered / "train.jsonl").open("ab") as fh:
                fh.write(b" ")
            with self.assertRaises((post.PostG2Error, g3.GateError, i.IntakeError)):
                post.run(tampered, scope_path, scope_pin, root / "tampered-train-out",
                         synthetic_integration=True)
            self.assertFalse((root / "tampered-train-out").exists())

            # Tampered validation bytes are also rejected by exact SHA (without parsing).
            tampered_v = root / "tampered-val"
            shutil.copytree(fixture, tampered_v)
            with (tampered_v / "validation.jsonl").open("ab") as fh:
                fh.write(b" ")
            with self.assertRaises((post.PostG2Error, g3.GateError, i.IntakeError)):
                post.run(tampered_v, scope_path, scope_pin, root / "tampered-val-out",
                         synthetic_integration=True)
            self.assertFalse((root / "tampered-val-out").exists())

            # Non-canonical receipt is refused.
            noncanonical = root / "noncanonical"
            shutil.copytree(fixture, noncanonical)
            obj = json.loads((noncanonical / "process_receipt.json").read_bytes())
            (noncanonical / "process_receipt.json").write_text(
                json.dumps(obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            with self.assertRaises((post.PostG2Error, g3.GateError)):
                post.run(noncanonical, scope_path, scope_pin, root / "noncanonical-out",
                         synthetic_integration=True)
            self.assertFalse((root / "noncanonical-out").exists())

            # Old morphology/version in scope is refused.
            old_dep = post._dependency_scope_view(self.dependency)
            old_dep["version"] = "2.4.1"
            old_scope_root = root / "old-dep"
            old_scope_root.mkdir()
            _, old_pin = make_scope(old_scope_root, receipt, raw, overrides={
                "pos_dependency": old_dep})
            with self.assertRaises(post.PostG2Error):
                post.run(fixture, old_scope_root / "owner-scope.json", old_pin,
                         root / "old-dep-out", synthetic_integration=True)
            self.assertFalse((root / "old-dep-out").exists())

            # Dependency probe failure is fail-closed.
            with mock.patch.object(vo, "verify_dependency",
                                   side_effect=vo.AdapterError("pin mismatch")):
                with self.assertRaises(vo.AdapterError):
                    post.run(fixture, scope_path, scope_pin, root / "dep-fail",
                             synthetic_integration=True)
                self.assertFalse((root / "dep-fail").exists())

            # Scope source/config digests are checked explicitly.
            for field in ("sources_sha256", "config_sha256"):
                baddir = root / ("bad-" + field)
                baddir.mkdir()
                bad_scope_path, bad_scope_pin = make_scope(
                    baddir, receipt, raw, overrides={field: "1" * 64})
                with self.assertRaises(post.PostG2Error):
                    post.run(fixture, bad_scope_path, bad_scope_pin,
                             root / ("out-" + field), synthetic_integration=True)

            # Source names for synthetic integration must remain synthetic.
            bad_src = root / "bad-source"
            train, val = _rows("real-looking-source", REV)
            bad_receipt, bad_raw = make_fixture(
                bad_src, source_id="real-looking-source", train_rows=train, val_rows=val)
            bad_scope_dir = root / "bad-source-scope"
            bad_scope_dir.mkdir()
            _, bad_source_pin = make_scope(bad_scope_dir, bad_receipt, bad_raw)
            with self.assertRaises(post.PostG2Error):
                post.run(bad_src, bad_scope_dir / "owner-scope.json", bad_source_pin,
                         root / "bad-source-out", synthetic_integration=True)

            # Train count above config cap is refused.
            low_cap = _default_config(max_train_lexical_tokens_per_language=10)
            cap_dir = root / "low-cap"
            cap_receipt, cap_raw = make_fixture(cap_dir, config=low_cap)
            cap_scope_dir = root / "cap-scope"
            cap_scope_dir.mkdir()
            _, cap_pin = make_scope(cap_scope_dir, cap_receipt, cap_raw)
            with self.assertRaises(post.PostG2Error):
                post.run(cap_dir, cap_scope_dir / "owner-scope.json", cap_pin,
                         root / "cap-out", synthetic_integration=True)

            # Old/disputed VO in a would-be clean G3 base is explicitly refused.
            good = root / "good"
            post.run(fixture, scope_path, scope_pin, good, synthetic_integration=True)
            admission = post.Admission(fixture, scope_path, scope_pin,
                                       synthetic_integration=True)
            with self.assertRaises(post.PostG2Error):
                post.verify_clean_base_profile(good / "with_vo", admission)

    def test_mixed_contract_dual_profiles_bi_tri_bytes_js_and_receipts(self):
        with tempfile.TemporaryDirectory(prefix="t9-mixed-post-g2-") as td:
            root = Path(td)
            fixture = root / "mixed-g2"
            receipt, raw = make_mixed_fixture(fixture)
            self.assertGreater(
                sum(src["train"]["groups"] for src in receipt["sources"]),
                receipt["counts"]["train"]["groups"],
                "fixture must exercise overlapping global families")
            scope_path, scope_pin = make_mixed_scope(root, receipt, raw)
            out = root / "out"
            first = post.run(fixture, scope_path, scope_pin, out,
                             synthetic_integration=True)
            self.assertEqual(first["status"], "complete")
            self.assertEqual(first["mode"], post.MIXED_MODE)
            self.assertEqual(first["policy_version"], "t9-mixed-g2-v1")
            self.assertEqual(first["admission_kind"], "synthetic-integration")
            self.assertFalse(first["real_admission"])
            self.assertTrue(first["synthetic_integration"])
            self.assertFalse(first["production_replacement_allowed"])
            self.assertFalse(first["training_allowed"])
            self.assertEqual(first["g2"]["receipt_sha256"], g3.sha(raw))
            self.assertEqual(first["g2"]["policy_version"], "t9-mixed-g2-v1")
            self.assertEqual(first["g2"]["source_families"], ["oasst2", "unpc"])
            self.assertEqual(first["g2"]["sources"], receipt["sources"])
            oasst = next(s for s in first["g2"]["sources"] if s["source_family"] == "oasst2")
            self.assertEqual(oasst["revision"], MIXED_OASST2_REV)
            self.assertEqual(len(oasst["revision"]), 40)
            self.assertEqual(len(oasst["artifact_sha256"][0]), 64)
            self.assertEqual(oasst["admission_receipt_sha256"],
                             receipt["sources"][0]["admission_receipt_sha256"])
            self.assertEqual(oasst["license_evidence_sha256"],
                             receipt["sources"][0]["license_evidence_sha256"])
            self.assertEqual(first["owner_scope"]["decision"],
                             post.SYNTHETIC_SCOPE_DECISION)
            self.assertEqual(first["owner_scope"]["policy_version"], "t9-mixed-g2-v1")
            self.assertEqual(first["owner_scope"]["source_families"], ["oasst2", "unpc"])
            self.assertTrue(first["mixed_contract"]["bi_tri_shared_selection"])
            self.assertTrue(first["mixed_contract"]["bi_tri_rows_identical"])
            self.assertGreater(first["mixed_contract"]["shared_bi_tri_rows"]["bi_keys"], 0)
            self.assertEqual(first["mixed_contract"]["source_revisions_preserved"],
                             [{"source_id": "synthetic-oasst2", "revision": MIXED_OASST2_REV},
                              {"source_id": "synthetic-unpc",
                               "revision": g3.sha(b"mixed-unpc-revision")}])

            base = json.loads((out / "without_vo" / "ngram_receipt.json").read_bytes())
            with_vo = json.loads((out / "with_vo" / "ngram_receipt.json").read_bytes())
            self.assertEqual(base["status"], "complete")
            self.assertEqual(base["profile"], "without_vo")
            self.assertEqual(base["mode"], post.MIXED_MODE)
            self.assertFalse(base["vo_gate"]["enabled"])
            self.assertEqual(base["vo_gate"]["entries"], 0)
            self.assertEqual(base["t9ng"]["vo_entries"], 0)
            self.assertEqual(with_vo["profile"], "with_vo")
            self.assertEqual(with_vo["mode"], post.MIXED_MODE)
            self.assertTrue(with_vo["vo_gate"]["enabled"])
            self.assertEqual(with_vo["vo_gate"]["languages"]["ru"]["observations"], 84)
            self.assertEqual(with_vo["vo_gate"]["languages"]["ru"]["weighted_units"], 17640)
            self.assertEqual(with_vo["counts"]["vo"]["ru"]["observations"], 84)
            self.assertEqual(with_vo["vo_gate"]["languages"]["en"]["selected_entries"], 0)
            self.assertTrue(with_vo["post_g2_vo"]["shared_bi_tri_selection"])
            self.assertTrue(with_vo["post_g2_vo"]["validation_parsed_for_vo"] is False)
            self.assertEqual(base["process_receipt_sha256"], g3.sha(raw))
            self.assertEqual(with_vo["process_receipt_sha256"], g3.sha(raw))
            base_counts = {k: v for k, v in base["counts"].items() if k != "vo"}
            with_counts = {k: v for k, v in with_vo["counts"].items() if k != "vo"}
            self.assertEqual(base_counts, with_counts)
            for name in post.ARTIFACTS:
                self.assertEqual(base["artifacts"][name], with_vo["artifacts"][name])

            base_raw = gzip.decompress((out / "without_vo" / "ngrams.bin.gz").read_bytes())
            with_raw = gzip.decompress((out / "with_vo" / "ngrams.bin.gz").read_bytes())
            base_parsed = g3.decode_t9ng(base_raw)
            with_parsed = g3.decode_t9ng(with_raw)
            self.assertEqual(base_parsed["words"], with_parsed["words"])
            self.assertEqual(base_parsed["bi_rows"], with_parsed["bi_rows"])
            self.assertEqual(base_parsed["tri_rows"], with_parsed["tri_rows"])
            self.assertEqual(_raw_bi_tri_sections(base_raw),
                             _raw_bi_tri_sections(with_raw))
            self.assertEqual(base_parsed["vo_rows"], [])
            vo_map = {key[0]: entries for key, entries in with_parsed["vo_rows"]}
            self.assertEqual([w for w, _ in vo_map["отправить"]], ["письмо"])
            self.assertTrue(all(g3.word_lang(key[0]) == "ru"
                                for key, _ in with_parsed["vo_rows"]))
            self.assertEqual(base_parsed["meta"]["vo_entries"], 0)
            self.assertEqual(with_parsed["meta"]["vo_entries"], 4)

            if not shutil.which("node"):
                self.skipTest("Node unavailable")
            js_base = _node_vo(out / "without_vo" / "ngrams.bin.gz")
            js_with = _node_vo(out / "with_vo" / "ngrams.bin.gz")
            self.assertEqual(js_base["version"], 2)
            self.assertEqual(js_base["vo"], 0)
            self.assertEqual(js_base["objs"], [])
            self.assertEqual(js_with["vo"], with_parsed["meta"]["vo_entries"])
            self.assertEqual(js_with["words"], len(with_parsed["words"]))
            self.assertEqual(js_with["bi"], with_parsed["meta"]["bi_entries"])
            self.assertEqual(js_with["tri"], with_parsed["meta"]["tri_entries"])
            self.assertEqual(len(js_with["objs"]), 1)
            self.assertEqual(js_with["objs"][0][0], "письмо")
            self.assertEqual(js_with["objs"][0][2], "ru")

            # Exact receipts and artifacts replay byte-identically.
            out2 = root / "out2"
            second = post.run(fixture, scope_path, scope_pin, out2,
                              synthetic_integration=True)
            self.assertEqual(first, second)
            self.assertEqual((out / "post_g2_receipt.json").read_bytes(),
                             (out2 / "post_g2_receipt.json").read_bytes())
            self.assertEqual(first["outputs"], second["outputs"])

    def test_mixed_contract_rejections_source_mode_receipt(self):
        with tempfile.TemporaryDirectory(prefix="t9-mixed-neg-") as td:
            root = Path(td)
            fixture = root / "mixed"
            receipt, raw = make_mixed_fixture(fixture)
            scope_path, pin = make_mixed_scope(root, receipt, raw)

            def expect_reject(name, fx, sc, sc_pin, *, synthetic=True):
                out = root / ("out-" + name)
                with self.assertRaises((post.PostG2Error, g3.GateError, i.IntakeError)):
                    post.run(fx, sc, sc_pin, out, synthetic_integration=synthetic)
                self.assertFalse(out.exists(), name)

            # Source revision substitution (40-hex OASST2 must not become artifact SHA).
            rev_fixture = root / "rev-swap"
            rev_receipt, rev_raw = make_mixed_fixture(
                rev_fixture, source_override=lambda sid, entry: (
                    {**entry, "revision": entry["artifact_sha256"][0]}
                    if sid == "synthetic-oasst2" else entry))
            rev_scope, rev_pin = make_mixed_scope(root / "rev-scope", rev_receipt, rev_raw)
            expect_reject("rev-swap", rev_fixture, rev_scope, rev_pin)

            # Artifact hash substitution not present on rows.
            art_fixture = root / "artifact-swap"
            art_receipt, art_raw = make_mixed_fixture(
                art_fixture, source_override=lambda sid, entry: (
                    {**entry, "artifact_sha256": [g3.sha(b"wrong-artifact")]}
                    if sid == "synthetic-oasst2" else entry))
            art_scope, art_pin = make_mixed_scope(root / "art-scope", art_receipt, art_raw)
            expect_reject("artifact-swap", art_fixture, art_scope, art_pin)

            # Source family substitution leaving only one family is not mixed.
            fam_fixture = root / "family-swap"
            fam_receipt, fam_raw = make_mixed_fixture(
                fam_fixture, source_override=lambda sid, entry: (
                    {**entry, "source_family": "unpc"}
                    if sid == "synthetic-oasst2" else entry))
            fam_scope, fam_pin = make_mixed_scope(root / "fam-scope", fam_receipt, fam_raw)
            expect_reject("family-swap", fam_fixture, fam_scope, fam_pin)

            # Per-source global-family count tamper.
            grp_fixture = root / "group-swap"
            grp_receipt, grp_raw = make_mixed_fixture(
                grp_fixture, source_override=lambda sid, entry: (
                    {**entry, "train": {**entry["train"],
                                        "groups": entry["train"]["groups"] + 1}}
                    if sid == "synthetic-oasst2" else entry))
            grp_scope, grp_pin = make_mixed_scope(root / "grp-scope", grp_receipt, grp_raw)
            expect_reject("group-swap", grp_fixture, grp_scope, grp_pin)

            # Mode substitution: mixed receipt cannot become legacy synthetic/real.
            mode_fixture = root / "mode-swap"
            mode_receipt, mode_raw = make_mixed_fixture(
                mode_fixture, receipt_override=lambda r: {**r, "mode": "synthetic"})
            mode_scope, mode_pin = make_mixed_scope(root / "mode-scope", mode_receipt,
                                                    mode_raw)
            expect_reject("mode-swap", mode_fixture, mode_scope, mode_pin)

            # Receipt tamper (noncanonical bytes, old scope pin) is refused.
            tampered = root / "receipt-tamper"
            shutil.copytree(fixture, tampered)
            with (tampered / "process_receipt.json").open("ab") as fh:
                fh.write(b" ")
            expect_reject("receipt-tamper", tampered, scope_path, pin)

            # Missing mixed field / wrong policy version.
            missing = root / "missing-field"
            miss_receipt, miss_raw = make_mixed_fixture(
                missing, receipt_override=lambda r: {k: v for k, v in r.items()
                                                     if k != "dedup_work"})
            miss_scope, miss_pin = make_mixed_scope(root / "miss-scope", miss_receipt,
                                                    miss_raw)
            expect_reject("missing-field", missing, miss_scope, miss_pin)
            policy_bad = root / "policy-bad"
            pol_receipt, pol_raw = make_mixed_fixture(
                policy_bad, receipt_override=lambda r: {
                    **r, "policy": {**r["policy"], "version": "t9-g2-old"}})
            pol_scope, pol_pin = make_mixed_scope(root / "pol-scope", pol_receipt, pol_raw)
            expect_reject("policy-bad", policy_bad, pol_scope, pol_pin)

            # Scope pins/decision/fields and old morphology are refused.
            old_dep = post._dependency_scope_view(self.dependency)
            old_dep["version"] = "2.4.1"
            bad_scopes = [
                ("wrong-pin", scope_path, "0" * 64),
                ("wrong-decision", *make_mixed_scope(
                    root / "sc-decision", receipt, raw,
                    decision=post.MIXED_SCOPE_DECISION)),
                ("old-dep", *make_mixed_scope(
                    root / "sc-dep", receipt, raw,
                    overrides={"pos_dependency": old_dep})),
            ]
            for name, sc, sc_pin in bad_scopes:
                expect_reject(name, fixture, sc, sc_pin)
            # Fake real authorization with synthetic source names is refused.
            real_scope, real_pin = make_mixed_scope(
                root / "sc-real", receipt, raw, admission_kind="real")
            expect_reject("real-with-synthetic-sources", fixture, real_scope,
                          real_pin, synthetic=False)

    def test_real_mode_shape_and_domain_config_validation_without_output(self):
        with tempfile.TemporaryDirectory(prefix="t9-post-g2-real-shape-") as td:
            root = Path(td)
            fixture = root / "g2"
            # Temporary unit fixture only; no output/profile is produced or claimed real.
            receipt, raw = make_fixture(
                fixture, mode="real-unpc-large-pilot", admission_kind="real",
                source_id=REAL_SID, revision=g3.sha(b"real-fixture-revision"))
            scope_dir = root / "scope"
            scope_dir.mkdir()
            scope_path, scope_pin = make_scope(
                scope_dir, receipt, raw, admission_kind="real",
                mode="real-unpc-large-pilot")
            admission = post.Admission(fixture, scope_path, scope_pin,
                                       synthetic_integration=False)
            self.assertTrue(admission.real)
            self.assertEqual(admission.mode, "real-unpc-large-pilot")
            self.assertIn(REAL_SID, admission.scope["source_ids"])

            # Real mixed-contract owner-scope shape (also no output/profile written).
            mixed_fixture = root / "mixed-real-shape"
            mixed_receipt, mixed_raw = make_mixed_fixture(
                mixed_fixture, real_source_names=True)
            mixed_scope_dir = root / "mixed-real-scope"
            mixed_scope, mixed_pin = make_mixed_scope(
                mixed_scope_dir, mixed_receipt, mixed_raw, admission_kind="real")
            mixed_adm = post.Admission(mixed_fixture, mixed_scope, mixed_pin,
                                       synthetic_integration=False)
            self.assertTrue(mixed_adm.mixed_mode and mixed_adm.real)
            self.assertEqual(mixed_adm.mode, post.MIXED_MODE)
            self.assertEqual(mixed_adm.scope["decision"], post.MIXED_SCOPE_DECISION)
            self.assertEqual(mixed_adm.source_families, ["oasst2", "unpc"])
            self.assertEqual(
                next(s for s in mixed_receipt["sources"]
                     if s["source_family"] == "oasst2")["revision"],
                MIXED_OASST2_REV)
            bad_mixed_scope, bad_mixed_pin = make_mixed_scope(
                root / "mixed-real-bad-decision", mixed_receipt, mixed_raw,
                admission_kind="real", decision=post.REAL_SCOPE_DECISION)
            with self.assertRaises(post.PostG2Error):
                post.Admission(mixed_fixture, bad_mixed_scope, bad_mixed_pin,
                               synthetic_integration=False)

            # Unknown real source is rejected by the mode source rule.
            bad = json.loads(json.dumps(receipt))
            bad["sources"][0]["source_id"] = "unknown-source"
            bad["config"]["source_domains"] = {"unknown-source": "formal"}
            with self.assertRaises(post.PostG2Error):
                post._validate_sources_and_config(
                    bad, "real", "real-unpc-large-pilot")

            # Domain spend must reconcile to train totals and respect caps.
            bad_spend = json.loads(json.dumps(receipt))
            bad_spend["domain_train_lexical_tokens"]["formal"]["ru"] -= 1
            with self.assertRaises(post.PostG2Error):
                post._validate_sources_and_config(
                    bad_spend, "real", "real-unpc-large-pilot")

    def test_eval_dev_with_synthetic_fixture_cases(self):
        with tempfile.TemporaryDirectory(prefix="t9-post-g2-dev-") as td:
            root = Path(td)
            fixture = root / "g2"
            receipt, raw = make_fixture(fixture)
            scope_path, scope_pin = make_scope(root, receipt, raw)
            out = root / "out"
            post.run(fixture, scope_path, scope_pin, out, synthetic_integration=True)
            dev = {
                "predict": [
                    {"expected": ["письмо"], "prevWord": "отправить"},
                    {"expected": ["письмо"], "prevWord": "неизвестное"},
                ],
                "ksr": [{"text": "отправить письмо сегодня"}],
            }
            report_path = root / "with_vo-dev.json"
            report = post.eval_dev(out / "with_vo", report_path, dev=dev)
            self.assertEqual(report["profile"], "with_vo")
            self.assertEqual(report["t9ng"]["vo_entries"], 4)
            self.assertEqual(report["dev"]["predict_ngram_only"]["cases"], 2)
            self.assertGreater(report["dev"]["predict_ngram_only"]["target_top3"], 0)
            self.assertGreater(report["dev"]["predict_ngram_only"]["mrr"], 0)
            self.assertEqual(report["dev"]["ksr_coverage_only"]["sentences"], 1)
            self.assertFalse(report["production_baseline_loaded"])
            self.assertFalse(report["production_quality_claim"])
            self.assertEqual(report_path.read_bytes(), g3.canonical_json(report))


if __name__ == "__main__":
    unittest.main()
