#!/usr/bin/env python3
"""Compile independent absent-base augmentation counts from verified G2 train.

No raw corpus acquisition, FrequencyWords, legacy positive data, validation,
DEV selection or model training. The output is a private source for the existing
lexical JSON builder, not a release-approved modern dictionary.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
import os
import re
from pathlib import Path
import sqlite3
import sys
import tempfile

sys.dont_write_bytecode=True
from build_verified_starter_json import read_pinned, validate_chain, observe_train, valid_hash, need, lang, MAX_LINE
from build_clean_lexical_json import base_words
from stage_firefox_resources import require_external, safe_read, strict_json, row_for
from build_train_only_dictionaries import PINS as DICTIONARY_PINS, REFERENCE_TOKENS, MIN_DENOMINATOR

ROOT=Path(__file__).resolve().parents[1]
STATUS='RESEARCH_ONLY_NO_GO_MODERN_COUNTS'
POLICY={'minIndependentFamilies':3,'maxFormsPerLanguage':10_000,'countUnit':'RAW_OBSERVED_LEXICAL_OCCURRENCES','ranking':'raw_count_desc_lexical_asc','baseExclusion':'exact_and_ru_yo_fold','noFrequencyWords':True,'noLegacyResources':True,'validationRead':False,'qualityAcceptance':False}
RUNTIME_WORD={'ru':re.compile(r'(?:[абвжикосуя]|[а-я]{2,}(?:-[а-я]{2,})*|[а-я]-(?:[а-я]{2,}))\Z'),'en':re.compile(r"(?:[ai]|[a-z]{2,}(?:-[a-z]{2,})*(?:'[a-z]+)?|[a-z]+'[a-z]+)\Z")}
CURATOR_FLAGS=('validation_read','frequencywords_used','legacy_dictionary_used','positive_legacy_overlays_used','model_training_allowed','production_replacement_allowed','distribution_allowed')


def canonical(value):return (json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)+'\n').encode()


def check_dictionary_receipt(receipt,g2,g2_pin,actual):
    need(receipt.get('status')=='diagnostic_only_not_release' and receipt.get('mode')==g2['mode'] and all(receipt.get(flag) is False for flag in CURATOR_FLAGS),'requires curator train-only diagnostic dictionary receipt; legacy/FrequencyWords/release not admissible')
    need(receipt.get('g2_receipt_sha256')==g2_pin and receipt.get('train_sha256')==g2['train_sha256'] and receipt.get('g2_manifest_sha256')==g2['manifest_sha256'] and receipt.get('g2_scope_sha256')==g2['scope_sha256'],'dictionary and modern train/scope identities differ')
    need(receipt.get('train_lexical_tokens')=={k:actual['lexical_tokens'][k] for k in ('ru','en')},'dictionary train lexical totals mismatch')
    need(receipt.get('lexical_inputs')==DICTIONARY_PINS and receipt.get('builder_sha256')==row_for((ROOT/'scripts/build_train_only_dictionaries.py').read_bytes())['sha256'] and receipt.get('blocked_rules_sha256')==row_for((ROOT/'scripts/build_dicts.ps1').read_bytes())['sha256'],'train-only lexical/code provenance differs from exact curator path')
    # The producer's fixed normalization is recorded, never silently applied
    # to this raw-count output. Comparability remains a separate quality gate.
    need(receipt.get('policy')=={'reference_tokens':REFERENCE_TOKENS,'minimum_denominator':MIN_DENOMINATOR,'ru_cap':450000,'en_cap':120000,'membership_only':True,'yo_policy':'canonical_if_present'},'unsupported curator dictionary frequency policy')
    need((g2['mode']=='synthetic-unpc-large-pilot' and receipt.get('dictionary_scope_sha256') is None) or (g2['mode']!='synthetic-unpc-large-pilot' and valid_hash(receipt.get('dictionary_scope_sha256'))),'dictionary-specific diagnostic scope missing')
    outputs=receipt.get('outputs');need(type(outputs) is dict and set(outputs)=={'ru','en'},'missing exact two dictionary artifacts')
    for value in outputs.values():need(type(value) is dict and set(value)=={'bytes','sha256','words'} and type(value['bytes']) is int and value['bytes']>0 and valid_hash(value['sha256']) and type(value['words']) is int and value['words']>0,'invalid dictionary artifact metadata')
    return outputs


def check_scope(scope,g2,g2_pin,g3_pin,dict_pin,pilot_pin):
    synthetic=g2['mode'] in ('synthetic','synthetic-unpc-large-pilot')
    expected={'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY' if synthetic else 'OPERATOR_REVIEWED_LOCAL_TEST_ONLY','purpose':'private-train-only-modern-augmentation','g2ReceiptSha256':g2_pin,'g3ReceiptSha256':g3_pin,'dictionaryReceiptSha256':dict_pin,'trainSha256':g2['train_sha256'],'g2ScopeSha256':g2['scope_sha256'],'pilotAdmissionSha256':pilot_pin,'policy':POLICY,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'modelTrainingAllowed':False,'distributionAllowed':False}
    need(type(scope) is dict and set(scope)==set(expected)|{'source'} and all(scope[k]==v for k,v in expected.items()),'separate exact modern-augmentation diagnostic scope mismatch')
    source=scope['source'];need(type(source) is dict and set(source)=={'name','revision','license','reviewEvidence'} and all(type(v) is str and v.strip() for v in source.values()),'source review metadata missing')
    need(source['revision']==g2['manifest_sha256'],'source review revision must bind actual G2 manifest')
    return scope['scope'],source


def read_bases(ru,en,outputs):
    result={}
    for l,path in [('ru',ru),('en',en)]:
        require_external(path,directory=False);b=safe_read(path.parent,path.name);need(row_for(b)=={k:outputs[l][k] for k in ('bytes','sha256')},'new base bytes differ from train-only dictionary receipt')
        words=base_words(b,l);need(len(words)==outputs[l]['words'],'base lexical row count mismatch')
        result[l]={w.replace('ё','е') if l=='ru' else w for w in words}
    return result


def count_absent(copy,base,db_path):
    # Input is the private verified train byte copy produced by observe_train.
    # Count occurrences by independent connected family, never by document count.
    # A missing word is not a classification of slang or a legal claim.
    conn=sqlite3.connect(db_path);stats={l:Counter() for l in ('ru','en')}
    conn.execute('PRAGMA cache_size=-8192');conn.execute('PRAGMA temp_store=FILE')
    conn.execute('CREATE TABLE forms(lang TEXT,word TEXT,family TEXT,n INTEGER NOT NULL,PRIMARY KEY(lang,word,family)) WITHOUT ROWID')
    try:
        with copy.open('rb') as f:
            for i,line in enumerate(f,1):
                d=strict_json(line);counts=Counter()
                for w in d['tokens']:
                    l=lang(w);need(l in ('ru','en') and (l!='ru' or 'ё' not in w),'unsupported train folded normalization')
                    if w in base[l]:stats[l]['baseOccurrencesExcluded']+=1;continue
                    if not RUNTIME_WORD[l].fullmatch(w):stats[l]['runtimeIncompatibleExcluded']+=1;continue
                    counts[l,w]+=1;stats[l]['absentOccurrencesObserved']+=1
                conn.executemany('INSERT INTO forms VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET n=n+excluded.n',[(l,w,d['family_id'],n) for (l,w),n in counts.items()])
                if i%2000==0:conn.commit()
        conn.commit();rows={}
        for l in ('ru','en'):
            q='SELECT word,SUM(n) AS count,COUNT(*) AS families FROM forms WHERE lang=? GROUP BY word'
            stats[l]['distinctAbsent']=conn.execute('SELECT COUNT(*) FROM ('+q+')',(l,)).fetchone()[0]
            eligible=q+' HAVING COUNT(*)>=?';stats[l]['eligibleForms']=conn.execute('SELECT COUNT(*) FROM ('+eligible+')',(l,POLICY['minIndependentFamilies'])).fetchone()[0]
            selected=conn.execute(eligible+' ORDER BY count DESC,word ASC LIMIT ?',(l,POLICY['minIndependentFamilies'],POLICY['maxFormsPerLanguage'])).fetchall()
            need(all(type(n) is int and 1<=n<=2**31-1 for _,n,_ in selected),'raw observed count exceeds runtime positive int32 limit')
            rows[l]=[{'word':w,'count':n} for w,n,_ in sorted(selected)]
            stats[l]['selected']=len(selected);stats[l]['belowFamilySupport']=stats[l]['distinctAbsent']-stats[l]['eligibleForms'];stats[l]['cappedOut']=stats[l]['eligibleForms']-len(selected)
        return rows,{l:dict(sorted(v.items())) for l,v in stats.items()}
    finally:conn.close()


def compile_counts(train,g2_path,g2_pin,g3_path,g3_pin,dict_path,dict_pin,base_ru,base_en,scope_path,scope_pin,output,pilot_pin=None):
    parent=require_external(output.parent);need(output.is_absolute() and not output.exists() and not output.is_symlink(),'new external output only')
    g2_raw,g2=read_pinned(g2_path,g2_pin);g3_raw,g3=read_pinned(g3_path,g3_pin);dict_raw,dr=read_pinned(dict_path,dict_pin);scope_raw,scope=read_pinned(scope_path,scope_pin)
    declared=validate_chain(g2,g3,g2_raw,pilot_pin)
    need(g2.get('policy',{}).get('normalization')=='NFC_lowercase_fold_yo','unsupported G2 normalization policy')
    scope_kind,source=check_scope(scope,g2,g2_pin,g3_pin,dict_pin,pilot_pin)
    base_metadata=check_dictionary_receipt(dr,g2,g2_pin,declared);base=read_bases(base_ru,base_en,base_metadata)
    with tempfile.TemporaryDirectory(prefix='.t9-modern-',dir=parent) as tmp:
        root=Path(tmp);copy=root/'verified-train.jsonl';actual=observe_train(train,copy,root/'identity.sqlite',g2,g3,declared)
        rows,counts=count_absent(copy,base,root/'counts.sqlite')
        need(read_pinned(g2_path,g2_pin)[0]==g2_raw and read_pinned(g3_path,g3_pin)[0]==g3_raw and read_pinned(dict_path,dict_pin)[0]==dict_raw and read_pinned(scope_path,scope_pin)[0]==scope_raw,'receipt changed during count compilation')
        # Verify exact pinned base identities again, never consult old dicts.
        read_bases(base_ru,base_en,base_metadata)
        complete=root/'complete';complete.mkdir(mode=0o700);(complete/'sources').mkdir(mode=0o700);(complete/'receipts').mkdir(mode=0o700)
        payloads={l:b''.join(canonical(row) for row in rows[l]) for l in ('ru','en') if rows[l]}
        descriptors=[];files={}
        evidence={'schemaVersion':1,'status':STATUS,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'g2ReceiptSha256':g2_pin,'g3ReceiptSha256':g3_pin,'dictionaryReceiptSha256':dict_pin,'modernScopeSha256':scope_pin,'trainSha256':g2['train_sha256'],'trainBytes':g2['train_bytes'],'g2ScopeSha256':g2['scope_sha256'],'pilotAdmissionSha256':pilot_pin,'actualTrainCounts':actual,'policy':POLICY,'baseDictionaries':base_metadata,'baseFrequencyPolicy':dr['policy'],'counts':counts,'producerSha256':row_for(Path(__file__).read_bytes())['sha256'],'outputs':{f'sources/modern-{l}.jsonl':row_for(raw) for l,raw in payloads.items()},'frequencywordsUsed':False,'legacyRead':False,'validationRead':False,'qualityAcceptance':False}
        evraw=canonical(evidence);(complete/'COMPILER_RECEIPT.json').write_bytes(evraw)
        for l,raw in sorted(payloads.items()):
            rel=f'sources/modern-{l}.jsonl';artifact={'path':rel,'role':'independent-augmentation-counts','lang':l,**row_for(raw)}
            receipt={'schemaVersion':1,'scope':scope_kind,'source':{**source,'reviewEvidence':source['reviewEvidence']+'; scope SHA256 '+scope_pin+'; compiler receipt SHA256 '+row_for(evraw)['sha256']},'artifact':artifact}
            rrel=f'receipts/modern-{l}.json';rb=canonical(receipt);(complete/rel).write_bytes(raw);(complete/rrel).write_bytes(rb)
            descriptors.append({**artifact,'receipt':{'path':rrel,**row_for(rb)}})
        (complete/'DESCRIPTORS.json').write_bytes(canonical(descriptors))
        for p in complete.rglob('*'):
            if p.is_file():p.chmod(0o600)
        output.mkdir(mode=0o700)
        try:os.replace(complete,output)
        except BaseException:output.rmdir();raise
    return evidence


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('train','g2-receipt','g3-receipt','dictionary-receipt','base-ru','base-en','scope','out'):p.add_argument('--'+k,type=Path,required=True)
    for k in ('g2-sha256','g3-sha256','dictionary-sha256','scope-sha256'):p.add_argument('--'+k,required=True)
    p.add_argument('--pilot-admission-sha256');a=p.parse_args(argv)
    try:r=compile_counts(a.train,a.g2_receipt,a.g2_sha256,a.g3_receipt,a.g3_sha256,a.dictionary_receipt,a.dictionary_sha256,a.base_ru,a.base_en,a.scope,a.scope_sha256,a.out,a.pilot_admission_sha256)
    except (ValueError,OSError,sqlite3.Error,UnicodeError,EOFError) as e:print(json.dumps({'status':'BLOCKED','reason':str(e) if type(e) is ValueError else type(e).__name__}),file=sys.stderr);return 1
    print(json.dumps({k:r[k] for k in ('status','counts','outputs','qualityAcceptance')},sort_keys=True));return 0

if __name__=='__main__':raise SystemExit(main())
