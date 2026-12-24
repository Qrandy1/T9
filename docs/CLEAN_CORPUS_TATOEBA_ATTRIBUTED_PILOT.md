# G0/G1: Tatoeba attributed originals (RU/EN) — diagnostic intake

Checked 2026-12-24. Private diagnostic acquisition only; no model training, no distribution, no production replacement. The source declaration is CC BY 2.0 FR, not CC0. Source-specific authorization for an exact mixed corpus and derived weights/N-grams remains separate.

## Publisher and exact bytes

- [Russian per-language exports](https://downloads.tatoeba.org/exports/per_language/rus/), [English exports](https://downloads.tatoeba.org/exports/per_language/eng/), [download format](https://tatoeba.org/en/downloads), [terms of use](https://tatoeba.org/en/terms_of_use), [attribution FAQ](https://en.wiki.tatoeba.org/articles/show/faq). Detailed exports are six fields (sentence ID, language, text, author, created, modified). Base ID 0 marks an original sentence. The two detailed exports reported the same Last-Modified (2026-12-19 06:33:54 GMT) and identical per-file ETags and sizes before and after transfer.
- RU detailed: 23,874,095 bytes; SHA256 `1965eea010b026a1e43664ca85624559a892fea726276242a02e0ddb902103cd`.
- EN detailed: 35,058,895 bytes; SHA256 `78882e1309849bc7e58f3a5e3528588a64d51eb868f670a0ad04e11cf4b4fc62`.
- Four previously pinned per-language base/CC0 inputs are checked by the script; prior CC0 source IDs are excluded entirely. Composite revision `cabf192be43f7c4407a6b88280a85a9e95cfb86e6001e2201596e8c3aa1eee8d`.

## Actual intake (one full run)

| Language | Input rows | Accepted original sentences | Lexical tokens | Unique normalized-token count | Exact duplicate rows | Attributable contributor count |
|---|---:|---:|---:|---:|---:|---:|
| RU | 1,246,798 | 199,919 | 1,230,860 | 1,224,935 | 1,260 | 500 |
| EN | 2,043,615 | 1,314,848 | 9,653,042 | 9,646,076 | 1,311 | 2,734 |
| Total | 3,290,413 | 1,514,767 | 10,883,902 | 10,871,011 | 2,571 | not additive |

The script rejects translated/unknown-base sentences, missing attribution, invalid dates, old CC0 IDs, text containing identifier/quotation/markup heuristics, control characters, unsupported alphabets, mixed languages, short and repetitive text. Exact normalized duplicates are *counted* here, not removed; G2 must deduplicate globally. Heuristic screening is not a guarantee of absence of personal information or third-party quotations. Author names and sentence URLs are written only to a private attribution sidecar, never to training input or Git. Original sentences and per-source license declarations do not alone prove every contributor's rights. Preserve all relevant attribution and licensor notices; obtain an explicit decision on derived resource distribution before release.

Private output `intake.jsonl`: 509,426,571 bytes, SHA256 `a957971e4563fb5b1a1e4475e9bc358dd0d226d98d2594f77d3c7a2725377ff4`.
Private `attribution.jsonl`: 253,128,207 bytes, SHA256 `5ba390b2a94f33e188235da4d5032a398ad06ca91acae0bb2b04e28f1a46dce2`.
Receipt SHA256 `bb05c3bf76e54388ef990fa5b8d1a5b44f78541d843890f48a4b815b4ce0d26d`.

## Reproduction and next step

`python -B scripts/pilot_tatoeba_attributed_originals.py --ru-detailed <...> --en-detailed <...> --ru-base <...> --en-base <...> --ru-cc0 <...> --en-cc0 <...> --out <new-private-dir>`

The outputs are pre-split intake, not 10.9M train tokens. To improve balance, select a bounded deterministic EN sample and combine with approved RU/EN conversation and formal data BEFORE family/global deduplication, DEV exclusion and a fresh train/validation split. Do not silently add sources to the already pinned UNPC pilot or append to an existing split. Keep attribution mapped to selected source IDs. No G2/G3/G4 PASS, no quality claim, no actual training or production distribution in this branch.
