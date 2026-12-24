# Common Voice RU supplement and combined Tatoeba+CV pilot (24.12.2026)

**Complete local diagnostic, NOT approved for production/distribution/model training or Q3 expansion.** Owner explicitly approved only the pinned RU text file and local diagnostic. No audio, account data, other files or model training. Actual public-source provenance is stronger than old unbound corpus; it is not legal clearance or a guarantee of no personal/third-party text. Tatoeba original pilot [recorded separately](CLEAN_CORPUS_TATOEBA_FIRST_REAL_PILOT.md). No runtime modifications. Firefox/AMO first remains the owner priority.

## Exact source

Mozilla Common Voice official [repository README licensing section](https://github.com/common-voice/common-voice/blob/913cb7a6eedc177d07eeef9b3ea3191072d5baaf/README.md#licensing-and-content-source) distinguishes MPL repository code from CC0 sentence text, and [project contribution terms](https://commonvoice.mozilla.org/en/terms) grant CC0 text contributions. [Bulk submission guidance](https://github.com/common-voice/common-voice/blob/913cb7a6eedc177d07eeef9b3ea3191072d5baaf/docs/submitting-bulk-sentences.md) specifies copyright-free/permissioned material and source documentation. [Exact chosen Russian text file](https://github.com/common-voice/common-voice/blob/913cb7a6eedc177d07eeef9b3ea3191072d5baaf/server/data/ru/sentence-collector.txt) pinned to commit `913cb7a6eedc177d07eeef9b3ea3191072d5baaf`, Git blob `1c91cd5386c6c4d733a83f988f68ec7169d8a52e`, 5,251,568 bytes. Actual fetched bytes matched Git blob and size, SHA-256 `e0869a008310c452f63fd02e4d52f8abc58df2de73e558c486719161e3ad1b87`. Selected Sentence Collector text only; no Europarl or translated bulk files, no voice. Individual row citations are not present in the flat export: rights/PII screening still limited. Two private owner approvals bound by actual source hashes, no raw evidence, corpora, row IDs, weights or derived binaries published.

## Supplement diagnostic (exact normalized duplicates)

46,091 input rows; 43,482 unique eligible rows, 381,481 RU lexical tokens, 48,694 distinct normalized forms, 35,596 forms not observed in Tatoeba eligible rows. Compared all 60,021 admitted Tatoeba rows (including data excluded by cap). Rejections: 1,622 short, 763 potential quote/personal, 211 exact duplicates within Common Voice, 13 exact overlap with Tatoeba. Independent DEV whole exact and known 5-gram exclusion. This preliminary count is **not** a global near-family train split. Diagnostic candidate-only stable exact split can fill the previous RU gap 125,356 tokens without exceeding cap. Receipt SHA-256 `26e3d3dd6bdeb2f2f5c0ae3bc58f7cba2f952d22ee528fe1622e0570b44f4729`.

## Actual combined Q1/Q2 run

Used existing native G2/G3 from exact local-adapter 177cdf2; distinct real combined mode; validated original Tatoeba receipt, actual pinned CV input and its recorded scope. Whole-family split **after global exact/near dedup across both sources**, stable 250k/language cap, same immutable DEV exclusion set. No legacy fallbacks, model or production assets used for scoring. Full combined receipt `a52de01bcadc425fb7527cdfe698f298641062c4da339de41712a2af084c4a1c`.

| Metric | Tatoeba alone (prior observed) | Tatoeba + CV actual |
|---|---:|---:|
| G1 input rows | 64,668 | 110,759 |
| G1 admitted after pre-screen | 60,021 | 103,727 |
| Train RU lexical tokens | 124,644 | **250,000** |
| Train EN lexical tokens | 250,000 | **249,998** |
| Train documents | 34,537 | 48,177 |
| Validation RU/EN | 42,005 / 128,411 | 137,170 / 128,138 |
| Validation documents | 14,949 | 25,808 |
| Exact duplicate rows; near union edges | 101; 120 | 325; 168 |
| Cross split (family, declared family, doc, exact normalized) | 0/0/0/0 | 0/0/0/0 |
| DEV exact and 5-gram overlap in train | 0 / 0 | 0 / 0 |
| N-gram vocab RU / EN | 832 / 1061 | 1725 / 1058 |
| N-gram total vocab | 1893 | 2783 |
| Bi entries / tri entries | 3420 / 1711 | 4616 / 2255 |
| DEV Predict target-covered (215) | 50 | 63 |
| N-gram-only top1 / top3 / MRR | 12 / 13 / .06066 | 11 / 13 / .05833 |
| DEV KSR observed forms (927) | 817 | 842 |
| DEV KSR NG vocab hits (927) | 473 | 499 |
| DEV next-token top3 (834) | 54 | 59 |

Combined CV accepted 43,706 after marker/short filtering; duplicates deliberately handled by global G2. 29,248 quota-excluded train groups (RU 162,043 / EN 136,716 tokens); no reassignment to validation. Candidate T9NG raw 70,116 B, gzip SHA `dffdb6eb6387e1ce6b221cd9fd9aea434d7cb81eb6ad9e1fb18f7fe3b2633eb5`. Independent decoder and shipped JS parser agree. VO=0, no approved POS dependency. Broader coverage is observed, slight isolated top1/MRR decrease also observed. **Not the full production engine benchmark or causal same-size A/B:** token mix, RU volume and split changed. No claim that quality improved universally or that the tiny diagnostic can replace shipped N-grams.

## Reproduction (only with genuine approved private inputs)

`research/common-voice-ru-pilot/analyze_common_voice_ru.py <private CV file> <private prior pilot-out> <approved native modules directory> <new-private-receipt.json>` and `combined_pilot.py <private CV directory> <private original Tatoeba root> <approved native modules directory> <fresh private output>`. Both scripts require exact historical input/source hashes, and combined runner validates actual prior Tatoeba admission plus owner-supplement scope receipt. No downloaded data or private owner evidence in Git; scripts are scoped one-off offline experiments, not approval issuance tools. Actual artifacts stayed in disjoint private directories. No new broad multi-browser audit: runtime unchanged.

Next decision: modest RU expansion succeeded, but 500k total train tokens still far below historical shipped resource training. Local Antigravity follow-up [a2ee636](https://github.com/Qrandy1/T9/commit/a2ee63677d31865622713ad43dfbe06d03339bfa) did not recover actual V2 inputs. Consider releasing only legally cleared resources with quality validated (Savant fallback in progress) or expanding clean corpus and training only after explicit scope. Do not endlessly repeat analyses of the same snapshot. No force push or merge into work.
