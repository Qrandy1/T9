"""Generate only artificial native-pipeline fixtures; never reads a corpus.

All text is generated from invented syllables. The repeated anchor phrases allow
production T9NG minimum-count thresholds to be tested without lowering them.
"""
from __future__ import annotations

import argparse
import bz2
import hashlib
import json
import random
import stat
from pathlib import Path

LICENSE = b"SYNTHETIC LICENSE FINGERPRINT ONLY. No license grant or real rights decision.\n"
SCOPES = ["text_use", "dataset_assembly", "cache_storage", "dictionary_derivation",
          "morphology_derivation", "ngram_derivation", "model_training"]
SPECS = (
    ("synthetic-tatoeba-cc0", "tatoeba_cc0", "CC0-1.0"),
    ("synthetic-un-v1", "un_parallel", "LicenseRef-UN-v1.0"),
    ("synthetic-project-authored", "project_local", "LicenseRef-ProjectAuthored"),
)

def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")

def check_ancestors(path):
    path = Path(path).absolute()
    for component in reversed((path, *path.parents)):
        st = component.lstat()
        if not stat.S_ISDIR(st.st_mode) or stat.S_ISLNK(st.st_mode) or getattr(st, "st_file_attributes", 0) & 0x400:
            raise ValueError(f"unsafe directory component: {component.name}")
    return path

def ref(root, path):
    h = hashlib.sha256()
    size = 0
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
            size += len(block)
    return {"path": path.relative_to(root).as_posix(), "bytes": size, "sha256": h.hexdigest()}

def write(path, value):
    with path.open("xb") as f:
        f.write(json_bytes(value))

def invented_words(lang):
    syllables = ("ша", "лё", "ку", "нэ", "вр", "ми", "та", "со", "фе", "зу",
                 "ды", "бе", "по", "ча", "га", "ри") if lang == "ru" else (
                 "zu", "va", "mi", "ko", "fe", "li", "ta", "ne", "so", "ru",
                 "bi", "da", "pe", "qu", "go", "chi")
    return [a+b+c for a in syllables for b in syllables[:8] for c in syllables[:8]]

WORDS = {lang: invented_words(lang) for lang in ("ru", "en")}
ANCHORS = {lang: tuple(WORDS[lang][:5]) for lang in WORDS}

def text_for(index, lang, words_per_record):
    # Random is seeded explicitly per record, independent of PYTHONHASHSEED.
    randomizer = random.Random(index * 2 + (lang == "en"))
    return " ".join((*ANCHORS[lang], *randomizer.sample(WORDS[lang][5:], words_per_record - 5)))

def generate(root, records=160, words_per_record=32, profile="all"):
    if not 10 <= records <= 2_000_000 or not 16 <= words_per_record <= 128:
        raise ValueError("records 10..2000000 and words-per-record 16..128 only")
    root = Path(root).absolute()
    check_ancestors(root.parent)
    root.mkdir(exist_ok=False, mode=0o700)
    check_ancestors(root)
    # Caller must choose a private, frozen operator-owned temporary parent.
    sources = []
    for sid, adapter, analog in SPECS:
        if profile == "local" and adapter != "project_local":
            continue
        directory = root / "sources" / sid
        directory.mkdir(parents=True, exist_ok=False, mode=0o700)
        license_file = directory / "LICENSE.txt"
        with license_file.open("xb") as f:
            f.write(LICENSE)
        artifacts = {}
        if adapter == "tatoeba_cc0":
            paths = {"ru_cc0": directory / "rus_cc0.tsv.bz2",
                     "en_cc0": directory / "eng_cc0.tsv.bz2",
                     "sentences_base": directory / "sentences_base.tsv.bz2"}
            # Every row invented. Intentional translated/missing-base rows
            # exercise G1 rejection and positive original admission.
            with bz2.open(paths["ru_cc0"], "xb") as ru, bz2.open(paths["en_cc0"], "xb") as en, bz2.open(paths["sentences_base"], "xb") as base:
                for k in range(48):
                    lang = "ru" if k % 2 == 0 else "en"
                    stream = ru if lang == "ru" else en
                    index = 2_100_000 + k
                    stream.write(f"{index}\t{'rus' if lang == 'ru' else 'eng'}\t{text_for(index, lang, words_per_record)}\n".encode("utf-8"))
                    if k != 47:
                        base.write(f"{index}\t{0 if k != 46 else 2100000}\n".encode("ascii"))
            artifacts = {k: ref(root, p) for k,p in paths.items()}
        elif adapter == "un_parallel":
            p = directory / "parallel.tsv"
            with p.open("xb") as f:
                for k in range(24):
                    index = 2_200_000 + k
                    f.write(f"parallel-{k:05d}\t{text_for(index, 'ru', words_per_record)}\t{text_for(index, 'en', words_per_record)}\n".encode("utf-8"))
            artifacts = {"parallel_tsv": ref(root, p)}
        else:
            p = directory / "local.jsonl"
            with p.open("xb", buffering=1024*1024) as f:
                for k in range(records):
                    lang = "ru" if k % 2 == 0 else "en"
                    # Pair adjacent invented texts in one family (including translations).
                    family = k // 2
                    row = {"doc_id": f"fixture-{k:09d}", "family_id": f"family-{family:09d}",
                           "lang": lang, "text": text_for(k, lang, words_per_record)}
                    f.write(json_bytes(row))
            artifacts = {"local_jsonl": ref(root, p)}
        template = {"source_id": sid, "adapter": adapter, "version": "fixture-v1",
                    "primary_url": "https://example.invalid/" + sid,
                    "license_expression": "LicenseRef-SyntheticOnly",
                    "analog_license": analog, "license": ref(root, license_file),
                    "artifacts": artifacts}
        snapshot = directory / "snapshot.json"
        write(snapshot, {"schema_version": 1, "mode": "synthetic", **template})
        snapref = ref(root, snapshot)
        sources.append({**template, "snapshot": snapref, "revision": snapref["sha256"]})
    scope = root / "scope.json"
    write(scope, {"schema_version": 1, "mode": "synthetic", "approval_kind": "fixture-only",
                  "scopes": SCOPES, "sources": [{"source_id": s["source_id"], "revision": s["revision"],
                  "snapshot_sha256": s["snapshot"]["sha256"], "license_sha256": s["license"]["sha256"]} for s in sources]})
    manifest = root / "manifest.json"
    write(manifest, {"schema_version": 1, "mode": "synthetic", "scope": ref(root, scope), "sources": sources})
    return manifest

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--records", default=160, type=int)
    parser.add_argument("--words-per-record", default=32, type=int)
    parser.add_argument("--profile", default="all", choices=("all", "local"))
    args = parser.parse_args()
    manifest = generate(args.root, args.records, args.words_per_record, args.profile)
    print(manifest)
if __name__ == "__main__":
    main()
