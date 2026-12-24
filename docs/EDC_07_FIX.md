# EDC-07: Backspace restoration in bare ProseMirror

24.12.2026 • base `feature/dot-edc02-stale-correction@d11827f08c5ea9f7bd3c44be92988b20dd410268` (includes privacy A and EDC-02). Independent editor audit: [98f2fd0, EDC-07](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/EDITOR_COMPATIBILITY_AUDIT.md). No merge of B, the editor audit, research or work. No changes to PLAN, version, ranking, model, privacy display or editor mutation algorithm.

## Reproduction and correction

In real Firefox, after typing `првиет` and pressing Space the correct result is `привет `. With the caret at the equivalent parent boundary `(P, 1)`, Backspace previously deleted the trailing space natively, yielding `привет`, instead of restoring the original `првиет `. The DOM, model and serialization all exhibited this. Rich text with a preceding bold node and a text-node caret already worked.

`src/content/08_autocorrect_and_events.js:tryUndoLastAutocorrect` used the raw selection range whereas Ghost undo already uses `editorRange`. For a parent boundary, suffix construction produced a range ending in the paragraph, not wholly inside one text node. The same-node edit guard rejected it. Use the existing `editorRange(target.el, sel)` helper for this one path too. It normalizes only the equivalent collapsed boundary immediately following a nonempty direct text child in ProseMirror, on a cloned range. No crossing marks, atoms, line breaks or block boundaries. All original validation and native fallback behavior remain; no new DOM write or selection mutation is introduced.

This fixes the demonstrated equivalent-boundary undo failure. It does not fix unrelated EDC-01/03 formatter behavior or claim to support arbitrary document-model transactions, very old undo actions, every rich editor, real OS IME or Chromium.

## Evidence and checks

- Base content.js SHA-256 `ccafcf2991c06cc762ad162aceeeaf3a8cd82f8c6075ca3348ad4b66b5ac2cde`; fixed `250a80cf1219923d989afc13a31683533e366fb08cc689ce204652552440d8e4`.
- Four added Node regression cases use a controlled synthetic autocorrect reply: raw text boundary (control), equivalent parent boundary (bug), ordinary editor parent boundary (native fallback), parent after marked element (native fallback). The original base failed at the equivalent-parent Backspace assertion; fixed passes all four. Earlier EDC-02 tests are retained.
- Real Firefox ESR 153.8.0 with the independent audit adapter: original A+EDC-02 failed the bare and delayed-history Backspace step (model/DOM `привет`, caret 6; initial correction had `[1,"P",1]`). Rich adjacent strong-text case passed as a control with a real text-node boundary. No synthetic typo reply in this browser test: actual shipped extension returns and applies the correction. The temporary adapter bootstraps only synthetic settings/readiness.
- Full Node 33/33; the same three known model exceptions as base. Both Chromium/Firefox builds and original release package inventory passed, 26/26 files each.
- Built content.js is 327,367 bytes (+9), 313 bytes below the established 320 KiB ceiling. No size threshold adjustment.

## Reproduce

```sh
npm ci
node build.js all
node tests/test_autocorrect_v2_content.js
npm run test:parallel
# Build the real local fixture AFTER Node tests (which can remove dist/).
node build.js all
node tests/e2e/build_fixtures.js
export T9_FIREFOX_BIDI_ADAPTER=/path/to/audit/research/editor-compatibility/firefox-bidi-adapter.js
export T9_FIREFOX_ESR_PATH=/path/to/firefox-esr
node tests/e2e/prosemirror_autocorrect_undo.js
# Exact original d11827f unpacked package may be provided for the red run.
T9_FIREFOX_DIST=/path/to/original/dist/firefox node tests/e2e/prosemirror_autocorrect_undo.js
```

The pinned [audit adapter](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/firefox-bidi-adapter.js) remains external to this branch (no merge, no duplicate). [Runtime instructions](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/FIREFOX_BIDI_ENVIRONMENT.md). Debian Firefox archive SHA-256 `617eb4cb88a9b9cdb4960de96ef6312cfe8bb79c634ac4cc6b5ee89e5c1079cb`. Test uses temporary profiles/package copies, loopback and local fixtures only. The regression runner verifies text, JSON marks, model + DOM caret and history with native keys. No real accounts or user data.

Final four-case real Firefox run on fixed SHA: bare Backspace PASS; rich Backspace PASS; bare Backspace → Ctrl+Z (corrected text) → Ctrl+Shift+Z (restored typo) PASS; rich Backspace → Ctrl+Z → Ctrl+Shift+Z PASS, preserving the original strong mark on "alpha" throughout. The test verifies both caret positions, DOM, model and serialization, not only visible text.
Exact four-case baseline rerun: 2 PASS (rich and rich-history), 2 FAIL (bare and history at the Backspace assertion); fixed: 4/4 PASS. The prior EDC-02 real Firefox controlled-response regression was rerun on this fixed SHA too: both same-location and moved-caret assertions PASS. No code change to the prior fix.
