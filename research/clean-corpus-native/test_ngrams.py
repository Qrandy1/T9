"""Tests for the synthetic-only G3 candidate adapter."""
from __future__ import annotations
import ast
import collections
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

import ngrams as g

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

def doc(i, lang, runs, family=None, identity=None):
    return dict(source_id="synthetic-test", revision="v1", doc_id=identity or str(i),
                declared_family_id=str(i), family_id=g.sha(str(family if family is not None else i).encode()),
                lang=lang, source_sha256=g.sha(b"synthetic-source"),
                tokens=[w for run in runs for w in run], token_runs=runs, split="train")

def counts(rows):
    c = collections.Counter(g.word_lang(w) for row in rows for w in row["tokens"])
    return dict(records=len(rows), groups=len({r["family_id"] for r in rows}),
                lexical_tokens=dict(ru=c["ru"], en=c["en"], total=sum(c.values())))

def fixture(root, rows, val=b"not parsed, only hashed\n"):
    root.mkdir()
    data=b"".join(g.canonical_json(d) for d in rows)
    (root/"train.jsonl").write_bytes(data)
    (root/"validation.jsonl").write_bytes(val)
    r=dict(schema_version=1,stage="G2",mode="synthetic",
           train_sha256=g.sha(data),validation_sha256=g.sha(val),
           train_bytes=len(data),validation_bytes=len(val),
           counts=dict(train=counts(rows),validation=counts([])))
    for k in ("intake_sha256","intake_receipt_sha256","manifest_sha256","scope_sha256"):
        r[k]=g.sha(k.encode())
    (root/"process_receipt.json").write_bytes(g.canonical_json(r))
    return r

def anchors():
    rows=[]
    for i in range(9):
        rows.append(doc(i,"en",[["blue","garden","grows","quietly"],["tree","green"]],family=i,identity=str(i)))
        rows.append(doc(i,"ru",[["синий","сад","растет","тихо"],["дерево","зеленое"]],family=i,identity=str(i)))
    return rows

def independent_production_pack(con, limits):
    # Extract only pure scoring/packing routines; no builder import, data/cache reads or network.
    tree=ast.parse((REPO/"scripts/build_ngrams.py").read_text(encoding="utf-8"))
    names={"clamp","score_and_select_language","quantize_freq_u8","quantize_vo_u8","pad4","pack_ids","build_binary_payload"}
    module=ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in names],type_ignores=[])
    ns=dict(collections=collections,math=math,struct=struct,time=time,print=lambda *a,**k:None,
            EQUIV_CORPUS_TOKENS=g.EQUIV_CORPUS_TOKENS,MAX_FREQ_LOG=g.MAX_FREQ_LOG,
            MAGIC=g.MAGIC,VERSION=g.VERSION,HEADER_SIZE=g.HEADER_SIZE)
    exec(compile(module,"production-pure-functions","exec"),ns)
    packs=[]
    for lang in g.LANGS:
        uni=dict(con.execute("SELECT w,n FROM uni WHERE lang=? ORDER BY w",(lang,)))
        bi=collections.defaultdict(dict)
        tri=collections.defaultdict(dict)
        for a,b,n in con.execute("SELECT w1,w2,n FROM bi WHERE lang=? ORDER BY w1,w2",(lang,)):
            bi[a][b]=n
        for a,b,c,n in con.execute("SELECT w1,w2,w3,n FROM tri WHERE lang=? ORDER BY w1,w2,w3",(lang,)):
            tri[(a,b)][c]=n
        packs.append(ns["score_and_select_language"](lang,dict(uni=uni,bi=bi,tri=tri,vo={}),limits[lang]))
    return packs,ns["build_binary_payload"](*packs)

class NativeNgrams(unittest.TestCase):
    def test_receipt_binary_and_production_parser(self):
        with tempfile.TemporaryDirectory(prefix="t9-g3-") as t:
            root=Path(t)
            fixture(root/"a",anchors(),b"validation nonsense A")
            fixture(root/"b",anchors(),b"validation nonsense B")
            a,b=g.run(root/"a",root/"out-a"),g.run(root/"b",root/"out-b")
            self.assertEqual(a["status"],"complete")
            self.assertEqual(a["artifacts"],b["artifacts"])
            self.assertNotEqual(a["validation_sha256"],b["validation_sha256"])
            self.assertEqual(a["train_counts"]["groups"],9)
            self.assertEqual(a["train_counts"]["records"],18)
            self.assertFalse(a["production_replacement_allowed"])
            self.assertEqual(a["vo_gate"]["entries"],0)
            path=root/"out-a"/"ngrams.bin.gz"
            raw=gzip.decompress(path.read_bytes())
            parsed=g.decode_t9ng(raw)
            self.assertEqual(parsed["meta"]["vocab_size"],a["t9ng"]["vocab_size"])
            self.assertTrue(parsed["bi_rows"] and parsed["tri_rows"])
            self.assertEqual(g.sha(raw),a["t9ng"]["raw_sha256"])
            self.assertEqual(g.sha(path.read_bytes()),a["artifacts"]["ngrams.bin.gz"]["sha256"])
            for corrupted in (b"NOPE"+raw[4:], raw[:-1], raw+b"\0"):
                with self.assertRaises(g.GateError): g.decode_t9ng(corrupted)
            if not shutil.which("node"):
                self.skipTest("Node unavailable")
            js="""const fs=require('fs'), z=require('zlib'), e=require('./engine.js');
const p=e.parseCorpusNgramsBuffer(z.gunzipSync(fs.readFileSync(process.argv[1])));
if(!p) process.exit(3);
console.log(JSON.stringify({words:p.words,bi:p.biEntryCount,tri:p.triEntryCount,vo:p.voEntryCount,version:p.version}));"""
            r=subprocess.run(["node","-e",js,str(path)],cwd=REPO,capture_output=True,text=True,encoding="utf-8",timeout=30)
            self.assertEqual(r.returncode,0,r.stderr)
            j=json.loads(r.stdout)
            self.assertEqual(j,dict(words=parsed["words"],bi=parsed["meta"]["bi_entries"],tri=parsed["meta"]["tri_entries"],vo=0,version=2))

    def test_raw_boundaries_no_legacy_fill(self):
        with tempfile.TemporaryDirectory(prefix="t9-g3-") as t:
            root=Path(t)
            rows=[doc(1,"en",[["blue","blue","sky","дом","синий","дом"],["sky","sings"],["я","б","вижу"]])]
            fixture(root/"a",rows)
            out=root/"out"
            a=g.run(root/"a",out)
            self.assertEqual(a["status"],"blocked_no_ngram_candidates")
            self.assertFalse((out/"ngrams.bin.gz").exists())
            forms=(out/"observed_forms.tsv").read_text(encoding="utf-8")
            bi=(out/"raw_bigrams.tsv").read_text(encoding="utf-8")
            tri=(out/"raw_trigrams.tsv").read_text(encoding="utf-8")
            self.assertIn("en\tblue\t2\t2\t1",forms)
            self.assertIn("ru\tб\t1\t1\t0",forms)
            self.assertIn("en\tblue\tblue\t1\t1",bi)
            self.assertIn("ru\tя\tб\tвижу\t1\t1",tri)
            self.assertNotIn("sky\tдом",bi)
            self.assertNotIn("дом\tsky",bi)
            self.assertNotIn("я\tвижу",bi)
            self.assertNotIn("б ",gzip.decompress((out/"ru_dict.txt.gz").read_bytes()).decode())
            self.assertLess(a["counts"]["bi"]["en"]["raw_occurrences"],a["counts"]["raw_bi"]["en"]["raw_occurrences"])

    def test_integrity_rejections(self):
        with tempfile.TemporaryDirectory(prefix="t9-g3-") as t:
            root=Path(t)
            for i,filename in enumerate(("train.jsonl","validation.jsonl")):
                inp=root/("bad"+str(i)); fixture(inp,anchors())
                with (inp/filename).open("ab") as f: f.write(b"tamper")
                with self.assertRaises(g.GateError): g.run(inp,root/("out"+str(i)))
                self.assertFalse((root/("out"+str(i))).exists())
            inp=root/"dup"; fixture(inp,anchors()+[anchors()[0]])
            with self.assertRaises(g.GateError):g.run(inp,root/"dupeout")
            inp=root/"good"; fixture(inp,anchors())
            out=root/"occupied"; out.mkdir(); (out/"marker").write_bytes(b"keep")
            with self.assertRaises(g.GateError):g.run(inp,out)
            self.assertEqual((out/"marker").read_bytes(),b"keep")
            original=g.publish_output
            def race(staging,final):
                final.mkdir()
                original(staging,final)
            with mock.patch.object(g,"publish_output",race):
                with self.assertRaises((g.IntakeError,OSError)):g.run(inp,root/"racing")
            self.assertEqual(list((root/"racing").iterdir()),[])
            link=root/"alias"
            try:
                link.symlink_to(inp,target_is_directory=True)
            except OSError:
                if os.name=="nt":
                    r=subprocess.run(["cmd.exe","/d","/c","mklink","/J",str(link),str(inp)],capture_output=True)
                    if r.returncode: self.skipTest("symlink/junction unavailable")
                else: self.skipTest("symlink unavailable")
            try:
                with self.assertRaises((g.IntakeError,OSError)):g.run(link,root/"linkout")
            finally:
                if link.is_symlink():link.unlink()
                elif os.name=="nt":os.rmdir(link)

    def test_exact_id_width_boundary(self):
        def word(n):
            q=[]
            for _ in range(4):
                q.append(chr(97+n%26)); n//=26
            return "".join(reversed(q))
        for n in (65535,65536):
            rows=[(word(i),[(word(i+1),10.0)]) for i in range(0,n-1,2)]
            if n%2: rows.append((word(n-1),[(word(0),12.0)]))
            raw=g.pack_binary(([],[],[]),(rows,[],[]))
            self.assertEqual(g.decode_t9ng(raw)["meta"]["use_u16"],n==65535)

    def test_production_pure_scoring_pack_parity(self):
        with tempfile.TemporaryDirectory(prefix="t9-g3-") as t:
            root=Path(t); rows=anchors(); r=fixture(root/"inp",rows)
            con=g.new_db(root/"counts.sqlite")
            try:
                g.ingest_train(con,root/"inp",r["train_sha256"],r["train_bytes"],r["counts"]["train"])
                g.build_vocab_and_compatible_counts(con)
                packs,expected=independent_production_pack(con,g.BASE_LIMITS)
                actual=[g.choose_language(con,l,g.BASE_LIMITS[l]) for l in g.LANGS]
                expected_raw=expected[0] if isinstance(expected,tuple) else expected
                self.assertEqual(g.pack_binary(*actual),expected_raw)
            finally: con.close()

if __name__=="__main__":
    unittest.main()
