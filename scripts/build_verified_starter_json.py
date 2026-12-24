#!/usr/bin/env python3
"""Verify native G2/G3 lineage, then reuse the existing starter JSON builder.

Only an externally reviewed, pinned train receipt chain is admitted; no raw
corpus, validation, legacy resource, trainer, download or DEV data is opened.
Output is research-only, never a release/legal authorization.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import stat
import subprocess
import sys
import tempfile
import unicodedata

sys.dont_write_bytecode=True
from stage_firefox_resources import HEX, require_external, safe_read, strict_json, row_for
from build_starter_ngrams_pilot import lang, LIMITS, MIN_FAMILIES, MAX_SUCCESSORS

BUILDER=Path(__file__).with_name('build_starter_ngrams_pilot.py')
MAX_RECEIPT=200_000_000
MAX_LINE=1_048_576
MAX_TRAIN=16*1024**3
MAX_RECORDS=10_000_000
PILOT_MODES={'real-tatoeba-pilot','real-tatoeba-common-voice-diagnostic','mixed-approved-clean-corpus-v1','real-unpc-large-pilot','synthetic-unpc-large-pilot'}
ROW_FIELDS={'source_id','revision','doc_id','declared_family_id','family_id','lang','source_sha256','tokens','token_runs','split'}
POLICY_SPLIT='global_family_and_scoped_doc_identity_union_sha_ranked_whole_group'
HASH_FIELDS=('train_sha256','validation_sha256','intake_sha256','intake_receipt_sha256','manifest_sha256','scope_sha256')
STATUS='RESEARCH_ONLY_NO_GO_STARTER_JSON'


def need(ok,reason):
    if not ok: raise ValueError(reason)


def valid_hash(h):return type(h) is str and bool(HEX.fullmatch(h))
def positive(x):return type(x) is int and x>0

def counts(value):
    need(type(value) is dict and set(value)=={'records','groups','lexical_tokens'},'invalid native split counts')
    c=value['lexical_tokens'];need(type(c) is dict and set(c)=={'ru','en','total'} and all(type(n) is int and n>=0 for n in c.values()) and c['ru']+c['en']==c['total'],'invalid lexical counts')
    need(positive(value['records']) and positive(value['groups']) and value['groups']<=value['records'] and c['total']>0,'empty or invalid split counts')
    return value


def read_pinned(path:Path,pin:str):
    need(valid_hash(pin),'independent exact receipt SHA-256 required')
    require_external(path,directory=False)
    raw=safe_read(path.parent,path.name,MAX_RECEIPT)
    need(row_for(raw)['sha256']==pin,'pinned receipt SHA-256 mismatch')
    return raw,strict_json(raw)


def validate_chain(g2,g3,g2_raw,pilot_admission_sha256=None):
    need(type(g2.get('schema_version')) is int and g2['schema_version']==1 and g2.get('stage')=='G2','unsupported native G2 receipt')
    need(type(g3.get('schema_version')) is int and g3['schema_version']==1 and g3.get('stage')=='G3' and g3.get('status')=='complete' and g3.get('training_allowed') is False and g3.get('production_replacement_allowed') is False,'requires complete diagnostic G3 receipt (not a release/training authorization)')
    mode=g2.get('mode');need(type(mode) is str and g3.get('mode')==mode,'G2/G3 admission mode mismatch')
    if mode=='synthetic':
        need('pilot_admission_sha256' not in g2 and pilot_admission_sha256 is None,'unexpected synthetic admission override')
    else:
        need(mode in PILOT_MODES and valid_hash(pilot_admission_sha256) and g2.get('pilot_admission_sha256')==pilot_admission_sha256,'unsupported/unpinned diagnostic pilot admission')
    need(all(valid_hash(g2.get(k)) for k in HASH_FIELDS),'missing native G2 identity digest')
    need(g2['train_sha256']!=g2['validation_sha256'] and positive(g2.get('train_bytes')) and g2['train_bytes']<=MAX_TRAIN and positive(g2.get('validation_bytes')),'invalid G2 split sizes or identity')
    policy=g2.get('policy');need(type(policy) is dict and policy.get('split')==POLICY_SPLIT and policy.get('boundary')=='token_runs_preserve_gap','unsupported family split/boundary policy')
    c=g2.get('counts');need(type(c) is dict,'missing G2 split counts')
    tr,va=counts(c.get('train')),counts(c.get('validation'))
    link=row_for(g2_raw);expected_input={'g2_receipt_sha256':link['sha256'],'g2_receipt_bytes':link['bytes'],**{k:g2[k] for k in ('intake_sha256','intake_receipt_sha256','train_sha256','train_bytes','validation_sha256','validation_bytes')},'validation_role':'byte_integrity_only_not_parsed'}
    need(g3.get('process_receipt_sha256')==link['sha256'] and g3.get('input')==expected_input,'G3 does not bind exact G2 receipt/input bytes')
    need(all(g3.get(k)==g2[k] for k in ('train_sha256','validation_sha256','manifest_sha256','scope_sha256')),'G2/G3 split or scope identity mismatch')
    need(counts(g3.get('train_counts'))==tr and counts(g3.get('validation_counts_declared_by_g2_unparsed'))==va,'G2/G3 split counts mismatch')
    need(type(g3.get('actual_train_source_usage')) is list and bool(g3['actual_train_source_usage']),'missing actual G3 source-use counters')
    return tr


@contextmanager
def external_stream(file:Path):
    require_external(file,directory=False)
    need(hasattr(os,'O_NOFOLLOW') and os.open in os.supports_dir_fd,'confined staging requires POSIX no-follow support')
    dirs=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW
    fd=os.open(file.anchor,dirs)
    try:
        for part in file.parts[1:-1]:
            child=os.open(part,dirs,dir_fd=fd);os.close(fd);fd=child
        f=os.open(file.name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=fd)
        with os.fdopen(f,'rb') as stream:
            info=os.fstat(stream.fileno());need(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and 0<info.st_size<=MAX_TRAIN,'train must be bounded single-link regular file')
            yield stream,info
    finally:os.close(fd)


def observe_train(file:Path,dest:Path,db_path:Path,g2,g3,declared):
    # Disk-backed identity checks only; reuse the curator builder for all edge
    # counting/ranking. Stream exactly the pinned bytes into private scratch.
    con=sqlite3.connect(db_path)
    con.execute('PRAGMA cache_size=-8192');con.execute('PRAGMA temp_store=FILE')
    con.execute('CREATE TABLE docs(s TEXT,r TEXT,d TEXT,l TEXT,f TEXT,declared TEXT,PRIMARY KEY(s,r,d,l)) WITHOUT ROWID')
    con.execute('CREATE INDEX families ON docs(f)');con.execute('CREATE INDEX declared_family ON docs(declared,f)')
    h=hashlib.sha256();nbytes=rows=0;tokens=Counter();usage=defaultdict(Counter)
    try:
        with external_stream(file) as (stream,info),dest.open('xb') as copy:
            need(info.st_size==g2['train_bytes'],'train size differs from receipt')
            while (line:=stream.readline(MAX_LINE+1)):
                rows+=1;nbytes+=len(line)
                need(rows<=MAX_RECORDS and len(line)<=MAX_LINE and line.endswith(b'\n') and nbytes<=g2['train_bytes'],'train limits exceeded or non-LF record')
                doc=strict_json(line)
                need(set(doc)==ROW_FIELDS and doc['split']=='train' and doc['lang'] in ('ru','en'),'non-train or unsupported G2 row schema')
                need(all(type(doc[k]) is str and 0<len(doc[k])<=512 and not any(ord(ch)<32 for ch in doc[k]) for k in ('source_id','revision','doc_id','declared_family_id')) and valid_hash(doc['family_id']) and valid_hash(doc['source_sha256']),'missing/invalid family or source identity')
                runs=doc['token_runs'];words=doc['tokens'];need(type(runs) is list and bool(runs) and all(type(r) is list and bool(r) for r in runs) and type(words) is list and [w for r in runs for w in r]==words and bool(words),'token runs mismatch')
                key=(doc['source_id'],doc['revision'],doc['source_sha256']);usage[key]['records']+=1
                for word in words:
                    need(type(word) is str and 1<=len(word)<=28 and unicodedata.normalize('NFC',word)==word and lang(word) in ('ru','en'),'invalid normalized lexical token')
                    l=lang(word);tokens[l]+=1;usage[key][l]+=1
                try:con.execute('INSERT INTO docs VALUES(?,?,?,?,?,?)',(doc['source_id'],doc['revision'],doc['doc_id'],doc['lang'],doc['family_id'],doc['declared_family_id']))
                except sqlite3.IntegrityError as exc:raise ValueError('duplicate train record identity') from exc
                h.update(line);copy.write(line)
                if rows%2000==0:con.commit()
            copy.flush();after=os.fstat(stream.fileno())
            need((info.st_size,info.st_mtime_ns)==(after.st_size,after.st_mtime_ns),'train changed while reading')
        need(nbytes==g2['train_bytes'] and h.hexdigest()==g2['train_sha256'],'train digest/size mismatch')
        con.commit()
        need(con.execute('SELECT 1 FROM docs GROUP BY declared HAVING COUNT(DISTINCT f)>1 LIMIT 1').fetchone() is None,'declared family split across connected train groups')
        need(con.execute('SELECT 1 FROM docs GROUP BY s,d HAVING COUNT(DISTINCT f)>1 LIMIT 1').fetchone() is None,'scoped document split across connected train groups')
        groups=con.execute('SELECT COUNT(DISTINCT f) FROM docs').fetchone()[0]
        actual={'records':rows,'groups':groups,'lexical_tokens':{'ru':tokens['ru'],'en':tokens['en'],'total':tokens['ru']+tokens['en']}}
        need(actual==declared,'actual train row/family/token counts differ from verified receipt')
        observed=[{'source_id':s,'revision':r,'source_sha256':sha,'records':u['records'],'lexical_tokens':{'ru':u['ru'],'en':u['en'],'total':u['ru']+u['en']}} for (s,r,sha),u in sorted(usage.items())]
        need(observed==g3['actual_train_source_usage'],'actual source/revision/hash/token usage differs from G3 receipt')
        declared_sources=g2.get('sources');need(type(declared_sources) is list and bool(declared_sources),'missing G2 source counters')
        by_revision=defaultdict(Counter)
        for (src,rev,_),u in usage.items():by_revision[src,rev].update(u)
        group_counts={(src,rev):n for src,rev,n in con.execute('SELECT s,r,COUNT(DISTINCT f) FROM docs GROUP BY s,r')}
        seen=set()
        for source in declared_sources:
            need(type(source) is dict and type(source.get('source_id')) is str and type(source.get('revision')) is str,'invalid G2 source counter identity')
            k=(source['source_id'],source['revision']);need(k not in seen,'duplicate G2 source/revision');seen.add(k)
            u=by_revision.get(k,Counter());expected={'records':u['records'],'groups':group_counts.get(k,0),'lexical_tokens':{'ru':u['ru'],'en':u['en'],'total':u['ru']+u['en']}}
            need(source.get('train')==expected,'actual G2 source/revision train counters mismatch')
        need(set(by_revision)<=seen,'train references source absent from G2 receipt')
        return actual
    finally:con.close()


def verified_build(train,g2_path,g2_pin,g3_path,g3_pin,output,pilot_admission_sha256=None):
    parent=require_external(output.parent);need(output.is_absolute() and not output.exists() and not output.is_symlink(),'output must be new external directory')
    g2_raw,g2=read_pinned(g2_path,g2_pin);g3_raw,g3=read_pinned(g3_path,g3_pin)
    declared=validate_chain(g2,g3,g2_raw,pilot_admission_sha256)
    builder_sha=row_for(BUILDER.read_bytes())['sha256']
    with tempfile.TemporaryDirectory(prefix='.t9-starter-',dir=parent) as scratch:
        root=Path(scratch);copy=root/'train.jsonl';g3_copy=root/'g3.json';g3_copy.write_bytes(g3_raw)
        actual=observe_train(train,copy,root/'identity.sqlite',g2,g3,declared)
        derived=root/'derived'
        result=subprocess.run([sys.executable,'-B',str(BUILDER),'--train',str(copy),'--g3-receipt',str(g3_copy),'--g3-sha256',g3_pin,'--out',str(derived)],capture_output=True,check=False)
        need(result.returncode==0,'existing starter builder failed; no output published')
        need(set(p.name for p in derived.iterdir())=={'bigrams.json','starter_trigrams.json','receipt.json'},'unexpected starter builder inventory')
        receipt_raw=safe_read(derived,'receipt.json');receipt=strict_json(receipt_raw);outputs={}
        for name in ('bigrams.json','starter_trigrams.json'):
            b=safe_read(derived,name);outputs[name]=row_for(b)
            need(type(strict_json(b)) is dict and receipt.get('outputs',{}).get(name)==outputs[name],'starter output bytes differ from actual builder receipt')
        need(receipt.get('status')=='research_only' and receipt.get('train_sha256')==g2['train_sha256'] and receipt.get('g3_receipt_sha256')==g3_pin and receipt.get('docs')==actual['records'] and receipt.get('tokens')==actual['lexical_tokens'],'starter builder actual-use receipt mismatch')
        need(row_for(BUILDER.read_bytes())['sha256']==builder_sha and read_pinned(g2_path,g2_pin)[0]==g2_raw and read_pinned(g3_path,g3_pin)[0]==g3_raw,'receipt/builder changed during run')
        # Never parse validation. The separately pinned native G3 receipt binds
        # G2 validation bytes and whole-family split policy; it is not an
        # independent proof of corpus rights or absence of train/val leakage.
        evidence={'schemaVersion':1,'status':STATUS,'mode':g2['mode'],'productionReplacementAllowed':False,'trainingAllowed':False,
                  'legalReleaseAuthority':'NONE','validationReadByWrapper':False,'splitEvidence':'PINNED_G2_G3_RECEIPT_CHAIN_NOT_INDEPENDENT_VALIDATION_REPLAY',
                  'g2ReceiptSha256':g2_pin,'g3ReceiptSha256':g3_pin,'trainSha256':g2['train_sha256'],'trainBytes':g2['train_bytes'],
                  'validationSha256':g2['validation_sha256'],'scopeSha256':g2['scope_sha256'],'manifestSha256':g2['manifest_sha256'],
                  'pilotAdmissionSha256':pilot_admission_sha256,'actualTrainCounts':actual,'builderSha256':builder_sha,'builderReceipt':row_for(receipt_raw),
                  'wrapperSha256':row_for(Path(__file__).read_bytes())['sha256'],'outputs':outputs}
        # Retain exact observed producer receipt alongside the wrapper receipt.
        (derived/'lineage.json').write_text(json.dumps(evidence,sort_keys=True,indent=2)+'\n',encoding='utf-8')
        derived.chmod(0o700)
        for f in derived.iterdir():f.chmod(0o600)
        output.mkdir(mode=0o700)
        try:os.replace(derived,output)
        except BaseException:output.rmdir();raise
    return evidence


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    for key in ('train','g2-receipt','g3-receipt','out'):p.add_argument('--'+key,type=Path,required=True)
    for key in ('g2-sha256','g3-sha256'):p.add_argument('--'+key,required=True)
    p.add_argument('--pilot-admission-sha256')
    a=p.parse_args(argv)
    try:e=verified_build(a.train,a.g2_receipt,a.g2_sha256,a.g3_receipt,a.g3_sha256,a.out,a.pilot_admission_sha256)
    except (ValueError,OSError,sqlite3.Error,subprocess.SubprocessError) as exc:
        print(json.dumps({'status':'BLOCKED','reason':str(exc) if type(exc) is ValueError else type(exc).__name__}),file=sys.stderr);return 1
    print(json.dumps(e,sort_keys=True));return 0

if __name__=='__main__':raise SystemExit(main())
