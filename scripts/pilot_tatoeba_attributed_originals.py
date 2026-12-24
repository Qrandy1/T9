#!/usr/bin/env python3
"""Private CC BY Tatoeba originality/attribution pilot, no training or release."""
import argparse,bz2,hashlib,json,re,unicodedata
from collections import Counter
from pathlib import Path

PINS={
 "ru_detailed":("1965eea010b026a1e43664ca85624559a892fea726276242a02e0ddb902103cd",23874095),
 "en_detailed":("78882e1309849bc7e58f3a5e3528588a64d51eb868f670a0ad04e11cf4b4fc62",35058895),
 "ru_base":("42212758288d197af1fac059059da3c5a746e5f2de9fc95c73bf8d9085fff514",6823416),
 "en_base":("0083fd07369b6040d252da49821ed8171e5d4577291cc9b72e3ada4b78d2a953",6813047),
 "ru_cc0":("4ad09c5a2e111966483264a45a9f674bb04a652e887a5fc2c1dfe03ce2f22f56",518547),
 "en_cc0":("5f618742ccf2485934b2f56573d6b4f61bc7a6ccc6e87e0c12ddb6a47f554cfa",1288887),
}
SOURCE="tatoeba-2026-12-19-attributed-originals-ru-en"
LIC="CC-BY-2.0-FR"
TOK=re.compile(r"[а-яё]+(?:-[а-яё]+)*|[a-z]+(?:['-][a-z]+)*",re.I)
RU=re.compile(r"[а-яё]+(?:-[а-яё]+)*\Z")
EN=re.compile(r"[a-z]+(?:['-][a-z]+)*\Z")
PERSONAL=re.compile(r"\b(?:my name is|my (?:e-?mail|phone number|address|password)|i live at|меня зовут|мой (?:адрес|телефон|пароль)|моя (?:почта|фамилия)|паспорт|снилс|телефонный номер)\b",re.I)
PATTERN=re.compile(r"https?://|www\.|@|\d{4,}|\+?\d[\d ()-]{7,}\d|[\"«»“”`<>]|\[.+?\]|[\r\n]",re.I)
DATE=re.compile(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\Z")
def sha(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def canon(d):return json.dumps(d,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False).encode()+b"\n"
def rows(p,fields):
    with bz2.open(p,"rb") as f:
        while True:
            b=f.readline(1048577)
            if not b:break
            if len(b)>1048576:raise ValueError("line limit")
            row=b.decode("utf-8","strict").rstrip("\r\n").split("\t")
            if len(row)!=fields:raise ValueError("unexpected source field count")
            yield row
def idnum(s):
    if not s.isascii() or not s.isdecimal() or not 1<=int(s)<2**63:
        raise ValueError("invalid sentence identifier")
    return int(s)
def screen(raw,l):
    text=unicodedata.normalize("NFC",raw.strip())
    if not 8<=len(text)<=512:return "text_length",None,None
    if any(unicodedata.category(c).startswith("C") for c in text):
        return "control",None,None
    if PATTERN.search(text) or PERSONAL.search(text):
        return "quote_markup_or_identifier",None,None
    if any(c.isalpha() and not ("a"<=c.lower()<="z" or "а"<=c.lower()<="я" or c.lower()=="ё") for c in text):
        return "unsupported_script",None,None
    words=[m.group().lower().replace("ё","е") for m in TOK.finditer(text)]
    if not 3<=len(words)<=60 or any(len(w)>32 for w in words):return "token_count",None,None
    if len(set(words))<3:return "repetitive",None,None
    re_lang=RU if l=="ru" else EN
    if not all(re_lang.fullmatch(w) for w in words):return "mixed_or_wrong_language",None,None
    return None,text,words
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for name in PINS:parser.add_argument("--"+name.replace("_","-"),type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    if args.out.exists() or args.out.resolve().is_relative_to(root):
        parser.error("output must be a new private directory outside the repository")
    for k,(h,size) in PINS.items():
        p=getattr(args,k)
        if p.stat().st_size!=size or sha(p)!=h:parser.error(f"unexpected exact input {k}")
    revision=hashlib.sha256(canon(PINS)).hexdigest()
    args.out.mkdir(parents=True,mode=0o700)
    summary={}
    with (args.out/"intake.jsonl").open("xb") as intake,(args.out/"attribution.jsonl").open("xb") as credit:
        for l,expected_lang in (("ru","rus"),("en","eng")):
            originals=set();base_seen=set()
            for sid,base in rows(getattr(args,l+"_base"),2):
                sid=idnum(sid)
                if sid in base_seen:raise ValueError("duplicate base id")
                base_seen.add(sid)
                if base=="0":originals.add(sid)
                elif base!="\\N":idnum(base)
            cc0=set()
            for sid,language,_,_date in rows(getattr(args,l+"_cc0"),4):
                if language!=expected_lang:raise ValueError("wrong CC0 language")
                sid=idnum(sid)
                if sid in cc0:raise ValueError("duplicate CC0 identifier")
                cc0.add(sid)
            seen=set(); authors=set(); norm_seen=set();reject=Counter()
            total=accepted=lex=uniquelex=duplicates=0
            for sid,language,raw,author,created,modified in rows(getattr(args,l+"_detailed"),6):
                total+=1;sid=idnum(sid)
                if language!=expected_lang or sid in seen:raise ValueError("detailed identity mismatch")
                seen.add(sid)
                if sid in cc0:reject["existing_cc0_source"]+=1;continue
                if sid not in base_seen:reject["missing_base"]+=1;continue
                if sid not in originals:reject["translated_or_unknown_base"]+=1;continue
                if not author or author=="\\N" or len(author)>128 or re.search(r"@|https?://|[\x00-\x1f]",author):
                    reject["missing_or_unsuitable_attribution"]+=1;continue
                if not DATE.fullmatch(created) or not DATE.fullmatch(modified):
                    reject["invalid_dates"]+=1;continue
                why,text,tokens=screen(raw,l)
                if why:reject[why]+=1;continue
                accepted+=1;lex+=len(tokens);authors.add(author)
                key=hashlib.sha256(canon(tokens)).digest()
                if key in norm_seen:duplicates+=1
                else:norm_seen.add(key);uniquelex+=len(tokens)
                did=str(sid)
                intake.write(canon({"source_id":SOURCE,"revision":revision,"doc_id":did,
                   "family_id":"tatoeba:"+did,"lang":l,"text":text,"source_sha256":PINS[l+"_detailed"][0]}))
                # Attribution is separate and never part of training tokens.
                credit.write(canon({"sentence_id":did,"author":author,"license":LIC,
                    "source_url":"https://tatoeba.org/en/sentences/show/"+did,"last_modified":modified}))
            if accepted+sum(reject.values())!=total:
                raise ValueError("row accounting mismatch")
            summary[l]={"input_records":total,"base_records":len(base_seen),"original_ids":len(originals),
                "cc0_ids":len(cc0),"accepted_records":accepted,"lexical_tokens":lex,
                "exact_duplicate_rows":duplicates,"unique_lexical_tokens":uniquelex,
                "attributed_contributors":len(authors),"rejections":dict(reject)}
    for k,(h,size) in PINS.items():
        if getattr(args,k).stat().st_size!=size or sha(getattr(args,k))!=h:raise ValueError("source changed")
    result={"status":"diagnostic_complete_not_training","source_id":SOURCE,"revision":revision,
            "license_declaration":LIC,"pinned_inputs":PINS,"per_language":summary,
            "intake_sha256":sha(args.out/"intake.jsonl"),"intake_bytes":(args.out/"intake.jsonl").stat().st_size,
            "attribution_sha256":sha(args.out/"attribution.jsonl"),"attribution_bytes":(args.out/"attribution.jsonl").stat().st_size,
            "training_allowed":False,"distribution_allowed":False,"production_replacement_allowed":False}
    (args.out/"receipt.json").write_bytes(canon(result))
    print(json.dumps(result,sort_keys=True))
if __name__=="__main__":
    main()
