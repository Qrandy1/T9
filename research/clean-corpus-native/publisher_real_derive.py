"""Offline real Q1/Q2 derivation: explicit reviewed G1 screening bridge only.

No network, no trainer, no fallback to old corpora, no production replacement.
All input/output/evidence must remain private outside the Git checkout. An
uncommitted output is not reusable, nor does a completed diagnostic clear rights.
"""
from __future__ import annotations

import argparse
import os
import sys
import sqlite3
import subprocess
import intake as g1
import process as g2
import ngrams as g3
import publisher_real_intake as real
from publisher_real_gate import load_gate
from run_native import STAGES, read_json

RECEIPT="real_derivation_receipt.json"


def inventory(root):
    g1.check(set(os.listdir(root))=={"g2","g3"},"unexpected real derivation directory")
    result={}
    for stage in ("g2","g3"):
        folder=root/stage
        with g1.safe_directory(folder):
            g1.check(set(os.listdir(folder))==STAGES[stage],"incomplete real derivation stage inventory")
            for name in sorted(STAGES[stage]):
                size,sha=g1.file_digest(folder/name)
                result[stage+"/"+name]={"bytes":size,"sha256":sha}
    return result


def run(g1_dir,evidence,screening,output,*,review_sha,retrieval_sha,g1_sha,screening_sha,expected_commit,expected_tree):
    g1_dir,evidence,screening,out=real.disjoint_paths(g1_dir,evidence,screening,output)
    opts={"review_sha":review_sha,"retrieval_sha":retrieval_sha,"g1_sha":g1_sha,"screening_sha":screening_sha,
          "expected_commit":expected_commit,"expected_tree":expected_tree}
    gate=load_gate(g1_dir,evidence,screening,**opts)
    with g1.safe_directory(out.parent):
        g1.check(not os.path.lexists(out),"real derivation output must be new")
        out.mkdir(mode=0o700,exist_ok=False)
        with g1.safe_directory(out):
            p=g2.run(g1_dir,out/"g2",real_gate=gate)
            g1.check(p["real_pilot_binding"]==gate.binding(),"G2 binding changed")
            _,g2_sha=g1.file_digest(out/"g2/process_receipt.json")
            g1.check(load_gate(g1_dir,evidence,screening,**opts)==gate,"real upstream identity changed before G3")
            n=g3.run(out/"g2",out/"g3",real_gate=gate,expected_g2_sha=g2_sha)
            g1.check(n.get("status")=="complete" and n.get("real_pilot_binding")==gate.binding(),"G3 blocked or identity changed")
            files=inventory(out)
            g1.check(files["g2/process_receipt.json"]["sha256"]==g2_sha and
                     p["train_sha256"]==n["train_sha256"]==files["g2/train.jsonl"]["sha256"] and
                     p["validation_sha256"]==n["validation_sha256"]==files["g2/validation.jsonl"]["sha256"] and
                     n["process_receipt_sha256"]==g2_sha,"G3 upstream file binding mismatch")
            g1.check(n["train_counts"]==p["counts"]["train"] and all(
                     p["counts"]["train"]["lexical_tokens"][lang]<=g1.PUBLISHER_CAP for lang in ("ru","en")),
                     "real train count reconciliation failed")
            g1.check(set(n["artifacts"])==STAGES["g3"]-{"ngram_receipt.json"} and all(
                     all(n["artifacts"][name][k]==files["g3/"+name][k] for k in ("bytes","sha256"))
                     for name in n["artifacts"]),"G3 output artifact binding mismatch")
            for stage in ("g2","g3"):
                rec=read_json(out/stage/("process_receipt.json" if stage=="g2" else "ngram_receipt.json"))
                g1.check(rec["mode"]==real.MODE and rec["real_pilot_binding"]==gate.binding() and
                         all(rec[k] is False for k in ("training_allowed","distribution_allowed","production_replacement_allowed")),
                         "real stage flags or scope mismatch")
            g1.check(load_gate(g1_dir,evidence,screening,**opts)==gate,"real upstream identity changed before receipt")
            receipt={"schema_version":1,"mode":real.MODE,"state":"local-q1-q2-diagnostic-complete",
                     "real_pilot_binding":gate.binding(),"outputs":files,"train_counts":p["counts"]["train"],
                     "validation_counts":p["counts"]["validation"],"quota_excluded":p["counts"]["quota_excluded"],
                     "training_allowed":False,"distribution_allowed":False,"production_replacement_allowed":False}
            g1._exclusive_file(out/RECEIPT,g1.canonical(receipt))
            return receipt


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    for key in ("g1-dir","evidence","screening","output","review-sha","retrieval-sha","g1-sha","screening-sha","expected-commit","expected-tree"):
        p.add_argument("--"+key,required=True)
    a=p.parse_args(argv)
    try:
        result=run(a.g1_dir,a.evidence,a.screening,a.output,review_sha=a.review_sha,retrieval_sha=a.retrieval_sha,
                   g1_sha=a.g1_sha,screening_sha=a.screening_sha,expected_commit=a.expected_commit,expected_tree=a.expected_tree)
    except (g1.IntakeError,g3.GateError,OSError,sqlite3.Error,UnicodeError,ValueError,RuntimeError,subprocess.SubprocessError):
        print("Real Q1/Q2 refused or incomplete; no complete receipt",file=sys.stderr)
        return 1
    print(g1.canonical({"status":result["state"],"train_counts":result["train_counts"],"training_allowed":False}).decode(),end="")
    return 0


if __name__=="__main__":
    raise SystemExit(main())
