#!/usr/bin/env python3
"""Offline conservative protection-only labels from bounded Wiktionary metadata.

Category membership is eligibility, never automatic lexical classification.
Requires pinned metadata scope, collector receipt, snapshot and separate exact
per-page/revision/language operator review. No HTTP, article prose, frequencies,
legacy labels, DEV lookup, modern additions, or release permission.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import unicodedata

sys.dont_write_bytecode=True
from stage_firefox_resources import require_external, strict_json, safe_read, row_for
from build_verified_starter_json import valid_hash, need, read_pinned

FOCUSED=tuple(sorted(f'Category:{language} {kind}' for language in ('English','Russian') for kind in ('internet slang','text messaging slang','internet laughter slang')))
BROAD=('Category:English slang','Category:Russian slang')
ALL_CATEGORIES=tuple(sorted((*FOCUSED,*BROAD)))
STATUS='RESEARCH_ONLY_NO_GO_PROTECTION_LABELS'
REAL_SOURCE_NAME='English Wiktionary'
REAL_DECLARED_LICENSE='CC-BY-SA-4.0 (applicable contributions only; exceptions unresolved)'
PLACEHOLDER_RE=re.compile(r'\bTODO\b|\bTBD\b|\bPENDING\b|\bPLACEHOLDER\b|\bUNKNOWN\b|\bUNREVIEWED\b',re.I)
POLICY={'categoryEligibilityOnly':True,'focusedCategories':list(FOCUSED),'broadDiagnosticOnly':list(BROAD),'titleFormat':'NFC exact lowercase single-script letters length 2..32; exclude ru ё and all punctuation','metadataAmbiguity':'exclude scoped cross-language membership/title/page/revision collisions and incomplete flags','review':'explicit protect-only decision by exact pageid/revid/lang/title/category/revisionTimestamp','promotion':'PROTECT_ONLY_NEVER_MODERN_OR_VOCAB','releaseAuthority':'NONE'}
ROW_FIELDS={'source','category','ns','title','pageid','revid','revisionTimestamp','observedAt','membershipObservedAt','redirect','missing','disambiguation','categories','categoriesComplete','categoriesScope','titleMatchesRevisionObservation','membershipRequestSeq','revisionRequestSeq'}
MAX_SNAPSHOT=20_000_000
CAPS={'focusedMembersPerCategory':300,'broadMembersPerCategory':100,'directSubcategoriesPerBroadCategory':50,'totalPageMemberships':2000,'maxLogicalHttpRequests':65,'revisionBatchSize':50}
MAX_ROWS=CAPS['totalPageMemberships']
MAX_REQUESTS=CAPS['maxLogicalHttpRequests']
WORD={'ru':re.compile(r'[а-я]{2,32}\Z'),'en':re.compile(r'[a-z]{2,32}\Z')}


def canonical(x):return (json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)+'\n').encode()
def category_lang(category):return 'ru' if category.startswith('Category:Russian ') else 'en'
def positive(x):return type(x) is int and x>0

def exact_names(value,expected):return type(value) is list and len(value)==len(expected) and all(type(x) is str for x in value) and set(value)==set(expected)

def timestamp(value):
    if type(value) is not str:return None
    try:
        v=datetime.fromisoformat(value.replace('Z','+00:00'))
        return v if v.tzinfo is not None else None
    except ValueError:return None


def validate_snapshot(snapshot_raw,scope,scope_pin,receipt):
    scope_status=scope.get('scopeStatus')
    need(type(scope.get('schemaVersion')) is int and scope['schemaVersion']==1 and scope.get('source')=='enwiktionary' and scope.get('endpoint')=='https://en.wiktionary.org/w/api.php' and scope_status in ('RESEARCH_METADATA_ONLY_NOT_APPROVED_FOR_CANDIDATE','SYNTHETIC_METADATA_FIXTURE_ONLY'),'unsupported metadata acquisition scope')
    synthetic=scope_status=='SYNTHETIC_METADATA_FIXTURE_ONLY'
    need(exact_names(scope.get('focusedCategories'),FOCUSED) and exact_names(scope.get('broadDiagnosticCategories'),BROAD) and exact_names(scope.get('categoriesScope'),ALL_CATEGORIES),'unexpected category allowlist/scope')
    need(scope.get('caps')==CAPS and scope.get('minimumDelaySeconds')==1.1 and scope.get('maxlag')==5 and scope.get('serialRequests') is True,'unexpected acquisition bounds')
    need(type(receipt.get('schemaVersion')) is int and receipt['schemaVersion']==1 and receipt.get('status')==('SYNTHETIC_METADATA_FIXTURE_ONLY' if synthetic else 'COLLECTED_BOUNDED_RESEARCH_METADATA_ONLY') and receipt.get('noCandidateGenerated') is True and receipt.get('firstStopReason') is None,'metadata collector incomplete or blocked')
    need(receipt.get('scopeSha256')==scope_pin and receipt.get('snapshotSha256')==row_for(snapshot_raw)['sha256'],'collector scope/snapshot digest mismatch')
    requests=receipt.get('requests');need(type(requests) is list and 0<len(requests)<=MAX_REQUESTS,'missing or oversized collector request inventory')
    observed={}
    for r in requests:
        need(type(r) is dict and positive(r.get('seq')) and r['seq'] not in observed and valid_hash(r.get('rawSha256')) and valid_hash(r.get('canonicalSha256')) and positive(r.get('rawBytes')) and timestamp(r.get('requestStartedAt')) is not None and timestamp(r.get('completedAt')) is not None and timestamp(r.get('apiTimestamp')) is not None and r.get('status')=='OK' and r.get('httpStatus')==200 and type(r.get('params')) is dict,'incomplete raw/canonical request provenance')
        need(timestamp(r['requestStartedAt'])<=timestamp(r['completedAt']),'invalid collector request chronology')
        params=r['params'];purpose=r.get('purpose')
        need(all(params.get(k)==v for k,v in {'action':'query','format':'json','formatversion':'2','maxlag':'5','curtimestamp':'1'}.items()),'unexpected metadata request protocol')
        need(purpose=='fixed-category-info' or purpose=='bounded-current-revision-and-scope' or purpose in {'direct-members:'+c for c in ALL_CATEGORIES} or purpose in {'direct-subcategories:'+c for c in BROAD},'unsupported collector request purpose')
        if purpose=='bounded-current-revision-and-scope':
            ids=str(params.get('pageids','')).split('|');need(0<len(ids)<=CAPS['revisionBatchSize'] and all(i.isdecimal() and int(i)>0 for i in ids) and len(ids)==len(set(ids)) and set(str(params.get('prop','')).split('|'))=={'revisions','categories','pageprops','info'} and params.get('rvprop')=='ids|timestamp' and exact_names(str(params.get('clcategories','')).split('|'),ALL_CATEGORIES) and params.get('ppprop')=='disambiguation','unexpected revision metadata request scope')
        elif purpose.startswith('direct-members:'):
            c=purpose.removeprefix('direct-members:');limit=str(params.get('cmlimit',''));need(params.get('list')=='categorymembers' and params.get('cmtitle')==c and params.get('cmnamespace')=='0' and params.get('cmtype')=='page' and params.get('cmprop')=='ids|title' and limit.isdecimal() and 1<=int(limit)<=100,'unexpected direct category member scope')
        elif purpose.startswith('direct-subcategories:'):
            c=purpose.removeprefix('direct-subcategories:');need(params.get('list')=='categorymembers' and params.get('cmtitle')==c and params.get('cmnamespace')=='14' and params.get('cmtype')=='subcat','unexpected subcategory scope')
        observed[r['seq']]=r
    need(set(observed)==set(range(1,len(observed)+1)),'noncontiguous request inventory')
    rows=[];seen=set()
    need(snapshot_raw.endswith(b'\n'),'snapshot must have canonical LF rows')
    for raw in snapshot_raw.splitlines(keepends=True):
        row=strict_json(raw);need(set(row)==ROW_FIELDS and canonical(row)==raw,'unknown/noncanonical metadata row')
        need(row['source']=='enwiktionary' and row['category'] in ALL_CATEGORIES and type(row['ns']) is int and positive(row['pageid']) and type(row['title']) is str and 0<len(row['title'])<=512,'unsupported metadata source/category/title')
        need(all(type(row[k]) is bool for k in ('redirect','missing','disambiguation','categoriesComplete','titleMatchesRevisionObservation')) and exact_names(row['categoriesScope'],ALL_CATEGORIES),'unexpected page metadata flags/scope')
        need((row['revid'] is None or positive(row['revid'])) and all(row[k] is None or type(row[k]) is str for k in ('revisionTimestamp','observedAt','membershipObservedAt')),'invalid revision metadata identity shape')
        cats=row['categories'];need(type(cats) is list and all(type(x) is str and x in ALL_CATEGORIES for x in cats) and len(cats)==len(set(cats)),'category metadata outside queried allowlist')
        key=(row['category'],row['pageid']);need(key not in seen,'duplicate direct category/member identity');seen.add(key)
        membership=observed.get(row['membershipRequestSeq']);revision=observed.get(row['revisionRequestSeq'])
        need(membership and revision and positive(row['membershipRequestSeq']) and positive(row['revisionRequestSeq']),'row missing request provenance')
        # Request params are independently preserved by the collector receipt.
        # Refuse unrelated category queries and metadata without a page ID.
        mp=membership['params'];rp=revision['params']
        need(mp.get('list')=='categorymembers' and mp.get('cmtitle')==row['category'],'membership row/request category mismatch')
        pids=rp.get('pageids');pids=str(pids).split('|') if type(pids) in (str,int) else []
        need(str(row['pageid']) in pids and 'revisions' in str(rp.get('prop','')).split('|') and 'categories' in str(rp.get('prop','')).split('|'),'revision metadata request does not bind page ID/categories')
        need(row['membershipObservedAt']==membership['apiTimestamp'] and row['observedAt']==revision['apiTimestamp'],'row/request observation timestamp mismatch')
        rows.append(row)
        need(len(rows)<=MAX_ROWS,'metadata snapshot exceeds compiler bound')
    category_counts=Counter(r['category'] for r in rows)
    need(all(category_counts[c]<=CAPS['focusedMembersPerCategory'] for c in FOCUSED) and all(category_counts[c]<=CAPS['broadMembersPerCategory'] for c in BROAD),'metadata category count exceeds approved cap')
    need(len(rows)==receipt.get('snapshotRows') and len({r['pageid'] for r in rows})==receipt.get('uniquePageIds') and sum(category_counts[c] for c in FOCUSED)==receipt.get('focusedMembershipRows') and sum(category_counts[c] for c in BROAD)==receipt.get('broadDiagnosticMembershipRows'),'snapshot count differs from collector receipt')
    return rows,observed,synthetic


def eligibility(rows):
    # Detect observations of the same page/title across separately queried
    # current category/revision endpoints. These are not historic atomicity
    # proof; contradictory observations are excluded before operator review.
    page_signatures=defaultdict(set);title_pages=defaultdict(set);title_langs=defaultdict(set);fold_titles=defaultdict(set)
    def fold_key(title):
        v=unicodedata.normalize('NFC',title).lower().replace('ё','е')
        if not re.search(r'[а-яё]',v):v=''.join(c for c in unicodedata.normalize('NFD',v) if not unicodedata.combining(c))
        return v
    for r in rows:
        page_signatures[r['pageid']].add((r['title'],r['revid'],r['revisionTimestamp'],r['missing'],r['redirect'],r['disambiguation'],tuple(sorted(r['categories']))))
        title_pages[r['title']].add(r['pageid']);title_langs[r['title']].add(category_lang(r['category']));fold_titles[fold_key(r['title'])].add(r['title'])
    result={};reasons=Counter()
    for r in rows:
        l=category_lang(r['category']);title=r['title'];vt=timestamp(r['revisionTimestamp']);at=timestamp(r['observedAt']);mt=timestamp(r['membershipObservedAt'])
        reason=None
        if r['category'] in BROAD:reason='broad_diagnostic_only'
        elif r['ns']!=0 or r['missing'] or r['redirect'] or r['disambiguation']:reason='non_main_or_redirect_missing_disambiguation'
        elif not positive(r['revid']) or not vt or not at or not mt or vt>at or mt>at or not r['titleMatchesRevisionObservation'] or not r['categoriesComplete'] or r['category'] not in r['categories']:reason='incomplete_or_inconsistent_metadata'
        elif len(page_signatures[r['pageid']])!=1 or len(title_pages[title])!=1 or len(title_langs[title])!=1 or len(fold_titles[fold_key(title)])!=1 or any(category_lang(c)!=l for c in r['categories']):reason='ambiguous_scoped_page_language_revision'
        elif title!=unicodedata.normalize('NFC',title) or title!=title.lower() or not WORD[l].fullmatch(title):reason='ambiguous_or_nonlexical_title'
        if reason:reasons[reason]+=1;continue
        key=(r['pageid'],r['revid'],l,r['category']);result[key]=r
    return result,dict(sorted(reasons.items()))


def review_labels(review,eligible,rows,snapshot_pin,scope_pin,receipt_pin,observed,synthetic):
    expected={'schemaVersion':1,'purpose':'WIKTIONARY_CATEGORY_PROTECT_ONLY','snapshotSha256':snapshot_pin,'sourceScopeSha256':scope_pin,'collectorReceiptSha256':receipt_pin,'policy':POLICY,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'distributionAllowed':False}
    need(type(review) is dict and set(review)==set(expected)|{'scope','source','decisions'} and all(review[k]==v for k,v in expected.items()) and review['scope']==('SYNTHETIC_TEST_ONLY' if synthetic else 'OPERATOR_REVIEWED_LOCAL_TEST_ONLY'),'separate reviewed protection-only decision manifest required')
    src=review['source'];need(type(src) is dict and set(src)=={'name','revision','license','reviewEvidence'} and all(type(v) is str and v.strip() for v in src.values()) and src['revision']==snapshot_pin,'source review metadata must bind exact observed snapshot')
    if not synthetic:
        need(src['name']==REAL_SOURCE_NAME and src['license']==REAL_DECLARED_LICENSE and not PLACEHOLDER_RE.search(src['reviewEvidence']),'real snapshot requires exact declared source/license (exceptions unresolved) and non-placeholder review evidence')
    decisions=review['decisions'];need(type(decisions) is list and len(decisions)<=MAX_ROWS,'invalid review decision list')
    fields={'pageid','revid','lang','category','title','revisionTimestamp','decision','reviewEvidence'}
    all_observed={(r['pageid'],r['revid'],category_lang(r['category']),r['category']):r for r in rows}
    decided=set();selected={};rejected_tokens=set();rejects=0
    for d in decisions:
        need(type(d) is dict and set(d)==fields and positive(d['pageid']) and positive(d['revid']) and d['lang'] in ('ru','en') and type(d['title']) is str and type(d['category']) is str and d['decision'] in ('protect-only','reject') and type(d['reviewEvidence']) is str and bool(d['reviewEvidence'].strip()),'invalid exact per-page review decision')
        key=(d['pageid'],d['revid'],d['lang'],d['category']);need(key not in decided,'duplicate review record decision');decided.add(key)
        r=eligible.get(key);any_row=all_observed.get(key)
        need(any_row is not None and d['title']==any_row['title'] and d['revisionTimestamp']==any_row['revisionTimestamp'],'review record does not bind exact observed page/revision/title')
        if d['decision']=='reject':
            # Rejected observations may be ambiguous/broad. Reject decisions
            # never create an artifact or override an eligible protective row.
            rejects+=1;rejected_tokens.add((d['lang'],d['title']));continue
        need(r is not None and d['title']==r['title'] and d['revisionTimestamp']==r['revisionTimestamp'],'review cannot admit ambiguous, broad or unmatched metadata')
        if review['scope']=='OPERATOR_REVIEWED_LOCAL_TEST_ONLY':need(not PLACEHOLDER_RE.search(d['reviewEvidence']),'placeholder lexical review not sufficient')
        token=(d['lang'],d['title']);need(token not in selected,'duplicate reviewed normalized token; choose one exact evidence row')
        selected[token]={'source':'enwiktionary','lang':d['lang'],'word':d['title'],'originalTitle':r['title'],'category':r['category'],'pageid':r['pageid'],'revid':r['revid'],'revisionTimestamp':r['revisionTimestamp'],'membershipObservedAt':r['membershipObservedAt'],'observedAt':r['observedAt'],'stableRevisionUrl':f"https://en.wiktionary.org/w/index.php?oldid={r['revid']}", 'membershipRawSha256':observed[r['membershipRequestSeq']]['rawSha256'],'revisionRawSha256':observed[r['revisionRequestSeq']]['rawSha256'],'decision':'protect-only','reviewEvidenceSha256':row_for(d['reviewEvidence'].encode())['sha256']}
    need(not (set(selected)&rejected_tokens),'conflicting protective/reject decisions for token')
    return selected,rejects,src


def compile_labels(snapshot,scope_path,scope_pin,receipt_path,receipt_pin,review_path,review_pin,output):
    parent=require_external(output.parent);need(output.is_absolute() and not output.exists() and not output.is_symlink(),'new external output only')
    scope_raw,scope=read_pinned(scope_path,scope_pin);receipt_raw,receipt=read_pinned(receipt_path,receipt_pin);review_raw,review=read_pinned(review_path,review_pin)
    require_external(snapshot,directory=False);snapshot_raw=safe_read(snapshot.parent,snapshot.name,MAX_SNAPSHOT);snapshot_pin=row_for(snapshot_raw)['sha256']
    rows,observed,synthetic=validate_snapshot(snapshot_raw,scope,scope_pin,receipt)
    eligible,reasons=eligibility(rows);selected,rejects,source=review_labels(review,eligible,rows,snapshot_pin,scope_pin,receipt_pin,observed,synthetic)
    # Verify exact pinned inputs again before publication. No network or prose.
    need(read_pinned(scope_path,scope_pin)[0]==scope_raw and read_pinned(receipt_path,receipt_pin)[0]==receipt_raw and read_pinned(review_path,review_pin)[0]==review_raw and safe_read(snapshot.parent,snapshot.name,MAX_SNAPSHOT)==snapshot_raw,'metadata inputs changed during compilation')
    payloads={l:b''.join(canonical({'word':word,'register':'slang'}) for (lang,word) in sorted(selected) if lang==l) for l in ('ru','en')}
    payloads={l:b for l,b in payloads.items() if b}
    attribution=b''.join(canonical(selected[key]) for key in sorted(selected))
    evidence={'schemaVersion':1,'status':STATUS,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'distributionAllowed':False,'categoryMetadataOnly':True,'syntheticFixtureOnly':synthetic,'categoryMembershipNotExclusiveSenseProof':True,'membershipAndRevisionNotAtomicHistoricalProof':True,'noFrequencyInference':True,'noLegacyResources':True,'noModernOverlayOrVocabularyAdditions':True,'qualityAcceptance':False,'scopeSha256':scope_pin,'collectorReceiptSha256':receipt_pin,'snapshotSha256':snapshot_pin,'reviewSha256':review_pin,'producerSha256':row_for(Path(__file__).read_bytes())['sha256'],'policy':POLICY,'counts':{'snapshotRows':len(rows),'eligibleMembershipRows':len(eligible),'explicitRejectDecisions':rejects,'protectedTokens':{l:sum(k[0]==l for k in selected) for l in ('ru','en')},'excludedMembershipRows':reasons,'unreviewedEligibleRows':len(eligible)-sum(1 for d in review['decisions'] if (d['pageid'],d['revid'],d['lang'],d['category']) in eligible)},'attribution':row_for(attribution),'outputs':{f'sources/slang-{l}.jsonl':row_for(b) for l,b in payloads.items()}}
    with tempfile.TemporaryDirectory(prefix='.t9-wiki-labels-',dir=parent) as tmp:
        complete=Path(tmp)/'complete';complete.mkdir(mode=0o700);(complete/'sources').mkdir(mode=0o700);(complete/'receipts').mkdir(mode=0o700)
        evraw=canonical(evidence);(complete/'COMPILER_RECEIPT.json').write_bytes(evraw);(complete/'ATTRIBUTION.jsonl').write_bytes(attribution)
        descriptors=[]
        for l,b in sorted(payloads.items()):
            rel=f'sources/slang-{l}.jsonl';artifact={'path':rel,'role':'explicit-slang-labels','lang':l,**row_for(b)}
            r={'schemaVersion':1,'scope':review['scope'],'source':{**source,'reviewEvidence':source['reviewEvidence']+'; per-page review SHA256 '+review_pin+'; compiler receipt SHA256 '+row_for(evraw)['sha256']},'artifact':artifact}
            rrel=f'receipts/slang-{l}.json';rb=canonical(r);(complete/rel).write_bytes(b);(complete/rrel).write_bytes(rb);descriptors.append({**artifact,'receipt':{'path':rrel,**row_for(rb)}})
        (complete/'DESCRIPTORS.json').write_bytes(canonical(descriptors))
        for f in complete.rglob('*'):
            if f.is_file():f.chmod(0o600)
        output.mkdir(mode=0o700)
        try:os.replace(complete,output)
        except BaseException:output.rmdir();raise
    return evidence


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('snapshot','scope','collector-receipt','review','out'):p.add_argument('--'+k,type=Path,required=True)
    for k in ('scope-sha256','collector-sha256','review-sha256'):p.add_argument('--'+k,required=True)
    a=p.parse_args(argv)
    try:r=compile_labels(a.snapshot,a.scope,a.scope_sha256,a.collector_receipt,a.collector_sha256,a.review,a.review_sha256,a.out)
    except (ValueError,OSError,UnicodeError) as e:print(json.dumps({'status':'BLOCKED','reason':str(e) if type(e) is ValueError else type(e).__name__}),file=sys.stderr);return 1
    print(json.dumps({k:r[k] for k in ('status','counts','outputs','qualityAcceptance')},sort_keys=True));return 0

if __name__=='__main__':raise SystemExit(main())
