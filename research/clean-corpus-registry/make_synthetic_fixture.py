#!/usr/bin/env python3
"""Build a tiny deterministic fixture, never a corpus or a runnable model."""
import argparse
import binascii
import hashlib
import io
import json
from pathlib import Path
import struct
import zipfile

from validate_registry import (CONTEXT_ROLES, FILTER_INPUTS, SCOPES, SCHEMA_VERSION,
                               aggregate, canonical, expected_decision, sha256)

STAMP = "2026-12-24T00:00:00Z"
RUN_ID = "synthetic-only"
UNIT = "synthetic fixture; not training evidence"


def json_bytes(value):
    return (json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")


def fixture_gzip(data):
    # Deterministic stored DEFLATE block; no dependence on zlib version/OS header.
    assert len(data) < 65536
    size = len(data)
    return (b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\xff" + b"\x01" +
            struct.pack("<HH", size, 65535 - size) + data +
            struct.pack("<II", binascii.crc32(data) & 0xFFFFFFFF, size))


def npy(dtype, values, fmt):
    header = repr({"descr": dtype, "fortran_order": False, "shape": (len(values),)}).encode("ascii")
    header += b" " * ((-(10 + len(header) + 1)) % 16) + b"\n"
    return b"\x93NUMPY\x01\x00" + struct.pack("<H", len(header)) + header + struct.pack(fmt, *values)


def packed_npz():
    # Two invented token-ID sequences; not parsed from an external corpus.
    members = {
        "tokens.npy": npy("<u2", [2, 5, 6, 5, 2, 7, 8], "<7H"),
        "doc_starts.npy": npy("<i8", [0, 4, 7], "<3q"),
        "doc_langs.npy": npy("|u1", [0, 1], "2B"),
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name, data in members.items():
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system, info.create_version, info.extract_version = 3, 20, 20
            info.external_attr = 0o100600 << 16
            archive.writestr(info, data)
    return out.getvalue()


def build_fixture(root):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=False)
    files, sources, shards, stages = {}, [], [], []
    m = {"schema_version": SCHEMA_VERSION, "purpose": "synthetic", "run_id": RUN_ID,
         "created_at": "2026-12-24T00:03:00Z", "state": "complete"}

    def write(fid, role, rel, data):
        if not isinstance(data, bytes):
            data = json_bytes(data)
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "xb") as f:
            f.write(data)
        files[fid] = {"id": fid, "path": rel, "role": role, "classification": "synthetic",
                      "bytes": len(data), "sha256": sha256(data)}
        return fid

    context = {"repository_commit": "6cd999906db2d96218af733d7e5e5668f030fcc0",
               "clean_tree": True, "seed": 17,
               "started_at": "2026-12-24T00:01:00Z", "completed_at": "2026-12-24T00:02:00Z"}
    filter_hashes = {p: sha256(("SYNTHETIC PLACEHOLDER NOT benchmark:" + p).encode()) for p in FILTER_INPUTS}
    h = hashlib.sha256()
    for path in FILTER_INPUTS:
        h.update((path + "\n" + filter_hashes[path] + "\n").encode())
    decontam = {"schema_version": 1, "filter_input_hashes": filter_hashes,
                "decontam_filter_hash": h.hexdigest(), "closed_release_test_accessed": False,
                "policy": "SYNTHETIC placeholders only; no real benchmark files opened."}
    for fld, role in CONTEXT_ROLES.items():
        fid = "context-" + role.replace("_", "-")
        content = decontam if role == "decontamination" else {"note": UNIT, "role": role}
        context[fld] = write(fid, role, "context/" + role + ".json", content)
    m["run_context"] = context

    def add_source(sid, admitted):
        prefix = "sources/" + sid + "/"
        snap = write(sid + "-snapshot", "source_snapshot", prefix + "snapshot.json",
                     {"note": UNIT, "source": sid, "version": "fixture-v1"})
        lic = (write(sid + "-license", "license_text", prefix + "LICENSE.txt",
                     b"SYNTHETIC LICENSE FINGERPRINT ONLY. No license grant or real rights decision.\n")
               if admitted else None)
        rights = {"decision_file": sid + "-decision", "reviewer_role": "synthetic-fixture",
                  "decided_at": STAMP,
                  "scopes": {scope: (("not_applicable" if scope == "dataset_distribution" else "approved")
                                     if admitted else "unresolved") for scope in SCOPES},
                  "upstream_review": "approved" if admitted else "unresolved",
                  "privacy_review": "approved" if admitted else "unresolved",
                  "obligations": [] if admitted else ["Synthetic unresolved source must remain excluded."],
                  "obligations_status": "none" if admitted else "pending"}
        source = {"id": sid, "name": "Fictional " + sid, "version": "fixture-v1" if admitted else None,
                  "primary_url": "https://example.invalid/" + sid if admitted else None,
                  "revision": {"kind": "sha256", "value": files[snap]["sha256"]} if admitted
                              else {"kind": "unresolved", "value": None},
                  "snapshot_file": snap,
                  "license": {"expression": "LicenseRef-SyntheticOnly" if admitted else "NOASSERTION",
                              "version": "fixture-v1" if admitted else None,
                              "primary_evidence": [{"url": "https://example.invalid/" + sid + "/license",
                                                    "file": lic}] if admitted else []},
                  "rights": rights}
        write(rights["decision_file"], "rights_decision", prefix + "decision.json",
              expected_decision(source, files))
        sources.append(source)

    add_source("ru-example", True)
    add_source("en-example", True)
    add_source("excluded-example", False)
    shard_specs = [
        ("ru-text", "ru-example", "sample.txt", "альфа бета альфа\n".encode()),
        ("en-text", "en-example", "sample.txt", b"alpha beta\n"),
        ("ru-morph", "ru-example", "morph.txt", "альфа\tN\nбета\tN\n".encode())
    ]
    raw_ids = {}
    for sid, source, member, payload in shard_specs:
        raw = write("raw-" + sid, "shard", "raw/" + sid + ".txt", payload)
        raw_ids[sid] = raw
        neural_input = ({"name": "synthetic-" + sid, "url": "https://example.invalid/" + source + "/" + member,
                         "kind": "synthetic-fixture", "token_budget": 100, "repeat": 1}
                        if sid in ("ru-text", "en-text") else None)
        shards.append({"id": sid, "source": source, "member": member, "disposition": "admitted",
                       "file": raw, "reason_code": "approved_processed",
                       "reason": "Synthetic fabricated words only.", "neural_input": neural_input})
    shards.append({"id": "excluded", "source": "excluded-example", "member": "unavailable.parquet",
                   "disposition": "excluded", "file": None, "reason_code": "rights_blocked",
                   "reason": "Synthetic unresolved rights, no bytes.", "neural_input": None})

    def use(stage_id, shard, unit, lang, n, records=1, unique=1, repeat=1, role="counted", budget=None):
        sf = stage_id + "-selection-" + shard
        row = {"shard": shard, "role": role, "unit": unit, "measurement": "actual",
               "coverage": "full", "selection_file": sf, "token_budget": budget,
               "repeat": repeat, "weight": "1.0", "status": "contributed" if n else "processed_zero",
               "tokens_by_language": {v: n if v == lang else 0 for v in ("ru", "en", "other")},
               "total_tokens": n, "records_seen": records, "unique_records_seen": unique,
               "records_contributing": records if n else 0}
        fields = ("coverage", "token_budget", "repeat", "weight", "records_seen",
                  "unique_records_seen", "records_contributing")
        # Digest of a deterministic synthetic ordinal stream, never record text.
        sequence = b"".join(canonical({"repeat": r // max(unique, 1), "ordinal": r % max(unique, 1), "contributed": bool(n)}) + b"\n"
                            for r in range(records))
        write(sf, "selection_manifest", "selection/" + sf + ".json",
              {"schema_version": 1, "run_id": RUN_ID, "stage_id": stage_id, "shard_id": shard,
               "raw_sha256": files[raw_ids[shard]]["sha256"],
               **{field: row[field] for field in fields},
               "order_rule": "Synthetic ordered ordinal records; no real extraction.",
               "ordinal_stream_sha256": sha256(sequence)})
        return row

    def stage(stage_id, kind, inputs, outputs, uses):
        observation = stage_id + "-report"
        t = {"id": stage_id, "kind": kind, "inputs": inputs, "outputs": outputs,
             "uses": uses, "totals": aggregate(uses), "observation_file": observation}
        write(observation, "stage_report", "stages/" + observation + ".json",
              {"schema_version": 1, "run_id": RUN_ID, "stage_id": stage_id, "kind": kind,
               "run_context": {k: ({"file": context[k], "sha256": files[context[k]]["sha256"]}
                                    if k in CONTEXT_ROLES else context[k]) for k in context},
               "inputs_sha256": [{"file": fid, "sha256": files[fid]["sha256"]} for fid in inputs],
               "outputs_sha256": [{"file": fid, "sha256": files[fid]["sha256"]} for fid in outputs],
               "selection_sha256": [{"file": u["selection_file"],
                                     "sha256": files[u["selection_file"]]["sha256"]} for u in uses],
               "uses": uses, "totals": t["totals"]})
        stages.append(t)

    ru = write("ru-dictionary", "dictionary", "derived/ru_dict.txt.gz",
               fixture_gzip("альфа 2\nбета 1\n".encode()))
    en = write("en-dictionary", "dictionary", "derived/en_dict.txt.gz",
               fixture_gzip(b"alpha 1\nbeta 1\n"))
    modern = write("modern", "dictionary", "derived/modern_dict.json", {})
    slang = write("slang", "dictionary", "derived/slang_dict.json", {})
    dictionaries = [ru, en, modern, slang]
    raw_texts = [raw_ids["ru-text"], raw_ids["en-text"]]
    stage("dictionary", "dictionary_build", raw_texts, dictionaries, [
        use("dictionary", "ru-text", "lexical_tokens", "ru", 3),
        use("dictionary", "en-text", "lexical_tokens", "en", 2)])
    morph = write("morphology", "morphology", "derived/ru_morph.bin.gz",
                  fixture_gzip(b"NOT A MODEL OR VALID RUNTIME RESOURCE"))
    stage("morphology", "morphology_build", [raw_ids["ru-morph"], ru], [morph], [
        use("morphology", "ru-morph", "lexical_tokens", "ru", 2, records=2, unique=2)])
    bigrams = write("bigrams", "ngram", "derived/bigrams.json", {})
    starter = write("starter", "ngram", "derived/starter_trigrams.json", {})
    ngram = write("ngrams", "ngram", "derived/ngrams.bin.gz",
                  fixture_gzip(b"NOT A VALID RUNTIME NGRAM RESOURCE"))
    stage("ngram", "ngram_build", raw_texts + [raw_ids["ru-morph"], ru, en, morph],
          [bigrams, starter, ngram], [
              use("ngram", "ru-text", "ngram_valid_tokens", "ru", 6, records=2, unique=1, repeat=2),
              use("ngram", "en-text", "ngram_valid_tokens", "en", 2),
              use("ngram", "ru-morph", "reference_lookups", "ru", 2, records=2, unique=2, role="reference")])

    words = ["<pad>", "<unk>", "<bos>", "<comma>", "<num>", "альфа", "бета", "alpha", "beta"]
    word_bytes = "".join(w + "\n" for w in words).encode("utf-8")
    ordered = write("vocab-order", "vocab_order", "cache/vocab-order.txt", word_bytes)
    preparation_inputs = raw_texts + dictionaries + [bigrams, starter, ngram]
    stage("vocab-scan", "neural_vocab_scan", preparation_inputs, [ordered], [
        use("vocab-scan", "ru-text", "vocab_scan_tokens", "ru", 3, budget=45),
        use("vocab-scan", "en-text", "vocab_scan_tokens", "en", 2, budget=45)])
    inputs_manifest = {"protocol_version": 2, "normalization_version": "fold_ru_v1_token_scan_v2",
                       "corpus_scale": 1.0, "special_tokens": words[:5],
                       "target_ru_vocab": 2, "target_en_vocab": 2,
                       "corpus_sources": [x["neural_input"] for x in shards if x["neural_input"] is not None],
                       "dict_hashes": {Path(files[fid]["path"]).name: files[fid]["sha256"]
                                       for fid in dictionaries + [bigrams, starter]},
                       "ngram_priority_input": {"file": "ngrams.bin.gz", "sha256": files[ngram]["sha256"]},
                       "decontam_filter_hash": decontam["decontam_filter_hash"]}
    order_hash, inputs_hash = sha256(word_bytes), sha256(canonical(inputs_manifest))
    cache_vocab = write("cache-vocab", "cache_vocab", "cache/vocab.json",
                        {"words": words, "ru_count": 2, "en_count": 2, "counts": [1,1,3,1,1,3,2,2,2],
                         "inputs_manifest_hash": inputs_hash, "protocol_version": 2,
                         "vocab_order_sha256": order_hash, "corpus_scale": 1.0,
                         "decontam_filter_hash": decontam["decontam_filter_hash"]})
    cache_manifest = write("cache-manifest", "cache_manifest", "cache/cache_manifest.json",
                           {"manifest": inputs_manifest, "inputs_manifest_hash": inputs_hash,
                            "vocab_order_sha256": order_hash})
    packed = write("packed-cache", "packed_cache", "cache/corpus_packed.npz", packed_npz())
    cache_outputs = [cache_vocab, cache_manifest, packed]
    stage("tokenize", "neural_tokenize", preparation_inputs + [ordered], cache_outputs, [
        use("tokenize", "ru-text", "packed_token_ids", "ru", 4, budget=100),
        use("tokenize", "en-text", "packed_token_ids", "en", 3, budget=100)])
    checkpoint = write("checkpoint", "checkpoint", "train/checkpoint.pt",
                       b"SYNTHETIC BYTE STRING, NEVER LOAD AS TORCH CHECKPOINT")
    sidecar = write("checkpoint-manifest", "checkpoint_manifest", "train/checkpoint.actual-use.json",
                    {"schema_version": 1, "run_id": RUN_ID, "checkpoint_sha256": files[checkpoint]["sha256"],
                     "protocol_version": 2, "inputs_manifest_hash": inputs_hash,
                     "vocab_order_sha256": order_hash,
                     "cache_sha256": {files[fid]["role"]: files[fid]["sha256"] for fid in cache_outputs}})
    stage("train", "neural_train", cache_outputs, [checkpoint, sidecar], [])
    weightbytes = fixture_gzip(b"SYNTHETIC EXPORT, NO WEIGHTS")
    weights = write("weights", "weights", "export/neural_lm.bin.gz", weightbytes)
    export = write("export-manifest", "export_manifest", "export/neural_lm.bin.gz.manifest.json",
                   {"protocol_version": 2, "out_file": "neural_lm.bin.gz", "gz_bytes": len(weightbytes),
                    "raw_bytes": len(b"SYNTHETIC EXPORT, NO WEIGHTS"), "gz_sha256": sha256(weightbytes),
                    "vocab_size": len(words), "vocab_order_sha256": order_hash, "ru_count": 2, "en_count": 2})
    stage("export", "neural_export", [checkpoint, sidecar, cache_vocab], [weights, export], [])

    m.update(files=list(files.values()), sources=sources, shards=shards, stages=stages,
             release_outputs=dictionaries + [morph, bigrams, starter, ngram, weights])
    (root / "registry.json").write_bytes(json_bytes(m))
    return m


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True, help="new directory, never overwritten")
    args = parser.parse_args()
    build_fixture(args.root)
    print(f"SYNTHETIC fixture created at {args.root}; not a trained model or real corpus")
