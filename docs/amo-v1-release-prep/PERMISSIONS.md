# Firefox v1.0 permissions: evidence and decision

**Decision for v1.0: retain `activeTab` (removal not proven safe at the selected minimum ESR).** No permission was broadened or removed. Test-only comparison used versioned `1.0.0` runtime from the first logical version commit `336528498386f973017d172baa3f6d555cafe9c7`; ESR used the selected minimum `153.9.0` manifest source from `c668678`. No application algorithm, settings schema, data or other production file was modified during this lane.

## Why these permissions

- `storage` is used by actual popup settings and on-device dictionary/profile/retention. Removing it breaks core functionality.
- `host_permissions: ["<all_urls>"]` and matching content scripts implement automatic input assistance across allowed editable sites, local matching and cross-origin frames; this is broader access by design and not an assertion that all pages are eligible. Actual site-filter toggles and sensitive context gates remain. Do not broaden them.
- `activeTab` supplies temporary, user-invoked active-tab access. The only observed direct consumer of privileged tab metadata is `popup.js` `chrome.tabs.query({active:true,currentWindow:true})` (tab URL → normalized site key for the visible site toggle); no script injection or capture API requires `activeTab`. [Mozilla's activeTab description](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/activeTab_permission), [host permissions](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions), and [tabs metadata access](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs) support testing both persisted host grants and user-invoked temporary access. Shipped Firefox 162.0.1 `ext-tabs-base.js:addActiveTabPermission` also grants on user action for MV3 origin controls with matching optional origins, even absent explicit activeTab; this was observed in the stable A/B. It is not a universal proof of redundant permission across supported versions and lifecycle boundaries.

## Actual clean-profile A/B

Official checksum-verified Firefox 162.0.1 ([Mozilla SHA256SUMS](https://archive.mozilla.org/pub/firefox/releases/162.0.1/SHA256SUMS), SHA-256 `0bba1f8c3c0187f1a1fff7de07ff4eb25a6524eb8ed2de8d638a2eed1e310d1a`) and 153.9.0 ESR ([Mozilla SHA256SUMS](https://archive.mozilla.org/pub/firefox/releases/153.9.0esr/SHA256SUMS), SHA-256 `59d3245692ab4522bac50a8fe06d55e5783f95fe0bae9416bc93b113d3d8bc99`), headless stock binaries. Temporary installations only; no signed AMO install, user profile, account, external test data or production mutation. The actual toolbar action button was pinned using the browser's own CustomizableUI and clicked with Marionette WebDriver. The remote packaged popup HTML was verified and its site button clicked using its actual Marionette actor native element click, not a popup imitation/tab and not direct product-storage writes. Storage was read via genuine extension options API. Site grant revoke/regrant was through Firefox's native ExtensionPermissions service and actual WebExtensionPolicy readback, not a mocked permission or human click in about:addons. Private access opted in through disposable Firefox profile state, then independently verified actual extension allowance and private browsing ID/cookie store; explicit management action may write the intended shared site policy. Synthetic Cyrillic typo was typed via native BiDi keys to verify effective content correction/unaltered input.

| Exact scenario on stable 162.0.1 | activeTab | removed |
|---|---|---|
| Engine ready / granted local input | PASS / PASS | PASS / PASS |
| Actual popup disable/enable, stored preference, native content correction → raw → correction | PASS / PASS | PASS / PASS |
| Restricted actual about:preferences, disabled system-page toggle | PASS | PASS |
| Host grant revoked, fresh tab policy no host/temporary access and native raw input | PASS | PASS |
| Real action after revoke, actual matching URL, temporary access granted without broad grant; toggle stored | PASS | PASS |
| Restore in revoked host, new navigation temporary access absent and raw input | PASS | PASS |
| Regrant originally declared broad hosts, actual popup and native correction | PASS | PASS |
| Real private permitted context, popup disable/restore and native correction/raw/correction | PASS (3 rows) | PASS (3 rows) |
| Full result | **12/12** | **12/12** |

Selected minimum **153.9.0 ESR**, actual minimum manifest bytes and every other runtime file copied from versioned package: retained activeTab **12/12 PASS** (same complete matrix as above). Removal variant **3 PASS then 1 FAIL**: after the granted-site popup re-enabled the site (actual persisted `disabledSites` removed), a fresh same-origin page received native input `првиет ` unchanged when correction was expected. Subsequent scenarios of this removal run were not reached. The cause was **not established**; do not attribute the failure to activeTab removal as proven, and do not classify missing rows as PASS.

A single targeted ESR diagnosis with byte-preserving exact manifest removal (same code and minimum) subsequently measured both variants **4/4 narrow rows PASS**, granted host/policy canAccess=true, no temporary access in the active ordinary page, identical stored blacklist setting, and same-page settled diagnostic corrected. This later green repeat cannot retroactively make the original removal failure PASS or prove root cause. Candidate runtime has a fail-closed asynchronous settings-readiness gate, a plausible timing hypothesis, not a proven explanation. Recommendation: retain explicit user-action-scoped access pending independent reproducible proof of safe removal at the chosen minimum. The released functionality of the unchanged permission set itself passed the tested actual current-browser and selected-minimum workflows. Revisit only with a focused minimality check and no safety regression; not an unconditional claim of store approval.

Exploratory failures are independent of candidate behavior: both variants originally stopped at BiDi unsupported privileged about: navigation (replaced only driver action with native chrome about: navigation); both stopped immediately reopening popup before async storage render (subsequent harness waits boundedly for exact stored preference); both ESR 153 preliminary runs failed because ESR Marionette actor serializes capabilities via `toJSON` rather than the stable `get`. Corrected only test driver mechanics. The actual ESR removal failure above remains explicit. No criteria weakened to obtain green.

## Reproduce

From built versioned 1.0.0 Firefox package, the script lives at [permissions-firefox.js](../../research/firefox-v1-release-prep/permissions-firefox.js), sanitized measured [aggregate evidence](../../research/firefox-v1-release-prep/permissions-evidence.json). It imports only Node built-ins. Point to official executable(s) verified against Mozilla SHA256SUMS. For the historical full A/B package serialization (semantic activeTab-only delta), use `T9_PERMISSION_SERIALIZED_AB=1`; default uses byte-preserving one-line removal. For the final narrow diagnosis use `T9_PERMISSION_GRANT_DIAGNOSTIC=1` (four cases and non-retroactive same-page diagnostic). Each run verifies baseline/candidate package inventory before/after, variant delta exactly one manifest, local fixture only and deny proxy (not a new egress audit).

```sh
node build.js firefox
T9_FIREFOX_DIST=dist/firefox node research/firefox-v1-release-prep/permissions-firefox.js /path/to/Firefox_162.0.1/firefox /path/to/Firefox_153.9.0esr/firefox > permission-evidence.json
```

The tested full ESR retained manifest SHA-256 is `bc7796874706dfb433eea21155d7d56a9a7e23306199bbcb2a1b50d0eab4e55c` (see actual JSON for authoritative values; docs validation checks this exact source value). The earlier stable package had the pre-minimum manifest; only minimum version declaration differs in the retained manifest and separate real install/update evidence covers both selected binaries. No claims are made about unsupported versions, managed policies, private access disallowed, or persistent signed updates.
