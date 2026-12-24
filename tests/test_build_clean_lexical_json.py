#!/usr/bin/env python3
"""Synthetic, source-free tests for lexical JSON alternative (no real corpus)."""
import gzip, hashlib, json, os, sys, tempfile, unittest
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import build_clean_lexical_json as b

class LexicalTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(dir='/tmp');self.root=Path(self.temp.name);self.inputs=self.root/'inputs';self.inputs.mkdir();self.rows=[]
        self.add('bases/ru_dict.txt.gz','verified-new-base-dictionary','ru',gzip.compress('слово 100\nмир 20\n'.encode(),mtime=0))
        self.add('bases/en_dict.txt.gz','verified-new-base-dictionary','en',gzip.compress(b'hello 100\nworld 20\n',mtime=0))
    def tearDown(self): self.temp.cleanup()
    def add(self,path,role,lang,raw):
        artifact={'path':path,'role':role,'lang':lang,'bytes':len(raw),'sha256':b.sha(raw)}; p=self.inputs/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw)
        receipt={'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY','source':{'name':'synthetic fixture','revision':'test-version-1','license':'fixture-only','reviewEvidence':'synthetic test data only'},'artifact':artifact}
        r=self.inputs/f'receipts/artifact-{len(self.rows)}.json';r.parent.mkdir(parents=True,exist_ok=True);r.write_text(json.dumps(receipt)); row={**artifact,'receipt':{'path':r.relative_to(self.inputs).as_posix(),'bytes':r.stat().st_size,'sha256':b.sha(r.read_bytes())}};self.rows.append(row);return row
    def manifest(self):
        m={'schemaVersion':1,'scope':b.SCOPE,'algorithm':b.FORMAT,'baseDictionaries':self.rows[:2],'independentSources':self.rows[2:]};p=self.inputs/'manifest.json';p.write_text(json.dumps(m));return b.sha(p.read_bytes())
    def source(self,name,role,lang,rows):return self.add('sources/'+name+'.jsonl',role,lang,b'\n'.join(json.dumps(x,ensure_ascii=False).encode() for x in rows)+b'\n')
    def make(self,name='out'):return b.build(self.inputs,self.manifest(),self.root/name)
    def test_exact_missing_addition_counts_and_slang_labels(self):
        self.source('counts','independent-augmentation-counts','ru',[{'word':'слово','count':9999},{'word':'новинка','count':17}]);self.source('labels','explicit-slang-labels','en',[{'word':'hello','register':'slang'},{'word':'sample','register':'slang'}]); r=self.make();p=self.root/'out';self.assertEqual(json.loads((p/'data/modern_dict.json').read_bytes()),{'ru':{'новинка':17}});self.assertEqual(json.loads((p/'data/slang_dict.json').read_bytes()),{'en':['hello','sample']});self.assertFalse(r['qualityAcceptance'])
    def test_empty_canonical_no_source(self):
        r=self.make();self.assertEqual((self.root/'out/data/modern_dict.json').read_bytes(),b'{}\n');self.assertEqual((self.root/'out/data/slang_dict.json').read_bytes(),b'{}\n');self.assertFalse(r['legacyOverlayRead'])
    def test_repeat_deterministic(self):
        self.source('counts','independent-augmentation-counts','en',[{'word':'extra','count':4}]);a=self.make('one');c=self.make('two');self.assertEqual(a,c);self.assertEqual((self.root/'one/data/modern_dict.json').read_bytes(),(self.root/'two/data/modern_dict.json').read_bytes())
    def test_manifest_digest_mismatch_and_no_output(self):
        self.manifest();p=self.root/'out';self.assertRaises(ValueError,b.build,self.inputs,'0'*64,p);self.assertFalse(p.exists())
    def test_member_digest_and_no_output(self):
        row=self.source('counts','independent-augmentation-counts','en',[{'word':'extra','count':4}]);(self.inputs/row['path']).write_bytes(b'tampered');self.assertRaises(ValueError,self.make);self.assertFalse((self.root/'out').exists())
    def test_receipt_digest_and_no_output(self):
        row=self.source('counts','independent-augmentation-counts','en',[{'word':'extra','count':4}]);(self.inputs/row['receipt']['path']).write_bytes(b'{}');self.assertRaises(ValueError,self.make);self.assertFalse((self.root/'out').exists())
    def test_no_inferred_slang_from_counts(self):
        self.source('labels','explicit-slang-labels','en',[{'word':'extra','count':100}]);self.assertRaises(ValueError,self.make);self.assertFalse((self.root/'out').exists())
    def test_conflicting_count_not_arbitrarily_resolved(self):
        self.source('a','independent-augmentation-counts','en',[{'word':'extra','count':4}]);self.source('b','independent-augmentation-counts','en',[{'word':'extra','count':5}]);self.assertRaises(ValueError,self.make);self.assertFalse((self.root/'out').exists())
    def test_extra_file_rejected(self):
        (self.inputs/'unexpected.txt').write_bytes(b'synthetic');self.assertRaises(ValueError,self.make);self.assertFalse((self.root/'out').exists())
    def test_symlink_member_rejected(self):
        row=self.source('counts','independent-augmentation-counts','en',[{'word':'extra','count':4}]);p=self.inputs/row['path'];data=p.read_bytes();p.unlink();target=self.root/'external';target.write_bytes(data);p.symlink_to(target);self.assertRaises((ValueError,OSError),self.make);self.assertFalse((self.root/'out').exists())
    def test_wrong_lang_word(self):
        self.source('counts','independent-augmentation-counts','en',[{'word':'слово','count':4}]);self.assertRaises(ValueError,self.make);self.assertFalse((self.root/'out').exists())
    def test_existing_output_refused(self):
        p=self.root/'out';p.mkdir();(p/'sentinel').write_text('keep');self.assertRaises(ValueError,self.make);self.assertEqual((p/'sentinel').read_text(),'keep')

if __name__=='__main__':unittest.main(verbosity=2)
