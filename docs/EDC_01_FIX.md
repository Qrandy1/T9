# EDC-01 — declined editor edits must not consume the native key

24.12.2026 • base `feature/dot-content-size-headroom@4ed3bfbd0537ecaa4034ab261bbfec2a0a8e9b05` (privacy A, EDC-02/07/03 and size headroom). Independent audit [98f2fd0, EDC-01](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/EDITOR_COMPATIBILITY_AUDIT.md). No merge of B, editor audit, work, research or other agents' changes. No change to ranking, data, version, manifest, PLAN or size threshold.

## Defect and resolution

In `src/content/04_caret_and_editing.js:replaceContentEditableText`, canceled generic beforeinput or paste was treated as successful even when the editor made no text change. Key handlers then prevented the real Space, Tab or Backspace. The helper also temporarily selects the replacement range; simply returning false without restoring the prior caret could leave the native key acting on the selected word.

- Separate fallback outcomes: **text changed** (handled; no second mutation), **ignored** (uncanceled and unchanged; existing next adapter may be attempted), **declined** (canceled or only zero-width decoration changed; stop this edit, no further fallback; return false).
- Snapshot original anchor/focus nodes and numeric offsets before selecting the replacement. On decline, restore the original selection/direction when its points remain attached to the focused editor. For same-node, zero-width-only decoration changes, map to the equivalent visible-text offset; do not guess a position into changed text or steal focus from another field. The existing editorRange/canReplaceRange and native no-op → beforeinput behavior are preserved.
- Apply the same decline check to the existing Quill StaticRange path and generic synthetic paste fallback. The successful handled paths remain compatible; a canceled-but-real substantive text change does not cause a second insertion.
- Additional observed Firefox hazard: even with populated DataTransfer, the synthetic ClipboardEvent's own `clipboardData.getData('text/plain')` returned empty. Sending it anyway can make a naive formatter replace its selection with empty text. Verify the event payload equals the expected replacement **before dispatch**; if unreadable or different, stop and restore selection, leaving the original key native. No unsafe page bridge or blind DOM fallback after this failed precondition.

Scope: explicit veto/no substantive change and verified payload guard. Existing substantive text-change recognition is not a general guarantee of exact semantic editor transactions (an arbitrary editor can transform/reconcile content or defer writes). The fix intentionally does not reconstruct a disconnected DOM node or assert success for an unreadable paste. A browser/editor that needs the paste adapter but cannot carry the payload will safely skip the programmed edit. Native stock-browser occurrence frequency is still unmeasured; the real fallback regression deliberately forces execCommand failure only in a test package.

## Evidence

Base content.js SHA-256 `e5bfa93aa7e8aa28da9dedb6b00029e9141afe2b8bd330a205d9a5594c66f90e`; fixed `7eee0577ea023f87e4adac0ff5bf4812111d9152c11f56558cb577ef64ac32b3`, 316,629 bytes (11,051 bytes under unchanged 320 KiB ceiling).

`tests/test_cancelled_ce_fallback.js` executes the actual production helper in a deterministic mock: cancellation on first/second beforeinput, canceled readable paste, unreadable paste, Quill cancellation, invisible-only text change, backward selection restoration, handled first/second beforeinput including native no-op true, handled readable paste, handled Quill. Base fails the first explicit cancellation. Fixed passes all 11. Mock readable-paste and Quill acceptance are not a real browser claim.

`tests/e2e/cancelled_ce_fallback.js` uses real Firefox ESR 153.8.0, local contenteditable, actual engine suggestions, and native keyboard input. The disposable copy forces only CE execCommand to return false (undo case uses stock native initial correction then forced undo). Before/after fallback handlers and native event traces are checked. Actual own clipboard payload readback is a boolean test hook, not a production bridge.

| Case | Base | Fixed |
|---|---|---|
| First beforeinput handled | PASS | PASS (one correction) |
| First beforeinput veto | FAIL swallowed Space | PASS native Space |
| Second beforeinput handled | PASS | PASS (one correction) |
| Second beforeinput veto | FAIL swallowed Space | PASS native Space |
| Paste if readable | FAIL empty payload dispatched | PASS declined before dispatch; native Space |
| Explicit paste veto scenario | FAIL empty payload dispatched | PASS declined before dispatch; native Space |
| Invisible-only mutation then veto | FAIL swallowed Space | PASS preserves decoration and visible caret |
| Completion veto on Tab | FAIL focus stays in editor | PASS native focus moves to next field |
| Undo veto on Backspace | FAIL swallowed Backspace | PASS native deletes only separator |

The exact final test is 2/9 on base, 9/9 on fixed. The two paste rows **do not claim a positive real Firefox paste transaction**: Firefox's actual readback was false; the fix avoids dispatch in this condition. In an intermediate run before the guard, an intentionally naive test listener assigning empty clipboardData to the editor erased the test token. This was an additional synthetic forced-fallback risk, not evidence that a specific real-world website loses text. A readable-payload positive and canceled-paste case are covered by Node mocks. Real Chromium not verified.

## Reproduce

```sh
npm ci
node build.js all
node tests/test_cancelled_ce_fallback.js
npm run test:parallel
# Rebuild after Node tests (which can remove dist/).
node build.js all
node scripts/check_release_package.js
node tests/e2e/build_fixtures.js
export T9_FIREFOX_BIDI_ADAPTER=/path/to/audit/research/editor-compatibility/firefox-bidi-adapter.js
export T9_FIREFOX_ESR_PATH=/path/to/firefox-esr
node tests/e2e/cancelled_ce_fallback.js
# Red test against base unpacked package:
T9_FIREFOX_DIST=/path/to/original/dist/firefox node tests/e2e/cancelled_ce_fallback.js
```

[Audit adapter](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/firefox-bidi-adapter.js), [runtime instructions](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/FIREFOX_BIDI_ENVIRONMENT.md). Browser archive SHA-256 `617eb4cb88a9b9cdb4960de96ef6312cfe8bb79c634ac4cc6b5ee89e5c1079cb`. All tests use disposable profiles and synthetic text. No external accounts, no publication.

Final checks: 36/36 Node suites with the same three known model exceptions as base; real Firefox EDC-01 9/9 (base 2/9), prior EDC-02 2/2 (controlled response), EDC-07 4/4 and EDC-03 7/7 (genuine responses). Scoped Firefox privacy smoke PASS (personal candidate inaccessible from page, forged channel rejected, blur/OTP clear). Benchmark 112/112 autocorrections, 5/5 context prefixes, 0/40 word, 0/16 pair, 0/53 sentence false positives; existing size, init and heap gates PASS. Both builds and package inventory 26/26 files verified. These fix the four reported reproducible editor defect paths, not full Chromium/OS IME or release readiness.
