# Stage 18.5-C2 / CRO-01: Chromium native Tab in resized iframes

**Date:** 2026-12-24. **Scope:** test synchronization and evidence; no changes to extension runtime, model, privacy guards, version, manifest, or acceptance assertions. Release remains NO-GO. Tests ran against the immutable candidate `6cd999906db2d96218af733d7e5e5668f030fcc0` (tree `a92a08aa82e2cf9d5e7621fde564d89524c52463`), carrying the separate CRO-02 test fix from `a666a8cc5f33c4c4d44acad36af66521f5a42ff9`. Branch: `test/dot-chromium-cro01`. CI uses ephemeral synthetic profiles and loopback fixtures, bundled Chromium 161.0.8219.4 on Windows Server 2025, Node 24.24.0, immutable checkout/setup-node action revisions. No account, personal data, release signing or publication.

## Reproduction and isolation

Original failure in [C2 Chromium CI](STAGE18_5_C2_CHROMIUM_CI.md): after Escape, Shift+ArrowLeft and End, visible-slot lookup succeeded and native Tab moved focus rather than accepting. Expected `["программу ",10,10,true]`, actual `["прогр",5,5,false]`. Initial accept/undo/redo had passed. No text was lost or duplicated.

| Run | Commit | Result |
| --- | --- | --- |
| [51593786841](https://github.com/Qrandy1/T9/actions/runs/51593786841) | `7dbaaf617` | Uninstrumented original PASS on both hosts. High-overhead trace: all 8 Tab checks accepted; both complete traces failed later on the distinct compose-phrase assertion. |
| [51594151676](https://github.com/Qrandy1/T9/actions/runs/51594151676) | `998cd7ad` | Original uninstrumented full sequence: 5/8 profiles PASS, 3/8 FAIL at exactly the post-End Tab (one 127.0.0.1 and two localhost). High-overhead trace: 40/40 native Tabs accepted; all ten full trace sequences failed later on the distinct compose-phrase assertion. |
| [51594819353](https://github.com/Qrandy1/T9/actions/runs/51594819353) | `906dea49` | Original uninstrumented: 1/2 PASS, 1/2 FAIL at post-End Tab. Low-overhead trace: legacy immediate lookup 3/8 PASS, 5/8 FAIL at post-End Tab; acknowledged state 8/8 complete PASS (both hosts, including compose phrase, Ctrl+Right, Backspace). |

The first two trace runs were confounded: the instrumented build used a different extension path, seeded settings before `ensureReady` and logged synchronously with additional layout reads before the key handler. On those runs the independent phrase assertion sometimes returned only synthetic `времени`, not `времени суток`. That is **not** evidence of a stable candidate-ranking defect; the lower-overhead trace, original extension directory, original initialization order and successful phrase assertions did not reproduce it. This is a bounded diagnostic limitation, not a change to the expected phrase, model, or a new known failure.

### Causal evidence

Low-overhead instrumentation wraps existing guard calls in the disposable generated content bundle, records their actual boolean returns and scalar state only, and logs in a microtask after native key processing. It restores the built file in `finally`. No candidate bytes, page URLs, slot IDs or raw field text are added to the trace. The same driver runs both loopback hostnames and existing native keyboard assertions.

All five captured declined Tabs had the identical state:

- trusted native input, nested iframe, settings ready, not composing/programmatic; current suggestion count 5, request 17, selection `[5,5]`, input length 5;
- `protectedRevision=50`, `privateDisplayPainted=-1`, `protectedPaintSerial=30`, `paintedProtectedSerial=-1`, pending slots 1, painted slots 0;
- renderer channel ready, but **frameVisible=false**; the current context exists;
- actual `protectedSuggestionViewReady=false`, `applySuggestion=false`; native event not prevented. No replacement was made; focus moved by ordinary browser Tab navigation.

53 of 58 traced native Tabs accepted, all five declines occurred on the legacy immediate lookup. The controlled acknowledged mode passed eight independent full profiles (16 host cases, 32 native Tabs plus other keyboard actions).

**Root cause:** the old driver `tests/e2e/private_display.js:privateText` can read renderer-owned painted text before the parent consumes the renderer's asynchronous ACK. Playwright's locator visibility alone is not visibility of protected text. The popup waits at opacity zero and the extension-origin iframe remains hidden (`src/content/05_popup_ui.js:markProtectedRevision`, `hideProtectedDisplayImmediately`, `mountProtectedDisplay` ACK handler, `protectedViewReady`; `src/content/07_suggestions_and_actions.js:applySuggestion`). A real key before user-visible paint correctly fails closed. This is not the previous same-revision duplicate serial race addressed by `2b69074`, and does not justify weakening the acceptance boundary or intercepting Tab prematurely.

## Test-only repair

`tests/e2e/acknowledged_private_text.js`: read public current revision, open/ready flags, actual visibility and opaque parts, read the isolated renderer through trusted Playwright, then read the parent state again. Resolve only if ready/open/visible both times, matching parent/renderer revision and identical parts, with at least one nonempty necessarily painted slot. No renderer text is passed to the page world. Existing 2.5 s lookup timeout remains; reads do not retry an actual rejected key or relax its asserted value, caret, focus, history, phrase or selection. Existing legacy helper remains available explicitly for negative diagnostic controls.

`tests/e2e/frames.js`: use acknowledged reads for real interactive assertions (including Shadow DOM) and the original native key sequences. Diagnostic-only optional reader runs the old lookup to reproduce premature acceptance attempts. All existing assert expressions remain. `tests/test_acknowledged_private_text.js` covers 18 positive/negative controls, including hidden/unready parent, changed parent/renderer revision/slots, missing suffix, and fully matched phrase.

## Final verification

[Final Windows CI 51595564320](https://github.com/Qrandy1/T9/actions/runs/51595564320), job 159471287415, at exact commit `0202fbd77f752798695f564f2f2e961a563a9b3b` (tree `865533db145121e1e8f0553145b19a8a49e5ce07`) **SUCCESS**:
- strict updated, uninstrumented Chromium frames-only: **8/8 fresh profiles, 16/16 host cases**, four PASS lines per profile, exit zero each time;
- dedicated trace: **8/8 legacy immediate and 8/8 acknowledged profiles**, 64/64 native Tab checks accepted, no refusals that run. Unlike previous trace, legacy happened to pass this time; the historical 5/8 failures establish intermittency, not guaranteed reproduction on every runner;
- all 18/18 helper controls passed;
- Firefox 162.0.1 (Playwright, Windows): both host cases PASS, including native Tab/undo/redo, Escape, selection, Backspace, Ctrl+Right (four PASS lines).
- Separate clean clone of the exact final test commit: `npm ci`, `node build.js check`, `node build.js all`, `node scripts/check_release_package.js` PASS. Both 26/26 files; Firefox 14,764,564 bytes, Chromium 14,764,399 bytes; payload inventories unchanged (Firefox `3d1d503f7c9e15b66524959d168beccef3bbe818ac685435b7486f542c054578`, Chromium `404831539ebff1da7a98d36048a54db945a1270ab8b1b865a8306998d3ef0d38`).
- **43/43 Node suites PASS**, 174.15 s with two workers; three unchanged registered model exceptions. Exact diff of runtime source/bundles/data/manifests/build/lockfile against candidate 6cd9999 is empty. The later report-only commit adds documentation and PLAN, not executable changes.

## Remaining

CRO-01 is scoped to the verified resized iframe native-key scenario. This does not claim all real keyboard timing or all editors are covered. An intentional key before acknowledgment is still allowed to navigate; no security check was weakened. CRO-03 CE soft-wrap geometry and A3 real Chromium private-window hostile-renderer probe remain independent open gates, as do the full Chromium E2E and release rights/consent approvals. No merges to work/main, no research branch access. CI-only branch workflows are not release assets.
