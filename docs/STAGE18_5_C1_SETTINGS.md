# Stage 18.5-C1 — verified retention controls and privacy disclosures

24.12.2026 • base candidate `7fbb21a85df40d3a52283916add6f8d4a687ea2a`. Scope is the C1 implementation subset, **not final release acceptance** (C2) or a closed licensing/store gate.

## Verified setting and data boundaries

- New separate **Store original words for personalization** / «Сохранять исходные слова для персонализации» control in Privacy. The existing background-only boolean `storeOriginalWords` remains outside generic SETTING_KEYS, presets and backup schema. Existing profiles without the key retain their original default (true).
- Extension-owned `T9_WORD_STORAGE_POLICY` reads stored and active values. Optional strict boolean write is serialized by the existing profile maintenance mechanism; it verifies persistence before confirmation, applies the same established B2 cache/ledger clearing path used by storage.onChanged, and returns the confirmed active value. Web, private web, foreign and unverified senders are blocked; no bulk data returned. An error after a write may mean the actual state changed, so UI shows unconfirmed status and retry rather than falsely asserting the old value.
- While disabled, automatic lexical writes, textual logs, undo-learning/action records and the ordinary query/context-cache path are gated as in B2. Existing data are not deleted and can still be read; explicit user-managed records and numeric aggregates remain independent. Current input and bounded page/session context are still processed for enabled features; disable the extension for a confidential site/field if no processing is desired. Operations accepted before the confirmed transition can finish. No algorithm, model, content privacy renderer or threshold changed.
- Full reset retains its existing **restore-defaults** semantics, including storage=true; the first confirmation explicitly warns it will re-enable word storage. The UI refreshes verified status on both reset success/failure. Settings-only reset, presets and imported JSON do not change this preference. Backup never exports it; an injected preference in an imported JSON is ignored. This is a deliberate privacy boundary, not a feature to move preferences between machines.
- Sensitive JSON exports and copied textual correction logs now require a second explicit click within 20 seconds; category changes invalidate pending export confirmation. Numeric-only export can proceed directly. Copy fallback checks actual boolean from execCommand. Downloads/clipboard remain external copies not removed by profile reset.
- Category clear callbacks now show errors for dictionary, exclusions, N-grams, auto-correction log and adaptive suppressions, in addition to the prior reset/statistics error handling. Error messages do not claim a successful deletion; storage readback for B's verified deletion operations remains unchanged.
- Privacy panel and bilingual draft policies updated to describe local processing, protected rendering, private-tab cache bypass and scoped exceptions, current/retained text, numerical aggregates, separate storage control, actual reset scope and export/copy warnings. No operator, public contact, URL or effective date invented. The drafts remain unpublished; store-specific prominent disclosure/consent and final policy accuracy require independent verification.

## Tests

- Added authority test for new command (including foreign/private web senders), strict boolean validation, opt-out actual state, no automatic learning, existing dictionary retained, injected storage error/readback mismatch and successful retry.
- Existing profile rollback tests C1–C5 preserved; additions exercise UI confirmed state, storage error and explicit retry, malicious backup preference ignored, settings-only reset preserved, full reset warning and restore-defaults, five category error displays. Existing export assertions retained with explicit confirmation; first click must not produce a file or clipboard data. Real Chromium profile E2E updated with two click consent; not run in this environment.
- Real Firefox stock ESR options test uses actual extension-owned options page and browser storage/message channel, with test-only **synthetic DOM clicks** in the disposable package, not WebDriver pointer input. Verified default state, off state in both storage and active background, export warning, reset warning before first click changes nothing, complete reset restores true and UI confirms it. No actual backup or clipboard created in this real smoke. Synthetic data only.
- Existing real B browser probe also verifies that a normal web tab cannot change the new policy and retains all earlier B1/B2/B3 checks. No change to production content.js (`7eee0577ea023f87e4adac0ff5bf4812111d9152c11f56558cb577ef64ac32b3`, 316,629 bytes).

## Reproduce

```sh
npm ci
node build.js all
node build.js check
npm run test:parallel
# Rebuild after Node tests (which can remove dist/).
node build.js all
node scripts/check_release_package.js
export T9_FIREFOX_ESR_PATH=/path/to/firefox-esr
export T9_FIREFOX_BIDI_ADAPTER=/path/to/audit/research/editor-compatibility/firefox-bidi-adapter.js
node tests/e2e/word_storage_options_bidi.js
node tests/e2e/background_privacy.js
node tests/e2e/content_privacy_bidi_smoke.js
```

[Audit adapter](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/firefox-bidi-adapter.js) remains external to this branch. ESR 153.8.0, local fixtures and temporary profiles. No real accounts, no extension publication, no version/manifest changes, no merge into work or integration.

Final checks on exact generated artifacts: 39/39 Node suites, same three known model exceptions; original C1–C5 preserved; added C1 UI, explicit export/clipboard consent and error tests pass. Real Firefox options toggle/confirmation/reset smoke PASS, B sender/opt-out/storage cleanup smoke PASS (new word-storage admin command denied to web content), A personal-renderer smoke PASS. Actual options smoke used synthetic DOM clicks and verified both storage and active background values; no actual file downloads performed. Benchmark 112/112 autocorrections, 5/5 contextual prefixes, 0 false positives (40 words/16 pairs/53 sentence words); all size/init/heap gates PASS. Both package inventory checks 26/26 files. Content/engine, settings schema, versions, manifests and all model/dictionary data unchanged byte-for-byte. Chromium, real OS IME, full 18-D/18.5-C2, final network log and licensing remain open.

Independent clean local clone: npm ci, build/check and identical package inventory hashes; no tracked diff.
