# T9 v1.0 — Firefox-first release preparation

> Историческая отдельная подготовка на 975700c. Текущая объединённая версия, новые package / consent smoke и минимальные оставшиеся ворота приведены в [Firefox v1.0 release chain](FIREFOX_V1_RELEASE_CHAIN.md).

24.12.2026 • base `integration/dot-a2-migration-candidate@975700cb65f792a47106016727084beac2589749` • branch `feature/dot-firefox-v1-release-prep`.

**Decision: NO-GO for submission.** Firefox Desktop / AMO is the sole first-public-release target. Chrome/CWS deferred; its version field stays consistent because the approved version patch and repository preflight require it. No network re-audit, Chromium browser audit, signed AMO install, store account, publication or merge. No consent/E4/data branch merged; no algorithms, settings/backup schema, dependency versions or model/dictionary data changed. Only AMO documents from [accepted kit `bc1738d`](https://github.com/Qrandy1/T9/tree/bc1738dd4eae811bf64cb1803811f8b17bce7d05/docs/store-submission-kit) were adapted.

## 1. What is done

| Item | Result |
|---|---|
| Version | Approved exact patch applied as a separate logical commit, 8 paths / 9 version fields (Firefox + Chrome manifests, package and both root lock version fields, popup/options badges, options source/generated backup appVersion). `npm ci`, source preflight 9/9, build/check four bundles and 10 JS, dist preflight 17/17 and mechanical inventory 26/26 each PASS. Lock dependency graph and backup schema unchanged. |
| Firefox floor and identity | `strict_min_version: "153.9.0"` set separately; `ru-t9@dev.local` unchanged. Actual checksum-verified Firefox 162.0.1 and supported ESR 153.9.0 both 4/4: temporary clean install; 0.9.9 actual options profile/word/opt-out; real same-ID same-profile temporary update to 1.0.0 plus backup field; actual browser shutdown and temp reinstall preserving selected profile. No unsupported version/Android/signing claim. [Exact methodology, initial harness timeouts and evidence](amo-v1-release-prep/FIREFOX_FLOOR_AND_DECLARATION.md). |
| Permissions | **Retained `storage`, `activeTab`, original host permissions; no expansion or removal.** Current Firefox 162.0.1 with/without activeTab both 12/12 native toolbar, site toggle, host revoke/regrant, restricted and private controls. ESR minimum baseline 12/12 with exact selected-minimum manifest; candidate removal failed real correction after re-enable (UI/storage restored). A targeted exact-byte A/B repeat 4/4 both did not prove root cause. Removal not proven safe/redundant, so retained per owner instruction. [Detailed A/B results and retained failures](amo-v1-release-prep/PERMISSIONS.md). |
| AMO declaration | **Not applied:** [conditional local-only declaration patch](amo-v1-release-prep/patches/conditional-firefox-local-only-declaration.patch) is applicable on the tested floor (`git apply --check` PASS) only after owner confirms actual final runtime transmission scope and the AMO declaration, disclosure and privacy decisions. Current manifest declaration absent. No fictitious guarantee or category. |
| New packager | Firefox-only `scripts/prepare_firefox_release.py`: strict rights gate, exact clean SHA/tree and committed file/manifest checks, independent fresh source ZIP rebuild, actual package/version/hash check, explicit rehearsal vs strict owner-approved mode. **16/16** synthetic tests PASS (independent repeat). [Readable source build instructions](AMO_FIREFOX_SOURCE_BUILD.md). |

The local version test commit `336528498386f973017d172baa3f6d555cafe9c7` and published version object `022d1ca546c65f306b1d9f854283604a83138c79` have identical tree `f65fd78d7c7543f877108d9e91826cd31fe1cb5c`. Temporary install/update tests used a semantically identical serialized minimum manifest; its measured byte hash is reported separately in floor evidence. The exact final retained manifest bytes were then checked by the full ESR permission matrix and remote-bound packaging below.

## 2. Bound packaging rehearsal (real clean shallow, sparse clone)

Exact tested published code revision `77d368a469d3fc2e7e60539d8fc871371ffa56f7` / tree `acdeac2f1a06fd58251f24e058bbc06ac94b0c4f`. Shallow sparse checkout materialized 71 explicitly required paths, no research files or closed test examples; clean source build, two independent `npm ci` + Firefox builds (second from extracted exact source ZIP), byte-for-byte package equality. No Chrome artifact built by this packager. Tested Node 24.24.0, npm 11.21.3, esbuild 0.25.12, Python 3.12.16; Linux x86-64. Actual runtime inventory Firefox 26/26, `1aa5c98ee6fc3f9c54e02f22e2ce9c0a23d333e8258857b1fcd812b845b34757`; exact manifest SHA-256 `bc7796874706dfb433eea21155d7d56a9a7e23306199bbcb2a1b50d0eab4e55c` (153.9.0 floor, retained activeTab, declaration absent). Both build/check and source version preflight 9/9 PASS.

**Strict mode measured refusal:** integrity 12/12; strict rights exit 1, all 12 resource records and five overall decisions outstanding, no destination created. This existing strict gate was not bypassed. [Strict refusal evidence](../research/firefox-v1-release-prep/evidence/bound-amo-strict-refusal.json). Existing registry still includes `noticesInBothPackages`; owner must resolve applicable scope truthfully for Firefox-first rather than weaken it here.

**Rehearsal only; not upload-ready:**

| Local unsigned artifact | Exact entries / size | SHA-256 |
|---|---|---|
| `t9-1.0.0-firefox-UNSIGNED-NO_GO_REHEARSAL_ONLY.xpi` | 26 / 14,770,486 B | `889063adf75b485fc1d4479ab5cc89f1889477cc885c313d2aa215e875c0fde2` |
| `t9-1.0.0-amo-source-NO_GO_REHEARSAL_ONLY.zip` | 63 / 14,926,268 B | `e27ef44cedde0994ab5a9a6d87d62464dd536708ecfe931d3e12f96b15c30639` |

Both SHA verification PASS; source is explicit source/locked build inputs + instructions, no generated research outputs, raw corpus, private profile or closed evaluation file. Archive bytes are kept local only; no binary uploaded or committed. [Bound receipt](../research/firefox-v1-release-prep/evidence/bound-amo-rehearsal-receipt.json), [SHA256SUMS](../research/firefox-v1-release-prep/evidence/bound-amo-rehearsal.SHA256SUMS.txt). Subsequent permission-evidence and documentation commits alter no packaged byte or packager code.

Repeat from clean exact checkout (new directory outside checkout):

```bash
python -B scripts/prepare_firefox_release.py \
  --commit "$(git rev-parse HEAD)" --tree "$(git rev-parse 'HEAD^{tree}')" \
  --rehearsal --output /absolute/path/to/new-name
```

For reproducibility use the published code SHA above and compare artifact entries/hash, not a mutable branch name. Strict `--release --approval /absolute/owner-review.json` requires actual committed approved LICENSE/NOTICE, reviewed declaration, strict rights PASS, exact manifest/commit/tree, separate owner approval consistency record. It creates unsigned candidate archives only; no account or external submission action.

## 3. Owner's practical next steps (AMO ONLY)

- [Single GO checklist](amo-v1-release-prep/OWNER_CHECKLIST.md), [RU/EN listing and exact permission notes](amo-v1-release-prep/LISTING_RU_EN.md), [RU/EN public privacy drafts](amo-v1-release-prep/PRIVACY_POLICY_RU_EN.md), [rights/NOTICE template](amo-v1-release-prep/NOTICE_TEMPLATE.md).
- Critical path still STOP: curator's data/model/code/asset rights and notices; first-run consent/no-surprises and truthful final privacy declaration; applicable E4/production safety gate; owner's listing/publisher/contact/license/privacy URL and current AMO forms, approval of final SHA.
- After curator/owner supplies integrated approved runtime, only affected targeted tests and mandatory final quality/packaging criteria on frozen SHA, then sign/review through separately authorized store workflow. Temporary update proof is not signed-store migration proof. Do not copy placeholder/disclaimer as actual disclosure. Don't claim local data processing absence or universal network silence.
- Chromium/CWS and wider observatory diagnostics are deferred, not reason to repeat already accepted `1fe6b66` evidence. No mandatory right/consent/security issue deferred merely as v1.1.
