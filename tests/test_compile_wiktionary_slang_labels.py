#!/usr/bin/env python3
"""Synthetic metadata only; no Wiktionary query or actual page text/labels."""
import copy,json,sys,tempfile,unittest
from pathlib import Path
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
import compile_wiktionary_slang_labels as W
import stage_firefox_resources as S
import build_clean_lexical_json as L
import gzip

TS1='2026-01-01T10:00:00Z';TS2='2026-01-01T10:01:00Z';REV='2025-01-01T00:00:00Z'
EN='Category:English internet slang';RU='Category:Russian text messaging slang';BROAD='Category:English slang';OTHER='Category:Russian internet slang'


class SlangLabels(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='t9-wiki-unit-');self.addCleanup(self.tmp.cleanup);self.p=Path(self.tmp.name)
        self.scope={'schemaVersion':1,'source':'enwiktionary','endpoint':'https://en.wiktionary.org/w/api.php','scopeStatus':'SYNTHETIC_METADATA_FIXTURE_ONLY','focusedCategories':list(W.FOCUSED),'broadDiagnosticCategories':list(W.BROAD),'categoriesScope':list(W.ALL_CATEGORIES),'caps':W.CAPS,'minimumDelaySeconds':1.1,'maxlag':5,'serialRequests':True}
        self.members={};self.rows=[]
        self.row(1,'synthetoken',EN);self.row(2,'синтеток',RU);self.row(3,'broadword',BROAD);self.row(4,'unreviewed',EN);self.row(5,'MultiWord',EN);self.row(6,'two words',EN);self.row(7,'двусмыслен',RU,cats=[RU,EN]);self.row(8,'redirectword',EN,redirect=True);self.row(9,'incompleteword',EN,categoriesComplete=False);self.row(10,'ёсловик',OTHER);self.row(11,'homocat',EN);self.row(12,'Homocat',EN);self.row(13,'focussed',EN);self.row(13,'focussed','Category:English text messaging slang',revid=991,cats=[EN,'Category:English text messaging slang'])
        self.scope_path=self.p/'scope.json';self.snapshot_path=self.p/'snapshot.jsonl';self.receipt_path=self.p/'receipt.json';self.review_path=self.p/'review.json';self.sync()
    def row(self,page,title,category,cats=None,**change):
        self.rows.append({'source':'enwiktionary','category':category,'ns':0,'title':title,'pageid':page,'revid':100+page,'revisionTimestamp':REV,'observedAt':TS2,'membershipObservedAt':TS1,'redirect':False,'missing':False,'disambiguation':False,'categories':cats if cats is not None else [category],'categoriesComplete':True,'categoriesScope':list(W.ALL_CATEGORIES),'titleMatchesRevisionObservation':True,'membershipRequestSeq':0,'revisionRequestSeq':0,**change})
    def sync(self):
        requests=[];common={'action':'query','format':'json','formatversion':'2','maxlag':'5','curtimestamp':'1'}
        def request(purpose,params,ts):
            seq=len(requests)+1;requests.append({'seq':seq,'purpose':purpose,'params':{**common,**params},'requestStartedAt':ts,'completedAt':ts,'status':'OK','httpStatus':200,'rawFile':f'raw/{seq}.json','rawSha256':S.sha(str(seq).encode()),'canonicalSha256':S.sha(f'canonical{seq}'.encode()),'rawBytes':10,'apiTimestamp':ts});return seq
        for row in self.rows:
            if row['category'] not in self.members:self.members[row['category']]=0
        for category in sorted({r['category'] for r in self.rows}):self.members[category]=request('direct-members:'+category,{'list':'categorymembers','cmtitle':category,'cmnamespace':'0','cmtype':'page','cmprop':'ids|title','cmlimit':'100'},TS1)
        revseq=request('bounded-current-revision-and-scope',{'prop':'revisions|categories|pageprops|info','pageids':'|'.join(str(x) for x in sorted({r['pageid'] for r in self.rows})),'rvprop':'ids|timestamp','clcategories':'|'.join(W.ALL_CATEGORIES),'cllimit':'500','ppprop':'disambiguation'},TS2)
        for row in self.rows:row['membershipRequestSeq']=self.members[row['category']];row['revisionRequestSeq']=revseq
        scope_raw=W.canonical(self.scope);self.scope_path.write_bytes(scope_raw);self.scope_pin=S.sha(scope_raw)
        raw=b''.join(W.canonical(r) for r in self.rows);self.snapshot_path.write_bytes(raw);self.snap_pin=S.sha(raw)
        self.receipt={'schemaVersion':1,'status':'SYNTHETIC_METADATA_FIXTURE_ONLY','firstStopReason':None,'scopeSha256':self.scope_pin,'snapshotSha256':self.snap_pin,'snapshotRows':len(self.rows),'uniquePageIds':len({r['pageid'] for r in self.rows}),'focusedMembershipRows':sum(r['category'] in W.FOCUSED for r in self.rows),'broadDiagnosticMembershipRows':sum(r['category'] in W.BROAD for r in self.rows),'requests':requests,'noCandidateGenerated':True};self.pin_receipt()
        self.review={'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY','purpose':'WIKTIONARY_CATEGORY_PROTECT_ONLY','snapshotSha256':self.snap_pin,'sourceScopeSha256':self.scope_pin,'collectorReceiptSha256':self.rc_pin,'policy':W.POLICY,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'distributionAllowed':False,'source':{'name':'synthetic metadata fixture','revision':self.snap_pin,'license':'fixture-only','reviewEvidence':'synthetic fictional title/revision only'},'decisions':[self.decision(1),self.decision(2)]};self.pin_review()
    def pin_receipt(self):b=W.canonical(self.receipt);self.receipt_path.write_bytes(b);self.rc_pin=S.sha(b)
    def pin_review(self):b=W.canonical(self.review);self.review_path.write_bytes(b);self.review_pin=S.sha(b)
    def decision(self,page,dec='protect-only'):
        row=next(r for r in self.rows if r['pageid']==page);return {**{k:row[k] for k in ('pageid','revid','title','category','revisionTimestamp')},'lang':W.category_lang(row['category']),'decision':dec,'reviewEvidence':'synthetic individualized metadata review'}
    def compile(self,name='compiled'):
        return W.compile_labels(self.snapshot_path,self.scope_path,self.scope_pin,self.receipt_path,self.rc_pin,self.review_path,self.review_pin,self.p/name)
    def blocked(self,pattern):
        with self.assertRaisesRegex(ValueError,pattern):self.compile()
        self.assertFalse((self.p/'compiled').exists())
    def test_scoped_explicit_labels_only_with_attribution_and_repeat(self):
        r=self.compile();self.assertEqual(r,self.compile('repeat'));self.assertEqual(r['counts']['protectedTokens'],{'ru':1,'en':1});self.assertTrue(r['categoryMembershipNotExclusiveSenseProof']);self.assertTrue(r['membershipAndRevisionNotAtomicHistoricalProof'])
        self.assertEqual((self.p/'compiled/sources/slang-en.jsonl').read_text(),'{"register":"slang","word":"synthetoken"}\n');self.assertIn('синтеток',(self.p/'compiled/sources/slang-ru.jsonl').read_text());at=[json.loads(line) for line in (self.p/'compiled/ATTRIBUTION.jsonl').read_text().splitlines()];self.assertEqual(len(at),2);self.assertEqual(at[0]['stableRevisionUrl'],'https://en.wiktionary.org/w/index.php?oldid=101');self.assertTrue(all(x['decision']=='protect-only' for x in at))
        reasons=r['counts']['excludedMembershipRows'];self.assertEqual(reasons['broad_diagnostic_only'],1);self.assertGreaterEqual(reasons['ambiguous_scoped_page_language_revision'],5);self.assertGreaterEqual(reasons['ambiguous_or_nonlexical_title'],3)
        self.assertEqual((self.p/'compiled/DESCRIPTORS.json').read_bytes(),(self.p/'repeat/DESCRIPTORS.json').read_bytes())
    def test_no_review_no_labels(self):
        self.review['decisions']=[];self.pin_review();r=self.compile();self.assertEqual(r['outputs'],{});self.assertEqual(json.loads((self.p/'compiled/DESCRIPTORS.json').read_bytes()),[])
    def test_broad_category_never_promoted(self):
        self.review['decisions'].append(self.decision(3));self.pin_review();self.blocked('ambiguous, broad or unmatched')
    def test_cross_language_or_case_collision_never_promoted(self):
        for page in (7,11,13):
            self.review['decisions']=[self.decision(page)];self.pin_review();self.blocked('ambiguous, broad or unmatched')
    def test_unmatched_revision_or_title_refused(self):
        self.review['decisions'][0]['revid']=999;self.pin_review();self.blocked('does not bind exact observed')
    def test_conflicting_decision_rejected(self):
        d=copy.deepcopy(self.review['decisions'][0]);d['decision']='reject';self.review['decisions'].append(d);self.pin_review();self.blocked('duplicate review record')
    def test_category_scope_mismatch_even_repin(self):
        self.scope['focusedCategories']=[*W.FOCUSED,'Category:English offensive terms'];self.sync();self.blocked('category allowlist')
    def test_snapshot_mutation_rejected(self):
        self.snapshot_path.write_bytes(self.snapshot_path.read_bytes()+b'\n');self.blocked('scope/snapshot digest mismatch')
    def test_partial_collector_refused(self):
        self.receipt['status']='PARTIAL_OR_BLOCKED';self.pin_receipt();self.review['collectorReceiptSha256']=self.rc_pin;self.pin_review();self.blocked('incomplete or blocked')
    def test_wrong_request_scope_refused(self):
        self.receipt['requests'][-1]['params']['rvprop']='ids|timestamp|content';self.pin_receipt();self.review['collectorReceiptSha256']=self.rc_pin;self.pin_review();self.blocked('revision metadata request scope')
    def test_actual_scope_cannot_use_synthetic_review(self):
        self.scope['scopeStatus']='RESEARCH_METADATA_ONLY_NOT_APPROVED_FOR_CANDIDATE';self.sync();self.receipt['status']='COLLECTED_BOUNDED_RESEARCH_METADATA_ONLY';self.pin_receipt();self.review['collectorReceiptSha256']=self.rc_pin;self.pin_review();self.blocked('separate reviewed protection-only')
    def test_real_scope_rejects_arbitrary_source_license_or_placeholder_review(self):
        # Actual-mode schema emulation with fictional rows only, no real data.
        self.scope['scopeStatus']='RESEARCH_METADATA_ONLY_NOT_APPROVED_FOR_CANDIDATE';self.sync();self.receipt['status']='COLLECTED_BOUNDED_RESEARCH_METADATA_ONLY';self.pin_receipt();self.review['collectorReceiptSha256']=self.rc_pin;self.review['scope']='OPERATOR_REVIEWED_LOCAL_TEST_ONLY'
        for change in ({'name':'other source'},{'license':'release approved'},{'reviewEvidence':'TBD'},{'reviewEvidence':'unreviewed'}):
            self.review['source'].update(name=W.REAL_SOURCE_NAME,license=W.REAL_DECLARED_LICENSE,reviewEvidence='Fictional test source review only');self.review['source'].update(change);self.pin_review();self.blocked('exact declared source/license')
        self.review['source'].update(name=W.REAL_SOURCE_NAME,license=W.REAL_DECLARED_LICENSE,reviewEvidence='Fictional test source review only');self.review['decisions'][0]['reviewEvidence']='TODO';self.pin_review();self.blocked('placeholder lexical review')
    def test_review_legal_claim_refused(self):
        self.review['legalReleaseAuthority']='APPROVED';self.pin_review();self.blocked('separate reviewed protection-only')
    def test_builder_integration_never_add_reviewed_protection_to_modern(self):
        self.compile();out=self.p/'compiled';inputs=self.p/'lexical-input';inputs.mkdir();bases=[];sources=json.loads((out/'DESCRIPTORS.json').read_bytes())
        def write(rel,b):q=inputs/rel;q.parent.mkdir(parents=True,exist_ok=True);q.write_bytes(b)
        def artifact(rel,role,lang,b):
            write(rel,b);a={'path':rel,'role':role,'lang':lang,**S.row_for(b)};rp='receipts/'+Path(rel).stem.replace('.','-')+'.json';rr=W.canonical({'schemaVersion':1,'scope':'SYNTHETIC_TEST_ONLY','source':self.review['source'],'artifact':a});write(rp,rr);return {**a,'receipt':{'path':rp,**S.row_for(rr)}}
        for l,b in [('ru','тест 100\n'.encode()),('en',b'test 100\n')]:bases.append(artifact(f'bases/{l}_dict.txt.gz','verified-new-base-dictionary',l,gzip.compress(b,mtime=0)))
        for d in sources:
            for rel in (d['path'],d['receipt']['path']):write(rel,(out/rel).read_bytes())
        sources.append(artifact('sources/modern-en.jsonl','independent-augmentation-counts','en',W.canonical({'word':'synthetoken','count':3})))
        manifest=W.canonical({'schemaVersion':1,'scope':L.SCOPE,'algorithm':L.FORMAT,'baseDictionaries':bases,'independentSources':sources});write('manifest.json',manifest);report=L.build(inputs,S.sha(manifest),self.p/'built')
        self.assertEqual((self.p/'built/data/modern_dict.json').read_bytes(),b'{}\n');self.assertEqual(report['counts']['protectedFromModern']['en'],1);self.assertIn('synthetoken',json.loads((self.p/'built/data/slang_dict.json').read_text())['en'])

if __name__=='__main__':unittest.main(verbosity=2)
