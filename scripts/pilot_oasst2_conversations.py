#!/usr/bin/env python3
"""Private diagnostic admission of reviewed human OASST2 train messages.
No network, no user_id column, no validation, no training or production writes.
"""
import argparse, hashlib, json, re, unicodedata, uuid
from collections import Counter
from pathlib import Path
import pyarrow.parquet as pq

REV="179dd21fc55192153d94adb0e0ce8f69e222bf75"
SOURCE="openassistant-oasst2-train-human-reviewed"
SOURCE_SHA="9638227b41b0a4fb69afa5d5c4b52e3fb6abfd56c9870d81bae32c9981e769b1"
SOURCE_BYTES=63494018
COLUMNS=["message_id","message_tree_id","text","role","lang","review_count",
         "review_result","deleted","synthetic","tree_state","labels","detoxify"]
TOK=re.compile(r"[а-яё]+(?:-[а-яё]+)*|[a-z]+(?:['-][a-z]+)*",re.I)
RU=re.compile(r"[а-яё]+(?:-[а-яё]+)*\Z")
EN=re.compile(r"[a-z]+(?:['-][a-z]+)*\Z")
BAD_LABELS={"pii","spam","lang_mismatch","not_appropriate","hate_speech","sexual_content"}
PERSONAL=re.compile(r"\b(?:my name is|my (?:e-?mail|phone number|address|password)|i live at|меня зовут|мой (?:адрес|телефон|пароль)|моя (?:почта|фамилия)|паспорт|снилс|телефонный номер)\b",re.I)
PATTERN=re.compile(r"https?://|www\.|@|\d{4,}|\+?\d[\d ()-]{7,}\d|[\"«»“”`<>]|\[.+?\]|[\r\n]",re.I)

def digest(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def canon(obj):
    return json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False).encode()+b"\n"
def ident(value):
    if not isinstance(value,str):raise ValueError("invalid publisher identifier")
    return str(uuid.UUID(value))
def opaque(kind,value):
    return hashlib.sha256(f"{SOURCE}\0{kind}\0{ident(value)}".encode()).hexdigest()
def labels(row):
    x=row.get("labels")
    if not isinstance(x,dict):return None
    names,values,counts=x.get("name"),x.get("value"),x.get("count")
    if not all(isinstance(y,list) for y in (names,values,counts)) or len(names)!=len(values) or len(names)!=len(counts):return None
    result={}
    for n,v,c in zip(names,values,counts):
        if not isinstance(n,str) or n in result or type(c)!=int or c<1 or type(v) not in (int,float) or not 0<=v<=1:return None
        result[n]=(v,c)
    return result

def screen(row):
    if not (row["lang"] in ("ru","en") and row["role"] in ("prompter","assistant")):return "locale_role",None,None
    if row["synthetic"] is not False or row["deleted"] is not False or row["review_result"] is not True:
        return "not_reviewed_human",None,None
    if row["tree_state"]!="ready_for_export" or type(row["review_count"])!=int or row["review_count"]<2:
        return "review_scope",None,None
    lab=labels(row)
    if lab is None or "pii" not in lab or "not_appropriate" not in lab:
        return "missing_review_labels",None,None
    if any(n in lab and lab[n][0]>0 for n in BAD_LABELS):
        return "flagged_human_review",None,None
    if any(n in lab and lab[n][0]>0.1 for n in ("toxicity","violence")):
        return "toxicity_review",None,None
    det=row.get("detoxify")
    if isinstance(det,dict) and any(type(v) in (int,float) and v>0.15 for v in det.values()):
        return "toxicity_model",None,None
    raw=row.get("text")
    if not isinstance(raw,str):return "invalid_text",None,None
    text=unicodedata.normalize("NFC",raw.strip())
    if not 8<=len(text)<=512:return "text_length",None,None
    if any(unicodedata.category(c).startswith("C") for c in text):
        return "control_or_multiline",None,None
    if PATTERN.search(text) or PERSONAL.search(text):
        return "quote_markup_or_identifier",None,None
    if any(c.isalpha() and not ("a"<=c.lower()<="z" or "а"<=c.lower()<="я" or c.lower()=="ё") for c in text):
        return "unsupported_script",None,None
    tokens=[m.group().lower().replace("ё","е") for m in TOK.finditer(text)]
    if not 3<=len(tokens)<=100 or any(len(w)>32 for w in tokens):
        return "token_count_or_length",None,None
    counts=Counter("ru" if RU.fullmatch(w) else "en" for w in tokens)
    if counts[row["lang"]]<0.9*len(tokens):
        return "language_mix",None,None
    if len(set(tokens))<3:
        return "repetitive",None,None
    return None,text,tokens

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--owner-scope",type=Path,required=True)
    parser.add_argument("--scope-sha256",required=True)
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    if args.out.exists() or args.out.resolve().is_relative_to(root):
        parser.error("output must be new private directory outside the repository")
    scope_raw=args.owner_scope.read_bytes()
    if hashlib.sha256(scope_raw).hexdigest()!=args.scope_sha256:
        parser.error("owner scope pin mismatch")
    scope=json.loads(scope_raw)
    for k,v in {"source_sha256":SOURCE_SHA,"revision":REV,"bytes":SOURCE_BYTES,
                "mode":"private_oasst2_diagnostic","training_allowed":False,
                "distribution_allowed":False,"production_replacement_allowed":False}.items():
        if scope.get(k)!=v:parser.error("owner scope mismatch")
    if args.source.stat().st_size!=SOURCE_BYTES or digest(args.source)!=SOURCE_SHA:
        parser.error("pinned train file identity mismatch")
    artifact=pq.ParquetFile(args.source)
    if artifact.metadata.num_rows!=128575 or not set(COLUMNS)<=set(artifact.schema_arrow.names):
        parser.error("unexpected publisher schema")
    args.out.mkdir(parents=True,mode=0o700)
    rejected=Counter();groups=set();docs=set();lex=Counter();roles=Counter()
    unique_lex=Counter();seen=set();candidates=Counter();doubles=0;total=0;accepted=0
    with (args.out/"intake.jsonl").open("xb") as f:
        for batch in artifact.iter_batches(columns=COLUMNS,batch_size=1024):
            for row in batch.to_pylist():
                total+=1
                if row["lang"] in ("ru","en"):candidates[row["lang"]]+=1
                why,text,tokens=screen(row)
                if why:rejected[why]+=1;continue
                doc=opaque("message",row["message_id"])
                family=opaque("tree",row["message_tree_id"])
                if doc in docs:raise ValueError("duplicate publisher message identity")
                docs.add(doc);groups.add(family)
                accepted+=1
                roles[f'{row["lang"]}:{row["role"]}']+=1
                lex.update("ru" if RU.fullmatch(w) else "en" for w in tokens)
                key=hashlib.sha256(canon(tokens)).hexdigest()
                if key in seen:doubles+=1
                else:
                    seen.add(key);unique_lex.update("ru" if RU.fullmatch(w) else "en" for w in tokens)
                f.write(canon({"source_id":SOURCE,"revision":REV,"doc_id":doc,
                    "family_id":family,"lang":row["lang"],"text":text,"source_sha256":SOURCE_SHA}))
    if total!=128575 or accepted+sum(rejected.values())!=total or digest(args.source)!=SOURCE_SHA:
        raise ValueError("input/count changed")
    result={"status":"diagnostic_complete_not_training","source":SOURCE,"revision":REV,
            "source_sha256":SOURCE_SHA,"source_bytes":SOURCE_BYTES,"scope_sha256":args.scope_sha256,
            "input_records":total,"ru_en_rows":dict(candidates),"accepted_records":accepted,
            "rejections":dict(rejected),"families":len(groups),"accepted_by_role":dict(roles),
            "lexical_tokens":dict(lex),"exact_duplicate_rows":doubles,"unique_lexical_tokens":dict(unique_lex),
            "intake_sha256":digest(args.out/"intake.jsonl"),"intake_bytes":(args.out/"intake.jsonl").stat().st_size,
            "read_columns":COLUMNS,"training_allowed":False,"distribution_allowed":False,
            "production_replacement_allowed":False}
    (args.out/"diagnostic_receipt.json").write_bytes(canon(result))
    print(json.dumps(result,ensure_ascii=False,sort_keys=True))
if __name__=="__main__":
    main()
