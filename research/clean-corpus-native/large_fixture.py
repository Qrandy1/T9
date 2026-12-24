"""Invented, bounded OPUS-like ZIP/XCES + prior G1 fixture. No real data."""
from __future__ import annotations
import argparse
import gzip
import hashlib
import io
from pathlib import Path
import zipfile
from xml.sax.saxutils import escape

import intake as i
import run_native as native
from make_fixtures import text_for
import large_pilot as L


FAMILIES=40
SENTENCES=8


def gzip_bytes(data):
    out=io.BytesIO()
    with gzip.GzipFile(fileobj=out,mode="wb",mtime=0,filename="") as f:
        f.write(data)
    return out.getvalue()


def record_text(family, index, lang):
    return text_for(family*100+index,lang,32)


def symbol(family):
    return f"A_RES_99999_SYNTH_{family:04d}"


def path(family,lang,*,prefix=True):
    # Fabricated year/symbol/job; explicit conservative parser contract, not
    # evidence of actual OPUS member layout.
    return ("UNPC/raw/" if prefix else "")+f"{lang}/1990/{symbol(family)}/job-{lang}-1.xml.gz"


def raw_doc(family,lang):
    inner="".join(f'<s id="1.{j}">{escape(record_text(family,j,lang))}</s>' for j in range(1,SENTENCES+1))
    return gzip_bytes(('<?xml version="1.0" encoding="UTF-8"?>\n<doc><p id="p1">'+inner+'</p></doc>\n').encode())


def make_zip(target,lang):
    with zipfile.ZipFile(target,mode="x",compression=zipfile.ZIP_STORED) as z:
        for k in range(FAMILIES):
            ref=zipfile.ZipInfo(path(k,lang),date_time=(2000,1,1,0,0,0))
            ref.create_system=3
            ref.external_attr=(0o100644<<16)
            z.writestr(ref,raw_doc(k,lang))


def make_xces(target):
    # Every selected family has named translation pair and sentence links. One
    # nonempty many-to-many and one empty alignment exercise parser behavior.
    with target.open("xb") as outer:
        with gzip.GzipFile(fileobj=outer,mode="wb",mtime=0,filename="") as f:
            f.write(b'<?xml version="1.0" encoding="UTF-8"?>\n<cesAlign version="1.0">\n')
            for k in range(FAMILIES):
                f.write((f'<linkGrp fromDoc="{path(k,"en",prefix=False)}" toDoc="{path(k,"ru",prefix=False)}" targType="s">\n').encode())
                f.write(b'<link id="L1" xtargets="1.1 1.2;1.1 1.2"/>\n')
                for j in range(3,SENTENCES+1):
                    f.write(f'<link id="L{j}" xtargets="1.{j};1.{j}"/>\n'.encode())
                f.write(b'<link id="empty" xtargets=";"/>\n</linkGrp>\n')
            f.write(b'</cesAlign>\n')


def synthetic_prior(root):
    """Make synthetic-only prior G1-like data with cross-source exact duplicates."""
    prior=root/"prior"
    (prior/"g1").mkdir(parents=True)
    srcs=prior/"fixture-source-files"
    srcs.mkdir()
    all_rows=[];sources=[]
    for source,langs in ((L.SYN_TAT,("ru","en")),(L.SYN_CV,("ru",))):
        artifacts=[];bylang={}
        for lang in langs:
            # Prior intersects the formal data in *every* family, ensuring
            # selected subset exercises global source dedup; unique controls too.
            overlap_j=1 if source==L.SYN_TAT else 2
            texts=[record_text(k,overlap_j,lang) for k in range(FAMILIES)]
            # Near duplicate across a formal/conversational boundary: replacing
            # first token leaves >=4/5 trigram-set Jaccard for 32 words.
            if source==L.SYN_TAT:
                for k in range(FAMILIES):
                    words=record_text(k,3,lang).split()
                    words[0]="zuvafake" if lang=="en" else "выдумка"
                    texts.append(" ".join(words))
            texts += [text_for(100000+k+(100000 if source==L.SYN_CV else 0),lang,32) for k in range(64)]
            f=srcs/(source+"-"+lang+".txt")
            payload=("".join(t+"\n" for t in texts)).encode("utf-8")
            i._exclusive_file(f,payload)
            ref={"role":lang+"_text","sha256":L.sha(payload),"bytes":len(payload)}
            artifacts.append(ref)
            bylang[lang]=(texts,ref)
        revision=L.sha(i.canonical({"fixture":source,"artifacts":artifacts}))
        n=0
        for lang,(texts,ref) in bylang.items():
            for j,t in enumerate(texts):
                ident=f"fixture-{lang}-{j}"
                all_rows.append({"source_id":source,"revision":revision,"doc_id":ident,
                    "family_id":f"fixture-family-{source}-{lang}-{j}","lang":lang,
                    "text":t,"source_sha256":ref["sha256"]})
                n+=1
        sources.append({"source_id":source,"revision":revision,"adapter":"synthetic-prior",
                        "snapshot_sha256":revision,"license_sha256":L.sha(L.FIXTURE_LICENSE),
                        "artifacts":artifacts,"accepted_records":n,"rejected_records":0,
                        "input_records":n,"rejections":{}})
    g1=prior/"g1"
    i._exclusive_file(g1/"intake.jsonl",b"".join(i.canonical(r) for r in all_rows))
    md=L.sha(i.canonical({"fixture_sources":sources}))
    sd=L.sha(i.canonical({"fixture_only":True,"manifest_sha256":md}))
    size,sh=i.file_digest(g1/"intake.jsonl")
    rec={"schema_version":1,"stage":"G1","mode":L.PRIOR_SYN_MODE,"manifest_sha256":md,"scope_sha256":sd,
         "intake_sha256":sh,"intake_bytes":size,"accepted_records":len(all_rows),"input_records":len(all_rows),
         "rejected_records":0,"sources":sources}
    i._exclusive_file(g1/"intake_receipt.json",i.canonical(rec))
    receipt={"schema_version":1,"state":"complete","mode":L.PRIOR_SYN_MODE,"manifest_sha256":md,"scope_sha256":sd,
             "synthetic_g1_fixture_only":True,"training_allowed":False,"distribution_allowed":False,
             "production_replacement_allowed":False,
             "outputs":{"g1/intake_receipt.json":native.digest(g1/"intake_receipt.json"),
                        "g1/intake.jsonl":native.digest(g1/"intake.jsonl")}}
    i._exclusive_file(prior/L.PRIOR_FILE,i.canonical(receipt))
    return L.sha(i.canonical(receipt))


def generate(root):
    root=L.private(root)
    with i.safe_directory(root.parent):
        root.mkdir(mode=0o700,exist_ok=False)
    (root/"raw").mkdir();(root/"xml").mkdir()
    for lang in ("ru","en"):make_zip(root/"raw"/(lang+".zip"),lang)
    make_xces(root/"xml"/"en-ru.xml.gz")
    prior_sha=synthetic_prior(root)
    i._exclusive_file(root/"license-evidence.txt",L.FIXTURE_LICENSE)
    manifest={"schema_version":1,"mode":L.SYN,"source_id":L.SYN_UN_SOURCE,"release":"fixture-v1",
              "packet_sha256":L.PACKET_SHA,"layout_contract":L.LAYOUT,"config":L.SYN_CONFIG,
              "review_sha256":None,"acquisition_consent_sha256":None,"prior_combined_receipt_sha256":prior_sha,
              "license_evidence":{"path":"license-evidence.txt","bytes":len(L.FIXTURE_LICENSE),"sha256":L.sha(L.FIXTURE_LICENSE)},
              "members":{}}
    for role,pk in L.packet()["members"].items():
        size,sh=i.file_digest(root/pk["path"])
        manifest["members"][role]={"path":pk["path"],"url":L.FIXTURE_URL+pk["path"],
                "bytes":size,"sha256":sh,"etag":None,"last_modified":None,"api_id":None,
                "head_before":None,"head_after":None,"retrieved_at_utc":None}
    i._exclusive_file(root/"manifest.json",i.canonical(manifest))
    return root/"manifest.json"


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",required=True,type=Path)
    args=p.parse_args()
    generate(args.root)
    print("synthetic UNPC-like XML/XCES and prior fixture created")
    return 0


if __name__=="__main__":
    raise SystemExit(main())
