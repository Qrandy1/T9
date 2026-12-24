#!/usr/bin/env python3
"""Build a private T9RM from an exact train-only clean RU dictionary receipt."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

from build_ru_morphology_pilot import PINS as OLD_PINS
from build_train_only_dictionaries import (PINS as LEXICAL_PINS, MODES, ROOT, canonical,
                                            check, check_private, digest, read_json)
PINS={k:v for k,v in OLD_PINS.items() if k!="dictionary"}
FREQ_BUILDER_SHA="982f43436876c7babb6157dae88b49ebb28c0b9d9b6cc22067b9da832a41f7da"
OLD_DICTIONARY_SHA=OLD_PINS["dictionary"]
MAX_GZ=245*1024


def validate_dictionary(rec, dictionary):
    check(rec.get("status")=="diagnostic_only_not_release" and rec.get("mode") in MODES,
          "unknown diagnostic dictionary receipt")
    check(rec.get("builder_sha256")==FREQ_BUILDER_SHA and rec.get("lexical_inputs")==LEXICAL_PINS,
          "not the pinned train-only dictionary builder/source")
    for field in ("frequencywords_used","legacy_dictionary_used","positive_legacy_overlays_used","validation_read",
                  "model_training_allowed","production_replacement_allowed","distribution_allowed"):
        check(rec.get(field) is False,"dictionary receipt is not clean local-only")
    meta=rec["outputs"]["ru"]
    check(set(meta)=={"bytes","sha256","words"} and type(meta["words"]) is int and 0<meta["words"]<=450000,
          "invalid RU dictionary metadata")
    check(dictionary.is_file() and not dictionary.is_symlink() and dictionary.stat().st_size==meta["bytes"]
          and digest(dictionary)==meta["sha256"] and meta["sha256"]!=OLD_DICTIONARY_SHA,
          "dictionary bytes differ from receipt or legacy comparator")
    if rec["mode"]=="synthetic-unpc-large-pilot":
        check(rec.get("dictionary_scope_sha256") is None,"synthetic receipt must not use real scope")
    else:
        scope=rec.get("dictionary_scope_sha256")
        check(isinstance(scope,str) and len(scope)==64 and all(c in "0123456789abcdef" for c in scope)
              and scope!="0"*64,"missing real dictionary admission pin")
    return meta


def scope_expected(rec, pin, meta):
    return {"schema_version":1,"scope":"private-clean-ru-morphology-diagnostic",
            "dictionary_receipt_sha256":pin,"ru_dictionary_sha256":meta["sha256"],
            "g2_receipt_sha256":rec["g2_receipt_sha256"],"train_sha256":rec["train_sha256"],
            "dictionary_scope_sha256":rec["dictionary_scope_sha256"],"pinned_morphology_inputs":PINS,
            "morphology_diagnostic_allowed":True,"model_training_allowed":False,
            "production_replacement_allowed":False,"distribution_allowed":False}


def inspect_raw(raw):
    fmt="<4sHHiiiiii"; header_bytes=struct.calcsize(fmt)
    check(len(raw)>=header_bytes,"truncated T9RM")
    magic,version,paradigms,nouns,adjs,stems,verbs,string_bytes,reserved=struct.unpack_from(fmt,raw)
    check(magic==b"T9RM" and version==1 and reserved==0 and
          all(n>0 for n in (paradigms,nouns,adjs,stems,verbs,string_bytes)),
          "unexpected T9RM header")
    check(len(raw)==header_bytes+string_bytes+nouns*4+adjs+stems*3+verbs*3,
          "T9RM section byte count mismatch")
    sections=raw[header_bytes:header_bytes+string_bytes].decode("utf-8").split("\x00")
    check(len(sections)==5,"unexpected T9RM string section count")
    for section,count in zip(sections,(paradigms,nouns,adjs,stems,verbs)):
        check(len(section.split("\n"))==count,"T9RM count disagrees with section")
    return {"paradigms":paradigms,"nouns":nouns,"adjectives":adjs,"verb_stems":stems,"exact_verbs":verbs}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dictionary-dir",required=True,type=Path)
    parser.add_argument("--dictionary-receipt-sha256",required=True)
    for k in PINS:
        parser.add_argument("--"+k.replace("_","-"),required=True,type=Path)
    parser.add_argument("--scope",type=Path)
    parser.add_argument("--scope-sha256")
    parser.add_argument("--out",required=True,type=Path)
    a=parser.parse_args()
    dr=check_private(a.dictionary_dir);out=check_private(a.out)
    check(not out.exists() and not out.is_relative_to(dr),"output must be new private sibling")
    receipt=dr/"dictionary_receipt.json";dictionary=dr/"ru_dict.txt.gz"
    rec=read_json(receipt,a.dictionary_receipt_sha256)
    meta=validate_dictionary(rec,dictionary)
    if rec["mode"]=="synthetic-unpc-large-pilot":
        check(a.scope is None and a.scope_sha256 is None,"synthetic mode must not consume real approval")
        scope_pin=None
    else:
        check(a.scope is not None and a.scope_sha256 is not None,"real RU morphology diagnostic needs separate owner approval")
        check_private(a.scope)
        check(read_json(a.scope,a.scope_sha256)==scope_expected(rec,a.dictionary_receipt_sha256,meta),
              "morphology scope mismatch")
        scope_pin=a.scope_sha256
    for k,pin in PINS.items():
        check(digest(getattr(a,k))==pin,"unexpected pinned morphology input hash")
    with tempfile.TemporaryDirectory() as temp:
        temp=Path(temp);env_dir=temp/"env"
        wheel_args=[str(getattr(a,k).resolve()) for k in ("pymorphy","dict_wheel","dawg","setuptools")]
        subprocess.run([sys.executable,"-m","pip","install","--no-index","--no-deps","--target",str(env_dir),*wheel_args],
                       check=True,cwd=temp)
        work=temp/"build";(work/"scripts").mkdir(parents=True);(work/"data").mkdir()
        shutil.copyfile(a.builder,work/"scripts/build_ru_morph.py")
        shutil.copyfile(dictionary,work/"data/ru_dict.txt.gz")
        check(digest(work/"data/ru_dict.txt.gz")==meta["sha256"] and digest(work/"scripts/build_ru_morph.py")==PINS["builder"],
              "staged inputs changed")
        env={k:v for k,v in os.environ.items() if not k.startswith("PYTHON")}
        env.update({"PYTHONPATH":str(env_dir),"PYTHONHASHSEED":"0","PYTHONNOUSERSITE":"1"})
        subprocess.run([sys.executable,"-B",str(work/"scripts/build_ru_morph.py")],check=True,cwd=work,env=env)
        raw=gzip.decompress((work/"data/ru_morph.bin.gz").read_bytes())
    counts=inspect_raw(raw);gz=gzip.compress(raw,compresslevel=9,mtime=0)
    check(len(gz)<=MAX_GZ,"T9RM gzip budget exceeded")
    check(digest(receipt)==a.dictionary_receipt_sha256 and digest(dictionary)==meta["sha256"],"input changed during build")
    for k,pin in PINS.items():check(digest(getattr(a,k))==pin,"pinned morphology input changed")
    out.mkdir(mode=0o700,parents=True,exist_ok=False)
    (out/"ru_morph.bin.gz").write_bytes(gz)
    result={"status":"diagnostic_only_not_release","mode":rec["mode"],
            "dictionary_receipt_sha256":a.dictionary_receipt_sha256,
            "ru_dictionary_sha256":meta["sha256"],"g2_receipt_sha256":rec["g2_receipt_sha256"],
            "train_sha256":rec["train_sha256"],"morphology_scope_sha256":scope_pin,
            "morphology_inputs":PINS,"builder_sha256":digest(Path(__file__)),
            "no_legacy_neural_or_embedding":True,"modern_dict_used":False,"frequencywords_used":False,
            "validation_read":False,"pythonhashseed":0,"python":sys.version.split()[0],
            "zlib":zlib.ZLIB_RUNTIME_VERSION,"raw_sha256":hashlib.sha256(raw).hexdigest(),
            "raw_bytes":len(raw),"gzip_sha256":hashlib.sha256(gz).hexdigest(),"gzip_bytes":len(gz),
            "counts":counts,"model_training_allowed":False,"production_replacement_allowed":False,
            "distribution_allowed":False}
    (out/"morphology_receipt.json").write_bytes(canonical(result))
    print(canonical(result).decode(),end="")


if __name__=="__main__":
    main()
