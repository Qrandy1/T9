# Content bundle size headroom

24.12.2026 • base `feature/dot-edc03-formatted-input@c25834e6c2913865dccf91e9d98aa358b8a292bf`. Previous 327,675-byte content.js was only 5 bytes below the established 320 KiB ceiling.

## Decision

Enable **esbuild syntax compaction** for generated content.js only, using the existing lockfile and esbuild 0.25.12. Keep whitespace compaction, UTF-8, license comments, 140-character line limit, identifier minification disabled and tree shaking disabled. No modification of extension source modules, manifest, version, model, dictionary, ranking, privacy rules, or threshold. Other root bundles are unchanged. Keep readable source for store review; this remains a reproducible build and does not replace the required source submission.

Measured alternatives from the exact base sources; the baseline transform reproduced the shipped content bytes:

| Variant | Bytes incl generated header | Gzip bytes (local Node) | Original named function declarations retained |
|---|---:|---:|---:|
| Original whitespace only | 327,675 | 82,016 | 265/265 |
| Whitespace, 280 line limit | 326,622 | 80,108 | 265/265 |
| Whitespace, 560 line limit | 326,062 | 79,000 | 265/265 |
| Syntax compaction, existing 140 line limit | **314,623** | 80,149 | 263/265 |
| Syntax compaction, 280 line limit | 313,601 | 78,372 | 263/265 |
| Syntax + identifier minification, keepNames | 218,665 | 69,676 | 0/265 (declaration names) |

Chosen: syntax compaction at the existing line limit. The two elided names are immediately invoked function expressions (`initContextualPunctuation` and `buildUnitCatalog`); important named functions and the independent transport-probe anchors remain. Identifier mangling was rejected for diagnostic and existing-harness compatibility. Syntax + keepNames without name mangling was also measured (328,224 bytes, exceeding the limit); longer lines alone gain little raw headroom. No source algorithm changes are needed.

Result: **13,052 fewer raw bytes (3.98%), 13,057 bytes of headroom (12.75 KiB)**. Root SHA-256 base `39c14569ffdac5eb0608e79f8817932ed3df6486f2e626a89d6034a54aa025cd`; optimized `e5bfa93aa7e8aa28da9dedb6b00029e9141afe2b8bd330a205d9a5594c66f90e`. The two unpacked packages are exactly 13,052 bytes smaller.

## Quality gates

The unchanged main benchmark was run on exact base and optimized outputs (Node v24.24.0, same clean clone/dependencies, no concurrency during these benchmark invocations).

| Metric | Base | Optimized |
|---|---:|---:|
| Autocorrect cases | 112/112 | 112/112 |
| Context prefixes | 5/5 | 5/5 |
| False positives, words / pairs / sentences | 0/40, 0/16, 0/53 | 0/40, 0/16, 0/53 |
| API failures | 0 | 0 |
| Content init/frame, sample | 0.432 ms | 0.343 ms |
| Tiny iframe, sample | 0.066 ms | 0.045 ms |
| Background heap, sample | 59.2 MB | 59.1 MB |

The resource gates (320 KiB, 3 ms, 85 MB) are unchanged. These timing/memory numbers are individual runs, not a statistically established speedup. The cold background query sample was 0.933 vs 1.383 ms; background code unchanged. No claim of improved ranking or runtime latency from size alone.

The new fast static test `tests/test_content_bundle_budget.js` enforces the **same** existing size limit and checks important readable function identifiers; it supplements rather than replaces the benchmark. The original `test_settings_full.js` parser expected a separate const declaration. The syntax optimizer combines const declarations; adapt only extraction of the exact conditional fallback, strengthening the check to require precisely one match. All settings usage, runtime, options keys and migration assertions remain. No test cases or criteria removed.

Browser regression and privacy checks use the pinned independent audit's [native Firefox adapter](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/firefox-bidi-adapter.js), temporary profiles and local synthetic fixtures. EDC-02 (controlled reply) 2/2; EDC-07 (genuine reply) 4/4; EDC-03 (genuine reply) 7/7. Chromium runtime, full A3 and real OS IME not certified.

## Reproduce

```sh
npm ci
node build.js all
node build.js check
node tests/test_content_bundle_budget.js
node scripts/benchmark.js
npm run test:parallel
node build.js all
node scripts/check_release_package.js
node tests/e2e/build_fixtures.js
export T9_FIREFOX_BIDI_ADAPTER=/path/to/audit/research/editor-compatibility/firefox-bidi-adapter.js
export T9_FIREFOX_ESR_PATH=/path/to/firefox-esr
node tests/e2e/stale_ce_correction.js
node tests/e2e/prosemirror_autocorrect_undo.js
node tests/e2e/formatted_autocorrect.js
node tests/e2e/content_privacy_bidi_smoke.js
```

No branch merged; EDC-01 remains separate. Retain the same limit as further fixes are added.

Final checks: 35/35 Node suites, same three known model exceptions, all settings usage checks (70 keys / 203 HTML IDs) retain their original assertions; prior EDC Firefox 13/13. The scoped BiDi privacy smoke reuses the actual page-world hostile probe unobtrusively before lazy focus/host creation, verifies an actual synthetic personal candidate in the privileged renderer, no readable marker in the page, forged channel rejected, and hidden/empty renderer and announcements after blur and OTP focus. This is not a full A3 acceptance pass. Both package inventories 26/26, no runtime payload changes other than content.js.

Independent clean local clone: npm ci, remove generated content.js, rebuild, exact SHA-256 above and no tracked diff; both package inventories match the first build.
