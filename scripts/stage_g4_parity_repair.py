#!/usr/bin/env python3
"""Receipt-only verification for the exact bb190b1 parity repair; no training.
Original immutable v1 training receipt and probe always remain present. A
corrected export may recompute FP32 for corrected topics, not substitute a
quantized value for the reference. Actual stage reruns pinned JS scorer.
"""
from __future__ import annotations
import math,re
from pathlib import Path
import stage_mixed_lineage as V

CHECKER_PATH='scripts/check_g4_parity_repair.js'
CHECKER_SHA='2ea7efeb96c72aff82cb570a81058192956b652abdd4715e7b6c09d2355aebd3'
BASE={'g2','config','vocab','manifest','parity'}
ENRICHED=BASE|{'correctedParity','diagnostic','jsParity'}
NATIVE=BASE|{'correctedReceipt','correctedManifest','correctedParity','jsParity'}
NATIVE_FILTER='len>=3 and not T9 TOPIC_STOPWORDS (NEURAL_TOPIC_STOPWORDS)'
ENRICHED_FILTER='len>=3 and not T9 TOPIC_STOPWORDS / JS NEURAL_TOPIC_STOPWORDS'
F=.25; Q=1e-4


def need(ok,msg):V.need(ok,msg)
def finite(x):return type(x) in (float,int) and math.isfinite(x)
def equal_num(x,y):return finite(x) and finite(y) and abs(x-y)<=1e-9

def gate(obj,tolerance,extra=None):
    need(type(obj) is dict and set(obj)=={'pass','tolerance','max_abs_diff'}|set(extra or {}) and obj['pass'] is True and obj['tolerance']==tolerance and finite(obj['max_abs_diff']) and 0<=obj['max_abs_diff']<=tolerance and all(obj[k] is v for k,v in (extra or {}).items()),'separate G4 parity gate not passed')
    return obj['max_abs_diff']

def stopwords():
    # Read only fixed, public source code, never a data/model/corpus file.
    raw=(Path(__file__).resolve().parents[1]/'src/engine/04c_neural_reranker.js').read_text(encoding='utf-8')
    m=re.search(r'const NEURAL_TOPIC_STOPWORDS = new Set\(\[(.*?)\]\);',raw,re.S)
    need(m is not None,'runtime topic stopwords unavailable')
    return set(re.findall(r"'([^']+)'",m.group(1)))

def mapped(raw,wordmap,lang,*,filter_topics):
    out=[]; seen=set(); stop=stopwords() if filter_topics else set()
    for w in raw[:20]:
        need(type(w) is str,'invalid topic word')
        s=w.strip().lower();key=s.replace('ё','е') if lang=='ru' else s
        if not s or filter_topics and (len(s)<3 or s in stop or key in stop):continue
        idx=wordmap.get(key)
        if idx is not None and idx not in seen:
            out.append((s,idx));seen.add(idx)
            if filter_topics and len(out)==10:break
    return out

def probe_pairs(original,new,vocab,native):
    need(type(new) is dict and new.get('schema_version')==2 and all(new.get(k)==original.get(k) for k in ('vocab_size','ru_count','en_count')) and len(new.get('probes',[]))==len(original['probes'])>0,'corrected probe metadata differs')
    words=vocab['words'];ru_count=vocab['ru_count'];stop=stopwords();rows=[]
    for p,n in zip(original['probes'],new['probes']):
        lang=p['lang'];start,end=(5,5+ru_count) if lang=='ru' else (5+ru_count,len(words));wordmap={w:i for i,w in enumerate(words) if start<=i<end}
        need(n.get('lang')==lang and n.get('ctx_ids')==p['ctx_ids'] and n.get('ctx_words')==p['ctx_words'] and len(n['cands'])==len(p['cands'])>0,'corrected probe changed original context/candidates')
        if native:
            usable=[w for w in words[start:end] if len(w)>=3]
            eligible=lambda w:len(w)>=4 and w not in stop and (lang!='ru' or w.replace('ё','е') not in stop)
            topics=([w for w in usable[2:] if eligible(w)] or [w for w in usable if eligible(w)])[:3]
            need(n['topic_words']==topics and n['topic_ids']==[wordmap[w] for w in topics],'native corrected topics not exact producer selection')
        else:
            pair=mapped(p['topic_words'],wordmap,lang,filter_topics=True)
            need(n.get('topic_words_original')==p['topic_words'] and n['topic_words']==[w for w,_ in pair] and n['topic_ids']==[i for _,i in pair],'enriched corrected topic filtering mismatch')
        need(len(n['topic_words'])==len(n['topic_ids']) and len(n['topic_ids'])==len(set(n['topic_ids'])) and all(type(i) is int and start<=i<end for i in n['topic_ids']),'corrected topic IDs invalid')
        diffs=[]
        for c,d in zip(p['cands'],n['cands']):
            need(set(d)==set(c)|{'quantized_logit'} and all(d[k]==c[k] for k in c if native and k!='fp32_logit' or not native) and finite(d['fp32_logit']) and finite(d['quantized_logit']) and start<=d['id']<end,'corrected candidate identity/reference mismatch')
            if native and n['topic_ids']==[i for _,i in mapped(p['topic_words'],wordmap,lang,filter_topics=False)]:
                need(equal_num(d['fp32_logit'],c['fp32_logit']),'FP32 changed despite identical topics')
            diffs.append(abs(d['fp32_logit']-d['quantized_logit']))
        rows.append((p,n,max(diffs),wordmap))
    return rows

def check_js(report,new,rows,model_hash,arch):
    fields={'status','model','model_sha256','vocab_size','ru_count','en_count','special_count','dim','ffn_dim','num_layers','num_heads','topic_hidden_dim','probes','candidates_checked','quantized_python_vs_js','fp32_to_quantized_fidelity','tolerance','per_probe'}
    need(set(report)==fields and report['status']=='t9nl-js-parity-ok' and report['model_sha256']==model_hash and report['model']=='neural_lm.bin.gz' and report['special_count']==5 and report['tolerance']==F and all(report[k]==new[k] for k in ('vocab_size','ru_count','en_count')) and all(report[k]==arch[k] for k in ('dim','ffn_dim','num_layers','num_heads','topic_hidden_dim')),'JS parity report identity/schema mismatch')
    q=gate(report['quantized_python_vs_js'],Q);f=gate(report['fp32_to_quantized_fidelity'],F,{'fp32_reference_preserved':True})
    need(type(report['per_probe']) is list and report['probes']==len(report['per_probe'])==len(rows) and report['candidates_checked']==sum(len(n['cands']) for p,n,d,w in rows),'JS report coverage mismatch')
    quant=[]
    for row,(p,n,d,w) in zip(report['per_probe'],rows):
        need(set(row)=={'lang','ctx_len','topic_count','candidates','max_quantized_python_vs_js_diff','max_fp32_to_quantized_diff'} and row['lang']==n['lang'] and row['ctx_len']==len(n['ctx_ids']) and row['topic_count']==len(n['topic_words']) and row['candidates']==len(n['cands']) and finite(row['max_quantized_python_vs_js_diff']) and 0<=row['max_quantized_python_vs_js_diff']<=Q and equal_num(row['max_fp32_to_quantized_diff'],d),'JS per-probe count/fidelity mismatch')
        quant.append(row['max_quantized_python_vs_js_diff'])
    need(equal_num(q,max(quant)) and equal_num(f,max(d for _,_,d,_ in rows)),'JS aggregate parity maxima mismatch')

def check_diagnostic(diag,original,new,rows,model_hash):
    need(diag.get('model_sha256')==model_hash and diag.get('model')=='neural_lm.bin.gz' and diag.get('probe_schema_version')==1 and diag.get('quantized_reference_source')=='exact_dequantization_of_actual_T9NL_bytes' and diag.get('topic_filter')==ENRICHED_FILTER.removeprefix('len>=3 and not ') and len(diag.get('probes',[]))==len(rows),'diagnostic identity mismatch')
    pure=gate(diag['fp32_to_quantized_same_topics'],F);same=[];effects=[];filtered=[];mismatches=[]
    for row,(p,n,d,wm) in zip(diag['probes'],rows):
        old_ids=p.get('topic_ids') if p.get('topic_ids') is not None else [x for _,x in mapped(p['topic_words'],wm,p['lang'],filter_topics=False)]
        mismatch=old_ids!=n['topic_ids'];mismatches.append(mismatch)
        need(row['lang']==p['lang'] and row['ctx_ids']==p['ctx_ids'] and row['topic_words_original']==p['topic_words'] and row['reference_topic_ids']==old_ids and row['js_topic_ids']==n['topic_ids'] and row['topic_filter_mismatch'] is mismatch and len(row['candidates'])==len(n['cands']),'diagnostic probe linkage mismatch')
        for c,x in zip(n['cands'],row['candidates']):
            need(x['word']==c['word'] and x['id']==c['id'] and x['fp32_logit']==c['fp32_logit'] and x['quantized_python_js_topics']==c['quantized_logit'] and finite(x['quantized_python_same_topics']),'diagnostic candidate linkage mismatch')
            a=abs(c['fp32_logit']-x['quantized_python_same_topics']);b=abs(x['quantized_python_same_topics']-c['quantized_logit']);z=abs(c['fp32_logit']-c['quantized_logit'])
            need(all(equal_num(x[k],v) for k,v in [('abs_fp32_minus_quantized_same_topics',a),('abs_topic_filter_effect',b),('abs_fp32_minus_quantized_js_topics',z)]),'diagnostic differences disagree')
            same.append(a);effects.append(b);filtered.append(z)
    need(diag['topic_filter_mismatch_detected'] is any(mismatches) and new['topic_filter_originally_mismatched'] is any(mismatches) and equal_num(pure,max(same)) and equal_num(diag['topic_filter_effect']['max_abs_diff'],max(effects)) and equal_num(diag['fp32_vs_quantized_with_js_topics']['max_abs_diff'],max(filtered)),'diagnostic aggregate mismatch')

def verify(r,ev,raws,model):
    need(set(ev) in (ENRICHED,NATIVE),'repaired parity must preserve original receipt/probe and supply separate exact evidence')
    g=V.g4_evidence(r,{k:ev[k] for k in BASE},{k:raws[k] for k in BASE},model)
    mh=V.sha(model);need(mh==r['model_output']['sha256'],'original model bytes do not match training receipt')
    old=ev['parity'];new=ev['correctedParity'];native=set(ev)==NATIVE
    rows=probe_pairs(old,new,ev['vocab'],native)
    if native:
        corrected=ev['correctedReceipt'];need(set(corrected)==V.G4_FIELDS|{'parity_reference'} and all(corrected[k]==r[k] for k in V.G4_FIELDS-{'model_output','training_metrics','environment'}),'new native export changed original training identity')
        reference=corrected['parity_reference'];summary=new['fp32_to_quantized'];need(set(new)=={'schema_version','note','topic_filter','vocab_size','ru_count','en_count','fp32_to_quantized','probes'} and new['topic_filter']==NATIVE_FILTER and set(summary)=={'quantized_model_sha256','fp32_to_quantized_max_abs_diff','fp32_to_quantized_tolerance','fp32_to_quantized_pass'} and summary['quantized_model_sha256']==mh and summary['fp32_to_quantized_tolerance']==F and summary['fp32_to_quantized_pass'] is True and equal_num(summary['fp32_to_quantized_max_abs_diff'],max(d for _,_,d,_ in rows)) and 0<=summary['fp32_to_quantized_max_abs_diff']<=F,'native FP32 fidelity summary invalid')
        need(reference=={'reference_schema_version':2,'fp32_reference_preserved':True,'quantized_reference_source':'exact_dequantization_of_exported_t9nl_bytes','quantized_python_vs_js':'not_run_by_trainer; verify with check_t9nl_parity.js','probe_count':len(rows),**summary},'native exporter parity_reference mismatch')
        mo=corrected['model_output'];orig=r['model_output'];need(set(mo)==set(orig) and all(mo[k]==orig[k] for k in orig if k not in ('manifest_bytes','manifest_sha256','parity_bytes','parity_sha256')) and V.identity(raws['correctedManifest'])==V.metadata_from(mo,'manifest_bytes','manifest_sha256') and ev['correctedManifest']==ev['manifest'] and V.identity(raws['correctedParity'])==V.metadata_from(mo,'parity_bytes','parity_sha256'),'corrected export artifact/receipt bytes mismatch')
    else:
        need(set(new)==set(old)|{'topic_filter','topic_filter_originally_mismatched','quantized_model_sha256','fp32_reference_preserved'} and new['note']==old['note'] and new['topic_filter']==ENRICHED_FILTER and new['quantized_model_sha256']==mh and new['fp32_reference_preserved'] is True,'enriched probe altered original reference')
        check_diagnostic(ev['diagnostic'],old,new,rows,mh)
    check_js(ev['jsParity'],new,rows,mh,r['architecture'])
    return g
