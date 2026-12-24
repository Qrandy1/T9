#!/usr/bin/env python3
"""Synthetic strict conversation-reserve handoff fixtures only; no real corpus.

Fixture metadata mimics the actual 9d3faae6 handoff schema and synthetic
review decisions, never asserts an actual G2/G3 run or owner approval.
"""
import copy,gzip,hashlib,json,sys,tempfile,unittest,subprocess
from collections import Counter,defaultdict
from pathlib import Path
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
import build_verified_starter_json as B
import mixed_g2_lexical_contract as C
import compile_train_modern_counts as M
import stage_firefox_resources as S


def dig(x):return hashlib.sha256(x if isinstance(x,bytes) else x.encode()).hexdigest()


class MixedFixture:
    def __init__(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='t9-mixed-lexical-unit-');self.p=Path(self.tmp.name)
        self.train=self.p/'train.jsonl';self.g2p=self.p/'process_receipt.json';self.ev=self.p/'evidence';self.ev.mkdir();self.reviewp=self.p/'starter-review.json';self.scope_pin=dig('synthetic-g2-owner-scope');self.manifest=dig('synthetic-mixed-manifest');self.native=dig('synthetic-native-g2-receipt')
        self.upstreams={k:dig('synthetic-upstream-'+k) for k in ('prior','attributed','oasst2','oasst2_scope')}
        families=('tatoeba_cc0','tatoeba_attributed_originals','common_voice_ru','oasst2')
        self.sources=[]
        for f in families:
            revision=(dig('revision-'+f)[:40] if f=='oasst2' else dig('revision-'+f))
            arts=[dig('artifact-'+f+'-ru'),dig('artifact-'+f+'-en')] if f.startswith('tatoeba') else [dig('artifact-'+f)]
            self.sources.append({'source_id':'synthetic-'+f,'revision':revision,'source_family':f,'artifact_sha256':arts})
        self.rows=[]
        ru=['синтетика','тестовая','фраза'];en=['synthetic','test','phrase']
        self.add(0,'doc1','global-one','ru',ru,artifact=0);self.add(1,'doc2','global-one','en',en,artifact=1)
        self.add(2,'doc3','global-two','ru',ru);self.add(3,'doc4','global-two','en',en)
        self.add(1,'doc5','global-three','ru',ru,artifact=0);self.add(0,'doc6','global-three','en',en,artifact=1)
        # Same connected family across two sources does not count as two
        # independent families. Keep sequences distinct (no exact duplicate).
        self.add(0,'doc7','single-linked','en',['oneoff','marker','phrase','alpha'],artifact=1)
        self.add(3,'doc8','single-linked','en',['oneoff','marker','phrase','beta'])
        self.sync()
    def cleanup(self):self.tmp.cleanup()
    def add(self,i,doc,group,lang,words,artifact=0):
        s=self.sources[i];self.rows.append({'source_id':s['source_id'],'revision':s['revision'],'doc_id':doc,'declared_family_id':f'declared-{doc}','family_id':group,'lang':lang,'source_sha256':s['artifact_sha256'][artifact],'tokens':words,'token_runs':[words],'split':'train'})
    def sync(self):
        data=b''.join(C.canonical(x) for x in self.rows);self.train.write_bytes(data);counts=defaultdict(Counter);groups=defaultdict(set);all_groups=set();all_tokens=Counter()
        for r in self.rows:
            key=(r['source_id'],r['revision']);counts[key]['records']+=1;groups[key].add(r['family_id']);all_groups.add(r['family_id'])
            for w in r['tokens']:
                lang=B.lang(w) or 'en';counts[key][lang]+=1;all_tokens[lang]+=1
        source_rows=[]
        for n,s in enumerate(self.sources):
            family=s['source_family'];key=(s['source_id'],s['revision']);u=counts[key];train={'records':u['records'],'groups':len(groups[key]),'lexical_tokens':{'ru':u['ru'],'en':u['en'],'total':u['ru']+u['en']}}
            # Synthetic receipt metadata only; validation file intentionally absent.
            l='ru' if n%2==0 else 'en';val={'records':1,'groups':1,'lexical_tokens':{'ru':3 if l=='ru' else 0,'en':3 if l=='en' else 0,'total':3}}
            upstream=self.upstreams['attributed'] if family=='tatoeba_attributed_originals' else self.upstreams['oasst2'] if family=='oasst2' else self.upstreams['prior']
            lic={**s,'upstream_license_evidence_sha256':dig('synthetic-license-'+family),'upstream_receipt_sha256':upstream,'distribution_allowed':False};lb=C.canonical(lic);(self.ev/(family+'.license.json')).write_bytes(lb)
            adm={**s,'manifest_sha256':self.manifest,'scope_sha256':self.scope_pin,'upstream_receipt_sha256':upstream,'license_evidence_sha256':dig(lb),'model_training_allowed':False,'distribution_allowed':False};ab=C.canonical(adm);(self.ev/(family+'.admission.json')).write_bytes(ab)
            source_rows.append({**s,'license_evidence_sha256':dig(lb),'admission_receipt_sha256':dig(ab),'train':train,'validation':val})
        self.g2={'schema_version':1,'stage':'G2','mode':C.MODE,'manifest_sha256':self.manifest,'scope_sha256':self.scope_pin,'admission_receipt_sha256':'','train_sha256':dig(data),'validation_sha256':dig('synthetic-validation-metadata-only'),'train_bytes':len(data),'validation_bytes':100,'counts':{'train':{'records':len(self.rows),'groups':len(all_groups),'lexical_tokens':{'ru':all_tokens['ru'],'en':all_tokens['en'],'total':sum(all_tokens.values())}},'validation':{'records':len(source_rows),'groups':len(source_rows),'lexical_tokens':{l:sum(src['validation']['lexical_tokens'][l] for src in source_rows) for l in ('ru','en','total')}}},'sources':source_rows,'config':{'train_cap_per_language':{'ru':1000,'en':1000},'validation_percent':25,'seed':202601},'policy':C.POLICY.copy(),'dedup_work':{'native_g2_receipt_sha256':self.native,'native_dedup_work':{},'cross_split_overlap':0,'dev_holdout_overlap_both_splits':0,'shortfall_per_language':{'ru':1000-all_tokens['ru'],'en':1000-all_tokens['en']}}}
        self.pin()
    def pin(self):
        a={'schema_version':1,'mode':C.MODE,'pilot':C.PILOT,'manifest_sha256':self.manifest,'scope_sha256':self.scope_pin,'native_g2_receipt_sha256':self.native,'source_receipts':self.upstreams,'sources':self.g2['sources'],'training_allowed':False,'distribution_allowed':False,'production_replacement_allowed':False};raw=C.canonical(a);(self.ev/'admission_receipt.json').write_bytes(raw);self.adm_pin=dig(raw);self.g2['admission_receipt_sha256']=self.adm_pin
        raw=C.canonical(self.g2);self.g2p.write_bytes(raw);self.g2pin=dig(raw)
        self.review=self.make_review('private-mixed-g2-starter-diagnostic',B.STARTER_POLICY);self.pin_review()
    def genericize(self,*,remap_oas=False):
        # Synthetic generic mixed_contract admission evidence with UNPC role.
        self.sources.append({'source_id':'synthetic-unpc','revision':dig('revision-unpc'),'source_family':'unpc','artifact_sha256':[dig('artifact-unpc')]})
        self.add(len(self.sources)-1,'unpc-doc','global-unpc','en',['synthetic','test','phrase'])
        old_oas=self.sources[3]['revision']
        if remap_oas:
            new=dig('old-mapped-revision');self.sources[3]['revision']=new
            for row in self.rows:
                if row['source_id']==self.sources[3]['source_id']:row['revision']=new
        self.sync()
        for s in self.g2['sources']:
            fam=s['source_family'];rev=s['revision'];publisher=old_oas if remap_oas and fam=='oasst2' else rev
            base={'source_id':s['source_id'],'source_family':fam,'publisher_revision':publisher,'mapped_revision':rev,'artifact_sha256':s['artifact_sha256']};lic_hash=dig('synthetic-g1-license-'+fam);up={'synthetic_prior_receipt_sha256':dig('synthetic-prior-'+fam)}
            lic={'schema_version':1,**base,'upstream_license_evidence_sha256':lic_hash,'upstream_evidence':up,'kind':'verified_provenance_descriptor_not_license_grant','contributor_rights_certified':False,'distribution_allowed':False};lb=C.canonical(lic);(self.ev/(fam+'.license.json')).write_bytes(lb)
            g1={'source_id':s['source_id'],'revision':publisher,'license_sha256':lic_hash,'artifacts':[{'sha256':a,'role':'synthetic'} for a in s['artifact_sha256']]}
            adm={'schema_version':1,'stage':'G2-source-admission-evidence','mode':C.MODE,**base,'upstream_evidence':up,'upstream_g1_source':g1,'license_evidence_sha256':dig(lb),'manifest_sha256':self.manifest,'scope_sha256':self.scope_pin,'model_training_allowed':False,'distribution_allowed':False,'production_replacement_allowed':False};ab=C.canonical(adm);(self.ev/(fam+'.admission.json')).write_bytes(ab);s.update(admission_receipt_sha256=dig(ab),license_evidence_sha256=dig(lb))
        a={'schema_version':1,'stage':'G2-admission-evidence','mode':C.MODE,'manifest_sha256':self.manifest,'scope_sha256':self.scope_pin,'native_g2_receipt':{'sha256':self.native,'bytes':100},'sources':self.g2['sources'],'original_unpc_completion_sha256':dig('synthetic-unpc-completion'),'code':{'synthetic.py':dig('synthetic-code')},'dev_reference_code':{'synthetic.py':dig('synthetic-dev-code')},'model_training_allowed':False,'distribution_allowed':False,'production_replacement_allowed':False};raw=C.canonical(a);(self.ev/'admission_receipt.json').write_bytes(raw);self.adm_pin=dig(raw);self.g2['admission_receipt_sha256']=self.adm_pin
        raw=C.canonical(self.g2);self.g2p.write_bytes(raw);self.g2pin=dig(raw);self.review=self.make_review('private-mixed-g2-starter-diagnostic',B.STARTER_POLICY);self.pin_review()
    def make_review(self,purpose,policy,extra=None):
        return {'schemaVersion':1,'admissionKind':'synthetic-integration','scope':'SYNTHETIC_TEST_ONLY','purpose':purpose,'g2ReceiptSha256':self.g2pin,'g2AdmissionReceiptSha256':self.adm_pin,'g2ScopeSha256':self.scope_pin,'trainSha256':self.g2['train_sha256'],'manifestSha256':self.g2['manifest_sha256'],'sourcesSha256':C.sha_obj(self.g2['sources']),'configSha256':C.sha_obj(self.g2['config']),'policy':policy,'legalReleaseAuthority':'NONE','productionReplacementAllowed':False,'modelTrainingAllowed':False,'distributionAllowed':False,'reviewEvidence':'Synthetic contract test fixture only, no actual run or approval',**(extra or {})}
    def pin_review(self):raw=C.canonical(self.review);self.reviewp.write_bytes(raw);self.reviewpin=dig(raw)
    def mixed_args(self):return {'mixed_evidence_dir':self.ev,'mixed_admission_sha256':self.adm_pin,'mixed_scope_sha256':self.scope_pin}
    def starter(self,name='starter',**override):
        args={**self.mixed_args(),'mixed_review':self.reviewp,'mixed_review_sha256':self.reviewpin,**override}
        return B.verified_build(self.train,self.g2p,self.g2pin,None,None,self.p/name,**args)
    def starter_cli(self,name='starter'):
        args=[sys.executable,'-B',str(ROOT/'scripts/build_verified_starter_json.py'),'--train',str(self.train),'--g2-receipt',str(self.g2p),'--g2-sha256',self.g2pin,'--mixed-evidence-dir',str(self.ev),'--mixed-admission-sha256',self.adm_pin,'--mixed-scope-sha256',self.scope_pin,'--mixed-review',str(self.reviewp),'--mixed-review-sha256',self.reviewpin,'--out',str(self.p/name)]
        return json.loads(subprocess.run(args,capture_output=True,check=True).stdout)
    def dictionary(self):
        self.ru=self.p/'ru_dict.txt.gz';self.en=self.p/'en_dict.txt.gz';self.ru.write_bytes(gzip.compress('тестовая 100\nмир 1\n'.encode(),mtime=0));self.en.write_bytes(gzip.compress(b'test 100\nhello 1\n',mtime=0))
        self.dfile=self.p/'dictionary_receipt.json';self.dsfile=self.p/'dictionary_scope.json';self.msfile=self.p/'modern_scope.json'
        self.dr={'status':'diagnostic_only_not_release','mode':C.MODE,'g2_receipt_sha256':self.g2pin,'train_sha256':self.g2['train_sha256'],'g2_manifest_sha256':self.manifest,'g2_scope_sha256':self.scope_pin,'train_lexical_tokens':{l:self.g2['counts']['train']['lexical_tokens'][l] for l in ('ru','en')},'lexical_inputs':M.DICTIONARY_PINS,'builder_sha256':S.row_for((ROOT/'scripts/build_train_only_dictionaries.py').read_bytes())['sha256'],'blocked_rules_sha256':S.row_for((ROOT/'scripts/build_dicts.ps1').read_bytes())['sha256'],'policy':{'reference_tokens':M.REFERENCE_TOKENS,'minimum_denominator':M.MIN_DENOMINATOR,'ru_cap':450000,'en_cap':120000,'membership_only':True,'yo_policy':'canonical_if_present'},'outputs':{l:{**S.row_for(p.read_bytes()),'words':2} for l,p in [('ru',self.ru),('en',self.en)]},**{k:False for k in M.CURATOR_FLAGS}}
        self.ds={'schema_version':1,'scope':'private-train-only-dictionary-diagnostic','g2_receipt_sha256':self.g2pin,'train_sha256':self.g2['train_sha256'],'manifest_sha256':self.manifest,'g2_scope_sha256':self.scope_pin,'lexical_inputs':M.DICTIONARY_PINS,'frequency_policy':self.dr['policy'],'dictionary_training_diagnostic_allowed':True,'production_replacement_allowed':False,'distribution_allowed':False,'model_training_allowed':False}
        self.pin_dictionary()
    def pin_dictionary(self):
        raw=C.canonical(self.ds);self.dsfile.write_bytes(raw);self.dspin=dig(raw);self.dr['dictionary_scope_sha256']=self.dspin;raw=C.canonical(self.dr);self.dfile.write_bytes(raw);self.dpin=dig(raw)
        source={'name':'synthetic mixed fixture','revision':self.manifest,'license':'fixture-only','reviewEvidence':'synthetic fixture only'}
        self.ms=self.make_review('private-train-only-modern-augmentation',M.POLICY,{'dictionaryReceiptSha256':self.dpin,'dictionaryScopeSha256':self.dspin,'source':source});raw=C.canonical(self.ms);self.msfile.write_bytes(raw);self.mspin=dig(raw)
    def modern(self,name='modern',**override):
        args={**self.mixed_args(),'dictionary_scope':self.dsfile,'dictionary_scope_sha256':self.dspin,**override}
        return M.compile_counts(self.train,self.g2p,self.g2pin,None,None,self.dfile,self.dpin,self.ru,self.en,self.msfile,self.mspin,self.p/name,**args)
    def modern_cli(self,name='modern'):
        args=[sys.executable,'-B',str(ROOT/'scripts/compile_train_modern_counts.py'),'--train',str(self.train),'--g2-receipt',str(self.g2p),'--g2-sha256',self.g2pin,'--mixed-evidence-dir',str(self.ev),'--mixed-admission-sha256',self.adm_pin,'--mixed-scope-sha256',self.scope_pin,'--dictionary-receipt',str(self.dfile),'--dictionary-sha256',self.dpin,'--dictionary-scope',str(self.dsfile),'--dictionary-scope-sha256',self.dspin,'--base-ru',str(self.ru),'--base-en',str(self.en),'--scope',str(self.msfile),'--scope-sha256',self.mspin,'--out',str(self.p/name)]
        subprocess.run(args,capture_output=True,check=True)
        return json.loads((self.p/name/'COMPILER_RECEIPT.json').read_bytes())


class MixedLexical(unittest.TestCase):
    def setUp(self):self.f=MixedFixture();self.addCleanup(self.f.cleanup)
    def blocked(self,pattern):
        with self.assertRaisesRegex(ValueError,pattern):self.f.starter()
        self.assertFalse((self.f.p/'starter').exists())
    def test_direct_cli_reuse_distinct_artifacts_cross_source_families_repeat(self):
        f=self.f;r=f.starter_cli();self.assertEqual(r,f.starter('repeat'));self.assertFalse(r['g3Required']);self.assertNotIn('g3ReceiptSha256',r);self.assertEqual(r['splitEvidence'],B.MIXED_SPLIT_EVIDENCE);self.assertFalse(r['validationReadByWrapper']);self.assertFalse((f.p/'validation.jsonl').exists())
        fam=r['familyReconciliation'];self.assertEqual(fam['globalTrainFamilies'],4);self.assertGreater(fam['sumPerSourceTrainFamilies'],4);self.assertIn(f.sources[3]['revision'],[x['revision'] for x in fam['actualArtifactUsage']]);self.assertEqual(len(f.sources[3]['revision']),40);self.assertNotEqual(f.sources[3]['revision'],f.sources[3]['artifact_sha256'][0])
        bi=json.loads((f.p/'starter/bigrams.json').read_bytes());tri=json.loads((f.p/'starter/starter_trigrams.json').read_bytes());self.assertNotIn('oneoff',bi);self.assertEqual(bi['synthetic'],['test']);self.assertEqual(tri['синтетика\tтестовая'],['фраза']);self.assertNotIn('g3_receipt_sha256',json.loads((f.p/'starter/receipt.json').read_bytes()))
    def test_40_hex_revision_cannot_be_substituted_by_artifact(self):
        f=self.f;row=next(r for r in f.rows if r['source_id']==f.sources[3]['source_id']);row['revision']=row['source_sha256'];data=b''.join(C.canonical(x) for x in f.rows);f.train.write_bytes(data);f.g2['train_sha256']=dig(data);f.g2['train_bytes']=len(data);f.pin();self.blocked('source revision or artifact SHA not admitted')
    def test_oasst2_publisher_revision_cannot_be_remapped_in_every_receipt(self):
        f=self.f;old=f.sources[3]['revision'];new=f.sources[3]['artifact_sha256'][0];f.sources[3]['revision']=new
        for row in f.rows:
            if row['source_id']==f.sources[3]['source_id'] and row['revision']==old:row['revision']=new
        f.sync();self.blocked('OASST2 must preserve original 40-hex')
    def test_unadmitted_artifact_even_repin(self):
        f=self.f;f.rows[0]['source_sha256']=dig('not-admitted');f.sync();self.blocked('source revision or artifact SHA not admitted')
    def test_wrong_global_family_count_even_repin(self):
        f=self.f;f.g2['counts']['train']['groups']+=1;f.pin();self.blocked('actual train row/family/token counts')
    def test_wrong_per_source_family_count_even_repin(self):
        f=self.f;f.g2['sources'][0]['train']['groups']-=1;f.pin();self.blocked('actual G2 source/revision train counters')
    def test_fake_native_g3_fields_rejected(self):
        f=self.f;f.g2['pilot_admission_sha256']=dig('fake');f.pin();self.blocked('unsupported/noncanonical strict mixed')
        f=self.f;f.g2.pop('pilot_admission_sha256');f.pin()
        with self.assertRaisesRegex(ValueError,'does not require or accept'):B.verified_build(f.train,f.g2p,f.g2pin,f.g2p,f.g2pin,f.p/'bad',**f.mixed_args(),mixed_review=f.reviewp,mixed_review_sha256=f.reviewpin)
    def test_mixed_admission_sidecar_tamper(self):
        f=self.f;p=f.ev/'oasst2.admission.json';p.write_bytes(p.read_bytes()+b' ');self.blocked('admission/evidence SHA-256 mismatch')
    def test_mixed_evidence_extra_refused(self):
        (self.f.ev/'old-cache.json').write_bytes(b'{}');self.blocked('evidence inventory mismatch')
    def test_wrong_owner_scope_pin(self):
        f=self.f
        with self.assertRaisesRegex(ValueError,'exact mixed admission/scope pins'):f.starter(mixed_scope_sha256=dig('wrong-scope'))
    def test_scope_escalation_or_synthetic_as_real_refused(self):
        f=self.f;f.review['productionReplacementAllowed']=True;f.pin_review();self.blocked('derivative diagnostic scope mismatch')
        f.review['productionReplacementAllowed']=False;f.review['admissionKind']='real';f.review['scope']='OPERATOR_REVIEWED_LOCAL_TEST_ONLY';f.pin_review();self.blocked('synthetic/real mixed derivative source admission mismatch')
    def test_direct_modern_cli_raw_counts_scope_and_base(self):
        f=self.f;f.dictionary();r=f.modern_cli();self.assertEqual(r,f.modern('repeat'));self.assertFalse(r['g3Required']);self.assertNotIn('g3ReceiptSha256',r);self.assertEqual(r['dictionaryScopeSha256'],f.dspin);self.assertEqual(r['familyReconciliation']['globalTrainFamilies'],4)
        rows=lambda l:{x['word']:x['count'] for x in map(json.loads,(f.p/'modern'/f'sources/modern-{l}.jsonl').read_text().splitlines())}
        self.assertEqual(rows('ru'),{'синтетика':3,'фраза':3});self.assertEqual(rows('en'),{'phrase':5,'synthetic':3});self.assertFalse(r['validationRead']);self.assertFalse(r['frequencywordsUsed'])
    def test_future_generic_mixed_admission_preserves_40_hex_and_supports_modern(self):
        f=self.f;f.genericize();starter=f.starter_cli();self.assertEqual(starter['mixedChain']['pilot'],'generic_mixed_admission_evidence');self.assertFalse(starter['g3Required']);self.assertIn(f.sources[3]['revision'],[x['revision'] for x in starter['familyReconciliation']['actualArtifactUsage']]);self.assertEqual(len(f.sources[3]['revision']),40)
        f.dictionary();modern=f.modern_cli();self.assertEqual(modern['mixedChain']['pilot'],'generic_mixed_admission_evidence');self.assertFalse(modern['g3Required']);self.assertNotIn('g3ReceiptSha256',modern)
    def test_generic_mapped_publisher_revision_refused(self):
        self.f.genericize(remap_oas=True);self.blocked('publisher revision must be preserved exactly')
    def test_mixed_modern_dictionary_scope_required(self):
        f=self.f;f.dictionary()
        with self.assertRaisesRegex(ValueError,'dictionary-specific scope'):f.modern(dictionary_scope=None,dictionary_scope_sha256=None)
        self.assertFalse((f.p/'modern').exists())
    def test_mixed_modern_dictionary_scope_denies_escalation(self):
        f=self.f;f.dictionary();f.ds['model_training_allowed']=True;f.pin_dictionary()
        with self.assertRaisesRegex(ValueError,'scope escalation'):f.modern()
    def test_mixed_modern_rejects_dictionary_wrong_g2(self):
        f=self.f;f.dictionary();f.dr['g2_receipt_sha256']=dig('other');f.pin_dictionary()
        with self.assertRaisesRegex(ValueError,'train/scope identities'):f.modern()

if __name__=='__main__':unittest.main(verbosity=2)
