# Firefox v1: независимый русский словарь, 24.12.2026

**Research-only / NO-GO on the unchanged correction gate.** Tested on the
same Firefox candidate runtime as EN pilot (`f712cc4`; parent research commit
`d7e44b2` changes only docs/script). No production bytes changed.

## Replacement source

The goal is to remove ambiguous underlying membership from
`danakt/russian-words`, not to change language algorithms. Use the same
independently declared morphological data family already used for RU morphology:
[pymorphy3-dicts-ru 2.4.417150.4580142](https://pypi.org/project/pymorphy3-dicts-ru/2.4.417150.4580142/).
The wheel's actual METADATA separately declares MIT for code and CC BY-SA 3.0
for data; its actual meta.json identifies OpenCorpora source revision 417150,
source version 0.92, 391778 lexemes. The generator's
[README](https://github.com/no-plagiarism/pymorphy3-dicts) corroborates the source.
Original OpenCorpora site availability/independent original license remains a
review consideration. Frequencies use the exact previous registry source
[FrequencyWords 2018 RU](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/README.md)
(CC BY-SA 4.0 dataset; underlying OpenSubtitles rights decision still open).
For a permitted composite adaptation, [CC BY-SA 3.0 §4(b)](https://creativecommons.org/licenses/by-sa/3.0/legalcode)
allows the later same-elements license version; use candidate CC BY-SA 4.0 data
notice plus both original attributions and change description after approval.
No general code license/owner approval inferred.

Actual downloaded/pinned inputs; no raw words, wheel or candidate gz committed:

| Source | SHA-256 |
|---|---|
| OpenCorpora data wheel | `718bac64c73c10c16073a199402657283d9b64c04188b694f6d3e9b0d85440f4` |
| DAWG2-Python reader wheel 0.9.0 | `4fab6fc097bd176cd783cd8421b757348ea5a460789e53b0f6bb64831380bab5` |
| FrequencyWords ru_full.txt | `32dfd94138aea2667ec455dcc8512029e39bd4b8ea70b09410d569b69d511a30` |
| Sorted extracted cp1251 forms | `cd55bbccf4d470b81caebdf993df1aa066b7c0fa52a4e44f9ae1baefc2bab45a` |
| T9 existing build_dicts.ps1 | `c51dc7c076fd9a6a795f186836008456e8c8672ce3c1870d3b20129e5251c1c5` |

Read the hash-checked compiled DAWG, 5140211 records, 3063633 distinct valid
forms; sort ordinally and use the existing independent RU build function
`audit_release_dictionary_provenance.ru`. Existing modern word overlay,
thresholds and blocked typos stay unchanged. No legacy dictionary membership
or frequency values used as input. For parity target, cap at 450000, which
did not truncate anything in this run.

## Actual evaluation

Same runtime and all other data unchanged, temporary copy only, existing
basic and hard autocorrection tests; closed RELEASE_TEST examples not read.
Baseline is the published EN pilot's exact same runtime/baseline data.

| Variant | Words | gzip bytes | Basic | Hard | Hard false positives |
|---|---:|---:|---:|---:|---:|
| Existing dictionary | 450000 | 2330470 | 112/112 | 121/121 | 0/184 |
| OpenCorpora + FrequencyWords | 450000 | 2357352 | 112/112 | 120/121 | 2/184 |
| Same, exclude unobserved padding | 367325 | 1915335 | 112/112 | 120/121 | 2/184 |

All basic false positives and API errors zero. Both replacement variants
failed the hard gate, so no release or threshold weakening. Full variant:
366927 frequency intersection, 146 high-frequency extras, 252 new manually
listed modern words, 82675 padding (weight 1). 337723 legacy overlaps, same
counts for all; 99.1325% of legacy summed frequencies retained, not an accuracy
guarantee. Gzip hashes:
`3ccf07bc19adcb407d2bf8f4c1c085a12b97a6ae923a6b4603f9e832077ce6c1`
(padded), `d0e8c7b74b5e5a191b3acef47344430f780e4cb578d3a91f9193b65bb88cacc2`
(no-padding).

Failures in public developer benchmark only: long typo to "программирование"
returns no correction despite same target count 90 in both candidates; removing
padding did not help. "раст" is absent from OpenCorpora and its frequency 81 is
below the generic outside-lexicon threshold, though present in old dictionary;
"голанг" was absent in both wordlists, but newly included "голан" has frequency
76. New candidate search/scoring behavior still requires investigation; these
specific examples are not enough to conclude the underlying algorithm defect.
Do not add benchmark-only exceptions. Need general rules or independently
documented lexical coverage from licensed sources, plus normal/hard and
predictive-quality checks before admission.

## Reproduce

`scripts/build_ru_dictionary_pilot.py`: supply pinned local wheel, reader,
FrequencyWords file, existing builder, new external output path and receipt.
Use `--no-padding` for second variant. No network/install in the script;
hashes checked before reading, writes outside the checkout only, no overwrite.
The padded output replay matched byte for byte; output guard rejected a production data path. The builder is an experiment, not a production resource upgrade.

## Updated V2 evidence decision

Owner supplied Colab notebook and two historical Gemini PDF exports, and
Gemini confirmed review of its attached screenshots. All agree on prepared
local cache, successful training/export, but no actual initial shard, source
or tokenization output survives. Antigravity and local history likewise did
not recover those source logs. Do not equate configured source list or
115–135M estimated tokens with observed input. Stop broad historical search
unless new primary source evidence appears. Keep old weights for private
development; public model choice/clean retraining still open. No user chats,
screenshots, or notebook committed.
