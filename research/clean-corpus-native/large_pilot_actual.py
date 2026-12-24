"""Separate post-acquisition UNPC schema gate and private pilot runner.

The original adapter, packet, receipts and acquisition capture remain unchanged.
No issuer, downloader, model training, production replacement or distribution.
Only externally pinned reviewed format and owner processing approvals can admit
the revised parser. A metadata preflight does not open the corpus or prior rows.
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from collections import Counter

import large_pilot as L

i, g2, g3, native, p = L.i, L.g2, L.g3, L.native, L.p
check, sha = L.check, L.sha
REAL, BASE, PACKET_SHA = L.REAL, L.BASE, L.PACKET_SHA
MAX_OUTER, QFILE, DONE = L.MAX_OUTER, L.QFILE, L.DONE
private, formal_doc_id, formal_family = L.private, L.formal_doc_id, L.formal_family
open_verified, load_prior, audit_splits = L.open_verified, L.load_prior, L.audit_splits
diagnostic, output_inventory = L.diagnostic, L.output_inventory

LAYOUT = "opus-unpc-raw-xml-xces-actual-path-symbol-v2"
REVIEW_DECISION = "independently-reviewed-unpc-actual-schema-after-acquisition"
FORMAT_DECISION = "owner-approved-unpc-actual-format-processing-after-review"
NEW_FILES = ("unpc_opus_actual.py", "large_pilot_actual.py")
REVIEW_FIELDS = (
    "schema_version", "decision", "mode", "packet_sha256", "manifest_sha256",
    "original_review_sha256", "acquisition_consent_sha256",
    "prior_combined_receipt_sha256", "original_actual_byte_authorization_sha256",
    "original_reviewed_code", "new_reviewed_code", "symbol_schema_evidence_sha256",
    "layout_contract", "review_commit", "reviewed_at_utc",
)
EVIDENCE_FIELDS = (
    "schema_version", "mode", "packet_sha256", "manifest_sha256",
    "actual_member_sha256", "layout_contract", "metadata_only",
    "observed_at_utc", "observations", "primary_source_refs",
)
FORMAT_FIELDS = (
    "schema_version", "decision", "mode", "packet_sha256", "manifest_sha256",
    "original_actual_byte_authorization_sha256", "actual_schema_review_sha256",
    "prior_combined_receipt_sha256", "layout_contract", "config",
    "allowed_scope", "denied_scope", "approved_at_utc",
)
DENIED = [*L.DENIED, "G4", "neural_training", "external_publication"]

def new_code_map():
    return {name: native.digest(L.HERE/name) for name in NEW_FILES}

class ActualAdmission(L.Admission):
    """The original gate is always evaluated first; the format gate is additive."""
    def __init__(self, manifest, *, review, review_sha, acquisition, acquisition_sha,
                 authorization, authorization_sha, schema_review, schema_review_sha,
                 schema_evidence, schema_evidence_sha, format_consent, format_consent_sha):
        super().__init__(manifest, mode=REAL, review=review, review_sha=review_sha,
                         acquisition=acquisition, acquisition_sha=acquisition_sha,
                         authorization=authorization, authorization_sha=authorization_sha)
        self.original_authorization_sha = self.admission_sha256
        self.new_codes = new_code_map()
        evidence_path = private(schema_evidence)
        for metadata_path in (schema_review, schema_evidence, format_consent):
            mp=private(metadata_path)
            check(not mp.is_relative_to(self.root/"raw") and not mp.is_relative_to(self.root/"xml"),
                  "metadata inside raw member tree")
        rev, rev_raw, rev_path = L.read_pinned(schema_review, schema_review_sha)
        i.sha(schema_evidence_sha, "external schema evidence SHA-256")
        evidence_raw = i.safe_read(evidence_path, i.MAX_METADATA)
        check(bool(evidence_raw.strip()) and sha(evidence_raw)==schema_evidence_sha,
              "schema evidence digest mismatch")
        observed_schema=i.json_value(evidence_raw,"actual symbol schema evidence")
        check(i.canonical(observed_schema)==evidence_raw,"schema evidence must be canonical JSON")
        i.exact(observed_schema,EVIDENCE_FIELDS,"actual symbol schema evidence")
        check(type(observed_schema["schema_version"]) is int and observed_schema["schema_version"]==1 and
              observed_schema["mode"]==REAL and observed_schema["packet_sha256"]==PACKET_SHA and
              observed_schema["manifest_sha256"]==self.manifest_sha and
              observed_schema["actual_member_sha256"]=={role:ref["sha256"] for role,ref in self.m["members"].items()} and
              observed_schema["layout_contract"]==LAYOUT and observed_schema["metadata_only"] is True and
              type(observed_schema["observations"]) is dict and bool(observed_schema["observations"]) and
              type(observed_schema["primary_source_refs"]) is list and bool(observed_schema["primary_source_refs"]),
              "symbol evidence identity/scope/schema mismatch")
        observed_at=L.utc(observed_schema["observed_at_utc"])
        check(all(observed_at>=L.utc(ref["retrieved_at_utc"]) for ref in self.m["members"].values()),
              "schema observation predates actual acquisition")
        consent, consent_raw, consent_path = L.read_pinned(format_consent, format_consent_sha)
        all_paths = [x[0] for x in self.evidence]+[rev_path,evidence_path,consent_path]
        check(len(set(all_paths))==len(all_paths), "review, schema evidence and owner format consent must be separate")
        check(not any(pth.is_relative_to(self.root/"raw") or pth.is_relative_to(self.root/"xml")
                      for pth in (rev_path,evidence_path,consent_path)), "format metadata inside raw member tree")
        i.exact(rev,REVIEW_FIELDS,"post-acquisition schema review")
        check(type(rev["schema_version"]) is int and rev["schema_version"]==1 and
              rev["decision"]==REVIEW_DECISION and rev["mode"]==REAL and
              rev["packet_sha256"]==PACKET_SHA and rev["manifest_sha256"]==self.manifest_sha and
              rev["original_review_sha256"]==review_sha and rev["acquisition_consent_sha256"]==acquisition_sha and
              rev["prior_combined_receipt_sha256"]==L.PRIOR_REAL_SHA and
              rev["original_actual_byte_authorization_sha256"]==authorization_sha and
              rev["original_reviewed_code"]==self.codes and rev["new_reviewed_code"]==self.new_codes and
              rev["symbol_schema_evidence_sha256"]==schema_evidence_sha and rev["layout_contract"]==LAYOUT and
              type(rev["review_commit"]) is str and re.fullmatch("[0-9a-f]{40}",rev["review_commit"]) and
              rev["review_commit"]!="0"*40, "post-acquisition schema review mismatch")
        reviewed=L.utc(rev["reviewed_at_utc"])
        check(observed_at<=reviewed,"review predates schema observation")
        check(all(reviewed>=L.utc(ref["retrieved_at_utc"]) for ref in self.m["members"].values()),
              "schema review predates actual acquisition")
        i.exact(consent,FORMAT_FIELDS,"owner post-review format processing consent")
        check(type(consent["schema_version"]) is int and consent["schema_version"]==1 and
              consent["decision"]==FORMAT_DECISION and consent["mode"]==REAL and
              consent["packet_sha256"]==PACKET_SHA and consent["manifest_sha256"]==self.manifest_sha and
              consent["original_actual_byte_authorization_sha256"]==authorization_sha and
              consent["actual_schema_review_sha256"]==schema_review_sha and
              consent["prior_combined_receipt_sha256"]==L.PRIOR_REAL_SHA and
              consent["layout_contract"]==LAYOUT and consent["config"]==L.REAL_CONFIG and
              consent["allowed_scope"]==L.ALLOWED and consent["denied_scope"]==DENIED,
              "format processing consent scope mismatch")
        # The old actual-byte authorization was already verified, including its chronology.
        old_auth=i.json_value(self.evidence[2][1],"original actual-byte authorization")
        approved=L.utc(consent["approved_at_utc"])
        check(approved>reviewed and approved>=L.utc(old_auth["approved_at_utc"]),
              "format consent must follow independent schema review and original authorization")
        self.schema_review_sha=schema_review_sha
        self.schema_evidence_sha=schema_evidence_sha
        self.format_evidence=((rev_path,rev_raw),(evidence_path,evidence_raw),(consent_path,consent_raw))
        self.admission_sha256=format_consent_sha
        self.unchanged()

    def validate_row(self,row,fields):
        if row.get("source_id")!=self.un_source:
            return super().validate_row(row,fields)
        key=(row.get("source_id"),row.get("revision"))
        check(key in self.index,"unknown actual formal source revision")
        roles=self.index[key][0]
        check(row.get("lang") in roles and row.get("source_sha256")==roles[row["lang"]],
              "actual formal source member identity mismatch")
        i.exact(row,fields | {"publisher_doc","sentence_id","publisher_symbol",
                             "publisher_base_symbol","alignment_sha256"},"actual UNPC row")
        base=self.parser.base_symbol(row["publisher_symbol"])
        check(base==row["publisher_base_symbol"] and
              row["alignment_sha256"]==self.m["members"]["alignment"]["sha256"] and
              row["doc_id"]==formal_doc_id(row["publisher_doc"],row["sentence_id"]) and
              row["family_id"]==formal_family(base),"actual UNPC publisher/base identity mismatch")

    def unchanged(self):
        super().unchanged()
        check(new_code_map()==self.new_codes,"additional reviewed code changed")
        for path,raw in self.format_evidence:
            check(i.safe_read(path,max(i.MAX_METADATA,len(raw)))==raw,"additional pinned metadata changed")

    def format_lineage(self):
        return {"original_actual_byte_authorization_sha256":self.original_authorization_sha,
                "actual_schema_review_sha256":self.schema_review_sha,
                "symbol_schema_evidence_sha256":self.schema_evidence_sha,
                "format_processing_consent_sha256":self.admission_sha256,
                "layout_contract":LAYOUT,"new_reviewed_code":self.new_codes}


def preflight(manifest, prior_root, **kwargs):
    a=ActualAdmission(manifest,**kwargs)
    prior,raw=L.get_json(private(prior_root)/L.PRIOR_FILE)
    check(sha(raw)==a.m["prior_combined_receipt_sha256"] and prior.get("state")=="complete" and
          prior.get("mode")==L.PRIOR_REAL_MODE and prior.get("training_allowed") is False and
          prior.get("distribution_allowed") is False and prior.get("production_replacement_allowed") is False,
          "prior receipt metadata mismatch")
    a.unchanged()
    return {"mode":REAL,"state":"metadata_valid_only_no_data_processed",
            "manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,**a.format_lineage()}


def prepare_g1(admission,out):
    """Private fresh G1, byte-verified prior rows and streaming admitted UNPC."""
    prior=admission.prior_r1
    root=admission.root
    m=admission.m
    target=out/"g1"
    target.mkdir(mode=0o700,exist_ok=False)
    stats={}
    rejected=Counter()
    accepted=Counter()
    eligible=Counter()
    input_rows=Counter()
    roles={l:m["members"][l+"_raw"]["sha256"] for l in ("ru","en")}
    align=m["members"]["alignment"]["sha256"]
    formal_rev=admission.manifest_sha
    seen_prior=0
    with tempfile.TemporaryDirectory(prefix=".unpc-join-",dir=out.parent) as temp, \
         contextlib.ExitStack() as stack, \
         (target/"intake.jsonl").open("xb") as dest:
        f=stack.enter_context(i.safe_input(admission.prior_path))
        copied_sha=hashlib.sha256()
        copied_bytes=0
        while True:
            raw=f.readline(g2.MAX_LINE_BYTES+1)
            if not raw:break
            check(len(raw)<=g2.MAX_LINE_BYTES and raw.endswith(b"\n"),"invalid prior row length/terminator")
            copied_sha.update(raw)
            copied_bytes+=len(raw)
            check(copied_bytes<=prior["intake_bytes"],"prior intake byte bound exceeded")
            dest.write(raw)
            seen_prior+=1
        check(seen_prior==prior["accepted_records"] and copied_bytes==prior["intake_bytes"] and
              copied_sha.hexdigest()==prior["intake_sha256"],"exact copied prior G1 identity changed")
        rs=stack.enter_context(open_verified(root,m["members"]["ru_raw"]))
        es=stack.enter_context(open_verified(root,m["members"]["en_raw"]))
        xs=stack.enter_context(open_verified(root,m["members"]["alignment"]))
        for rec in admission.parser.iter_records(rs,es,xs,Path(temp)/"unpc.sqlite",
                 max_families=admission.config["max_families"],
                 selection_seed=admission.config["selection_seed"],stats=stats):
            i.exact(rec,("lang","publisher_doc","sentence_id","publisher_symbol","publisher_base_symbol","family_id","text"),"UNPC record")
            lang=rec["lang"]
            check(lang in roles,"invalid aligned language")
            # Publisher IDs from fixture intentionally use non-real synthetic
            # symbols; real mode refuses them, fixture mode refuses real symbols.
            synthetic_marker="SYNTH" in rec["publisher_symbol"].upper()
            check(not synthetic_marker and
                  rec["publisher_base_symbol"]==admission.parser.base_symbol(rec["publisher_symbol"]) and
                  rec["family_id"]==admission.parser.family_id(rec["publisher_base_symbol"]),
                  "real/synthetic symbol or parser family mismatch")
            input_rows[lang]+=1
            check(sum(input_rows.values())<=admission.config["max_formal_records"],
                  "formal preselected candidate record limit exceeded; new review required")
            text=rec["text"]
            if p.QUOTE.search(text) or p.PRIVATE.search(text):
                rejected[(lang,"potential_quote_or_personal_text")]+=1
                continue
            tokens,runs,reason,_=g2.normalize(text,lang)
            if reason:
                rejected[(lang,reason)]+=1
                continue
            counts=g2.lexical_counts(tokens)
            if counts["total"]!=counts[lang]:
                rejected[(lang,"mixed_or_non_declared_language")]+=1
                continue
            eligible[lang]+=counts[lang]
            check(eligible[lang]<=admission.config["max_formal_eligible_tokens_per_language"],
                  "formal preselected candidate token limit exceeded; do not truncate a family")
            row={"source_id":admission.un_source,"revision":formal_rev,
                 "doc_id":formal_doc_id(rec["publisher_doc"],rec["sentence_id"]),
                 "family_id":formal_family(rec["publisher_base_symbol"]),"lang":lang,
                 "text":text,"source_sha256":roles[lang],
                 "publisher_doc":rec["publisher_doc"],"sentence_id":rec["sentence_id"],
                 "publisher_symbol":rec["publisher_symbol"],"publisher_base_symbol":rec["publisher_base_symbol"],"alignment_sha256":align}
            payload=i.canonical(row)
            check(len(payload)<=g2.MAX_LINE_BYTES,"G1 row exceeds line bound")
            dest.write(payload); accepted[lang]+=1
        dest.flush();os.fsync(dest.fileno())
    check(all(accepted[l]>0 for l in ("ru","en")),"no eligible formal source in one language")
    check(sum(input_rows.values())==sum(accepted.values())+sum(rejected.values()),"formal G1 accounting mismatch")
    check(all(stats.get("emitted_records",{}).get(l)==input_rows[l] for l in ("ru","en")),"parser record accounting mismatch")
    source={"source_id":admission.un_source,"revision":formal_rev,"adapter":"opus_unpc_actual_raw_xces",
            "snapshot_sha256":formal_rev,"license_sha256":m["license_evidence"]["sha256"],
            "artifacts":[{"role":k,"sha256":v["sha256"],"bytes":v["bytes"]} for k,v in sorted(m["members"].items())],
            "input_records":sum(input_rows.values()),"accepted_records":sum(accepted.values()),
            "rejected_records":sum(rejected.values()),
            "rejections":{l+":"+reason:n for (l,reason),n in sorted(rejected.items())},
            "publisher_observations":{"parser":stats,"input_rows":dict(input_rows),
                                      "accepted_rows":dict(accepted),"eligible_tokens":dict(eligible),
                                      "domain":"formal"}}
    size,digest=i.file_digest(target/"intake.jsonl",i.MAX_DECODED)
    sources=prior["sources"]+[source]
    r1={"schema_version":1,"stage":"G1","mode":admission.mode,"manifest_sha256":admission.manifest_sha,
        "scope_sha256":admission.admission_sha256,"intake_sha256":digest,"intake_bytes":size,
        "sources":sources,**{k:sum(x[k] for x in sources) for k in ("accepted_records","rejected_records","input_records")}}
    check(r1["input_records"]<=g2.MAX_RECORDS,"G1 input exceeds native limit")
    i._exclusive_file(target/"intake_receipt.json",i.canonical(r1))
    admission.r1=r1
    admission.index={**admission.prior_index,(admission.un_source,formal_rev):(roles,source["accepted_records"])}
    return r1


def run(manifest,prior_root,output,**kwargs):
    a=ActualAdmission(manifest,**kwargs)
    mode=REAL
    a.unchanged()
    actual_parser=importlib.import_module("unpc_opus_actual")
    check(Path(actual_parser.__file__).resolve()==(L.HERE/"unpc_opus_actual.py").resolve(),
          "actual parser module path mismatch")
    a.parser=actual_parser
    prior_root=private(prior_root)
    output=private(output)
    check(not output.is_relative_to(a.root) and not output.is_relative_to(prior_root),"output inside private inputs")
    a.unchanged()
    load_prior(a,prior_root)
    dev=p.dev_cases()
    a.dev_five=p.dev_blocklist(dev);a.dev_exact=p.dev_exact_hashes(dev)
    output=native.make_root(output)
    r1=prepare_g1(a,output)
    r2=g2.run(output/"g1",output/"g2",posting_limit=a.config["posting_limit"],
              max_db_bytes=a.config["max_g2_db_bytes"],validation_percent=a.config["validation_percent"],
              blocked_5grams=a.dev_five,pilot=a)
    a.validate_g2(r2)
    audit=audit_splits(output,r2,a)
    r3=g3.run(output/"g2",output/"g3",pilot=a)
    report={"schema_version":1,"mode":mode,"manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,**a.format_lineage(),
            "Q0":{"source_receipts":r1["sources"],"raw_formal_members_pinned":True,
                  "prior_pre_split_rows_reused":a.prior_r1["accepted_records"],"privacy_and_rights_certified":False},
            "Q1":audit,"Q2":diagnostic(output,r3,dev),"config":a.config,
            "domain_policy":"formal UNPC is explicitly metered; conversational Tatoeba/CV separately capped; mixed output is diagnostic only",
            "training_allowed":False,"morphology_allowed":False,"distribution_allowed":False,
            "production_replacement_allowed":False,"real_corpus_downloaded_by_tool":False}
    i._exclusive_file(output/QFILE,i.canonical(report))
    binary=r3["status"]=="complete"
    outputs=output_inventory(output,binary=binary)
    check(outputs["g1/intake.jsonl"]["sha256"]==r1["intake_sha256"]==r2["intake_sha256"] and
          outputs["g1/intake_receipt.json"]["sha256"]==r2["intake_receipt_sha256"] and
          outputs["g2/process_receipt.json"]["sha256"]==r3["process_receipt_sha256"] and
          all(outputs["g2/"+s+".jsonl"]["sha256"]==r2[s+"_sha256"]==r3[s+"_sha256"] for s in ("train","validation")) and
          all(r["manifest_sha256"]==a.manifest_sha and r["scope_sha256"]==a.admission_sha256 for r in (r1,r2,r3)),
          "stage receipt lineage mismatch")
    check(set(r3["artifacts"])=={k.split("/",1)[1] for k in outputs if k.startswith("g3/") and
                                    not k.endswith("/ngram_receipt.json")} and
          all(all(v[k]==outputs["g3/"+name][k] for k in ("bytes","sha256")) for name,v in r3["artifacts"].items()),
          "G3 output identity mismatch")
    a.unchanged()
    L.recheck_evidence(a.prior_evidence,a.codes)
    check(i.file_digest(a.prior_path,limit=i.MAX_DECODED)==(a.prior_r1["intake_bytes"],a.prior_r1["intake_sha256"]),
          "prior data changed before commit")
    for ref in a.m["members"].values():
        with i.safe_input(a.root/ref["path"]) as f:
            check(i._digest(f,MAX_OUTER)==(ref["bytes"],ref["sha256"]),"formal member changed before commit")
    a.unchanged()
    done={"schema_version":1,**a.format_lineage(),"state":"complete" if binary else "diagnostic_blocked","mode":mode,
          "base_commit":BASE,"source_packet_sha256":PACKET_SHA,"manifest_sha256":a.manifest_sha,
          "scope_sha256":a.admission_sha256,"prior_combined_receipt_sha256":a.m["prior_combined_receipt_sha256"],
          "config":a.config,"code":a.codes,"toolchain":native.toolchain(),"outputs":outputs,
          "training_allowed":False,"morphology_allowed":False,"distribution_allowed":False,
          "production_replacement_allowed":False,"closed_release_test_accessed":False}
    i._exclusive_file(output/DONE,i.canonical(done))
    check(output_inventory(output,committed=True,binary=binary)==outputs and
          i.safe_read(output/DONE)==i.canonical(done),"post-commit inventory mismatch")
    return done




def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    for name in ("preflight","run"):
        x=sub.add_parser(name)
        x.add_argument("--mode",required=True,choices=(REAL,))
        x.add_argument("--manifest",required=True,type=Path)
        x.add_argument("--prior",required=True,type=Path)
        for key in ("review","acquisition","authorization","schema-review","schema-evidence","format-consent"):
            x.add_argument("--"+key,required=True,type=Path)
            x.add_argument("--"+key+"-sha",required=True)
        if name=="run":
            x.add_argument("--output",required=True,type=Path)
    args=parser.parse_args(argv)
    kwargs={k:v for k,v in vars(args).items() if k not in ("command","mode","manifest","prior","output")}
    try:
        result=(preflight(args.manifest,args.prior,**kwargs) if args.command=="preflight" else
                run(args.manifest,args.prior,args.output,**kwargs))
        print(json.dumps({"mode":result["mode"],"state":result["state"],
                          "manifest_sha256":result["manifest_sha256"],
                          "scope_sha256":result["scope_sha256"],
                          "receipt_sha256":sha(i.canonical(result))},sort_keys=True))
        return 2 if result["state"]=="diagnostic_blocked" else 0
    except Exception:
        print("UNPC actual-format pilot refused; no reusable completed run (permission, source, schema, quota, integrity or output gate)",file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main())
