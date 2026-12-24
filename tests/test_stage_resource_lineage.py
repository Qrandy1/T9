#!/usr/bin/env python3
"""Synthetic-only unified lineage manifest tests; no private/resource corpus."""
import copy,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'));sys.path.insert(0,str(ROOT/'tests'))
import stage_firefox_resources as S


class UnifiedLineage(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='t9-lineage-unit-');self.addCleanup(self.tmp.cleanup);self.p=Path(self.tmp.name)
        self.input=self.p/'inputs';self.input.mkdir();self.plan_file=self.p/'reviewed-plan.json';self.base={'commit':'a'*40,'tree':'b'*40}
        self.orig={rel:('synthetic-base:'+rel).encode() for rel in S.RESOURCES};self.meta={rel:S.row_for(v) for rel,v in self.orig.items()}
        self.rows={rel:{'disposition':'retain-disputed-ab-only' if rel in S.DISPUTED else 'retain-unreviewed-ab-only','rights':'DISPUTED' if rel in S.DISPUTED else 'UNREVIEWED','lineage':{'kind':'base-resource-ab-comparator',**self.base}} for rel in S.RESOURCES}
        self.doc={'schemaVersion':2,'scope':'LOCAL_STAGING_NO_GO','base':self.base,'legalReleaseAuthority':'NONE','resources':self.rows}
    def write(self,rel,b):
        path=self.input/rel;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(b);return path
    def replace_empty(self,rel='data/modern_dict.json',b=S.EMPTY_BYTES):
        self.write(rel,b);self.rows[rel]={'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY','lineage':{'kind':'empty-compatible-v1','recipe':'UTF8_EMPTY_OBJECT_LF_NO_INPUTS'}}
    def replace_receipt(self,rel,b,receipt,receipt_type,path='receipts/producer.json'):
        raw=(json.dumps(receipt,sort_keys=True)+'\n').encode();self.write(rel,b);self.write(path,raw)
        self.rows[rel]={'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY','lineage':{'kind':'receipt-bound','receiptType':receipt_type,'receiptPath':path,'receipt':S.row_for(raw)}}
    def generate(self,name='manifest.json'):
        raw=json.dumps(self.doc,sort_keys=True).encode();self.plan_file.write_bytes(raw)
        # Isolated fixture of committed metadata only. Real base metadata reader
        # is checked separately against the known generated fingerprint.
        with patch.object(S,'require_identity',return_value=self.base),patch.object(S,'base_resource_metadata',return_value=self.meta):
            return S.create_lineage_manifest(ROOT,self.input,self.plan_file,S.sha(raw),self.base['commit'],self.base['tree'],self.p/name)
    def blocked(self,pattern):
        with self.assertRaisesRegex(ValueError,pattern):self.generate()
        self.assertFalse((self.p/'manifest.json').exists())
    def validate_manifest(self,name='manifest.json'):
        manifest=S.strict_json((self.p/name).read_bytes());plan,members,mode=S.approved_plan(manifest,self.base,self.orig)
        self.assertEqual(len(plan),9);self.assertEqual(mode,'pinned-candidate-manifest-v2');S.verify_lineage(plan,S.read_verified_members(self.input,members),self.base)
        return manifest,plan
    def test_exact_nine_manifest_actual_bytes_and_repeat(self):
        self.replace_empty();self.replace_empty('data/slang_dict.json')
        result=self.generate();manifest,plan=self.validate_manifest();self.assertEqual(result['resources'],9);self.assertEqual(result['legalReleaseAuthority'],'NONE')
        for rel in S.DISPUTED:self.assertEqual(plan[rel]['rights'],'DISPUTED')
        self.assertEqual(result,self.generate('repeat.json'));self.assertEqual((self.p/'manifest.json').read_bytes(),(self.p/'repeat.json').read_bytes())
    def test_actual_wrapper_receipt_binding(self):
        from test_build_verified_starter_json import VerifiedStarter
        fixture=VerifiedStarter('test_exact_cli_reuse_and_repeat');fixture.setUp()
        try:
            evidence=fixture.invoke();out=fixture.p/'out';r=out/'lineage.json';raw=r.read_bytes();self.write('receipts/starter-lineage.json',raw)
            for rel in ('data/bigrams.json','data/starter_trigrams.json'):
                self.write(rel,(out/Path(rel).name).read_bytes());self.rows[rel]={'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY','lineage':{'kind':'receipt-bound','receiptType':'verified-starter-v1','receiptPath':'receipts/starter-lineage.json','receipt':S.row_for(raw)}}
            self.generate();self.validate_manifest()
            self.write('data/bigrams.json',b'{"forged":[]}\n');self.blocked_on_second('producer receipt output bytes/SHA mismatch')
        finally:fixture.doCleanups()
    def test_actual_lexical_builder_receipt_binding(self):
        from test_build_clean_lexical_json import LexicalTests
        fixture=LexicalTests('test_exact_missing_addition_counts_and_slang_labels');fixture.setUp()
        try:
            fixture.source('counts','independent-augmentation-counts','ru',[{'word':'новинка','count':17}]);fixture.source('labels','explicit-slang-labels','en',[{'word':'sample','register':'slang'}]);fixture.make()
            out=fixture.root/'out';raw=(out/'RECEIPT.json').read_bytes();self.write('receipts/lexical.json',raw)
            for rel in ('data/modern_dict.json','data/slang_dict.json'):
                self.write(rel,(out/rel).read_bytes());self.rows[rel]={'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY','lineage':{'kind':'receipt-bound','receiptType':'verified-lexical-json-v1','receiptPath':'receipts/lexical.json','receipt':S.row_for(raw)}}
            self.generate();self.validate_manifest()
        finally:fixture.tearDown()
    def blocked_on_second(self,pattern):
        with self.assertRaisesRegex(ValueError,pattern):self.generate('second.json')
        self.assertFalse((self.p/'second.json').exists())
    def test_noncanonical_empty_rejected(self):
        self.replace_empty(b=b'{}');self.blocked('exact no-input recipe')
    def test_starter_cannot_use_empty_bypass(self):
        self.replace_empty('data/bigrams.json');self.blocked('unsupported resource producer')
    def test_manifest_not_self_release_authority(self):
        self.replace_empty();self.doc['legalReleaseAuthority']='APPROVED';self.blocked('invalid unified')
    def test_retained_model_dispute_not_relabelled(self):
        self.replace_empty();self.rows['data/neural_lm.bin.gz'].update(disposition='retain-reviewed-ab-only',rights='OPERATOR_REVIEWED_LOCAL_TEST_ONLY');self.blocked('must remain disputed')
    def test_missing_lineage_refused(self):
        self.replace_empty();del self.rows['data/en_dict.txt.gz']['lineage'];self.blocked('invalid lineage plan resource row')
    def test_unsafe_receipt_path_rejected_pre_read(self):
        self.replace_empty();self.rows['data/modern_dict.json']['lineage']={'kind':'receipt-bound','receiptType':'verified-lexical-json-v1','receiptPath':'receipts/../private.json','receipt':S.row_for(b'{}')};self.blocked('unsafe/noncanonical')
    def test_wrong_role_receipt_and_model_missing_training_lineage(self):
        self.replace_receipt('data/neural_lm.bin.gz',b'new-model',{'schemaVersion':1,'status':'RESEARCH_ONLY_NO_GO_MODEL_EXPORT','legalReleaseAuthority':'NONE','producer':{'revision':'a'*40,'codeSha256':'b'*64},'inputs':{},'outputs':{'neural_lm.bin.gz':S.row_for(b'new-model')}},'actual-model-export-v1');self.blocked('must bind actual training')
    def test_future_all_nine_lineage_routes_synthetic_metadata_only(self):
        # Synthetic receipt-schema fixtures, not a G3 run or training evidence.
        # Actual builder-generated starter/lexical receipts are tested above.
        self.replace_empty();self.replace_empty('data/slang_dict.json')
        assets={rel:('synthetic-new:'+rel).encode() for rel in ('data/en_dict.txt.gz','data/ru_dict.txt.gz','data/ngrams.bin.gz')}
        g3={'schema_version':1,'stage':'G3','status':'complete','production_replacement_allowed':False,'training_allowed':False,**{k:'a'*64 for k in ('process_receipt_sha256','train_sha256','validation_sha256','manifest_sha256','scope_sha256')},'actual_train_source_usage':[{'synthetic':True}],'artifacts':{Path(rel).name:S.row_for(v) for rel,v in assets.items()}}
        for rel,b in assets.items():self.replace_receipt(rel,b,g3,'native-g3-v1','receipts/g3.json')
        morph=b'synthetic-morph';m={'status':'research_only','no_legacy_neural_or_embedding':True,'modern_dict_used':False,'inputs':{k:'b'*64 for k in ('dictionary','builder','pymorphy','dict_wheel','dawg','setuptools')},'gzip_bytes':len(morph),'gzip_sha256':S.sha(morph)};self.replace_receipt('data/ru_morph.bin.gz',morph,m,'curator-morphology-v1','receipts/morph.json')
        model=b'synthetic-model';m={'schemaVersion':1,'status':'RESEARCH_ONLY_NO_GO_MODEL_EXPORT','legalReleaseAuthority':'NONE','producer':{'revision':'a'*40,'codeSha256':'b'*64},'inputs':{role:S.row_for(('synthetic-'+role).encode()) for role in ('g2-receipt','g3-receipt','training-receipt','checkpoint','config','vocab')},'outputs':{'neural_lm.bin.gz':S.row_for(model)}};self.replace_receipt('data/neural_lm.bin.gz',model,m,'actual-model-export-v1','receipts/model.json')
        from test_build_verified_starter_json import VerifiedStarter
        fixture=VerifiedStarter('test_exact_cli_reuse_and_repeat');fixture.setUp()
        try:
            fixture.invoke();out=fixture.p/'out';r=json.loads((out/'lineage.json').read_bytes())
            for rel in ('data/bigrams.json','data/starter_trigrams.json'):self.replace_receipt(rel,(out/Path(rel).name).read_bytes(),r,'verified-starter-v1','receipts/starter.json')
            report=self.generate();manifest,plan=self.validate_manifest();self.assertEqual(report['replacements'],sorted(S.RESOURCES));self.assertEqual(len(plan),9);self.assertEqual(manifest['legalReleaseAuthority'],'NONE')
        finally:fixture.doCleanups()
    def test_receipt_digest_mismatch_and_no_partial_manifest(self):
        b=b'new-model';self.replace_receipt('data/neural_lm.bin.gz',b,{},'actual-model-export-v1');self.write('receipts/producer.json',b'other');self.blocked('size/SHA-256 mismatch')
    def test_unknown_extra_never_accepted(self):
        self.replace_empty();self.write('old-private.json',b'not read');self.blocked('exact approved names')
    def test_v2_staging_rechecks_lineage_even_valid_manifest_pin(self):
        self.replace_empty();self.generate();manifest,plan=self.validate_manifest();manifest['resources']['data/modern_dict.json']['lineage']['recipe']='unknown'
        with self.assertRaises(ValueError):S.approved_plan(manifest,self.base,self.orig)

if __name__=='__main__':unittest.main(verbosity=2)
