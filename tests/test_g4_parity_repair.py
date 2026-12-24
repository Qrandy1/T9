#!/usr/bin/env python3
"""Synthetic metadata-only repair fixtures; no model training or actual parity claims."""
from __future__ import annotations
import copy,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import stage_g4_parity_repair as P
import stage_firefox_resources as S
from test_g4_v4_stage_lineage import fixture_v4
from test_stage_mixed_resource_lineage import C,D,META


def fixture(native=False):
    model,r,ev=fixture_v4();old=ev['parity'];new=copy.deepcopy(old);new['schema_version']=2;mh=META(model)['sha256'];v=ev['vocab'];di=[];rows=[]
    for p,n in zip(old['probes'],new['probes']):
        n['topic_ids']=[v['words'].index(w) for w in n['topic_words']]
        if not native:n['topic_words_original']=p['topic_words'][:]
        cr=[]
        for c in n['cands']:
            c['quantized_logit']=0.01;cr.append({'word':c['word'],'id':c['id'],'fp32_logit':c['fp32_logit'],'quantized_python_same_topics':0.01,'quantized_python_js_topics':0.01,'abs_fp32_minus_quantized_same_topics':0.01,'abs_topic_filter_effect':0.0,'abs_fp32_minus_quantized_js_topics':0.01})
        rows.append({'lang':n['lang'],'ctx_len':len(n['ctx_ids']),'topic_count':len(n['topic_words']),'candidates':len(n['cands']),'max_quantized_python_vs_js_diff':0.000001,'max_fp32_to_quantized_diff':0.01})
        di.append({'lang':p['lang'],'ctx_ids':p['ctx_ids'],'topic_words_original':p['topic_words'],'reference_topic_ids':n['topic_ids'],'js_topic_ids':n['topic_ids'],'topic_words_dropped_by_js_filter':[],'topic_filter_mismatch':False,'candidates':cr})
    if native:
        new['note']='FP32 and exact dequantized-quantized Python references for T9NL v1; both use the same JS-compatible filtered topic_ids';new['topic_filter']=P.NATIVE_FILTER
        summary={'quantized_model_sha256':mh,'fp32_to_quantized_max_abs_diff':0.01,'fp32_to_quantized_tolerance':0.25,'fp32_to_quantized_pass':True};new['fp32_to_quantized']=summary
        receipt=copy.deepcopy(r);receipt['parity_reference']={'reference_schema_version':2,'fp32_reference_preserved':True,'quantized_reference_source':'exact_dequantization_of_exported_t9nl_bytes','quantized_python_vs_js':'not_run_by_trainer; verify with check_t9nl_parity.js','probe_count':len(rows),**summary};receipt['model_output'].update(parity_bytes=len(C(new)),parity_sha256=D(new));receipt['training_metrics']['export_only']=True
        ev.update(correctedReceipt=receipt,correctedManifest=copy.deepcopy(ev['manifest']))
    else:
        new.update(topic_filter=P.ENRICHED_FILTER,topic_filter_originally_mismatched=False,quantized_model_sha256=mh,fp32_reference_preserved=True)
        ev['diagnostic']={'model_sha256':mh,'model':'neural_lm.bin.gz','probe':'parity_probe.json','probe_schema_version':1,'quantized_reference_source':'exact_dequantization_of_actual_T9NL_bytes','topic_filter':P.ENRICHED_FILTER.removeprefix('len>=3 and not '),'topic_filter_mismatch_detected':False,'fp32_to_quantized_same_topics':{'pass':True,'tolerance':0.25,'max_abs_diff':0.01},'topic_filter_effect':{'max_abs_diff':0.0,'note':'diagnostic fixture'},'fp32_vs_quantized_with_js_topics':{'max_abs_diff':0.01,'note':'diagnostic fixture'},'probes':di,'enriched_probe_out':'synthetic'}
    ev['correctedParity']=new;ev['jsParity']={'model_sha256':mh,'model':'neural_lm.bin.gz','status':'t9nl-js-parity-ok','vocab_size':v['vocab_size'],'ru_count':v['ru_count'],'en_count':v['en_count'],'special_count':5,**{k:r['architecture'][k] for k in ('dim','ffn_dim','num_layers','num_heads','topic_hidden_dim')},'probes':len(rows),'candidates_checked':sum(x['candidates'] for x in rows),'quantized_python_vs_js':{'pass':True,'tolerance':0.0001,'max_abs_diff':0.000001},'fp32_to_quantized_fidelity':{'pass':True,'tolerance':0.25,'max_abs_diff':0.01,'fp32_reference_preserved':True},'tolerance':0.25,'per_probe':rows}
    return model,r,ev

class TestRepair(unittest.TestCase):
    def check(self,f):
        model,r,ev=f;return P.verify(r,ev,{k:C(v) for k,v in ev.items()},model)
    def reject(self,fn,native=False):
        f=fixture(native);fn(f[1],f[2]);
        with self.assertRaises(ValueError):self.check(f)
    def test_enriched_original_immutable(self):self.check(fixture())
    def test_native_export_original_immutable(self):self.check(fixture(True))
    def test_native_changed_topics_new_fp32_reference(self):
        model,r,ev=fixture(True)
        # Original reference topic differs, corrected producer topics unchanged.
        # Recomputed FP32 reference is permitted only with genuinely changed IDs.
        ev['parity']['probes'][0]['topic_words']=['слово']
        ev['parity']['probes'][0]['cands'][0]['fp32_logit']=0.2
        r['model_output'].update(parity_bytes=len(C(ev['parity'])),parity_sha256=D(ev['parity']))
        self.check((model,r,ev))
    def test_native_same_topics_changed_fp32_refused(self):
        model,r,ev=fixture(True)
        ev['parity']['probes'][0]['cands'][0]['fp32_logit']=0.2
        r['model_output'].update(parity_bytes=len(C(ev['parity'])),parity_sha256=D(ev['parity']))
        with self.assertRaises(ValueError):self.check((model,r,ev))
    def test_js_gate_fail(self):self.reject(lambda r,e:e['jsParity']['quantized_python_vs_js'].__setitem__('pass',False))
    def test_quantized_threshold_not_relaxed(self):self.reject(lambda r,e:e['jsParity']['quantized_python_vs_js'].__setitem__('tolerance',0.001))
    def test_fidelity_not_status_only(self):self.reject(lambda r,e:e['jsParity']['fp32_to_quantized_fidelity'].__setitem__('max_abs_diff',.26))
    def test_diagnostic_same_topics_fail(self):self.reject(lambda r,e:e['diagnostic']['fp32_to_quantized_same_topics'].__setitem__('pass',False))
    def test_original_fp32_cannot_be_substituted(self):self.reject(lambda r,e:e['correctedParity']['probes'][0]['cands'][0].__setitem__('fp32_logit',0.01))
    def test_actual_model_hash(self):self.reject(lambda r,e:e['correctedParity'].__setitem__('quantized_model_sha256','a'*64))
    def test_original_probe_changed(self):self.reject(lambda r,e:e['parity']['probes'][0]['cands'][0].__setitem__('fp32_logit',0.01))
    def test_missing_probe(self):self.reject(lambda r,e:e['jsParity']['per_probe'].pop())
    def test_native_receipt_new_identity_refused(self):self.reject(lambda r,e:e['correctedReceipt'].__setitem__('identity_sha256','a'*64),True)
    def test_native_export_probe_hash(self):self.reject(lambda r,e:e['correctedReceipt']['model_output'].__setitem__('parity_sha256','a'*64),True)
    def test_native_fidelity_gate_fail(self):self.reject(lambda r,e:e['correctedParity']['fp32_to_quantized'].__setitem__('fp32_to_quantized_pass',False),True)
    def test_topic_ids_changed(self):self.reject(lambda r,e:e['correctedParity']['probes'][0].__setitem__('topic_ids',[5]))
    def test_actual_staging_route_preflight_only(self):
        model,r,ev=fixture();base={'commit':'a'*40,'tree':'b'*40};raw=C(r)
        rows={rel:{'disposition':'retain-disputed-ab-only','rights':'DISPUTED','lineage':{'kind':'base-resource-ab-comparator',**base}} for rel in S.RESOURCES};blobs={'data/neural_lm.bin.gz':model,'receipts/model.json':raw};evidence={}
        for k,obj in ev.items():
            path='receipts/'+k.lower()+'.json';blobs[path]=C(obj);evidence[k]={'path':path,**META(blobs[path])}
        rows['data/neural_lm.bin.gz']={'disposition':'replace-local-test-only','rights':'OPERATOR_REVIEWED_REPLACEMENT_PREFLIGHT','lineage':{'kind':'receipt-bound','receiptType':'g4-parity-repair-v2','receiptPath':'receipts/model.json','receipt':META(raw),'evidence':evidence}}
        S.verify_lineage(rows,blobs,base);blobs['receipts/jsparity.json']+=b' '
        with self.assertRaises(ValueError):S.verify_lineage(rows,blobs,base)

if __name__=='__main__':unittest.main(verbosity=2)
