# Firefox v1 — RU morphology without legacy vocabulary, 24.12.2026

**Research candidate only; rights and freeze pending.** Parent
`ea0cbc79710a5faeab41fa40d266bf706e0af925` contains RU/EN dictionary
robustness. No production resource changed.

The earlier RU morphology lineage depended on the historical V2 vocabulary
or embeddings as a prioritization input, and is only nearly reproducible.
We rebuilt the same T9RM v1 contract without either upstream resource,
without the old morphology file, without legacy `ru_dict` or
`modern_dict.json` in the builder sandbox. Inputs:
the independently produced 450k OpenCorpora/FrequencyWords RU candidate
(its own conditional rights status is unchanged) and original T9
curated morphology rules. The isolated package toolchain uses
pymorphy3 2.0.6, pymorphy3-dicts-ru 2.4.417150.4580142
(OpenCorpora source revision 417150, data CC BY-SA 3.0),
DAWG2-Python 0.9.0, setuptools 84.2.1; exact wheel and builder hashes
are checked in the local-only `scripts/build_ru_morphology_pilot.py`.

Actual separate run, Python 3.12.16 / zlib 1.4 / PYTHONHASHSEED=0:
449417 folded forms, **zero embedding vocabulary words**, 27,655 noun
candidates, 10,419 adjective candidates, 13,786 verbs. Output:
365 paradigms, 27,399 nouns, 10,000 adjectives, 4,193 verb stems,
4,312 exact verb entries. 23.55 sec builder time (one machine, not SLA).
Raw 985965 bytes, gzip 234790 bytes (229.3 KiB, under 245 KiB).

The wrapper installs only the four hash-pinned local wheels (`--no-index
--no-deps`), copies only the pinned builder and candidate RU dictionary
into an isolated temp tree; no network, no legacy files, no in-repo
output, no overwrite. The second fresh execution matched exact raw bytes
from the first run; gzip mtime canonicalized.
* Raw SHA-256 `a244d1f54a4d98cfd3b60c97a883197e6b90ba83c8014fc1499f7df0aa7b357b`.
* Canonical gzip SHA-256 `c27d5217f2f9a80ad77c0ab6bb86715932c36c90b71027a5042e5ccdd8906b14`.

## Actual runtime verification

Private copy, both new dictionaries and general engine corrections already
present; compare old morphology and new morphology, retaining old V2 + T9NG.
Morph test initially lacked an options HTML artifact in the disposable
harness; copied the unchanged UI files and reran successfully. Existing two
registered known failures retained (21/23 strict inflection cases).
Contextual RU case correction 9 positive/19 negative, T9_NEXT_WORD,
degradation on absent/corrupt, diagnostics and IDB PASS; morphology
unit performance .0036ms/op (<.05).

| Combined new dictionaries | Old morphology | New morphology |
|---|---:|---:|
| Basic correction | 112/112 | 112/112 |
| Hard correction | 121/121 | 121/121 |
| False positives | 0 | 0 |
| Predict overall Top-1 / MRR | 81.4% / .861 | 80.9% / .858 |
| Predict mirror Top-1 | 87.8% | 87.3% |
| KSR Top-1 / Top-3 | 30.8% / 38.8% | 30.9% / 38.9% |
| Real-input KSR Top-1 / Top-3 | 43.5% /52.8% | 43.6% /52.8% |

All four benchmark exits 0; API errors and KSR text mismatch 0. Candidate
is not byte-equivalent to old morphology and Predict decreases 0.5 pp;
this is not evidence about the yet-to-be-trained V2/T9NG. No closed
RELEASE_TEST or holdout run. Both the independently declared OpenCorpora
data license and the frequency source rights decisions must be settled
before bundling. Existing runtime modern dictionary and curated rules
still require owner/source attribution decisions. No binaries/wheels or
corpus committed.

Next: if final clean corpus changes RU counts substantially, rerun the wrapper
with an explicitly approved renewed dictionary hash and recheck morphology
and prediction with new V2/T9NG. Do not copy historical model vocabulary back
into the builder.
