#!/usr/bin/env python3
"""Deterministic, local-only alternative for the disputed lexical overlays.

Inputs are separately reviewed, hash-pinned *new* base dictionaries and externally
produced lexical count additions / explicitly labelled slang records. The builder
never infers slang/modern labels from frequency, reads old overlay files, adds
DEV words, downloads a corpus or changes a trainer. It cannot grant release rights.
"""
from __future__ import annotations
import argparse, gzip, hashlib, io, json, os, re, sys, tempfile, unicodedata
from pathlib import Path

sys.dont_write_bytecode = True
from prepare_release_rehearsal import exact_tree, sha
from stage_firefox_resources import require_external, safe_read, strict_json

SCOPE = 'LOCAL_RESEARCH_NO_GO'
RECEIPT_SCOPE = {'SYNTHETIC_TEST_ONLY', 'OPERATOR_REVIEWED_LOCAL_TEST_ONLY'}
FORMAT = 'clean-lexical-json-v1'
MAX_RAW = 200_000_000
HEX = re.compile(r'[a-f0-9]{64}')
WORD = {'ru': re.compile(r'[а-яё]+(?:-[а-яё]+)*\Z'), 'en': re.compile(r"[a-z]+(?:[-'][a-z]+)*\Z")}
DESC = {'path','bytes','sha256','role','lang','receipt'}
RECEIPT_DESC = {'path','bytes','sha256'}
ROLE = {'verified-new-base-dictionary','independent-augmentation-counts','explicit-slang-labels'}


def require_hash(value):
    if not isinstance(value,str) or not HEX.fullmatch(value): raise ValueError('exact lowercase SHA-256 required')
    return value


def valid_file_size(value):
    return type(value) is int and 0 < value <= MAX_RAW


def approved_descriptor(row):
    if not isinstance(row,dict) or set(row)!=DESC or not isinstance(row['role'],str) or row['role'] not in ROLE or not isinstance(row['lang'],str) or row['lang'] not in WORD:
        raise ValueError('invalid lexical artifact descriptor')
    require_hash(row['sha256'])
    if not valid_file_size(row['bytes']): raise ValueError('invalid lexical artifact size')
    allowed = rf"bases/{row['lang']}_dict\.txt\.gz" if row['role']=='verified-new-base-dictionary' else r'sources/[a-zA-Z0-9_-]+\.jsonl'
    if not isinstance(row['path'],str) or not re.fullmatch(allowed,row['path']): raise ValueError('unexpected lexical input path')
    rc=row['receipt']
    if not isinstance(rc,dict) or set(rc)!=RECEIPT_DESC or not isinstance(rc['path'],str) or not re.fullmatch(r'receipts/[a-zA-Z0-9_-]+\.json',rc['path']) or not valid_file_size(rc['bytes']):
        raise ValueError('invalid independently reviewed source receipt')
    require_hash(rc['sha256'])
    return row


def verified_bytes(root,row,limit=MAX_RAW):
    raw=safe_read(root,row['path'],limit)
    if len(raw)!=row['bytes'] or sha(raw)!=row['sha256']: raise ValueError('lexical artifact or source receipt mismatch')
    return raw


def normalize_word(word, lang):
    if not isinstance(word,str) or word!=word.lower() or word!=unicodedata.normalize('NFC',word) or len(word)>32 or not WORD[lang].fullmatch(word):
        raise ValueError('invalid normalized lexical word')
    return word


def verify_source_receipt(root,row):
    rc=row['receipt']; raw=verified_bytes(root,rc,1_000_000); obj=strict_json(raw)
    if set(obj)!={'schemaVersion','scope','source','artifact'} or type(obj['schemaVersion']) is not int or obj['schemaVersion']!=1 or not isinstance(obj['scope'],str) or obj['scope'] not in RECEIPT_SCOPE:
        raise ValueError('unexpected source receipt scope/schema')
    expected={k:v for k,v in row.items() if k!='receipt'}
    if obj['artifact']!=expected: raise ValueError('producer receipt does not bind actual lexical artifact')
    src=obj['source']
    if not isinstance(src,dict) or set(src)!={'name','revision','license','reviewEvidence'} or any(not isinstance(v,str) or not v.strip() for v in src.values()):
        raise ValueError('missing source revision, declared license or review evidence')
    if obj['scope']=='OPERATOR_REVIEWED_LOCAL_TEST_ONLY' and any(re.search(r'\bTODO\b|\[PENDING|PLACEHOLDER',v,re.I) for v in src.values()):
        raise ValueError('placeholder source review is not sufficient')
    return {'receiptSha256':rc['sha256'],'scope':obj['scope'],'source':src}


def base_words(raw,lang):
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as z:
        b=z.read(MAX_RAW+1)
    if len(b)>MAX_RAW: raise ValueError('base dictionary exceeds decompression limit')
    result=set()
    for line in b.decode('utf-8','strict').splitlines():
        word,sep,freq=line.rpartition(' ')
        normalize_word(word,lang)
        if not sep or not freq.isascii() or not freq.isdecimal() or int(freq)<1 or word in result:
            raise ValueError('invalid or duplicate base dictionary row')
        result.add(word)
    if not result: raise ValueError('empty verified base dictionary')
    return result


def lexical_rows(raw,row):
    lang=row['lang'];role=row['role']
    for line in raw.splitlines():
        value=strict_json(line)
        if role=='independent-augmentation-counts':
            if set(value)!={'word','count'} or type(value['count']) is not int or not 1<=value['count']<=2**31-1:
                raise ValueError('augmentation requires independently measured positive integer count')
            yield normalize_word(value['word'],lang),value['count']
        else:
            if set(value)!={'word','register'} or value['register']!='slang':
                raise ValueError('explicit slang register label required; no frequency inference')
            yield normalize_word(value['word'],lang),True


def build(input_dir, manifest_sha256, output):
    root=require_external(input_dir); parent=require_external(output.parent)
    if not output.is_absolute() or output.exists() or output.is_symlink(): raise ValueError('new external output only')
    require_hash(manifest_sha256); raw=safe_read(root,'manifest.json',1_000_000)
    if sha(raw)!=manifest_sha256: raise ValueError('reviewed lexical manifest digest mismatch')
    m=strict_json(raw)
    if set(m)!={'schemaVersion','scope','algorithm','baseDictionaries','independentSources'} or type(m['schemaVersion']) is not int or m['schemaVersion']!=1 or m['scope']!=SCOPE or m['algorithm']!=FORMAT:
        raise ValueError('unexpected local lexical build schema/scope')
    if not isinstance(m['baseDictionaries'],list) or not isinstance(m['independentSources'],list): raise ValueError('invalid lexical lists')
    bases=[approved_descriptor(x) for x in m['baseDictionaries']]; sources=[approved_descriptor(x) for x in m['independentSources']]
    if len(bases)!=2 or {x['lang'] for x in bases}!={'ru','en'} or any(x['role']!='verified-new-base-dictionary' for x in bases) or any(x['role']=='verified-new-base-dictionary' for x in sources):
        raise ValueError('exact two verified new base dictionaries required')
    rows=bases+sources
    paths=['manifest.json']+[p for row in rows for p in (row['path'],row['receipt']['path'])]
    if len(set(paths))!=len(paths): raise ValueError('duplicate lexical artifact or receipt path')
    exact_tree(root,set(paths)); receipts={row['path']:verify_source_receipt(root,row) for row in rows}
    base={row['lang']:base_words(verified_bytes(root,row),row['lang']) for row in bases}
    modern={'ru':{},'en':{}};slang={'ru':set(),'en':set()};records={}
    for row in sorted(rows,key=lambda x:x['path']):
        item={'role':row['role'],'lang':row['lang'],'bytes':row['bytes'],'sha256':row['sha256'],**receipts[row['path']]}
        if row['role']=='verified-new-base-dictionary': item['wordCount']=len(base[row['lang']]);records[row['path']]=item;continue
        seen={}; skipped=0; raw_count=0; lang=row['lang']
        for word,val in lexical_rows(verified_bytes(root,row),row):
            raw_count+=1
            if word in seen and seen[word]!=val: raise ValueError('conflicting duplicate lexical evidence')
            seen[word]=val
        for word,val in seen.items():
            if row['role']=='independent-augmentation-counts':
                # Preserve all verified base dictionary frequencies exactly.
                # Independently supplied genuinely missing forms are appended
                # with their exact measured counts; no frequency tuning.
                if word in base[lang]: skipped+=1; continue
                if word in modern[lang] and modern[lang][word]!=val: raise ValueError('conflicting independent augmentation count')
                modern[lang][word]=val
            else: slang[lang].add(word)
        item.update({'inputRows':raw_count,'distinctRows':len(seen),'alreadyInBaseSkipped':skipped}); records[row['path']]=item
    # Explicit labels are protection-only, never an augmentation membership
    # source. This removes only would-be additions, not verified base words.
    # Match the runtime's RU е/ё protection equivalence conservatively.
    protected_from_modern={}
    for l in ('ru','en'):
        folded={w.replace('ё','е') if l=='ru' else w for w in slang[l]}
        overlap=[w for w in modern[l] if (w.replace('ё','е') if l=='ru' else w) in folded]
        for w in overlap:del modern[l][w]
        protected_from_modern[l]=len(overlap)
    objects={'data/modern_dict.json':{k:v for k,v in modern.items() if v},'data/slang_dict.json':{k:sorted(v) for k,v in slang.items() if v}}
    outputs={k:(json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n').encode() for k,v in objects.items()}
    report={'schemaVersion':1,'producer':FORMAT,'status':'RESEARCH_ONLY_NO_GO_LEXICAL_JSON','legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'manifestSha256':manifest_sha256,
            'producerSha256':sha(Path(__file__).read_bytes()),'inputs':records,'outputs':{Path(k).name:{'bytes':len(v),'sha256':sha(v)} for k,v in outputs.items()},
            'counts':{'modern':{k:len(v) for k,v in modern.items()},'slang':{k:len(v) for k,v in slang.items()},'protectedFromModern':protected_from_modern},'legacyOverlayRead':False,'qualityAcceptance':False}
    with tempfile.TemporaryDirectory(prefix='.t9-lexical-',dir=parent) as tmp:
        complete=Path(tmp)/'complete';complete.mkdir(mode=0o700);(complete/'data').mkdir(mode=0o700)
        for k,v in outputs.items(): (complete/k).write_bytes(v)
        (complete/'RECEIPT.json').write_text(json.dumps(report,indent=2,sort_keys=True)+'\n')
        output.mkdir(mode=0o700)
        try: os.replace(complete,output)
        except BaseException: output.rmdir();raise
    return report


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--input-dir',type=Path,required=True);p.add_argument('--manifest-sha256',required=True);p.add_argument('--output',type=Path,required=True)
    a=p.parse_args()
    try: r=build(a.input_dir,a.manifest_sha256,a.output);print(json.dumps({k:r[k] for k in ('status','outputs','counts')},sort_keys=True))
    except (ValueError,OSError,UnicodeError,EOFError) as e:
        # Do not echo source words, raw input line or private path.
        print('Lexical preflight failed; no replacement output published.',file=sys.stderr);sys.exit(1)
if __name__=='__main__':main()
