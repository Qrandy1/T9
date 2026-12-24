"""One exact Common Voice RU text blob: local source expansion diagnostic only.
No network, no model training, no production N-gram generation or example text
in emitted metrics. Compare with all admitted Tatoeba rows (including val and
quota-excluded) by normalized token identity; not a full mixed-source near-dedup.
"""
from collections import Counter
from pathlib import Path
import hashlib,json,sys

SOURCE_COMMIT='913cb7a6eedc177d07eeef9b3ea3191072d5baaf'
SOURCE_BLOB='1c91cd5386c6c4d733a83f988f68ec7169d8a52e'
SOURCE_SIZE=5251568
PILOT_RECEIPT='822472c06afa725d200466a686656fca07f24106113fbaf047b7827b2f05a789'
RU_GAP=125356

def digest(data): return hashlib.sha256(data).hexdigest()

def run(raw_path,pilot,srcdir):
    sys.path.insert(0,str(srcdir))
    import intake as g1
    import process as g2
    import tatoeba_pilot as p
    pilot=g1.absolute(pilot); raw_path=g1.absolute(raw_path)
    with g1.safe_input(raw_path) as f:
        raw=f.read(SOURCE_SIZE+1)
    if len(raw)!=SOURCE_SIZE or hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()!=SOURCE_BLOB:
        raise ValueError('approved exact source blob mismatch')
    receipt_bytes=g1.safe_read(pilot/'tatoeba_pilot_receipt.json')
    if digest(receipt_bytes)!=PILOT_RECEIPT:raise ValueError('unexpected Tatoeba pilot receipt')
    rec=g1.json_value(receipt_bytes,'Tatoeba receipt')
    if rec['mode']!='real-tatoeba-pilot' or rec['state']!='complete':raise ValueError('unexpected Tatoeba pilot mode')
    intake_path=pilot/'g1/intake.jsonl'; info=rec['outputs']['g1/intake.jsonl']
    if g1.file_digest(intake_path,g1.MAX_DECODED)!=(info['bytes'],info['sha256']):raise ValueError('Tatoeba intake hash mismatch')
    dev=p.dev_cases();blocked=set(p.dev_blocklist(dev));exact_dev=p.dev_exact_hashes(dev)
    existing_ids=set();existing_forms=set();tat_rows=0
    def token_key(ts):return digest(g2.jbytes(ts))
    with g1.safe_input(intake_path) as f:
        for line in f:
            row=g1.json_value(line,'Tatoeba row')
            tokens,_,reason,_=g2.normalize(row['text'],row['lang'])
            if reason:raise ValueError('Tatoeba eligible row no longer normalizes')
            tat_rows+=1;existing_ids.add(token_key(tokens));existing_forms.update(w for w in tokens if g2.token_language(w)=='ru')
    accepted={};rejected=Counter();forms=set();rows=0;tokens_total=0
    # Input is bounded by the pinned file size above; decode strictly, never print row text.
    for line in raw.decode('utf-8',errors='strict').splitlines():
        rows+=1
        if not line.strip():rejected['blank']+=1;continue
        if p.QUOTE.search(line) or p.PRIVATE.search(line):rejected['potential_quote_or_personal_text']+=1;continue
        tokens,_,reason,_=g2.normalize(line,'ru',blocked)
        if reason:rejected[reason]+=1;continue
        counts=g2.lexical_counts(tokens)
        if counts['en'] or not counts['ru']:rejected['mixed_or_non_ru']+=1;continue
        key=token_key(tokens)
        if key in exact_dev:rejected['known_dev_exact']+=1;continue
        if key in existing_ids:rejected['exact_tatoeba_duplicate']+=1;continue
        if key in accepted:rejected['exact_common_voice_duplicate']+=1;continue
        accepted[key]=(len(tokens),tuple(tokens));tokens_total+=len(tokens);forms.update(tokens)
    # Stable 25% split by exact-normalized sentence hash; purely diagnostic.
    # No actual mixed-corpus training/NG counts yet, because full global family/
    # near dedup must precede downstream production-quality derivation.
    ordered=sorted(accepted,key=lambda k:digest(('cv-ru-split-v1:'+k).encode()))
    val_n=len(ordered)//4;val=ordered[:val_n];train=ordered[val_n:]
    selected=[];selected_count=0;excluded=0
    for k in train:
        n=accepted[k][0]
        if selected_count+n>RU_GAP: excluded+=1;continue
        selected.append(k);selected_count+=n
    report={'schema_version':1,'mode':'real-common-voice-ru-source-diagnostic','source_commit':SOURCE_COMMIT,
            'source_blob_sha1':SOURCE_BLOB,'source_bytes':len(raw),'source_sha256':digest(raw),
            'tatoeba_receipt_sha256':PILOT_RECEIPT,'tatoeba_admitted_rows_compared':tat_rows,
            'input_rows':rows,'unique_eligible_ru_rows':len(accepted),'unique_eligible_ru_tokens':tokens_total,
            'eligible_unique_ru_forms':len(forms),'forms_not_in_tatoeba_eligible':len(forms-existing_forms),
            'rejected':dict(sorted(rejected.items())),
            'diagnostic_split':{'train_candidate_rows':len(train),'train_candidate_ru_tokens':sum(accepted[k][0] for k in train),
                'validation_rows':len(val),'validation_ru_tokens':sum(accepted[k][0] for k in val),
                'hypothetical_fill_target_ru_tokens':RU_GAP,'selected_whole_train_rows':len(selected),
                'selected_whole_train_tokens':selected_count,'remaining_gap':RU_GAP-selected_count,
                'quota_excluded_rows':excluded,'exact_key_cross_split_overlap':len(set(train)&set(val))},
            'known_dev_exact_and_5gram_filter':True,'exact_cross_corpus_normalized_dedup':True,
            'full_cross_corpus_near_family_dedup':False,'integrated_ngrams_built':False,'training_allowed':False,
            'distribution_allowed':False,'production_replacement_allowed':False,
            'privacy_or_rights_certified':False}
    if rows!=len(accepted)+sum(rejected.values()):raise RuntimeError('row accounting mismatch')
    if len(set(train)&set(val)) or selected_count>RU_GAP:raise RuntimeError('diagnostic split/cap mismatch')
    if g1.file_digest(intake_path,g1.MAX_DECODED)!=(info['bytes'],info['sha256']):raise ValueError('Tatoeba intake changed')
    return report

if __name__=='__main__':
    try:
        result=run(Path(sys.argv[1]),Path(sys.argv[2]),Path(sys.argv[3]))
        payload=(json.dumps(result,sort_keys=True,ensure_ascii=False,separators=(',',':'))+'\n').encode()
        with Path(sys.argv[4]).open('xb') as f:f.write(payload)
        print(json.dumps(result,ensure_ascii=False,indent=2));print('RECEIPT_SHA256',digest(payload))
    except (ValueError,OSError,RuntimeError,UnicodeError) as exc:
        print('Common Voice diagnostic failed:',type(exc).__name__,file=sys.stderr);raise SystemExit(1)
