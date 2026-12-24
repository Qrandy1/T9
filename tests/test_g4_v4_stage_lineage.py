#!/usr/bin/env python3
"""Synthetic v4 receipt metadata/header fixtures only. No training or corpora."""
from __future__ import annotations
import copy,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import stage_mixed_lineage as V
import stage_firefox_resources as S
from test_stage_mixed_resource_lineage import fixture_g2,g4_fixture,C,D,H,META,rebind_g4


def reseal_v4(r):
    """Compute exact producer digest fields from synthetic metadata, not fake evidence."""
    b=r['adapter_receipt'];i=b['input'];x=b['validation_exclusions'];version=r['bridge_version']
    corpus={'bridge_version':version,'profile':r['profile'],'g2_receipt_sha256':i['g2_receipt_sha256'],'g2_mode':r['g2_mode'],'g2_contract_version':i['g2_contract_version'],'g2_admission_receipt_sha256':i['g2_admission_receipt_sha256'],'g2_train_sha256':i['g2_train_sha256'],'g2_validation_sha256':i['g2_validation_sha256'],'validation_exclusion_set_sha256':x['exclusion_set_sha256'],'validation_output_records':x['after']['records'],'vocab_order_sha256':r['vocab_order_sha256'],'adapter_config':b['adapter_config'],'architecture':r['architecture']}
    b['corpus_identity_sha256']=D(corpus);r['corpus_identity_sha256']=D(corpus);r['adapter_receipt_sha256']=D(b)
    a=r['owner_model_training_authorization']['authorization'];a.update(bridge_receipt_sha256=D(b),corpus_identity_sha256=D(corpus),sources_sha256=D(b['sources']),validation_exclusions_sha256=x['exclusion_set_sha256']);r['owner_model_training_authorization']['pinned_sha256']=D(a)
    ident={'checkpoint_family':'t9-clean-v2-g4','bridge_version':version,'adapter_receipt_sha256':D(b),'corpus_identity_sha256':D(corpus),'vocab_order_sha256':r['vocab_order_sha256'],'config_sha256':r['config_sha256'],'profile':r['profile'],'architecture':r['architecture'],'training':r['training_config']};r['identity_sha256']=D(ident)


def fixture_v4(applied=True):
    g=fixture_g2();model,r,man,parity,cfg,vocab=g4_fixture(g);b=r['adapter_receipt'];version=V.BRIDGE_V4
    r['bridge_version']=b['bridge_version']=vocab['bridge_version']=version;b['outputs']['vocab.json']=META(C(vocab))
    before={k:copy.deepcopy(x) for k,x in b['validation'].items() if k!='role'};after=copy.deepcopy(before)
    by_lang={l:{'records':0,'lexical_tokens':0} for l in ('ru','en')};lex={'ru':0,'en':0,'total':0};by_source=[]
    if applied:
        # One synthetic validation row removed, the global connected family
        # persists because the other source has a remaining validation row.
        first=g['sources'][0];lex=copy.deepcopy(first['validation']['lexical_tokens']);before['unk_tokens']=1
        after['records']-=1;after['runs']-=1;after['bos_tokens']-=1;after['encoded_tokens']-=lex['total']+1
        for l in lex:after['lexical_tokens'][l]-=lex[l]
        by_lang['en']={'records':1,'lexical_tokens':lex['total']}
        by_source=[{'source_id':first['source_id'],'revision':first['revision'],'records':1,'unk_tokens':1,'lexical_tokens':lex}]
        target=b['sources'][0];target.update(validation_records=0,validation_groups=0,validation_lexical_tokens={'ru':0,'en':0,'total':0});b['family_reconciliation']['validation_source_group_sum']-=1
    for s,src in zip(b['sources'],g['sources']):
        for split in ('train','validation'):
            for k in ('records','groups','lexical_tokens'):s['g2_'+split+'_'+k]=copy.deepcopy(src[split][k])
    b['validation']={**after,'excluded_oov_collisions':int(applied),'role':'eval_only_never_vocab_or_freq'}
    b['validation_exclusions']={'applied':applied,'reason':'oov_to_unk_encoded_document_collision_with_train' if applied else None,'rule':V.EXCLUSION_RULE,'g2_receipt_sha256':D(g),'g2_validation_sha256':g['validation_sha256'],'g2_validation_bytes':g['validation_bytes'],'before':before,'after':after,'excluded_records':int(applied),'excluded_encoded_tokens':lex['total']+int(applied),'excluded_lexical_tokens':lex,'excluded_unk_tokens':int(applied),'excluded_by_lang':by_lang,'excluded_by_source':by_source,'exclusion_set_sha256':H('synthetic exclusion fingerprint list') if applied else V.EMPTY_EXCLUSIONS_SHA,'train_changed':False,'vocab_changed':False}
    reseal_v4(r)
    return model,r,{'g2':g,'config':cfg,'vocab':vocab,'manifest':man,'parity':parity}

class TestG4V4(unittest.TestCase):
    def check(self,fixture):
        model,r,ev=fixture;self.assertEqual(V.g4_receipt(r),META(model));return V.g4_evidence(r,ev,{k:C(x) for k,x in ev.items()},model)
    def reject(self,mutator,*,applied=True,reseal=True):
        f=fixture_v4(applied);r=f[1];mutator(r,r['adapter_receipt']['validation_exclusions'])
        if reseal:reseal_v4(r)
        with self.assertRaises(ValueError):self.check(f)
    def test_v4_actual_stage_receipt_route(self):
        model,r,ev=fixture_v4();base={'commit':'a'*40,'tree':'b'*40}
        rows={rel:{'disposition':'retain-disputed-ab-only','rights':'DISPUTED','lineage':{'kind':'base-resource-ab-comparator',**base}} for rel in S.RESOURCES}
        raw=C(r);blobs={'data/neural_lm.bin.gz':model,'receipts/model.json':raw};evidence={}
        for k,obj in ev.items():
            path='receipts/'+k+'.json';blobs[path]=C(obj);evidence[k]={'path':path,**META(blobs[path])}
        rows['data/neural_lm.bin.gz']={'disposition':'replace-local-test-only','rights':'OPERATOR_REVIEWED_REPLACEMENT_PREFLIGHT','lineage':{'kind':'receipt-bound','receiptType':'g4-training-export-v1','receiptPath':'receipts/model.json','receipt':META(raw),'evidence':evidence}}
        # Same actual local preflight path; no JS parser, real model or stage is
        # claimed for this deliberately metadata/header-only fixture.
        S.verify_lineage(rows,blobs,base)
        blobs['receipts/g2.json']+=b' '
        with self.assertRaises(ValueError):S.verify_lineage(rows,blobs,base)
    def test_v4_valid_nonempty_exclusions(self):self.check(fixture_v4())
    def test_v4_valid_empty_exclusions(self):self.check(fixture_v4(False))
    def test_v4_before_counts(self):self.reject(lambda r,x:x['before'].__setitem__('records',5))
    def test_v4_effective_validation_counts(self):self.reject(lambda r,x:r['adapter_receipt']['validation'].__setitem__('excluded_oov_collisions',0))
    def test_v4_removed_unk(self):self.reject(lambda r,x:x.__setitem__('excluded_unk_tokens',0))
    def test_v4_removed_source_counts(self):self.reject(lambda r,x:x['excluded_by_source'][0].__setitem__('records',2))
    def test_v4_declared_lang_total(self):self.reject(lambda r,x:x['excluded_by_lang']['en'].__setitem__('lexical_tokens',0))
    def test_v4_original_source_counts(self):self.reject(lambda r,x:r['adapter_receipt']['sources'][0].__setitem__('g2_validation_records',0))
    def test_v4_effective_source_count(self):self.reject(lambda r,x:r['adapter_receipt']['sources'][0].__setitem__('validation_records',1))
    def test_v4_forbid_modified_vocab(self):self.reject(lambda r,x:x.__setitem__('vocab_changed',True))
    def test_v4_forbid_modified_train(self):self.reject(lambda r,x:x.__setitem__('train_changed',True))
    def test_v4_empty_hash_mismatch(self):self.reject(lambda r,x:x.__setitem__('exclusion_set_sha256',H('bad-empty')),applied=False)
    def test_v4_nonempty_cannot_use_empty_hash(self):self.reject(lambda r,x:x.__setitem__('exclusion_set_sha256',V.EMPTY_EXCLUSIONS_SHA))
    def test_v4_authorization_wrong_exclusion_sha_even_repinned(self):
        f=fixture_v4();a=f[1]['owner_model_training_authorization'];a['authorization']['validation_exclusions_sha256']=H('other excluded set');a['pinned_sha256']=D(a['authorization'])
        with self.assertRaises(ValueError):self.check(f)
    def test_v4_corpus_identity_wrong_exclusion_binding_even_repinned(self):
        f=fixture_v4();r=f[1];r['adapter_receipt']['validation_exclusions']['exclusion_set_sha256']=H('different set')
        # Rebind embedded hash and authorization but not old corpus identity.
        r['adapter_receipt_sha256']=D(r['adapter_receipt']);a=r['owner_model_training_authorization'];a['authorization']['bridge_receipt_sha256']=r['adapter_receipt_sha256'];a['authorization']['validation_exclusions_sha256']=H('different set');a['pinned_sha256']=D(a['authorization'])
        with self.assertRaises(ValueError):self.check(f)
    def test_v3_cannot_smuggle_v4_exclusion(self):
        g=fixture_g2();m,r,ma,p,c,v=g4_fixture(g);r['adapter_receipt']['validation_exclusions']=fixture_v4()[1]['adapter_receipt']['validation_exclusions'];rebind_g4(r)
        with self.assertRaises(ValueError):self.check((m,r,{'g2':g,'config':c,'vocab':v,'manifest':ma,'parity':p}))

if __name__=='__main__':unittest.main(verbosity=2)
