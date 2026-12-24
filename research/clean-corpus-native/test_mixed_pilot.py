"""Small metadata and SQL quota regressions. No real inputs, no disk fixtures."""
import sqlite3
import json
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import mixed_contract as C
import unittest
from pathlib import Path
from unittest import mock

import mixed_pilot as M
import process_mix as X

class MixTests(unittest.TestCase):
    def test_conversation_priority_and_whole_family(self):
        db=sqlite3.connect(":memory:")
        db.execute("CREATE TABLE groups(root INTEGER PRIMARY KEY, rank TEXT, component TEXT, split TEXT)")
        db.execute("CREATE TABLE docs(family_root INT,source_id TEXT,ru_count INT,en_count INT,keep INT)")
        db.executemany("INSERT INTO groups VALUES(?,?,?,?)",[(1,"a","1","train"),(2,"z","2","train"),(3,"b","3","train"),
                    (4,"c","4","validation"),(5,"x","5","train"),(6,"a","6","train")])
        # RU conversational is scarce. Delay EN-only root 2 so bilingual formal root 1 fits.
        # Mixed root 3 cannot fit as a whole, and validation remains fixed.
        db.executemany("INSERT INTO docs VALUES(?,?,?,?,?)",[(1,"formal",4,3,1),(2,"conv",0,2,1),(3,"conv",5,4,1),
          (3,"formal",1,1,1),(4,"conv",7,7,1),(5,"formal",2,0,1),(6,"conv",1,0,1),(6,"formal",99,99,0)])
        # Make the eligible conversational supply EN-heavy (a second EN-only train root);
        # its huge family is skipped rather than truncated.
        db.execute("INSERT INTO groups VALUES(7,'y','7','train')")
        db.execute("INSERT INTO docs VALUES(7,'conv',0,10,1)")
        spend=X.cap_conversational_first(db,5,{"conv":"conversational","formal":"formal"})
        self.assertEqual(spend,{"conversational":{"ru":1,"en":2,"total":3},"formal":{"ru":4,"en":3,"total":7}})
        self.assertEqual(dict(db.execute("SELECT root,split FROM groups")),{1:"train",2:"train",3:"quota_excluded",4:"validation",5:"quota_excluded",6:"train",7:"quota_excluded"})
        db.close()

    def test_source_identity_and_no_author_or_user_id(self):
        a=M.Admission.__new__(M.Admission)
        a.index={(M.TAT,M.TAT_REV):({"en":M.TAT_PINS["en_detailed"][0]},1),
                 (M.OAS,M.OAS_REV):({"ru":M.OAS_DATA_SHA},1)}
        r={"source_id":M.TAT,"revision":M.TAT_REV,"lang":"en","doc_id":"123","family_id":"tatoeba:123",
           "text":"fixture data only","source_sha256":M.TAT_PINS["en_detailed"][0]}
        a.validate_row(r,M.g2.INTAKE_FIELDS)
        for extra in ("author","user_id","source_url"):
            with self.assertRaises(M.i.IntakeError):a.validate_row({**r,extra:"test"},M.g2.INTAKE_FIELDS)
        with self.assertRaises(M.i.IntakeError):a.validate_row({**r,"family_id":"other"},M.g2.INTAKE_FIELDS)
        rr={"source_id":M.OAS,"revision":M.OAS_REV,"lang":"ru","doc_id":"a"*64,"family_id":"b"*64,
            "text":"fixture data only","source_sha256":M.OAS_DATA_SHA}
        a.validate_row(rr,M.g2.INTAKE_FIELDS)
        with self.assertRaises(M.i.IntakeError):a.validate_row({**rr,"doc_id":"raw-id"},M.g2.INTAKE_FIELDS)

    def test_owner_gate_precedes_unpc_and_rejects_scope(self):
        h=lambda x:M.sha(x.encode())
        mp,op=Path("manifest"),Path("owner")
        md=dict(schema_version=1,mode=M.MODE,config=M.CONFIG,unpc_completion_sha256=h("completion"),
                unpc_manifest_sha256=h("unpc"),unpc_format_consent_sha256=h("format"),
                attributed_receipt_sha256=M.TAT_RECEIPT,oasst_receipt_sha256=M.OAS_RECEIPT,oasst_owner_scope_sha256=M.OAS_OWNER,primary_license_evidence=M.PRIMARY_LICENSE)
        mr=M.i.canonical(md);manifest_sha=M.sha(mr)
        codes={"fixture.py":{"sha256":h("code"),"bytes":4}}
        owner=dict(schema_version=1,decision="owner-approved-exact-private-mixed-pre-split-diagnostic",
                   mode=M.MODE,manifest_sha256=manifest_sha,reviewed_code=codes,allowed_scope=M.ALLOWED,
                   denied_scope=M.DENIED,approved_at_utc="2026-12-24T10:00:00Z")
        kw={k:Path(k) for k in ("unpc_run","prior","tat","oas","oas_scope","unpc_manifest","review","acquisition",
             "authorization","schema_review","schema_evidence","format_consent","license_root")}
        kw.update({k+"_sha":h("format") if k=="format_consent" else h(k) for k in
                   ("review","acquisition","authorization","schema_review","schema_evidence","format_consent")})
        def attempt():
            raw=M.i.canonical(owner)
            mapping={mp:(md,mr,mp),op:(owner,raw,op)}
            with mock.patch.object(M,"safe_meta",side_effect=lambda path,pin:mapping[path]), \
                 mock.patch.object(M,"code_map",return_value=codes), \
                 mock.patch.object(M.A,"ActualAdmission",side_effect=RuntimeError("UNPC called")):
                M.Admission(mp,manifest_sha,op,M.sha(raw),**kw)
        for k,v in (("manifest_sha256",h("wrong")),("allowed_scope",["model_training"]),
                    ("denied_scope",[]),("reviewed_code",{})):
            old=owner[k];owner[k]=v
            with self.assertRaises(M.i.IntakeError):attempt()
            owner[k]=old
        with self.assertRaisesRegex(RuntimeError,"UNPC called"):attempt()

    def test_exact_savant_handoff_synthetic_only(self):
        with tempfile.TemporaryDirectory(prefix="t9-mix-contract-fixture-") as td:
            root=Path(td); (root/"g2").mkdir()
            source_ids=list(C.SOURCE_FAMILIES)
            sources=[]; native_sources=[]; rows={"train":[],"validation":[]}
            def mkstats(lang,n=1):return {"records":n,"groups":n,"lexical_tokens":{"ru":2*n if lang=="ru" else 0,"en":2*n if lang=="en" else 0,"total":2*n}}
            for j,src in enumerate(source_ids):
                rev=M.OAS_REV if src==M.OAS else M.sha(src.encode())
                art=M.sha((src+"artifact").encode())
                lang="ru" if j%2 else "en"
                tokens=(["синий","сад"] if lang=="ru" else ["blue","garden"])
                sources.append({"source_id":src,"revision":rev,"license_sha256":M.sha((src+"license").encode()),
                                "artifacts":[{"role":"fixture","bytes":1,"sha256":art}]})
                native_sources.append({"source_id":src,"revision":rev,"train":mkstats(lang),"validation":mkstats(lang)})
                for split in rows:
                    # Source-specific unique words; deliberately shared family across sources,
                    # but no shared family between train and validation.
                    suffix=("а" if split=="train" else "б")+chr(1074+j) if lang=="ru" else ("a" if split=="train" else "b")+chr(99+j)
                    ws=[tokens[0]+suffix,tokens[1]+suffix]
                    rows[split].append({"source_id":src,"revision":rev,"doc_id":str(j)+split,
                      "declared_family_id":"declared-"+split,"family_id":"global-"+split,"lang":lang,
                      "source_sha256":art,"tokens":ws,"token_runs":[ws],"split":split})
            receipt={"counts":{},"sources":native_sources,"config":{"seed":1,"validation_percent":25},
                      "dedup_work":{},"policy":{"quota":X.POLICY},"domain_train_lexical_tokens":{}}
            for split,items in rows.items():
                raw=b"".join(M.i.canonical(x) for x in items)
                (root/"g2"/(split+".jsonl")).write_bytes(raw)
                receipt[split+"_sha256"]=M.sha(raw);receipt[split+"_bytes"]=len(raw)
                receipt["counts"][split]={"records":5,"groups":1,"lexical_tokens":{"ru":4,"en":6,"total":10}}
            (root/"g2/process_receipt.json").write_bytes(M.i.canonical(receipt))
            a=SimpleNamespace(sources=sources,source_evidence={s:{"fixture":True} for s in source_ids},
                 manifest_sha="1"*64,admission_sha256="2"*64,unpc_completion_sha="3"*64,codes={"fixture":True},quota=5_000_000)
            out=C.export(a,root,receipt,set(),set())
            self.assertEqual(len(out),15)
            self.assertEqual(out["counts"]["train"]["groups"],1)
            self.assertEqual(sum(s["train"]["groups"] for s in out["sources"]),5)
            self.assertEqual(next(s for s in out["sources"] if s["source_id"]==M.OAS)["revision"],M.OAS_REV)
            self.assertEqual(len(M.OAS_REV),40)
            for split in ("train","validation"):
                self.assertEqual((root/C.HANDOFF/(split+".jsonl")).read_bytes(),(root/"g2"/(split+".jsonl")).read_bytes())
                self.assertEqual(out[split+"_sha256"],receipt[split+"_sha256"])
            for name in ("oasst2.admission.json","oasst2.license.json"):
                ev=json.loads((root/C.EVIDENCE/name).read_bytes())
                self.assertEqual(ev["publisher_revision"],M.OAS_REV)
                self.assertNotIn("mapped_revision",ev)
            self.assertEqual(set(x.name for x in (root/C.HANDOFF).iterdir()),{"train.jsonl","validation.jsonl","process_receipt.json"})
            # Use actual independent Savant validator, not a rewritten approximation.
            savant=Path.home()/"t9-savant-clean-v2-training-bridge"/"research"/"training"
            if not (savant/"g2_to_v2_adapter.py").is_file():self.skipTest("independent Savant checkout unavailable")
            code="""import sys; from pathlib import Path
sys.path.insert(0,sys.argv[1]); import g2_to_v2_adapter as a
root=Path(sys.argv[2]); cfg,_=a.load_config(Path(sys.argv[1])/'configs/mixed_pilot_balanced.json')
r,_,idx=a.validate_g2_receipt((root/'process_receipt.json').read_bytes(),cfg)
stats={s:a._scan_split(root/(s+'.jsonl'),split=s,rec=r,source_keys=idx,forbidden_5grams=set(),short_examples=set()) for s in ('train','validation')}
a._verify_full_source_counts(r,stats['train'],stats['validation'])
for k in ('families','declared_families','source_doc_keys','exact_hashes'): assert not (stats['train'][k]&stats['validation'][k])
print('Savant strict receipt/rows/source counts/global disjointness PASS')"""
            result=subprocess.run([sys.executable,"-B","-c",code,str(savant),str(root/C.HANDOFF)],capture_output=True,text=True,timeout=60)
            self.assertEqual(result.returncode,0,result.stdout+result.stderr)

    def test_actual_mix_intake_short_run_exclusion(self):
        # Targeted copied intake regression; no full corpus/G2, only two synthetic rows.
        with tempfile.TemporaryDirectory(prefix="mix-short-fixture-") as td:
            root=Path(td);db=M.g2.setup_db(root/"scratch.sqlite",16*1024**2)
            source="fixture";rev="a"*64;artifact="b"*64
            common={"source_id":source,"revision":rev,"lang":"en","source_sha256":artifact}
            rows=[{**common,"doc_id":"d1","family_id":"f1","text":"blue garden, red house"},
                  {**common,"doc_id":"d2","family_id":"f2","text":"silver trees grow slowly"}]
            data=b"".join(M.i.canonical(x) for x in rows)
            pilot=SimpleNamespace(validate_row=lambda row,fields:M.i.exact(row,fields,"fixture"),
                dev_exact=frozenset(),dev_short=frozenset({M.g2.hexdigest(M.g2.jbytes(["blue","garden"]))}))
            import io
            try:
                _,_,totals,_,_=X.intake_rows(db,io.BytesIO(data),{"intake_bytes":len(data),
                    "intake_sha256":M.sha(data),"accepted_records":len(rows)},{(source,rev):({"en":artifact},2)},
                    frozenset(),pilot=pilot)
                self.assertEqual(totals["exclusions"].get("blocked_dev_short_run"),1)
                self.assertEqual(totals["normalized_records"],1)
            finally: db.close()

    def test_revision_and_artifact_identities_are_distinct(self):
        for revision in (M.OAS_REV,M.TAT_REV):
            self.assertEqual(C.validate_revision(revision),revision)
        for bad in ("0"*40,"0"*64,"A"*40,"a"*39,"a"*41,"a"*65,None):
            with self.subTest(revision=bad):
                with self.assertRaises(M.i.IntakeError):C.validate_revision(bad)
        for bad in (M.OAS_REV,"0"*64,"A"*64):
            with self.subTest(artifact=bad):
                with self.assertRaises(M.i.IntakeError):C.validate_artifact_sha(bad)
        self.assertEqual(C.validate_artifact_sha(M.OAS_DATA_SHA),M.OAS_DATA_SHA)

    def test_exact_tatoeba_revision_and_source_scope(self):
        self.assertEqual(M.sha(M.i.canonical(M.TAT_PINS)),M.TAT_REV)
        self.assertNotIn("user_id",M.OAS_COLUMNS)
        self.assertNotIn("model_training",M.ALLOWED)
        self.assertIn("model_training",M.DENIED)

if __name__=="__main__":unittest.main()
