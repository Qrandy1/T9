#!/usr/bin/env python3
"""Build bounded starter suggestions from actual admitted G2 train families only."""
import argparse, hashlib, json, re, sqlite3, tempfile
from pathlib import Path
from collections import Counter

RU=re.compile(r"[а-яё]+(?:-[а-яё]+)*\Z")
EN=re.compile(r"[a-z]+(?:['-][a-z]+)*\Z")
LIMITS={2:{"ru":600,"en":400},3:{"ru":120,"en":100}}
MIN_FAMILIES=3
MAX_SUCCESSORS=10

def sha(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def lang(w):
    if RU.fullmatch(w):return "ru"
    if EN.fullmatch(w):return "en"
    return None

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train",type=Path,required=True)
    parser.add_argument("--g3-receipt",type=Path,required=True)
    parser.add_argument("--g3-sha256",required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    if args.out.exists() or args.out.resolve().is_relative_to(root):
        parser.error("output must be a new directory outside the repository")
    if sha(args.g3_receipt)!=args.g3_sha256:
        parser.error("G3 receipt SHA mismatch")
    g=json.loads(args.g3_receipt.read_bytes())
    if (g.get("stage")!="G3" or g.get("status")!="complete" or
        g.get("production_replacement_allowed") is not False or
        g.get("training_allowed") is not False):
        parser.error("not a supported diagnostic G3 receipt")
    if args.train.stat().st_size!=g["input"]["train_bytes"] or sha(args.train)!=g["train_sha256"]:
        parser.error("train input mismatch")
    receipt=build_verified_train(args.train,args.out,g["train_sha256"],g["train_counts"],
                                 {"g3_receipt_sha256":args.g3_sha256},
                                 lambda:sha(args.g3_receipt)==args.g3_sha256)
    print(json.dumps(receipt,sort_keys=True))

def build_verified_train(train,out,train_sha256,declared,upstream,recheck):
    """Existing ranking from a caller-verified train. Not an admission API.

    Wrapper verifies the actual native G3 or strict mixed G2 receipt first.
    Historical G3 CLI below keeps its prior receipt schema and checks.
    """
    if out.exists() or out.resolve().is_relative_to(Path(__file__).resolve().parents[1]):
        raise ValueError("output must be a new directory outside the repository")
    if sha(train)!=train_sha256 or not recheck():
        raise ValueError("verified train/receipt changed before builder")
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        db=sqlite3.connect(Path(temp)/"edges.sqlite")
        db.execute("PRAGMA cache_size=-8192")
        db.execute("PRAGMA temp_store=FILE")
        db.execute("""CREATE TABLE edges(n INTEGER,lang TEXT,context TEXT,nxt TEXT,
                   family TEXT,cnt INTEGER,PRIMARY KEY(n,lang,context,nxt,family)) WITHOUT ROWID""")
        docs=0;counts=Counter()
        with train.open(encoding="utf-8") as f:
            for line in f:
                obj=json.loads(line)
                if obj.get("split")!="train" or not obj.get("family_id"):
                    raise ValueError("not a train row with family identity")
                docs+=1
                family=obj["family_id"]
                runs=obj["token_runs"]
                local=Counter()
                for run in runs:
                    for w in run:
                        l=lang(w)
                        if l:counts[l]+=1
                    for n in (2,3):
                        for i in range(len(run)-n+1):
                            seq=run[i:i+n];l=lang(seq[0])
                            if not l or any(lang(w)!=l or len(w)>32 for w in seq):continue
                            local[n,l,"\t".join(seq[:-1]),seq[-1]]+=1
                db.executemany("""INSERT INTO edges VALUES(?,?,?,?,?,?)
                    ON CONFLICT DO UPDATE SET cnt=cnt+excluded.cnt""",
                    [(n,l,ctx,w,family,c) for (n,l,ctx,w),c in local.items()])
                if docs%2000==0:db.commit()
        db.commit()
        actual={"ru":counts["ru"],"en":counts["en"],"total":sum(counts.values())}
        if docs!=declared["records"] or actual!=declared["lexical_tokens"]:
            raise ValueError(f"train count mismatch: docs={docs}, tokens={actual}")
        db.execute("""CREATE TEMP TABLE eligible AS SELECT n,lang,context,nxt,
                    COUNT(*) AS families,SUM(cnt) AS count FROM edges
                    GROUP BY n,lang,context,nxt HAVING COUNT(*)>=?""",(MIN_FAMILIES,))
        db.execute("""CREATE TEMP TABLE ranked AS SELECT *,ROW_NUMBER() OVER
            (PARTITION BY n,lang,context ORDER BY families DESC,count DESC,nxt) AS rank
            FROM eligible""")
        db.execute("CREATE INDEX rank_lookup ON ranked(n,lang,context,rank)")
        results={};reports={}
        for n in (2,3):
            result={};report={}
            for l,cap in LIMITS[n].items():
                keys=[row[0] for row in db.execute("""SELECT context FROM ranked
                    WHERE n=? AND lang=? AND rank<=? GROUP BY context
                    ORDER BY SUM(families) DESC,SUM(count) DESC,context LIMIT ?""",
                    (n,l,MAX_SUCCESSORS,cap))]
                for ctx in keys:
                    # Same-script key identity ensures RU/EN cannot collide.
                    if ctx in result:raise ValueError("duplicate language context")
                    result[ctx]=[row[0] for row in db.execute("""SELECT nxt FROM ranked
                        WHERE n=? AND lang=? AND context=? AND rank<=? ORDER BY rank""",
                        (n,l,ctx,MAX_SUCCESSORS))]
                report[l]={"contexts":len(keys),"edges":sum(len(result[k]) for k in keys)}
            results[n]=result;reports[n]=report
        db.close()
    if sha(train)!=train_sha256 or not recheck():
        raise ValueError("input changed during run")
    out.mkdir()
    outputs={}
    for n,name in [(2,"bigrams.json"),(3,"starter_trigrams.json")]:
        p=out/name
        p.write_text(json.dumps(results[n],ensure_ascii=False,sort_keys=True,indent=2)+"\n",encoding="utf-8")
        outputs[name]={"sha256":sha(p),"bytes":p.stat().st_size}
    receipt={"status":"research_only","train_sha256":train_sha256,
        **upstream,"docs":docs,"tokens":actual,
        "min_independent_families":MIN_FAMILIES,"max_successors":MAX_SUCCESSORS,
        "limits":LIMITS,"results":reports,"outputs":outputs}
    (out/"receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    return receipt

if __name__=="__main__":
    main()
