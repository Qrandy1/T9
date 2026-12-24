import argparse, gzip, hashlib, json, re
from pathlib import Path

def load_ps_list(code,name):
 m=re.search(r'\$'+re.escape(name)+r'\s*=\s*@\(\s*(.*?)\n\)',code,re.S)
 if not m: raise ValueError(f'list {name} not found')
 return [a if a else b for a,b in re.findall(r"'([^']*)'|\"([^\"]*)\"",m.group(1))]
def freq_rows(path):
 with path.open(encoding='utf-8-sig',errors='replace') as f:
  for line in f:
   w,sep,n=line.rstrip('\r\n').rpartition(' ')
   if not sep: continue
   try: n=int(n.strip())
   except ValueError: continue
   w=w.strip().lower()
   if n>0: yield w,n

def ru(morphpath,freqpath,modern,blocked):
 one=set('абвжикосуя'); strict=re.compile(r'^(?:[а-яё]{2,}(?:-[а-яё]{2,})*|[а-яё]-(?:[а-яё]{2,}))$'); repeat=re.compile(r'(.)\1\1'); novowel=re.compile(r'^[^аеёиоуыэюя]+$')
 morph_list=[];morph_set=set()
 with morphpath.open(encoding='cp1251',errors='replace') as f:
  for line in f:
   w=line.strip().lower()
   if 0<len(w)<=32 and (len(w)==1 and w in one or strict.fullmatch(w)) and w not in morph_set:
    morph_set.add(w);morph_list.append(w)
 d={};inter=extra=0
 for w,n in freq_rows(freqpath):
  if not w or len(w)>32 or w in blocked or not(len(w)==1 and w in one or strict.fullmatch(w)):continue
  if w in morph_set and n>=2:
   if w not in d: inter+=1
   d[w]=max(d.get(w,0),n)
  elif w not in morph_set and n>=2500 and len(w)>=3 and not repeat.search(w) and not novowel.fullmatch(w):
   if w not in d: extra+=1
   d[w]=max(d.get(w,0),n)
 modern_added=0
 for w in modern:
  w=w.strip().lower()
  if w not in d:modern_added+=1
  d[w]=max(d.get(w,0),4500)
 need=450000-len(d);padded=0
 if need>0:
  remain=[w for w in morph_list if w not in d and len(w)<=22 and w not in blocked]
  if len(remain)<=need:
   inds=range(len(remain))
  else:
   step=len(remain)/need;inds=(min(len(remain)-1,int(k*step)) for k in range(need))
  for idx in inds:
   w=remain[idx]
   if w not in d:d[w]=1;padded+=1
 return d,{'morph_valid':len(morph_set),'intersection':inter,'high_frequency_extra':extra,'modern_added':modern_added,'padded':padded}

def en(alphapath,freqpath,contractions,blocked):
 with alphapath.open(encoding='utf-8-sig',errors='replace') as f:
  alpha={w for line in f if 0<len(w:=line.strip().lower())<=28}
 enre=re.compile(r"^[a-z]+(?:'[a-z]+)?$");repeat=re.compile(r'(.)\1\1');novowel=re.compile(r'^[^aeiouy]+$');skip={'nth','hmm','shh','brr','tsk'};d={}
 for w,n in freq_rows(freqpath):
  if not w or len(w)>28 or w in blocked:continue
  if len(w)==1:
   if w not in {'a','i'}:continue
  else:
   if not enre.fullmatch(w) or repeat.search(w):continue
   if len(w)>=3 and novowel.fullmatch(w) and w not in skip:continue
   ap=w.find("'")
   if ap>0:
    if w[:ap] not in alpha and n<500:continue
   elif w not in alpha and n<2500:continue
  d[w]=max(d.get(w,0),n)
 broken={'didn','doesn','isn','aren','wasn','weren','haven','hasn','hadn','couldn','wouldn','shouldn','mustn','needn','ve','ll','d'}
 transfer={"don't":'don',"can't":'can',"won't":'won',"didn't":'didn',"doesn't":'doesn',"isn't":'isn',"aren't":'aren',"wasn't":'wasn',"weren't":'weren',"haven't":'haven',"hasn't":'hasn',"hadn't":'hadn',"couldn't":'couldn',"wouldn't":'wouldn',"shouldn't":'shouldn',"mustn't":'mustn',"needn't":'needn',"it's":'it',"that's":'that',"i'm":'i',"you're":'you',"they're":'they'}
 before=len(d)
 for w in contractions:
  w=w.strip().lower();boost=50000;stem=transfer.get(w)
  if stem in d:
   n=d[stem]
   if stem=='don':boost=max(boost,n);d['don']=min(n,40000)
   elif stem in broken:boost=max(boost,n)
   else:boost=max(boost,n//2)
  d[w]=max(d.get(w,0),boost)
 for w in broken:d.pop(w,None)
 raw_count=len(d);d=dict(sorted(d.items(),key=lambda x:(-x[1],x[0]))[:120000]);return d,{'alpha_valid':len(alpha),'before_contractions':before,'before_limit':raw_count}

def compare(root, upstream):
 code=(root/'scripts/build_dicts.ps1').read_text(encoding='utf-8-sig'); result={}
 for lang,build,args in [('ru',ru,[upstream/'russian.txt',upstream/'ru_full.txt',load_ps_list(code,'modernRuWords'),set(load_ps_list(code,'blockedTyposRu'))]),('en',en,[upstream/'words_alpha.txt',upstream/'en_full.txt',load_ps_list(code,'essentialContractions'),set(load_ps_list(code,'blockedTyposEn'))])]:
  d,stats=build(*args);rebuilt=''.join(f'{w} {n}\n' for w,n in sorted(d.items(),key=lambda x:(-x[1],x[0]))).encode(); actual=gzip.decompress((root/f'data/{lang}_dict.txt.gz').read_bytes()); actual_rows={w:int(n) for w,n in (line.rsplit(' ',1) for line in actual.decode('utf-8-sig').splitlines())}
  overlap=d.keys()&actual_rows.keys();same=sum(d[w]==actual_rows[w] for w in overlap)
  freq=dict(freq_rows(upstream/f'{lang}_full.txt'));freq_overlap=actual_rows.keys()&freq.keys();freq_equal=sum(actual_rows[w]==freq[w] for w in freq_overlap);freq_equal_nontrivial=sum(actual_rows[w]==freq[w] and freq[w]>1 for w in freq_overlap)
  result[lang]={'source_counts':stats,'shipped_rows':len(actual_rows),'rebuilt_rows':len(d),'overlap':len(overlap),'same_word_and_frequency':same,'actual_only':len(actual_rows.keys()-d.keys()),'rebuilt_only':len(d.keys()-actual_rows.keys()),'same_uncompressed_bytes':rebuilt==actual,'shipped_raw_sha256':hashlib.sha256(actual).hexdigest(),'rebuilt_raw_sha256':hashlib.sha256(rebuilt).hexdigest(),'frequency_source_overlap':len(freq_overlap),'frequency_source_exact_count':freq_equal,'frequency_source_exact_count_gt1':freq_equal_nontrivial}
 return result
if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Reproduce shipped dictionaries from pinned local upstream inputs; no downloads or writes.")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--upstream-dir", type=Path, required=True)
    args = parser.parse_args()
    lock = json.loads((args.root / "docs/RELEASE_PROVENANCE_LOCK.json").read_text())
    spec = lock["dictionaryReproduction"]
    checks = [(args.root / spec["builder"], spec["builderSha256"])]
    checks.extend((args.upstream_dir / name, source["sha256"]) for name, source in spec["sources"].items())
    for path, expected in checks:
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            parser.exit(1, f"Input hash mismatch: {path.name}\n")
    result = compare(args.root, args.upstream_dir)
    print(json.dumps(result, indent=2, ensure_ascii=False))
    raise SystemExit(0 if all(row["same_uncompressed_bytes"] and row["shipped_raw_sha256"] == spec["results"][lang]["shipped_raw_sha256"] for lang, row in result.items()) else 1)
