#!/usr/bin/env python3
"""Build a research-only EN dictionary from independently licensed inputs.
No legacy membership or legacy count is used. Inputs must be supplied locally.
"""
import argparse, gzip, hashlib, json, re, tempfile
from audit_release_dictionary_provenance import en
from pathlib import Path

PINNED_SCOWL = {
    "us": "4ff7e0b6d86763e1e042ffd746e94cdf4432618702deac303a1669e2a838db04",
    "gb": "82b22843c9958a1efac291e0ea7dbef22ce227dd4e5ca0fd84043cbc62e0a4f1",
}
PINNED_FW = "7fea67ab954e2c01df6c608c9826e594cf36f8823b3243554f88245fb75dc506"

WORD = re.compile(r"[a-z]+(?:'[a-z]+)?")
REPEAT = re.compile(r"(.)\1\1")
NO_VOWEL = re.compile(r"[^aeiouy]+")
EXCEPTIONS = {"nth", "hmm", "shh", "brr", "tsk"}

def valid(w):
    return (0 < len(w) <= 28 and (w in {"a", "i"} if len(w) == 1 else
        bool(WORD.fullmatch(w)) and not REPEAT.search(w) and
        (len(w) < 3 or not NO_VOWEL.fullmatch(w) or w in EXCEPTIONS)))

def list_from_ps(path, name):
    text = path.read_text(encoding="utf-8-sig")
    match = re.search(r'\$'+re.escape(name)+r'\s*=\s*@\(\s*(.*?)\n\)',text,re.S)
    if not match:
        raise ValueError(f"missing list {name}")
    return [a or b for a,b in re.findall(r"'([^']*)'|\"([^\"]*)\"",match[1])]

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--us",type=Path,required=True)
    p.add_argument("--gb",type=Path,required=True)
    p.add_argument("--mode",choices=("clean-counts","frequencywords"),required=True)
    p.add_argument("--counts",type=Path,required=True,help="Clean G3 training-only en_dict.txt.gz or pinned FrequencyWords en_full.txt")
    p.add_argument("--counts-sha256",help="Required for clean-counts mode; expected admitted G3 bytes")
    p.add_argument("--builder",type=Path,required=True,help="Existing project rules for contractions and prohibited typos")
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--receipt",type=Path,required=True)
    args=p.parse_args()
    root = Path(__file__).resolve().parents[1]
    for output in (args.out, args.receipt):
        if output.resolve().is_relative_to(root):
            p.error("research output must be outside this repository")
    if args.out.resolve() == args.receipt.resolve() or any(
        out.resolve() == src.resolve() for out in (args.out,args.receipt)
        for src in (args.us,args.gb,args.counts,args.builder)
    ):
        p.error("outputs must be distinct from inputs")
    if args.out.exists() or args.receipt.exists():
        p.error("refusing to overwrite an existing output")
    for name, expected in PINNED_SCOWL.items():
        if digest(getattr(args,name)) != expected:
            p.error(f"unexpected SHA-256 for SCOWL {name}")
    expected = PINNED_FW if args.mode == "frequencywords" else args.counts_sha256
    if not expected or digest(args.counts) != expected:
        p.error("missing or mismatched frequency source digest")
    blocked=set(list_from_ps(args.builder,"blockedTyposEn"))
    essential=list_from_ps(args.builder,"essentialContractions")
    words={w.strip().lower() for f in (args.us,args.gb) for w in f.read_text(encoding="utf-8").splitlines()}
    if args.mode == "frequencywords":
        # Reuse the existing independent Python replica of the production builder.
        # This retains the known thresholds and contraction handling unchanged.
        with tempfile.TemporaryDirectory() as tmp:
            alpha=Path(tmp)/"scowl.txt"
            alpha.write_text("\n".join(sorted(words))+"\n",encoding="utf-8")
            values,stats=en(alpha,args.counts,essential,blocked)
    else:
        words={w for w in words|set(essential) if valid(w) and w not in blocked}
        counts={}
        with gzip.open(args.counts,"rt",encoding="utf-8") as f:
            for i,line in enumerate(f,1):
                w,n=line.rstrip("\n").rsplit(" ",1)
                n=int(n)
                if n<1 or w in counts:
                    raise ValueError(f"invalid or duplicate frequency line {i}")
                counts[w]=n
        values={w:counts.get(w,1) for w in words}
        stats={"observed_in_training":sum(w in counts for w in words),
            "default_weight_1":sum(w not in counts for w in words)}
    rows=sorted(values.items(),key=lambda kv:(-kv[1],kv[0]))
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with args.out.open("wb") as fd:
        with gzip.GzipFile(filename="",fileobj=fd,mode="wb",mtime=0) as f:
            for w,n in rows:
                f.write(f"{w} {n}\n".encode())
    receipt={"status":"research_only","mode":args.mode,"stats":stats,"inputs":{k:digest(getattr(args,k)) for k in ("us","gb","counts","builder")},
        "output_sha256":digest(args.out),"words":len(rows),"output_bytes":args.out.stat().st_size,
        "max_count":rows[0][1] if rows else 0}
    args.receipt.parent.mkdir(parents=True,exist_ok=True)
    args.receipt.write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(receipt,sort_keys=True))
if __name__=="__main__":
    main()
