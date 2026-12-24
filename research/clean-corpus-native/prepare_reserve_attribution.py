"""Private attribution selection from the exact reserve G2 and original Tatoeba snapshot."""
import argparse, bz2, collections, hashlib, json, re, zipfile
from pathlib import Path
G2_ZIP="bcbc922243b564a4610e3da1adaaaca3007036df257aeab3ea003c9cedb6733b"
SOURCE_ZIP="98ffae87a19c1a62961060a8717fd0799bd5509a2a81d91b2b9469922c9ce4b7"
G2_RECEIPT="e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a"
SPLITS={"train":"506e555ef671ef33436aa68cb8a9bf33ffb13f7d523b45dd036835c1ff19a042","validation":"df19c43c1569820026397d6f238683effc3d32e00c0461bd825bc708b6d84b8b"}
REV="cabf192be43f7c4407a6b88280a85a9e95cfb86e6001e2201596e8c3aa1eee8d"
SRC="tatoeba-2026-12-19-attributed-originals-ru-en"
DETAIL={"ru":"1965eea010b026a1e43664ca85624559a892fea726276242a02e0ddb902103cd","en":"78882e1309849bc7e58f3a5e3528588a64d51eb868f670a0ad04e11cf4b4fc62"}
def check(v,msg):
    if not v:raise ValueError(msg)
def sha(f):
    with open(f,'rb') as s:return hashlib.file_digest(s,'sha256').hexdigest()
def js(obj):return (json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n').encode()
def rows(z,n,ncols):
    with bz2.BZ2File(z.open(n)) as f:
        for line in f:
            a=line.decode('utf-8').rstrip('\r\n').split('\t')
            check(len(a)==ncols,'unexpected source row shape')
            yield a
def main():
    p=argparse.ArgumentParser();p.add_argument('--g2',type=Path,required=True);p.add_argument('--snapshot',type=Path,required=True);p.add_argument('--out',type=Path,required=True);a=p.parse_args()
    check(not a.out.exists(),'output exists')
    check(sha(a.g2)==G2_ZIP and sha(a.snapshot)==SOURCE_ZIP,'unexpected exact archive')
    selected={};counts=collections.Counter();authors=collections.defaultdict(set)
    with zipfile.ZipFile(a.g2) as z:
        check(hashlib.sha256(z.read('mixed_g2_output/process_receipt.json')).hexdigest()==G2_RECEIPT,'G2 receipt mismatch')
        for split,pin in SPLITS.items():
            h=hashlib.sha256()
            with z.open(f'mixed_g2_output/{split}.jsonl') as f:
                for line in f:
                    h.update(line);r=json.loads(line)
                    if r['source_id']!=SRC:continue
                    lang=r['lang'];sid=r['doc_id']
                    check(lang in DETAIL and r['revision']==REV and r['source_sha256']==DETAIL[lang] and r['split']==split,'source binding mismatch')
                    check(sid.isascii() and sid.isdigit() and r['declared_family_id']=='tatoeba:'+sid,'attribution identity mismatch')
                    check(sid not in selected,'duplicate sentence ID')
                    selected[sid]=(lang,split);counts[(lang,split)]+=1
            check(h.hexdigest()==pin,'G2 split bytes differ')
    credits={}
    with zipfile.ZipFile(a.snapshot) as z:
        for lang,src_lang in [('ru','rus'),('en','eng')]:
            ids={k for k,v in selected.items() if v[0]==lang}
            prefix=f'raw/{src_lang}_sentences_'
            originals={sid for sid,base in rows(z,prefix+'base.tsv.bz2',2) if sid in ids and base=='0'}
            check(originals==ids,'attributed input not original')
            check(not any(sid in ids for sid,_,_,_ in rows(z,prefix+'CC0.tsv.bz2',4)),'attributed input overlaps CC0')
            with z.open(prefix+'detailed.tsv.bz2') as f:
                check(hashlib.file_digest(f,'sha256').hexdigest()==DETAIL[lang],'detailed artifact hash mismatch')
            for sid,language,_,author,created,modified in rows(z,prefix+'detailed.tsv.bz2',6):
                if sid not in ids:continue
                check(language==src_lang and sid not in credits,'wrong language or duplicate source ID')
                check(author and author!='\\N' and len(author)<=128 and not re.search(r'@|https?://|[\x00-\x1f]',author),'unsuitable attribution')
                split=selected[sid][1];authors[(lang,split)].add(author)
                credits[sid]={'sentence_id':sid,'author':author,'license':'CC BY 2.0 FR','source_url':'https://tatoeba.org/en/sentences/show/'+sid,'last_modified':modified,'lang':lang,'split':split}
    check(set(credits)==set(selected),'missing source attribution')
    a.out.mkdir(mode=0o700,parents=True)
    records=a.out/'attribution.jsonl'
    with records.open('xb') as f:
        for sid in sorted(credits,key=int):f.write(js(credits[sid]))
    result={'status':'private_attribution_retention_only','source_id':SRC,'revision':REV,'g2_receipt_sha256':G2_RECEIPT,'g2_zip_sha256':G2_ZIP,'source_snapshot_sha256':SOURCE_ZIP,'g2_split_sha256':SPLITS,'records':len(credits),'distinct_contributors':len({v['author'] for v in credits.values()}),'by_lang_split':{f'{lang}_{split}':{'records':counts[(lang,split)],'contributors':len(authors[(lang,split)])} for lang in ['ru','en'] for split in SPLITS},'attribution_bytes':records.stat().st_size,'attribution_sha256':sha(records),'publication_authorized':False,'raw_sentences_in_output':False}
    (a.out/'attribution_receipt.json').write_bytes(js(result));print(js(result).decode(),end='')
if __name__=='__main__':main()
