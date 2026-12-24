#!/usr/bin/env python3
"""Synthetic G2/G3 schema fixtures only; no real corpus or validation file."""
import copy, hashlib, json, os, subprocess, sys, tempfile, unittest
from pathlib import Path
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
import build_verified_starter_json as B


def digest(x):return hashlib.sha256(x).hexdigest()
def raw(x):return (json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n').encode()


class VerifiedStarter(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='t9-verified-starter-unit-');self.addCleanup(self.tmp.cleanup);self.p=Path(self.tmp.name)
        self.train=self.p/'train.jsonl';self.g2p=self.p/'process_receipt.json';self.g3p=self.p/'ngram_receipt.json'
        self.rows=[]
        for i in range(3):
            for lang,run in [('ru',['синтетика','тестовая','фраза']),('en',['synthetic','test','phrase'])]:
                self.rows.append({'source_id':'synthetic-unit-fixture','revision':'fixture-v1','doc_id':f'doc{i}','declared_family_id':f'family{i}','family_id':digest(f'family{i}'.encode()),'lang':lang,'source_sha256':digest(lang.encode()),'tokens':run,'token_runs':[run],'split':'train'})
        # Single family repeated more than three times must not create eligible
        # suggestions; mixed scripts and punctuation runs never bridge gaps.
        for i in range(4):
            run=['oneoff','marker','phrase'];self.rows.append({'source_id':'synthetic-unit-fixture','revision':'fixture-v1','doc_id':f'oneoff{i}','declared_family_id':'singleton','family_id':digest(b'singleton'),'lang':'en','source_sha256':digest(b'en'),'tokens':run,'token_runs':[run],'split':'train'})
        self.sync()
    def sync(self):
        data=b''.join(raw(x) for x in self.rows);self.train.write_bytes(data)
        use={}
        fam=set()
        for d in self.rows:
            fam.add(d['family_id']);k=d['source_sha256'];u=use.setdefault(k,{'source_id':d['source_id'],'revision':d['revision'],'source_sha256':k,'records':0,'lexical_tokens':{'ru':0,'en':0,'total':0}});u['records']+=1
            for tok in d['tokens']:
                l=B.lang(tok) if isinstance(tok,str) else 'en';l=l or 'en';u['lexical_tokens'][l]+=1;u['lexical_tokens']['total']+=1
        tr={'records':len(self.rows),'groups':len(fam),'lexical_tokens':{l:sum(u['lexical_tokens'][l] for u in use.values()) for l in ('ru','en','total')}}
        va={'records':2,'groups':1,'lexical_tokens':{'ru':3,'en':3,'total':6}}
        self.g2={'schema_version':1,'stage':'G2','mode':'synthetic','train_sha256':digest(data),'train_bytes':len(data),'validation_sha256':digest(b'synthetic-not-materialized-validation'),'validation_bytes':99,'intake_sha256':digest(b'i'),'intake_receipt_sha256':digest(b'ir'),'manifest_sha256':digest(b'm'),'scope_sha256':digest(b'scope'),'policy':{'split':B.POLICY_SPLIT,'boundary':'token_runs_preserve_gap'},'counts':{'train':tr,'validation':va},'sources':[{'source_id':'synthetic-unit-fixture','revision':'fixture-v1','train':tr}]}
        self.g3={'schema_version':1,'stage':'G3','mode':'synthetic','status':'complete','production_replacement_allowed':False,'training_allowed':False,'train_sha256':self.g2['train_sha256'],'validation_sha256':self.g2['validation_sha256'],'manifest_sha256':self.g2['manifest_sha256'],'scope_sha256':self.g2['scope_sha256'],'train_counts':tr,'validation_counts_declared_by_g2_unparsed':va,'actual_train_source_usage':sorted(use.values(),key=lambda d:(d['source_id'],d['revision'],d['source_sha256']))}
        self.pin()
    def pin(self):
        data=raw(self.g2);self.g2p.write_bytes(data);self.g2sha=digest(data);self.g3['process_receipt_sha256']=self.g2sha
        self.g3['input']={'g2_receipt_sha256':self.g2sha,'g2_receipt_bytes':len(data),**{k:self.g2[k] for k in ('intake_sha256','intake_receipt_sha256','train_sha256','train_bytes','validation_sha256','validation_bytes')},'validation_role':'byte_integrity_only_not_parsed'}
        self.write_g3()
    def write_g3(self):
        data=raw(self.g3);self.g3p.write_bytes(data);self.g3sha=digest(data)
    def invoke(self,name='out',**kwargs):
        return B.verified_build(self.train,self.g2p,self.g2sha,self.g3p,self.g3sha,self.p/name,**kwargs)
    def blocked(self,pattern):
        with self.assertRaisesRegex(ValueError,pattern):self.invoke()
        self.assertFalse((self.p/'out').exists())
    def test_exact_cli_reuse_and_repeat(self):
        args=[sys.executable,'-B',str(ROOT/'scripts/build_verified_starter_json.py'),'--train',str(self.train),'--g2-receipt',str(self.g2p),'--g2-sha256',self.g2sha,'--g3-receipt',str(self.g3p),'--g3-sha256',self.g3sha,'--out',str(self.p/'out')]
        got=subprocess.run(args,capture_output=True,check=True);e=json.loads(got.stdout)
        self.assertEqual(e['status'],B.STATUS);self.assertFalse(e['validationReadByWrapper']);self.assertFalse((self.p/'validation.jsonl').exists())
        bi=json.loads((self.p/'out/bigrams.json').read_bytes());tri=json.loads((self.p/'out/starter_trigrams.json').read_bytes());self.assertNotIn('oneoff',bi);self.assertEqual(bi['synthetic'],['test']);self.assertEqual(tri['синтетика\tтестовая'],['фраза'])
        self.assertEqual(e,self.invoke('repeat'));self.assertEqual({f.name:f.read_bytes() for f in (self.p/'out').iterdir()},{f.name:f.read_bytes() for f in (self.p/'repeat').iterdir()})
    def test_g2_sha_mismatch(self):
        self.g2p.write_bytes(self.g2p.read_bytes()+b' ');self.blocked('SHA-256 mismatch')
    def test_g3_link_tamper_with_valid_pin(self):
        self.g3['input']['g2_receipt_sha256']='a'*64;self.write_g3();self.blocked('does not bind exact')
    def test_validation_role_not_train(self):
        self.g3['input']['validation_role']='training_used';self.write_g3();self.blocked('does not bind exact')
    def test_changed_train_bytes(self):
        original=self.train.read_bytes();self.train.write_bytes(original.replace(b'phrase',b'phrasz',1));self.blocked('token runs mismatch|digest/size mismatch')
    def test_forged_val_row_split(self):
        self.rows[0]['split']='validation';self.sync();self.blocked('non-train')
    def test_duplicate_train_identity(self):
        self.rows.append(copy.deepcopy(self.rows[0]));self.sync();self.blocked('duplicate train')
    def test_family_relabel(self):
        self.rows[1]['family_id']=digest(b'newfamily');self.sync();self.blocked('declared family split')
    def test_mismatch_actual_source_usage(self):
        self.g3['actual_train_source_usage'][0]['records']+=1;self.write_g3();self.blocked('actual source/revision')
    def test_mismatch_g2_source_counters(self):
        self.g2['sources'][0]['train']=copy.deepcopy(self.g2['sources'][0]['train']);self.g2['sources'][0]['train']['records']+=1;self.pin();self.blocked('actual G2 source')
    def test_non_native_pilot_requires_separate_admission_pin(self):
        self.g2['mode']=self.g3['mode']='real-unpc-large-pilot';self.g2['pilot_admission_sha256']='a'*64;self.pin();self.blocked('unsupported/unpinned')
    def test_prior_combined_mode_requires_matching_admission_pin_synthetic_fixture(self):
        # Emulated receipt mode only; no real corpus or actual admission claimed.
        self.g2['mode']=self.g3['mode']='real-tatoeba-common-voice-diagnostic';self.g2['pilot_admission_sha256']='a'*64;self.pin()
        with self.assertRaisesRegex(ValueError,'unsupported/unpinned'):self.invoke(pilot_admission_sha256='b'*64)
        result=self.invoke('local-fixture',pilot_admission_sha256='a'*64);self.assertEqual(result['pilotAdmissionSha256'],'a'*64);self.assertEqual(result['legalReleaseAuthority'],'NONE')
    def test_no_training_rights_claim(self):
        self.g3['training_allowed']=True;self.write_g3();self.blocked('complete diagnostic G3')
    def test_fs_symlink_not_read(self):
        other=self.p/'other';self.train.rename(other);self.train.symlink_to(other);self.blocked('symlink')

if __name__=='__main__':unittest.main(verbosity=2)
