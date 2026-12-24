"""Private fallback G2, excluding UNPC entirely. No training or release authority."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile

import large_pilot as L
import mixed_pilot as M
import mixed_contract as C
g2,i=L.g2,L.i
MODE=C.MODE
CAP=1_000_000
CONFIG={"cap":CAP,"seed":g2.SEED,"validation_percent":25,"attributed_en_hash_modulus":8,
        "max_db_bytes":8*1024**3,"posting_limit":16384}
ALLOWED=["private_conversation_only_g2_diagnostic","private_attribution_retention"]
DENIED=["model_training","production_replacement","distribution","reuse_existing_splits","unpc_processing"]
CODE_FILES=("conversation_reserve.py","process.py","mixed_contract.py","mixed_pilot.py","tatoeba_pilot.py","intake.py")
check,sha=L.check,L.sha


def canonical(obj):return i.canonical(obj)
def code_map():return {**{k:L.native.digest(L.HERE/k) for k in CODE_FILES},**C.reference_code_map()}
def manifest():
    return {"schema_version":1,"mode":MODE,"pilot":"conversation_only_reserve_no_unpc",
            "source_receipts":{"prior":L.PRIOR_REAL_SHA,"attributed":M.TAT_RECEIPT,"oasst2":M.OAS_RECEIPT,
                               "oasst2_scope":M.OAS_OWNER},
            "source_intakes":{"attributed":M.TAT_INTAKE,"oasst2":M.OAS_INTAKE},
            "attribution":M.TAT_ATTRIBUTION,"config":CONFIG,"code":code_map(),
            "allowed_scope":ALLOWED,"denied_scope":DENIED}

def owner_binding(manifest_sha,approved_at):
    return {"schema_version":1,"decision":"owner-approved-private-conversation-reserve-g2",
            "manifest_sha256":manifest_sha,"mode":MODE,"allowed_scope":ALLOWED,"denied_scope":DENIED,
            "approved_at_utc":approved_at}

def valid_selection(row):
    # Attributed originals are singleton families; no slicing other families.
    if row["source_id"]!=M.TAT or row["lang"]!="en":return True
    b=hashlib.sha256(canonical(["t9-conversation-reserve-v1",row["family_id"]])).digest()
    return int.from_bytes(b[:8],"big")%CONFIG["attributed_en_hash_modulus"]==0

class Pilot:
    quota=CAP
    domain_caps=None
    def __init__(self,manifest_sha,scope_sha,sources):
        self.manifest_sha=manifest_sha;self.admission_sha256=scope_sha
        self.sources=sources;self.index={};self.r1=None
        self.dev_exact=frozenset()
    def validate_g1(self,r):
        check(self.r1 is not None and canonical(r)==canonical(self.r1),"reserve G1 receipt mismatch")
        return self.index
    def validate_row(self,row,fields):
        i.exact(row,fields,"reserve normalized G1 identity")
        key=(row["source_id"],row["revision"])
        check(key in self.index and self.index[key][0].get(row["lang"])==row["source_sha256"],"reserve source mismatch")

def ref(path,expected):
    check(i.file_digest(path,limit=expected["bytes"])==(expected["bytes"],expected["sha256"]),"source bytes mismatch")
def get(path,pin):
    return L.read_pinned(path,pin)[0]
def source_descriptor(src,rev,roles,artifacts,license_evidence,upstream):
    return {"source_id":src,"revision":rev,"roles":roles,"artifact_sha256":sorted(artifacts),
            "upstream_license_evidence_sha256":license_evidence,"upstream_receipt_sha256":upstream}

def inventory(prior,tat,oas):
    done=get(prior/L.PRIOR_FILE,L.PRIOR_REAL_SHA);M.diagnostic_flags(done)
    check(done["state"]=="complete" and done["mode"]==L.PRIOR_REAL_MODE,"prior state mismatch")
    pg=get(prior/"g1/intake_receipt.json",done["outputs"]["g1/intake_receipt.json"]["sha256"])
    check(set(s["source_id"] for s in pg["sources"])=={L.p.SOURCE,L.CV_SOURCE},"prior source inventory mismatch")
    pref=done["outputs"]["g1/intake.jsonl"]
    check(pref=={"bytes":pg["intake_bytes"],"sha256":pg["intake_sha256"]},"prior intake linkage")
    descriptors={}
    for s in pg["sources"]:
        M.source_counts(s); roles={x["role"]:x["sha256"] for x in s["artifacts"]}
        if s["source_id"]==L.p.SOURCE:
            check(set(roles)=={"ru_cc0","en_cc0","ru_base","en_base"},"prior CC0 roles")
            langs={l:roles[l+"_cc0"] for l in ("ru","en")}
        else:
            check(set(roles)=={"ru_text"},"prior CV roles");langs={"ru":roles["ru_text"]}
        desc=source_descriptor(s["source_id"],s["revision"],langs,roles.values(),s["license_sha256"],L.PRIOR_REAL_SHA)
        desc["original_accepted_records"]=s["accepted_records"]
        descriptors[s["source_id"]]=desc
    t=get(tat/"receipt.json",M.TAT_RECEIPT);M.diagnostic_flags(t)
    check(t["source_id"]==M.TAT and t["revision"]==M.TAT_REV and t["pinned_inputs"]==M.TAT_PINS and
          {"sha256":t["intake_sha256"],"bytes":t["intake_bytes"]}==M.TAT_INTAKE and
          {"sha256":t["attribution_sha256"],"bytes":t["attribution_bytes"]}==M.TAT_ATTRIBUTION,"Tatoeba receipt mismatch")
    ref(tat/"attribution.jsonl",M.TAT_ATTRIBUTION)
    desc=source_descriptor(M.TAT,M.TAT_REV,{l:M.TAT_PINS[l+"_detailed"][0] for l in ("ru","en")},
       [v[0] for v in M.TAT_PINS.values()],sha(canonical({"publisher_declaration":"CC-BY-2.0-FR","receipt":M.TAT_RECEIPT})),M.TAT_RECEIPT)
    desc["original_accepted_records"]=sum(v["accepted_records"] for v in t["per_language"].values());descriptors[M.TAT]=desc
    a=get(oas/"diagnostic_receipt.json",M.OAS_RECEIPT);M.diagnostic_flags(a)
    check(a["source"]==M.OAS and a["revision"]==M.OAS_REV and a["source_sha256"]==M.OAS_DATA_SHA and
          a["scope_sha256"]==M.OAS_OWNER and a["read_columns"]==M.OAS_COLUMNS and
          {"sha256":a["intake_sha256"],"bytes":a["intake_bytes"]}==M.OAS_INTAKE,"OASST receipt mismatch")
    desc=source_descriptor(M.OAS,M.OAS_REV,{l:M.OAS_DATA_SHA for l in ("ru","en")},[M.OAS_DATA_SHA],
                           M.PRIMARY_LICENSE["oasst2-publisher-readme.md"]["sha256"],M.OAS_RECEIPT)
    desc["original_accepted_records"]=a["accepted_records"];descriptors[M.OAS]=desc
    return descriptors,[(prior/"g1/intake.jsonl",pref),(tat/"intake.jsonl",M.TAT_INTAKE),(oas/"intake.jsonl",M.OAS_INTAKE)]

def prepare_g1(pilot,parts,out,forbidden,short,blocked):
    g1=out/"g1";g1.mkdir(mode=0o700)
    in_counts=Counter();keep=Counter();reject=Counter();h=hashlib.sha256();size=0
    with (g1/"intake.jsonl").open("xb") as dst:
        for path,expected in parts:
            local=hashlib.sha256();nb=0
            with i.safe_input(path) as stream:
                while raw:=stream.readline(g2.MAX_LINE_BYTES+1):
                    check(len(raw)<=g2.MAX_LINE_BYTES and raw.endswith(b"\n"),"source row bounds")
                    nb+=len(raw);local.update(raw);check(nb<=expected["bytes"],"source size exceeded")
                    row=i.json_value(raw,"pre-split row")
                    check(canonical(row)==raw,"noncanonical source row")
                    src=row["source_id"];s=pilot.sources[src];in_counts[src]+=1
                    check(row["revision"]==s["revision"] and s["roles"].get(row["lang"])==row["source_sha256"],"source identity mismatch")
                    if src in (L.p.SOURCE,M.TAT):
                        check(i.NUM_ID.fullmatch(row["doc_id"]) and row["family_id"]=="tatoeba:"+row["doc_id"],"Tatoeba identity mismatch")
                        if src==L.p.SOURCE:check(row["base"]==0 and type(row["base"]) is int,"CC0 must be original")
                    elif src==L.CV_SOURCE:check(row["family_id"]=="cvru:"+row["doc_id"],"CV family identity mismatch")
                    else:
                        i.sha(row["doc_id"],"opaque OASST ID");i.sha(row["family_id"],"opaque OASST family")
                    if not valid_selection(row):
                        reject[(src,"deterministic_en_presample")]+=1;continue
                    tokens,runs,reason,_=g2.normalize(row["text"],row["lang"],blocked)
                    if reason is None and (" ".join(tokens) in short or any(" ".join(r) in short for r in runs)
                         or any(tuple(tokens[j:j+5]) in forbidden for j in range(len(tokens)-4))):
                        reason="dev_or_holdout_overlap"
                    if reason:
                        reject[(src,reason)]+=1;continue
                    row={k:row[k] for k in g2.INTAKE_FIELDS}
                    payload=canonical(row);dst.write(payload);h.update(payload);size+=len(payload);keep[src]+=1
            check(nb==expected["bytes"] and local.hexdigest()==expected["sha256"],"source intake changed")
    source_rows=[]
    for src,s in sorted(pilot.sources.items()):
        check(in_counts[src]==s["original_accepted_records"] and keep[src]>0,"source input/selection count mismatch")
        rej={reason:n for (key,reason),n in sorted(reject.items()) if key==src}
        check(keep[src]+sum(rej.values())==in_counts[src],"reserve source accounting")
        pilot.index[(src,s["revision"])]=(s["roles"],keep[src])
        source_rows.append({"source_id":src,"revision":s["revision"],"accepted_records":keep[src],
                            "input_records":in_counts[src],"rejected_records":sum(rej.values()),"rejections":rej})
    pilot.r1={"schema_version":1,"stage":"G1","mode":MODE,"manifest_sha256":pilot.manifest_sha,
              "scope_sha256":pilot.admission_sha256,"intake_sha256":h.hexdigest(),"intake_bytes":size,
              "sources":source_rows,"input_records":sum(in_counts.values()),"accepted_records":sum(keep.values()),
              "rejected_records":sum(reject.values())}
    (g1/"intake_receipt.json").write_bytes(canonical(pilot.r1))
    return pilot.r1

def export(pilot,out,r2,forbidden,short):
    dst=out/C.HANDOFF;ev=out/C.EVIDENCE;dst.mkdir(mode=0o700);ev.mkdir(mode=0o700)
    index={}
    for src,s in sorted(pilot.sources.items()):
        fam=C.SOURCE_FAMILIES[src]
        base={"source_id":src,"revision":s["revision"],"source_family":fam,
              "artifact_sha256":s["artifact_sha256"]}
        # Descriptor hashes bind earlier exact evidence, not signed license grants.
        lic={**base,"upstream_license_evidence_sha256":s["upstream_license_evidence_sha256"],
            "upstream_receipt_sha256":s["upstream_receipt_sha256"],"distribution_allowed":False}
        lb=canonical(lic);(ev/(fam+".license.json")).write_bytes(lb)
        adm={**base,"manifest_sha256":pilot.manifest_sha,"scope_sha256":pilot.admission_sha256,
             "upstream_receipt_sha256":s["upstream_receipt_sha256"],"license_evidence_sha256":sha(lb),
             "model_training_allowed":False,"distribution_allowed":False}
        ab=canonical(adm);(ev/(fam+".admission.json")).write_bytes(ab)
        index[(src,s["revision"])]={**base,"license_evidence_sha256":sha(lb),"admission_receipt_sha256":sha(ab)}
    counts={};per={};refs={}
    with tempfile.TemporaryDirectory(prefix=".reserve-export-",dir=out.parent) as td:
        db=sqlite3.connect(Path(td)/"contract.sqlite")
        try:
            db.executescript("CREATE TABLE families(split TEXT,source TEXT,revision TEXT,family TEXT,PRIMARY KEY(split,source,revision,family)) WITHOUT ROWID; CREATE TABLE identities(k TEXT,split TEXT,PRIMARY KEY(k)) WITHOUT ROWID; CREATE TABLE leak(kind TEXT,k TEXT,mask INTEGER,PRIMARY KEY(kind,k)) WITHOUT ROWID;")
            for split in ("train","validation"):
                counts[split],per[split],refs[split]=C.scan_split(out/"g2"/(split+".jsonl"),dst/(split+".jsonl"),split,
                    {"bytes":r2[split+"_bytes"],"sha256":r2[split+"_sha256"]},index,db,forbidden,short)
                # Native global groups may include components with no kept
                # rows; strict handoff uses exactly observed distinct families.
                exp=r2["counts"][split]
                check(counts[split]["records"]==exp["records"] and counts[split]["lexical_tokens"]==exp["lexical_tokens"],"native counts mismatch")
            check(db.execute("SELECT COUNT(*) FROM leak WHERE mask=3").fetchone()[0]==0,"cross-split leakage")
        finally:db.close()
    sources=[]
    for key,s in sorted(index.items()):
        row={**s,**{split:per[split][key] for split in ("train","validation")}}
        check(row["train"]["records"]+row["validation"]["records"]>0,"source has no output rows")
        sources.append(row)
    evidence={"schema_version":1,"mode":MODE,"pilot":"conversation_only_reserve_no_unpc",
              "manifest_sha256":pilot.manifest_sha,"scope_sha256":pilot.admission_sha256,
              "native_g2_receipt_sha256":sha(canonical(r2)),"source_receipts":manifest()["source_receipts"],
              "sources":sources,"training_allowed":False,"distribution_allowed":False,"production_replacement_allowed":False}
    raw=canonical(evidence);(ev/"admission_receipt.json").write_bytes(raw)
    receipt={"schema_version":1,"stage":"G2","mode":MODE,"manifest_sha256":pilot.manifest_sha,
             "scope_sha256":pilot.admission_sha256,"admission_receipt_sha256":sha(raw),
             "train_sha256":refs["train"]["sha256"],"validation_sha256":refs["validation"]["sha256"],
             "train_bytes":refs["train"]["bytes"],"validation_bytes":refs["validation"]["bytes"],
             "counts":counts,"sources":sources,"config":{"train_cap_per_language":{"ru":CAP,"en":CAP},
             "validation_percent":CONFIG["validation_percent"],"seed":CONFIG["seed"]},"policy":C.POLICY,
             "dedup_work":{"native_g2_receipt_sha256":sha(canonical(r2)),"native_dedup_work":r2["dedup_work"],
                           "cross_split_overlap":0,"dev_holdout_overlap_both_splits":0,
                           "shortfall_per_language":{l:CAP-counts["train"]["lexical_tokens"][l] for l in ("ru","en")}}}
    check(all(0<counts["train"]["lexical_tokens"][l]<=CAP for l in ("ru","en")),"quota mismatch")
    (dst/"process_receipt.json").write_bytes(canonical(receipt))
    return receipt

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prior",type=Path,required=True)
    parser.add_argument("--tat",type=Path,required=True)
    parser.add_argument("--oas",type=Path,required=True)
    parser.add_argument("--manifest",type=Path,required=True)
    parser.add_argument("--manifest-sha",required=True)
    parser.add_argument("--owner",type=Path,required=True)
    parser.add_argument("--owner-sha",required=True)
    parser.add_argument("--out",type=Path,required=True)
    a=parser.parse_args()
    m=get(a.manifest,a.manifest_sha);o=get(a.owner,a.owner_sha)
    check(m==manifest() and o==owner_binding(a.manifest_sha,o["approved_at_utc"]),"reserve scope mismatch")
    L.utc(o["approved_at_utc"])
    roots=[L.private(x) for x in (a.prior,a.tat,a.oas)]
    out=L.private(a.out)
    check(not out.exists() and not any(out.is_relative_to(r) for r in roots),"output must be new private sibling")
    sources,parts=inventory(*roots)
    pilot=Pilot(a.manifest_sha,a.owner_sha,sources)
    dev=L.p.dev_cases()
    forbidden,short=C.decontam_sets()
    hashes=sorted(set(L.p.dev_blocklist(dev))|{g2.hexdigest("\x1f".join(x).encode("utf-8")) for x in forbidden})
    pilot.dev_exact=L.p.dev_exact_hashes(dev)|frozenset(g2.hexdigest(g2.jbytes(x.split())) for x in short)
    out=L.native.make_root(out)
    print("G1 reserve selection starting",flush=True)
    prepare_g1(pilot,parts,out,forbidden,short,frozenset(hashes))
    print("G1 selected",pilot.r1["accepted_records"],"G2 starting",flush=True)
    r2=g2.run(out/"g1",out/"g2",seed=CONFIG["seed"],validation_percent=CONFIG["validation_percent"],
              posting_limit=CONFIG["posting_limit"],max_db_bytes=CONFIG["max_db_bytes"],blocked_5grams=hashes,pilot=pilot)
    print("G2 native complete",r2["counts"]["train"]["lexical_tokens"],flush=True)
    result=export(pilot,out,r2,forbidden,short)
    check(manifest()==m,"reviewed code changed")
    print("RESERVE_COMPLETE",sha(canonical(result)),json.dumps(result["counts"],sort_keys=True),flush=True)

if __name__=="__main__":main()
