"""Private mixed-corpus adapter. Metadata preflight and explicit owner scope only.
No acquisition, receipt issuer, distribution, model training, or production writes.
"""
from __future__ import annotations
import argparse
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import sys

import large_pilot as L
import large_pilot_actual as A
import process_mix as mx
import mixed_contract as contract

i,p,g2,g3,native=L.i,L.p,L.g2,L.g3,L.native
check,sha=L.check,L.sha
MODE=contract.MODE
TAT="tatoeba-2026-12-19-attributed-originals-ru-en"
TAT_REV="cabf192be43f7c4407a6b88280a85a9e95cfb86e6001e2201596e8c3aa1eee8d"
TAT_RECEIPT="bb05c3bf76e54388ef990fa5b8d1a5b44f78541d843890f48a4b815b4ce0d26d"
TAT_INTAKE={"sha256":"a957971e4563fb5b1a1e4475e9bc358dd0d226d98d2594f77d3c7a2725377ff4","bytes":509426571}
TAT_ATTRIBUTION={"sha256":"5ba390b2a94f33e188235da4d5032a398ad06ca91acae0bb2b04e28f1a46dce2","bytes":253128207}
TAT_PINS={
 "ru_detailed":["1965eea010b026a1e43664ca85624559a892fea726276242a02e0ddb902103cd",23874095],
 "en_detailed":["78882e1309849bc7e58f3a5e3528588a64d51eb868f670a0ad04e11cf4b4fc62",35058895],
 "ru_base":["42212758288d197af1fac059059da3c5a746e5f2de9fc95c73bf8d9085fff514",6823416],
 "en_base":["0083fd07369b6040d252da49821ed8171e5d4577291cc9b72e3ada4b78d2a953",6813047],
 "ru_cc0":["4ad09c5a2e111966483264a45a9f674bb04a652e887a5fc2c1dfe03ce2f22f56",518547],
 "en_cc0":["5f618742ccf2485934b2f56573d6b4f61bc7a6ccc6e87e0c12ddb6a47f554cfa",1288887],
}
OAS="openassistant-oasst2-train-human-reviewed"
OAS_REV="179dd21fc55192153d94adb0e0ce8f69e222bf75"
OAS_DATA_SHA="9638227b41b0a4fb69afa5d5c4b52e3fb6abfd56c9870d81bae32c9981e769b1"
OAS_ORIGINAL_OWNER="130337f5ad1c181b56100786740ff8aceed3631cbdb57564b0aa2e698e23f5d0"
OAS_OWNER="61fae5907c67b288a945562ad5ff27084d669332cef71ab1480b19f929b1a937"
OAS_ORIGINAL_RECEIPT="8d8575c66f263c209a0900e5834c2629ce83135bd2a1dc915cfd5ae90ea2bcc6"
OAS_RECEIPT="6ffdfa67e044ee33513ce459df6d79a04d4e3366276c1226bdd7b0390730b50b"
OAS_INTAKE={"sha256":"34292a43f85e992c3afd08bc3f34a907125a246a8bc36f6668f89e3d0577e87b","bytes":6923200}
OAS_COLUMNS=["message_id","message_tree_id","text","role","lang","review_count","review_result","deleted","synthetic","tree_state","labels","detoxify"]
PRIMARY_LICENSE={
 "tatoeba-terms.html":{"bytes":88405,"sha256":"58a0cd9fc83cec5bce76a6a5cd62e433ac005dde290eaf457ccdf6f80d9466ac"},
 "tatoeba-downloads.html":{"bytes":316939,"sha256":"5684b088fc7f4713beb4b9f52285c412ceb66b95f9faedf2b8b7638cbf8b0624"},
 "oasst2-publisher-readme.md":{"bytes":10606,"sha256":"52bd472cf3cae04a4b21ecd5316f929741c47d991d4763b041c3a94de072dc31"},
}
CONFIG=dict(train_cap_per_language=5_000_000,source_selection="all_admitted_preloss_pre_split_rows",
  quota_policy=mx.POLICY,seed=g2.SEED,validation_percent=25,posting_limit=16384,max_g2_db_bytes=32*1024**3)
ALLOWED=[*L.ALLOWED,"private_attribution_retention"]
DENIED=list(dict.fromkeys([*A.DENIED,"user_identifier_import","reuse_existing_splits"]))
SOURCES={p.SOURCE:"conversational",L.CV_SOURCE:"conversational",L.UN_SOURCE:"formal",TAT:"conversational",OAS:"conversational"}
MANIFEST_FIELDS=("schema_version","mode","config","unpc_completion_sha256","unpc_manifest_sha256",
  "unpc_format_consent_sha256","attributed_receipt_sha256","oasst_receipt_sha256","oasst_owner_scope_sha256","primary_license_evidence")
OWNER_FIELDS=("schema_version","decision","mode","manifest_sha256","reviewed_code","allowed_scope","denied_scope","approved_at_utc")
QFILE="quality_receipt.json"

def code_map():
    return {**L.code_map(),**A.new_code_map(),**contract.reference_code_map(),
       **{name:native.digest(L.HERE/name) for name in ("mixed_pilot.py","process_mix.py","mixed_contract.py")}}

def safe_meta(path,pin):
    return L.read_pinned(path,pin)

def ref_ok(ref):
    i.exact(ref,("bytes","sha256"),"artifact metadata")
    check(type(ref["bytes"]) is int and 0<ref["bytes"]<=i.MAX_DECODED,"artifact byte bound")
    i.sha(ref["sha256"],"artifact digest")
    return ref

def verify_ref(path,ref):
    check(i.file_digest(path,limit=ref["bytes"])==(ref["bytes"],ref["sha256"]),"pinned artifact mismatch")

def count(v):
    check(type(v) is int and v>=0,"invalid count")
    return v

def diagnostic_flags(r):
    check(r.get("training_allowed") is False and r.get("distribution_allowed") is False and
          r.get("production_replacement_allowed") is False,"diagnostic scope mismatch")

def source_counts(s):
    n=count(s["accepted_records"]); rejected=count(s["rejected_records"])
    check(n>0 and count(s["input_records"])==n+rejected and type(s["rejections"]) is dict and
          sum(count(v) for v in s["rejections"].values())==rejected,"source accounting mismatch")

class Admission:
    def __init__(self,manifest,manifest_sha,owner,owner_sha,unpc_run,prior,tat,oas,oas_scope,license_root,
                 *,unpc_manifest,review,review_sha,acquisition,acquisition_sha,authorization,authorization_sha,
                 schema_review,schema_review_sha,schema_evidence,schema_evidence_sha,format_consent,format_consent_sha):
        self.mode=MODE
        self.manifest_sha=manifest_sha
        self.admission_sha256=owner_sha
        self.quota=CONFIG["train_cap_per_language"]
        self.domain_caps={"formal":self.quota,"conversational":self.quota} # audit only, no domain ceilings in scheduler
        self.source_domains=dict(SOURCES)
        m,mraw,mp=safe_meta(manifest,manifest_sha)
        i.exact(m,MANIFEST_FIELDS,"mixed manifest")
        check(type(m["schema_version"]) is int and m["schema_version"]==1 and m["mode"]==MODE and
              m["config"]==CONFIG and m["attributed_receipt_sha256"]==TAT_RECEIPT and
              m["oasst_receipt_sha256"]==OAS_RECEIPT and m["oasst_owner_scope_sha256"]==OAS_OWNER and
              m["primary_license_evidence"]==PRIMARY_LICENSE and
              m["unpc_format_consent_sha256"]==format_consent_sha,"mixed manifest scope mismatch")
        i.sha(m["unpc_completion_sha256"],"UNPC completed receipt")
        self.codes=code_map()
        o,oraw,op=safe_meta(owner,owner_sha)
        i.exact(o,OWNER_FIELDS,"mixed owner scope")
        check(type(o["schema_version"]) is int and o["schema_version"]==1 and
              o["decision"]=="owner-approved-exact-private-mixed-pre-split-diagnostic" and
              o["mode"]==MODE and o["manifest_sha256"]==manifest_sha and o["reviewed_code"]==self.codes and
              o["allowed_scope"]==ALLOWED and o["denied_scope"]==DENIED and op!=mp,"mixed owner scope mismatch")
        approved=L.utc(o["approved_at_utc"])
        self.old=A.ActualAdmission(unpc_manifest,review=review,review_sha=review_sha,acquisition=acquisition,
             acquisition_sha=acquisition_sha,authorization=authorization,authorization_sha=authorization_sha,
             schema_review=schema_review,schema_review_sha=schema_review_sha,schema_evidence=schema_evidence,
             schema_evidence_sha=schema_evidence_sha,format_consent=format_consent,format_consent_sha=format_consent_sha)
        check(m["unpc_manifest_sha256"]==self.old.manifest_sha and
              approved>=L.utc(i.json_value(self.old.format_evidence[-1][1],"UNPC format consent")["approved_at_utc"]),
              "mixed consent predates UNPC format consent or wrong source manifest")
        self.roots=[L.private(x) for x in (unpc_run,prior,tat,oas)]
        ur,pr,tr,oa=self.roots
        check(len(set(self.roots))==4 and all(not x.is_relative_to(y) for x in self.roots for y in self.roots if x!=y),
              "input roots must be distinct nonnested private folders")
        for path,names in ((tr,{"receipt.json","intake.jsonl","attribution.jsonl"}),
                           (oa,{"diagnostic_receipt.json","intake.jsonl","replay-scope.json"}),
                           (ur/"g1",{"intake.jsonl","intake_receipt.json"}),
                           (pr/"g1",{"intake.jsonl","intake_receipt.json"})):
            with i.safe_directory(path) as d:
                check({f.name for f in d.iterdir()}==names,"unexpected pre-split source inventory")
        done,draw,dp=safe_meta(ur/L.DONE,m["unpc_completion_sha256"])
        diagnostic_flags(done)
        check(done.get("mode")==L.REAL and done.get("state")=="complete" and
              done.get("manifest_sha256")==self.old.manifest_sha and
              done.get("scope_sha256")==self.old.admission_sha256 and
              done.get("code")==self.old.codes and done.get("prior_combined_receipt_sha256")==L.PRIOR_REAL_SHA and
              done.get("config")==L.REAL_CONFIG and done.get("closed_release_test_accessed") is False and
              done.get("morphology_allowed") is False and
              all(done.get(k)==v for k,v in self.old.format_lineage().items()),"UNPC completion lineage mismatch")
        expected_outputs={L.QFILE}|{stage+"/"+name for stage,files in native.STAGES.items() for name in files}
        check(set(done["outputs"])==expected_outputs,"UNPC completed output inventory mismatch")
        for ref in done["outputs"].values():ref_ok(ref)
        r1,r1raw,r1p=safe_meta(ur/"g1/intake_receipt.json",done["outputs"]["g1/intake_receipt.json"]["sha256"])
        i.exact(r1,g2.RECEIPT_FIELDS,"UNPC G1 receipt")
        check(done["outputs"]["g1/intake_receipt.json"]=={"sha256":sha(r1raw),"bytes":len(r1raw)} and
              r1["schema_version"]==1 and r1["stage"]=="G1" and r1["mode"]==L.REAL and
              r1["manifest_sha256"]==self.old.manifest_sha and r1["scope_sha256"]==self.old.admission_sha256,
              "UNPC G1 receipt mismatch")
        un_ref=ref_ok({"sha256":r1["intake_sha256"],"bytes":r1["intake_bytes"]})
        check(done["outputs"]["g1/intake.jsonl"]==un_ref,"UNPC G1 exact bytes mismatch")
        prior_done,prior_raw,prior_p=safe_meta(pr/L.PRIOR_FILE,L.PRIOR_REAL_SHA)
        diagnostic_flags(prior_done)
        check(prior_done.get("mode")==L.PRIOR_REAL_MODE and prior_done.get("state")=="complete","prior state mismatch")
        prior_g1,pgraw,pgp=safe_meta(pr/"g1/intake_receipt.json",prior_done["outputs"]["g1/intake_receipt.json"]["sha256"])
        check(prior_done["outputs"]["g1/intake_receipt.json"]=={"sha256":sha(pgraw),"bytes":len(pgraw)} and
              prior_done["outputs"]["g1/intake.jsonl"]=={"sha256":prior_g1["intake_sha256"],"bytes":prior_g1["intake_bytes"]} and
              prior_g1["sources"]==r1["sources"][:-1] and len(r1["sources"])==3 and
              {s["source_id"] for s in prior_g1["sources"]}=={p.SOURCE,L.CV_SOURCE} and
              r1["sources"][-1]["source_id"]==L.UN_SOURCE,"prior CC0/CV provenance mismatch")
        self.old.prior_sources={s["source_id"]:s for s in prior_g1["sources"]}
        self.sources=list(r1["sources"])
        self.index={}
        for s in self.sources:
            source_counts(s)
            src=s["source_id"]; rev=s["revision"]
            check(rev==s["snapshot_sha256"],"prior/formal revision mismatch")
            roles={x["role"]:x["sha256"] for x in s["artifacts"]}
            check(len(roles)==len(s["artifacts"]),"repeated artifact role")
            for h in roles.values():i.sha(h,"source digest")
            if src==p.SOURCE:
                check(set(roles)=={"ru_cc0","en_cc0","ru_base","en_base"},"CC0 role mismatch")
                langs={l:roles[l+"_cc0"] for l in ("ru","en")}
            elif src==L.CV_SOURCE:
                check(set(roles)=={"ru_text"},"CV role mismatch")
                langs={"ru":roles["ru_text"]}
            else:
                check(rev==self.old.manifest_sha and roles=={k:v["sha256"] for k,v in self.old.m["members"].items()} and
                      s["license_sha256"]==self.old.m["license_evidence"]["sha256"],"formal actual member identity mismatch")
                langs={l:roles[l+"_raw"] for l in ("ru","en")}
            i.sha(s["license_sha256"],"source license evidence")
            self.index[(src,rev)]=(langs,s["accepted_records"])
        for k in ("input_records","accepted_records","rejected_records"):
            check(r1[k]==sum(s[k] for s in self.sources),"UNPC G1 count mismatch")
        self.old.index=dict(self.index)
        t,tx,tp=safe_meta(tr/"receipt.json",TAT_RECEIPT)
        diagnostic_flags(t)
        check(t.get("status")=="diagnostic_complete_not_training" and t.get("source_id")==TAT and
              t.get("revision")==TAT_REV and t.get("license_declaration")=="CC-BY-2.0-FR" and
              t.get("pinned_inputs")==TAT_PINS and
              {"sha256":t["intake_sha256"],"bytes":t["intake_bytes"]}==TAT_INTAKE and
              {"sha256":t["attribution_sha256"],"bytes":t["attribution_bytes"]}==TAT_ATTRIBUTION,
              "attributed Tatoeba source mismatch")
        tat_ls=t["per_language"]; check(set(tat_ls)=={"ru","en"},"attributed language inventory")
        tar={l:count(tat_ls[l]["accepted_records"]) for l in ("ru","en")}
        rej={l+":"+k:count(v) for l,a in tat_ls.items() for k,v in a["rejections"].items()}
        for l in tar:
            check(count(tat_ls[l]["input_records"])==tar[l]+sum(count(v) for v in tat_ls[l]["rejections"].values()),
                  "Tatoeba attribution count mismatch")
        ts={"source_id":TAT,"revision":TAT_REV,"adapter":"tatoeba_attributed_originals",
            "snapshot_sha256":TAT_REV,"license_sha256":sha(i.canonical({"declaration":"CC-BY-2.0-FR","receipt":TAT_RECEIPT})),
            "license_declaration":"CC-BY-2.0-FR","license_evidence_kind":"declaration_binding_not_license_text",
            "artifacts":[{"role":k,"sha256":v[0],"bytes":v[1]} for k,v in sorted(TAT_PINS.items())],
            "input_records":sum(a["input_records"] for a in tat_ls.values()),"accepted_records":sum(tar.values()),
            "rejected_records":sum(rej.values()),"rejections":rej}
        self.index[(TAT,TAT_REV)]=({l:TAT_PINS[l+"_detailed"][0] for l in tar},ts["accepted_records"])
        scope_path=L.private(oas_scope)
        check(scope_path==oa/"replay-scope.json","OASST replay scope outside exact diagnostic root")
        scope_raw=i.safe_read(scope_path)
        check(sha(scope_raw)==OAS_OWNER,"OASST2 original owner scope changed")
        scope=i.json_value(scope_raw,"OASST2 owner scope")
        i.exact(scope,("bytes","distribution_allowed","mode","owner_approval_at_utc",
            "production_replacement_allowed","replay_of_prior_diagnostic_scope_sha256","revision","scope_note",
            "source_sha256","training_allowed"),"OASST replay owner scope")
        check(scope["replay_of_prior_diagnostic_scope_sha256"]==OAS_ORIGINAL_OWNER and
              L.utc(scope["owner_approval_at_utc"])<=approved,"OASST replay prior scope or chronology mismatch")
        check(all(scope.get(k)==v for k,v in {"source_sha256":OAS_DATA_SHA,"revision":OAS_REV,"bytes":63494018,
              "mode":"private_oasst2_diagnostic","training_allowed":False,"distribution_allowed":False,
              "production_replacement_allowed":False}.items()),"OASST2 source scope mismatch")
        a,ax,ap=safe_meta(oa/"diagnostic_receipt.json",OAS_RECEIPT)
        diagnostic_flags(a)
        check(a.get("status")=="diagnostic_complete_not_training" and a.get("source")==OAS and a.get("revision")==OAS_REV and
              a.get("source_sha256")==OAS_DATA_SHA and a.get("source_bytes")==63494018 and
              a.get("scope_sha256")==OAS_OWNER and a.get("read_columns")==OAS_COLUMNS and
              {"sha256":a["intake_sha256"],"bytes":a["intake_bytes"]}==OAS_INTAKE,"OASST2 intake receipt mismatch")
        osrc={"source_id":OAS,"revision":OAS_REV,"adapter":"oasst2_human_train_pre_split",
            "snapshot_sha256":OAS_REV,"license_sha256":"52bd472cf3cae04a4b21ecd5316f929741c47d991d4763b041c3a94de072dc31",
            "license_declaration":"Apache-2.0","license_evidence_kind":"pinned_publisher_readme",
            "artifacts":[{"role":"train_parquet","bytes":63494018,"sha256":OAS_DATA_SHA}],
            "input_records":count(a["input_records"]),"accepted_records":count(a["accepted_records"]),
            "rejected_records":sum(count(v) for v in a["rejections"].values()),"rejections":a["rejections"]}
        source_counts(ts);source_counts(osrc)
        self.index[(OAS,OAS_REV)]=({"ru":OAS_DATA_SHA,"en":OAS_DATA_SHA},osrc["accepted_records"])
        self.sources.extend([ts,osrc])
        check(sum(s["input_records"] for s in self.sources)<=g2.MAX_RECORDS,"mixed G1 row bound")
        self.parts=[(ur/"g1/intake.jsonl",un_ref,r1["accepted_records"]),(tr/"intake.jsonl",TAT_INTAKE,ts["accepted_records"]),
                    (oa/"intake.jsonl",OAS_INTAKE,osrc["accepted_records"])]
        self.attribution=(tr/"attribution.jsonl",TAT_ATTRIBUTION)
        license_root=L.private(license_root)
        check(not any(license_root.is_relative_to(x) or x.is_relative_to(license_root) for x in self.roots+[self.old.root]),
              "primary license evidence root must be distinct")
        with i.safe_directory(license_root) as d:
            check({x.name for x in d.iterdir()}==set(PRIMARY_LICENSE),"primary license file inventory mismatch")
        primary=[]
        for name,ref in PRIMARY_LICENSE.items():
            path=license_root/name
            raw=i.safe_read(path,ref["bytes"])
            check(len(raw)==ref["bytes"] and sha(raw)==ref["sha256"],"primary license evidence SHA mismatch")
            primary.append((path,raw))
        self.license_root=license_root
        self.source_evidence={
          p.SOURCE:{"prior_combined_receipt_sha256":L.PRIOR_REAL_SHA,"source_license_evidence_sha256":self.old.prior_sources[p.SOURCE]["license_sha256"],
                    "primary_license_refs":{k:v for k,v in PRIMARY_LICENSE.items() if k.startswith("tatoeba")}},
          L.CV_SOURCE:{"prior_combined_receipt_sha256":L.PRIOR_REAL_SHA,"source_license_evidence_sha256":self.old.prior_sources[L.CV_SOURCE]["license_sha256"]},
          L.UN_SOURCE:{"completed_receipt_sha256":m["unpc_completion_sha256"],"original_manifest_sha256":self.old.manifest_sha,
                       **self.old.format_lineage()},
          TAT:{"diagnostic_receipt_sha256":TAT_RECEIPT,"attribution_sha256":TAT_ATTRIBUTION["sha256"],
               "reviewed_report_commit":"5240cb3718efc352c39ae5a2c67a42e7434cb43a","reviewed_report":"docs/CLEAN_CORPUS_TATOEBA_ATTRIBUTED_PILOT.md",
               "declaration":"CC-BY-2.0-FR","primary_license_refs":{k:v for k,v in PRIMARY_LICENSE.items() if k.startswith("tatoeba")}},
          OAS:{"original_diagnostic_receipt_sha256":OAS_ORIGINAL_RECEIPT,"diagnostic_replay_receipt_sha256":OAS_RECEIPT,
               "original_owner_scope_sha256":OAS_ORIGINAL_OWNER,"replay_owner_scope_sha256":OAS_OWNER,
               "reviewed_report_commit":"c904e1dcd55c4e5c53cd56f130a5c7b0eff46ff6","reviewed_report":"docs/CLEAN_CORPUS_OASST2_CONVERSATION_PILOT.md",
               "declaration":"Apache-2.0","primary_license_refs":{"oasst2-publisher-readme.md":PRIMARY_LICENSE["oasst2-publisher-readme.md"]}}}
        self.metadata=(*primary,(mp,mraw),(op,oraw),(dp,draw),(r1p,r1raw),(prior_p,prior_raw),(pgp,pgraw),
                       (tp,tx),(scope_path,scope_raw),(ap,ax))
        check(len({x[0] for x in self.metadata})==len(self.metadata),"mixed metadata paths must be separate")
        self.unpc_completion_sha=m["unpc_completion_sha256"]
        self.r1=None
        self.dev_exact=frozenset()
        self.dev_five=[]
        self.dev_short=frozenset()
        self.unchanged()

    def unchanged(self):
        self.old.unchanged()
        check(code_map()==self.codes,"mixed reviewed code changed")
        for path,raw in self.metadata:
            check(i.safe_read(path,max(i.MAX_METADATA,len(raw)))==raw,"mixed metadata changed")

    def validate_g1(self,r):
        check(self.r1 is not None and i.canonical(r)==i.canonical(self.r1),"mixed G1 receipt mismatch")
        return self.index

    def validate_row(self,row,fields):
        source=row.get("source_id")
        if source in (p.SOURCE,L.CV_SOURCE,L.UN_SOURCE):
            return self.old.validate_row(row,fields)
        i.exact(row,fields,"mixed diagnostic source row")
        key=(source,row.get("revision"))
        check(key in self.index and row.get("lang") in self.index[key][0] and
              row.get("source_sha256")==self.index[key][0][row["lang"]],"mixed source identity mismatch")
        did,fam=row["doc_id"],row["family_id"]
        if source==TAT:
            check(type(did) is str and i.NUM_ID.fullmatch(did) is not None and fam=="tatoeba:"+did,
                  "attributed sentence family identity mismatch")
        else:
            check(source==OAS,"unknown diagnostic source")
            i.sha(did,"opaque message ID"); i.sha(fam,"opaque conversation family ID")

    def validate_g2(self,r):
        cf=r["config"];lc=r["counts"]["train"]["lexical_tokens"]
        check(r.get("mode")==MODE and r.get("manifest_sha256")==self.manifest_sha and r.get("scope_sha256")==self.admission_sha256 and
              r.get("pilot_admission_sha256")==self.admission_sha256 and r.get("intake_sha256")==self.r1["intake_sha256"] and
              cf["max_train_lexical_tokens_per_language"]==self.quota and cf["source_domains"]==self.source_domains and
              cf["domain_caps"] is None and cf["seed"]==CONFIG["seed"] and cf["validation_percent"]==CONFIG["validation_percent"] and
              cf["posting_limit"]==CONFIG["posting_limit"] and cf["max_db_bytes"]==CONFIG["max_g2_db_bytes"] and
              cf["blocked_5grams"]==self.dev_five and cf["blocked_dev_exact_sha256"]==sorted(self.dev_exact) and
              cf["blocked_dev_short_run_sha256"]==sorted(self.dev_short) and
              r["policy"]["quota"]==mx.POLICY,"mixed G2 scope mismatch")
        ds=r["domain_train_lexical_tokens"]
        check(set(ds)==set(self.domain_caps) and all(type(lc[l]) is int and 0<lc[l]<=self.quota and
              sum(count(ds[d][l]) for d in ds)==lc[l] for l in ("ru","en")),"mixed train cap/accounting mismatch")

def prepare_g1(a,output):
    target=output/"g1";target.mkdir(mode=0o700,exist_ok=False)
    verify_ref(*a.attribution) # byte-only verification; attribution author metadata never parsed or copied
    a.old.parser=importlib.import_module("unpc_opus_actual")
    check(Path(a.old.parser.__file__).resolve()==(L.HERE/"unpc_opus_actual.py").resolve(),"reviewed parser mismatch")
    h=hashlib.sha256();size=0;seen=0
    with (target/"intake.jsonl").open("xb") as out:
        for path,ref,rows in a.parts:
            local=hashlib.sha256();nbytes=nrows=0
            with i.safe_input(path) as f:
                while raw:=f.readline(g2.MAX_LINE_BYTES+1):
                    check(len(raw)<=g2.MAX_LINE_BYTES and raw.endswith(b"\n"),"private G1 line bound")
                    local.update(raw);nbytes+=len(raw);nrows+=1
                    check(nbytes<=ref["bytes"] and nrows<=rows,"input exceeds receipt")
                    h.update(raw);size+=len(raw);seen+=1
                    check(size<=i.MAX_DECODED,"mixed G1 byte bound")
                    out.write(raw)
            check(nbytes==ref["bytes"] and nrows==rows and local.hexdigest()==ref["sha256"],"mixed source copy mismatch")
        out.flush();os.fsync(out.fileno())
    r={"schema_version":1,"stage":"G1","mode":MODE,"manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,
       "intake_sha256":h.hexdigest(),"intake_bytes":size,"sources":a.sources,
       **{k:sum(s[k] for s in a.sources) for k in ("input_records","accepted_records","rejected_records")}}
    check(seen==r["accepted_records"],"mixed G1 count mismatch")
    i._exclusive_file(target/"intake_receipt.json",i.canonical(r));a.r1=r
    return r

def run(a,output):
    output=L.private(output)
    check(not any(output.is_relative_to(x) for x in [*a.roots,a.old.root,a.license_root]),"output inside source root")
    a.unchanged()
    for path,ref,_ in a.parts:verify_ref(path,ref)
    verify_ref(*a.attribution)
    dev=p.dev_cases()
    forbidden,short=contract.decontam_sets()
    a.dev_five=sorted(set(p.dev_blocklist(dev))|{g2.hexdigest("\x1f".join(x).encode("utf-8")) for x in forbidden})
    a.dev_short=frozenset(g2.hexdigest(g2.jbytes(x.split())) for x in short)
    a.dev_exact=p.dev_exact_hashes(dev)|a.dev_short
    output=native.make_root(output)
    r1=prepare_g1(a,output)
    r2=mx.run(output/"g1",output/"g2",seed=CONFIG["seed"],validation_percent=CONFIG["validation_percent"],
      posting_limit=CONFIG["posting_limit"],max_db_bytes=CONFIG["max_g2_db_bytes"],blocked_5grams=a.dev_five,pilot=a)
    a.validate_g2(r2)
    audit=L.audit_splits(output,r2,a)
    r3=g3.run(output/"g2",output/"g3",pilot=a)
    report={"schema_version":1,"mode":MODE,"manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,
       "Q0":{"pre_split_source_receipts":a.sources,"unpc_completed_receipt_sha256":a.unpc_completion_sha,
             "private_attribution_preserved_not_parsed":TAT_ATTRIBUTION,"privacy_and_rights_certified":False},
       "Q1":audit,"Q2":L.diagnostic(output,r3,dev),"config":CONFIG,"training_allowed":False,
       "distribution_allowed":False,"production_replacement_allowed":False,"morphology_allowed":False}
    i._exclusive_file(output/QFILE,i.canonical(report))
    binary=r3["status"]=="complete"
    outputs=L.output_inventory(output,binary=binary)
    check(outputs["g1/intake.jsonl"]["sha256"]==r1["intake_sha256"]==r2["intake_sha256"] and
          outputs["g1/intake_receipt.json"]["sha256"]==r2["intake_receipt_sha256"] and
          outputs["g2/process_receipt.json"]["sha256"]==r3["process_receipt_sha256"] and
          all(outputs["g2/"+s+".jsonl"]["sha256"]==r2[s+"_sha256"]==r3[s+"_sha256"] for s in ("train","validation")) and
          all(r["manifest_sha256"]==a.manifest_sha and r["scope_sha256"]==a.admission_sha256 for r in (r1,r2,r3)),
          "mixed stage lineage mismatch")
    check(set(r3["artifacts"])=={k.split("/",1)[1] for k in outputs if k.startswith("g3/") and
                                  not k.endswith("/ngram_receipt.json")} and
          all(all(v[k]==outputs["g3/"+name][k] for k in ("bytes","sha256")) for name,v in r3["artifacts"].items()),
          "mixed G3 output identity mismatch")
    handoff=contract.export(a,output,r2,forbidden,short)
    outputs.update(contract.inventory(output))
    for path,ref,_ in a.parts:verify_ref(path,ref)
    verify_ref(*a.attribution);a.unchanged()
    done={"schema_version":1,"mode":MODE,"state":"complete" if binary else "diagnostic_blocked",
          "manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,"unpc_completion_sha256":a.unpc_completion_sha,
          "config":CONFIG,"code":a.codes,"outputs":outputs,"handoff_receipt_sha256":sha(i.canonical(handoff)),"training_allowed":False,"distribution_allowed":False,
          "production_replacement_allowed":False,"morphology_allowed":False,"closed_release_test_accessed":False}
    # L.output_inventory checks its own historical marker; use a private final marker with
    # the same fixed filename for exact inventory, distinguished by mode.
    i._exclusive_file(output/L.DONE,i.canonical(done))
    check({x.name for x in output.iterdir()}==set(native.STAGES)|{QFILE,L.DONE,contract.HANDOFF,contract.EVIDENCE}
          and i.safe_read(output/L.DONE)==i.canonical(done),"mixed output root inventory changed")
    for stage,expected in native.STAGES.items():
        names=set(expected)
        if stage=="g3" and not binary:names.remove("ngrams.bin.gz")
        with i.safe_directory(output/stage) as folder:
            check({x.name for x in folder.iterdir()}==names,"mixed stage inventory changed")
    for name,ref in outputs.items():verify_ref(output/name,ref)
    return done

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    for command in ("preflight","run"):
        x=sub.add_parser(command)
        for name in ("manifest","owner","unpc-run","prior","tat","oas","oas-scope","unpc-manifest","review","acquisition",
                     "authorization","schema-review","schema-evidence","format-consent","license-root"):
            x.add_argument("--"+name,type=Path,required=True)
        for name in ("manifest","owner","review","acquisition","authorization","schema-review","schema-evidence","format-consent"):
            x.add_argument("--"+name+"-sha",required=True)
        if command=="run":x.add_argument("--output",type=Path,required=True)
    args=parser.parse_args(argv)
    try:
        a=Admission(**{k:v for k,v in vars(args).items() if k not in ("command","output")})
        r=run(a,args.output) if args.command=="run" else {"mode":MODE,"state":"metadata_valid_only_no_data_processed",
             "manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256}
        print(json.dumps({k:r[k] for k in ("mode","state","manifest_sha256","scope_sha256")},sort_keys=True))
        return 2 if r["state"]=="diagnostic_blocked" else 0
    except Exception:
        print("Mixed pilot refused; no reusable completed run (scope, provenance, identity, quota, integrity or output gate)",file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
