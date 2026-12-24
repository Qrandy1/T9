#!/usr/bin/env python3
"""Independent synthetic receipt/lineage checks. Never train, read a real corpus,
import real resource bytes, run a benchmark, or claim production eligibility.
The receipt fixtures are modeled on public producers, not actual producer runs.
"""
import copy, gzip, hashlib, json, struct, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import stage_firefox_resources as S

MODE='mixed-approved-clean-corpus-v1'
POLICY='t9-mixed-g2-v1'
H=lambda label:hashlib.sha256(('synthetic-fixture:'+label).encode()).hexdigest()
C=lambda o:(json.dumps(o,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n').encode()
META=lambda b:{'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()}
D=lambda o:META(C(o))['sha256']
LEXICAL_PINS={'us':'4ff7e0b6d86763e1e042ffd746e94cdf4432618702deac303a1669e2a838db04','gb':'82b22843c9958a1efac291e0ea7dbef22ce227dd4e5ca0fd84043cbc62e0a4f1','dictionary_wheel':'718bac64c73c10c16073a199402657283d9b64c04188b694f6d3e9b0d85440f4','reader_wheel':'4fab6fc097bd176cd783cd8421b757348ea5a460789e53b0f6bb64831380bab5'}
MORPH_PINS={'builder':'bfd46b974043ef69a45ca451bdadf04b85928ceb6ad311ebecd40b96591dbbbe','pymorphy':'0254317c02ce3ea17e080b7fc9d675e44662b3a5296bae68605b7a41d25b36c3','dict_wheel':LEXICAL_PINS['dictionary_wheel'],'dawg':LEXICAL_PINS['reader_wheel'],'setuptools':'ca140b45d5325a9478f880e351484f62fef15f336462e449ca0c03c873d589c2'}
DICT_BUILDER='982f43436876c7babb6157dae88b49ebb28c0b9d9b6cc22067b9da832a41f7da'
MORPH_BUILDER='cef187e14aac168a2c06b55b89ecbfbbc326c02904f0738353c146c590e787f9'
BLOCKED_RULES='c51dc7c076fd9a6a795f186836008456e8c8672ce3c1870d3b20129e5251c1c5'
FREQ_POLICY={'reference_tokens':100000000,'minimum_denominator':1000000,'ru_cap':450000,'en_cap':120000,'membership_only':True,'yo_policy':'canonical_if_present'}
NO_FLAGS={'validation_read':False,'frequencywords_used':False,'legacy_dictionary_used':False,'positive_legacy_overlays_used':False,'model_training_allowed':False,'production_replacement_allowed':False,'distribution_allowed':False}
ARCH={'format':'T9NL','format_version':1,'dim':128,'ffn_dim':512,'num_layers':4,'num_heads':4,'topic_hidden_dim':128,'max_attn_window':9,'seq_len':32,'rope_base':1000.0,'special_tokens':['<pad>','<unk>','<bos>','<comma>','<num>'],'ru_vocab_cap':38000,'en_vocab_cap':21995}
ADAPTER={'allowed_g2_modes':[MODE],'allowed_g2_policy_versions':[POLICY],'train_token_target_per_language':{'ru':5000000,'en':5000000},'train_token_hard_cap_per_language':{'ru':5000000,'en':5000000},'train_selection_policy':'deterministic_whole_family','vocab_caps':{'ru':38000,'en':21995},'require_dev_clean':True,'forbid_closed_sets':True,'max_g2_receipt_bytes':16777216}
TRAIN_CONFIG={'epochs':4,'batch_size':256,'amp':False,'grad_accum_steps':1,'lr':.003,'weight_decay':.015,'ema_decay':.999,'k_global':2048,'warmup_fraction':.04,'warmup_steps_min':100,'qat_start_fraction':.85,'grad_clip_norm':1.5,'eval_every_steps':250,'save_every_steps':100,'eval_validation_max_steps':16,'topic_keep_prob':.55,'topic_mode':'causal_left','seed':42,'max_steps':0}
PROFILE='mixed_pilot_balanced_gtx1650_fp32'
BRIDGE='g4-clean-v2-bridge-v3'

def counts(ru,en):return {'ru':ru,'en':en,'total':ru+en}
def split(records,groups,ru,en):return {'records':records,'groups':groups,'lexical_tokens':counts(ru,en)}
def fixture_g2():
    # Distinct exact 40/64-char revisions; artifact SHA never substituted.
    a={'source_id':'synthetic-40','revision':H('revision-a')[:40],'source_family':'oasst2','admission_receipt_sha256':H('admission-a'),'license_evidence_sha256':H('license-a'),'artifact_sha256':[H('artifact-a')],'train':split(1,1,3,1),'validation':split(1,1,0,3)}
    b={'source_id':'synthetic-64','revision':H('revision-b'),'source_family':'tatoeba_cc0','admission_receipt_sha256':H('admission-b'),'license_evidence_sha256':H('license-b'),'artifact_sha256':[H('artifact-b')],'train':split(1,1,1,3),'validation':split(1,1,3,0)}
    # Global family is shared across sources within each split; source sum 2 vs global1.
    # Only metadata, not a G2 run or training content. Bytes bind invented labels.
    return {'schema_version':1,'stage':'G2','mode':MODE,'manifest_sha256':H('g2-manifest'),'scope_sha256':H('g2-scope'),'admission_receipt_sha256':H('combined-admission'),'train_sha256':H('train-bytes'),'validation_sha256':H('val-bytes'),'train_bytes':180,'validation_bytes':170,'counts':{'train':split(2,1,4,4),'validation':split(2,1,3,3)},'sources':[a,b],'config':{'train_cap_per_language':{'ru':None,'en':None},'validation_percent':25,'seed':0},'policy':{'version':POLICY,'boundary':'token_runs_preserve_gap','normalization':'NFC_lowercase_fold_yo','real_product_decontamination':False},'dedup_work':{'native_g2_receipt_sha256':H('native-synthetic-g2'), 'cross_split_overlap':0,'dev_holdout_overlap_both_splits':0}}

def receipt_dict(g2,ru,en):
    scope={'schema_version':1,'scope':'private-train-only-dictionary-diagnostic','g2_receipt_sha256':D(g2),'train_sha256':g2['train_sha256'],'manifest_sha256':g2['manifest_sha256'],'g2_scope_sha256':g2['scope_sha256'],'lexical_inputs':LEXICAL_PINS,'frequency_policy':FREQ_POLICY,'dictionary_training_diagnostic_allowed':True,'production_replacement_allowed':False,'distribution_allowed':False,'model_training_allowed':False}
    stats={'lexical_membership':2,'observed_membership':1,'observed_selected':1,'unobserved_selected':1}
    r={'status':'diagnostic_only_not_release','mode':g2['mode'],'g2_receipt_sha256':D(g2),'train_sha256':g2['train_sha256'],'g2_manifest_sha256':g2['manifest_sha256'],'g2_scope_sha256':g2['scope_sha256'],'dictionary_scope_sha256':D(scope),'lexical_inputs':LEXICAL_PINS,'policy':FREQ_POLICY,'train_lexical_tokens':{l:g2['counts']['train']['lexical_tokens'][l] for l in ('ru','en')},'builder_sha256':DICT_BUILDER,'blocked_rules_sha256':BLOCKED_RULES,'stats':{'ru':stats,'en':stats},'outputs':{'ru':{**META(ru),'words':2},'en':{**META(en),'words':2}},**NO_FLAGS}
    return r,scope

def morph_fixture():
    # Minimal structurally valid synthetic T9RM v1. One item in each of five sections.
    strings='а,ы,е,у,ой,е,ы,ам,ами,ах,е,и\0образ\0пример\0дела\0делать'.encode();h=struct.pack('<4sHHiiiiii',b'T9RM',1,1,1,1,1,1,len(strings),0)
    raw=h+strings+bytes(4+1+3+3);return raw,gzip.compress(raw,mtime=0)

def receipt_morph(g2,dr,ru,raw,gz):
    scope={'schema_version':1,'scope':'private-clean-ru-morphology-diagnostic','dictionary_receipt_sha256':D(dr),'ru_dictionary_sha256':META(ru)['sha256'],'g2_receipt_sha256':D(g2),'train_sha256':g2['train_sha256'],'dictionary_scope_sha256':dr['dictionary_scope_sha256'],'pinned_morphology_inputs':MORPH_PINS,'morphology_diagnostic_allowed':True,'model_training_allowed':False,'production_replacement_allowed':False,'distribution_allowed':False}
    r={'status':'diagnostic_only_not_release','mode':g2['mode'],'dictionary_receipt_sha256':D(dr),'ru_dictionary_sha256':META(ru)['sha256'],'g2_receipt_sha256':D(g2),'train_sha256':g2['train_sha256'],'morphology_scope_sha256':D(scope),'morphology_inputs':MORPH_PINS,'builder_sha256':MORPH_BUILDER,'no_legacy_neural_or_embedding':True,'modern_dict_used':False,'frequencywords_used':False,'validation_read':False,'pythonhashseed':0,'python':'3.12.0','zlib':'1.2.13','raw_sha256':META(raw)['sha256'],'raw_bytes':len(raw),'gzip_sha256':META(gz)['sha256'],'gzip_bytes':len(gz),'counts':{'paradigms':1,'nouns':1,'adjectives':1,'verb_stems':1,'exact_verbs':1},'model_training_allowed':False,'production_replacement_allowed':False,'distribution_allowed':False}
    return r,scope

def g4_fixture(g2):
    # A gzip magic/header metadata fixture only; not a trained or parser-accepted model.
    words=['<pad>','<unk>','<bos>','<comma>','<num>','слово','пример','образ','sample','fixture','token']
    wbytes='\n'.join(words).encode();wpad=(len(wbytes)+3)&~3
    raw=struct.pack('<4s6H7if',b'T9NL',1,128,512,4,4,128,11,5,3,3,len(wbytes),wpad,48,1.0)+wbytes+bytes(wpad-len(wbytes))+bytes(48)
    model=gzip.compress(raw,mtime=0)
    vsha=META(('\n'.join(words)+'\n').encode())['sha256'];config={'schema_version':1,'profile':PROFILE,'description':'synthetic receipt test only','adapter':ADAPTER,'architecture':ARCH,'training':TRAIN_CONFIG};cfgsha=D(config)
    vocab={'schema_version':1,'bridge_version':BRIDGE,'profile':PROFILE,'special_tokens':ARCH['special_tokens'],'special_count':5,'ru_count':3,'en_count':3,'vocab_size':11,'ru_start':5,'en_start':8,'vocab_order_sha256':vsha,'train_only':True,'train_token_id_counts':[0,0,g2['counts']['train']['records'],0,0,g2['counts']['train']['lexical_tokens']['ru'],0,0,g2['counts']['train']['lexical_tokens']['en'],0,0],'words':words}
    inputs={'g2_receipt_sha256':D(g2),'g2_mode':MODE,'g2_contract_version':POLICY,'g2_policy_version':POLICY,'g2_manifest_sha256':g2['manifest_sha256'],'g2_scope_sha256':g2['scope_sha256'],'g2_pilot_admission_sha256':g2['admission_receipt_sha256'],'g2_admission_receipt_sha256':g2['admission_receipt_sha256'],'g2_intake_sha256':None,'g2_intake_receipt_sha256':None,'g2_train_sha256':g2['train_sha256'],'g2_train_bytes':g2['train_bytes'],'g2_validation_sha256':g2['validation_sha256'],'g2_validation_bytes':g2['validation_bytes'],'g2_config_max_train_lexical_tokens_per_language':g2['config']['train_cap_per_language'],'g2_counts':g2['counts']}
    sources=[]
    for src in g2['sources']:
        sources.append({**{k:src[k] for k in ('source_id','revision','source_family','admission_receipt_sha256','license_evidence_sha256','artifact_sha256')},'train_records':src['train']['records'],'train_groups':src['train']['groups'],'train_lexical_tokens':src['train']['lexical_tokens'],'validation_records':src['validation']['records'],'validation_groups':src['validation']['groups'],'validation_lexical_tokens':src['validation']['lexical_tokens'],'source_sha256':src['artifact_sha256'][:]})
    for s in sources:s['artifact_sha256']=sorted(s['artifact_sha256']);s['source_sha256']=sorted(s['source_sha256'])
    corpus_id=D({'bridge_version':BRIDGE,'profile':PROFILE,'g2_receipt_sha256':D(g2),'g2_mode':MODE,'g2_contract_version':POLICY,'g2_admission_receipt_sha256':g2['admission_receipt_sha256'],'g2_train_sha256':g2['train_sha256'],'g2_validation_sha256':g2['validation_sha256'],'vocab_order_sha256':vsha,'adapter_config':ADAPTER,'architecture':ARCH})
    tt=g2['counts']['train'];vt=g2['counts']['validation'];train={'records':tt['records'],'runs':tt['records'],'families':tt['groups'],'lexical_tokens':tt['lexical_tokens'],'encoded_tokens':tt['lexical_tokens']['total']+tt['records'],'bos_tokens':tt['records'],'unk_tokens':0,'target_per_language':ADAPTER['train_token_target_per_language'],'hard_cap_per_language':ADAPTER['train_token_hard_cap_per_language'],'target_shortfall_per_language':{l:5000000-tt['lexical_tokens'][l] for l in ('ru','en')},'selection':{'policy':'deterministic_whole_family'}}
    val={'records':vt['records'],'runs':vt['records'],'families':vt['groups'],'lexical_tokens':vt['lexical_tokens'],'encoded_tokens':vt['lexical_tokens']['total']+vt['records'],'bos_tokens':vt['records'],'unk_tokens':0,'role':'eval_only_never_vocab_or_freq'}
    full={k:train[k] for k in ('records','runs','families','lexical_tokens','encoded_tokens')}
    bridge={'schema_version':1,'stage':'G4','bridge_version':BRIDGE,'status':'adapter_complete_not_trained','profile':PROFILE,'config_sha256':cfgsha,'adapter_config':ADAPTER,'architecture':ARCH,'input':inputs,'sources':sources,'vocab':{'special_count':5,'ru_count':3,'en_count':3,'vocab_size':11,'ru_start':5,'en_start':8,'ru_vocab_cap':38000,'en_vocab_cap':21995,'vocab_order_sha256':vsha,'built_from':'selected_train_split_only','validation_used_for_vocab_or_freq':False},'train':train,'validation':val,'g2_train_full':full,'family_reconciliation':{'train_source_group_sum':sum(x['train']['groups'] for x in g2['sources']),'train_global_groups':tt['groups'],'validation_source_group_sum':sum(x['validation']['groups'] for x in g2['sources']),'validation_global_groups':vt['groups'],'note':'per-source groups include shared families'},'dev_decontamination':{'method':'train_neural_lm.load_benchmark_decontam_sets','filter_hash':H('dev-filter'),'forbidden_5gram_count':1,'short_example_count':1,'train_5gram_hits':0,'validation_5gram_hits':0,'train_short_exact_hits':0,'validation_short_exact_hits':0,'closed_release_test_read':False},'gates':{'network_used':False,'legacy_dataset_used':False,'old_cache_used':False,'validation_used_for_vocab_or_freq':False,'mixed_corpus_contract':True,'source_quotas_applied':False,'checkpoint_loaded':False,'trained':False,'quality_claim':False,'production_replacement_allowed':False},'outputs':{'vocab.json':META(C(vocab)),'train.npz':META(b'synthetic-train-npz-metadata'),'validation.npz':META(b'synthetic-val-npz-metadata')},'corpus_identity_sha256':corpus_id}
    manifest={'protocol_version':2,'out_file':'neural_lm.bin.gz','gz_bytes':len(model),'raw_bytes':len(raw),'gz_sha256':META(model)['sha256'],'vocab_size':11,'vocab_order_sha256':vsha,'ru_count':3,'en_count':3,**{k:ARCH[k] for k in ('dim','ffn_dim','num_layers','num_heads','topic_hidden_dim')}}
    parity={'schema_version':1,'note':'fp32 Python reference for quantized T9NL v1 export parity; synthetic or trained model','vocab_size':11,'ru_count':3,'en_count':3,'probes':[{'lang':lang,'ctx_words':block,'ctx_ids':[2]+ids,'topic_words':[block[-1]],'cands':[{'word':w,'id':i,'fp32_logit':0.0} for w,i in zip(block,ids)]} for lang,block,ids in [('ru',words[5:8],[5,6,7]),('en',words[8:11],[8,9,10])]]}
    receipt={'schema_version':1,'stage':'G4','kind':'clean-neural-v2-training','bridge_version':BRIDGE,'status':'training-export-complete','identity_sha256':None,'profile':PROFILE,'g2_mode':MODE,'precision':'fp32','amp_enabled':False,'config_sha256':cfgsha,'adapter_receipt_sha256':None,'corpus_identity_sha256':corpus_id,'vocab_order_sha256':vsha,'architecture':ARCH,'training_config':TRAIN_CONFIG,'owner_model_training_authorization':None,'adapter_receipt':bridge,'model_output':{'file':'neural_lm.bin.gz',**META(model),'manifest_file':'neural_lm.bin.gz.manifest.json','manifest_bytes':len(C(manifest)),'manifest_sha256':D(manifest),'parity_file':'parity_probe.json','parity_bytes':len(C(parity)),'parity_sha256':D(parity),'parity_probes':2},'training_metrics':{'global_step':1,'device':'cpu','amp_enabled':False,'precision':'fp32','export_only':False},'environment':{'python':'3.12','platform':'synthetic-test','torch':'synthetic-test','cuda_available':False,'cuda_version':None,'device':'cpu','amp_enabled':False,'precision':'fp32'},'gates':{'real_corpora_downloaded_by_tool':False,'legacy_dataset_used':False,'old_cache_used':False,'validation_used_for_vocab_or_freq':False,'checkpoint_family_verified':'t9-clean-v2-g4','closed_release_test_read':False,'owner_model_training_authorization_required':True,'owner_model_training_authorization_verified':True,'production_replacement_allowed':False,'distribution_allowed':False,'quality_claim':False,'synthetic_or_smoke_quality_claim':False}}
    rebind_g4(receipt)
    return model,receipt,manifest,parity,config,vocab

def rebind_g4(r):
    b=r['adapter_receipt'];i=b['input'];r['adapter_receipt_sha256']=D(b);r['corpus_identity_sha256']=b['corpus_identity_sha256'];auth={'schema_version':1,'authorization_kind':'owner-model-training-authorization','decision':'owner-approved-clean-neural-v2-training','profile':r['profile'],'scope':['model_training'],'model_training_allowed':True,'production_replacement_allowed':False,'distribution_allowed':False,'dataset_distribution_allowed':False,'weights_distribution_allowed':False,'approved_at_utc':'2026-01-01T00:00:00Z','bridge_receipt_sha256':D(b),'g2_receipt_sha256':i['g2_receipt_sha256'],'g2_contract_version':i['g2_contract_version'],'g2_manifest_sha256':i['g2_manifest_sha256'],'g2_scope_sha256':i['g2_scope_sha256'],'g2_pilot_admission_sha256':i['g2_pilot_admission_sha256'],'g2_admission_receipt_sha256':i['g2_admission_receipt_sha256'],'corpus_identity_sha256':b['corpus_identity_sha256'],'vocab_order_sha256':r['vocab_order_sha256'],'config_sha256':r['config_sha256'],'architecture_sha256':D(r['architecture']),'training_config_sha256':D(r['training_config']),'sources_sha256':D(b['sources']),'source_identities':[{k:s[k] for k in ('source_id','revision')} for s in sorted(b['sources'],key=lambda x:(x['source_id'],x['revision']))],'g2_train_sha256':i['g2_train_sha256'],'g2_validation_sha256':i['g2_validation_sha256']}
    r['owner_model_training_authorization']={'required':True,'verified':True,'pinned_sha256':D(auth),'authorization':auth};r['identity_sha256']=D({'checkpoint_family':'t9-clean-v2-g4','bridge_version':BRIDGE,'adapter_receipt_sha256':D(b),'corpus_identity_sha256':b['corpus_identity_sha256'],'vocab_order_sha256':r['vocab_order_sha256'],'config_sha256':r['config_sha256'],'profile':r['profile'],'architecture':r['architecture'],'training':r['training_config']})

def vo_fixture(g2,synthetic_train_rows=None):
    gsha=D(g2);graw=C(g2);ids=sorted(x['source_id'] for x in g2['sources']);families=sorted(x['source_family'] for x in g2['sources'])
    dep={'id':'pinned-opencorpora','package':'pymorphy3-dicts-ru','version':'2.4.417150.4580142','data_license':'CC BY-SA 3.0','data_manifest_sha256':'5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6','code_package':'pymorphy3','code_version':'2.0.6','code_license':'MIT'}
    allowed=['ru_pos_vo_train_only'];denied=['distribution','g4_training','legacy_vo_reuse','model_training','morphology_export','production_replacement','validation_counts']
    scope={'schema_version':1,'decision':'synthetic-integration-only-not-real','admission_kind':'synthetic-integration','mode':MODE,'policy_version':POLICY,'g2_receipt_sha256':gsha,'g2_receipt_bytes':len(graw),'train_sha256':g2['train_sha256'],'train_bytes':g2['train_bytes'],'validation_sha256':g2['validation_sha256'],'validation_bytes':g2['validation_bytes'],'manifest_sha256':g2['manifest_sha256'],'g2_scope_sha256':g2['scope_sha256'],'admission_receipt_sha256':g2['admission_receipt_sha256'],'sources_sha256':D(g2['sources']),'config_sha256':D(g2['config']),'source_ids':ids,'source_families':families,'pos_dependency':dep,'allowed_scope':allowed,'denied_scope':denied,'approved_at_utc':'2026-01-01T00:00:00Z'}
    scope_sha=D(scope)
    usage=[]
    if synthetic_train_rows is None:
        for source in g2['sources']:
            if source['train']['records']:
                usage.append({'source_id':source['source_id'],'revision':source['revision'],'source_sha256':source['artifact_sha256'][0],'records':source['train']['records'],'lexical_tokens':source['train']['lexical_tokens']})
    else:
        aggregate={}
        for row in synthetic_train_rows:
            key=tuple(row[k] for k in ('source_id','revision','source_sha256'));entry=aggregate.setdefault(key,{'records':0,'ru':0,'en':0});entry['records']+=1
            for w in row['tokens']:entry['ru' if 'а'<=w[0]<='я' else 'en']+=1
        for (sid,rev,digest),entry in sorted(aggregate.items()):usage.append({'source_id':sid,'revision':rev,'source_sha256':digest,'records':entry['records'],'lexical_tokens':counts(entry['ru'],entry['en'])})
    # Synthetic metadata-shaped binary envelope: no native G3 or VO computation performed.
    raw=b'T9NG'+struct.pack('<HH',2,0)+bytes(60);out=gzip.compress(raw,mtime=0);base_out=gzip.compress(raw+b'fixture-base-only',mtime=0)
    shared={name:META(('synthetic-fixture:'+name).encode()) for name in ('ru_dict.txt.gz','en_dict.txt.gz','observed_forms.tsv','raw_bigrams.tsv','raw_trigrams.tsv')}
    def profile(name,binary,vo):
        artifacts={**shared,'ngrams.bin.gz':META(binary)}
        t={'version':2,'bi_keys':1,'bi_entries':1,'tri_keys':1,'tri_entries':1,'vo_keys':vo,'vo_entries':vo}
        p={'schema_version':1,'stage':'G3','profile':name,'mode':MODE,'status':'complete','production_replacement_allowed':False,'training_allowed':False,'train_sha256':g2['train_sha256'],'validation_sha256':g2['validation_sha256'],'process_receipt_sha256':gsha,'manifest_sha256':g2['manifest_sha256'],'scope_sha256':g2['scope_sha256'],'input':{'g2_receipt_sha256':gsha,'g2_receipt_bytes':len(graw),'intake_sha256':None,'intake_receipt_sha256':None,'train_sha256':g2['train_sha256'],'train_bytes':g2['train_bytes'],'validation_sha256':g2['validation_sha256'],'validation_bytes':g2['validation_bytes'],'validation_role':'sha256_and_mixed_receipt_audit_only_not_used_for_counts'},'train_counts':g2['counts']['train'],'validation_counts_declared_by_g2_unparsed':g2['counts']['validation'],'actual_train_source_usage':usage,'counts':{'synthetic_metadata_fixture_only':True},'vo_gate':{'enabled':bool(vo),'entries':vo,'languages':{'ru':{'selected_entries':vo},'en':{'selected_entries':0}}},'dictionary_policy':{'no_legacy_fill':True},'ngram_policy':{'no_legacy_frequencies_caches_or_overlays':True},'attempts':[],'t9ng':t,'artifacts':artifacts,'post_g2_vo':{'adapter_id':'clean-post-g2-ru-vo-v1','admission_kind':'synthetic-integration','real_admission':False,'synthetic_integration':True,'owner_scope_sha256':scope_sha,'g2_receipt_sha256':gsha,'g2_scope_sha256':g2['scope_sha256'],'pilot_admission_sha256':None,'admission_receipt_sha256':g2['admission_receipt_sha256'],'old_vo_used':False,'legacy_assets_used':False,'validation_parsed_for_vo':False,'vo_source':'pinned-opencorpora-train-only','clean_bi_tri_source':'unchanged G3 ingest/build/scoring/packing','profile':name,'shared_bi_tri_selection':True},'producer':{'sha256':H('postg2-code'),'ngrams_sha256':H('ngrams-code'),'vo_adapter_sha256':H('vo-adapter-code'),'references':{}}}
        return p
    base_p=profile('without_vo',base_out,0);with_p=profile('with_vo',out,1)
    def profile_summary(p,vo):
        return {'directory':p['profile'],'status':'complete','binary':True,'vo_enabled':bool(vo),'vo_keys':vo,'vo_entries':vo,'receipt':{'path':p['profile']+'/ngram_receipt.json',**META(C(p))},'artifacts':p['artifacts'],'t9ng':p['t9ng']}
    root={'schema_version':1,'stage':'post-G2-VO','adapter_id':'clean-post-g2-ru-vo-v1','mode':MODE,'admission_kind':'synthetic-integration','real_admission':False,'synthetic_integration':True,'status':'complete','production_replacement_allowed':False,'training_allowed':False,'distribution_allowed':False,'morphology_export_allowed':False,'g2':{'receipt_sha256':gsha,'receipt_bytes':len(graw),'train_sha256':g2['train_sha256'],'train_bytes':g2['train_bytes'],'validation_sha256':g2['validation_sha256'],'validation_bytes':g2['validation_bytes'],'manifest_sha256':g2['manifest_sha256'],'scope_sha256':g2['scope_sha256'],'sources_sha256':D(g2['sources']),'config_sha256':D(g2['config']),'source_ids':ids,'train_counts':g2['counts']['train'],'validation_counts_declared_unparsed':g2['counts']['validation'],'admission_receipt_sha256':g2['admission_receipt_sha256'],'policy_version':POLICY,'source_families':families,'sources':g2['sources'],'config':g2['config'],'policy':g2['policy'],'dedup_work_sha256':D(g2['dedup_work'])},'owner_scope':{'sha256':scope_sha,'bytes':len(C(scope)),**{k:scope[k] for k in ('decision','admission_kind','mode','allowed_scope','denied_scope','approved_at_utc','pos_dependency','policy_version','source_ids','source_families','admission_receipt_sha256')},'separate_from_g2_admission':True},'dependency':dep,'old_vo_policy':{'old_vo_used':False,'old_vo_refused':True,'legacy_assets_used':False,'base_g3_vo_entries':0,'with_vo_entries':1,'validation_parsed_for_counts':False,'en_vo':'blocked_no_approved_en_pos_dependency','only_pinned_train_vo':True},'shared_clean_artifacts':{k:{**v,'equal':True} for k,v in shared.items()},'profiles':{'without_vo':profile_summary(base_p,0),'with_vo':profile_summary(with_p,1)},'outputs':{},'receipt_chain':[{'role':'g2_process_receipt',**META(graw)},{'role':'owner_scope',**META(C(scope))},{'role':'without_vo_ngram_receipt','path':'without_vo/ngram_receipt.json',**META(C(base_p))},{'role':'with_vo_ngram_receipt','path':'with_vo/ngram_receipt.json',**META(C(with_p))}],'code':{k:META(k.encode()) for k in ('post_g2_vo.py','ngrams.py','vo_adapter.py')},'policy_version':POLICY,'mixed_contract':{'mode':MODE,'policy_version':POLICY,'bi_tri_shared_selection':True,'bi_tri_rows_identical':True,'shared_bi_tri_rows':{'bi':1,'tri':1},'source_families':families,'source_revisions_preserved':[{k:x[k] for k in ('source_id','revision')} for x in g2['sources']],'per_source_groups_preserved':True}}
    for pp in (base_p,with_p):
        for name,meta in pp['artifacts'].items():root['outputs'][pp['profile']+'/'+name]=meta
        root['outputs'][pp['profile']+'/ngram_receipt.json']=META(C(pp))
    return out,with_p,root,scope


class MixedLineageTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='t9-mixed-lineage-synthetic-');self.addCleanup(self.temp.cleanup);self.p=Path(self.temp.name);self.inputs=self.p/'inputs';self.inputs.mkdir();self.plan=self.p/'plan.json';self.base={'commit':'a'*40,'tree':'b'*40};self.orig={rel:('synthetic-base:'+rel).encode() for rel in S.RESOURCES};self.meta={k:META(v) for k,v in self.orig.items()}
        self.rows={rel:{'disposition':'retain-disputed-ab-only','rights':'DISPUTED','lineage':{'kind':'base-resource-ab-comparator',**self.base}} for rel in S.RESOURCES};self.doc={'schemaVersion':2,'scope':'LOCAL_STAGING_NO_GO','base':self.base,'legalReleaseAuthority':'NONE','resources':self.rows};self.g2=fixture_g2();self.ru=gzip.compress('образ 5\nслово 1\n'.encode(),mtime=0);self.en=gzip.compress(b'sample 5\nfixture 1\n',mtime=0);self.dr,self.ds=receipt_dict(self.g2,self.ru,self.en);self.rawm,self.gz=morph_fixture();self.mr,self.ms=receipt_morph(self.g2,self.dr,self.ru,self.rawm,self.gz)
    def write(self,rel,b):
        p=self.inputs/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b);return p
    def evidence(self,role,obj,path=None):
        path=path or 'receipts/'+role+'.json';raw=C(obj);self.write(path,raw);return {'path':path,**META(raw)}
    def replacement(self,rel,b,r,typ,receipt_path,evidence):
        raw=C(r);self.write(rel,b);self.write(receipt_path,raw);self.rows[rel]={'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY','lineage':{'kind':'receipt-bound','receiptType':typ,'receiptPath':receipt_path,'receipt':META(raw),'evidence':evidence}}
    def dictionary(self,ru=True,en=True):
        evid={'g2':self.evidence('g2',self.g2),'scope':self.evidence('dictscope',self.ds)}
        for lang,use,b in [('ru',ru,self.ru),('en',en,self.en)]:
            if use:self.replacement('data/'+lang+'_dict.txt.gz',b,self.dr,'train-only-dictionary-v1','receipts/dictionary.json',evid)
    def morph(self):
        self.replacement('data/ru_morph.bin.gz',self.gz,self.mr,'train-only-morphology-v1','receipts/morphology.json',{'scope':self.evidence('morphscope',self.ms)})
    def model(self):
        self.model_bytes,self.gr,self.gmanifest,self.gparity,self.gconfig,self.gvocab=g4_fixture(self.g2);self.set_model()
    def set_model(self):
        evidence={'g2':self.evidence('g2',self.g2),'config':self.evidence('modelconfig',self.gconfig),'vocab':self.evidence('modelvocab',self.gvocab),'manifest':self.evidence('modelmanifest',self.gmanifest),'parity':self.evidence('parity',self.gparity)}
        self.replacement('data/neural_lm.bin.gz',self.model_bytes,self.gr,'g4-training-export-v1','receipts/model.json',evidence)
    def vo(self,synthetic_train_rows=None):
        self.vo_bytes,self.vr,self.vroot,self.vscope=vo_fixture(self.g2,synthetic_train_rows);self.set_vo()
    def set_vo(self):
        self.replacement('data/ngrams.bin.gz',self.vo_bytes,self.vr,'post-g2-vo-v1','receipts/vo-profile.json',{'g2':self.evidence('g2',self.g2),'postG2':self.evidence('vo-root',self.vroot),'scope':self.evidence('vo-scope',self.vscope)})
    def starter(self,f=None):
        from test_mixed_g2_lexical import MixedFixture
        if f is None:f=MixedFixture();self.addCleanup(f.cleanup)
        receipt=f.starter();out=f.p/'starter';raw=(out/'lineage.json').read_bytes();self.write('receipts/starter.json',raw)
        ev={k:self.evidence('starter-'+k,json.loads(path.read_bytes())) for k,path in [('g2',f.g2p),('review',f.reviewp),('admission',f.ev/'admission_receipt.json')]}
        for rel in ('data/bigrams.json','data/starter_trigrams.json'):
            self.write(rel,(out/Path(rel).name).read_bytes());self.rows[rel]={'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY','lineage':{'kind':'receipt-bound','receiptType':'verified-starter-v1','receiptPath':'receipts/starter.json','receipt':META(raw),'evidence':ev}}
        return f,receipt
    def modern(self):
        from test_mixed_g2_lexical import MixedFixture
        import build_clean_lexical_json as L
        f=MixedFixture();self.addCleanup(f.cleanup);f.dictionary();f.dr['stats']={'ru':{'lexical_membership':2,'observed_membership':1,'observed_selected':1,'unobserved_selected':1},'en':{'lexical_membership':2,'observed_membership':1,'observed_selected':1,'unobserved_selected':1}};f.pin_dictionary();f.modern()
        compiler=f.p/'modern';base=self.p/'lexical-in';base.mkdir();descs=[]
        for lang,d in [('ru',f.ru),('en',f.en)]:
            name='bases/'+lang+'_dict.txt.gz';raw=d.read_bytes();p=base/name;p.parent.mkdir(exist_ok=True,parents=True);p.write_bytes(raw);artifact={'path':name,'role':'verified-new-base-dictionary','lang':lang,**META(raw)}
            review={'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY','source':{'name':'synthetic fixture','revision':'test-version-1','license':'fixture-only','reviewEvidence':'Synthetic receipt only; no actual source approval'},'artifact':artifact};rp='receipts/base-'+lang+'.json';q=base/rp;q.parent.mkdir(exist_ok=True,parents=True);rb=C(review);q.write_bytes(rb);descs.append({**artifact,'receipt':{'path':rp,**META(rb)}})
        sources=json.loads((compiler/'DESCRIPTORS.json').read_bytes())
        for d in sources:
            for name in (d['path'],d['receipt']['path']):
                p=base/name;p.parent.mkdir(exist_ok=True,parents=True);p.write_bytes((compiler/name).read_bytes())
        man=C({'schemaVersion':1,'scope':L.SCOPE,'algorithm':L.FORMAT,'baseDictionaries':descs,'independentSources':sources});(base/'manifest.json').write_bytes(man);out=self.p/'lexical-out';L.build(base,META(man)['sha256'],out)
        raw=(out/'data/modern_dict.json').read_bytes();self.lex=L.strict_json((out/'RECEIPT.json').read_bytes());self.mc=json.loads((compiler/'COMPILER_RECEIPT.json').read_bytes());self.mcs=json.loads(f.msfile.read_bytes());self.mg=f.g2
        evd={'g2':self.evidence('modern-g2',f.g2),'scope':self.evidence('modern-dict-scope',f.ds)}
        for lang,d in [('ru',f.ru),('en',f.en)]:self.replacement('data/'+lang+'_dict.txt.gz',d.read_bytes(),f.dr,'train-only-dictionary-v1','receipts/modern-dictionary.json',evd)
        self.modern_bytes=raw;self.set_modern();return f
    def set_modern(self):
        self.replacement('data/modern_dict.json',self.modern_bytes,self.lex,'verified-lexical-json-v1','receipts/modern-lexical.json',{'g2':self.evidence('modern-g2',self.mg),'modernCompiler':self.evidence('modern-compiler',self.mc),'modernScope':self.evidence('modern-scope',self.mcs)})
    def empty(self,rel):
        self.write(rel,b'{}\n');self.rows[rel]={'disposition':'replace-local-test-only','rights':'OPERATOR_APPROVED_LOCAL_TEST_ONLY','lineage':{'kind':'empty-compatible-v1','recipe':'UTF8_EMPTY_OBJECT_LF_NO_INPUTS'}}
    def generate(self,name='manifest.json'):
        raw=C(self.doc);self.plan.write_bytes(raw)
        with patch.object(S,'require_identity',return_value=self.base),patch.object(S,'base_resource_metadata',return_value=self.meta):
            return S.create_lineage_manifest(ROOT,self.inputs,self.plan,META(raw)['sha256'],self.base['commit'],self.base['tree'],self.p/name)
    def blocked(self):
        with self.assertRaises(ValueError):self.generate()
        self.assertFalse((self.p/'manifest.json').exists())
    def validate(self):
        manifest=S.strict_json((self.p/'manifest.json').read_bytes());plan,members,mode=S.approved_plan(manifest,self.base,self.orig);self.assertEqual(len(plan),9);self.assertEqual(mode,'pinned-candidate-manifest-v2');S.verify_lineage(plan,S.read_verified_members(self.inputs,members),self.base);return manifest
    def test_exact_mixed_dict_morph_all_nine_manifest_no_go(self):
        self.dictionary();self.morph();self.empty('data/modern_dict.json');self.empty('data/slang_dict.json');r=self.generate();manifest=self.validate();self.assertEqual(r['legalReleaseAuthority'],'NONE');self.assertEqual(r['status'],'NO_GO_MANIFEST_REVIEW_REQUIRED');self.assertEqual(len(manifest['resources']),9);self.assertEqual(len(r['replacements']),5)
        self.assertEqual(self.g2['sources'][0]['revision'],H('revision-a')[:40]);self.assertEqual(self.g2['sources'][1]['revision'],H('revision-b'));self.assertGreater(sum(x['train']['groups'] for x in self.g2['sources']),self.g2['counts']['train']['groups'])
    def test_dictionary_revision_artifact_not_interchangeable(self):
        self.g2['sources'][0]['artifact_sha256']=[self.g2['sources'][0]['revision']];self.dr,self.ds=receipt_dict(self.g2,self.ru,self.en);self.dictionary();self.blocked()
    def test_dictionary_global_groups_cannot_exceed_source_sum(self):
        self.g2['counts']['train']['groups']=3;self.dr,self.ds=receipt_dict(self.g2,self.ru,self.en);self.dictionary();self.blocked()
    def test_dictionary_mixed_record_counts_disagree(self):
        self.g2['counts']['train']['records']=5;self.dr,self.ds=receipt_dict(self.g2,self.ru,self.en);self.dictionary();self.blocked()
    def test_dictionary_wrong_train_link(self):
        self.dr['train_sha256']=H('other-train');self.dictionary();self.blocked()
    def test_dictionary_wrong_scope_and_zero_scope(self):
        self.dr['dictionary_scope_sha256']='0'*64;self.dictionary();self.blocked()
    def test_dictionary_legacy_flag_rejected(self):
        self.dr['frequencywords_used']=True;self.dictionary();self.blocked()
    def test_morph_missing_ru_replacement_rejected(self):
        self.morph();self.blocked()
    def test_morph_mismatched_dict_receipt_rejected(self):
        self.dictionary();self.mr['dictionary_receipt_sha256']=H('other-dict-receipt');self.morph();self.blocked()
    def test_morph_raw_digest_rejected(self):
        self.dictionary();self.mr['raw_sha256']=H('wrong-raw');self.morph();self.blocked()
    def test_morph_counts_disagree_with_raw(self):
        self.dictionary();self.mr['counts']['nouns']=2;self.morph();self.blocked()
    def test_g4_export_linked_synthetic_metadata_no_go(self):
        self.dictionary();self.model();r=self.generate();m=self.validate();self.assertEqual(r['legalReleaseAuthority'],'NONE');self.assertEqual(m['resources']['data/neural_lm.bin.gz']['lineage']['receiptType'],'g4-training-export-v1')
    def test_g4_bridge_wrong_digest_rejected(self):
        self.model();self.gr['adapter_receipt_sha256']=H('wrong-bridge');self.set_model();self.blocked()
    def test_g4_owner_scope_forbidden_distribution_rejected(self):
        self.model();a=self.gr['owner_model_training_authorization']['authorization'];a['distribution_allowed']=True;self.gr['owner_model_training_authorization']['pinned_sha256']=D(a);self.set_model();self.blocked()
    def test_g4_owner_auth_hash_rejected(self):
        self.model();self.gr['owner_model_training_authorization']['pinned_sha256']='0'*64;self.set_model();self.blocked()
    def test_g4_source_revision_change_even_with_recomputed_owner_binding(self):
        self.model();self.gr['adapter_receipt']['sources'][0]['revision']=H('substituted-revision');rebind_g4(self.gr);self.set_model();self.blocked()
    def test_g4_global_groups_invalid_even_with_recomputed_owner_binding(self):
        self.model();self.gr['adapter_receipt']['family_reconciliation']['train_global_groups']=3;rebind_g4(self.gr);self.set_model();self.blocked()
    def test_g4_parity_digest_mismatch_rejected(self):
        self.model();self.gr['model_output']['parity_sha256']=H('wrong-parity');self.set_model();self.blocked()
    def test_g4_manifest_model_hash_mismatch_even_when_receipt_rebound(self):
        self.model();self.gmanifest['gz_sha256']=H('wrong-model');self.gr['model_output']['manifest_sha256']=D(self.gmanifest);self.gr['model_output']['manifest_bytes']=len(C(self.gmanifest));self.set_model();self.blocked()
    def test_g4_config_byte_digest_mismatch_rejected(self):
        self.model();self.gconfig['description']='changed synthetic config';self.set_model();self.blocked()
    def test_g4_vocab_order_change_rejected(self):
        self.model();self.gvocab['words'][5],self.gvocab['words'][6]=self.gvocab['words'][6],self.gvocab['words'][5];self.gr['adapter_receipt']['outputs']['vocab.json']=META(C(self.gvocab));rebind_g4(self.gr);self.set_model();self.blocked()
    def test_g4_wrong_scope_receipt_type_never_routes_as_native_g3(self):
        self.model();self.rows['data/neural_lm.bin.gz']['lineage']['receiptType']='native-g3-v1';self.blocked()
    def test_post_g2_vo_profile_root_and_scope_synthetic_binding(self):
        self.vo();r=self.generate();manifest=self.validate();self.assertEqual(r['legalReleaseAuthority'],'NONE');self.assertEqual(manifest['resources']['data/ngrams.bin.gz']['lineage']['receiptType'],'post-g2-vo-v1')
    def test_post_g2_vo_rejects_mismatched_profile_receipt(self):
        self.vo();self.vroot['profiles']['with_vo']['receipt']['sha256']=H('wrong-profile');self.set_vo();self.blocked()
    def test_post_g2_vo_rejects_wrong_scope(self):
        self.vo();self.vscope['allowed_scope']=['model_training'];self.vr['post_g2_vo']['owner_scope_sha256']=D(self.vscope);self.set_vo();self.blocked()
    def test_post_g2_vo_rejects_unshared_bi_tri(self):
        self.vo();self.vroot['mixed_contract']['bi_tri_rows_identical']=False;self.set_vo();self.blocked()
    def test_direct_mixed_starter_actual_synthetic_wrapper_no_native_g3(self):
        f,r=self.starter();self.assertFalse(r['g3Required']);self.assertNotIn('g3ReceiptSha256',r);out=self.generate();self.validate();self.assertEqual(out['legalReleaseAuthority'],'NONE')
    def test_direct_mixed_starter_and_dictionary_must_share_g2(self):
        self.starter();self.dictionary();self.blocked()
    def test_actual_synthetic_modern_compiler_lexical_builder_stage_same_g2(self):
        self.modern();r=self.generate();self.validate();self.assertEqual(r['legalReleaseAuthority'],'NONE');self.assertFalse(self.mc['g3Required']);self.assertNotIn('g3ReceiptSha256',self.mc)
    def test_modern_builder_count_source_digest_mismatch_rejected(self):
        self.modern();self.lex['inputs']['sources/modern-ru.jsonl']['sha256']=H('unapproved-count-source');self.set_modern();self.blocked()
    def test_complete_all_nine_same_mixed_fixture_direct_routes_no_go(self):
        # Actual synthetic starter/modern CLI outputs plus metadata-only model/VO fixtures,
        # not actual G3 or G4 producer claims. Stage() and full JS parser are not invoked.
        f=self.modern();self.starter(f);self.g2=f.g2;self.dr=f.dr;self.ds=f.ds;self.ru=f.ru.read_bytes();self.en=f.en.read_bytes();self.mr,self.ms=receipt_morph(self.g2,self.dr,self.ru,self.rawm,self.gz);self.morph();self.vo(f.rows);self.model();self.empty('data/slang_dict.json');result=self.generate();manifest=self.validate();self.assertEqual(result['replacements'],sorted(S.RESOURCES));self.assertEqual(manifest['legalReleaseAuthority'],'NONE')
    def test_empty_plan_zero_data_no_go(self):self.blocked()

if __name__=='__main__':unittest.main(verbosity=2)
