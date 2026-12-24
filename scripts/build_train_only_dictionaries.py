#!/usr/bin/env python3
"""Private RU/EN dictionary frequency candidates from a pinned G2 TRAIN split.
No FrequencyWords, legacy dictionaries, legacy positive overlays, or validation reads.
"""
from collections import Counter
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import zipfile

from build_en_dictionary_pilot import PINNED_SCOWL, valid as en_valid, list_from_ps
from build_ru_dictionary_pilot import PINS as RU_PINS, DAWG_PATH, META_PATH, ONE, STRICT
from audit_release_dictionary_provenance import load_ps_list

ROOT = Path(__file__).resolve().parents[1]
PINS = {"us": PINNED_SCOWL["us"], "gb": PINNED_SCOWL["gb"],
        "dictionary_wheel": RU_PINS["dictionary_wheel"], "reader_wheel": RU_PINS["reader_wheel"]}
MODES = {"real-unpc-large-pilot", "mixed-approved-clean-corpus-v1",
         "real-tatoeba-common-voice-diagnostic", "synthetic-unpc-large-pilot"}
TOK_RU = re.compile(r"[а-я]+(?:-[а-я]+)*\Z")
TOK_EN = re.compile(r"[a-z]+(?:[-'][a-z]+)*\Z")
SHA = re.compile(r"[a-f0-9]{64}\Z")
REFERENCE_TOKENS = 100_000_000
# Prevent a tiny pilot from artificially amplifying every observed hapax.
MIN_DENOMINATOR = 1_000_000
ROW_LIMIT = 256 * 1024
RECEIPT_LIMIT = 16 * 1024 * 1024


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def canonical(o):
    return json.dumps(o, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode() + b"\n"


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def read_json(p, pin):
    check(SHA.fullmatch(pin) and pin != "0"*64, "invalid externally pinned digest")
    check(p.is_file() and not p.is_symlink() and 0 < p.stat().st_size <= RECEIPT_LIMIT, "metadata file outside bounds")
    raw = p.read_bytes()
    check(hashlib.sha256(raw).hexdigest() == pin, "metadata digest mismatch")
    obj = json.loads(raw)
    check(canonical(obj) == raw, "metadata must be canonical JSON")
    return obj


def check_private(p):
    resolved = p.resolve()
    check(not resolved.is_relative_to(ROOT) and not p.is_symlink(), "private path must be outside repository and non-symlink")
    return resolved


def verify_scope(rec, receipt_pin, scope, config):
    check(scope == {
        "schema_version": 1, "scope": "private-train-only-dictionary-diagnostic",
        "g2_receipt_sha256": receipt_pin, "train_sha256": rec["train_sha256"],
        "manifest_sha256": rec["manifest_sha256"], "g2_scope_sha256": rec["scope_sha256"],
        "lexical_inputs": PINS, "frequency_policy": config,
        "dictionary_training_diagnostic_allowed": True,
        "production_replacement_allowed": False, "distribution_allowed": False,
        "model_training_allowed": False,
    }, "dictionary diagnostic scope mismatch")


def read_train(g2, receipt_pin):
    """Read only receipt and train.jsonl, never touch validation.jsonl."""
    rec = read_json(g2/"process_receipt.json", receipt_pin)
    check(rec.get("schema_version") == 1 and rec.get("stage") == "G2" and rec.get("mode") in MODES,
          "unsupported G2 mode")
    check(rec.get("policy", {}).get("real_product_decontamination") is False,
          "unknown G2 decontamination scope")
    for key in ("train_sha256", "validation_sha256", "manifest_sha256", "scope_sha256"):
        check(isinstance(rec.get(key), str) and SHA.fullmatch(rec[key]) and rec[key]!="0"*64, "invalid G2 digest")
    source_map = {}
    for src in rec["sources"]:
        key=(src["source_id"],src["revision"])
        check(key not in source_map, "duplicate source identity")
        source_map[key]=src
    check(bool(source_map), "missing admitted sources")
    counters={"ru":Counter(),"en":Counter()}
    src_counts={k:Counter() for k in source_map}
    families=set()
    seen=set()
    h=hashlib.sha256()
    n=0
    size=0
    train=g2/"train.jsonl"
    check(train.is_file() and not train.is_symlink() and train.stat().st_size==rec["train_bytes"], "train byte count mismatch")
    with train.open("rb") as stream:
        while raw:=stream.readline(ROW_LIMIT+1):
            check(len(raw)<=ROW_LIMIT and raw.endswith(b"\n"), "invalid line length")
            size+=len(raw); n+=1;h.update(raw)
            check(size<=rec["train_bytes"] and n<=rec["counts"]["train"]["records"], "train over receipt cap")
            row=json.loads(raw)
            check(canonical(row)==raw and row["split"]=="train", "noncanonical or non-train row")
            key=(row["source_id"],row["revision"])
            check(key in source_map and row["lang"] in counters, "unknown source/language")
            identity=(*key,row["doc_id"],row["lang"])
            check(identity not in seen, "duplicate train document")
            seen.add(identity); families.add(row["family_id"])
            sh=row["source_sha256"]
            check(isinstance(sh,str) and SHA.fullmatch(sh) and sh!="0"*64, "invalid source artifact hash")
            if "artifact_sha256" in source_map[key]:
                check(sh in source_map[key]["artifact_sha256"], "unadmitted artifact")
            runs=row["token_runs"]; tokens=row["tokens"]
            check(isinstance(runs,list) and runs and all(isinstance(r,list) and r for r in runs)
                  and [w for run in runs for w in run]==tokens, "token run mismatch")
            src_counts[key]["records"]+=1
            for w in tokens:
                check(isinstance(w,str) and 1<=len(w)<=28, "invalid normalized token")
                lang="ru" if TOK_RU.fullmatch(w) else "en" if TOK_EN.fullmatch(w) else None
                check(lang is not None, "invalid token script or normalization")
                counters[lang][w]+=1;src_counts[key][lang]+=1
    check(h.hexdigest()==rec["train_sha256"] and size==rec["train_bytes"], "train content hash mismatch")
    totals={l:sum(counters[l].values()) for l in counters}
    check(all(totals.values()), "both languages must have train tokens")
    expected=rec["counts"]["train"]
    check(n==expected["records"] and len(families)==expected["groups"] and
          {"ru":totals["ru"],"en":totals["en"],"total":sum(totals.values())}==expected["lexical_tokens"],
          "train totals mismatch")
    for key,src in source_map.items():
        obs=src_counts[key]; exp=src["train"]
        check(obs["records"]==exp["records"] and
              {"ru":obs["ru"],"en":obs["en"],"total":obs["ru"]+obs["en"]}==exp["lexical_tokens"],
              "per-source train count mismatch")
    return rec,counters,totals


def weight(n, total, reference=REFERENCE_TOKENS):
    # Fixed independent per-language normalization; no legacy rank/count input.
    check(type(n) is int and n>=0 and type(total) is int and total>0 and reference>0,"invalid frequency")
    if n==0:
        return 1
    denominator=max(total,MIN_DENOMINATOR)
    return max(1,min(2**31-1,(n*reference+denominator//2)//denominator))


def ru_valid(w):
    return len(w)<=32 and (w in ONE or STRICT.fullmatch(w) is not None)


def select_words(lexicon, counts, total, cap, valid, blocked, *, folded_ru=False):
    """Rank observed licensed membership; fill remaining space deterministically."""
    words=sorted({w for w in lexicon if valid(w) and w not in blocked})
    lexset=set(words)
    observed={}
    for w in words:
        # G2 folds ё. Do not copy ambiguous observed е frequency into every ё
        # form when both spellings exist; preserve such membership at weight 1.
        key=w.replace("ё","е") if folded_ru else w
        n=counts.get(key,0) if key==w or key not in lexset else 0
        if n:
            observed[w]=weight(n,total)
    ranked=sorted(observed.items(),key=lambda x:(-x[1],x[0]))[:cap]
    chosen={w for w,_ in ranked}
    need=min(cap-len(ranked),len(words)-len(chosen))
    if need:
        remainder=[w for w in words if w not in chosen]
        # Uniform ordinal sample, as the earlier morphology-only fallback,
        # not legacy frequency ordering or any benchmark-dependent selection.
        ranked.extend((remainder[i*len(remainder)//need],1) for i in range(need))
    ranked.sort(key=lambda x:(-x[1],x[0]))
    return ranked,{"lexical_membership":len(words),"observed_membership":len(observed),
                   "observed_selected":sum(w in observed for w,_ in ranked),
                   "unobserved_selected":sum(w not in observed for w,_ in ranked)}


def extract_ru(wheel,reader):
    with tempfile.TemporaryDirectory() as d:
        path=Path(d)/"words.dawg"
        with zipfile.ZipFile(wheel) as z:
            path.write_bytes(z.read(DAWG_PATH))
            meta=dict(json.loads(z.read(META_PATH)))
        check(meta["source"]=="opencorpora.org" and str(meta["source_revision"])=="417150","unexpected OpenCorpora metadata")
        sys.path.insert(0,str(reader.resolve()))
        from dawg_python import RecordDAWG
        try:
            return set(RecordDAWG(">HH").load(path).iterkeys())
        finally:
            sys.path.pop(0)


def write_dict(p,rows):
    with p.open("xb") as f:
        with gzip.GzipFile(filename="",fileobj=f,mode="wb",mtime=0) as gz:
            for w,n in rows:
                gz.write(f"{w} {n}\n".encode())
    return {"bytes":p.stat().st_size,"sha256":digest(p),"words":len(rows)}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--g2",required=True,type=Path)
    parser.add_argument("--g2-receipt-sha256",required=True)
    for k in PINS:
        parser.add_argument("--"+k.replace("_","-"),required=True,type=Path)
    parser.add_argument("--scope",type=Path)
    parser.add_argument("--scope-sha256")
    parser.add_argument("--out",required=True,type=Path)
    a=parser.parse_args()
    check_private(a.g2);out=check_private(a.out);check(not out.exists(),"output already exists")
    check(not out.is_relative_to(a.g2.resolve()),"output inside input")
    for k,pin in PINS.items():
        check(digest(getattr(a,k))==pin,"unexpected lexical input hash")
    rec0=read_json(a.g2/"process_receipt.json",a.g2_receipt_sha256)
    config={"reference_tokens":REFERENCE_TOKENS,"minimum_denominator":MIN_DENOMINATOR,
            "ru_cap":450000,"en_cap":120000,"membership_only":True,"yo_policy":"canonical_if_present"}
    if rec0.get("mode")=="synthetic-unpc-large-pilot":
        check(a.scope is None and a.scope_sha256 is None,"synthetic mode must not consume real approval")
        scope_pin=None
    else:
        check(a.scope is not None and a.scope_sha256 is not None,"real G2 requires distinct dictionary diagnostic admission")
        check_private(a.scope);scope=read_json(a.scope,a.scope_sha256)
        verify_scope(rec0,a.g2_receipt_sha256,scope,config);scope_pin=a.scope_sha256
    rec,counts,totals=read_train(a.g2,a.g2_receipt_sha256)
    check(canonical(rec)==canonical(rec0),"G2 receipt changed")
    ps=(ROOT/"scripts/build_dicts.ps1").read_text(encoding="utf-8-sig")
    blocked={"ru":set(load_ps_list(ps,"blockedTyposRu")),
             "en":set(load_ps_list(ps,"blockedTyposEn"))}
    en_words={w.strip().lower() for p in (a.us,a.gb) for w in p.read_text(encoding="utf-8").splitlines()}
    # No legacy positives or unlicensed corpus OOV additions.
    ru_words=extract_ru(a.dictionary_wheel,a.reader_wheel)
    rows_ru,stats_ru=select_words(ru_words,counts["ru"], totals["ru"],config["ru_cap"],ru_valid,blocked["ru"],folded_ru=True)
    rows_en,stats_en=select_words(en_words,counts["en"], totals["en"],config["en_cap"],en_valid,blocked["en"])
    check(all((rows_ru,rows_en)),"empty dictionary output")
    check(digest(a.g2/"process_receipt.json")==a.g2_receipt_sha256,"receipt changed during build")
    for k,pin in PINS.items():
        check(digest(getattr(a,k))==pin,"lexical input changed during build")
    out.mkdir(mode=0o700,parents=True,exist_ok=False)
    results={"ru":write_dict(out/"ru_dict.txt.gz",rows_ru),"en":write_dict(out/"en_dict.txt.gz",rows_en)}
    receipt={"status":"diagnostic_only_not_release","mode":rec["mode"],"g2_receipt_sha256":a.g2_receipt_sha256,
             "train_sha256":rec["train_sha256"],"g2_manifest_sha256":rec["manifest_sha256"],
             "g2_scope_sha256":rec["scope_sha256"],"dictionary_scope_sha256":scope_pin,
             "validation_read":False,"frequencywords_used":False,"legacy_dictionary_used":False,
             "positive_legacy_overlays_used":False,"lexical_inputs":PINS,
             "policy":config,"train_lexical_tokens":totals,
             "builder_sha256":digest(Path(__file__)),
             "blocked_rules_sha256":digest(ROOT/"scripts/build_dicts.ps1"),
             "stats":{"ru":stats_ru,"en":stats_en},"outputs":results,
             "model_training_allowed":False,"production_replacement_allowed":False,"distribution_allowed":False}
    (out/"dictionary_receipt.json").write_bytes(canonical(receipt))
    print(canonical(receipt).decode(),end="")


if __name__=="__main__":
    main()
