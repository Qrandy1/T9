# Final candidate calibrated egress evidence (synthetic only)

Exact test commit `f372b1cc463b27088d0338f824ad00dc9afe1111`, tree `3f48d259260471214e6d34706413d5139369b240`, immutable runtime base `975700cb65f792a47106016727084beac2589749`. Both lanes verified clean before and after actual runs and matched each of 52 package SHA/size entries. Combined status PARTIAL, intentional exit 1, no reruns after measured bounded success. No raw NetLog, ETL, pcap, URL/address/port/header/body/payload, user text, real profile, backup or literal fixture markers. Proxy `endpoint` fields are fixed classification labels (`unrecognized-target`, `registered-fixture-route`, `unrecognized-loopback-path`, `control`), never endpoint values. Official doc URL strings in Linux metadata are documentation, not traffic. Windows original aggregate artifact SHA matches GitHub metadata.

- `chromium-windows-sanitized-aggregates.zip`: actual CI [51639676076](https://github.com/Qrandy1/T9/actions/runs/51639676076), artifact `17789028618`, digest `e341a1d6198f19e0b9e389a6f21049bd0931ff434504831b8a59d04e3a45df8f`. Contains exactly five JSON members (before/after binding, browser aggregate, OS aggregate, CI's Chromium-only `result.json`). The job failure status reflects intentionally incomplete evidence gate, not a functional or calibration failure.
- `firefox-bound-sanitized.json.gz`: exact bound Firefox aggregate, with only six numeric own processID fields consistently replaced with `firefox-1...6` aliases. Original aggregate SHA-256 `62efd3483218dd284918212b69a1c8632d4ff9510a63a51c184bba62143f6753`; gzip regenerated with constant mtime. Machine gate reproduced byte-for-byte before and after this anonymization. `firefox-binding-before.json`, `firefox-binding-after.json` retain actual identity metadata.
- `linux-firefox-bound-os.json`: exact bounded own-process snapshot aggregate; `linux-own-socket-calibration.json`: sanitized measured calibration stdout values (recorded by Firefox lane test execution, not invented or packet capture). Sampling misses actual short sockets; not event completeness.
- `combined-gate.json`: machine result reproduced from both exact lane bindings/browser + OS aggregate files. PARTIAL and all unresolved counters/reasons preserved; supplemental A2 and actual forced worker controls separate, not a substitution for inherited controls. Prior run evidence stays in the prior branch, not copied/relabeled here. Supplemental successful rows' elapsedMs are invalid because elapsed sampling precedes awaited assertion; no timing claim.

## Reproduce the existing aggregate (without running any browser)

From the test branch's repository root:

```sh
D=research/c2-egress-observatory/evidence
(cd "$D" && sha256sum -c SHA256SUMS.txt)
T=$(mktemp -d)
unzip -q "$D/chromium-windows-sanitized-aggregates.zip" -d "$T"
gzip -dc "$D/firefox-bound-sanitized.json.gz" > "$T/firefox.json"
set +e
node research/c2-egress-observatory/aggregate.js \
  --before="$T/binding-before.json" --after="$T/binding-after.json" \
  --chrome="$T/chromium.json" --windows="$T/windows-etw.json" \
  --firefox="$T/firefox.json" --linux="$D/linux-firefox-bound-os.json" \
  --firefox-before="$D/firefox-binding-before.json" --firefox-after="$D/firefox-binding-after.json" \
  --output="$T/reproduced.json"
status=$?
set -e
test "$status" = 1
cmp "$T/reproduced.json" "$D/combined-gate.json"
```
