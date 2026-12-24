#!/usr/bin/env python3
"""Synthetic-only verified train modern compilation and protect-only overlay integration."""
import copy,gzip,json,sys,tempfile,unittest
from pathlib import Path
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1];sys.path[:0]=[str(ROOT/'scripts'),str(ROOT/'tests')]
import compile_train_modern_counts as M
import build_clean_lexical_json as L
import stage_firefox_resources as S


class ModernCounts(unittest.TestCase):
    def setUp(self):
        from test_build_verified_starter_json import VerifiedStarter
        self.fixture=VerifiedStarter('test_exact_cli_reuse_and_repeat');self.fixture.setUp();self.addCleanup(self.fixture.doCleanups);f=self.fixture;self.p=f.p
        f.g2['mode']=f.g3['mode']='synthetic-unpc-large-pilot';f.g2['pilot_admission_sha256']='a'*64;f.g2['policy']['normalization']='NFC_lowercase_fold_yo';f.pin()
        self.ru=self.p/'ru_dict.txt.gz';self.en=self.p/'en_dict.txt.gz';self.ru.write_bytes(gzip.compress('тёстовая 70\nмир 1\n'.encode(),mtime=0));self.en.write_bytes(gzip.compress(b'test 99\nhello 3\n',mtime=0))
        self.dict={'status':'diagnostic_only_not_release','mode':f.g2['mode'],'g2_receipt_sha256':f.g2sha,'train_sha256':f.g2['train_sha256'],'g2_manifest_sha256':f.g2['manifest_sha256'],'g2_scope_sha256':f.g2['scope_sha256'],'train_lexical_tokens':{l:f.g2['counts']['train']['lexical_tokens'][l] for l in ('ru','en')},'dictionary_scope_sha256':None,'lexical_inputs':M.DICTIONARY_PINS,'builder_sha256':S.row_for((ROOT/'scripts/build_train_only_dictionaries.py').read_bytes())['sha256'],'blocked_rules_sha256':S.row_for((ROOT/'scripts/build_dicts.ps1').read_bytes())['sha256'],'policy':{'reference_tokens':M.REFERENCE_TOKENS,'minimum_denominator':M.MIN_DENOMINATOR,'ru_cap':450000,'en_cap':120000,'membership_only':True,'yo_policy':'canonical_if_present'},'outputs':{l:{**S.row_for(p.read_bytes()),'words':2} for l,p in [('ru',self.ru),('en',self.en)]},**{k:False for k in M.CURATOR_FLAGS}}
        self.dfile=self.p/'dictionary_receipt.json';self.sfile=self.p/'modern_scope.json';self.pin()
    def pin(self):
        f=self.fixture;raw=M.canonical(self.dict);self.dfile.write_bytes(raw);self.dpin=S.sha(raw)
        self.scope={'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY','purpose':'private-train-only-modern-augmentation','g2ReceiptSha256':f.g2sha,'g3ReceiptSha256':f.g3sha,'dictionaryReceiptSha256':self.dpin,'trainSha256':f.g2['train_sha256'],'g2ScopeSha256':f.g2['scope_sha256'],'pilotAdmissionSha256':'a'*64,'policy':M.POLICY,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'modelTrainingAllowed':False,'distributionAllowed':False,'source':{'name':'synthetic unit fixture','revision':f.g2['manifest_sha256'],'license':'fixture-only','reviewEvidence':'synthetic test data only'}}
        raw=M.canonical(self.scope);self.sfile.write_bytes(raw);self.spin=S.sha(raw)
    def run_compile(self,name='compiled'):
        f=self.fixture;return M.compile_counts(f.train,f.g2p,f.g2sha,f.g3p,f.g3sha,self.dfile,self.dpin,self.ru,self.en,self.sfile,self.spin,self.p/name,'a'*64)
    def blocked(self,pattern):
        with self.assertRaisesRegex(ValueError,pattern):self.run_compile()
        self.assertFalse((self.p/'compiled').exists())
    def rows(self,out,lang):return [json.loads(x) for x in (self.p/out/f'sources/modern-{lang}.jsonl').read_text().splitlines()]
    def test_exact_raw_counts_absent_fold_family_support_repeat(self):
        evidence=self.run_compile();self.assertEqual({x['word']:x['count'] for x in self.rows('compiled','ru')},{'синтетика':3,'фраза':3});self.assertEqual({x['word']:x['count'] for x in self.rows('compiled','en')},{'phrase':7,'synthetic':3})
        self.assertEqual(evidence,self.run_compile('repeat'));self.assertEqual(evidence['policy']['countUnit'],'RAW_OBSERVED_LEXICAL_OCCURRENCES');self.assertFalse(evidence['frequencywordsUsed']);self.assertFalse(evidence['validationRead']);self.assertFalse((self.p/'validation.jsonl').exists())
        self.assertEqual(evidence['counts']['en']['belowFamilySupport'],2);self.assertEqual(evidence['counts']['ru']['baseOccurrencesExcluded'],3)
        self.assertEqual((self.p/'compiled/sources/modern-en.jsonl').read_bytes(),(self.p/'repeat/sources/modern-en.jsonl').read_bytes())
    def test_curator_flags_mismatch(self):
        self.dict['frequencywords_used']=True;self.pin();self.blocked('FrequencyWords')
    def test_curator_train_mismatch(self):
        self.dict['train_sha256']='b'*64;self.pin();self.blocked('train/scope identities')
    def test_base_byte_tamper(self):
        self.en.write_bytes(gzip.compress(b'test 98\nhello 3\n',mtime=0));self.blocked('base bytes differ')
    def test_curator_producer_hash_mismatch(self):
        self.dict['builder_sha256']='b'*64;self.pin();self.blocked('provenance differs')
    def test_scope_mismatch_even_repin(self):
        self.scope['productionReplacementAllowed']=True;raw=M.canonical(self.scope);self.sfile.write_bytes(raw);self.spin=S.sha(raw);self.blocked('scope mismatch')
    def test_curator_receipt_actual_public_adapter_synthetic(self):
        out=S.lineage_output('data/ru_dict.txt.gz',{'receiptType':'train-only-dictionary-v1'},self.dict);self.assertEqual(out,S.row_for(self.ru.read_bytes()))
        bad=copy.deepcopy(self.dict);bad['legacy_dictionary_used']=True
        with self.assertRaises(ValueError):S.lineage_output('data/ru_dict.txt.gz',{'receiptType':'train-only-dictionary-v1'},bad)
    def test_lexical_builder_protect_only_overlap(self):
        self.run_compile();compiled=self.p/'compiled';inputs=self.p/'lexical-input';inputs.mkdir();bases=[];sources=json.loads((compiled/'DESCRIPTORS.json').read_bytes())
        def write(rel,b):q=inputs/rel;q.parent.mkdir(parents=True,exist_ok=True);q.write_bytes(b)
        for l,path in [('ru',self.ru),('en',self.en)]:
            rel=f'bases/{l}_dict.txt.gz';b=path.read_bytes();write(rel,b);artifact={'path':rel,'role':'verified-new-base-dictionary','lang':l,**S.row_for(b)};rp=f'receipts/base-{l}.json';rr=M.canonical({'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY','source':self.scope['source'],'artifact':artifact});write(rp,rr);bases.append({**artifact,'receipt':{'path':rp,**S.row_for(rr)}})
        for row in sources:
            for rel in (row['path'],row['receipt']['path']):write(rel,(compiled/rel).read_bytes())
        for l,word in [('ru','синтётика'),('en','synthetic')]:
            rel=f'sources/slang-{l}.jsonl';b=M.canonical({'word':word,'register':'slang'});write(rel,b);artifact={'path':rel,'role':'explicit-slang-labels','lang':l,**S.row_for(b)};rp=f'receipts/slang-{l}.json';rr=M.canonical({'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY','source':self.scope['source'],'artifact':artifact});write(rp,rr);sources.append({**artifact,'receipt':{'path':rp,**S.row_for(rr)}})
        manifest=M.canonical({'schemaVersion':1,'scope':L.SCOPE,'algorithm':L.FORMAT,'baseDictionaries':bases,'independentSources':sources});write('manifest.json',manifest);report=L.build(inputs,S.sha(manifest),self.p/'lexical-output')
        modern=json.loads((self.p/'lexical-output/data/modern_dict.json').read_bytes());slang=json.loads((self.p/'lexical-output/data/slang_dict.json').read_bytes());self.assertNotIn('synthetic',modern['en']);self.assertNotIn('синтетика',modern['ru']);self.assertIn('synthetic',slang['en']);self.assertIn('синтётика',slang['ru']);self.assertEqual(report['counts']['protectedFromModern'],{'ru':1,'en':1})

if __name__=='__main__':unittest.main(verbosity=2)
