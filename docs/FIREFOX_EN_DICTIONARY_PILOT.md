# Firefox v1: независимый английский словарь (24.12.2026)

Base: `f712cc4dcf97335fcec8f6315eff2ff82c283a50`.
Status: **research-only, not release clearance**.

## Inputs and actual source evidence

The old 120,000-row EN dictionary is reproducible, but its `dwyl/english-words`
membership has unresolved upstream rights. Replace that input, not the runtime.

* SCOWLv2 official generated US/GB-ise lists: tag `rel-2026.02.25`, output
  commit `71d7dd07676edb60ade43552e10b41314b7e9287`.
  [Generator/license](https://github.com/en-wl/wordlist/blob/rel-2026.02.25/Copyright),
  [generated output](https://github.com/en-wl/wordlist-diff/tree/71d7dd07676edb60ade43552e10b41314b7e9287).
  Publisher grants redistribution/modification/sale with attribution; it also
  describes COCA-derived inputs as authorized under its NDA. The generated US and
  GB lists are selected, not the full database or Australian list. Before bundling,
  retain the full upstream copyright file in notices/supporting documentation
  and record applicability of its additional notices (including UKACD).
* FrequencyWords 2018 EN, exact prior registry pin
  `525f9b560de45753a5ea01069454e72e9aa541c6`,
  [source and license](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/README.md).
  The publisher declares CC BY-SA 4.0 for content, MIT for code. Use attribution,
  change notice and ShareAlike for the derived dictionary if admitted; the underlying
  OpenSubtitles source rights remain a separate release decision. A publisher
  license is evidence, not proof of every third-party right.
* Alternative clean frequency input: G3 from approved Tatoeba + Russian Common
  Voice text pilot, EN train only, 249998 tokens, receipt
  `a52de01bcadc425fb7527cdfe698f298641062c4da339de41712a2af084c4a1c`.
  No additional corpus data was downloaded for this comparison.

Actual SHA-256 (downloaded locally, exact commit; no input/output data committed):

| File | SHA-256 |
|---|---|
| SCOWL en_US.txt | `4ff7e0b6d86763e1e042ffd746e94cdf4432618702deac303a1669e2a838db04` |
| SCOWL en_GB-ise.txt | `82b22843c9958a1efac291e0ea7dbef22ce227dd4e5ca0fd84043cbc62e0a4f1` |
| SCOWL Copyright | `090575a131b4260926c7a6b30a90aca0f5db5fbb5c46778e0c5855227bf6ebc3` |
| FrequencyWords en_full.txt | `7fea67ab954e2c01df6c608c9826e594cf36f8823b3243554f88245fb75dc506` |
| FrequencyWords README | `a92fcc50e27f7b2d5860ec1c1ce794dc4c892d945bfa4c8c3136cdfd213ee710` |
| Clean G3 EN counts | `e7f77c453fa2cf709f82e0aaa4db1d1df8d7a3c5d1c14dade8d655a2fa500cef` |

## Measured result on the actual Firefox candidate runtime

Three otherwise identical runs in a disposable copy of the runtime (only the EN dictionary
bytes differ; same code, RU dictionary, n-grams, V2). Ran the existing
`node scripts/benchmark.js` and `node scripts/benchmark_hard.js`; no criteria
changed and no closed RELEASE_TEST examples inspected.

| Candidate | Words | gzip bytes | Basic correction | Hard correction | False positives |
|---|---:|---:|---:|---:|---|
| Existing | 120000 | 586336 | 112/112 | 121/121 | 0 |
| SCOWL + clean pilot counts | 110642 | 319977 | 104/112 | 106/121 | 0 |
| SCOWL + FrequencyWords | 85077 | 445738 | 112/112 | 121/121 | 0 |

All had zero API errors; existing and FrequencyWords variants exit 0 on both
benchmarks; clean pilot variant exits 1 on both. The smaller SCOWL list by itself
covers 99.9% of the top 1000 legacy words and 97.6% of the top 10000.
SCOWL+FrequencyWords has 74339 common words with the legacy dictionary, all
74339 with identical counts, retaining 99.7478% of its summed counts, not a
real-world accuracy guarantee. 10738 candidate-only words, 45661 legacy-only.
The clean pilot sees actual EN counts for 22629 SCOWL forms; 88013 receive
default weight 1. Its weak frequency scale causes missed corrections: do not ship
this variant and do not weaken thresholds to make it pass.

Candidate output SHA-256 (gzip mtime=0):
* FrequencyWords: `90a77343aa886d4685f1f6cdfc7ee015cf61d8635ab32544ef577b4dba72c4cd`
* Clean counts: `bcc422ad3a800a091e183afe44d9d03e2633d8bc06b605c70824117b2fd0335e`

Both reproduced byte-identically by the committed local-only builder
`scripts/build_en_dictionary_pilot.py`. It pins SCOWL and FrequencyWords input
hashes, requires an expected clean-counts digest, refuses output inside the repo
and overwriting existing files. The FrequencyWords variant uses existing
`audit_release_dictionary_provenance.en` logic on SCOWL membership, preserving the
production thresholds and contraction handling. High-frequency extra words may
come from FrequencyWords as in the original algorithm. No legacy dictionary
membership or counts used as an input to either builder.

## Decision and next steps

Prefer the FrequencyWords variant **conditionally** if the data rights decision
approves its aggregate frequency source and required notices, followed by a
focused predictive-quality check. If not admitted, use larger clean EN training
counts and rerun the same correction gates; do not confuse sparse pilot results
with full corpus quality. No runtime, dictionary, weights or strict registry
status changed, and neither variant published. RU resource work remains separate.

The original V2 Colab notebook supplied by the owner on 24.12.2026 retains actual
cell 5 cache-hit output, cell 6 successful training command (returncode 0,
`--resume` present but actual checkpoint restore unproven), and cell 7 4-layer
export verification. It does not retain initial per-source tokenization or
shard receipts. The existing distinction between weight SHA-256
`9676595d…` and snapshot SHA-256 `9938bb1b…` is already corrected in the
candidate's `scripts/TRAINING_PROTOCOL.md`. This notebook evidence does not
clear the V2 corpus gate. Raw user notebook and conversation were not committed.
