#!/usr/bin/env python3
"""Offline RU morphology reconstruction without historical embeddings/weights."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zlib

PINS = {
    "dictionary": "3ccf07bc19adcb407d2bf8f4c1c085a12b97a6ae923a6b4603f9e832077ce6c1",
    "builder": "bfd46b974043ef69a45ca451bdadf04b85928ceb6ad311ebecd40b96591dbbbe",
    "pymorphy": "0254317c02ce3ea17e080b7fc9d675e44662b3a5296bae68605b7a41d25b36c3",
    "dict_wheel": "718bac64c73c10c16073a199402657283d9b64c04188b694f6d3e9b0d85440f4",
    "dawg": "4fab6fc097bd176cd783cd8421b757348ea5a460789e53b0f6bb64831380bab5",
    "setuptools": "ca140b45d5325a9478f880e351484f62fef15f336462e449ca0c03c873d589c2",
}

def sha(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file,"sha256").hexdigest()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for name in PINS:
        parser.add_argument("--"+name.replace("_","-"),type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--receipt",type=Path,required=True)
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    inputs=[getattr(args,name) for name in PINS]
    outputs=(args.out,args.receipt)
    if outputs[0].resolve()==outputs[1].resolve() or any(
        out.exists() or out.resolve().is_relative_to(root) or any(
            out.resolve()==inp.resolve() for inp in inputs) for out in outputs
    ):
        parser.error("output must be two new distinct paths outside the repository")
    for name,expected in PINS.items():
        if sha(getattr(args,name))!=expected:
            parser.error(f"unexpected SHA-256 for {name}")
    with tempfile.TemporaryDirectory() as temp:
        temp=Path(temp)
        env_dir=temp/"env"
        wheel_args=[str(getattr(args,name).resolve()) for name in
                    ("pymorphy","dict_wheel","dawg","setuptools")]
        subprocess.run([sys.executable,"-m","pip","install","--no-index","--no-deps",
                        "--target",str(env_dir),*wheel_args],check=True,cwd=temp)
        work=temp/"build"
        (work/"scripts").mkdir(parents=True)
        (work/"data").mkdir()
        shutil.copyfile(args.builder,work/"scripts/build_ru_morph.py")
        shutil.copyfile(args.dictionary,work/"data/ru_dict.txt.gz")
        # No modern_dict, embeddings, neural_lm, original ru_morph, or other
        # historical resource exists in this isolated build tree.
        env={k:v for k,v in os.environ.items() if not k.startswith("PYTHON")}
        env.update({"PYTHONPATH":str(env_dir),"PYTHONHASHSEED":"0","PYTHONNOUSERSITE":"1"})
        subprocess.run([sys.executable,"-B",str(work/"scripts/build_ru_morph.py")],
                       check=True,cwd=work,env=env)
        raw=gzip.decompress((work/"data/ru_morph.bin.gz").read_bytes())
    # Canonicalize time in gzip header. Engine format and raw bytes are unchanged.
    gz=gzip.compress(raw,compresslevel=9,mtime=0)
    if raw[:4]!=b"T9RM" or len(gz)>245*1024:
        raise ValueError("unexpected T9RM format or budget")
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with args.out.open("xb") as f:
        f.write(gz)
    receipt={"status":"research_only","inputs":PINS,"no_legacy_neural_or_embedding":True,
             "modern_dict_used":False,"pythonhashseed":0,"python":sys.version.split()[0],
             "zlib":zlib.ZLIB_RUNTIME_VERSION,"raw_sha256":hashlib.sha256(raw).hexdigest(),
             "raw_bytes":len(raw),"gzip_sha256":hashlib.sha256(gz).hexdigest(),"gzip_bytes":len(gz)}
    args.receipt.parent.mkdir(parents=True,exist_ok=True)
    with args.receipt.open("x",encoding="utf-8") as f:
        json.dump(receipt,f,sort_keys=True,indent=2);f.write("\n")
    print(json.dumps(receipt,sort_keys=True))
if __name__=="__main__":
    main()
