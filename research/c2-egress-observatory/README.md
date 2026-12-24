# C2 egress observatory (test only)

This isolated companion preserves the [previous network acceptance harness](../c2-network-acceptance/README.md) and its historical results. It adds independently calibrated transport-level metadata, not interception or proof that arbitrary applications cannot transmit data. No existing profile, account, external control destination, raw packet capture, TLS MITM, or production source modification. Only run on an authorized disposable runner. The browser test proxy remains deny-only externally; no attempt is sent to any external test endpoint. The control-only extension copy and direct loopback exception exist solely in the test fixture; actual T9 workflows use unchanged package bytes and a separate temporary profile.

## Reproduction

Use a clean checkout, Node 24, an explicitly selected immutable runtime commit, and temporary output paths outside the checkout. The default frozen runtime base is `3377cadd8518f383a7db407736981c5e53835743`; when an integrated candidate is handed over by its curator, repeat against that exact checkout with `--runtime-base=<approved commit> --expected-commit=<tested commit>` on **both** bindings. This does not merge or modify any source. No unsupervised integration.

```sh
npm ci --no-audit --no-fund
node build.js all
node build.js check
node scripts/check_release_package.js
node --test research/c2-egress-observatory/test_*.js research/c2-network-acceptance/test_observer.js research/c2-network-acceptance/test_chromium_cdp.js
python -B research/c2-egress-observatory/test_linux_socket_snapshot.py
```

Initial and final immutable binding:

```sh
node research/c2-egress-observatory/runtime_binding.js --output=/outside/before.json
# run one or both browser lanes, writing output outside the checkout
node research/c2-egress-observatory/runtime_binding.js --before=/outside/before.json --output=/outside/after.json
```

Chromium: on a launch-capable authorized disposable Windows runner install the pinned Playwright bundled Chromium (`node node_modules/playwright/cli.js install chromium --no-shell`). See [Windows ETW instructions and constraints](windows-etw/README.md). That metadata-only collector uses its existing runner token; there is no elevation path, packet/ETL file, or collection of foreign endpoint details. If it cannot start, retain `BLOCKED` and still run the browser lane. The test-only [Windows workflow](../../.github/workflows/dot-c2-egress-observatory.yml) automates a branch-scoped run and uploads only the explicitly named sanitized aggregate JSON reports.

```powershell
$reportDir = Join-Path $env:RUNNER_TEMP 'egress-aggregates'
$project = 'research/c2-egress-observatory/windows-etw/EgressEtw.csproj'
dotnet build $project -c Release
dotnet run --project $project -c Release --no-build -- --self-test
dotnet run --project $project -c Release --no-build -- --disposable-ci --output "$reportDir/windows-etw.json" --control research/c2-egress-observatory/windows-etw/control.js -- node research/c2-egress-observatory/chromium_network.js "--output=$reportDir/chromium.json"
```

Linux Firefox: supply an absolute real Firefox executable (the recorded lane pins Firefox 162.0.1 with the official checksum). The independent `/proc` wrapper is **sampling**, never kernel event completeness. It inspects only verified own descendant FD/socket metadata; no PTRACE, privilege request, external control or packet capture. Use the actual browser runner under the sampling wrapper for the loopback bypass controls.

```sh
T9_FIREFOX_PATH=/absolute/path/to/firefox python -B research/c2-egress-observatory/linux_socket_snapshot.py --output /outside/linux.json --control-role firefox -- node research/c2-egress-observatory/firefox_egress.js > /outside/firefox.json
```

Combined sanitized gate (supply existing files; missing files become explicit BLOCKED/partial reasons):

```sh
node research/c2-egress-observatory/aggregate.js --before=/outside/before.json --after=/outside/after.json --chrome=/outside/chromium.json --windows=/outside/windows-etw.json --firefox=/outside/firefox.json --linux=/outside/linux.json --firefox-before=/outside/firefox-before.json --firefox-after=/outside/firefox-after.json --output=/outside/result.json
```

Do **not** substitute a historical report, missing counter, different run's tuple key, or baseline similarity for actual evidence of the tested commit. When combining separate Windows and Linux runs, provide both exact `binding-before/after` pairs and require identical immutable runtime base and package inventories (each runner's own clean exact test commit/tree, all 52 files across two packages). The result retains both test commit/tree identities; if the test-only harness itself differs between lanes, the runtime equality check still must match all file SHA/size and explicit base. A combined run without the second pair is rejected; the opaque socket keys are per-run and may only be joined inside their original lane. The `PARTIAL` or `BLOCKED` exit is retained deliberately; a positive detection or marker hit is called out as adverse evidence rather than reinterpreted as a successful negative gate. Extension-owned operations in no-T9 baseline are `N/A`, never simulated. The prior 24 controls and 48 functional checks remain unchanged; the new runs repeat those only as same-generation calibrations for this extension of the network method.

## Evidence boundaries

- Exact TCP tuple links use per-run HMAC + unique transport instance + same generation. Chromium tunnel linkage additionally requires explicit NetLog dependency graph and unambiguous request/target. Firefox native activity link additionally requires one channel ID plus known socket endpoints, consistent HTTPS destination, and principal. Hostname, timing, annotation or recurrence in no-T9 profile alone are not causal identity and do not subtract unknowns.
- Browser/OS transport multiplicities differ. Aggregate counts are kept per layer, not summed into a fictitious number of network requests. Direct TCP transport evidence establishes connection activity, not HTTPS payloads or extension-origin causality on its own. Port class is not protocol proof, DNS names are not read, unknowns are retained. The whole launch lifecycle is a distinct claim from HTTP observer attach/detach coverage.
- The synchronized temporary profiles, denied proxy, disabled QUIC or speculative behavior, and control-only bypass are containment and calibration. They are **not** evidence that the unrestricted browser or all operating systems have identical behavior. ETW and the Linux snapshot do not classify every endpoint as DNS/HTTP, inspect TLS, or prove that no direct socket was missed. The `gate.js` bounded result is distinct from Privacy Policy or store approval. Do not close C2 without separate evidence for residual gaps and other gates.
