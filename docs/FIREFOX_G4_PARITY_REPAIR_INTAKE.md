# G4 parity repair intake (local NO-GO)

Base `34096508692a42748a19c0c48ab7b4e52028523a`. Source contract: Savant
[`bb190b103cd4894d3e6100cd0566845b56928090`](https://github.com/Qrandy1/T9/commit/bb190b103cd4894d3e6100cd0566845b56928090),
`research/training/{train_clean_v2.py,parity_diagnostic.py,check_t9nl_parity.js}`.
The producer's old probe fed unfiltered topic words to FP32 while JS filtered
those words. This is a probe mismatch, not itself proof of a model or parser
bug. Published synthetic CPU PASS measurements are not evidence of parity
on the owner's actual trained export. No new model bytes or actual corrected
parity evidence were supplied for this work; model acceptance remains blocked.

## Exact external lineage

Preserve original `training_receipt.json`, original v1 probe and exporter
manifest byte-for-byte, with their own exact external SHA/byte pins. The existing
`g4-training-export-v1` route still validates v3/v4 structural provenance for
preflight; it no longer admits an actual *new model* into the disposable stage,
nor does the older hypothetical model-export route. No actual model may be
staged without separate genuine `g4-parity-repair-v2` evidence. This route uses
original immutable training receipt as its primary receipt, plus all previous
G2/config/vocab/manifest/parity evidence and one of two disjoint inventories:

| Role | Required evidence |
|---|---|
| `g2`, `config`, `vocab`, `manifest`, `parity` | Original exact pinned inputs, original exporter manifest and original v1 parity probe |
| `correctedParity`, `diagnostic`, `jsParity` | Diagnostic enrichment of original v1 probe; only accept if original FP32 values/contexts/candidate IDs retained, corrected topics agree with runtime filter, same-topic diagnostic fidelity passes and **both** independent JS gates pass |
| `correctedReceipt`, `correctedManifest`, `correctedParity`, `jsParity` | Native corrected export-only receipt and v2 probe, original receipt still separate, same training/bridge/G2/config/vocab/owner identity; exact original model-byte identity and exporter manifest, native receipt binds corrected probe and parity_reference; both independent JS gates passed |

Every file is separate external receipt/evidence with exact bytes/SHA in reviewed
v2 manifest. Original parity probe is never overwritten by the v2 file. Native
corrected FP32 reference is calculated on corrected topic IDs, not copied from
quantized scores; unchanged topic sets must retain original FP32. Receipt-only
preflight cannot authenticate actual FP32 inference or checkpoint bytes; the
original producer receipt does not record checkpoint SHA. If re-export changes
model bytes, this route deliberately refuses it: independently reviewed linkage
and original output evidence will be needed, not synthetic checkpoint hashes.

The required numerical gates are **quantized Python vs JS <= 0.0001** and
**FP32 vs quantized <= 0.25**, with finite per-probe and aggregate numbers,
all candidates accounted for, exact vocab/model/architecture identity, not
status fields alone. For old enriched v1 probes the diagnostic same-topic
FP32→quantized gate must also pass; the filtered-topic difference is not pure
quantization. Successful diagnostic process exit alone is insufficient.

Actual future local stage runs byte-identical Savant checker
`scripts/check_g4_parity_repair.js` SHA-256
`2ea7efeb96c72aff82cb570a81058192956b652abdd4715e7b6c09d2355aebd3`
against staged model bytes and corrected probe on the exact candidate engine;
checks both gates independently of supplied report and preserves only numeric
aggregate/digests in STAGE.json. Strict source/runtime allowlist unchanged;
checker is test-only and does not enter AMO packaging. No runtime, trainer,
threshold, model or provenance lock changes. No release authority.

## Validation

- `python -B tests/test_g4_parity_repair.py`: 15/15 synthetic metadata tests,
  enriched and native paths, immutable reference, model/receipt/probe identity,
  both gate failures, source binding and lineage routing.
- `python -B tests/test_g4_v4_stage_lineage.py`: 17/17 prior synthetic v4 tests.
- `python -B tests/test_stage_resource_lineage.py`: 14/14,
  `test_stage_mixed_resource_lineage.py`: 32/32,
  `test_stage_firefox_resources.py`: 11/11 prior synthetic staging tests.
- `node --check scripts/check_g4_parity_repair.js`: PASS syntax only.

No numerical replay with actual trained model or candidate benchmarking here.
The actual eight-resource candidate still needs verified slang recovery; the
ninth resource needs corrected export and genuine passing independent parity.
