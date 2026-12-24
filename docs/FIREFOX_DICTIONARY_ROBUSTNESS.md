# Firefox dictionary robustness — RU/EN candidate, 24.12.2026

Branch from `0a0bd748e2514ef3c5ab8e64eb00d6c8b2d5856f`; no resource bytes,
version, manifest, threshold or test-gate changes. Separate engine change
for eventual release integration, not applied to work or the release chain.

## Reproduced cause and general correction

The [RU pilot](FIREFOX_RU_DICTIONARY_PILOT.md) failed one hard typo and two
false-positive cases. Confirmed in real background VM with full actual
dictionaries:

* The correct rare long target "программирование" has frequency 90 in both
  dictionaries. Its rank among actual merged RU runtime words changed from
  59883 to 60118; the fixed SymSpell deletion index quota is 60000. This
  explains lost candidate access despite identical count. The existing
  exact-prefix long-tail scan cannot recover a vowel typo inside the prefix.
  Add a bounded RU one-vowel-prefix recovery for unknown words of length ≥12
  **only when existing generation has no autocorrectable candidate**.
  Require the same phonetic key; maximum 256 total rows across narrow prefix
  ranges. Existing scorer, edit costs, thresholds and quotas still apply.
  No frequency boosting or special treatment of this exact word.
* The previous list contained "раст" (81) and did not contain "голан"; new
  list has no "раст" and contains "голан" (76). Unknown short committed words
  were rewritten by adding/dropping the last letter without sufficient
  evidence. For an unconfirmed short RU OOV rewrite (existing slang protection
  on, no context/personal boost), reject only such single terminal-character
  edits below the already-existing missing-last frequency threshold; leave
  candidates available as suggestions. No word allowlist or benchmark-specific
  constants. Independently authored synthetic tests cover an unrelated rare
  long word outside the deletion index, short terminal addition/deletion,
  and a genuinely high-frequency missing final letter.

Source `src/engine/05b_fuzzy_layout.js`, generated `engine.js` regenerated
with the actual build's render path; subsequent `node build.js assemble`
confirms all bundles already up to date.

## Actual execution

Original runtime f712cc4 and old dictionary standard baseline 112/112 +
121/121, FP=0. New RU original before fix 112/112 + 120/121, 2/184 hard FP.
With patch:

| Data in otherwise identical private test runtime | Basic | Hard | FP | Predict / KSR |
|---|---:|---:|---:|---|
| Old RU + old EN | 112/112 | 121/121 | 0 | not repeated |
| New RU + old EN | 112/112 | 121/121 | 0 | not repeated |
| New RU + new SCOWL EN | 112/112 | 121/121 | 0 | Predict 81.4%, KSR Top-1 30.8% / Top-3 38.8%, realistic 43.5% /52.8% |

All above correction runs exit 0. Combined Predict and KSR exit 0;
Predict mirror Top-1 87.8%, overall MRR .861, compose triggered 48/215,
full-phrase Top-1 66.0%, avg 2.860ms; KSR avg 1.712ms, API and text mismatch 0.
Previous fixed baseline Predict overall 81.4%, KSR overall Top-1 30.9%,
realistic Top-1 43.4%. Not identical ranks asserted. Old T9NL and T9NG remain
in these test copies; does not establish accuracy of future clean weights.

Combined basic cold avg 1.423ms, warm .022ms, bg heap 57.4MB (≤85MB),
content unchanged 320898 B (≤327680). The measured single-run wall timings
are not broad latency proof. New recovery is bounded and not run on known
words or when existing generation yields a viable correction.

New synthetic regression `tests/test_ru_lexicon_robustness.js` reproduces
missing unrelated long target / unwanted terminal edits on unpatched runtime
and passes on patched runtime. Targeted Node `test_autocorrect_safety_i.js`,
`test_autocorrect_v2_engine.js`, `test_v10_ios_engine.js` PASS on original
resource bytes; npm ci, assemble, check (4 bundles, 10 JS) and build all PASS.
No closed RELEASE_TEST or holdout run. Both alternative dictionary files were
reproduced from pinned earlier pilot inputs with exact hashes:
RU `3ccf07bc19adcb407d2bf8f4c1c085a12b97a6ae923a6b4603f9e832077ce6c1`,
EN `90a77343aa886d4685f1f6cdfc7ee015cf61d8635ab32544ef577b4dba72c4cd`.
Neither included in branch or shipped.

## Integration decision

Candidate dictionaries now pass targeted public quality gates with
general engine safeguards. Remaining P0/P1: exact rights/NOTICE for
FrequencyWords and OpenCorpora/SCOWL, fresh N-grams and model,
resource fingerprints and actual final frozen release validation.
No release clearance, no production data replacement. This patch changes
only 05b source and engine bundle; the independently verified E4 private
fix changes 04c/07/background, so integrate slices then rebuild generated
bundle. E4 `e581b67` independent invariants, B1 and Linux symlink regression
all PASS; no need to redo wide E4 measurements now.
