#!/usr/bin/env python3
"""Bounded official enwiktionary category/revision metadata; no text/content.
No candidate labels or terms are emitted to stdout; all source records private.
"""
import argparse, datetime as dt, hashlib, json, os, pathlib, sys, time, urllib.error, urllib.parse, urllib.request

API='https://en.wiktionary.org/w/api.php'
UA='T9SlangMetadataResearch/0.1 (https://github.com/Qrandy1/T9; bounded category metadata study; OpenAI user-authorized research)'
FOCUSED=tuple('Category:'+lang+' '+name for lang in ('Russian','English') for name in ('internet slang','text messaging slang','internet laughter slang'))
BROAD=('Category:Russian slang','Category:English slang')
ALL=FOCUSED+BROAD
CAP_FOCUSED=300
CAP_BROAD=100
CAP_SUBCATEGORIES=50
MAX_MEMBERS=2000
MAX_REQUESTS=65
BATCH=50
DELAY=1.1
MAX_RESPONSE=2*1024*1024

def utc():return dt.datetime.now(dt.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
def sha(raw):return hashlib.sha256(raw).hexdigest()
def canon(x):return json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False).encode('utf-8')
def strictpairs(items):
 out={}
 for k,v in items:
  if k in out:raise ValueError('duplicate JSON key')
  out[k]=v
 return out

def write(path,raw):
 with open(path,'xb') as f:f.write(raw)
 os.chmod(path,0o600)

def jsonfile(path,obj):write(path,canon(obj)+b'\n')

class Stop(Exception):pass
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*a,**kw):return None

class Collector:
 def __init__(self,out):
  self.out=out;self.raw=out/'raw';self.raw.mkdir(mode=0o700);self.receipts=[];self.last=0;self.stopped=None
  self.members=[];self.subcats=[];self.categories={k:{} for k in ALL};self.pages={};self.continuation_stopped=False
  self.scope={'schemaVersion':1,'source':'enwiktionary','endpoint':API,'scopeStatus':'RESEARCH_METADATA_ONLY_NOT_APPROVED_FOR_CANDIDATE','focusedCategories':list(FOCUSED),'broadDiagnosticCategories':list(BROAD),'categoriesScope':list(ALL),'caps':{'focusedMembersPerCategory':CAP_FOCUSED,'broadMembersPerCategory':CAP_BROAD,'directSubcategoriesPerBroadCategory':CAP_SUBCATEGORIES,'totalPageMemberships':MAX_MEMBERS,'maxLogicalHttpRequests':MAX_REQUESTS,'revisionBatchSize':BATCH},'serialRequests':True,'minimumDelaySeconds':DELAY,'maxlag':5,'fields':'NS0 member pageid/title; current revision id/timestamp; exact category scope/filter; redirect/missing/disambiguation flags; no rvprop content, article body, lexical labels, dump or recursion','observationLimitation':'Category membership is live metadata and may change independently from page revision, e.g. via templates; no historical frozen classification claim; truncation/caps not a representative sample','attributionReferences':{'wiktionary':'https://en.wiktionary.org/wiki/Wiktionary:Copyrights','terms':'https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use','ccBySa4':'https://creativecommons.org/licenses/by-sa/4.0/','categorymembers':'https://www.mediawiki.org/wiki/API:Categorymembers','revisions':'https://www.mediawiki.org/wiki/API:Revisions','etiquette':'https://www.mediawiki.org/wiki/API:Etiquette'}}
  jsonfile(out/'scope.json',self.scope)
  self.opener=urllib.request.build_opener(NoRedirect())
 def get(self,label,params):
  if len(self.receipts)>=MAX_REQUESTS:raise Stop('logical HTTP request cap reached')
  complete={'action':'query','format':'json','formatversion':'2','maxlag':'5','curtimestamp':'1',**params}
  # Explicitly limited calls and no text-producing properties.
  allowed={'titles','prop','list','cmtitle','cmnamespace','cmtype','cmprop','cmlimit','cmcontinue','continue','pageids','rvprop','clcategories','cllimit','clcontinue','ppprop'}
  if set(params)-allowed:raise Stop('unexpected API parameter')
  if params.get('rvprop') not in (None,'ids|timestamp'):raise Stop('unexpected revision fields')
  if params.get('list') not in (None,'categorymembers') or params.get('prop') not in (None,'info|categoryinfo','revisions|categories|pageprops|info'):raise Stop('unexpected API query type')
  if params.get('titles') and any(c not in ALL for c in params['titles'].split('|')):raise Stop('unexpected title query')
  if params.get('cmtitle') not in (None,*ALL):raise Stop('unexpected category query')
  elapsed=time.monotonic()-self.last
  if self.last and elapsed<DELAY:time.sleep(DELAY-elapsed)
  seq=len(self.receipts)+1
  row={'seq':seq,'purpose':label,'params':complete,'requestStartedAt':utc(),'status':'ATTEMPT'};self.receipts.append(row)
  req=urllib.request.Request(API+'?'+urllib.parse.urlencode(sorted(complete.items())),headers={'User-Agent':UA,'Accept':'application/json','Accept-Encoding':'identity'})
  self.last=time.monotonic()
  try:
   with self.opener.open(req,timeout=30) as res:
    if res.geturl().split('?')[0]!=API:raise Stop('unexpected redirect')
    row['httpStatus']=res.status
    raw=res.read(MAX_RESPONSE+1)
    if len(raw)>MAX_RESPONSE:raise Stop('API response exceeds fixed byte cap')
  except urllib.error.HTTPError as e:
   row['httpStatus']=e.code;row['status']='HTTP_DENIED_OR_ERROR';row['completedAt']=utc();raise Stop('HTTP status '+str(e.code)+'; no retry or alternate endpoint') from None
  except (urllib.error.URLError,TimeoutError,OSError) as e:
   row['status']='NETWORK_UNAVAILABLE';row['completedAt']=utc();raise Stop('network/API unavailable; no retry or alternate endpoint') from None
  row['completedAt']=utc();row['rawFile']=f'raw/{seq:03d}.json';row['rawSha256']=sha(raw);row['rawBytes']=len(raw);write(self.out/row['rawFile'],raw)
  try:data=json.loads(raw,object_pairs_hook=strictpairs)
  except Exception:row['status']='INVALID_JSON';raise Stop('non-JSON or duplicate-key API response') from None
  row['canonicalSha256']=sha(canon(data));row['apiTimestamp']=data.get('curtimestamp')
  if 'error' in data:
   row['status']='API_ERROR';code=data['error'].get('code','unknown');row['errorCode']=code if isinstance(code,str) and code.isalnum() else 'other';raise Stop('API returned error; no retry or alternative endpoint')
  if data.get('warnings'):
   row['status']='API_WARNING';raise Stop('API warning; scope not silently expanded')
  if not isinstance(data.get('query'),dict) or not isinstance(data.get('curtimestamp'),str):raise Stop('missing expected API query/timestamp')
  row['status']='OK';return data,row
 def categoryinfo(self):
  d,_=self.get('fixed-category-info',{'prop':'info|categoryinfo','titles':'|'.join(ALL)})
  for p in d['query'].get('pages',[]):
   title=p.get('title')
   if title not in ALL:raise Stop('unexpected category identity')
   info=p.get('categoryinfo',{})
   self.categories[title].update({'exists':not p.get('missing',False),'categoryPageId':p.get('pageid'),'categoryinfo':{k:info.get(k) for k in ('size','pages','subcats','files')}})
 def collect_members(self,cat,cap,sub=False):
  rows=self.subcats if sub else self.members;start=len(rows);cont={};seen=set();complete=False;requests=[];last_observed=None
  while len(rows)-start<cap:
   n=min(100,cap-(len(rows)-start));params={'list':'categorymembers','cmtitle':cat,'cmnamespace':'14' if sub else '0','cmtype':'subcat' if sub else 'page','cmprop':'ids|title','cmlimit':str(n),**cont}
   d,r=self.get(('direct-subcategories:' if sub else 'direct-members:')+cat,params);requests.append(r['seq']);last_observed=r['apiTimestamp']
   members=d['query'].get('categorymembers');
   if not isinstance(members,list) or len(members)>n:raise Stop('invalid categorymembers list/cap')
   for m in members:
    if set(m)!={'pageid','ns','title'} or type(m['pageid']) is not int or m['pageid']<1 or type(m['ns']) is not int or m['ns']!=(14 if sub else 0) or not isinstance(m['title'],str) or not m['title']:raise Stop('unexpected category member metadata')
    if m['pageid'] in seen:raise Stop('duplicate within category; live mutation or malformed listing')
    seen.add(m['pageid']);rows.append({**m,'category':cat,'membershipObservedAt':r['apiTimestamp'],'membershipRequestSeq':r['seq']})
   cont=d.get('continue',{})
   if not cont:complete=True;break
   if set(cont)-{'continue','cmcontinue'} or not isinstance(cont.get('cmcontinue'),str):raise Stop('unexpected category continuation')
   if not members:raise Stop('non-progressing category continuation')
  result={'cap':cap,'collected':len(rows)-start,'truncated':not complete,'continuedAtCap':bool(cont),'observedAtLastResponse':last_observed,'requests':requests,'scope':'DIRECT_SUBCATEGORIES_DIAGNOSTIC_ONLY' if sub else ('FOCUSED_DIRECT' if cat in FOCUSED else 'BROAD_DIAGNOSTIC_ONLY')}
  self.categories[cat]['subcategories' if sub else 'members']=result
  if not sub and len(self.members)>MAX_MEMBERS:raise Stop('total membership cap exceeded')
 def revisions(self):
  ids=sorted({m['pageid'] for m in self.members});
  for i in range(0,len(ids),BATCH):
   chunk=ids[i:i+BATCH];params={'prop':'revisions|categories|pageprops|info','pageids':'|'.join(map(str,chunk)),'rvprop':'ids|timestamp','clcategories':'|'.join(ALL),'cllimit':'500','ppprop':'disambiguation'}
   d,r=self.get('bounded-current-revision-and-scope',params)
   pages=d['query'].get('pages');
   if not isinstance(pages,list):raise Stop('missing revision pages array')
   page_ids=set();complete=not bool(d.get('continue'))
   # Filtered category results are capped at 8 per page and 50 pages, so
   # unexpected continuation means no categorical completeness is asserted.
   if not complete:self.continuation_stopped=True
   for p in pages:
    pid=p.get('pageid')
    if type(pid) is not int or pid not in chunk or pid in page_ids or p.get('ns')!=0:raise Stop('unexpected page identity in revision response')
    page_ids.add(pid);rev=p.get('revisions') or []
    if len(rev)>1:raise Stop('more than current revision returned')
    if rev and (not isinstance(rev[0],dict) or set(rev[0])-{'revid','parentid','timestamp'}):raise Stop('unexpected revision property')
    cats=p.get('categories') or []
    if any(c.get('ns')!=14 or c.get('title') not in ALL for c in cats):raise Stop('unexpected category outside scoped filter')
    names=sorted({c['title'] for c in cats});v=rev[0] if rev else {}
    revid=v.get('revid');timestamp=v.get('timestamp')
    self.pages[pid]={'currentTitle':p.get('title'),'revid':revid if type(revid) is int and revid>0 else None,'revisionTimestamp':timestamp if isinstance(timestamp,str) else None,'observedAt':r['apiTimestamp'],'redirect':bool(p.get('redirect',False)),'missing':bool(p.get('missing',False)),'disambiguation':('disambiguation' in (p.get('pageprops') or {})),'categories':names,'categoriesComplete':complete,'revisionRequestSeq':r['seq']}
   if page_ids!=set(chunk):raise Stop('missing page records from revision lookup')
   if not complete:raise Stop('unexpected revision/category continuation; no scope-completeness assumptions')
 def finish(self):
  canonical=[]
  for m in sorted(self.members,key=lambda r:(r['category'],r['pageid'],r['title'])):
   p=self.pages.get(m['pageid']);match=bool(p and p['currentTitle']==m['title']);canonical.append({'source':'enwiktionary','category':m['category'],'ns':m['ns'],'title':m['title'],'pageid':m['pageid'],'revid':p['revid'] if p else None,'revisionTimestamp':p['revisionTimestamp'] if p else None,'observedAt':p['observedAt'] if p else None,'membershipObservedAt':m['membershipObservedAt'],'redirect':p['redirect'] if p else None,'missing':p['missing'] if p else None,'disambiguation':p['disambiguation'] if p else None,'categories':p['categories'] if p else [],'categoriesComplete':p['categoriesComplete'] if p else False,'categoriesScope':list(ALL),'titleMatchesRevisionObservation':match,'membershipRequestSeq':m['membershipRequestSeq'],'revisionRequestSeq':p['revisionRequestSeq'] if p else None})
  raw=b''.join(canon(row)+b'\n' for row in canonical);write(self.out/'snapshot.jsonl',raw)
  subraw=b''.join(canon(row)+b'\n' for row in sorted(self.subcats,key=lambda x:(x['category'],x['pageid'])));write(self.out/'direct-subcategories.jsonl',subraw)
  eligible_metadata=[r for r in canonical if r['category'] in FOCUSED and r['categoriesComplete'] and r['category'] in r['categories'] and r['titleMatchesRevisionObservation'] and r['revid'] and r['revisionTimestamp'] and r['redirect'] is False and r['missing'] is False and r['disambiguation'] is False]
  # Metadata consistency is not lexical eligibility, licensing, or classification!
  self.receipt={'schemaVersion':1,'status':'PARTIAL_OR_BLOCKED' if self.stopped else 'COLLECTED_BOUNDED_RESEARCH_METADATA_ONLY','firstStopReason':self.stopped,'scopeSha256':sha((self.out/'scope.json').read_bytes()),'snapshotSha256':sha(raw),'snapshotRows':len(canonical),'uniquePageIds':len({r['pageid'] for r in canonical}),'uniqueRevisionRecords':sum(bool(p['revid'] and p['revisionTimestamp']) for p in self.pages.values()),'consistentFocusedMembershipRows':len(eligible_metadata),'focusedMembershipRows':sum(r['category'] in FOCUSED for r in canonical),'broadDiagnosticMembershipRows':sum(r['category'] in BROAD for r in canonical),'titleObservationMismatchRows':sum(not r['titleMatchesRevisionObservation'] for r in canonical),'missingOrIncompleteRevisionRows':sum(not r['revid'] or not r['revisionTimestamp'] or not r['categoriesComplete'] for r in canonical),'categoryMembershipMismatchRows':sum(bool(r['categoriesComplete']) and r['category'] not in r['categories'] for r in canonical),'redirectRows':sum(r['redirect'] is True for r in canonical),'disambiguationRows':sum(r['disambiguation'] is True for r in canonical),'directSubcategoriesSha256':sha(subraw),'directSubcategoriesRows':len(self.subcats),'categories':self.categories,'requests':self.receipts,'completedAt':utc(),'limitNote':self.scope['observationLimitation'],'noCandidateGenerated':True}
  jsonfile(self.out/'receipt.json',self.receipt)
  print(json.dumps({k:self.receipt[k] for k in ('status','firstStopReason','scopeSha256','snapshotSha256','snapshotRows','uniquePageIds','uniqueRevisionRecords','consistentFocusedMembershipRows','focusedMembershipRows','broadDiagnosticMembershipRows','titleObservationMismatchRows','missingOrIncompleteRevisionRows','categoryMembershipMismatchRows','redirectRows','disambiguationRows','directSubcategoriesSha256','directSubcategoriesRows','noCandidateGenerated')},ensure_ascii=False))
  print(json.dumps({'categoryAggregates':{k:{x:y for x,y in v.items() if x!='categoryPageId'} for k,v in self.categories.items()}},ensure_ascii=False))
  print('receiptSha256',sha((self.out/'receipt.json').read_bytes()),'logicalHttpRequests',len(self.receipts))

def main():
 p=argparse.ArgumentParser();p.add_argument('out');opt=p.parse_args();out=pathlib.Path(opt.out).resolve();out.mkdir(mode=0o700);os.umask(0o077);c=Collector(out)
 try:
  c.categoryinfo()
  for cat in FOCUSED:c.collect_members(cat,CAP_FOCUSED)
  for cat in BROAD:
   c.collect_members(cat,CAP_BROAD);c.collect_members(cat,CAP_SUBCATEGORIES,sub=True)
  c.revisions()
 except Stop as exc:c.stopped=str(exc)
 except Exception:c.stopped='unexpected local collector exception (no source strings logged)'
 finally:c.finish()
 return int(c.stopped is not None)
if __name__=='__main__':sys.exit(main())
