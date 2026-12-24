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
from build_starter_ngrams_pilot import lang, LIMITS, MIN_FAMILIES, MAX_SUCCESSORS, build_verified_train
import mixed_g2_lexical_contract as mixed

BUILDER=Path(__file__).with_name('build_starter_ngrams_pilot.py')
MAX_RECEIPT=200_000_000
MAX_LINE=1_048_576
MAX_TRAIN=16*1024**3
MAX_RECORDS=10_000_000
PILOT_MODES={'real-tatoeba-pilot','real-tatoeba-common-voice-diagnostic','real-unpc-large-pilot','synthetic-unpc-large-pilot'}
ROW_FIELDS={'source_id','revision','doc_id','declared_family_id','family_id','lang','source_sha256','tokens','token_runs','split'}
POLICY_SPLIT='global_family_and_scoped_doc_identity_union_sha_ranked_whole_group'
HASH_FIELDS=('train_sha256','validation_sha256','intake_sha256','intake_receipt_sha256','manifest_sha256','scope_sha256')
STATUS='RESEARCH_ONLY_NO_GO_STARTER_JSON'
MIXED_SPLIT_EVIDENCE='PINNED_MIXED_G2_ADMISSION_CHAIN_TRAIN_ONLY_NO_G3'
STARTER_POLICY={'minIndependentFamilies':MIN_FAMILIES,'maxSuccessors':MAX_SUCCESSORS,'limits':{str(k):v for k,v in LIMITS.items()},'rank':'family_support_desc_count_desc_lexical_asc','validationRead':False,'qualityAcceptance':False}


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


def observe_train(file:Path,dest:Path,db_path:Path,g2,g3,declared,*,mixed_sources=None,reconciliation=None):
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
                if mixed_sources is not None:
                    need(mixed.canonical(doc)==line and mixed.valid_id(doc['source_id']) and mixed.valid_revision(doc['revision']) and all(mixed.valid_id(doc[k]) for k in ('doc_id','declared_family_id','family_id')) and mixed.valid_hash(doc['source_sha256']),'noncanonical or invalid mixed train family/source/revision identity')
                    src=mixed_sources.get((doc['source_id'],doc['revision']))
                    need(src is not None and doc['source_sha256'] in src['artifact_sha256'],'mixed train source revision or artifact SHA not admitted')
                else:
                    need(all(type(doc[k]) is str and 0<len(doc[k])<=512 and not any(ord(ch)<32 for ch in doc[k]) for k in ('source_id','revision','doc_id','declared_family_id')) and valid_hash(doc['family_id']) and valid_hash(doc['source_sha256']),'missing/invalid family or source identity')
                runs=doc['token_runs'];words=doc['tokens'];need(type(runs) is list and bool(runs) and all(type(r) is list and bool(r) for r in runs) and type(words) is list and [w for r in runs for w in r]==words and bool(words),'token runs mismatch')
                key=(doc['source_id'],doc['revision'],doc['source_sha256']);usage[key]['records']+=1
                for word in words:
                    need(type(word) is str and 1<=len(word)<=28 and unicodedata.normalize('NFC',word)==word and lang(word) in ('ru','en') and (mixed_sources is None or 'ё' not in word),'invalid normalized lexical token')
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
        if mixed_sources is None:need(observed==g3['actual_train_source_usage'],'actual source/revision/hash/token usage differs from G3 receipt')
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
        if reconciliation is not None:
            reconciliation.update({'globalTrainFamilies':groups,'sumPerSourceTrainFamilies':sum(group_counts.values()),
              'perSourceTrain':[{'source_id':src['source_id'],'revision':src['revision'],'source_family':src['source_family'],'artifact_sha256':src['artifact_sha256'],'admission_receipt_sha256':src['admission_receipt_sha256'],'license_evidence_sha256':src['license_evidence_sha256'],'train':src['train']} for src in declared_sources], 'actualArtifactUsage':observed})
        return actual
    finally:con.close()


def prepare_train_contract(g2_path,g2_pin,g3_path=None,g3_pin=None,pilot_admission_sha256=None,*,mixed_evidence_dir=None,mixed_admission_sha256=None,mixed_scope_sha256=None):
    g2_raw,g2=read_pinned(g2_path,g2_pin)
    if g2.get('mode')==mixed.MODE:
        need(g3_path is None and g3_pin is None and pilot_admission_sha256 is None,'direct mixed G2 does not require or accept a native G3/pilot receipt')
        need(mixed_evidence_dir is not None,'direct mixed G2 requires actual mixed admission evidence directory')
        sources=mixed.validate_receipt(g2,g2_raw,max_train=MAX_TRAIN)
        chain=mixed.verify_mixed_evidence(g2,sources,mixed_evidence_dir,mixed_admission_sha256,mixed_scope_sha256)
        return {'g2':g2,'g2_raw':g2_raw,'g3':None,'g3_raw':None,'declared':g2['counts']['train'],'mixed_sources':sources,'mixed_chain':chain}
    need(mixed_evidence_dir is None and mixed_admission_sha256 is None and mixed_scope_sha256 is None,'native G2/G3 route cannot consume mixed reserve evidence')
    need(g3_path is not None and g3_pin is not None,'native G2 route requires actual G3 receipt and pin')
    g3_raw,g3=read_pinned(g3_path,g3_pin)
    declared=validate_chain(g2,g3,g2_raw,pilot_admission_sha256)
    return {'g2':g2,'g2_raw':g2_raw,'g3':g3,'g3_raw':g3_raw,'declared':declared,'mixed_sources':None,'mixed_chain':None}


def recheck_contract(contract,g2_path,g2_pin,g3_path,g3_pin,mixed_evidence_dir,mixed_admission_sha256,mixed_scope_sha256):
    need(read_pinned(g2_path,g2_pin)[0]==contract['g2_raw'],'G2 receipt changed during derivative run')
    if contract['mixed_chain'] is not None:
        need(mixed.verify_mixed_evidence(contract['g2'],contract['mixed_sources'],mixed_evidence_dir,mixed_admission_sha256,mixed_scope_sha256)==contract['mixed_chain'],'mixed evidence changed during derivative run')
    else:need(read_pinned(g3_path,g3_pin)[0]==contract['g3_raw'],'G3 receipt changed during derivative run')
    return True


def verified_build(train,g2_path,g2_pin,g3_path,g3_pin,output,pilot_admission_sha256=None,*,mixed_evidence_dir=None,mixed_admission_sha256=None,mixed_scope_sha256=None,mixed_review=None,mixed_review_sha256=None):
    parent=require_external(output.parent);need(output.is_absolute() and not output.exists() and not output.is_symlink(),'output must be new external directory')
    contract=prepare_train_contract(g2_path,g2_pin,g3_path,g3_pin,pilot_admission_sha256,mixed_evidence_dir=mixed_evidence_dir,mixed_admission_sha256=mixed_admission_sha256,mixed_scope_sha256=mixed_scope_sha256)
    g2,g3,declared=contract['g2'],contract['g3'],contract['declared'];direct=contract['mixed_chain'] is not None
    if direct:
        need(mixed_review is not None and mixed_review_sha256 is not None,'direct mixed G2 requires separate local derivative review')
        review_raw,review=read_pinned(mixed_review,mixed_review_sha256)
        kind=mixed.verify_derivative_review(review,g2,g2_pin,contract['mixed_chain'],purpose='private-mixed-g2-starter-diagnostic',policy=STARTER_POLICY)
    else:need(mixed_review is None and mixed_review_sha256 is None,'native G3 route cannot consume mixed derivative review')
    builder_sha=row_for(BUILDER.read_bytes())['sha256']
    def recheck():
        recheck_contract(contract,g2_path,g2_pin,g3_path,g3_pin,mixed_evidence_dir,mixed_admission_sha256,mixed_scope_sha256)
        if direct:need(read_pinned(mixed_review,mixed_review_sha256)[0]==review_raw,'mixed derivative review changed during build')
        need(row_for(BUILDER.read_bytes())['sha256']==builder_sha,'starter builder changed during build')
        return True
    with tempfile.TemporaryDirectory(prefix='.t9-starter-',dir=parent) as scratch:
        root=Path(scratch);copy=root/'train.jsonl';reconciliation={} if direct else None
        actual=observe_train(train,copy,root/'identity.sqlite',g2,g3,declared,mixed_sources=contract['mixed_sources'],reconciliation=reconciliation)
        derived=root/'derived'
        if direct:
            # Reuse the exact historical ranking implementation, but bind actual
            # mixed G2 + independent local review instead of inventing a G3.
            upstream={'g2_receipt_sha256':g2_pin,'g2_admission_receipt_sha256':mixed_admission_sha256,'mixed_review_sha256':mixed_review_sha256,'g3_required':False}
            build_verified_train(copy,derived,g2['train_sha256'],declared,upstream,recheck)
        else:
            g3_copy=root/'g3.json';g3_copy.write_bytes(contract['g3_raw'])
            result=subprocess.run([sys.executable,'-B',str(BUILDER),'--train',str(copy),'--g3-receipt',str(g3_copy),'--g3-sha256',g3_pin,'--out',str(derived)],capture_output=True,check=False)
            need(result.returncode==0,'existing starter builder failed; no output published')
            upstream={'g3_receipt_sha256':g3_pin}
        need(set(p.name for p in derived.iterdir())=={'bigrams.json','starter_trigrams.json','receipt.json'},'unexpected starter builder inventory')
        receipt_raw=safe_read(derived,'receipt.json');receipt=strict_json(receipt_raw);outputs={}
        for name in ('bigrams.json','starter_trigrams.json'):
            b=safe_read(derived,name);outputs[name]=row_for(b)
            need(type(strict_json(b)) is dict and receipt.get('outputs',{}).get(name)==outputs[name],'starter output bytes differ from actual builder receipt')
        need(receipt.get('status')=='research_only' and receipt.get('train_sha256')==g2['train_sha256'] and all(receipt.get(k)==v for k,v in upstream.items()) and receipt.get('docs')==actual['records'] and receipt.get('tokens')==actual['lexical_tokens'],'starter builder actual-use receipt mismatch')
        if direct:need('g3_receipt_sha256' not in receipt,'unexpected G3 identity in direct mixed producer receipt')
        recheck()
        evidence={'schemaVersion':1,'status':STATUS,'mode':g2['mode'],'productionReplacementAllowed':False,'trainingAllowed':False,
                  'legalReleaseAuthority':'NONE','validationReadByWrapper':False,'splitEvidence':MIXED_SPLIT_EVIDENCE if direct else 'PINNED_G2_G3_RECEIPT_CHAIN_NOT_INDEPENDENT_VALIDATION_REPLAY',
                  'g2ReceiptSha256':g2_pin,'trainSha256':g2['train_sha256'],'trainBytes':g2['train_bytes'],
                  'validationSha256':g2['validation_sha256'],'scopeSha256':g2['scope_sha256'],'manifestSha256':g2['manifest_sha256'],
                  'actualTrainCounts':actual,'builderSha256':builder_sha,'builderReceipt':row_for(receipt_raw),
                  'wrapperSha256':row_for(Path(__file__).read_bytes())['sha256'],'outputs':outputs}
        if direct:
            evidence.update(g3Required=False,g2AdmissionReceiptSha256=mixed_admission_sha256,mixedReviewSha256=mixed_review_sha256,admissionKind=kind,mixedChain=contract['mixed_chain'],familyReconciliation=reconciliation,mixedContractCodeSha256=row_for(Path(mixed.__file__).read_bytes())['sha256'])
        else:evidence.update(g3ReceiptSha256=g3_pin,pilotAdmissionSha256=pilot_admission_sha256)
        (derived/'lineage.json').write_text(json.dumps(evidence,sort_keys=True,indent=2)+'\n',encoding='utf-8')
        derived.chmod(0o700)
        for f in derived.iterdir():f.chmod(0o600)
        output.mkdir(mode=0o700)
        try:os.replace(derived,output)
        except BaseException:output.rmdir();raise
    return evidence

def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    for key in ('train','g2-receipt','out'):p.add_argument('--'+key,type=Path,required=True)
    p.add_argument('--g2-sha256',required=True)
    for key in ('g3-receipt','mixed-evidence-dir','mixed-review'):p.add_argument('--'+key,type=Path)
    for key in ('g3-sha256','pilot-admission-sha256','mixed-admission-sha256','mixed-scope-sha256','mixed-review-sha256'):p.add_argument('--'+key)
    a=p.parse_args(argv)
    try:e=verified_build(a.train,a.g2_receipt,a.g2_sha256,a.g3_receipt,a.g3_sha256,a.out,a.pilot_admission_sha256,mixed_evidence_dir=a.mixed_evidence_dir,mixed_admission_sha256=a.mixed_admission_sha256,mixed_scope_sha256=a.mixed_scope_sha256,mixed_review=a.mixed_review,mixed_review_sha256=a.mixed_review_sha256)
    except (ValueError,OSError,sqlite3.Error,subprocess.SubprocessError) as exc:
        print(json.dumps({'status':'BLOCKED','reason':str(exc) if type(exc) is ValueError else type(exc).__name__}),file=sys.stderr);return 1
    print(json.dumps(e,sort_keys=True));return 0

if __name__=='__main__':raise SystemExit(main())
