#!/usr/bin/env python3
"""Offline research RU dictionary: pinned OpenCorpora forms + FrequencyWords.
No legacy dictionary used as an input. Output may not be inside this repository.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import zipfile

from audit_release_dictionary_provenance import ru, load_ps_list

PINS = {
    "dictionary_wheel": "718bac64c73c10c16073a199402657283d9b64c04188b694f6d3e9b0d85440f4",
    "reader_wheel": "4fab6fc097bd176cd783cd8421b757348ea5a460789e53b0f6bb64831380bab5",
    "frequencies": "32dfd94138aea2667ec455dcc8512029e39bd4b8ea70b09410d569b69d511a30",
}
DAWG_PATH = "pymorphy3_dicts_ru/data/words.dawg"
META_PATH = "pymorphy3_dicts_ru/data/meta.json"
ONE = set("абвжикосуя")
STRICT = re.compile(r"^(?:[а-яё]{2,}(?:-[а-яё]{2,})*|[а-яё]-(?:[а-яё]{2,}))$")

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in PINS:
        parser.add_argument("--"+name.replace("_","-"),type=Path,required=True)
    parser.add_argument("--builder",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--receipt",type=Path,required=True)
    parser.add_argument("--no-padding",action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    inputs = [getattr(args,name) for name in PINS]+[args.builder]
    outputs = [args.out,args.receipt]
    if len({x.resolve() for x in outputs}) != len(outputs):
        parser.error("output paths must differ")
    for out in outputs:
        if out.resolve().is_relative_to(root) or out.exists() or any(
            out.resolve()==inp.resolve() for inp in inputs
        ):
            parser.error("outputs must be new paths outside the repository")
    for name,expected in PINS.items():
        if digest(getattr(args,name)) != expected:
            parser.error(f"unexpected SHA-256 for {name}")
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        with zipfile.ZipFile(args.dictionary_wheel) as z:
            dawg=tmp/"words.dawg"
            dawg.write_bytes(z.read(DAWG_PATH))
            meta=dict(json.loads(z.read(META_PATH)))
        if meta.get("source")!="opencorpora.org" or str(meta.get("source_revision"))!="417150":
            parser.error("unexpected OpenCorpora source metadata")
        # Use only the hash-checked reader wheel, no install or network call.
        sys.path.insert(0,str(args.reader_wheel.resolve()))
        from dawg_python import RecordDAWG
        words=RecordDAWG(">HH").load(dawg)
        forms=set()
        records=0
        for word in words.iterkeys():
            records+=1
            if len(word)<=32 and (word in ONE or STRICT.fullmatch(word)):
                forms.add(word)
        forms_file=tmp/"forms.txt"
        forms_file.write_text("\n".join(sorted(forms))+"\n",encoding="cp1251")
        form_hash=digest(forms_file)
        code=args.builder.read_text(encoding="utf-8-sig")
        values,stats=ru(forms_file,args.frequencies,load_ps_list(code,"modernRuWords"),
                        set(load_ps_list(code,"blockedTyposRu")))
    ranked=sorted(values.items(),key=lambda x:(-x[1],x[0]))[:450000]
    if args.no_padding:
        ranked=[(w,n) for w,n in ranked if n!=1]
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with args.out.open("xb") as fd:
        with gzip.GzipFile(filename="",fileobj=fd,mode="wb",mtime=0) as f:
            for word,count in ranked:
                f.write(f"{word} {count}\n".encode())
    result={"status":"research_only","inputs":{**PINS,"builder":digest(args.builder)},
        "source_revision":meta["source_revision"],"dawg_records":records,
        "distinct_forms":len(forms),"forms_sha256":form_hash,"stats":stats,
        "words":len(ranked),"output_bytes":args.out.stat().st_size,
        "output_sha256":digest(args.out),"no_padding":args.no_padding}
    args.receipt.parent.mkdir(parents=True,exist_ok=True)
    with args.receipt.open("x",encoding="utf-8") as f:
        json.dump(result,f,indent=2,sort_keys=True)
        f.write("\n")
    print(json.dumps(result,sort_keys=True))
if __name__=="__main__":
    main()
