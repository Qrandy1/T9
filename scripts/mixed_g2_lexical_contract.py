#!/usr/bin/env python3
"""Train-only verifier for strict mixed G2 admission handoffs.

Interface: G2_TO_G4_CONTRACT.md@0b8ce9b, conversation_reserve.py and mixed_contract.py@9d3faae6.
No raw source, validation, DEV/holdout, G3, training, or release approval.
Admission metadata hashes are linked, not represented as a legal certificate.
"""
from __future__ import annotations

import json
from pathlib import Path
import re

from stage_firefox_resources import require_external, safe_read, strict_json, row_for
from prepare_release_rehearsal import exact_tree

MODE='mixed-approved-clean-corpus-v1'
PILOT='conversation_only_reserve_no_unpc'
POLICY={'version':'t9-mixed-g2-v1','boundary':'token_runs_preserve_gap','normalization':'NFC_lowercase_fold_yo','real_product_decontamination':False}
FIELDS={'schema_version','stage','mode','manifest_sha256','scope_sha256','admission_receipt_sha256','train_sha256','validation_sha256','train_bytes','validation_bytes','counts','sources','config','policy','dedup_work'}
SOURCE_FIELDS={'source_id','revision','source_family','admission_receipt_sha256','license_evidence_sha256','artifact_sha256','train','validation'}
FAMILIES={'tatoeba_cc0','tatoeba_attributed_originals','common_voice_ru','oasst2','unpc'}
RESERVE_FAMILIES=FAMILIES-{'unpc'}
ID=re.compile(r'[A-Za-z0-9][A-Za-z0-9._:-]{0,255}\Z')
REV=re.compile(r'(?:[a-f0-9]{40}|[a-f0-9]{64})\Z')
HASH=re.compile(r'[a-f0-9]{64}\Z')
MAX_METADATA=4*1024*1024


def need(ok,reason):
    if not ok:raise ValueError(reason)


def canonical(x):return (json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)+'\n').encode()
def sha_obj(x):return row_for(canonical(x))['sha256']
def valid_hash(h):return type(h) is str and HASH.fullmatch(h) is not None and h!='0'*64
def valid_revision(r):return type(r) is str and REV.fullmatch(r) is not None and r!='0'*len(r)
def valid_id(s):return type(s) is str and ID.fullmatch(s) is not None
def integer(n):return type(n) is int and n>=0


def split_counts(obj,*,nonempty=False):
    need(type(obj) is dict and set(obj)=={'records','groups','lexical_tokens'},'invalid mixed split counts fields')
    c=obj['lexical_tokens'];need(type(c) is dict and set(c)=={'ru','en','total'} and all(integer(v) for v in c.values()) and c['ru']+c['en']==c['total'],'invalid mixed lexical counts')
    need(integer(obj['records']) and integer(obj['groups']) and obj['groups']<=obj['records'] and ((obj['records']==0)==(obj['groups']==0)==(c['total']==0)),'invalid mixed record/family counts')
    if nonempty:need(obj['records']>0 and c['ru']>0 and c['en']>0,'empty mixed global split/language')
    return obj


def validate_receipt(g2,g2_raw,*,max_train):
    need(type(g2) is dict and set(g2)==FIELDS and type(g2['schema_version']) is int and g2['schema_version']==1 and g2['stage']=='G2' and g2['mode']==MODE and canonical(g2)==g2_raw,'unsupported/noncanonical strict mixed G2 receipt')
    need(all(valid_hash(g2[k]) for k in ('manifest_sha256','scope_sha256','admission_receipt_sha256','train_sha256','validation_sha256')) and g2['train_sha256']!=g2['validation_sha256'],'invalid mixed receipt identity digests')
    need(type(g2['train_bytes']) is int and 0<g2['train_bytes']<=max_train and type(g2['validation_bytes']) is int and 0<g2['validation_bytes']<=max_train,'invalid mixed declared split byte sizes')
    need(g2['policy']==POLICY and g2['policy'].get('real_product_decontamination') is False and type(g2['dedup_work']) is dict,'mixed G2 exact policy or diagnostic shape mismatch')
    # The independent reserve scanner recorded both split checks. We bind its
    # pinned statement; do not read validation or DEV/holdout to replay it.
    dw=g2['dedup_work'];need(type(dw.get('cross_split_overlap')) is int and dw['cross_split_overlap']==0 and type(dw.get('dev_holdout_overlap_both_splits')) is int and dw['dev_holdout_overlap_both_splits']==0 and valid_hash(dw.get('native_g2_receipt_sha256')),'missing independent mixed split/decontamination receipt counters')
    c=g2['counts'];need(type(c) is dict and set(c)=={'train','validation'},'unexpected mixed global counts shape')
    for split in ('train','validation'):split_counts(c[split],nonempty=True)
    config=g2['config'];need(type(config) is dict and set(config)=={'train_cap_per_language','validation_percent','seed'},'mixed G2 config fields mismatch')
    caps=config['train_cap_per_language'];need(type(caps) is dict and set(caps)=={'ru','en'} and all(v is None or (type(v) is int and v>0) for v in caps.values()) and type(config['validation_percent']) is int and 1<=config['validation_percent']<=99 and integer(config['seed']),'invalid mixed G2 cap/split configuration')
    need(all(cap is None or c['train']['lexical_tokens'][l]<=cap for l,cap in caps.items()),'mixed G2 exceeds train language cap')
    records=g2['sources'];need(type(records) is list and 2<=len(records)<=len(FAMILIES),'mixed G2 requires distinct source inventory')
    sources={};families=set()
    for s in records:
        need(type(s) is dict and set(s)==SOURCE_FIELDS and valid_id(s['source_id']) and valid_revision(s['revision']) and type(s['source_family']) is str and s['source_family'] in FAMILIES,'invalid mixed source/revision/family fields')
        key=(s['source_id'],s['revision']);need(key not in sources and s['source_family'] not in families,'duplicate mixed source/revision or family evidence file')
        need(valid_hash(s['admission_receipt_sha256']) and valid_hash(s['license_evidence_sha256']),'invalid mixed source admission/license digest')
        arts=s['artifact_sha256'];need(type(arts) is list and bool(arts) and all(valid_hash(a) for a in arts) and len(arts)==len(set(arts)),'invalid mixed admitted artifact list')
        for split in ('train','validation'):split_counts(s[split])
        need(s['train']['records']+s['validation']['records']>0,'mixed source has no actual split records')
        sources[key]=s;families.add(s['source_family'])
    need(len(families)>=2,'mixed receipt requires at least two source families')
    for split in ('train','validation'):
        need(sum(s[split]['records'] for s in records)==c[split]['records'] and all(sum(s[split]['lexical_tokens'][l] for s in records)==c[split]['lexical_tokens'][l] for l in ('ru','en','total')),'mixed per-source record/lexical sums mismatch')
        # Cross-source connected families may legitimately appear in multiple
        # source counters; global distinct count is independently verified.
        need(max(s[split]['groups'] for s in records)<=c[split]['groups']<=sum(s[split]['groups'] for s in records),'mixed per-source/global distinct family bounds mismatch')
    return sources


def _read_meta(root,name,pin):
    need(valid_hash(pin),'invalid separately pinned mixed admission digest')
    raw=safe_read(root,name,MAX_METADATA);need(row_for(raw)['sha256']==pin,'mixed admission/evidence SHA-256 mismatch')
    value=strict_json(raw);need(canonical(value)==raw,'mixed evidence must be canonical JSON')
    return value,raw


def verify_mixed_evidence(g2,sources,evidence_dir,admission_sha,scope_sha):
    """Verify exact reserve or generic mixed admission sidecars, never source text."""
    need(valid_hash(admission_sha) and admission_sha==g2['admission_receipt_sha256'] and valid_hash(scope_sha) and scope_sha==g2['scope_sha256'],'separate exact mixed admission/scope pins required')
    root=require_external(evidence_dir)
    names={'admission_receipt.json'}|{s['source_family']+'.'+kind+'.json' for s in sources.values() for kind in ('admission','license')}
    try:exact_tree(root,names)
    except (ValueError,OSError) as exc:raise ValueError('mixed admission evidence inventory mismatch') from exc
    a,raw=_read_meta(root,'admission_receipt.json',admission_sha)
    if a.get('stage')=='G2-admission-evidence':
        return _verify_generic_evidence(g2,sources,root,a,admission_sha,scope_sha)
    required={'schema_version','mode','pilot','manifest_sha256','scope_sha256','native_g2_receipt_sha256','source_receipts','sources','training_allowed','distribution_allowed','production_replacement_allowed'}
    need(set(a)==required and type(a.get('schema_version')) is int and a['schema_version']==1 and a['mode']==MODE and a['pilot']==PILOT,'unsupported mixed admission evidence route; requires exact conversation reserve receipt')
    need(a['manifest_sha256']==g2['manifest_sha256'] and a['scope_sha256']==scope_sha and a['native_g2_receipt_sha256']==g2['dedup_work']['native_g2_receipt_sha256'] and a['sources']==g2['sources'],'mixed reserve admission/G2 source or scope binding mismatch')
    need(all(a[k] is False for k in ('training_allowed','distribution_allowed','production_replacement_allowed')),'mixed reserve admission scope escalation')
    sr=a['source_receipts'];need(type(sr) is dict and set(sr)=={'prior','attributed','oasst2','oasst2_scope'} and all(valid_hash(v) for v in sr.values()),'mixed reserve prior source receipt pins missing')
    # Actual no-UNPC reserve contains all four approved source families, not a
    # silently substituted UNPC or unreviewed source. Fixture tests use these
    # same family roles with synthetic IDs and synthetic bytes.
    need({s['source_family'] for s in sources.values()}==RESERVE_FAMILIES,'conversation reserve must contain exact four non-UNPC source families')
    need(all(len(s['revision'])==40 for s in sources.values() if s['source_family']=='oasst2'),'reserve OASST2 must preserve original 40-hex publisher revision, not artifact digest')
    for s in sources.values():
        family=s['source_family'];base={k:s[k] for k in ('source_id','revision','source_family','artifact_sha256')}
        lic,_=_read_meta(root,family+'.license.json',s['license_evidence_sha256']);adm,_=_read_meta(root,family+'.admission.json',s['admission_receipt_sha256'])
        expected_upstream=sr['attributed'] if family=='tatoeba_attributed_originals' else sr['oasst2'] if family=='oasst2' else sr['prior']
        need(lic=={**base,'upstream_license_evidence_sha256':lic.get('upstream_license_evidence_sha256'),'upstream_receipt_sha256':expected_upstream,'distribution_allowed':False} and valid_hash(lic.get('upstream_license_evidence_sha256')) and lic.get('distribution_allowed') is False,'mixed per-source license evidence mismatch')
        need(adm=={**base,'manifest_sha256':g2['manifest_sha256'],'scope_sha256':scope_sha,'upstream_receipt_sha256':expected_upstream,'license_evidence_sha256':s['license_evidence_sha256'],'model_training_allowed':False,'distribution_allowed':False} and adm.get('model_training_allowed') is False and adm.get('distribution_allowed') is False,'mixed per-source admission evidence mismatch')
    return {'admissionSha256':admission_sha,'scopeSha256':scope_sha,'nativeG2ReceiptSha256':a['native_g2_receipt_sha256'],'sourcesSha256':sha_obj(g2['sources']),'configSha256':sha_obj(g2['config']),'pilot':PILOT}


def _verify_generic_evidence(g2,sources,root,a,admission_sha,scope_sha):
    """Exact known mixed_contract.py export shape (evidence, not rights).

    Older producer variants remapped 40-hex publisher revisions to 64-hex.
    That loses the identity required by the current contract and is refused.
    A future generic output must preserve publisher revision exactly.
    """
    fields={'schema_version','stage','mode','manifest_sha256','scope_sha256','native_g2_receipt','sources','original_unpc_completion_sha256','code','dev_reference_code','model_training_allowed','distribution_allowed','production_replacement_allowed'}
    need(set(a)==fields and type(a.get('schema_version')) is int and a['schema_version']==1 and a['stage']=='G2-admission-evidence' and a['mode']==MODE,'unsupported generic mixed admission evidence route')
    need(a['manifest_sha256']==g2['manifest_sha256'] and a['scope_sha256']==scope_sha and a['sources']==g2['sources'] and all(a[k] is False for k in ('model_training_allowed','distribution_allowed','production_replacement_allowed')),'generic mixed admission/G2 source/scope mismatch or escalation')
    native=a['native_g2_receipt'];need(type(native) is dict and set(native)=={'bytes','sha256'} and type(native['bytes']) is int and native['bytes']>0 and native['sha256']==g2['dedup_work']['native_g2_receipt_sha256'],'generic mixed native G2 receipt identity mismatch')
    need(valid_hash(a['original_unpc_completion_sha256']) and any(s['source_family']=='unpc' for s in sources.values()) and all(type(a[k]) is dict and bool(a[k]) for k in ('code','dev_reference_code')),'generic mixed original UNPC/code metadata missing')
    for s in sources.values():
        family=s['source_family'];rev=s['revision'];base={'source_id':s['source_id'],'source_family':family,'publisher_revision':rev,'mapped_revision':rev,'artifact_sha256':s['artifact_sha256']}
        lic,_=_read_meta(root,family+'.license.json',s['license_evidence_sha256']);adm,_=_read_meta(root,family+'.admission.json',s['admission_receipt_sha256'])
        need((family!='oasst2' or len(rev)==40) and lic.get('publisher_revision')==rev and adm.get('publisher_revision')==rev and lic.get('mapped_revision')==rev and adm.get('mapped_revision')==rev,'generic mixed source publisher revision must be preserved exactly; mapped revision refused')
        need(type(lic.get('schema_version')) is int and lic['schema_version']==1 and lic=={'schema_version':1,**base,'upstream_license_evidence_sha256':lic.get('upstream_license_evidence_sha256'),'upstream_evidence':lic.get('upstream_evidence'),'kind':'verified_provenance_descriptor_not_license_grant','contributor_rights_certified':False,'distribution_allowed':False} and lic.get('contributor_rights_certified') is False and lic.get('distribution_allowed') is False and valid_hash(lic.get('upstream_license_evidence_sha256')) and type(lic.get('upstream_evidence')) is dict and bool(lic['upstream_evidence']),'generic mixed per-source license evidence mismatch')
        g1=adm.get('upstream_g1_source');need(type(g1) is dict and g1.get('source_id')==s['source_id'] and g1.get('revision')==rev and g1.get('license_sha256')==lic['upstream_license_evidence_sha256'] and type(g1.get('artifacts')) is list and all(type(x) is dict and valid_hash(x.get('sha256')) for x in g1['artifacts']) and sorted(x['sha256'] for x in g1['artifacts'])==sorted(s['artifact_sha256']),'generic mixed upstream G1 source/artifact links mismatch')
        need(type(adm.get('schema_version')) is int and adm['schema_version']==1 and adm=={'schema_version':1,'stage':'G2-source-admission-evidence','mode':MODE,**base,'upstream_evidence':lic['upstream_evidence'],'upstream_g1_source':g1,'license_evidence_sha256':s['license_evidence_sha256'],'manifest_sha256':g2['manifest_sha256'],'scope_sha256':scope_sha,'model_training_allowed':False,'distribution_allowed':False,'production_replacement_allowed':False} and all(adm[k] is False for k in ('model_training_allowed','distribution_allowed','production_replacement_allowed')),'generic mixed per-source admission evidence mismatch')
    return {'admissionSha256':admission_sha,'scopeSha256':scope_sha,'nativeG2ReceiptSha256':native['sha256'],'sourcesSha256':sha_obj(g2['sources']),'configSha256':sha_obj(g2['config']),'pilot':'generic_mixed_admission_evidence'}


# Backward-compatible internal alias; reserve was the first supported variant.
verify_reserve_evidence=verify_mixed_evidence


def verify_derivative_review(review,g2,g2_pin,chain,*,purpose,policy,extra=None):
    kind=review.get('admissionKind');need(kind in ('synthetic-integration','real'),'separate mixed derivative diagnostic admission kind required')
    expected={'schemaVersion':1,'admissionKind':kind,'scope':'SYNTHETIC_TEST_ONLY' if kind=='synthetic-integration' else 'OPERATOR_REVIEWED_LOCAL_TEST_ONLY','purpose':purpose,'g2ReceiptSha256':g2_pin,'g2AdmissionReceiptSha256':chain['admissionSha256'],'g2ScopeSha256':chain['scopeSha256'],'trainSha256':g2['train_sha256'],'manifestSha256':g2['manifest_sha256'],'sourcesSha256':chain['sourcesSha256'],'configSha256':chain['configSha256'],'policy':policy,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'modelTrainingAllowed':False,'distributionAllowed':False,**(extra or {})}
    evidence=review.get('reviewEvidence');need(type(evidence) is str and bool(evidence.strip()) and (kind!='real' or not re.search(r'\bTODO\b|\bTBD\b|\bPENDING\b|\bPLACEHOLDER\b|\bUNKNOWN\b|\bUNREVIEWED\b',evidence,re.I)),'mixed derivative review evidence missing or placeholder')
    expected['reviewEvidence']=evidence
    need(type(review) is dict and type(review.get('schemaVersion')) is int and review==expected and all(review[k] is False for k in ('productionReplacementAllowed','modelTrainingAllowed','distributionAllowed')),'separate exact mixed derivative diagnostic scope mismatch')
    synthetic=[s['source_id'].startswith('synthetic-') for s in g2['sources']]
    need(all(synthetic) if kind=='synthetic-integration' else not any(synthetic),'synthetic/real mixed derivative source admission mismatch')
    return kind
