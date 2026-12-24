# Durable sanitized aggregate evidence — C2 egress observatory

No raw packet/ETL/NetLog trace, IP/port, URL/request body/header, profile, backup, personal data or literal synthetic marker is stored here. The CI ZIP files are **the exact original aggregate-only workflow artifacts**, verified against GitHub's published SHA-256; each contains only `binding-before.json`, `binding-after.json`, `chromium.json`, `windows-etw.json`, and `result.json`. The Firefox GZIP reports retain all sanitized rows/unknowns/controls; the only additional transformation from the original aggregate is replacing own numeric temporary Firefox process IDs with per-run aliases, recorded with source aggregate SHA. The associated Linux aggregates contain sampled own process/socket metadata, never raw endpoint tuples. A standalone own-child calibration is distinct from browser claims. Both exploratory Firefox runs (including one no-T9 private-row FAIL) and first Windows diagnostic INCOMPLETE run are retained rather than overwritten.

- [Main report](../../../docs/STAGE18_5_C2_EGRESS_OBSERVATORY.md) describes exact test commits, runtime equivalence, actual measurements and limits.
- `combined-gate.json`: machine-readable **PARTIAL** with both verified exact test-commit/tree bindings and same 52 runtime bytes. `evidence-overview.json` retains raw ETW coverage/schema fields (including parent lifetime gap) and per-class counts separately from the conservative normalized gate. Both derived from measured aggregates, not manual test-success placeholders.
- `SHA256SUMS.txt`: integrity hashes of the files below, not proof of network semantics. Only compare artifacts within their own run; ephemeral HMAC tuple keys **cannot** be joined across different runs.

Reproduce the combined gate after extracting the corrected ZIP and decompressing the bound Firefox aggregate to temporary paths outside the checkout. The package bindings must match same immutable runtime base and all 52 file SHA/size, while explicitly retaining each lane's exact commit/tree. For example:

```sh
D=$(mktemp -d)
unzip -q research/c2-egress-observatory/evidence/chromium-ci-corrected-sanitized-aggregates.zip -d "$D"
gzip -dc research/c2-egress-observatory/evidence/firefox-bound.json.gz > "$D/firefox.json"
node research/c2-egress-observatory/aggregate.js --before="$D/binding-before.json" --after="$D/binding-after.json" --chrome="$D/chromium.json" --windows="$D/windows-etw.json" --firefox="$D/firefox.json" --linux="research/c2-egress-observatory/evidence/linux-firefox-bound-os.json" --firefox-before="research/c2-egress-observatory/evidence/firefox-binding-before.json" --firefox-after="research/c2-egress-observatory/evidence/firefox-binding-after.json" --output="$D/reproduced-gate.json"
```

Expected exit 1 / PARTIAL, not a green release gate. Remove the temporary aggregate extraction when finished. Do not retry until green, modify historical runs or infer absence from blocked transport. No external control endpoint needed.
