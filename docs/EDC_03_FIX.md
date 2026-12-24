# EDC-03 — keep a single native trigger after a formatter transforms the replacement

24.12.2026 • base `feature/dot-edc07-prosemirror-undo@1b2b7000c6275aa82abb8643b0b445712d64def7` (includes privacy A, EDC-02 and EDC-07). Independent audit [98f2fd0, EDC-03](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/EDITOR_COMPATIBILITY_AUDIT.md). No merge of B, research, editor audit or work. No changes to ranking, models, dictionaries, version, PLAN, manifests or privacy renderer.

## Defect and resolution

`replaceInputFieldText` correctly reports exact success only when the field contains precisely the proposed value. A synchronous formatter may transform a successful insertion (e.g. `привет ` → `ПРИВЕТ `) so this helper returns false despite the delimiter already being present. Previously `applyAutocorrectNow` propagated false, the original Space remained native, and the final text contained two spaces.

Keep the exact boolean helper unchanged. In its synchronous autocorrection/snippet caller, distinguish:
- Exact replacement: original path, metrics, learning, history unchanged.
- Unchanged value: allow original native key, restore the original end-of-word caret if the replacement selection was left behind.
- Different value: do not retry/overwrite the formatter. Clear stale autocorrection UI/record. Suppress the native delimiter only when the current collapsed caret is inside the original edit span, the unchanged preceding prefix and following suffix agree with the pre-edit value, and the new delimiter is directly before that caret. Otherwise leave the native key to the editor. Do **not** record the transformed result as an exact correction or create an exact undo/learning entry.

This is a focused fix for synchronous input/textarea formatting. It deliberately does not infer a general controlled editor model contract or silently restore transformed text. If a formatter moves the caret elsewhere, rewrites surrounding text or discards the original word, the extension cannot prove correct semantic consumption from a value alone. Such ambiguous writers, deferred updates, CE fallback (EDC-01), arbitrary phone masks and native undo behavior of an editor's own formatter remain separate work. There is no claim of general losslessness.

## Test results

Real Firefox ESR 153.8.0, same locally built package/fixture and genuine engine replies on both revisions. Controlled formatter synchronously updates the field in its real input event, no T9 code or reply instrumentation. Exact value, caret and post-trigger input-event count measured. Base content.js SHA-256 `250a80cf1219923d989afc13a31683533e366fb08cc689ce204652552440d8e4`; fixed `39c14569ffdac5eb0608e79f8817932ed3df6486f2e626a89d6034a54aa025cd`.

| Fixture | Base | Fixed | Fixed text / caret |
|---|---|---|---|
| Input, ordinary | PASS | PASS | привет␠ / 7 |
| Input, uppercase | FAIL duplicate | PASS | ПРИВЕТ␠ / 7 |
| Textarea, uppercase | FAIL duplicate | PASS | ПРИВЕТ␠ / 7 |
| Input, wrap | FAIL duplicate | PASS | [привет]␠ / 9 |
| Input, formatter strips delimiter | PASS | PASS | ПРИВЕТ␠ / 7 |
| Input, formatter rejects correction | PASS | PASS | првиет␠ / 7 |
| Input, surrounding prefix/suffix | FAIL extra space | PASS | alpha␠ПРИВЕТ␠␠omega / 13 |

In the last row, the first space after ПРИВЕТ is the native trigger that the replacement already consumed and the second is the original suffix's separator; preserving it is intentional. The tests additionally require the actual correction event, not merely a matching final text, and one or two post-trigger events according to whether the formatter retained the delimiter.

`tests/test_formatted_input_contract.js` executes the actual production helper and caller with deterministic native-edit stubs. Seven scenarios: exact control, uppercase, wrapper, stripped trigger, refusal leaving the selected typo, preserved surrounding text, unrelated existing separator. Base fails the uppercase assertion; fixed passes all. Tests check no fake learning/undo log for transformed results, no second programmatic mutation, and preservation of the unchanged original typo on refusal. The full Node runner auto-discovers the new suite.

Build content.js 327,675 bytes (+308), **5 bytes** below 320 KiB. No threshold change. Further content modifications likely require a deliberate size-reduction pass with separate regression evidence.

## Reproduce

```sh
npm ci
node build.js all
node tests/test_formatted_input_contract.js
npm run test:parallel
# Rebuild after Node tests, which may delete dist.
node build.js all
export T9_FIREFOX_BIDI_ADAPTER=/path/to/audit/research/editor-compatibility/firefox-bidi-adapter.js
export T9_FIREFOX_ESR_PATH=/path/to/firefox-esr
node tests/e2e/formatted_autocorrect.js
# Red test, original base package:
T9_FIREFOX_DIST=/path/to/base/dist/firefox node tests/e2e/formatted_autocorrect.js
```

[Audit adapter](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/firefox-bidi-adapter.js) and [runtime setup](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/FIREFOX_BIDI_ENVIRONMENT.md) are reused externally, not merged. Browser tests use temporary profiles, local pages and synthetic text. Chromium browser and real OS IME not tested.

Final checks: 34/34 Node suites (same three known model exceptions), 7/7 real Firefox EDC-03 cases (base 3/7), on the exact final SHA prior EDC-02 2/2 controlled-response browser cases and EDC-07 4/4 genuine-response cases. Chromium and Firefox package inventories 26/26, `build.js check` PASS. No Chromium runtime claim.
