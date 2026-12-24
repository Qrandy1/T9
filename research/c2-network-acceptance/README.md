# C2: calibrated network observation (synthetic profiles only)

This directory is a test-only companion to the immutable runtime from `d266aa9d981c232f1a31a881164f9c849a90216b`. It is **not** included in either release package. See [network surfaces](NETWORK_SURFACES.md) and [acceptance report](../../docs/STAGE18_5_C2_NETWORK_ACCEPTANCE.md). No account, real profile, real message, or externally addressed marker is needed.

## Reproduction

Use a clean checkout, Node 24, and a disposable runner which can actually launch the browsers.

```sh
npm ci --no-audit --no-fund
node build.js all
node build.js check
node scripts/check_release_package.js
node --test research/c2-network-acceptance/test_observer.js research/c2-network-acceptance/test_chromium_cdp.js
```

Chromium: install the pinned Playwright bundled Chromium (`node node_modules/playwright/cli.js install chromium --no-shell`) on an authorized launch-capable runner, then execute `node research/c2-network-acceptance/chromium_network.js --output=/path/to/temporary/chromium-report.json`. The separate branch-scoped Windows workflow is the recorded CI fallback when the Linux environment does not have a usable Chromium executable. A nonzero process status is retained, not converted to PASS; its sanitized evidence is uploaded even if the bounded gate remains incomplete.

Firefox: supply the absolute path to a real Firefox executable, e.g. `T9_FIREFOX_PATH=/path/to/firefox node research/c2-network-acceptance/firefox-network.js > /path/to/temporary/firefox-report.json`. The runner creates fresh profiles and uses privileged local Marionette commands only to inspect browser request channels and open the real extension-owned options page, alongside BiDi for browser actions. It must not be used with an existing user profile.

## Method and interpretation

- The deny-and-observe HTTP proxy and loopback receiver begin before browser launch and remain through process shutdown. Only explicitly registered loopback HTTP destinations are forwarded. External HTTP, CONNECT, and upgrade attempts are denied, not sent anywhere. Discarded payloads are not exported. The report retains unknowns, aggregate endpoint categories, actual control transport/server receipts and bounded search counts for the known synthetic plaintext markers, not raw URLs/hosts, request bodies, headers or cookies.
- Chromium target-level CDP, temporary browser-wide default-capture NetLog (parsed to aggregates then deleted), and Firefox parent-channel principal observations complement the proxy. The NetLog parser only accepts explicit source-dependency edges and unambiguous transport matches; a matching baseline destination/annotation is corroboration, not source attribution. The temporary, control-only copies generate loopback requests from ordinary page, background/worker, extension options page, content and frame contexts. Production renderer CSP is relaxed only in that separate copy to make its HTTP control possible. The unmodified runtime run uses exact package bytes and a separate temporary profile. Expected caller labels in the proxy are not caller attribution by themselves: use observed browser principal/target evidence and actual source-specific execution control.
- A valid control must match its expected lifecycle phase, identify a real source, be seen by the observer, and actually reach the loopback receiver; OPTIONS, direct-only events and missing source evidence are not control success. Repeat after a real process generation change (temporary Firefox add-on reinstall is labeled). A control-calibrated transport is useful only for the mechanism exercised, not proof against every transport.
- The shared scenarios drive actual input, autocorrection, Ghost acceptance, Session Vocabulary, explicit words, private mode, aggregate-only switching, local backup/import/reset and restart checks. Each scenario requires functional evidence; blocked or failed actions are retained. Data plane and control plane are measured separately.
- This is not a host firewall or universal packet capture. Browser-internal startup requests, debugger attachment gaps, unidentified initiators, DNS/UDP/QUIC/WebRTC/direct sockets/proxy bypass and encrypted CONNECT payloads must be treated conservatively. Test transport containment settings do not prove behavior of unrestricted browsers. Unknown requests cannot be assigned to T9 or browser solely by hostname/timing. Zero external requests without successful positive controls is insufficient evidence; bounded technical observations cannot approve stores or close C2 as a whole.

Only sanitized reports should leave the temporary test directory. Do not retain screenshots, profile files, backup bytes, raw protocol messages, TLS logs, marker-bearing URLs or external target names in Git. Never run these controls against an external URL.
