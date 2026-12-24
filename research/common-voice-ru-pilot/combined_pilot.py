"""Private combined Tatoeba+Common Voice text Q1/Q2 diagnostic.
Only the two explicitly approved inputs, exact captured byte identities, one
whole-family global split and 250k cap per language. Reuses native G2/G3 and
keeps outputs entirely private. No publication, no models, no legacy fallback.
"""
from pathlib import Path
import hashlib,sys,json,os
from collections import Counter

CV_COMMIT='913cb7a6eedc177d07eeef9b3ea3191072d5baaf'
CV_BLOB='1c91cd5386c6c4d733a83f988f68ec7169d8a52e'
CV_SHA='e0869a008310c452f63fd02e4d52f8abc58df2de73e558c486719161e3ad1b87'
CV_SIZE=5251568
CV_SCOPE='e65258e3f0a4b0da82bb1cd5cd835f4bb61d63ea9020432d18972fb84b7cf770'
TATOEBA_RECEIPT='822472c06afa725d200466a686656fca07f24106113fbaf047b7827b2f05a789'
TATOEBA_AUTH='b97a438d176dd1fcbcba2c5d3aa547feae2815873bcd25f3c0982f8247aa2676'
SOURCE='common-voice-ru-sentence-collector'; MODE='real-tatoeba-common-voice-diagnostic'; CAP=250000

def dig(data):return hashlib.sha256(data).hexdigest()

def run(cvdir,tatroot,modules,out):
    sys.path.insert(0,str(modules))
    import intake as i, process as g2, ngrams as g3, tatoeba_pilot as p
    cvdir,tatroot,out=map(p.private_path,(cvdir,tatroot,out))
    i.check(not out.is_relative_to(tatroot), 'output inside original quarantine')
    i.check(not os.path.lexists(out),'output already exists')
    # Genuine recorded owner decision for the exact supplementary file.
    scopebytes=i.safe_read(cvdir/'owner-scope.json'); i.check(dig(scopebytes)==CV_SCOPE,'supplementary scope pin mismatch')
    scope=i.json_value(scopebytes,'scope');i.check(scope['source_commit']==CV_COMMIT and scope['source_blob_sha1']==CV_BLOB and
        scope['source_bytes']==CV_SIZE and scope['train_limit_per_language']==CAP and scope['tatoeba_receipt_sha256']==TATOEBA_RECEIPT,
        'supplementary scope mismatch')
    with i.safe_input(cvdir/'sentence-collector.txt') as f:raw=f.read(CV_SIZE+1)
    i.check(len(raw)==CV_SIZE and dig(raw)==CV_SHA and hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()==CV_BLOB,'CV exact source mismatch')
    tat=tatroot/'pilot-out'; priorbytes=i.safe_read(tat/'tatoeba_pilot_receipt.json'); i.check(dig(priorbytes)==TATOEBA_RECEIPT,'prior receipt mismatch')
    prior=i.json_value(priorbytes,'prior receipt'); i.check(prior['mode']==p.REAL and prior['state']=='complete','unexpected original pilot')
    auth=p.Admission(tatroot/'quarantine/manifest.json',mode=p.REAL,authorization=tatroot/'evidence/authorization.json',authorization_sha256=TATOEBA_AUTH)
    original_g1_bytes=i.safe_read(tat/'g1/intake_receipt.json');i.check(dig(original_g1_bytes)==prior['outputs']['g1/intake_receipt.json']['sha256'],'original G1 receipt mismatch')
    original=i.json_value(original_g1_bytes,'original G1');index1=auth.validate_g1(original)
    original_file=tat/'g1/intake.jsonl'; i.check(i.file_digest(original_file,i.MAX_DECODED)==(original['intake_bytes'],original['intake_sha256']),'original G1 bytes mismatch')
    dev=p.dev_cases();blocked=p.dev_blocklist(dev);dev_exact=p.dev_exact_hashes(dev)
    # Actual source statement reviewed from repository README and Common Voice terms.
    # No claim of individual legal clearance; this is a restricted local diagnostic.
    cv_evidence={'source_commit':CV_COMMIT,'source_blob_sha1':CV_BLOB,'source_sha256':CV_SHA,
       'file':'server/data/ru/sentence-collector.txt','bytes':CV_SIZE,
       'publisher_licensing_doc':f'https://github.com/common-voice/common-voice/blob/{CV_COMMIT}/README.md#licensing-and-content-source',
       'publisher_terms':'https://commonvoice.mozilla.org/en/terms','licence_declaration':'CC0 contributions; per-row provenance unavailable',
       'scope_sha256':CV_SCOPE,'release_rights_cleared':False}
    cvrev=dig(i.canonical(cv_evidence));manifest={'mode':MODE,'tatoeba_pilot_receipt':TATOEBA_RECEIPT,'cv_source':cv_evidence,'cap':CAP}
    manifest_sha=dig(i.canonical(manifest));scope_sha=dig(i.canonical({'mode':MODE,'tatoeba_authorization_sha256':TATOEBA_AUTH,'cv_scope_sha256':CV_SCOPE,'cap':CAP,'training':False,'distribution':False,'replacement':False}))
    out.mkdir(mode=0o700,exist_ok=False);(out/'g1').mkdir(mode=0o700)
    rejected=Counter();cv_rows=0;cv_accepted=0
    with (out/'g1/intake.jsonl').open('xb') as dest, i.safe_input(original_file) as f:
        for line in f:dest.write(line)
        for lineno,line in enumerate(raw.decode('utf-8',errors='strict').splitlines(),1):
            cv_rows+=1
            if not line.strip():rejected['blank']+=1;continue
            if p.QUOTE.search(line) or p.PRIVATE.search(line):rejected['potential_quote_or_personal_text']+=1;continue
            tokens,_,reason,_=g2.normalize(line,'ru')
            if reason:rejected[reason]+=1;continue
            if not tokens or g2.lexical_counts(tokens)['en']:rejected['mixed_or_non_ru']+=1;continue
            row={'source_id':SOURCE,'revision':cvrev,'doc_id':f'line-{lineno}', 'family_id':f'cvru:line-{lineno}',
                 'lang':'ru','text':line,'source_sha256':CV_SHA}
            dest.write(i.canonical(row));cv_accepted+=1
        dest.flush();os.fsync(dest.fileno())
    cv_rejected=sum(rejected.values());i.check(cv_accepted+cv_rejected==cv_rows,'CV row accounting')
    cv_src={'source_id':SOURCE,'revision':cvrev,'adapter':'common_voice_ru_text','snapshot_sha256':cvrev,
        'license_sha256':dig(i.canonical(cv_evidence)), 'artifacts':[{'role':'ru_text','sha256':CV_SHA,'bytes':CV_SIZE}],
        'accepted_records':cv_accepted,'rejected_records':cv_rejected,'input_records':cv_rows,'rejections':dict(rejected)}
    size,sha=i.file_digest(out/'g1/intake.jsonl',i.MAX_DECODED)
    r1={'schema_version':1,'stage':'G1','mode':MODE,'manifest_sha256':manifest_sha,'scope_sha256':scope_sha,
        'intake_sha256':sha,'intake_bytes':size,'accepted_records':original['accepted_records']+cv_accepted,
        'rejected_records':original['rejected_records']+cv_rejected,'input_records':original['input_records']+cv_rows,
        'sources':original['sources']+[cv_src]}
    i._exclusive_file(out/'g1/intake_receipt.json',i.canonical(r1))
    class CombinedGate:
        mode=MODE;quota=CAP;admission_sha256=scope_sha;dev_five=blocked
        def __init__(self):self.dev_exact=dev_exact
        def validate_g1(self,r):
            i.check(i.canonical(r)==i.canonical(r1),'combined G1 exact receipt mismatch')
            return {**index1,(SOURCE,cvrev):({'ru':CV_SHA},cv_accepted)}
        def validate_row(self,row,fields):
            if row.get('source_id')==p.SOURCE:
                auth.validate_row(row,fields)
            else:
                i.exact(row,fields,'CV row')
                i.check(row['source_id']==SOURCE and row['revision']==cvrev and row['lang']=='ru' and row['source_sha256']==CV_SHA and
                    row['family_id']=='cvru:'+row['doc_id'] and row['doc_id'].startswith('line-'),'invalid combined CV row')
        def validate_g2(self,r):
            i.check(r['mode']==MODE and r['manifest_sha256']==manifest_sha and r['scope_sha256']==scope_sha and
                r['pilot_admission_sha256']==scope_sha and r['intake_sha256']==sha and r['config']['max_train_lexical_tokens_per_language']==CAP and
                r['config']['blocked_dev_exact_sha256']==sorted(dev_exact) and r['config']['blocked_5grams']==blocked,'combined G2 binding mismatch')
            t=r['counts']['train']['lexical_tokens'];i.check(all(0<t[l]<=CAP for l in ('ru','en')),'train quota')
    gate=CombinedGate();gate.validate_g1(r1)
    print('Combined G1 accepted rows',r1['accepted_records'],flush=True)
    r2=g2.run(out/'g1',out/'g2',blocked_5grams=blocked,pilot=gate);gate.validate_g2(r2)
    audit=p.split_audit(out,r2,frozenset(blocked),dev_exact)
    print('Combined G2 train and validation:',json.dumps(audit['totals'],sort_keys=True),flush=True)
    r3=g3.run(out/'g2',out/'g3',pilot=gate)
    diag=p.diagnostic(out,r3,dev)
    result={'schema_version':1,'mode':MODE,'manifest_sha256':manifest_sha,'scope_sha256':scope_sha,'cv_source':cv_evidence,
        'Q0':{'combined_input_records':r1['input_records'],'combined_accepted_records':r1['accepted_records'],'cv_accepted':cv_accepted,'cv_rejected':cv_rejected,'cv_rejection_reasons':dict(rejected)},
        'Q1':audit,'Q2':diag,'training_allowed':False,'distribution_allowed':False,'production_replacement_allowed':False,'release_rights_cleared':False}
    i._exclusive_file(out/p.QFILE,i.canonical(result))
    inputs=i.file_digest(original_file,i.MAX_DECODED);i.check(inputs==(original['intake_bytes'],original['intake_sha256']),'original G1 changed');auth.unchanged()
    i.check(i.file_digest(cvdir/'sentence-collector.txt')==(CV_SIZE,CV_SHA),'Common Voice file changed')
    files=p.output_inventory(out,binary=r3['status']=='complete')
    i.check(files['g1/intake.jsonl']['sha256']==r1['intake_sha256']==r2['intake_sha256'] and
      files['g1/intake_receipt.json']['sha256']==r2['intake_receipt_sha256'] and files['g2/process_receipt.json']['sha256']==r3['process_receipt_sha256'] and
      all(files[f'g2/{s}.jsonl']['sha256']==r2[f'{s}_sha256']==r3[f'{s}_sha256'] for s in ('train','validation')),'receipt chain changed')
    done={'schema_version':1,'state':'complete' if r3['status']=='complete' else 'diagnostic_blocked','mode':MODE,
          'manifest_sha256':manifest_sha,'scope_sha256':scope_sha,'outputs':files,'training_allowed':False,'distribution_allowed':False,'production_replacement_allowed':False}
    i._exclusive_file(out/'combined_pilot_receipt.json',i.canonical(done));print('COMBINED_RECEIPT_SHA256',dig(i.canonical(done)),flush=True)
    print(json.dumps({'Q0':result['Q0'],'Q1':audit,'Q2':diag},ensure_ascii=False),flush=True)

if __name__=='__main__':
    try: run(*(Path(x).absolute() for x in sys.argv[1:]))
    except (ValueError,OSError,RuntimeError,UnicodeError) as exc:
        print('Combined diagnostic stopped:',type(exc).__name__,file=sys.stderr);raise SystemExit(1)
