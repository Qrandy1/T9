#!/usr/bin/env python3
"""Receipt-only validation of supported curator/G4 outputs for local staging.

These contracts verify supplied bytes and cross-links, not rights, model quality,
training authorization authenticity or corpus replay. No train/validation records,
producer execution, model training, network or release authority here.
"""
from __future__ import annotations
import gzip, hashlib, io, json, math, re, struct
from datetime import datetime

MIXED='mixed-approved-clean-corpus-v1'
SYNTHETIC='synthetic-unpc-large-pilot'
DICT_MODES={MIXED,SYNTHETIC,'real-unpc-large-pilot','real-tatoeba-common-voice-diagnostic'}
DICT_BUILDER='982f43436876c7babb6157dae88b49ebb28c0b9d9b6cc22067b9da832a41f7da'
BLOCKED_RULES='c51dc7c076fd9a6a795f186836008456e8c8672ce3c1870d3b20129e5251c1c5'
DICT_PINS={'us':'4ff7e0b6d86763e1e042ffd746e94cdf4432618702deac303a1669e2a838db04','gb':'82b22843c9958a1efac291e0ea7dbef22ce227dd4e5ca0fd84043cbc62e0a4f1','dictionary_wheel':'718bac64c73c10c16073a199402657283d9b64c04188b694f6d3e9b0d85440f4','reader_wheel':'4fab6fc097bd176cd783cd8421b757348ea5a460789e53b0f6bb64831380bab5'}
DICT_POLICY={'reference_tokens':100_000_000,'minimum_denominator':1_000_000,'ru_cap':450000,'en_cap':120000,'membership_only':True,'yo_policy':'canonical_if_present'}
MORPH_BUILDER='cef187e14aac168a2c06b55b89ecbfbbc326c02904f0738353c146c590e787f9'
MORPH_PINS={'builder':'bfd46b974043ef69a45ca451bdadf04b85928ceb6ad311ebecd40b96591dbbbe','pymorphy':'0254317c02ce3ea17e080b7fc9d675e44662b3a5296bae68605b7a41d25b36c3','dict_wheel':DICT_PINS['dictionary_wheel'],'dawg':DICT_PINS['reader_wheel'],'setuptools':'ca140b45d5325a9478f880e351484f62fef15f336462e449ca0c03c873d589c2'}
OLD_RU='3ccf07bc19adcb407d2bf8f4c1c085a12b97a6ae923a6b4603f9e832077ce6c1'
DICT_FLAGS=('validation_read','frequencywords_used','legacy_dictionary_used','positive_legacy_overlays_used','model_training_allowed','production_replacement_allowed','distribution_allowed')
MORPH_FLAGS=('modern_dict_used','frequencywords_used','validation_read','model_training_allowed','production_replacement_allowed','distribution_allowed')
VO_CODE={'post_g2_vo.py':'16f9ab18de0491ff2bcf154392dc019b76ccf552f97e21c54ac6d76658e86b4a','ngrams.py':'8c17dd2f35d0ab177dc8b0f61aa7d039075c8a4d5295d7788e53eb7146cda05e','vo_adapter.py':'16808648fbd788dd9c02457aa9ca95c3988eb73f88d86099f23a219c1432f002'}
VO_POS_MANIFEST='5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6'
BRIDGE='g4-clean-v2-bridge-v3'
BRIDGE_V4='g4-clean-v2-bridge-v4'
BRIDGES={BRIDGE,BRIDGE_V4}
EMPTY_EXCLUSIONS_SHA='37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570'
EXCLUSION_RULE=('exclude validation row only when its encoded token sequence collides with a train encoded sequence, the row contains <unk> from train-only OOV mapping, and its raw token sequence differs from every train raw sequence; non-UNK encoded collisions and lexical/family/source-doc leakage remain fatal')
CHECKPOINT_FAMILY='t9-clean-v2-g4'
SPECIAL=['<pad>','<unk>','<bos>','<comma>','<num>']
ARCH={'format':'T9NL','format_version':1,'dim':128,'ffn_dim':512,'num_layers':4,'num_heads':4,'topic_hidden_dim':128,'max_attn_window':9,'seq_len':32,'rope_base':1000.0,'special_tokens':SPECIAL}
G4_FIELDS={'schema_version','stage','kind','bridge_version','status','identity_sha256','profile','g2_mode','precision','amp_enabled','config_sha256','adapter_receipt_sha256','corpus_identity_sha256','vocab_order_sha256','architecture','training_config','owner_model_training_authorization','adapter_receipt','model_output','training_metrics','environment','gates'}
BRIDGE_FIELDS={'schema_version','stage','bridge_version','status','profile','config_sha256','adapter_config','architecture','input','sources','vocab','train','validation','g2_train_full','family_reconciliation','dev_decontamination','gates','outputs','corpus_identity_sha256'}
G4_GATES=('real_corpora_downloaded_by_tool','legacy_dataset_used','old_cache_used','validation_used_for_vocab_or_freq','closed_release_test_read','production_replacement_allowed','distribution_allowed','quality_claim','synthetic_or_smoke_quality_claim')


def need(ok,msg):
    if not ok:raise ValueError(msg)

def sha(raw):return hashlib.sha256(raw).hexdigest()
def canonical(obj):return (json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)+'\n').encode()
def obj_sha(obj):return sha(canonical(obj))
def valid_hash(h):return type(h) is str and re.fullmatch('[a-f0-9]{64}',h) is not None and h!='0'*64
def valid_rev(h):return type(h) is str and re.fullmatch(r'(?:[a-f0-9]{40}|[a-f0-9]{64})',h) is not None and h!='0'*len(h)
def pos(x):return type(x) is int and x>0
def uint(x):return type(x) is int and x>=0
def check_hashes(obj,fields):return all(valid_hash(obj.get(k)) for k in fields)
def flags_false(obj,fields):return isinstance(obj,dict) and all(obj.get(k) is False for k in fields)
def identity(raw):return {'bytes':len(raw),'sha256':sha(raw)}
def meta(obj):
    need(type(obj) is dict and set(obj)=={'bytes','sha256'} and pos(obj['bytes']) and valid_hash(obj['sha256']),'invalid producer artifact identity')
    return obj

def metadata_from(obj,bytes_field,sha_field):return meta({'bytes':obj.get(bytes_field),'sha256':obj.get(sha_field)})
def scoped_pin(r,field):
    need(r.get('mode') in DICT_MODES,'unrecognized curator mode');need(r.get(field) is None if r['mode']==SYNTHETIC else valid_hash(r.get(field)),'real diagnostic scope pin missing or synthetic scope falsely asserted')


def dictionary_receipt(r,lang):
    need(r.get('status')=='diagnostic_only_not_release' and flags_false(r,DICT_FLAGS) and check_hashes(r,('g2_receipt_sha256','train_sha256','g2_manifest_sha256','g2_scope_sha256')),'invalid train-only dictionary receipt or rights claim')
    scoped_pin(r,'dictionary_scope_sha256')
    need(r.get('builder_sha256')==DICT_BUILDER and r.get('blocked_rules_sha256')==BLOCKED_RULES and r.get('lexical_inputs')==DICT_PINS and r.get('policy')==DICT_POLICY,'dictionary producer/source/policy mismatch')
    totals=r.get('train_lexical_tokens');need(type(totals) is dict and set(totals)=={'ru','en'} and all(pos(v) for v in totals.values()),'invalid dictionary train token totals')
    out=r.get('outputs');need(type(out) is dict and set(out)=={'ru','en'},'dictionary pair missing')
    for l,o in out.items():
        need(type(o) is dict and set(o)=={'bytes','sha256','words'} and pos(o['words']) and o['words']<=DICT_POLICY[l+'_cap'],'invalid dictionary word cap/count')
        metadata_from(o,'bytes','sha256')
    need(out['ru']['sha256']!=OLD_RU,'prior disputed dictionary not new train-only output')
    return metadata_from(out[lang],'bytes','sha256')


def morph_receipt(r):
    need(r.get('status')=='diagnostic_only_not_release' and flags_false(r,MORPH_FLAGS) and r.get('no_legacy_neural_or_embedding') is True and check_hashes(r,('dictionary_receipt_sha256','ru_dictionary_sha256','g2_receipt_sha256','train_sha256','raw_sha256')),'invalid train-only morphology receipt or rights claim')
    scoped_pin(r,'morphology_scope_sha256')
    need(r.get('builder_sha256')==MORPH_BUILDER and r.get('morphology_inputs')==MORPH_PINS and r['ru_dictionary_sha256']!=OLD_RU and type(r.get('pythonhashseed')) is int and r['pythonhashseed']==0,'morphology producer/source mismatch')
    need(pos(r.get('raw_bytes')) and type(r.get('python')) is str and bool(r['python']) and type(r.get('zlib')) is str and bool(r['zlib']),'missing morphology raw/environment evidence')
    counts=r.get('counts');need(type(counts) is dict and set(counts)=={'paradigms','nouns','adjectives','verb_stems','exact_verbs'} and all(pos(x) for x in counts.values()),'invalid morphology counts')
    out=metadata_from(r,'gzip_bytes','gzip_sha256');need(out['bytes']<=245*1024,'morphology gzip exceeds producer cap');return out


def g2_receipt(g,raw):
    need(type(g.get('schema_version')) is int and g['schema_version']==1 and g.get('stage')=='G2' and g.get('mode') in DICT_MODES and canonical(g)==raw and check_hashes(g,('train_sha256','validation_sha256','manifest_sha256','scope_sha256')) and g['train_sha256']!=g['validation_sha256'],'G2 receipt identity mismatch')
    if g['mode']==MIXED:
        # Reuse the exact strict mixed receipt metadata validator, never train/validation rows.
        from mixed_g2_lexical_contract import validate_receipt
        validate_receipt(g,raw,max_train=16*1024**3)
    else:
        need(type(g.get('policy')) is dict and g['policy'].get('real_product_decontamination') is False and type(g.get('sources')) is list and bool(g['sources']) and pos(g.get('train_bytes')) and pos(g.get('validation_bytes')),'native G2 metadata missing')
        keys=set()
        for s in g['sources']:
            need(type(s) is dict and type(s.get('source_id')) is str and bool(s['source_id']) and valid_rev(s.get('revision')) and (s['source_id'],s['revision']) not in keys,'invalid native G2 source identity')
            keys.add((s['source_id'],s['revision']))
        for split in ('train','validation'):
            c=g.get('counts',{}).get(split,{});t=c.get('lexical_tokens',{});need(pos(c.get('records')) and pos(c.get('groups')) and c['groups']<=c['records'] and set(t)=={'ru','en','total'} and all(uint(v) for v in t.values()) and t['ru']+t['en']==t['total'],'native G2 count shape mismatch')
    return g


def dictionary_evidence(r,ev,raws):
    g=g2_receipt(ev['g2'],raws['g2']);need(sha(raws['g2'])==r['g2_receipt_sha256'] and g['mode']==r['mode'] and all(g[a]==r[b] for a,b in (('train_sha256','train_sha256'),('manifest_sha256','g2_manifest_sha256'),('scope_sha256','g2_scope_sha256'))) and {l:g['counts']['train']['lexical_tokens'][l] for l in ('ru','en')}==r['train_lexical_tokens'],'dictionary/G2 identity or train counts mismatch')
    if r['mode']==SYNTHETIC:need(set(ev)=={'g2'},'synthetic dictionary cannot consume real scope')
    else:
        need(set(ev)=={'g2','scope'} and sha(raws['scope'])==r['dictionary_scope_sha256'] and canonical(ev['scope'])==raws['scope'],'dictionary exact scope evidence required')
        expected={'schema_version':1,'scope':'private-train-only-dictionary-diagnostic','g2_receipt_sha256':r['g2_receipt_sha256'],'train_sha256':r['train_sha256'],'manifest_sha256':r['g2_manifest_sha256'],'g2_scope_sha256':r['g2_scope_sha256'],'lexical_inputs':DICT_PINS,'frequency_policy':DICT_POLICY,'dictionary_training_diagnostic_allowed':True,'production_replacement_allowed':False,'distribution_allowed':False,'model_training_allowed':False}
        need(ev['scope']==expected,'dictionary-specific admission scope mismatch')
    return g


def morph_evidence(r,ev,raws,dr,dr_sha,raw_gzip):
    need(r['dictionary_receipt_sha256']==dr_sha and r['ru_dictionary_sha256']==dr['outputs']['ru']['sha256'] and all(r[k]==dr[k] for k in ('mode','g2_receipt_sha256','train_sha256')),'morphology not linked to same staged train-only RU dictionary receipt')
    if r['mode']==SYNTHETIC:need(not ev,'synthetic morphology cannot consume real scope')
    else:
        need(set(ev)=={'scope'} and sha(raws['scope'])==r['morphology_scope_sha256'] and canonical(ev['scope'])==raws['scope'],'morphology exact scope evidence required')
        expected={'schema_version':1,'scope':'private-clean-ru-morphology-diagnostic','dictionary_receipt_sha256':dr_sha,'ru_dictionary_sha256':r['ru_dictionary_sha256'],'g2_receipt_sha256':r['g2_receipt_sha256'],'train_sha256':r['train_sha256'],'dictionary_scope_sha256':dr['dictionary_scope_sha256'],'pinned_morphology_inputs':MORPH_PINS,'morphology_diagnostic_allowed':True,'model_training_allowed':False,'production_replacement_allowed':False,'distribution_allowed':False}
        need(ev['scope']==expected,'morphology-specific admission scope mismatch')
    need(0<r['raw_bytes']<=200_000_000,'morphology decoded cap exceeded')
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(raw_gzip)) as f:raw=f.read(r['raw_bytes']+1)
    except (OSError,EOFError) as exc:raise ValueError('invalid morphology gzip') from exc
    need(len(raw)==r['raw_bytes'] and sha(raw)==r['raw_sha256'] and len(raw)>=32,'morphology raw hash/size mismatch')
    magic,version,p,n,a,s,v,l,reserved=struct.unpack_from('<4sHHiiiiii',raw)
    actual=dict(zip(('paradigms','nouns','adjectives','verb_stems','exact_verbs'),(p,n,a,s,v)))
    need(magic==b'T9RM' and version==1 and reserved==0 and l>0 and actual==r['counts'] and len(raw)==32+l+n*4+a+s*3+v*3,'morphology actual raw header/count mismatch')


def lexical_counts(x):
    return type(x) is dict and set(x)=={'ru','en','total'} and all(uint(n) for n in x.values()) and x['ru']+x['en']==x['total']


def validation_exclusions_v4(b,g,graw):
    """Verify actual v4 exclusion receipt aggregate and identity, never replay private rows.

    f9a8444 emits only a SHA over sorted private exclusion fingerprints. A
    nonempty set hash cannot be recomputed here: verify it is bound to the
    separately pinned producer/owner/corpus identities and reconcile counts.
    """
    x=b.get('validation_exclusions');fields={'applied','reason','rule','g2_receipt_sha256','g2_validation_sha256','g2_validation_bytes','before','after','excluded_records','excluded_encoded_tokens','excluded_lexical_tokens','excluded_unk_tokens','excluded_by_lang','excluded_by_source','exclusion_set_sha256','train_changed','vocab_changed'}
    need(type(x) is dict and set(x)==fields and type(x['applied']) is bool and x['rule']==EXCLUSION_RULE and x['train_changed'] is False and x['vocab_changed'] is False and x['g2_receipt_sha256']==sha(graw) and x['g2_validation_sha256']==g['validation_sha256'] and x['g2_validation_bytes']==g['validation_bytes'],'v4 validation exclusion policy/input mismatch')
    n=x['excluded_records'];need(uint(n) and x['applied'] is (n>0) and x['reason']==('oov_to_unk_encoded_document_collision_with_train' if n else None) and valid_hash(x['exclusion_set_sha256']) and (x['exclusion_set_sha256']!=EMPTY_EXCLUSIONS_SHA if n else x['exclusion_set_sha256']==EMPTY_EXCLUSIONS_SHA),'v4 validation exclusion set/activation mismatch')
    before=x['before'];after=x['after'];summary_fields={'records','runs','families','lexical_tokens','encoded_tokens','bos_tokens','unk_tokens'}
    for z in (before,after):
        need(type(z) is dict and set(z)==summary_fields and all(uint(z[k]) for k in summary_fields-{'lexical_tokens'}) and lexical_counts(z['lexical_tokens']) and pos(z['records']) and 0<z['families']<=z['records']<=z['runs']==z['bos_tokens'] and z['encoded_tokens']==z['lexical_tokens']['total']+z['bos_tokens'] and z['unk_tokens']<=z['lexical_tokens']['total'],'v4 validation before/after summary malformed')
    original=g['counts']['validation'];need(before['records']==original['records'] and before['families']==original['groups'] and before['lexical_tokens']==original['lexical_tokens'],'v4 original validation counts differ from G2')
    v=b['validation'];need(type(v.get('excluded_oov_collisions')) is int and v['excluded_oov_collisions']==n and v.get('role')=='eval_only_never_vocab_or_freq' and {k:y for k,y in v.items() if k not in ('role','excluded_oov_collisions')}==after,'v4 effective validation summary mismatch')
    lex=x['excluded_lexical_tokens'];need(lexical_counts(lex) and uint(x['excluded_encoded_tokens']) and uint(x['excluded_unk_tokens']) and before['records']-after['records']==n and 0<=before['families']-after['families']<=n and all(before['lexical_tokens'][l]-after['lexical_tokens'][l]==lex[l] for l in lex) and before['encoded_tokens']-after['encoded_tokens']==x['excluded_encoded_tokens'] and before['unk_tokens']-after['unk_tokens']==x['excluded_unk_tokens'],'v4 validation exclusion count arithmetic mismatch')
    run_loss=before['runs']-after['runs'];need(run_loss==before['bos_tokens']-after['bos_tokens']==x['excluded_encoded_tokens']-lex['total'] and n<=run_loss<=lex['total'] and n<=x['excluded_unk_tokens']<=lex['total'],'v4 exclusion BOS/UNK identity mismatch')
    # Declared document language is not script-level token language. Reconcile
    # both totals, never assert excluded_by_lang.ru == lexical.ru.
    langs=x['excluded_by_lang'];need(type(langs) is dict and set(langs)=={'ru','en'} and all(type(y) is dict and set(y)=={'records','lexical_tokens'} and all(uint(z) for z in y.values()) and y['lexical_tokens']>=y['records'] and ((y['records']==0)==(y['lexical_tokens']==0)) for y in langs.values()) and sum(y['records'] for y in langs.values())==n and sum(y['lexical_tokens'] for y in langs.values())==lex['total'],'v4 declared document-language exclusion reconciliation mismatch')
    source_map={(y['source_id'],y['revision']):y for y in g['sources']};excluded={};source_rows=x['excluded_by_source'];need(type(source_rows) is list,'v4 missing exclusion source accounting')
    for y in source_rows:
        need(type(y) is dict and set(y)=={'source_id','revision','records','unk_tokens','lexical_tokens'},'v4 malformed exclusion source row')
        k=(y['source_id'],y['revision']);need(k in source_map and k not in excluded and pos(y['records']) and lexical_counts(y['lexical_tokens']) and uint(y['unk_tokens']) and y['records']<=y['unk_tokens']<=y['lexical_tokens']['total'],'v4 invalid exclusion source identity/count')
        old=source_map[k]['validation'];need(y['records']<=old['records'] and all(y['lexical_tokens'][l]<=old['lexical_tokens'][l] for l in lex),'v4 exclusion source exceeds original G2')
        excluded[k]=y
    need(list(excluded)==sorted(excluded) and sum(y['records'] for y in excluded.values())==n and sum(y['unk_tokens'] for y in excluded.values())==x['excluded_unk_tokens'] and all(sum(y['lexical_tokens'][l] for y in excluded.values())==lex[l] for l in lex),'v4 per-source exclusion reconciliation mismatch')
    return x,excluded


def g4_receipt(r):
    need(set(r)==G4_FIELDS and type(r.get('schema_version')) is int and r['schema_version']==1 and r['stage']=='G4' and r['kind']=='clean-neural-v2-training' and r['bridge_version'] in BRIDGES and r['status']=='training-export-complete' and r['g2_mode'] in (MIXED,SYNTHETIC,'real-unpc-large-pilot') and check_hashes(r,('identity_sha256','config_sha256','adapter_receipt_sha256','corpus_identity_sha256','vocab_order_sha256')),'not actual G4 producer schema')
    need(flags_false(r['gates'],G4_GATES) and r['gates'].get('checkpoint_family_verified')==CHECKPOINT_FAMILY,'G4 training export forbidden gate asserted')
    need(r['precision'] in ('fp32','amp_fp16') and r['amp_enabled'] is (r['precision']=='amp_fp16'),'invalid G4 precision evidence')
    m=r['model_output'];need(type(m) is dict and set(m)=={'file','bytes','sha256','manifest_file','manifest_bytes','manifest_sha256','parity_file','parity_bytes','parity_sha256','parity_probes'} and m['file']=='neural_lm.bin.gz' and m['manifest_file']=='neural_lm.bin.gz.manifest.json' and m['parity_file']=='parity_probe.json' and pos(m['parity_probes']),'G4 actual output names/probes mismatch')
    metadata_from(m,'manifest_bytes','manifest_sha256');metadata_from(m,'parity_bytes','parity_sha256');return metadata_from(m,'bytes','sha256')


def g4_evidence(r,ev,raws,raw_gzip):
    need(set(ev)=={'g2','config','vocab','manifest','parity'},'G4 actual metadata sidecar inventory mismatch')
    version=r['bridge_version'];v4=version==BRIDGE_V4
    b=r['adapter_receipt'];need(type(b) is dict and set(b)==BRIDGE_FIELDS|({'validation_exclusions'} if v4 else set()) and b.get('schema_version')==1 and b.get('stage')=='G4' and b.get('status')=='adapter_complete_not_trained' and b.get('bridge_version')==version and obj_sha(b)==r['adapter_receipt_sha256'],'embedded G4 bridge receipt hash/schema mismatch')
    for k in ('profile','config_sha256','corpus_identity_sha256','architecture'):need(b[k]==r[k],'bridge/training identity mismatch')
    g=g2_receipt(ev['g2'],raws['g2']);i=b['input'];need(type(i) is dict and g['mode']==r['g2_mode']==i.get('g2_mode') and i.get('g2_receipt_sha256')==sha(raws['g2']),'G4 actual G2 receipt identity mismatch')
    for k in ('manifest_sha256','scope_sha256','train_sha256','validation_sha256','train_bytes','validation_bytes','counts'):need(i.get('g2_'+k)==g[k],'G4 G2 split metadata mismatch')
    need(i.get('g2_policy_version')==g['policy'].get('version'),'G4 G2 policy mismatch')
    if g['mode']==MIXED:
        need(i.get('g2_contract_version')=='t9-mixed-g2-v1' and i.get('g2_pilot_admission_sha256')==i.get('g2_admission_receipt_sha256')==g['admission_receipt_sha256'] and i.get('g2_intake_sha256') is None and i.get('g2_intake_receipt_sha256') is None,'mixed G4 compatibility alias or contract mismatch')
    else:
        need(i.get('g2_admission_receipt_sha256')==i.get('g2_pilot_admission_sha256')==g.get('pilot_admission_sha256') and valid_hash(i.get('g2_admission_receipt_sha256')),'native G4 admission mismatch')
    need(flags_false(b['gates'],('network_used','legacy_dataset_used','old_cache_used','validation_used_for_vocab_or_freq','checkpoint_loaded','trained','quality_claim','production_replacement_allowed')) and b['gates'].get('mixed_corpus_contract') is (g['mode']==MIXED),'G4 bridge gates mismatch')
    d=b['dev_decontamination'];need(d.get('closed_release_test_read') is False and all(type(d.get(k)) is int and d[k]==0 for k in ('train_5gram_hits','validation_5gram_hits','train_short_exact_hits','validation_short_exact_hits')),'G4 decontamination receipt gate mismatch')
    cfg=ev['config'];need(sha(raws['config'])==r['config_sha256'] and cfg.get('schema_version')==1 and cfg.get('profile')==r['profile'] and cfg.get('architecture')==r['architecture'] and cfg.get('training')==r['training_config'] and cfg.get('adapter')==b['adapter_config'] and all(r['architecture'].get(k)==v for k,v in ARCH.items()),'G4 config/architecture mismatch')
    v=b['vocab'];vv=ev['vocab'];words=vv.get('words');need(type(words) is list and all(type(w) is str and w and '\n' not in w for w in words) and words[:5]==SPECIAL and len(words)==len(set(words)),'G4 actual vocabulary format mismatch')
    order=sha(('\n'.join(words)+'\n').encode());need(order==v.get('vocab_order_sha256')==vv.get('vocab_order_sha256')==r['vocab_order_sha256'] and vv.get('train_only') is True and vv.get('bridge_version')==version and vv.get('profile')==r['profile'] and vv.get('special_tokens')==SPECIAL and v.get('built_from')=='selected_train_split_only' and v.get('validation_used_for_vocab_or_freq') is False and b['validation'].get('role')=='eval_only_never_vocab_or_freq','G4 actual vocabulary order/scope mismatch')
    need(all(type(v.get(k)) is int and v[k]==vv.get(k) for k in ('special_count','ru_count','en_count','vocab_size','ru_start','en_start')) and v['special_count']==5 and v['ru_start']==5 and pos(v['ru_count']) and pos(v['en_count']) and v['en_start']==5+v['ru_count'] and len(words)==v['vocab_size']==5+v['ru_count']+v['en_count'] and v['ru_count']<=r['architecture']['ru_vocab_cap'] and v['en_count']<=r['architecture']['en_vocab_cap'],'G4 vocabulary count/cap mismatch')
    need(set(b['outputs'])=={'vocab.json','train.npz','validation.npz'} and b['outputs']['vocab.json']==identity(raws['vocab']),'G4 adapter vocab artifact bytes mismatch')
    for x in b['outputs'].values():meta(x)
    exclusion,excluded=validation_exclusions_v4(b,g,raws['g2']) if v4 else (None,{})
    if not v4:need('excluded_oov_collisions' not in b['validation'],'v3 receipt must not assert v4 exclusion fields')
    source_map={(s['source_id'],s['revision']):s for s in g['sources']};seen={}
    for s in b['sources']:
        k=(s['source_id'],s['revision']);need(k in source_map and k not in seen and valid_rev(k[1]),'G4 source revision mismatch');old=source_map[k];seen[k]=s
        if g['mode']==MIXED:need(all(s.get(a)==old[a] for a in ('source_family','admission_receipt_sha256','license_evidence_sha256')) and s.get('artifact_sha256')==sorted(old['artifact_sha256']) and set(s.get('source_sha256',[]))<=set(old['artifact_sha256']),'G4 artifact/source evidence mismatch')
        for split in ('train','validation'):
            oldc=old[split];n=s.get(split+'_records');groups=s.get(split+'_groups');tokens=s.get(split+'_lexical_tokens');need(uint(n) and uint(groups) and groups<=n and type(tokens) is dict and set(tokens)=={'ru','en','total'} and all(uint(x) for x in tokens.values()) and tokens['ru']+tokens['en']==tokens['total'],'G4 source count malformed')
            need(n<=oldc['records'] and groups<=oldc['groups'] and all(tokens[l]<=oldc['lexical_tokens'][l] for l in tokens),'G4 per-source count exceeds G2')
            if v4:
                need(s.get('g2_'+split+'_records')==oldc['records'] and s.get('g2_'+split+'_groups')==oldc['groups'] and s.get('g2_'+split+'_lexical_tokens')==oldc['lexical_tokens'],'v4 original per-source split counts differ from G2')
            elif any('g2_'+split+'_'+field in s for field in ('records','groups','lexical_tokens')):raise ValueError('v3 source cannot assert v4 original/effective split fields')
            if split=='validation':
                if v4:
                    removed=excluded.get(k,{'records':0,'lexical_tokens':{'ru':0,'en':0,'total':0}})
                    need(n==oldc['records']-removed['records'] and 0<=oldc['groups']-groups<=removed['records'] and (groups==0)==(n==0) and all(tokens[l]==oldc['lexical_tokens'][l]-removed['lexical_tokens'][l] for l in tokens),'v4 effective per-source validation differs from exact exclusions')
                else:need(n==oldc['records'] and groups==oldc['groups'] and tokens==oldc['lexical_tokens'],'G4 validation count differs from G2')
    need(set(seen)==set(source_map),'G4 source inventory differs from G2')
    fr=b['family_reconciliation']
    for split in ('train','validation'):
        s=b[split];groups=[x[split+'_groups'] for x in seen.values()];tokens={'ru','en','total'}
        need(s.get('records')==sum(x[split+'_records'] for x in seen.values()) and s.get('lexical_tokens')=={l:sum(x[split+'_lexical_tokens'][l] for x in seen.values()) for l in tokens} and fr.get(split+'_source_group_sum')==sum(groups) and fr.get(split+'_global_groups')==s.get('families') and max(groups)<=s['families']<=sum(groups) and s['families']<=g['counts'][split]['groups'],'G4 global/per-source count reconciliation mismatch')
    corpus={ 'bridge_version':version,'profile':r['profile'],'g2_receipt_sha256':i['g2_receipt_sha256'],'g2_mode':r['g2_mode'],'g2_contract_version':i['g2_contract_version'],'g2_admission_receipt_sha256':i['g2_admission_receipt_sha256'],'g2_train_sha256':i['g2_train_sha256'],'g2_validation_sha256':i['g2_validation_sha256'],'vocab_order_sha256':order,'adapter_config':b['adapter_config'],'architecture':r['architecture']}
    if v4:corpus.update(validation_exclusion_set_sha256=exclusion['exclusion_set_sha256'],validation_output_records=exclusion['after']['records'])
    need(obj_sha(corpus)==r['corpus_identity_sha256'],'G4 corpus identity digest mismatch')
    ident={'checkpoint_family':CHECKPOINT_FAMILY,'bridge_version':version,'adapter_receipt_sha256':r['adapter_receipt_sha256'],'corpus_identity_sha256':r['corpus_identity_sha256'],'vocab_order_sha256':order,'config_sha256':r['config_sha256'],'profile':r['profile'],'architecture':r['architecture'],'training':r['training_config']}
    need(obj_sha(ident)==r['identity_sha256'],'G4 training identity digest mismatch')
    auth=r['owner_model_training_authorization'];real=r['g2_mode']!=SYNTHETIC
    need(type(auth) is dict and set(auth)=={'required','verified','pinned_sha256','authorization'} and auth['required'] is real and auth['verified'] is real and r['gates'].get('owner_model_training_authorization_required') is real and r['gates'].get('owner_model_training_authorization_verified') is real,'G4 separate training authorization status mismatch')
    if real:
        a=auth['authorization'];need(type(a) is dict and valid_hash(auth['pinned_sha256']) and obj_sha(a)==auth['pinned_sha256'],'G4 authorization digest mismatch')
        expected={'schema_version':1,'authorization_kind':'owner-model-training-authorization','decision':'owner-approved-clean-neural-v2-training','scope':['model_training'],'model_training_allowed':True,'production_replacement_allowed':False,'distribution_allowed':False,'dataset_distribution_allowed':False,'weights_distribution_allowed':False,'profile':r['profile'],'bridge_receipt_sha256':r['adapter_receipt_sha256'],'g2_receipt_sha256':i['g2_receipt_sha256'],'g2_contract_version':i['g2_contract_version'],'g2_manifest_sha256':i['g2_manifest_sha256'],'g2_scope_sha256':i['g2_scope_sha256'],'g2_pilot_admission_sha256':i['g2_pilot_admission_sha256'],'g2_admission_receipt_sha256':i['g2_admission_receipt_sha256'],'corpus_identity_sha256':r['corpus_identity_sha256'],'vocab_order_sha256':order,'config_sha256':r['config_sha256'],'architecture_sha256':obj_sha(r['architecture']),'training_config_sha256':obj_sha(r['training_config']),'sources_sha256':obj_sha(b['sources']),'source_identities':[{'source_id':k[0],'revision':k[1]} for k in sorted(seen)],'g2_train_sha256':i['g2_train_sha256'],'g2_validation_sha256':i['g2_validation_sha256']}
        if v4:expected['validation_exclusions_sha256']=exclusion['exclusion_set_sha256']
        need(set(a)==set(expected)|{'approved_at_utc'} and all(a[k]==x for k,x in expected.items()),'G4 owner training-only authorization bindings mismatch')
        try:datetime.strptime(a['approved_at_utc'],'%Y-%m-%dT%H:%M:%SZ')
        except (ValueError,TypeError) as exc:raise ValueError('invalid G4 owner approval UTC') from exc
    else:need(auth['authorization'] is None and auth['pinned_sha256'] is None,'synthetic G4 must not consume real owner approval')
    m=r['model_output'];man=ev['manifest'];p=ev['parity'];need(identity(raws['manifest'])==metadata_from(m,'manifest_bytes','manifest_sha256') and identity(raws['parity'])==metadata_from(m,'parity_bytes','parity_sha256'),'G4 actual exporter manifest/parity bytes mismatch')
    need(type(man.get('protocol_version')) is int and man['protocol_version']==2 and man.get('out_file')==m['file'] and man.get('gz_bytes')==m['bytes'] and man.get('gz_sha256')==m['sha256'] and man.get('vocab_order_sha256')==order and all(man.get(k)==v[k] for k in ('vocab_size','ru_count','en_count')) and all(man.get(k)==r['architecture'][k] for k in ('dim','ffn_dim','num_layers','num_heads','topic_hidden_dim')) and pos(man.get('raw_bytes')) and man['raw_bytes']<=200_000_000,'G4 exporter manifest/architecture/order mismatch')
    need(p.get('schema_version')==1 and all(p.get(k)==v[k] for k in ('vocab_size','ru_count','en_count')) and type(p.get('probes')) is list and len(p['probes'])==m['parity_probes'],'G4 parity sidecar shape mismatch')
    seen_languages=set()
    for probe in p['probes']:
        need(type(probe) is dict and probe.get('lang') in ('ru','en') and probe['lang'] not in seen_languages and type(probe.get('ctx_words')) is list and type(probe.get('ctx_ids')) is list and type(probe.get('topic_words')) is list and type(probe.get('cands')) is list and bool(probe['cands']),'G4 parity probe fields malformed');seen_languages.add(probe['lang'])
        ids=probe['ctx_ids'];need(ids and ids[0]==2 and all(type(x) is int and 0<=x<len(words) for x in ids) and [words[x] for x in ids[1:]]==probe['ctx_words'],'G4 parity context ID/order mismatch')
        for x in probe['cands']:need(type(x) is dict and type(x.get('id')) is int and 0<=x['id']<len(words) and words[x['id']]==x.get('word') and type(x.get('fp32_logit')) in (int,float) and math.isfinite(x['fp32_logit']),'G4 parity candidate ID/order mismatch')
    # Full JS parser subsequently checks actual T9NL; match raw length now.
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(raw_gzip)) as f:raw=f.read(man['raw_bytes']+1)
    except (OSError,EOFError) as exc:raise ValueError('invalid G4 model gzip') from exc
    need(len(raw)==man['raw_bytes'] and len(raw)>=48 and raw[:4]==b'T9NL','G4 model raw size/header mismatch')
    magic,version,dim,ffn,layers,heads,topic,n,special,ru,en,wl,wp,db,scale=struct.unpack_from('<4s6H7if',raw)
    need((version,dim,ffn,layers,heads,topic,n,special,ru,en)==(1,128,512,4,4,128,v['vocab_size'],5,v['ru_count'],v['en_count']) and 0<wl<=wp and 48+wp<=len(raw),'G4 model header/count mismatch')
    need(sha(raw[48:48+wl]+b'\n')==order,'G4 actual exported T9NL vocabulary order mismatch')
    return g


def vo_receipt(r):
    need(type(r.get('schema_version')) is int and r['schema_version']==1 and r.get('stage')=='G3' and r.get('status')=='complete' and r.get('mode')==MIXED and r.get('profile') in ('with_vo','without_vo') and flags_false(r,('production_replacement_allowed','training_allowed')) and check_hashes(r,('train_sha256','validation_sha256','process_receipt_sha256','manifest_sha256','scope_sha256')),'invalid actual mixed post-G2 VO profile receipt')
    p=r.get('post_g2_vo',{});need(p.get('adapter_id')=='clean-post-g2-ru-vo-v1' and p.get('profile')==r['profile'] and p.get('g2_receipt_sha256')==r['process_receipt_sha256'] and p.get('g2_scope_sha256')==r['scope_sha256'] and p.get('pilot_admission_sha256') is None and p.get('shared_bi_tri_selection') is True and flags_false(p,('old_vo_used','legacy_assets_used','validation_parsed_for_vo')) and p.get('vo_source')=='pinned-opencorpora-train-only' and check_hashes(p,('owner_scope_sha256','admission_receipt_sha256')),'VO profile identity/gates mismatch')
    need(r.get('dictionary_policy',{}).get('no_legacy_fill') is True and r.get('ngram_policy',{}).get('no_legacy_frequencies_caches_or_overlays') is True and r.get('input',{}).get('validation_role')=='sha256_and_mixed_receipt_audit_only_not_used_for_counts' and check_hashes(r.get('producer',{}),('sha256','ngrams_sha256','vo_adapter_sha256')),'VO count provenance mismatch')
    m=r.get('artifacts',{}).get('ngrams.bin.gz');need(type(m) is dict,'missing actual T9NG profile output');return metadata_from(m,'bytes','sha256')


def vo_evidence(r,receipt_raw,ev,raws):
    need(set(ev)=={'g2','postG2','scope'},'post-G2 VO requires exact G2/root/local scope receipts')
    g=g2_receipt(ev['g2'],raws['g2']);p=r['post_g2_vo'];root=ev['postG2'];sc=ev['scope'];gsha=sha(raws['g2']);scope_sha=sha(raws['scope'])
    need(g['mode']==MIXED and r['process_receipt_sha256']==gsha and p['admission_receipt_sha256']==g['admission_receipt_sha256'] and p['owner_scope_sha256']==scope_sha and all(r[k]==g[k] for k in ('train_sha256','validation_sha256','manifest_sha256','scope_sha256')),'actual VO profile/G2 identity mismatch')
    need(canonical(root)==raws['postG2'] and canonical(sc)==raws['scope'] and root.get('schema_version')==1 and root.get('stage')=='post-G2-VO' and root.get('adapter_id')=='clean-post-g2-ru-vo-v1' and root.get('mode')==MIXED and root.get('status')=='complete' and flags_false(root,('production_replacement_allowed','training_allowed','distribution_allowed','morphology_export_allowed')),'actual VO root schema/gates mismatch')
    need(root.get('admission_kind')==p.get('admission_kind') and root.get('real_admission') is p.get('real_admission') and root.get('synthetic_integration') is p.get('synthetic_integration'),'VO real/synthetic profile provenance mismatch')
    old=root.get('old_vo_policy',{});need(flags_false(old,('old_vo_used','legacy_assets_used','validation_parsed_for_counts')) and old.get('old_vo_refused') is True and old.get('only_pinned_train_vo') is True and old.get('base_g3_vo_entries')==0,'VO root legacy/validation gates mismatch')
    gs=root.get('g2',{});expected={'receipt_sha256':gsha,'receipt_bytes':len(raws['g2']),'train_sha256':g['train_sha256'],'train_bytes':g['train_bytes'],'validation_sha256':g['validation_sha256'],'validation_bytes':g['validation_bytes'],'manifest_sha256':g['manifest_sha256'],'scope_sha256':g['scope_sha256'],'sources_sha256':obj_sha(g['sources']),'config_sha256':obj_sha(g['config']),'admission_receipt_sha256':g['admission_receipt_sha256'],'policy_version':g['policy']['version'],'sources':g['sources'],'config':g['config'],'policy':g['policy'],'dedup_work_sha256':obj_sha(g['dedup_work'])}
    need(all(gs.get(k)==v for k,v in expected.items()),'VO root G2 source metadata inconsistent')
    need(gs.get('train_counts')==r.get('train_counts')==g['counts']['train'] and gs.get('validation_counts_declared_unparsed')==r.get('validation_counts_declared_by_g2_unparsed')==g['counts']['validation'],'VO profile actual train and declared validation counts mismatch')
    reconcile_usage(g,r.get('actual_train_source_usage'))
    source_ids=sorted({s['source_id'] for s in g['sources']});families=sorted({s['source_family'] for s in g['sources']});identities=[{'source_id':s['source_id'],'revision':s['revision']} for s in g['sources']]
    need(gs.get('source_ids')==source_ids and gs.get('source_families')==families,'VO root source IDs/families mismatch')
    mixed=root.get('mixed_contract',{});need(mixed.get('mode')==MIXED and mixed.get('policy_version')==g['policy']['version'] and mixed.get('bi_tri_shared_selection') is True and mixed.get('bi_tri_rows_identical') is True and mixed.get('per_source_groups_preserved') is True and mixed.get('source_revisions_preserved')==identities and mixed.get('source_families')==families,'VO root profile shared/source reconciliation mismatch')
    profiles=root.get('profiles',{});need(set(profiles)=={'without_vo','with_vo'} and all(x.get('status')=='complete' and x.get('binary') is True for x in profiles.values()),'VO root profiles incomplete')
    selected=profiles[r['profile']];need(selected.get('receipt')=={'path':r['profile']+'/ngram_receipt.json',**identity(receipt_raw)} and selected.get('artifacts')==r['artifacts'] and selected.get('t9ng')==r.get('t9ng'),'VO selected profile does not bind actual output/receipt')
    inp=r.get('input',{});need(inp.get('g2_receipt_sha256')==gsha and inp.get('g2_receipt_bytes')==len(raws['g2']) and inp.get('intake_sha256') is None and inp.get('intake_receipt_sha256') is None and all(inp.get(k)==g[k] for k in ('train_sha256','train_bytes','validation_sha256','validation_bytes')),'VO profile input metadata mismatch')
    owner=root.get('owner_scope',{});need(owner.get('sha256')==scope_sha and owner.get('bytes')==len(raws['scope']) and owner.get('separate_from_g2_admission') is True and sc.get('schema_version')==1 and sc.get('mode')==MIXED and sc.get('admission_kind')==p.get('admission_kind') and sc.get('decision')==('owner-approved-clean-ru-pos-vo-mixed-g2' if p.get('real_admission') else 'synthetic-integration-only-not-real'),'VO owner-scope identity mismatch')
    need(sc.get('allowed_scope')==['ru_pos_vo_train_only'] and sc.get('denied_scope')==['distribution','g4_training','legacy_vo_reuse','model_training','morphology_export','production_replacement','validation_counts'],'VO scope must be independent train-only POS; no release/training')
    scope_expect={'g2_receipt_sha256':gsha,'g2_receipt_bytes':len(raws['g2']),'train_sha256':g['train_sha256'],'train_bytes':g['train_bytes'],'validation_sha256':g['validation_sha256'],'validation_bytes':g['validation_bytes'],'manifest_sha256':g['manifest_sha256'],'g2_scope_sha256':g['scope_sha256'],'admission_receipt_sha256':g['admission_receipt_sha256'],'sources_sha256':obj_sha(g['sources']),'config_sha256':obj_sha(g['config']),'policy_version':g['policy']['version'],'source_ids':source_ids,'source_families':families}
    need(all(sc.get(k)==v for k,v in scope_expect.items()) and all(owner.get(k)==sc.get(k) for k in ('decision','admission_kind','mode','allowed_scope','denied_scope','approved_at_utc','pos_dependency','policy_version','source_ids','source_families','admission_receipt_sha256')),'VO exact separate scope source binding mismatch')
    dep=sc.get('pos_dependency',{});need(type(dep) is dict and dep.get('package')=='pymorphy3-dicts-ru' and dep.get('version')=='2.4.417150.4580142' and dep.get('code_package')=='pymorphy3' and dep.get('code_version')=='2.0.6' and dep.get('data_license')=='CC BY-SA 3.0' and dep.get('code_license')=='MIT' and valid_hash(dep.get('data_manifest_sha256')),'VO pinned POS dependency identity mismatch')
    if p.get('real_admission') is True:
        code=root.get('code',{});producer=r['producer'];need(p.get('synthetic_integration') is False and p.get('admission_kind')=='real' and dep.get('data_manifest_sha256')==VO_POS_MANIFEST and all(code.get(k,{}).get('sha256')==v for k,v in VO_CODE.items()) and (producer.get('sha256'),producer.get('ngrams_sha256'),producer.get('vo_adapter_sha256'))==tuple(VO_CODE.values()),'actual VO pinned producer/POS identity mismatch')
    return g


def reconcile_usage(g,usage):
    need(type(usage) is list,'actual train artifact usage missing')
    source_map={(s['source_id'],s['revision']):s for s in g['sources']};art_seen=set();tot={k:{'records':0,'ru':0,'en':0,'total':0} for k in source_map}
    for a in usage:
        k=(a.get('source_id'),a.get('revision'));h=a.get('source_sha256');tokens=a.get('lexical_tokens');need(k in source_map and h in source_map[k]['artifact_sha256'] and (k,h) not in art_seen and pos(a.get('records')) and type(tokens) is dict and set(tokens)=={'ru','en','total'} and all(uint(x) for x in tokens.values()) and tokens['ru']+tokens['en']==tokens['total'],'direct mixed actual artifact usage mismatch')
        art_seen.add((k,h));tot[k]['records']+=a['records']
        for l in tokens:tot[k][l]+=tokens[l]
    for k,s in source_map.items():need(tot[k]=={'records':s['train']['records'],**s['train']['lexical_tokens']},'direct mixed actual artifact/source totals mismatch')

def mixed_wrapper_chain(r,g,graw):
    need(g['mode']==MIXED and r.get('g3Required') is False and 'g3ReceiptSha256' not in r and r.get('splitEvidence')=='PINNED_MIXED_G2_ADMISSION_CHAIN_TRAIN_ONLY_NO_G3' and r.get('g2ReceiptSha256')==sha(graw) and r.get('g2AdmissionReceiptSha256')==g['admission_receipt_sha256'] and r.get('trainSha256')==g['train_sha256'] and r.get('trainBytes')==g['train_bytes'] and r.get('actualTrainCounts')==g['counts']['train'],'direct mixed actual-use receipt mismatch')
    ch=r.get('mixedChain',{});expected={'admissionSha256':g['admission_receipt_sha256'],'scopeSha256':g['scope_sha256'],'nativeG2ReceiptSha256':g['dedup_work']['native_g2_receipt_sha256'],'sourcesSha256':obj_sha(g['sources']),'configSha256':obj_sha(g['config'])}
    need(ch.get('pilot') in ('conversation_only_reserve_no_unpc','generic_mixed_admission_evidence') and all(ch.get(k)==v for k,v in expected.items()),'direct mixed source evidence chain mismatch')
    recon=r.get('familyReconciliation',{});expected_rows=[{k:s[k] for k in ('source_id','revision','source_family','artifact_sha256','admission_receipt_sha256','license_evidence_sha256','train')} for s in g['sources']]
    need(recon.get('globalTrainFamilies')==g['counts']['train']['groups'] and recon.get('sumPerSourceTrainFamilies')==sum(s['train']['groups'] for s in g['sources']) and recon.get('perSourceTrain')==expected_rows and type(recon.get('actualArtifactUsage')) is list,'direct mixed source/global family reconciliation mismatch')
    reconcile_usage(g,recon['actualArtifactUsage'])
    return ch


def starter_evidence(r,ev,raws):
    need(set(ev)=={'g2','review','admission'},'direct mixed starters require exact G2/review/admission evidence')
    g=g2_receipt(ev['g2'],raws['g2']);ch=mixed_wrapper_chain(r,g,raws['g2'])
    need(r['mode']==MIXED and r.get('validationSha256')==g['validation_sha256'] and r.get('scopeSha256')==g['scope_sha256'] and r.get('manifestSha256')==g['manifest_sha256'] and sha(raws['review'])==r['mixedReviewSha256'] and sha(raws['admission'])==g['admission_receipt_sha256'] and canonical(ev['review'])==raws['review'] and canonical(ev['admission'])==raws['admission'],'direct starter separate receipt/scope hashes mismatch')
    from mixed_g2_lexical_contract import verify_derivative_review
    from build_verified_starter_json import STARTER_POLICY
    need(verify_derivative_review(ev['review'],g,sha(raws['g2']),ch,purpose='private-mixed-g2-starter-diagnostic',policy=STARTER_POLICY)==r['admissionKind'],'starter derivative scope mismatch')
    a=ev['admission'];need(a.get('mode')==MIXED and a.get('manifest_sha256')==g['manifest_sha256'] and a.get('scope_sha256')==g['scope_sha256'] and a.get('sources')==g['sources'] and flags_false(a,('production_replacement_allowed','distribution_allowed')),'starter mixed admission evidence mismatch')
    return g


def modern_evidence(lex,ev,raws,dr,dr_sha):
    need(set(ev)=={'g2','modernCompiler','modernScope'},'mixed modern requires actual independent count compiler and separate scope receipt')
    g=g2_receipt(ev['g2'],raws['g2']);r=ev['modernCompiler'];ch=mixed_wrapper_chain(r,g,raws['g2'])
    need(r.get('schemaVersion')==1 and r.get('status')=='RESEARCH_ONLY_NO_GO_MODERN_COUNTS' and r.get('legalReleaseAuthority')=='NONE' and flags_false(r,('productionReplacementAllowed','frequencywordsUsed','legacyRead','validationRead','qualityAcceptance')) and r.get('dictionaryReceiptSha256')==dr_sha and r.get('dictionaryScopeSha256')==dr['dictionary_scope_sha256'] and r.get('baseDictionaries')==dr['outputs'] and r.get('baseFrequencyPolicy')==dr['policy'] and r.get('g2ScopeSha256')==g['scope_sha256'] and sha(raws['modernScope'])==r.get('modernScopeSha256') and canonical(r)==raws['modernCompiler'] and canonical(ev['modernScope'])==raws['modernScope'],'mixed modern compiler/dictionary/scope identity mismatch')
    from mixed_g2_lexical_contract import verify_derivative_review
    from compile_train_modern_counts import POLICY
    sc=ev['modernScope'];need(r.get('policy')==POLICY and verify_derivative_review(sc,g,sha(raws['g2']),ch,purpose='private-train-only-modern-augmentation',policy=POLICY,extra={'dictionaryReceiptSha256':dr_sha,'dictionaryScopeSha256':dr['dictionary_scope_sha256'],'source':sc.get('source')})==r['admissionKind'],'modern counts policy/scope mismatch')
    inputs=lex.get('inputs',{});outputs=r.get('outputs',{});need(type(outputs) is dict and set(outputs)<={'sources/modern-ru.jsonl','sources/modern-en.jsonl'},'modern compiler unexpected output role')
    observed={k:metadata_from(x,'bytes','sha256') for k,x in inputs.items() if x.get('role')=='independent-augmentation-counts'}
    need(observed==outputs,'modern lexical builder did not consume exact independent G2 count source bytes')
    for l in ('ru','en'):
        x=inputs.get('bases/'+l+'_dict.txt.gz',{});need(metadata_from(x,'bytes','sha256')==metadata_from(dr['outputs'][l],'bytes','sha256'),'modern lexical builder used different base dictionary bytes')
    return g
