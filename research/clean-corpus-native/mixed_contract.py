"""Exact Savant G2 handoff, not a G4 trainer or permission issuer."""
from __future__ import annotations
import ast
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import unicodedata

import large_pilot as L

i,g2=L.i,L.g2
MODE="mixed-approved-clean-corpus-v1"
POLICY={"version":"t9-mixed-g2-v1","boundary":"token_runs_preserve_gap",
        "normalization":"NFC_lowercase_fold_yo","real_product_decontamination":False}
ROW_FIELDS={"source_id","revision","doc_id","declared_family_id","family_id","lang",
            "source_sha256","tokens","token_runs","split"}
SOURCE_FAMILIES={L.p.SOURCE:"tatoeba_cc0",L.CV_SOURCE:"common_voice_ru",L.UN_SOURCE:"unpc",
                 "tatoeba-2026-12-19-attributed-originals-ru-en":"tatoeba_attributed_originals",
                 "openassistant-oasst2-train-human-reviewed":"oasst2"}
REFERENCE_FILES=("scripts/benchmark_ksr.js","scripts/benchmark_predict.js",
                 "scripts/holdout/ksr.json","scripts/holdout/predict.json","scripts/train_neural_lm.py")
MAX_LINE=1048576
HEX64=re.compile("[0-9a-f]{64}\\Z")
ID_RE=re.compile("[A-Za-z0-9][A-Za-z0-9._:-]{0,255}\\Z")
RU=re.compile("[а-я]+(?:-[а-я]+)*\\Z")
EN=re.compile("[a-z]+(?:[-'][a-z]+)*\\Z")
check,sha=L.check,L.sha
HANDOFF="mixed_g2_output"
EVIDENCE="mixed_admission_evidence"

def reference_code_map():
    return {x:L.native.digest(L.REPO/x) for x in REFERENCE_FILES}

def decontam_sets():
    """Load ONLY pure reviewed reference extraction functions; never import trainer."""
    raw=i.safe_read(L.REPO/"scripts/train_neural_lm.py",2*1024**2)
    names={"fold_ru","_extract_word_5grams","load_benchmark_decontam_sets"}
    tree=ast.parse(raw)
    nodes=[]
    for n in tree.body:
        if isinstance(n,ast.FunctionDef) and n.name in names:nodes.append(n)
        elif isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="BENCHMARK_WORD_RE" for t in n.targets):
            nodes.append(n)
    check(len(nodes)==4,"reference DEV functions changed")
    module=ast.Module(body=nodes,type_ignores=[])
    ns={"re":re,"os":os,"json":json,"ROOT":str(L.REPO)}
    exec(compile(module,"reviewed_DEV_extractors","exec"),ns)
    # Exact benchmark DEV + public development holdout files only. No closed evaluation.
    grams,short=ns["load_benchmark_decontam_sets"](str(L.REPO))
    check(bool(grams) and bool(short),"empty reference DEV/holdout filter")
    return grams,short

def validate_revision(revision):
    """Preserve the exact publisher revision (nonzero 40 or 64 lowercase hex)."""
    check(type(revision) is str and re.fullmatch("[0-9a-f]{40}|[0-9a-f]{64}",revision)
          and revision!="0"*len(revision),"invalid source revision")
    return revision

def validate_artifact_sha(value):
    i.sha(value,"source artifact SHA")
    check(value!="0"*64,"zero source artifact SHA")
    return value

def source_meta(a,evroot):
    """Record exact already-admitted evidence; no new permission or license grant."""
    result={}
    for s in a.sources:
        src,rev=s["source_id"],s["revision"]
        arts=sorted({x["sha256"] for x in s["artifacts"]})
        check(src in SOURCE_FAMILIES and arts and len(arts)==len(s["artifacts"]),"source artifact inventory mismatch")
        for h in arts:validate_artifact_sha(h)
        validate_revision(rev)
        family=SOURCE_FAMILIES[src]
        metadata=a.source_evidence[src]
        license_record={"schema_version":1,"source_id":src,"source_family":family,"publisher_revision":rev,
              "artifact_sha256":arts,"upstream_license_evidence_sha256":s["license_sha256"],
              "upstream_evidence":metadata,"kind":"verified_provenance_descriptor_not_license_grant",
              "contributor_rights_certified":False,"distribution_allowed":False}
        lb=i.canonical(license_record)
        i._exclusive_file(evroot/(family+".license.json"),lb)
        sr={"schema_version":1,"stage":"G2-source-admission-evidence","mode":MODE,
            "source_id":src,"source_family":family,"publisher_revision":rev,
            "artifact_sha256":arts,"upstream_evidence":metadata,"upstream_g1_source":s,
            "license_evidence_sha256":sha(lb),"manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,
            "model_training_allowed":False,"distribution_allowed":False,"production_replacement_allowed":False}
        sb=i.canonical(sr)
        i._exclusive_file(evroot/(family+".admission.json"),sb)
        result[(src,rev)]={"source_id":src,"revision":rev,"source_family":family,
            "admission_receipt_sha256":sha(sb),"license_evidence_sha256":sha(lb),"artifact_sha256":arts}
    check(len(result)==len(SOURCE_FAMILIES)==5,"mixed source evidence count mismatch")
    return result

def zero():
    return {"records":0,"groups":0,"lexical_tokens":{"ru":0,"en":0,"total":0}}

def token_lang(word):
    check(type(word) is str and 1<=len(word)<=28 and unicodedata.normalize("NFC",word)==word,
          "handoff token shape mismatch")
    if RU.fullmatch(word):return "ru"
    if EN.fullmatch(word):return "en"
    raise i.IntakeError("handoff token language mismatch")

def scan_split(input_path,output_path,split,ref,source_index,db,forbidden,short):
    bit=1 if split=="train" else 2
    totals=zero()
    per={k:zero() for k in source_index}
    hs,ho=hashlib.sha256(),hashlib.sha256()
    nb,no=0,0
    with i.safe_input(input_path) as src,output_path.open("xb") as dst:
        while raw:=src.readline(MAX_LINE+1):
            check(len(raw)<=MAX_LINE and raw.endswith(b"\n"),"handoff row length or LF")
            hs.update(raw);nb+=len(raw)
            check(nb<=ref["bytes"],"native split byte bound")
            row=i.json_value(raw,"native mixed G2 row")
            i.exact(row,ROW_FIELDS,"handoff row")
            check(i.canonical(row)==raw and row["split"]==split and row["lang"] in ("ru","en"),"native row contract")
            key=(row["source_id"],row["revision"])
            check(key in source_index and row["source_sha256"] in source_index[key]["artifact_sha256"],"handoff source identity")
            check(all(type(row[k]) is str and ID_RE.fullmatch(row[k]) for k in ("doc_id","declared_family_id","family_id")),
                  "handoff document/family identity")
            words,runs=row["tokens"],row["token_runs"]
            check(type(words) is list and bool(words) and type(runs) is list and bool(runs) and
                  all(type(r) is list and bool(r) for r in runs) and words==[w for r in runs for w in r],
                  "handoff token run mismatch")
            check(not any(tuple(words[j:j+5]) in forbidden for j in range(len(words)-4)) and
                  " ".join(words) not in short and not any(" ".join(r) in short for r in runs),
                  "Savant DEV/holdout overlap")
            lc={"ru":0,"en":0}
            for w in words:lc[token_lang(w)]+=1
            for stat in (totals,per[key]):
                stat["records"]+=1
                for l,n in lc.items():stat["lexical_tokens"][l]+=n
                stat["lexical_tokens"]["total"]+=len(words)
            check(validate_revision(row["revision"])==source_index[key]["revision"],"handoff publisher revision mismatch")
            ident=i.canonical([row["source_id"],row["revision"],row["doc_id"],row["lang"]]).decode("utf-8")
            check(db.execute("INSERT OR IGNORE INTO identities VALUES(?,?)",(ident,split)).rowcount==1,
                  "duplicate handoff row identity")
            db.execute("INSERT OR IGNORE INTO families VALUES(?,?,?,?)",(split,key[0],key[1],row["family_id"]))
            vals=(row["family_id"],row["declared_family_id"],sha(i.canonical([key[0],row["doc_id"]])),sha(i.canonical(words)))
            db.executemany("INSERT INTO leak VALUES(?,?,?) ON CONFLICT(kind,k) DO UPDATE SET mask=mask|excluded.mask",
                          [(kind,val,bit) for kind,val in zip(("family","declared","doc","exact"),vals)])
            # Native canonical rows are already contract-exact; preserve their bytes
            # including the original publisher revision, while independently auditing them.
            dst.write(raw);ho.update(raw);no+=len(raw)
            if totals["records"]%4096==0:db.commit()
        dst.flush();os.fsync(dst.fileno())
    check(nb==no==ref["bytes"] and hs.hexdigest()==ho.hexdigest()==ref["sha256"],"native split changed or handoff bytes differ")
    totals["groups"]=db.execute("SELECT COUNT(DISTINCT family) FROM families WHERE split=?",(split,)).fetchone()[0]
    for (src,rev),stat in per.items():
        stat["groups"]=db.execute("SELECT COUNT(*) FROM families WHERE split=? AND source=? AND revision=?",
                                   (split,src,rev)).fetchone()[0]
    db.commit()
    return totals,per,{"bytes":no,"sha256":ho.hexdigest()}

def reduced_stats(r):
    return {k:r[k] for k in ("records","groups","lexical_tokens")}

def export(a,output,native_receipt,forbidden,short):
    ev=output/EVIDENCE;ev.mkdir(mode=0o700,exist_ok=False)
    dst=output/HANDOFF;dst.mkdir(mode=0o700,exist_ok=False)
    index=source_meta(a,ev)
    counts={};source_counts={};refs={}
    with tempfile.TemporaryDirectory(prefix=".mix-contract-",dir=output.parent) as td:
        db=sqlite3.connect(Path(td)/"contract.sqlite")
        try:
            db.execute("PRAGMA cache_size=-8192");db.execute("PRAGMA temp_store=FILE")
            db.execute(f"PRAGMA max_page_count={8*1024**3//db.execute('PRAGMA page_size').fetchone()[0]}")
            db.execute("CREATE TABLE families(split TEXT,source TEXT,revision TEXT,family TEXT,PRIMARY KEY(split,source,revision,family)) WITHOUT ROWID")
            db.execute("CREATE TABLE identities(k TEXT,split TEXT,PRIMARY KEY(k)) WITHOUT ROWID")
            db.execute("CREATE TABLE leak(kind TEXT,k TEXT,mask INTEGER,PRIMARY KEY(kind,k)) WITHOUT ROWID")
            for split in ("train","validation"):
                source=output/"g2"/(split+".jsonl")
                counts[split],source_counts[split],refs[split]=scan_split(source,dst/(split+".jsonl"),split,
                    {"bytes":native_receipt[split+"_bytes"],"sha256":native_receipt[split+"_sha256"]},index,db,forbidden,short)
                check(counts[split]==reduced_stats(native_receipt["counts"][split]),"native global count discrepancy")
            check(db.execute("SELECT COUNT(*) FROM leak WHERE mask=3").fetchone()[0]==0,"cross-split contract leakage")
        finally:db.close()
    native_src={(r["source_id"],r["revision"]):r for r in native_receipt["sources"]}
    sources=[]
    for key,b in sorted(index.items()):
        row={**b,**{s:source_counts[s][key] for s in ("train","validation")}}
        check(all(row[s]==reduced_stats(native_src[key][s]) for s in ("train","validation")),
              "native per-source count discrepancy")
        check(row["train"]["records"]+row["validation"]["records"]>0,
              "Savant rejects source with no output rows; no false counts or silent omission")
        sources.append(row)
    native_ref=L.native.digest(output/"g2/process_receipt.json")
    check(native_ref["sha256"]==sha(i.canonical(native_receipt)),"native G2 receipt mismatch")
    admission={"schema_version":1,"stage":"G2-admission-evidence","mode":MODE,"manifest_sha256":a.manifest_sha,
        "scope_sha256":a.admission_sha256,"native_g2_receipt":native_ref,"sources":sources,
        "original_unpc_completion_sha256":a.unpc_completion_sha,"code":a.codes,
        "dev_reference_code":reference_code_map(),"model_training_allowed":False,"distribution_allowed":False,
        "production_replacement_allowed":False}
    ar=i.canonical(admission);i._exclusive_file(ev/"admission_receipt.json",ar)
    receipt={"schema_version":1,"stage":"G2","mode":MODE,"manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,
        "admission_receipt_sha256":sha(ar),"train_sha256":refs["train"]["sha256"],"validation_sha256":refs["validation"]["sha256"],
        "train_bytes":refs["train"]["bytes"],"validation_bytes":refs["validation"]["bytes"],"counts":counts,"sources":sources,
        "config":{"train_cap_per_language":{"ru":a.quota,"en":a.quota},"validation_percent":native_receipt["config"]["validation_percent"],
                  "seed":native_receipt["config"]["seed"]},"policy":POLICY,
        "dedup_work":{"native_g2_receipt_sha256":native_ref["sha256"],"native_dedup_work":native_receipt["dedup_work"],
          "native_quota_policy":native_receipt["policy"]["quota"],"domain_train_lexical_tokens":native_receipt["domain_train_lexical_tokens"],
          "shortfall_per_language":{l:a.quota-counts["train"]["lexical_tokens"][l] for l in ("ru","en")},
          "cross_split_overlap":0,"dev_holdout_overlap_both_splits":0,
          "group_semantics":"global distinct family IDs; per-source distinct family IDs may overlap"}}
    i._exclusive_file(dst/"process_receipt.json",i.canonical(receipt))
    for split in ("train","validation"):
        check(L.native.digest(dst/(split+".jsonl"))==refs[split],"handoff split changed")
    return receipt

def inventory(root):
    result={}
    for folder,names in ((HANDOFF,{"train.jsonl","validation.jsonl","process_receipt.json"}),
         (EVIDENCE,{"admission_receipt.json"}|{f+"."+k+".json" for f in SOURCE_FAMILIES.values() for k in ("license","admission")})):
        with i.safe_directory(root/folder) as d:
            check({x.name for x in d.iterdir()}==names,"mixed handoff inventory mismatch")
            for name in sorted(names):
                result[folder+"/"+name]=L.native.digest(d/name)
    return result
