"""Mixed pilot G2: reuse reviewed normalization, exact/near union and split.

Only the final train quota scheduler differs. No validation reassignment.
"""
from process import (
    SEED, DEFAULT_POSTING_LIMIT, DEFAULT_DB_BYTES, MAX_RECEIPT_BYTES, SCHEMA_VERSION,
    VERSION, count, digest, strict_json, newline, validate_receipt, setup_db,
    near_join, finish_groups, collect_split_stats, write_split, hexdigest,
)
import os
import hashlib
import sqlite3
from process import (scoped_stats, Union, MAX_LINE_BYTES, fields, INTAKE_FIELDS, identifier,
                     jbytes, normalize, merge_drops, reject, lexical_counts, add_lexical, trigram_set)
from pathlib import Path
import shutil
import tempfile
import unicodedata

POLICY = "whole_train_component_scarce_conversation_language_first_then_other_conversation_rank_no_reassignment"

def cap_conversational_first(db, cap, source_domains, details=None):
    """Exact global cap; deterministic greedy component priority, not optimal knapsack.

    Preserve canonical dedup representative and immutable original split.
    Identify the scarce language by total available kept conversational train tokens
    (tie RU). Delay components containing only the abundant language until each
    scarce-bearing component gets a chance, preferring pure conversational, mixed,
    then formal in both phases. Within each class use existing stable family rank.
    This leaves headroom for bilingual formal groups; it is still greedy.
    """
    cap=count(cap,"global train quota",1)
    if set(source_domains.values())!={"conversational","formal"} or set(source_domains)!={r[0] for r in db.execute("SELECT DISTINCT source_id FROM docs")}:
        raise ValueError("all normalized source domains must be covered")
    db.execute("CREATE TEMP TABLE mix_domains(source TEXT PRIMARY KEY, domain TEXT NOT NULL)")
    db.executemany("INSERT INTO mix_domains VALUES(?,?)", sorted(source_domains.items()))
    db.execute("CREATE TEMP TABLE quota_excluded(root INTEGER PRIMARY KEY)")
    supply=db.execute("SELECT COALESCE(SUM(d.ru_count),0),COALESCE(SUM(d.en_count),0) FROM groups g "
                      "JOIN docs d ON d.family_root=g.root JOIN mix_domains m ON m.source=d.source_id "
                      "WHERE g.split='train' AND d.keep=1 AND m.domain='conversational'").fetchone()
    scarce="ru_count" if supply[0]<=supply[1] else "en_count"
    if details is not None:
        details.update({"scarce_language":scarce.split("_")[0],"available_conversational_train_lexical_tokens":
                         {"ru":supply[0],"en":supply[1]}})
    query="""SELECT g.root,
      SUM(CASE WHEN m.domain='conversational' THEN d.ru_count ELSE 0 END),
      SUM(CASE WHEN m.domain='conversational' THEN d.en_count ELSE 0 END),
      SUM(CASE WHEN m.domain='formal' THEN d.ru_count ELSE 0 END),
      SUM(CASE WHEN m.domain='formal' THEN d.en_count ELSE 0 END)
      FROM groups g JOIN docs d ON d.family_root=g.root
      JOIN mix_domains m ON m.source=d.source_id WHERE g.split='train' AND d.keep=1
      GROUP BY g.root
      ORDER BY CASE WHEN SUM(d."""+scarce+""")>0 THEN 0 ELSE 1 END,
       CASE WHEN SUM(CASE WHEN m.domain='formal' THEN d.ru_count+d.en_count ELSE 0 END)=0 THEN 0
            WHEN SUM(CASE WHEN m.domain='conversational' THEN d.ru_count+d.en_count ELSE 0 END)>0 THEN 1
            ELSE 2 END, g.rank,g.component,g.root"""
    selected=[0,0]; spend={"conversational":[0,0],"formal":[0,0]}
    for root,cr,ce,fr,fe in db.execute(query):
        ru,en=cr+fr,ce+fe
        if selected[0]+ru>cap or selected[1]+en>cap:
            db.execute("INSERT INTO quota_excluded VALUES(?)",(root,))
        else:
            selected[0]+=ru;selected[1]+=en
            spend["conversational"][0]+=cr;spend["conversational"][1]+=ce
            spend["formal"][0]+=fr;spend["formal"][1]+=fe
    db.execute("UPDATE groups SET split='quota_excluded' WHERE root IN (SELECT root FROM quota_excluded)")
    db.commit()
    return {d:{"ru":v[0],"en":v[1],"total":sum(v)} for d,v in sorted(spend.items())}

def intake_rows(db, stream, receipt, inventory, blocked, *, pilot=None):
    sha = hashlib.sha256()
    total_bytes, seen = 0, 0
    source_stats = {k: scoped_stats() for k in inventory}
    totals = scoped_stats()
    fam, dup = Union(db, "family_union"), Union(db, "duplicate_union")
    exact_matches = 0
    while True:
        raw = stream.readline(MAX_LINE_BYTES + 1)
        if not raw:
            break
        if len(raw) > MAX_LINE_BYTES or not raw.endswith(b"\n"):
            raise ValueError("oversized or incomplete G1 record")
        sha.update(raw)
        total_bytes += len(raw)
        seen += 1
        if total_bytes > receipt["intake_bytes"] or seen > receipt["accepted_records"]:
            raise ValueError("G1 stream exceeds receipt")
        row = strict_json(raw)
        if pilot is None:
            fields(row, INTAKE_FIELDS, "G1 row")
        else:
            pilot.validate_row(row, INTAKE_FIELDS)
        # Matching canonical serialization also denies trailing garbage/CRLF.
        if newline(row) != raw:
            raise ValueError("noncanonical G1 row")
        source_id = identifier(row["source_id"], "source")
        revision = identifier(row["revision"], "revision")
        doc_id = identifier(row["doc_id"], "document")
        declared_family = identifier(row["family_id"], "family")
        lang = row["lang"]
        if type(lang) is not str or lang not in ("ru", "en") or type(row["text"]) is not str:
            raise ValueError("invalid G1 language or text")
        key = (source_id, revision)
        if key not in inventory or digest(row["source_sha256"], "source") != inventory[key][0][lang]:
            raise ValueError("unknown source revision or source hash")
        record_key = jbytes([source_id, revision, doc_id, lang]).decode("utf-8")
        try:
            db.execute("INSERT INTO identities VALUES (?)", (record_key,))
        except sqlite3.IntegrityError as exc:
            raise ValueError("duplicate G1 record identity") from exc
        scoped = source_stats[key]
        scoped["input_records"] += 1
        totals["input_records"] += 1
        tokens, runs, reason, drops = normalize(row["text"], lang, blocked)
        if pilot is not None:
            if reason == "blocked_synthetic_5gram":
                reason = "blocked_dev_5gram"
            elif reason is None and hexdigest(jbytes(tokens)) in pilot.dev_exact:
                reason = "blocked_dev_exact_sequence"
            elif reason is None and any(hexdigest(jbytes(run)) in pilot.dev_short for run in runs):
                reason = "blocked_dev_short_run"
        for stats in (scoped, totals):
            merge_drops(stats["normalization_drops"], drops)
        if reason:
            for stats in (scoped, totals):
                reject(stats, reason)
        else:
            token_data = jbytes(tokens)
            run_data = jbytes(runs)
            lc = lexical_counts(tokens)
            for stats in (scoped, totals):
                stats["normalized_records"] += 1
                add_lexical(stats["normalized_lexical_tokens"], lc)
            doc = db.execute(
                "INSERT INTO docs(record_key,source_id,revision,doc_id,declared_family,lang,source_sha256,"
                "tokens,runs,ru_count,en_count) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (record_key, source_id, revision, doc_id, declared_family, lang, row["source_sha256"],
                 token_data, run_data, lc["ru"], lc["en"])).lastrowid
            fam.add(doc)
            dup.add(doc)
            family_row = db.execute("SELECT first_doc FROM families WHERE family=?",
                                    (declared_family,)).fetchone()
            if family_row is None:
                db.execute("INSERT INTO families VALUES (?,?)", (declared_family, doc))
            else:
                fam.join(doc, family_row[0])
            # Scoped document identity is stable across source revisions and
            # translation languages even if a declared family label changes.
            prior_doc = db.execute("SELECT first_doc FROM source_documents WHERE source_id=? AND doc_id=?",
                                   (source_id, doc_id)).fetchone()
            if prior_doc is None:
                db.execute("INSERT INTO source_documents VALUES (?,?,?)", (source_id, doc_id, doc))
            else:
                fam.join(doc, prior_doc[0])
            token_hash = hexdigest(token_data)
            prior = db.execute("SELECT doc FROM exact WHERE word_hash=?", (token_hash,)).fetchone()
            if prior:
                if db.execute("SELECT tokens FROM docs WHERE id=?", (prior[0],)).fetchone()[0] != token_data:
                    raise RuntimeError("SHA-256 collision: exact dedup cannot proceed")
                dup.join(doc, prior[0])
                fam.join(doc, prior[0])
                exact_matches += 1
            else:
                db.execute("INSERT INTO exact VALUES (?,?)", (token_hash, doc))
                grams = trigram_set(tokens)
                if grams:
                    db.execute("INSERT INTO gram_sets VALUES (?,?)", (doc, len(grams)))
                    db.executemany("INSERT INTO doc_grams VALUES (?,?)",
                                   ((doc, gram) for gram in sorted(grams)))
        if seen % 2048 == 0:
            db.commit()
    if seen != receipt["accepted_records"] or total_bytes != receipt["intake_bytes"] or sha.hexdigest() != receipt["intake_sha256"]:
        raise ValueError("G1 stream bytes/hash/count disagree with receipt")
    if any(source_stats[k]["input_records"] != inventory[k][1] for k in inventory):
        raise ValueError("G1 per-source accepted counts disagree")
    db.commit()
    return fam, dup, totals, source_stats, exact_matches


def run(input_dir, output_dir, *, seed=SEED, validation_percent=25,
        posting_limit=DEFAULT_POSTING_LIMIT, max_db_bytes=DEFAULT_DB_BYTES,
        min_lang_tokens=1, blocked_5grams=(), pilot=None):
    # Shared G1 layer provides no-follow, handle-based Windows/Linux intake
    # checks and atomic no-replace publication. No permissive fallback.
    from intake import safe_input, safe_read, file_digest, safe_directory, publish_output
    if pilot is None:
        raise ValueError("mixed pipeline requires admitted pilot")
    seed = count(seed, "seed", 0, (1 << 64) - 1)
    validation_percent = count(validation_percent, "validation_percent", 1, 99)
    posting_limit = count(posting_limit, "posting_limit", 1, 65_536)
    max_db_bytes = count(max_db_bytes, "max_db_bytes", 16 * 1024**2, 256 * 1024**3)
    min_lang_tokens = count(min_lang_tokens, "min_lang_tokens", 1)
    if len(blocked_5grams) > 10_000:
        raise ValueError("too many synthetic 5gram digests")
    blocked = frozenset(digest(s, "synthetic blocked 5gram") for s in blocked_5grams)
    if len(blocked) != len(blocked_5grams):
        raise ValueError("duplicate blocked 5gram")
    input_dir = Path(input_dir).absolute()
    output_dir = Path(output_dir).absolute()
    if output_dir.name in ("", ".", ".."):
        raise ValueError("invalid output path")
    # These contexts pin verified directory handles; platform without required
    # primitives must stop through the shared safe I/O helper.
    with safe_directory(input_dir) as source_root, safe_directory(output_dir.parent) as target_parent:
        source_root, target_parent = Path(source_root), Path(target_parent)
        target = target_parent / output_dir.name
        if os.path.lexists(target):
            raise ValueError("output must be a new directory")
        if set(os.listdir(source_root)) != {"intake.jsonl", "intake_receipt.json"}:
            raise ValueError("unexpected G1 directory inventory")
        receipt_bytes = safe_read(source_root / "intake_receipt.json", limit=MAX_RECEIPT_BYTES)
        rec = strict_json(receipt_bytes)
        if newline(rec) != receipt_bytes:
            raise ValueError("noncanonical G1 receipt")
        inventory = validate_receipt(rec, pilot)
        # Scratch is a private directory with random name, never reused. The
        # DB is kept separate from staged files so no partial publication has
        # data or stale receipt from a previous run.
        with tempfile.TemporaryDirectory(prefix=".g2-scratch-", dir=target_parent) as scratch:
            stage = Path(tempfile.mkdtemp(prefix=".g2-publish-", dir=target_parent))
            stage_identity = stage.stat()
            db = None
            try:
                db = setup_db(Path(scratch) / "working.sqlite", max_db_bytes)
                with safe_input(source_root / "intake.jsonl") as stream:
                    fam, dup, totals, source_stats, exact = intake_rows(
                        db, stream, rec, inventory, blocked, pilot=pilot)
                work = near_join(db, fam, dup, posting_limit)
                groups, val_groups = finish_groups(db, fam, dup, seed, validation_percent)
                cap = None if pilot is None else pilot.quota
                quota_schedule={}
                domain_spend = cap_conversational_first(db, cap, pilot.source_domains,quota_schedule)
                collect_split_stats(db, totals, source_stats, min_lang_tokens, cap)
                if cap is not None and any(totals["train"]["lexical_tokens"][l] > cap for l in ("ru", "en")):
                    raise RuntimeError("train quota exceeded")
                train_sha, train_bytes, train_rows = write_split(db, stage / "train.jsonl", "train")
                val_sha, val_bytes, val_rows = write_split(db, stage / "validation.jsonl", "validation")
                if train_rows != totals["train"]["records"] or val_rows != totals["validation"]["records"]:
                    raise RuntimeError("G2 output count mismatch")
                # Re-read exact original paths and verify hashes before
                # publication, detecting mutation during the processing passes.
                if safe_read(source_root / "intake_receipt.json", limit=MAX_RECEIPT_BYTES) != receipt_bytes or \
                        file_digest(source_root / "intake.jsonl", limit=rec["intake_bytes"]) != (rec["intake_bytes"], rec["intake_sha256"]):
                    raise ValueError("G1 input changed before publication")
                if set(os.listdir(source_root)) != {"intake.jsonl", "intake_receipt.json"}:
                    raise ValueError("G1 directory inventory changed")
                counts = {
                    **totals, "total_family_groups": groups, "validation_family_groups": val_groups,
                    "g1_input_records": rec["input_records"],
                    "g1_rejected_records": rec["rejected_records"],
                }
                receipt = {
                    "schema_version": SCHEMA_VERSION, "stage": "G2", "mode": rec["mode"],
                    "intake_sha256": rec["intake_sha256"],
                    "intake_receipt_sha256": hexdigest(receipt_bytes),
                    "manifest_sha256": rec["manifest_sha256"], "scope_sha256": rec["scope_sha256"],
                    "train_sha256": train_sha, "validation_sha256": val_sha,
                    "train_bytes": train_bytes, "validation_bytes": val_bytes,
                    "counts": counts,
                    "sources": [{"source_id": key[0], "revision": key[1], **source_stats[key]}
                                for key in sorted(source_stats)],
                    "config": {"seed": seed, "validation_percent": validation_percent,
                               "posting_limit": posting_limit, "max_db_bytes": max_db_bytes,
                               "min_lang_tokens_per_split": min_lang_tokens,
                               "blocked_5grams": sorted(blocked)},
                    "policy": {"version": VERSION if pilot is None else "g2-native-tatoeba-pilot-v1", "normalization": "NFC_lowercase_fold_yo",
                               "unicode_database": unicodedata.unidata_version,
                               "boundary": "token_runs_preserve_gap",
                               "near": "exact_set_trigram_jaccard_4_of_5_prefix_join",
                               "split": "global_family_and_scoped_doc_identity_union_sha_ranked_whole_group",
                               "real_product_decontamination": False},
                    "dedup_work": {**work, "exact_duplicate_rows": exact,"quota_schedule":quota_schedule},
                }
                if pilot is not None:
                    receipt["config"]["max_train_lexical_tokens_per_language"] = cap
                    receipt["config"]["blocked_dev_exact_sha256"] = sorted(pilot.dev_exact)
                    receipt["config"]["blocked_dev_short_run_sha256"] = sorted(pilot.dev_short)
                    receipt["policy"]["quota"] = "deterministic_whole_train_component_no_reassignment"
                    receipt["pilot_admission_sha256"] = pilot.admission_sha256
                    if domain_spend is not None:
                        receipt["config"]["domain_caps"] = None
                        receipt["config"]["source_domains"] = pilot.source_domains
                        receipt["policy"]["version"] = "g2-native-conversational-mix-v1"
                        receipt["policy"]["quota"] = POLICY
                        receipt["domain_train_lexical_tokens"] = domain_spend
                body = newline(receipt)
                if len(body) > MAX_RECEIPT_BYTES:
                    raise ValueError("G2 receipt exceeds metadata bound")
                with (stage / "process_receipt.json").open("xb") as out:
                    out.write(body)
                    out.flush()
                    os.fsync(out.fileno())
                if (file_digest(stage / "train.jsonl", limit=train_bytes) != (train_bytes, train_sha) or
                        file_digest(stage / "validation.jsonl", limit=val_bytes) != (val_bytes, val_sha) or
                        safe_read(stage / "process_receipt.json", limit=max(MAX_RECEIPT_BYTES, len(body))) != body):
                    raise RuntimeError("G2 staging data changed before publication")
                publish_output(stage, target)
                # No valid result is reported without verifying committed files.
                if (file_digest(target / "train.jsonl", limit=train_bytes) != (train_bytes, train_sha) or
                        file_digest(target / "validation.jsonl", limit=val_bytes) != (val_bytes, val_sha) or
                        safe_read(target / "process_receipt.json", limit=max(MAX_RECEIPT_BYTES, len(body))) != body):
                    raise RuntimeError("published G2 bytes failed verification")
                return receipt
            finally:
                if db is not None:
                    db.close()
                # This exact random directory is ours, and does not contain
                # a user target if publication succeeded (renamed).
                if os.path.lexists(stage):
                    current = stage.lstat()
                    if (stage.is_symlink() or getattr(current, "st_file_attributes", 0) & 0x400 or
                            (current.st_dev, current.st_ino) != (stage_identity.st_dev, stage_identity.st_ino) or
                            stage.resolve() != target_parent.resolve() / stage.name):
                        raise RuntimeError("refusing cleanup of substituted staging directory")
                    shutil.rmtree(stage)
