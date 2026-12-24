# Clean starter bigram/trigram pilot — 24.12.2026

**Research only / NO-GO for replacement on the small pilot.** The current
starter JSON resources have unresolved original lineage. Provide a deterministic
alternative from the already admitted prior Tatoeba+Common Voice text, not from
the historical phrase tables, V2, N-grams or user input.

`scripts/build_starter_ngrams_pilot.py` requires the externally pinned complete
G3 diagnostic receipt, checks input train bytes/hash and counts, only reads G2
train rows, rechecks identities, no validation, corpus download or old resource
read. Count adjacent same-script 2/3-grams within token runs only, by global
connected family; require at least three distinct independent family IDs.
Use bounded SQLite counts, family support then raw counts and lexical ties;
maximum 10 successors/context, 600 RU +400 EN bigram contexts, 120 RU +100 EN
trigram contexts. Output canonical two JSON files and receipt in a new private
directory outside the repo. No publication or claim of privacy guarantee:
family support reduces one-off text exposure but does not prove PII-free
contents; upstream screening and rights review remain required.

Actual approved prior G2 train: 48177 rows, 250000 RU +249998 EN lexical
tokens, train SHA `c7b2fd2e763e812145a1d04d6b4481e5d58d8d62d1e635047eea76732a16e5ca`,
G3 receipt SHA `a515a81e51791ca6f5f223eebf1e07a9ad669bb60c070f98234d7e004f301648`.
Output bigrams 1000 contexts /5719 edges /105281 B,
SHA `0b84aec8af5c83ac1b8192cde794ec67a0185e49f87f20434b3a57e6512f24ca`;
trigrams 220 contexts /1109 edges /22533 B,
SHA `96a8c99cdecda1814b04e915d5ece2a24e9e1b4e6511a01b92c682f74887b794`.
Fresh replay matched both JSON files exactly. Old starter data not used in
derivation; only comparison after the run. No raw text/outputs committed.

## Actual evaluation

Same prior morphology+RU/EN candidate runtime, with old V2+T9NG, flip only
starter tables in a disposable copy. Existing public DEV, no holdout or
closed RELEASE_TEST.

| Metric | Old starter | New starter |
|---|---:|---:|
| Basic correction | 112/112 | 109/112 (exit 1) |
| Hard correction | 121/121 | 121/121 |
| Predict overall Top-1 / MRR | 80.9%/.858 | 77.7%/.833 |
| KSR Top-1 / Top-3 | 30.9%/38.9% | 30.1%/38.1% |
| Real-input KSR Top-1/Top-3 | 43.6%/52.8% | 42.7%/51.9% |

0 hard FP, no API or KSR text mismatch errors. Three missing real-word
context corrections (public DEV): "как деда", "я туи", "how ate".
Observed support/ranking of corresponding expected bigrams in the small
train is insufficient: counts 1, 6, 5 respectively, not among new top
successors. Do not tailor or add benchmark-only rows; thresholds unchanged.
Small pilot lacks conversational support. Need larger **conversational**
not merely formal input, or validated author-owned curated starters.
Rebuild with independently authorized larger train and compare once.
