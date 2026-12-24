"""Offline exact-format tests; no real corpora or operational authorization."""
import bz2
import copy
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest import mock

import intake as i
import process as g2
import ngrams as g3
import tatoeba_pilot as p
import tatoeba_fixture as f


class OfficialPilot(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix="t9-official-test-")
        self.root=Path(self.tmp.name)
        self.manifest=f.generate(self.root/"fixture",32)
    def tearDown(self):
        self.tmp.cleanup()
    def obj(self):
        return json.loads(self.manifest.read_bytes())
    def save(self,m):
        self.manifest.write_bytes(i.canonical(m))
    def raw(self,role):
        return bz2.decompress((self.manifest.parent/p.MEMBERS[role][0]).read_bytes())
    def replace(self,role,raw,compressed=None):
        m=self.obj()
        ref=m["members"][role]
        data=bz2.compress(raw) if compressed is None else compressed
        (self.manifest.parent/ref["path"]).write_bytes(data)
        ref.update(bytes=len(data),sha256=p.hash_bytes(data),
                   decoded_bytes=len(raw),decoded_sha256=p.hash_bytes(raw))
        ref["index_before"]["bytes"]=ref["index_after"]["bytes"]=len(data)
        self.save(m)
    def g1(self,name="g1"):
        a=p.Admission(self.manifest,mode=p.SYN)
        return i.prepare(self.manifest,self.root/name,preflight_fn=a.preflight,adapters={p.ADAPTER:a.stream})
    def refuses(self):
        with self.assertRaises((ValueError,OSError,sqlite3.Error)):
            self.g1()
        self.assertFalse((self.root/"g1").exists())

    def test_four_members_and_provenance(self):
        r=self.g1()
        self.assertEqual(r["mode"],p.SYN)
        self.assertEqual((r["accepted_records"],r["rejected_records"]),(68,16))
        src=r["sources"][0]
        self.assertEqual(set(src["publisher_observations"]["members"]),set(p.MEMBERS))
        for stats in src["publisher_observations"]["languages"].values():
            self.assertEqual(stats["rejected"]["missing_base"],1)
            self.assertEqual(stats["rejected"]["unknown_base"],1)
            self.assertEqual(stats["rejected"]["translation"],1)
            self.assertEqual(stats["rejected"]["potential_quote_or_personal_text"],2)
            self.assertEqual(stats["rejected"]["suspicious_identifier_or_markup"],1)
            self.assertEqual(stats["short_rows"],1)
        for row in (json.loads(x) for x in (self.root/"g1"/"intake.jsonl").read_bytes().splitlines()):
            self.assertEqual(row["base"],0)
            self.assertEqual(row["last_modified"],p.FIXTURE_DATE)
            self.assertEqual(row["base_source_sha256"],self.obj()["members"][row["lang"]+"_base"]["sha256"])
            self.assertNotIn("@",row["text"])
        with self.assertRaises(ValueError):
            g2.run(self.root/"g1",self.root/"g2")
        with self.assertRaises(ValueError):
            i.prepare(self.manifest,self.root/"legacy")

    def test_duplicate_base_even_identical(self):
        raw=self.raw("ru_base")
        self.replace("ru_base",raw+raw.splitlines(keepends=True)[0]);self.refuses()
    def test_conflicting_base(self):
        self.replace("ru_base",self.raw("ru_base")+f.base(p.FIXTURE_ID,p.FIXTURE_ID+1));self.refuses()
    def test_cross_language_base_id(self):
        self.replace("en_base",self.raw("en_base")+f.base(p.FIXTURE_ID,0));self.refuses()
    def test_cross_language_base_conflict(self):
        self.replace("ru_base",b"".join(self.raw("ru_base").splitlines(keepends=True)[1:]))
        self.replace("en_base",self.raw("en_base")+f.base(p.FIXTURE_ID,0));self.refuses()
    def test_text_duplicate_id(self):
        raw=self.raw("ru_cc0")
        self.replace("ru_cc0",raw+raw.splitlines(keepends=True)[0]);self.refuses()
    def test_cc0_cross_language_duplicate(self):
        self.replace("en_cc0",self.raw("en_cc0")+f.row(p.FIXTURE_ID,"eng","artificial test sentence"));self.refuses()
    def test_unknown_base_other_encoding_fails(self):
        self.replace("ru_base",self.raw("ru_base").replace(b"\t0\n",b"\t-1\n",1));self.refuses()
    def test_bad_date(self):
        self.replace("ru_cc0",self.raw("ru_cc0").replace(p.FIXTURE_DATE.encode(),b"2000-02-31 00:00:00",1));self.refuses()
    def test_real_like_id_not_synthetic(self):
        self.replace("ru_cc0",self.raw("ru_cc0").replace(str(p.FIXTURE_ID).encode(),b"42",1));self.refuses()
    def test_wrong_language(self):
        self.replace("ru_cc0",self.raw("ru_cc0").replace(b"\trus\t",b"\teng\t",1));self.refuses()
    def test_three_field_old_analogue_is_not_official(self):
        self.replace("ru_cc0",self.raw("ru_cc0").replace(("\t"+p.FIXTURE_DATE).encode(),b"",1));self.refuses()
    def test_invalid_utf8(self):
        self.replace("ru_cc0",self.raw("ru_cc0").replace(b"\trus\t",b"\trus\t\xff",1));self.refuses()
    def test_truncated_bz(self):
        raw=self.raw("ru_cc0");self.replace("ru_cc0",raw,bz2.compress(raw)[:-5]);self.refuses()
    def test_trailing_bz_member(self):
        raw=self.raw("ru_cc0");self.replace("ru_cc0",raw,bz2.compress(raw)+bz2.compress(b"extra\n"));self.refuses()
    def test_last_line_without_lf(self):
        self.replace("ru_cc0",self.raw("ru_cc0")[:-1]);self.refuses()
    def test_decoded_hash_mismatch(self):
        m=self.obj();m["members"]["ru_cc0"]["decoded_sha256"]="1"*64;self.save(m);self.refuses()
    def test_compressed_hash_mismatch(self):
        m=self.obj();m["members"]["ru_cc0"]["sha256"]="1"*64;self.save(m);self.refuses()
    def test_extra_cc_by_not_admitted(self):
        (self.manifest.parent/"rus"/"rus_sentences.tsv.bz2").write_bytes(b"synthetic unapproved");self.refuses()
    def test_index_drift(self):
        m=self.obj();m["members"]["ru_cc0"]["index_after"]["bytes"]+=1;self.save(m);self.refuses()
    def test_traversal_and_url_substitution(self):
        m=self.obj();original=copy.deepcopy(m)
        m["members"]["ru_cc0"]["path"]="../outside.tsv.bz2";self.save(m);self.refuses()
        original["members"]["ru_cc0"]["url"]="https://example.invalid/wrong";self.save(original);self.refuses()
    def hypothetical_metadata(self):
        m=self.obj()
        m.update(mode=p.REAL,source_id=p.SOURCE,generation=p.GENERATION,
                 license_expression="CC0-1.0",license_urls=p.LICENSE_URLS)
        for role,(path,size,modified) in p.MEMBERS.items():
            m["members"][role].update(bytes=size,url=p.ORIGIN+path,index_last_modified=modified,
                index_before={"bytes":size,"last_modified":modified},
                index_after={"bytes":size,"last_modified":modified},retrieved_at_utc="2026-12-24T12:00:00Z")
        return m
    def test_no_real_admission_by_mode_switch(self):
        with mock.patch.object(i,"verified_input",side_effect=AssertionError("corpus read before gate")):
            with self.assertRaises(ValueError):
                p.Admission(self.manifest,mode=p.REAL)
            self.save(self.hypothetical_metadata())
            with self.assertRaisesRegex(ValueError,"independent post-review authorization required"):
                p.Admission(self.manifest,mode=p.REAL)
            auth=self.root/"not-an-approval.json";auth.write_bytes(i.canonical({"synthetic_negative_test":True}))
            with self.assertRaisesRegex(ValueError,"authorization digest mismatch"):
                p.Admission(self.manifest,mode=p.REAL,authorization=auth,authorization_sha256="1"*64)
            with self.assertRaises(ValueError):
                p.Admission(self.manifest,mode=p.REAL,authorization=auth,authorization_sha256=p.hash_bytes(auth.read_bytes()))
    def test_real_metadata_contract_in_memory_only(self):
        # Hypothetical shape validation, no persisted approval, no corpus read.
        m=self.hypothetical_metadata()
        review={"schema_version":1,"decision":"adapter-accepted-synthetic-only-before-acquisition",
                "g0_packet":p.G0,"review_commit":"a"*40,"reviewed_code":p.official_code(),
                "reviewed_at_utc":"2026-12-24T11:00:00Z"}
        a={"schema_version":1,"mode":p.REAL,"decision":"owner-approved-after-independent-adapter-review",
           "review_commit":"a"*40,"reviewed_code":p.official_code(),
           "review_receipt_sha256":p.hash_bytes(i.canonical(review)),
           "g0_packet":p.G0,"manifest_sha256":p.hash_bytes(i.canonical(m)),"scope":p.ALLOWED,
           "denied_scope":p.DENIED,"train_token_cap_per_language":p.CAP,"approved_at_utc":"2026-12-24T13:00:00Z"}
        auth_path=self.root/"never-written-authorization.json"
        review_path=auth_path.parent/"review-receipt.json"
        def read(path):
            obj={self.manifest:m,auth_path:a,review_path:review}[path]
            return obj,i.canonical(obj)
        def admit():
            return p.Admission(self.manifest,mode=p.REAL,authorization=auth_path,
                               authorization_sha256=p.hash_bytes(i.canonical(a)))
        with mock.patch.object(p,"require_canonical",side_effect=read), \
             mock.patch.object(i,"_read_ref",return_value=b"TEST MOCK: NOT LICENSE EVIDENCE"), \
             mock.patch.object(i,"verified_input",side_effect=AssertionError("no corpus read")):
            self.assertEqual(admit().mode,p.REAL)
            original=copy.deepcopy(a)
            for k,v in (("scope",p.ALLOWED+["model_training"]),("denied_scope",[]),
                        ("train_token_cap_per_language",250001),("reviewed_code",{}),
                        ("manifest_sha256","1"*64),("review_receipt_sha256","1"*64),
                        ("approved_at_utc","2026-12-24T10:00:00Z")):
                a[k]=v
                with self.subTest(k=k),self.assertRaises(ValueError):
                    admit()
                a.clear();a.update(original)
            review["reviewed_at_utc"]="2026-12-24T12:01:00Z"
            a["review_receipt_sha256"]=p.hash_bytes(i.canonical(review))
            with self.assertRaisesRegex(ValueError,"acquisition precedes independent"):
                admit()
        self.assertFalse(auth_path.exists());self.assertFalse(review_path.exists())
    def test_capture_refused_before_review(self):
        fake=self.root/"invalid-review.json";fake.write_bytes(i.canonical({"fixture_negative":True}))
        with mock.patch.object(i,"safe_input",wraps=i.safe_input) as reader:
            with self.assertRaises(ValueError):
                p.capture_real_manifest(self.manifest.parent,fake,"1"*64)
            self.assertTrue(all(str(x.args[0]).endswith("invalid-review.json") for x in reader.call_args_list))
        self.assertFalse((self.manifest.parent/"acquisition.json").exists())
    def test_real_row_identity_rejects_fixture_and_future(self):
        a=object.__new__(p.Admission);a.mode=p.REAL
        for sid,stamp in ((str(p.FIXTURE_ID),p.FIXTURE_DATE),("42","2026-12-20 00:00:00")):
            with self.assertRaises(ValueError):a.check_date_id(sid,stamp)
        a.check_date_id("42","2026-12-18 00:00:00")
    def test_fixture_cannot_accept_authorization(self):
        with self.assertRaises(ValueError):
            p.Admission(self.manifest,mode=p.SYN,authorization=self.root/"absent",authorization_sha256="1"*64)
    def test_empty_git_guard_vs_checkout_marker(self):
        guard=self.root/"guard";guard.mkdir();(guard/".git").mkdir()
        self.assertEqual(p.private_path(guard/"out"),guard/"out")
        (guard/".git"/"HEAD").write_text("ref: refs/heads/main\n")
        with self.assertRaises(ValueError):p.private_path(guard/"out")
        checkout=self.root/"worktree";checkout.mkdir();(checkout/".git").write_text("gitdir: /fake\n")
        with self.assertRaises(ValueError):p.private_path(checkout/"out")
    def test_links_rejected(self):
        target=self.manifest.parent/p.MEMBERS["ru_cc0"][0];outside=self.root/"outside.bz2";target.rename(outside)
        try:target.symlink_to(outside)
        except OSError:self.skipTest("symlink privilege unavailable")
        self.refuses()
    def test_quota_group_boundary(self):
        db=sqlite3.connect(":memory:");self.addCleanup(db.close)
        db.executescript("CREATE TABLE groups(root INT,rank TEXT,component TEXT,split TEXT);"
                         "CREATE TABLE docs(family_root INT,ru_count INT,en_count INT,keep INT);")
        db.executemany("INSERT INTO groups VALUES(?,?,?,?)",[(1,"a","a","train"),(2,"b","b","train"),
                          (3,"c","c","train"),(4,"d","d","validation")])
        db.executemany("INSERT INTO docs VALUES(?,?,?,?)",[(1,125000,124000,1),(2,125000,127000,1),
                          (3,125000,126000,1),(3,0,0,0),(4,250001,250001,1)])
        g2.cap_train_groups(db,p.CAP)
        self.assertEqual(dict(db.execute("SELECT root,split FROM groups")),{1:"train",2:"quota_excluded",3:"train",4:"validation"})
        self.assertEqual(db.execute("SELECT SUM(ru_count),SUM(en_count) FROM docs JOIN groups ON family_root=root WHERE split='train'").fetchone(),(250000,250000))
    def test_dev_5gram_and_exact_synthetic_probe(self):
        a=p.Admission(self.manifest,mode=p.SYN);self.g1()
        rows=[json.loads(x) for x in (self.root/"g1"/"intake.jsonl").read_bytes().splitlines()]
        tokens,_,_,_=g2.normalize(rows[0]["text"],rows[0]["lang"])
        exact,_,_,_=g2.normalize(rows[-1]["text"],rows[-1]["lang"])
        blocked=[g2.hexdigest("\x1f".join(tokens[6:11]).encode())]
        a.dev_exact=frozenset({g2.hexdigest(g2.jbytes(exact))})
        result=g2.run(self.root/"g1",self.root/"g2",pilot=a,blocked_5grams=blocked)
        self.assertGreater(result["counts"]["rejected_records"],0)
        for name in ("train.jsonl","validation.jsonl"):
            for row in (json.loads(raw) for raw in (self.root/"g2"/name).read_bytes().splitlines()):
                words=row["tokens"]
                self.assertNotEqual(words,exact)
                self.assertFalse(any(words[k:k+5]==tokens[6:11] for k in range(len(words)-4)))
    def test_end_to_end_replay_and_abort(self):
        r=p.run(self.manifest,self.root/"run",mode=p.SYN)
        self.assertEqual(r["state"],"complete")
        q=json.loads((self.root/"run"/p.QFILE).read_bytes())
        self.assertEqual(q["Q2"]["parser"],"production_js_and_independent_decoder_agree")
        self.assertEqual(q["Q1"]["cross_split_overlap"],dict.fromkeys(("family","declared_family","doc","normalized_exact"),0))
        self.assertGreater(q["Q1"]["dedup_work"]["near_union_edges"],0)
        self.assertGreater(q["Q1"]["dedup_work"]["exact_duplicate_rows"],0)
        with self.assertRaises(ValueError):g3.run(self.root/"run"/"g2",self.root/"unauthorized-g3")
        self.assertEqual(p.verify(self.manifest,self.root/"run",self.root/"replay",mode=p.SYN),r)
        with self.assertRaises(RuntimeError):p.run(self.manifest,self.root/"partial",mode=p.SYN,fault_after="g2")
        self.assertFalse((self.root/"partial"/p.DONE).exists())
        with self.assertRaises((ValueError,OSError)):p.verify(self.manifest,self.root/"partial",self.root/"invalid-replay",mode=p.SYN)
        with self.assertRaises((ValueError,OSError)):p.run(self.manifest,self.root/"partial",mode=p.SYN)
        self.assertEqual(p.run(self.manifest,self.root/"retry",mode=p.SYN),r)
        with (self.root/"run"/"g2"/"train.jsonl").open("ab") as out:out.write(b"tamper\n")
        with self.assertRaises(ValueError):p.verify(self.manifest,self.root/"run",self.root/"tampered",mode=p.SYN)


if __name__=="__main__":
    unittest.main()
