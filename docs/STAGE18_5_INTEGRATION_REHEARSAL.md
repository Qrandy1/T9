# Stage 18.5 — A+B integration rehearsal

24.12.2026 • **review candidate, not release approval.**

Parents (checked actual remote refs):
- A + all four EDC fixes + content size headroom: `feature/dot-edc01-cancelled-editor-edits@a207204d90449e4363be9769f1e78f2ac0ea9396`.
- B background privacy: `feature/18.5-background-privacy@65fd03b90a62f524e2e887bbecae56c2afe2cd2d`.
- Common ancestor: `integration/stage-18@12c2ed5a84be56669f63e4e165d086c936625f80`.

Review branch is independent; do not merge to work or integration/stage-18 as part of this rehearsal. Existing remote branches, editor audit, research branches and license audit remain untouched.

## Merge and invariants

Git three-way merge completed automatically, **zero unresolved conflicts**. 15 paths changed in both branches: PLAN.md, tests/helpers/mock_env.js, tests/test_adaptive_and_history.js, tests/test_autocorrect_v2_content.js, tests/test_calc_translit_stats.js, tests/test_editor_ux_hardening.js, tests/test_mobile_t9_ux.js, tests/test_neural_reranker.js, tests/test_phase2_edit_selection_editors.js, tests/test_regressions_and_popup.js, tests/test_settings_full.js, tests/test_stress_and_join_dedup.js, tests/test_v097_polish.js, tests/test_v098_context.js and tests/test_v10_ios_engine.js. The merge retains both sets of test changes, including A's protected renderer mock and compaction-aware settings audit, and B's explicit browser sender fixtures/authorization assertions. C1–C5 and known-failure records not weakened. PLAN contains both actual A and B statuses; no additional boxes marked merely due to merge.

Verified by `git diff --cached --exit-code` against each parent before commit:
- `src/content/`, generated content.js, build.js, both manifests and privacy-display.html/js byte-for-byte identical to A+EDC parent.
- `src/engine/`, `src/background/`, engine.js and background.js byte-for-byte identical to B parent.
- data/, icons/ and emoji.js identical to common integration ancestor. No changed dictionary/model, no version bump, no new permissions beyond the established A/B changes.
- Static scan of 19 literal message types sent by src/content/ vs 17 profile-administrator types found **zero intersections**. This is supplementary evidence, not a proof of every dynamically constructed message; actual sender checks were exercised below.

Generated bundle SHA-256:
- content.js `7eee0577ea023f87e4adac0ff5bf4812111d9152c11f56558cb577ef64ac32b3`
- background.js `34ba89d0ed83a981e0c011cadce26416d69c3ac4dea673dd72f28883a91f9258`
- engine.js `15e5e5b46091c0d904f8eead0bda9305329f12bd12e0fa0e7d21853210e9d80c`

No production integration-specific changes were required. Added only this report and test-only enhancements to the existing B real-browser runner (optional stock ESR launcher plus B2 normal-profile real-sender probe).

## Verification

Fresh clone; npm ci (temporary npm cache); build.js check and all; exact allowlisted package checker PASS: Firefox 26/26 files, 14,749,829 bytes; Chromium 26/26, 14,749,664 bytes. content.js 316,629 bytes (11,051 below unchanged 320 KiB ceiling).

**39/39 Node suites**, static build check PASS, same three known model exceptions as parents. Includes B1/B2/B3 and A/EDC suites.

Three existing benchmark gates:
- Autocorrection 112/112; context prefixes 5/5; false positives 0/40 words, 0/16 pairs, 0/53 sentence words; API failures 0.
- Hard benchmark 121/121; FP 0/184, personal model 2/2; API failures 0.
- Punctuation 167 TP, 0 FP, 109 FN, protected-example gate PASS.
- Content init sample 0.337 ms, tiny iframe 0.046 ms, 59.2 MB background heap; all resource gates pass. Timing sample only; not a new speed claim.

### Real Firefox ESR 153.8.0 (native BiDi)
All actual extension packages copied to disposable profiles, synthetic loopback fixtures, no real accounts. Pinned stock Firefox archive SHA-256 `617eb4cb88a9b9cdb4960de96ef6312cfe8bb79c634ac4cc6b5ee89e5c1079cb`.

- EDC-02 2/2 (deliberately delayed synthetic reply, real keys and caret).
- EDC-07 4/4 (genuine reply, bare/rich and history).
- EDC-03 7/7 (genuine reply, synchronous controlled formatter).
- EDC-01 9/9 (genuine reply, forced native CE fallback; explicit veto and unreadable paste).
- A scoped hostile-page probe PASS: actual personal marker in isolated renderer; page cannot read it, forged channel rejected; blur and OTP renderer text cleared.
- B1/B3 actual sender probe PASS: normal/private/private mode flags [false,true,true], private cache [false,false], ordinary cache [false,true], private learning denied, per-tab temporary exclusion isolated, closed private window exclusion cleared on reopen, private marker absent before and after cleanup. Web-content admin command denied; real extension-owned stats/add/clear/reset accepted.
- Added real B2 normal-sender checks: `storeOriginalWords:false` observed by actual background; explicit automatic learn/commit return false, log entry null, repeated query cache [false,false], unique opt-out marker absent after persistence wait. Re-enable storage; genuine normal learning succeeds and marker persists; full reset removes that marker. No UI toggle implemented.

### Remaining release gates

- Actual Chromium runtime, full A3 and real OS IME unverified. Scoped A smoke is not full A3, and known Ghost continuity/geometry concerns remain. No store publication.
- B2/B3 still need UI/settings/backup contract and error presentation (18.5-C); previous persistence and clear limitations remain in PLAN. Real B2 test covers the stated subset, not every path (Node suites cover more).
- Licensing is a separate branch/audit NO-GO. Data bytes preserved here, not rights clearance; actual corpus lineage and required notices unresolved. No permissions/license declaration or version changes here.
- The four reproducible EDC paths are verified in the respective browser conditions. Arbitrary editors, asynchronous formatting and genuine clipboard/IME not guaranteed.

## Reproduce

```sh
npm ci
npm run test:parallel
node build.js all
node build.js check
node scripts/check_release_package.js
node scripts/benchmark.js
node scripts/benchmark_hard.js
node scripts/benchmark_punctuation.js
node tests/e2e/build_fixtures.js
export T9_FIREFOX_ESR_PATH=/path/to/firefox-esr
export T9_FIREFOX_BIDI_ADAPTER=/path/to/audit/research/editor-compatibility/firefox-bidi-adapter.js
node tests/e2e/background_privacy.js
node tests/e2e/content_privacy_bidi_smoke.js
node tests/e2e/stale_ce_correction.js
node tests/e2e/prosemirror_autocorrect_undo.js
node tests/e2e/formatted_autocorrect.js
node tests/e2e/cancelled_ce_fallback.js
```

[Audit adapter](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/firefox-bidi-adapter.js). The B runner retains its original Playwright Firefox path when T9_FIREFOX_ESR_PATH isn't set. Do not copy test plumbing into shipped dist. Review candidate only; decide on a separate integration after independent review.

Independent clean local clone of the review candidate: npm ci, four regenerated-bundle checks, both identical package inventory hashes and no tracked diff.
