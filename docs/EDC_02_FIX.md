# EDC-02 — do not apply delayed correction at a different caret location

24.12.2026. Base: `feature/18.5-content-privacy@7f1df0efacfb195ff77cd5fab82a871de47392e9`. Independent editor audit: [98f2fd0, EDC-02](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/EDITOR_COMPATIBILITY_AUDIT.md). No merge of A/B, editor audit, research or work; no change to PLAN, ranking, dictionaries, version, settings contract or privacy display.

## Defect and fix

In `src/content/08_autocorrect_and_events.js:tryAsyncAutocorrectAfterTrigger`, the asynchronous contenteditable branch searched backwards from the **current** caret for the requested typo and trigger. With identical text in another paragraph, the search could succeed there; target focus and a valid suffix are insufficient to establish the original location.

Capture the original start text-node reference, numeric offset and parent before native trigger insertion, rather than relying on a live DOM Range (whose boundaries can move). At response time, derive the candidate's start from existing segment collection and require the same node, offset and parent. Reject ambiguous/rebuilt nodes instead of redirecting a correction. The check applies to CE typo, layout and lookback responses, before mutation; input/textarea behavior remains unchanged. Existing suffix, context, timing and edit-range checks remain. Append-only typing at the original location remains supported; a framework reconciliation replacing the node may now safely skip the late correction.

This is a scoped fix, not a proof against every editor mutation or a fix of EDC-01/03/07. In particular it does not claim that reference+offset can identify an arbitrary document-model transaction after same-node content is externally rewritten. No system IME or Chromium acceptance is claimed by this test.

## Tests

- `tests/test_autocorrect_v2_content.js` adds deterministic delivery of an explicitly synthetic typo response (no claim about ranking); four cases: same-location positive control, movement to another paragraph with identical typo, movement to another offset within the same node, replacement of the text node. Rejected cases assert text and caret unchanged. Original actual ranking, fast-typing and cancellation checks remain.
- Before fix, on the privacy-A base, the new Node regression fails at the second paragraph: it becomes corrected instead of remaining untouched. After fix, all four pass.
- The independent audit's original real Firefox latency-only probe returned no correction on this run of A (for both its original typo and a second example); no genuine-response positive control was established. To isolate the response handling from ranking, the **new** real Firefox regression intentionally injects a valid synthetic typo reply at the transport boundary of a disposable copy. It uses ordinary native keyboard/pointer input and checks both paragraphs, markup and caret. This is not a measurement of natural frequency or engine quality.
- Firefox ESR 153.8.0, pinned Debian browser archive SHA-256 `617eb4cb88a9b9cdb4960de96ef6312cfe8bb79c634ac4cc6b5ee89e5c1079cb`. With injection, the original A bundle (SHA-256 `76f98f422bd58af418794e86342a0f2db2be4b8b76ddea1f4b48b3e3410cded7`) passes positive control but corrects the wrong paragraph after movement. The fixed bundle (SHA-256 `ccafcf2991c06cc762ad162aceeeaf3a8cd82f8c6075ca3348ad4b66b5ac2cde`) passes both scenarios; 327,358 bytes, under existing 320 KiB target by 322 bytes. No change to thresholds.

## Reproduce

```sh
npm ci
node build.js all
node tests/test_autocorrect_v2_content.js
npm run test:parallel

# In a separate checkout of the editor audit branch (or extract just its adapter
# from the pinned audit commit), install/use a compatible Firefox ESR.
# See audit's FIREFOX_BIDI_ENVIRONMENT.md for the original documented runtime.
export T9_FIREFOX_BIDI_ADAPTER=/path/to/audit/research/editor-compatibility/firefox-bidi-adapter.js
export T9_FIREFOX_ESR_PATH=/path/to/firefox-esr
node tests/e2e/stale_ce_correction.js
# Optional: same test against unpacked original privacy A package.
# Positive control should pass and stale-movement assertion should FAIL.
T9_FIREFOX_DIST=/path/to/original/dist/firefox node tests/e2e/stale_ce_correction.js
```

Actual browser test uses loopback synthetic pages, isolated temporary copies and profiles. The independent audit's adapter remains on its own branch; it is not duplicated or merged into release sources.

Final checks: clean-clone npm ci with a disposable cache; build/check both targets; full parallel Node suite **33/33**, the same three known model exceptions as base; unpacked package inventory **26/26 files** each. The dedicated real Firefox test returns 1 at the stale-location assertion on A, and 0 after the fix, with both positive and negative controls passing. No other branch was merged.
