"""Restricted UNPC v1.0 formal-domain pilot. Offline only.

No downloader, no real-data permission issuer, no production replacement.
A real run needs exact upstream metadata, independent reviewed code, owner's
prior acquisition consent, actual-byte manifest and owner's separate processing
consent; all receipts are externally pinned, never generated here. The owner
must separately approve reuse of the exact prior Tatoeba+CV diagnostic G1.
The OPUS XML/XCES and member/symbol schema contract is conservative and must
be independently reviewed against actual authorized files; no guessing.
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import gzip
import io
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
from collections import Counter
from datetime import datetime, timezone

import intake as i
import process as g2
import ngrams as g3
import run_native as native
import tatoeba_pilot as p
import unpc_opus as opus

HERE = Path(__file__).resolve().parent
REPO = native.PARENT
BASE = "e5cba0ea88da30094035c26041fdd48b0824c2a9"
PACKET_SHA = "c85b4aae8e4c995ca7cc6f084f7a7a0cd36f3ac7bff7f3edd43a503fa409c2e0"
PACKET_FILE = "UNPC_CANDIDATE_PACKET.json"
RELEASE = "v1.0"
REAL = "real-unpc-large-pilot"
SYN = "synthetic-unpc-large-pilot"
UN_SOURCE = "opus-unpc-v1.0-en-ru-raw-xces"
SYN_UN_SOURCE = "synthetic-unpc-xces"
CV_SOURCE = "common-voice-ru-sentence-collector"
SYN_TAT = "synthetic-tatoeba-large-prior"
SYN_CV = "synthetic-common-voice-large-prior"
PRIOR_REAL_SHA = "a52de01bcadc425fb7527cdfe698f298641062c4da339de41712a2af084c4a1c"
PRIOR_REAL_MODE = "real-tatoeba-common-voice-diagnostic"
PRIOR_SYN_MODE = "synthetic-combined-prior-fixture"
PRIOR_FILE = "combined_pilot_receipt.json"
DONE = "large_pilot_receipt.json"
QFILE = "quality_receipt.json"
MAX_OUTER = 6 * 1024**3
MAX_CANDIDATE_RECORDS = 2_000_000
MAX_FORMAL_ELIGIBLE_TOKENS = 16_000_000  # per language; not train quota
# Do not let the old 250k/language Tatoeba+CV authorization silently become
# a 5M allowance. Require a new exact consent for combined re-use and cap each
# domain, with no substitution of formal data as conversational material.
REAL_CONFIG = {
    "train_cap_per_language": 5_000_000,
    "domain_caps_per_language": {"conversational": 250_000, "formal": 4_750_000},
    "selection_seed": 20261224,
    "max_families": 3000,
    "posting_limit": 16384,
    "max_g2_db_bytes": 32 * 1024**3,
    "max_formal_eligible_tokens_per_language": MAX_FORMAL_ELIGIBLE_TOKENS,
    "max_formal_records": MAX_CANDIDATE_RECORDS,
    "validation_percent": 25,
}
SYN_CONFIG = {
    "train_cap_per_language": 4000,
    "domain_caps_per_language": {"conversational": 1000, "formal": 3000},
    "selection_seed": 20261224,
    "max_families": 32,
    "posting_limit": 4096,
    "max_g2_db_bytes": 512 * 1024**2,
    "max_formal_eligible_tokens_per_language": 50_000,
    "max_formal_records": 100_000,
    "validation_percent": 25,
}
ALLOWED = ["text_use", "dataset_assembly", "cache_storage", "dictionary_derivation", "ngram_derivation"]
DENIED = ["model_training", "morphology_derivation", "distribution", "dataset_distribution",
          "dictionary_distribution", "ngram_distribution", "weights_distribution", "production_replacement"]
LAYOUT = "opus-unpc-raw-xml-xces-shared-year-symbol-job-v1-review-required"
FIXTURE_LICENSE = i.FIXTURE_LICENSE
FIXTURE_URL = "https://example.invalid/synthetic-unpc/"
META_KEYS = ("path", "url", "bytes", "etag", "last_modified", "api_id", "head_before", "head_after", "retrieved_at_utc")
MEMBER_ROLES = {"ru_raw", "en_raw", "alignment"}
UTC_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\Z", re.ASCII)


def check(ok, message):
    i.check(ok, message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def get_json(path, limit=i.MAX_METADATA):
    raw = i.safe_read(path, limit)
    obj = i.json_value(raw, "large pilot metadata")
    check(i.canonical(obj) == raw, "metadata must be canonical JSON")
    return obj, raw


def packet():
    obj, raw = get_json(HERE / PACKET_FILE)
    check(sha(raw) == PACKET_SHA and obj["status"] == "candidate_not_approved" and
          obj["acquisition_allowed"] is False and set(obj["members"]) == MEMBER_ROLES,
          "UNPC candidate packet changed")
    return obj


def utc(value):
    check(type(value) is str and UTC_RE.fullmatch(value), "invalid UTC timestamp")
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise i.IntakeError("invalid UTC timestamp") from exc


def private(path):
    result=p.private_path(path)
    # Refuse alias spellings of existing ancestors (e.g. Windows 8.3 aliases)
    # after holding the shared nofollow/reparse-safe directory backend.
    ancestor=result if result.is_dir() else result.parent
    while not ancestor.exists():
        ancestor=ancestor.parent
    with i.safe_directory(ancestor):
        check(os.path.normcase(str(ancestor.resolve(strict=True)))==os.path.normcase(str(ancestor)),
              "ambiguous private path alias")
    return result


def code_map():
    result = p.official_code()
    files = ("large_pilot.py", "large_fixture.py", "unpc_opus.py", PACKET_FILE)
    result.update({k: native.digest(HERE / k) for k in files})
    return result


def read_pinned(path, pin):
    i.sha(pin, "externally supplied SHA-256")
    path = private(path)
    obj, raw = get_json(path)
    check(sha(raw) == pin, "external receipt pin mismatch")
    return obj, raw, path


def member_meta(role, ref, *, real, consent_time=None):
    i.exact(ref, META_KEYS, "member acquisition metadata")
    pk = packet()["members"][role]
    check(ref["path"] == pk["path"], "member path outside exact allowlist")
    check(type(ref["bytes"]) is int and 0 < ref["bytes"] <= MAX_OUTER, "member size outside bound")
    if real:
        for k in ("url", "bytes", "etag", "last_modified", "api_id"):
            check(ref[k] == pk[k] and type(ref[k]) == type(pk[k]), "exact OPUS object metadata changed")
        expected = {"status": 200, "url": pk["url"], "bytes": pk["bytes"],
                    "etag": pk["etag"], "last_modified": pk["last_modified"]}
        check(ref["head_before"] == expected == ref["head_after"],
              "before/after HEAD differs from approved candidate")
        check(consent_time is not None and utc(ref["retrieved_at_utc"]) >= consent_time,
              "acquisition predates owner consent")
    else:
        check(ref["url"] == FIXTURE_URL + pk["path"] and
              ref["etag"] is None and ref["last_modified"] is None and ref["api_id"] is None and
              ref["head_before"] is None and ref["head_after"] is None and ref["retrieved_at_utc"] is None,
              "fixture metadata cannot claim publisher retrieval")
    return ref


def check_root(root):
    root=private(root)
    with i.safe_directory(root):
        for folder, expected in (("raw", {"ru.zip", "en.zip"}), ("xml", {"en-ru.xml.gz"})):
            with i.safe_directory(root/folder) as d:
                check({f.name for f in d.iterdir()} == expected, "unexpected file in member directory")
    return root


def review_and_acquisition(review_path, review_pin, acquisition_path, acquisition_pin):
    codes=code_map()
    review, review_raw, review_path=read_pinned(review_path,review_pin)
    i.exact(review,("schema_version","decision","packet_sha256","review_commit","reviewed_code",
                    "layout_contract","reviewed_at_utc"),"review receipt")
    check(type(review["schema_version"]) is int and review["schema_version"]==1 and
          review["decision"]=="independently-reviewed-unpc-adapter-before-acquisition" and
          review["packet_sha256"]==PACKET_SHA and review["reviewed_code"]==codes and
          review["layout_contract"]==LAYOUT and
          type(review["review_commit"]) is str and re.fullmatch("[0-9a-f]{40}",review["review_commit"]) and
          review["review_commit"]!="0"*40, "independent review receipt mismatch")
    decision, decision_raw, acquisition_path=read_pinned(acquisition_path,acquisition_pin)
    check(review_path!=acquisition_path,"review and acquisition decision must be separate")
    i.exact(decision,("schema_version","decision","packet_sha256","review_sha256","prior_combined_receipt_sha256",
                      "config","allowed_scope","denied_scope","approved_at_utc"),"owner acquisition consent")
    check(type(decision["schema_version"]) is int and decision["schema_version"]==1 and
          decision["decision"]=="owner-approved-exact-unpc-acquisition-and-prior-reuse-after-review" and
          decision["packet_sha256"]==PACKET_SHA and decision["review_sha256"]==review_pin and
          decision["prior_combined_receipt_sha256"]==PRIOR_REAL_SHA and
          decision["config"]==REAL_CONFIG and decision["allowed_scope"]==ALLOWED and decision["denied_scope"]==DENIED,
          "owner acquisition/scope consent mismatch")
    timestamp=utc(decision["approved_at_utc"])
    check(timestamp>=utc(review["reviewed_at_utc"]),"owner acquisition consent precedes review")
    return codes,timestamp,((review_path, review_raw), (acquisition_path, decision_raw))


def recheck_evidence(pairs, codes):
    check(code_map() == codes, "reviewed code changed")
    for path, raw in pairs:
        check(i.safe_read(path, max(i.MAX_METADATA,len(raw))) == raw, "private permission/metadata changed")


@contextlib.contextmanager
def open_verified(root, ref):
    # Russian archive is just >2GiB; explicit reviewed bound, not inherited
    # 2GiB limit, no whole-file read. The same held descriptor is hashed again
    # after parsing, with G1 platform nofollow identity checks.
    with i.safe_input(root/ref["path"]) as stream:
        check(os.fstat(stream.fileno()).st_size == ref["bytes"], "outer member size mismatch")
        check(i._digest(stream,MAX_OUTER)==(ref["bytes"],ref["sha256"]), "outer member SHA mismatch")
        stream.seek(0)
        yield stream
        stream.seek(0)
        check(i._digest(stream,MAX_OUTER)==(ref["bytes"],ref["sha256"]), "outer member changed")


def capture_manifest(quarantine, review_path, review_pin, acquisition_path, acquisition_pin):
    """After separate approvals and manual acquisition; hashes local files only."""
    codes,consent_time,evidence=review_and_acquisition(review_path,review_pin,acquisition_path,acquisition_pin)
    root=check_root(quarantine)
    acq,raw=get_json(root/"acquisition.json")
    i.exact(acq,("schema_version","packet_sha256","members"),"actual acquisition")
    check(type(acq["schema_version"]) is int and acq["schema_version"]==1 and acq["packet_sha256"]==PACKET_SHA,
          "acquisition packet mismatch")
    i.exact(acq["members"],MEMBER_ROLES,"acquisition inventory")
    for role,ref in acq["members"].items():
        member_meta(role,ref,real=True,consent_time=consent_time)
    license_bytes=i.safe_read(root/"license-evidence.txt")
    check(license_bytes!=FIXTURE_LICENSE and bool(license_bytes.strip()),"actual UN/OPUS license evidence required")
    check(not os.path.lexists(root/"manifest.json"),"manifest exists")
    manifest={
        "schema_version":1,"mode":REAL,"source_id":UN_SOURCE,"release":RELEASE,"packet_sha256":PACKET_SHA,
        "layout_contract":LAYOUT,"config":REAL_CONFIG,"review_sha256":review_pin,
        "acquisition_consent_sha256":acquisition_pin,"prior_combined_receipt_sha256":PRIOR_REAL_SHA,
        "license_evidence":{"path":"license-evidence.txt","bytes":len(license_bytes),"sha256":sha(license_bytes)},
        "members":{}
    }
    for role,ref in acq["members"].items():
        with i.safe_input(root/ref["path"]) as f:
            check(os.fstat(f.fileno()).st_size==ref["bytes"],"exact compressed size differs")
            size,digest=i._digest(f,MAX_OUTER)
            check(size==ref["bytes"],"input bytes changed")
        manifest["members"][role]={**ref,"sha256":digest}
    recheck_evidence((*evidence,(root/"acquisition.json",raw),(root/"license-evidence.txt",license_bytes)),codes)
    # Rehash before commit; new owner actual-byte receipt must separately bind
    # the manifest. No data admission, no corpus parsing, no authorization here.
    for ref in manifest["members"].values():
        with i.safe_input(root/ref["path"]) as f:
            check(i._digest(f,MAX_OUTER)==(ref["bytes"],ref["sha256"]),"member changed before manifest commit")
    body=i.canonical(manifest)
    i._exclusive_file(root/"manifest.json",body)
    return {"mode":REAL,"state":"manifest_captured_no_processing_permission","manifest_sha256":sha(body)}


class Admission:
    def __init__(self, manifest, *, mode, review=None, review_sha=None,
                 acquisition=None, acquisition_sha=None, authorization=None, authorization_sha=None):
        self.path=private(manifest)
        self.root=self.path.parent
        self.m,self.raw=get_json(self.path)
        self.mode=mode
        self.real=mode==REAL
        check(mode in (REAL,SYN),"unknown explicit mode")
        m=self.m
        self.config=REAL_CONFIG if self.real else SYN_CONFIG
        self.un_source=UN_SOURCE if self.real else SYN_UN_SOURCE
        self.source_domains={p.SOURCE if self.real else SYN_TAT:"conversational",
                             CV_SOURCE if self.real else SYN_CV:"conversational",
                             self.un_source:"formal"}
        self.quota=self.config["train_cap_per_language"]
        self.domain_caps=self.config["domain_caps_per_language"]
        self.manifest_sha=sha(self.raw)
        i.exact(m,("schema_version","mode","source_id","release","packet_sha256","layout_contract","config",
                   "review_sha256","acquisition_consent_sha256","prior_combined_receipt_sha256",
                   "license_evidence","members"),"large manifest")
        check(type(m["schema_version"]) is int and m["schema_version"]==1 and m["mode"]==mode and
              m["source_id"]==self.un_source and m["release"]==(RELEASE if self.real else "fixture-v1") and
              m["packet_sha256"]==PACKET_SHA and m["layout_contract"]==LAYOUT and m["config"]==self.config,
              "large manifest mode/source/scope mismatch")
        if self.real:
            check(all(x is not None for x in (review,review_sha,acquisition,acquisition_sha,authorization,authorization_sha)),
                  "real mode requires independent review, owner acquisition consent and separate actual-byte authorization")
            self.codes,consent_time,evidence=review_and_acquisition(review,review_sha,acquisition,acquisition_sha)
            check(m["review_sha256"]==review_sha and m["acquisition_consent_sha256"]==acquisition_sha and
                  m["prior_combined_receipt_sha256"]==PRIOR_REAL_SHA,"manifest prior/review/consent mismatch")
            auth,araw,apath=read_pinned(authorization,authorization_sha)
            check(apath not in [self.path,*[x[0] for x in evidence]],"actual-byte authorization must be separate")
            i.exact(auth,("schema_version","decision","mode","packet_sha256","review_sha256","acquisition_consent_sha256",
                          "manifest_sha256","prior_combined_receipt_sha256","config","allowed_scope","denied_scope","approved_at_utc"),
                    "owner actual-byte consent")
            check(type(auth["schema_version"]) is int and auth["schema_version"]==1 and
                  auth["decision"]=="owner-approved-exact-unpc-bytes-and-prior-reuse" and auth["mode"]==REAL and
                  auth["packet_sha256"]==PACKET_SHA and auth["review_sha256"]==review_sha and
                  auth["acquisition_consent_sha256"]==acquisition_sha and auth["manifest_sha256"]==self.manifest_sha and
                  auth["prior_combined_receipt_sha256"]==PRIOR_REAL_SHA and auth["config"]==REAL_CONFIG and
                  auth["allowed_scope"]==ALLOWED and auth["denied_scope"]==DENIED,
                  "actual-byte owner authorization mismatch")
            auth_time=utc(auth["approved_at_utc"])
            self.admission_sha256=authorization_sha
            self.evidence=(*evidence,(apath,araw))
        else:
            check(all(x is None for x in (review,review_sha,acquisition,acquisition_sha,authorization,authorization_sha)) and
                  m["review_sha256"] is None and m["acquisition_consent_sha256"] is None,
                  "synthetic mode cannot use or issue real permission")
            i.sha(m["prior_combined_receipt_sha256"],"fixture prior receipt")
            self.codes=code_map()
            consent_time=auth_time=None
            self.admission_sha256=sha(i.canonical({"synthetic_only":True,"manifest_sha256":self.manifest_sha,
                                                   "config":self.config}))
            self.evidence=()
        i.exact(m["members"],MEMBER_ROLES,"exact three formal members")
        for role,ref in m["members"].items():
            i.exact(ref,META_KEYS+("sha256",),"captured member")
            member_meta(role,{k:ref[k] for k in META_KEYS},real=self.real,consent_time=consent_time)
            i.sha(ref["sha256"],"member actual compressed hash")
            if self.real:
                check(auth_time>=utc(ref["retrieved_at_utc"]),"actual-byte approval precedes acquisition")
        check(len({x["sha256"] for x in m["members"].values()})==3,"repeated member SHA")
        ref=i.file_ref(m["license_evidence"],"license-evidence.txt","evidence",i.MAX_METADATA)
        license_bytes=i._read_ref(self.root,ref)
        check((license_bytes!=FIXTURE_LICENSE and bool(license_bytes.strip())) if self.real else
              license_bytes==FIXTURE_LICENSE,"fixture/actual license evidence mismatch")
        self.evidence=(*self.evidence,(self.path,self.raw),(self.root/"license-evidence.txt",license_bytes))
        check_root(self.root)
        self.dev_exact=frozenset()
        self.dev_five=[]
        self.r1=None
        self.index=None

    def unchanged(self):
        recheck_evidence(self.evidence,self.codes)

    def validate_g1(self, receipt):
        check(self.r1 is not None and i.canonical(receipt)==i.canonical(self.r1),
              "G1 receipt not tied to current admitted run")
        return self.index

    def validate_row(self,row,fields):
        source=row.get("source_id")
        key=(source,row.get("revision"))
        check(key in self.index,"unknown source revision")
        roles=self.index[key][0]
        check(row.get("lang") in roles and row.get("source_sha256")==roles[row["lang"]],"source member identity mismatch")
        if source==self.un_source:
            i.exact(row,fields | {"publisher_doc","sentence_id","publisher_symbol","alignment_sha256"},"UNPC row")
            check(row["alignment_sha256"]==self.m["members"]["alignment"]["sha256"] and
                  row["doc_id"]==formal_doc_id(row["publisher_doc"],row["sentence_id"]) and
                  row["family_id"]==formal_family(row["publisher_symbol"]),"UNPC publisher identity mismatch")
        elif self.real and source==p.SOURCE:
            i.exact(row,fields | {"last_modified","base","base_source_sha256"},"Tatoeba row")
            prior_src=self.prior_sources[source]
            base_hashes={x["role"]:x["sha256"] for x in prior_src["artifacts"]}
            check(type(row["base"]) is int and row["base"]==0 and
                  row["base_source_sha256"]==base_hashes[row["lang"]+"_base"] and
                  row["family_id"]=="tatoeba:"+row["doc_id"] and i.NUM_ID.fullmatch(row["doc_id"]) is not None,
                  "prior Tatoeba provenance mismatch")
            p.valid_date(row["last_modified"])
        elif self.real and source==CV_SOURCE:
            i.exact(row,fields,"CV row")
            check(row["lang"]=="ru" and re.fullmatch(r"line-[1-9]\d*",row["doc_id"]) and
                  row["family_id"]=="cvru:"+row["doc_id"],"prior CV identity mismatch")
        else:
            i.exact(row,fields,"synthetic prior row")
            check(not self.real and source in (SYN_TAT,SYN_CV) and row["doc_id"].startswith("fixture-") and
                  row["family_id"].startswith("fixture-family-"),"synthetic prior identity mismatch")

    def validate_g2(self,r):
        check(r.get("mode")==self.mode and r.get("manifest_sha256")==self.manifest_sha and
              r.get("scope_sha256")==self.admission_sha256 and r.get("pilot_admission_sha256")==self.admission_sha256 and
              r.get("intake_sha256")==self.r1["intake_sha256"] and
              r["config"]["max_train_lexical_tokens_per_language"]==self.quota and
              r["config"]["domain_caps"]==self.domain_caps and r["config"]["source_domains"]==self.source_domains and
              r["config"]["blocked_5grams"]==self.dev_five and
              r["config"]["blocked_dev_exact_sha256"]==sorted(self.dev_exact) and
              r["config"]["posting_limit"]==self.config["posting_limit"] and
              r["config"]["max_db_bytes"]==self.config["max_g2_db_bytes"],
              "G2 exact admission/domain/config binding mismatch")
        counts=r["counts"]["train"]["lexical_tokens"]
        domains=r["domain_train_lexical_tokens"]
        check(set(domains)==set(self.domain_caps),"missing domain counts")
        for lang in ("ru","en"):
            check(type(counts[lang]) is int and 0<counts[lang]<=self.quota and
                  sum(domains[d][lang] for d in domains)==counts[lang],"global train quota mismatch")
            check(all(type(domains[d][lang]) is int and 0<=domains[d][lang]<=self.domain_caps[d] for d in domains),
                  "domain train quota exceeded")
        check(all(domains[d]["total"]>0 for d in domains),"one domain absent from train")


def formal_doc_id(document,sentence_id):
    return "unpc:"+sha(i.canonical([document,sentence_id]))


def formal_family(symbol):
    return "unpc-symbol:"+sha(symbol.encode("utf-8"))


def load_prior(admission, root):
    """Use all pre-split admitted legacy rows, never prior train/val."""
    root=private(root)
    receipt,raw=get_json(root/PRIOR_FILE)
    check(sha(raw)==admission.m["prior_combined_receipt_sha256"],"prior combined receipt changed")
    check(receipt.get("state")=="complete" and
          receipt.get("mode")== (PRIOR_REAL_MODE if admission.real else PRIOR_SYN_MODE) and
          receipt.get("training_allowed") is False and receipt.get("distribution_allowed") is False and
          receipt.get("production_replacement_allowed") is False,"prior receipt scope/state mismatch")
    g1=root/"g1"
    with i.safe_directory(g1):
        check({f.name for f in g1.iterdir()}=={"intake_receipt.json","intake.jsonl"},"prior G1 inventory mismatch")
    r1,b1=get_json(g1/"intake_receipt.json",g2.MAX_RECEIPT_BYTES)
    i.exact(r1,g2.RECEIPT_FIELDS,"prior G1 receipt")
    check(r1["stage"]=="G1" and r1["schema_version"]==1 and r1["mode"]==receipt["mode"] and
          r1["manifest_sha256"]==receipt["manifest_sha256"] and r1["scope_sha256"]==receipt["scope_sha256"],
          "prior G1 identity mismatch")
    check(receipt["outputs"]["g1/intake_receipt.json"]=={"bytes":len(b1),"sha256":sha(b1)} and
          receipt["outputs"]["g1/intake.jsonl"]=={"bytes":r1["intake_bytes"],"sha256":r1["intake_sha256"]},
          "prior receipt does not bind G1 exact bytes")
    f=g1/"intake.jsonl"
    check(i.file_digest(f,limit=i.MAX_DECODED)==(r1["intake_bytes"],r1["intake_sha256"]),"prior G1 file changed")
    expected=set(admission.source_domains)-{admission.un_source}
    sources=r1["sources"]
    check(type(sources) is list and len(sources)==2 and {x["source_id"] for x in sources}==expected,
          "prior source inventory mismatch")
    index={}
    for src in sources:
        check(src["revision"]==src["snapshot_sha256"],"prior source revision mismatch")
        i.sha(src["revision"],"prior source revision")
        i.sha(src["license_sha256"],"prior source license evidence")
        a={x["role"]:x["sha256"] for x in src["artifacts"]}
        check(len(a)==len(src["artifacts"]),"prior duplicate artifact")
        for h in a.values():i.sha(h,"prior artifact")
        if admission.real and src["source_id"]==p.SOURCE:
            check(set(a)=={"ru_cc0","en_cc0","ru_base","en_base"},"prior Tatoeba role mismatch")
            roles={"ru":a["ru_cc0"],"en":a["en_cc0"]}
        elif src["source_id"] in (CV_SOURCE,SYN_CV):
            check(set(a)=={"ru_text"},"prior CV role mismatch")
            roles={"ru":a["ru_text"]}
        else:
            check(not admission.real and set(a)=={"ru_text","en_text"},"prior fixture roles mismatch")
            roles={lang:a[lang+"_text"] for lang in ("ru","en")}
        n=src["accepted_records"]
        check(type(n) is int and n>0 and src["input_records"]==n+src["rejected_records"] and
              sum(src["rejections"].values())==src["rejected_records"],"prior source counts mismatch")
        index[(src["source_id"],src["revision"])]=(roles,n)
    for key in ("accepted_records","rejected_records","input_records"):
        check(sum(x[key] for x in sources)==r1[key],"prior receipt count mismatch")
    admission.prior_sources={x["source_id"]:x for x in sources}
    admission.prior_index=index
    admission.prior_path=f
    admission.prior_r1=r1
    admission.prior_evidence=((root/PRIOR_FILE,raw),(g1/"intake_receipt.json",b1))
    return r1


def prepare_g1(admission,out):
    """Private fresh G1, byte-verified prior rows and streaming admitted UNPC."""
    prior=admission.prior_r1
    root=admission.root
    m=admission.m
    target=out/"g1"
    target.mkdir(mode=0o700,exist_ok=False)
    stats={}
    rejected=Counter()
    accepted=Counter()
    eligible=Counter()
    input_rows=Counter()
    roles={l:m["members"][l+"_raw"]["sha256"] for l in ("ru","en")}
    align=m["members"]["alignment"]["sha256"]
    formal_rev=admission.manifest_sha
    seen_prior=0
    with tempfile.TemporaryDirectory(prefix=".unpc-join-",dir=out.parent) as temp, \
         contextlib.ExitStack() as stack, \
         (target/"intake.jsonl").open("xb") as dest:
        f=stack.enter_context(i.safe_input(admission.prior_path))
        copied_sha=hashlib.sha256()
        copied_bytes=0
        while True:
            raw=f.readline(g2.MAX_LINE_BYTES+1)
            if not raw:break
            check(len(raw)<=g2.MAX_LINE_BYTES and raw.endswith(b"\n"),"invalid prior row length/terminator")
            copied_sha.update(raw)
            copied_bytes+=len(raw)
            check(copied_bytes<=prior["intake_bytes"],"prior intake byte bound exceeded")
            dest.write(raw)
            seen_prior+=1
        check(seen_prior==prior["accepted_records"] and copied_bytes==prior["intake_bytes"] and
              copied_sha.hexdigest()==prior["intake_sha256"],"exact copied prior G1 identity changed")
        rs=stack.enter_context(open_verified(root,m["members"]["ru_raw"]))
        es=stack.enter_context(open_verified(root,m["members"]["en_raw"]))
        xs=stack.enter_context(open_verified(root,m["members"]["alignment"]))
        for rec in opus.iter_records(rs,es,xs,Path(temp)/"unpc.sqlite",
                 max_families=admission.config["max_families"],
                 selection_seed=admission.config["selection_seed"],stats=stats):
            i.exact(rec,("lang","publisher_doc","sentence_id","publisher_symbol","family_id","text"),"UNPC record")
            lang=rec["lang"]
            check(lang in roles,"invalid aligned language")
            # Publisher IDs from fixture intentionally use non-real synthetic
            # symbols; real mode refuses them, fixture mode refuses real symbols.
            synthetic_marker="SYNTH" in rec["publisher_symbol"].upper()
            check(synthetic_marker != admission.real and
                  rec["family_id"]==opus.family_id(rec["publisher_symbol"]),
                  "real/synthetic symbol or parser family mismatch")
            input_rows[lang]+=1
            check(sum(input_rows.values())<=admission.config["max_formal_records"],
                  "formal preselected candidate record limit exceeded; new review required")
            text=rec["text"]
            if p.QUOTE.search(text) or p.PRIVATE.search(text):
                rejected[(lang,"potential_quote_or_personal_text")]+=1
                continue
            tokens,runs,reason,_=g2.normalize(text,lang)
            if reason:
                rejected[(lang,reason)]+=1
                continue
            counts=g2.lexical_counts(tokens)
            if counts["total"]!=counts[lang]:
                rejected[(lang,"mixed_or_non_declared_language")]+=1
                continue
            eligible[lang]+=counts[lang]
            check(eligible[lang]<=admission.config["max_formal_eligible_tokens_per_language"],
                  "formal preselected candidate token limit exceeded; do not truncate a family")
            row={"source_id":admission.un_source,"revision":formal_rev,
                 "doc_id":formal_doc_id(rec["publisher_doc"],rec["sentence_id"]),
                 "family_id":formal_family(rec["publisher_symbol"]),"lang":lang,
                 "text":text,"source_sha256":roles[lang],
                 "publisher_doc":rec["publisher_doc"],"sentence_id":rec["sentence_id"],
                 "publisher_symbol":rec["publisher_symbol"],"alignment_sha256":align}
            payload=i.canonical(row)
            check(len(payload)<=g2.MAX_LINE_BYTES,"G1 row exceeds line bound")
            dest.write(payload); accepted[lang]+=1
        dest.flush();os.fsync(dest.fileno())
    check(all(accepted[l]>0 for l in ("ru","en")),"no eligible formal source in one language")
    check(sum(input_rows.values())==sum(accepted.values())+sum(rejected.values()),"formal G1 accounting mismatch")
    check(all(stats.get("emitted_records",{}).get(l)==input_rows[l] for l in ("ru","en")),"parser record accounting mismatch")
    source={"source_id":admission.un_source,"revision":formal_rev,"adapter":"opus_unpc_raw_xces",
            "snapshot_sha256":formal_rev,"license_sha256":m["license_evidence"]["sha256"],
            "artifacts":[{"role":k,"sha256":v["sha256"],"bytes":v["bytes"]} for k,v in sorted(m["members"].items())],
            "input_records":sum(input_rows.values()),"accepted_records":sum(accepted.values()),
            "rejected_records":sum(rejected.values()),
            "rejections":{l+":"+reason:n for (l,reason),n in sorted(rejected.items())},
            "publisher_observations":{"parser":stats,"input_rows":dict(input_rows),
                                      "accepted_rows":dict(accepted),"eligible_tokens":dict(eligible),
                                      "domain":"formal"}}
    size,digest=i.file_digest(target/"intake.jsonl",i.MAX_DECODED)
    sources=prior["sources"]+[source]
    r1={"schema_version":1,"stage":"G1","mode":admission.mode,"manifest_sha256":admission.manifest_sha,
        "scope_sha256":admission.admission_sha256,"intake_sha256":digest,"intake_bytes":size,
        "sources":sources,**{k:sum(x[k] for x in sources) for k in ("accepted_records","rejected_records","input_records")}}
    check(r1["input_records"]<=g2.MAX_RECORDS,"G1 input exceeds native limit")
    i._exclusive_file(target/"intake_receipt.json",i.canonical(r1))
    admission.r1=r1
    admission.index={**admission.prior_index,(admission.un_source,formal_rev):(roles,source["accepted_records"])}
    return r1


def audit_splits(root,r2,a):
    """Disk-backed independent exact family/document/DEV leakage and domain recount."""
    totals={s:{d:{"ru":0,"en":0,"records":0} for d in a.domain_caps} for s in ("train","validation")}
    keys=("family","declared_family","scoped_doc","normalized_exact")
    five=frozenset(a.dev_five)
    with tempfile.TemporaryDirectory(prefix=".large-audit-",dir=root.parent) as td:
        con=sqlite3.connect(Path(td)/"audit.sqlite")
        try:
            con.execute("PRAGMA cache_size=-8192")
            con.execute("PRAGMA temp_store=FILE")
            page=con.execute("PRAGMA page_size").fetchone()[0]
            con.execute(f"PRAGMA max_page_count={8*1024**3//page}")
            con.execute("CREATE TABLE keys(kind TEXT,k TEXT,mask INT,PRIMARY KEY(kind,k)) WITHOUT ROWID")
            for split,bit in (("train",1),("validation",2)):
                with i.safe_input(root/"g2"/(split+".jsonl")) as f:
                    while True:
                        raw=f.readline(g3.MAX_LINE+1)
                        if not raw:break
                        check(len(raw)<=g3.MAX_LINE and raw.endswith(b"\n"),"invalid split row")
                        row=i.json_value(raw,"split row")
                        check(row["split"]==split and row["source_id"] in a.source_domains,"invalid split identity")
                        words=row["tokens"]
                        check(words==[w for run in row["token_runs"] for w in run],"run/lexical token mismatch")
                        d=a.source_domains[row["source_id"]]
                        c=g2.lexical_counts(words)
                        totals[split][d]["records"]+=1
                        for lang in ("ru","en"):totals[split][d][lang]+=c[lang]
                        if split=="train":
                            check(g2.hexdigest(g2.jbytes(words)) not in a.dev_exact and
                                  not any(g2.hexdigest("\x1f".join(words[k:k+5]).encode("utf-8")) in five
                                          for k in range(len(words)-4)),"DEV exclusion leaked")
                        vals=(row["family_id"],row["declared_family_id"],
                              sha(i.canonical([row["source_id"],row["doc_id"]])),sha(i.canonical(words)))
                        con.executemany("INSERT INTO keys VALUES(?,?,?) ON CONFLICT(kind,k) DO UPDATE SET mask=mask|excluded.mask",
                                        [(typ,val,bit) for typ,val in zip(keys,vals)])
                con.commit()
            overlap={k:con.execute("SELECT COUNT(*) FROM keys WHERE kind=? AND mask=3",(k,)).fetchone()[0] for k in keys}
            check(not any(overlap.values()),"split family/doc/exact overlap")
        finally:
            con.close()
    for split in totals:
        observed=totals[split]
        expected=r2["counts"][split]
        check(sum(v["records"] for v in observed.values())==expected["records"] and
              all(sum(v[l] for v in observed.values())==expected["lexical_tokens"][l] for l in ("ru","en")),
              "split observed counts mismatch")
    for d,cap in a.domain_caps.items():
        for l in ("ru","en"):
            check(totals["train"][d][l]<=cap and totals["train"][d][l]==r2["domain_train_lexical_tokens"][d][l],
                  "independent domain cap/count mismatch")
    return {"domain_totals":totals,"cross_split_overlap":overlap,"dev_5gram_overlap_train":0,"dev_exact_overlap_train":0,
            "remaining_total_to_cap":{l:a.quota-sum(v[l] for v in totals["train"].values()) for l in ("ru","en")},
            "remaining_domain_to_cap":{d:{l:a.domain_caps[d]-totals["train"][d][l] for l in ("ru","en")} for d in a.domain_caps},
            "dedup_work":r2["dedup_work"],"quota_excluded":r2["counts"]["quota_excluded"],
            "counts_by_source":r2["sources"],"known_DEV_only_not_semantic_decontamination":True}


def diagnostic(root,r3,dev):
    """Candidate-only DEV. Keep only observed DEV forms in memory."""
    if r3["status"]!="complete":
        return {"status":r3["status"],"parser":"not_run_no_candidate","dev":"not_run_no_candidate",
                "production_quality_claim":False}
    path=root/"g3"/"ngrams.bin.gz"
    comp=i.safe_read(path,g3.MAX_GZ_BYTES)
    with gzip.GzipFile(fileobj=io.BytesIO(comp)) as gz:
        raw=gz.read(64*1024**2+1)
    check(len(raw)<=64*1024**2,"T9NG decoded size cap")
    parsed=g3.decode_t9ng(raw)
    check(p.node_call("parse",path)=={"words":parsed["words"],"bi":parsed["meta"]["bi_entries"],
                                     "tri":parsed["meta"]["tri_entries"],"vo":0,"version":2},
          "independent and JS parser disagree")
    vocab=set(parsed["words"])
    bi,tri=dict(parsed["bi_rows"]),dict(parsed["tri_rows"])
    def followers(a,b,prefix=""):
        choices={w:(0,n) for w,n in bi.get((b,),[]) if w.startswith(prefix)}
        choices.update({w:(1,n) for w,n in tri.get((a,b),[]) if w.startswith(prefix)})
        return sorted(choices,key=lambda w:(-choices[w][0],-choices[w][1],w))
    def norm(w):return (w or "").lower().replace("ё","е")
    pred=Counter()
    rr=0.0
    for case in dev["predict"]:
        targets={norm(w) for w in case["expected"]}
        choices=followers(norm(case.get("prev2Word")),norm(case.get("prevWord")),norm(case.get("prefix")))
        pred["cases"]+=1
        pred["target_in_ngram_vocab"]+=bool(targets&vocab)
        pred["cases_with_ngram_candidates"]+=bool(choices)
        rank=next((j+1 for j,w in enumerate(choices) if w in targets),None)
        if rank is not None:
            for k in (1,3,5):pred["target_top"+str(k)]+=rank<=k
            rr+=1/rank
    for name in ("target_top1","target_top3","target_top5"):pred.setdefault(name,0)
    sequences=[p.lexical(c["text"]) for c in dev["ksr"]]
    needed={w for words in sequences for w in words}
    forms=set()
    with i.safe_input(root/"g3"/"observed_forms.tsv") as f:
        next(f)
        for row in f:
            word=row.decode("utf-8").split("\t")[1]
            if word in needed:forms.add(word)
    ksr=Counter()
    for words in sequences:
        ksr["sentences"]+=1;ksr["lexical_tokens"]+=len(words)
        ksr["observed_form_hits"]+=sum(w in forms for w in words)
        ksr["ngram_vocab_hits"]+=sum(w in vocab for w in words)
        for j in range(1,len(words)):
            ksr["next_token_contexts"]+=1
            ksr["next_token_top3"]+=words[j] in followers(words[j-2] if j>=2 else "",words[j-1])[:3]
    return {"status":"diagnostic_only","parser":"production_js_and_independent_decoder_agree",
            "t9ng":parsed["meta"],"gzip_sha256":sha(comp),
            "dev":{"predict_ngram_only":{**pred,"mrr":rr/pred["cases"]},
                   "ksr_coverage_only":dict(ksr),"not_full_predict_or_ksr":True},
            "production_baseline_loaded":False,"production_quality_claim":False,"vo_gate":r3["vo_gate"]}


def output_inventory(root,*,committed=False,binary=True):
    stages={k:set(v) for k,v in native.STAGES.items()}
    if not binary:stages["g3"].remove("ngrams.bin.gz")
    with i.safe_directory(root):
        check({x.name for x in root.iterdir()}==set(stages)|{QFILE}|({DONE} if committed else set()),
              "large pilot output inventory mismatch")
        result={QFILE:native.digest(root/QFILE)}
        for stage,files in stages.items():
            with i.safe_directory(root/stage):
                check({x.name for x in (root/stage).iterdir()}==files,"stage artifact inventory mismatch")
                for name in sorted(files):
                    size,digest=i.file_digest(root/stage/name,i.MAX_DECODED)
                    result[stage+"/"+name]={"bytes":size,"sha256":digest}
        return result


def run(manifest,prior_root,output,*,mode,review=None,review_sha=None,acquisition=None,acquisition_sha=None,
        authorization=None,authorization_sha=None,fault_after=None):
    a=Admission(manifest,mode=mode,review=review,review_sha=review_sha,
                acquisition=acquisition,acquisition_sha=acquisition_sha,
                authorization=authorization,authorization_sha=authorization_sha)
    prior_root=private(prior_root)
    output=private(output)
    check(not output.is_relative_to(a.root) and not output.is_relative_to(prior_root),"output inside private inputs")
    load_prior(a,prior_root)
    dev=p.dev_cases()
    a.dev_five=p.dev_blocklist(dev);a.dev_exact=p.dev_exact_hashes(dev)
    output=native.make_root(output)
    r1=prepare_g1(a,output)
    if fault_after=="g1":raise RuntimeError("synthetic interruption after G1")
    r2=g2.run(output/"g1",output/"g2",posting_limit=a.config["posting_limit"],
              max_db_bytes=a.config["max_g2_db_bytes"],validation_percent=a.config["validation_percent"],
              blocked_5grams=a.dev_five,pilot=a)
    a.validate_g2(r2)
    audit=audit_splits(output,r2,a)
    if fault_after=="g2":raise RuntimeError("synthetic interruption after G2")
    r3=g3.run(output/"g2",output/"g3",pilot=a)
    report={"schema_version":1,"mode":mode,"manifest_sha256":a.manifest_sha,"scope_sha256":a.admission_sha256,
            "Q0":{"source_receipts":r1["sources"],"raw_formal_members_pinned":True,
                  "prior_pre_split_rows_reused":a.prior_r1["accepted_records"],"privacy_and_rights_certified":False},
            "Q1":audit,"Q2":diagnostic(output,r3,dev),"config":a.config,
            "domain_policy":"formal UNPC is explicitly metered; conversational Tatoeba/CV separately capped; mixed output is diagnostic only",
            "training_allowed":False,"morphology_allowed":False,"distribution_allowed":False,
            "production_replacement_allowed":False,"real_corpus_downloaded_by_tool":False}
    i._exclusive_file(output/QFILE,i.canonical(report))
    binary=r3["status"]=="complete"
    outputs=output_inventory(output,binary=binary)
    check(outputs["g1/intake.jsonl"]["sha256"]==r1["intake_sha256"]==r2["intake_sha256"] and
          outputs["g1/intake_receipt.json"]["sha256"]==r2["intake_receipt_sha256"] and
          outputs["g2/process_receipt.json"]["sha256"]==r3["process_receipt_sha256"] and
          all(outputs["g2/"+s+".jsonl"]["sha256"]==r2[s+"_sha256"]==r3[s+"_sha256"] for s in ("train","validation")) and
          all(r["manifest_sha256"]==a.manifest_sha and r["scope_sha256"]==a.admission_sha256 for r in (r1,r2,r3)),
          "stage receipt lineage mismatch")
    check(set(r3["artifacts"])=={k.split("/",1)[1] for k in outputs if k.startswith("g3/") and
                                    not k.endswith("/ngram_receipt.json")} and
          all(all(v[k]==outputs["g3/"+name][k] for k in ("bytes","sha256")) for name,v in r3["artifacts"].items()),
          "G3 output identity mismatch")
    a.unchanged()
    recheck_evidence(a.prior_evidence,a.codes)
    check(i.file_digest(a.prior_path,limit=i.MAX_DECODED)==(a.prior_r1["intake_bytes"],a.prior_r1["intake_sha256"]),
          "prior data changed before commit")
    for ref in a.m["members"].values():
        with i.safe_input(a.root/ref["path"]) as f:
            check(i._digest(f,MAX_OUTER)==(ref["bytes"],ref["sha256"]),"formal member changed before commit")
    done={"schema_version":1,"state":"complete" if binary else "diagnostic_blocked","mode":mode,
          "base_commit":BASE,"source_packet_sha256":PACKET_SHA,"manifest_sha256":a.manifest_sha,
          "scope_sha256":a.admission_sha256,"prior_combined_receipt_sha256":a.m["prior_combined_receipt_sha256"],
          "config":a.config,"code":a.codes,"toolchain":native.toolchain(),"outputs":outputs,
          "training_allowed":False,"morphology_allowed":False,"distribution_allowed":False,
          "production_replacement_allowed":False,"closed_release_test_accessed":False}
    i._exclusive_file(output/DONE,i.canonical(done))
    check(output_inventory(output,committed=True,binary=binary)==outputs and
          i.safe_read(output/DONE)==i.canonical(done),"post-commit inventory mismatch")
    return done


def verify(manifest,prior_root,existing,replay,**kwargs):
    # Permission first, then previous receipt; no partial-cache acceptance.
    a=Admission(manifest,**kwargs)
    existing=private(existing)
    old,raw=get_json(existing/DONE)
    check(old["state"] in ("complete","diagnostic_blocked") and old["mode"]==a.mode and
          old["manifest_sha256"]==a.manifest_sha and old["scope_sha256"]==a.admission_sha256 and
          old["code"]==a.codes and old["prior_combined_receipt_sha256"]==a.m["prior_combined_receipt_sha256"],
          "existing run scope/code mismatch")
    binary=old["state"]=="complete"
    check(output_inventory(existing,committed=True,binary=binary)==old["outputs"],"existing run changed")
    result=run(manifest,prior_root,replay,**kwargs)
    check(result==old and i.safe_read(existing/DONE)==raw and
          output_inventory(existing,committed=True,binary=binary)==old["outputs"],"full replay mismatch")
    return result


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    for name in ("preflight","run","verify"):
        x=sub.add_parser(name)
        x.add_argument("--mode",required=True,choices=(SYN,REAL))
        x.add_argument("--manifest",required=True,type=Path)
        x.add_argument("--prior",required=True,type=Path)
        x.add_argument("--review",type=Path);x.add_argument("--review-sha")
        x.add_argument("--acquisition",type=Path);x.add_argument("--acquisition-sha")
        x.add_argument("--authorization",type=Path);x.add_argument("--authorization-sha")
        if name=="run":x.add_argument("--output",required=True,type=Path)
        elif name=="verify":
            x.add_argument("--run",required=True,type=Path)
            x.add_argument("--replay-output",required=True,type=Path)
    capture=sub.add_parser("capture-manifest")
    capture.add_argument("--quarantine",required=True,type=Path)
    capture.add_argument("--review",required=True,type=Path);capture.add_argument("--review-sha",required=True)
    capture.add_argument("--acquisition",required=True,type=Path);capture.add_argument("--acquisition-sha",required=True)
    args=parser.parse_args(argv)
    try:
        if args.command=="capture-manifest":
            res=capture_manifest(args.quarantine,args.review,args.review_sha,args.acquisition,args.acquisition_sha)
        else:
            opts={"mode":args.mode,"review":args.review,"review_sha":args.review_sha,
                  "acquisition":args.acquisition,"acquisition_sha":args.acquisition_sha,
                  "authorization":args.authorization,"authorization_sha":args.authorization_sha}
            if args.command=="preflight":
                admit=Admission(args.manifest,**opts)
                # Metadata approval and prior manifest/receipt only; do not
                # read original or UNPC text in a metadata preflight.
                prior,prior_raw=get_json(private(args.prior)/PRIOR_FILE)
                check(sha(prior_raw)==admit.m["prior_combined_receipt_sha256"] and prior.get("state")=="complete",
                      "prior receipt mismatch")
                res={"mode":admit.mode,"state":"metadata_valid_only_no_data_processed",
                     "manifest_sha256":admit.manifest_sha,"scope_sha256":admit.admission_sha256}
            elif args.command=="run":res=run(args.manifest,args.prior,args.output,**opts)
            else:res=verify(args.manifest,args.prior,args.run,args.replay_output,**opts)
        print(json.dumps({"mode":res["mode"],"state":res["state"],
                          "receipt_sha256":sha(i.canonical(res)),"manifest_sha256":res["manifest_sha256"]},sort_keys=True))
        return 2 if res["state"]=="diagnostic_blocked" else 0
    except Exception:
        # No raw content or private path/ID emitted on failure.
        print("UNPC pilot refused; no reusable completed run (permission, source, schema, quota, integrity or output gate)",file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main())
