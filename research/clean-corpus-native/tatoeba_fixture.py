"""Generate only artificial Tatoeba 4-field text / 2-field base BZ2 files."""
from __future__ import annotations
import argparse
import bz2
import hashlib
from pathlib import Path
import sys

import intake as i
import tatoeba_pilot as p
from make_fixtures import text_for


def member(root, role, chunks):
    path = p.MEMBERS[role][0]
    decoded_sha = hashlib.sha256()
    decoded_size = 0
    with bz2.open(root/path, "xb") as out:
        for chunk in chunks:
            decoded_sha.update(chunk)
            decoded_size += len(chunk)
            out.write(chunk)
    size, sha = i.file_digest(root/path)
    return {"path":path, "bytes":size,"sha256":sha,
            "decoded_bytes":decoded_size,"decoded_sha256":decoded_sha.hexdigest(),
            "url":"https://example.invalid/fixture/"+path,
            "index_last_modified":"2000-01-01 00:00",
            "index_before":{"bytes":size,"last_modified":"2000-01-01 00:00"},
            "index_after":{"bytes":size,"last_modified":"2000-01-01 00:00"},"retrieved_at_utc":None,
            "http_last_modified":None,"etag":None}


def row(sid, lang, text, stamp=p.FIXTURE_DATE):
    return f"{sid}\t{lang}\t{text}\t{stamp}\n".encode("utf-8")


def base(sid, parent):
    return f"{sid}\t{parent}\n".encode("ascii")


def generate(root, per_language=128, words=32):
    i.check(type(per_language) is int and 24<=per_language<=100_000 and 16<=words<=128,
            "invalid fixture scale")
    root = p.private_path(root)
    with i.safe_directory(root.parent):
        root.mkdir(mode=0o700,exist_ok=False)
    for lang in ("rus","eng"):
        (root/lang).mkdir(mode=0o700)
    (root/"license-evidence.txt").write_bytes(i.FIXTURE_LICENSE)
    manifest = {"schema_version":1,"mode":p.SYN,"source_id":p.FIXTURE,
                "generation":"fixture-2000-01-01","g0_packet":p.G0,
                "license_expression":"LicenseRef-SyntheticOnly","license_urls":[],
                "license_evidence":{"path":"license-evidence.txt","bytes":len(i.FIXTURE_LICENSE),
                                    "sha256":p.hash_bytes(i.FIXTURE_LICENSE)},
                "members":{}}

    for index,(lang,code) in enumerate((("ru","rus"),("en","eng"))):
        offset=p.FIXTURE_ID+index*1_000_000
        # All source texts are invented, including examples of rejected shapes.
        bad = [("missing",text_for(8001,lang,words)),("unknown",text_for(8002,lang,words)),
               ("translation",text_for(8003,lang,words)),
               ("identifier","private example fake@example.invalid"),
               ("quote",'"invented quote illustrative only"'),
               ("personal","my name is artificial example"),
               ("short","hi" if lang=="en" else "да"),
               ("script","漢字 artificial example")]
        # Distinct sentence ID, exact same text as first record (G2 must dedup).
        def texts():
            for k in range(per_language):
                yield row(offset+k,code,text_for(k,lang,words))
            yield row(offset+per_language,code,text_for(0,lang,words))
            # A near duplicate with one changed leading token.
            words0=text_for(1,lang,words).split()
            words0[0]="zzzzfake" if lang=="en" else "выдумка"
            yield row(offset+per_language+1,code," ".join(words0))
            for k,(_,text) in enumerate(bad):
                yield row(offset+per_language+2+k,code,text)
        def bases():
            for k in range(per_language+2):
                yield base(offset+k,0)
            for k,(reason,_) in enumerate(bad):
                if reason=="missing":
                    continue
                parent = r"\N" if reason=="unknown" else offset if reason=="translation" else 0
                yield base(offset+per_language+2+k,parent)
            yield base(offset+per_language+100,"0") # metadata-only non-CC0 ID
        manifest["members"][lang+"_cc0"]=member(root,lang+"_cc0",texts())
        manifest["members"][lang+"_base"]=member(root,lang+"_base",bases())
    # canonical key order and immutable manifest digest; test mutations explicitly
    # recalculate the fixture's manifest, never an actual authorization receipt.
    i._exclusive_file(root/"manifest.json",i.canonical(manifest))
    return root/"manifest.json"


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root",required=True,type=Path)
    ap.add_argument("--per-language",type=int,default=128)
    ap.add_argument("--words",type=int,default=32)
    a=ap.parse_args()
    generate(a.root,a.per_language,a.words)
    print("synthetic official-format fixture created")
    return 0


if __name__=="__main__":
    raise SystemExit(main())
