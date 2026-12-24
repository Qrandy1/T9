# Native G1 intake (synthetic fixtures only)

This is a separate streaming prepare adapter for tests and future source design.
It has **no real-data mode, downloader, trainer or production resource fallback**.
The fixed synthetic identities, hypothetical license analogues and fixture
approval evidence do not establish rights to Tatoeba, UN or any real text.
Changing a flag, URI, license label or hand-written "approved" field cannot
authorize real data. Do not label a real corpus as a synthetic fixture.

## Run

Use Python 3.10+ stdlib, on Linux or a fixed local Windows drive:

    python -B research/clean-corpus-native/intake.py --manifest <fixture-root>/manifest.json --output <new-dir>
    python -B research/clean-corpus-native/test_intake.py -v

The output must be outside the fixture input root and its parent must already
exist. Publish only into a new directory; an existing directory is not replaced.
No network. No old resources or closed evaluation input.

## Strict manifest and evidence contract

All file references are exact objects {path, bytes, sha256}. Paths are relative
to the manifest parent with the exact names below. bytes is the positive integer
size of the original artifact and sha256 is lowercase 64-character SHA-256 of
the **original bytes**, including compression if present. No extra keys. JSON
must be UTF-8, without a BOM, duplicate keys or nonfinite values; LF-terminated
input rows. Content hashes, not file names or mutable timestamps, pin revisions.

Top-level manifest: schema_version=1, mode="synthetic", scope (ref to
scope.json), sources (nonempty list of distinct source IDs below). Source fields
are exactly source_id, adapter, version, primary_url, revision, snapshot,
license_expression, analog_license, license, artifacts. version="fixture-v1",
primary_url="https://example.invalid/{source_id}", license_expression=
"LicenseRef-SyntheticOnly". The license file is exact UTF-8 bytes ending in LF:

    SYNTHETIC LICENSE FINGERPRINT ONLY. No license grant or real rights decision.

| source_id | adapter | analog_license (not a license grant) |
|---|---|---|
| synthetic-tatoeba-cc0 | tatoeba_cc0 | CC0-1.0 |
| synthetic-un-v1 | un_parallel | LicenseRef-UN-v1.0 |
| synthetic-project-authored | project_local | LicenseRef-ProjectAuthored |

Each source prefix is sources/{source_id}/; snapshot ref points to
snapshot.json and license ref to LICENSE.txt. The snapshot JSON contains
schema_version=1, mode="synthetic", and all the source fields above except
revision and snapshot, with exact member names, paths, SHA-256 and sizes.
The source revision is the SHA-256 of the observed snapshot bytes.

artifacts is a map of role to file reference, exactly:

- Tatoeba: ru_cc0 -> rus_cc0.tsv.bz2; en_cc0 -> eng_cc0.tsv.bz2;
  sentences_base -> sentences_base.tsv.bz2.
- UN: parallel_tsv -> parallel.tsv.
- project-local: local_jsonl -> local.jsonl.

scope.json is a fixture-only approval simulation object with exact fields:
schema_version=1, mode="synthetic", approval_kind="fixture-only", scopes
ordered as text_use, dataset_assembly, cache_storage, dictionary_derivation,
morphology_derivation, ngram_derivation, model_training; sources is the
manifest-order list of {source_id, revision, snapshot_sha256, license_sha256}.
The actual observed scope bytes, license bytes, and snapshot bytes are checked
before opening corpus member files. A snapshot binds the complete member
inventory. One source artifact cannot be reused under another role or source.
This is not an actual human rights decision or attestation of data origin.
Future real intake is a separate implementation and review: verify exact
provider source/revision, CC0 membership and original-language status,
primary license and upstream/grant evidence, privacy, responsible reviewer
approval tied to exact member bytes plus precise use/output scopes, frozen
admission policy and no unchecked cache or fallback; then explicitly authorize
that pipeline. No real adapter is unlocked here.

## Synthetic adapter formats

- **Tatoeba analogue**: two distinct per-language CC0 TSV.bz2 members, no
  header, three columns ID, language (rus or eng respectively), text. Matched
  sentences_base TSV.bz2 has two columns ID, base ID. Original iff a unique
  matching ID has base=0. Missing base and positive base (translation) are
  rejected per row and counted. Invalid/unknown base encodings, duplicate or
  conflicting base records, duplicate sentence IDs across languages, malformed
  columns, language mismatch or source/snapshot conflicts abort the complete
  transaction. No regular CC-BY dump accepted; the fixture identities and
  paths are scoped exclusively to this simulated CC0 design. The BZ2 reader
  requires exactly one complete stream and rejects trailing junk/members.
- **UN analogue**: headerless UTF-8 parallel TSV: stable pair ID, RU text,
  EN text. Both accepted documents receive the same global family ID,
  un-v1:<pair-id>; duplicate or malformed pair records abort. This is a test
  for a future reviewed UN adapter, not evidence that any UN v1.0 real export
  was examined, matched or approved. The three-column format is solely a staged normalized-aligned-pair contract, not the canonical UN v1.0 wire format. G0 must pin the precise distributor release layout, alignment method and provenance, then design and validate a lossless extraction adapter if necessary.
- **Project analogue**: UTF-8 NDJSON exact fields doc_id, family_id, lang
  ("ru" or "en"), text; same family across language/revision is namespaced
  project:<family-id>. No arbitrary local dump support.

Canonical positive decimal Tatoeba IDs have no leading zero; base is 0 or a
positive ID. Other IDs use ASCII alnum first, then ASCII alnum/dot/underscore/
colon/hyphen, up to 128 characters including family namespace. Nonempty text
must be valid UTF-8 without control characters (no embedded tabs/newlines).
No text printed to logs. These strict synthetic adapters are deliberately not
a general parser for unknown real source variants.

## Output and counters

Only intake.jsonl and intake_receipt.json are published. NDJSON records have
exactly source_id, revision, doc_id, family_id, lang, text, source_sha256;
UTF-8 compact sorted-key JSON with one LF after each row. source_sha256
identifies the original compressed/TSV/NDJSON artifact for the document,
not a hash of the row or text. Tatoeba family_id is tatoeba:<id>. The source
revision is not part of family_id so families survive revision changes.
Namespace cross-source family relations are not magically inferred; G2 must
handle exact/near duplicates across sources.

Receipt fields:
schema_version, stage ("G1"), mode ("synthetic"), manifest_sha256, scope_sha256,
intake_sha256, intake_bytes, accepted_records, rejected_records, input_records,
sources. Each source receipt has source_id, revision, adapter, snapshot_sha256,
license_sha256, artifacts (array of {role, bytes, sha256}), input_records,
accepted_records, rejected_records, rejections (aggregate reason/count map).
The Tatoeba base metadata is not an input text record; UN pair contributes two
document records. For each source and total: input_records = accepted + rejected.
Only confirmed original Tatoeba records count as accepted. Metadata conflicts
abort without any published receipt; no partial acceptance. Source hashes and
scope are integrity evidence, not proof of real rights or trustworthy claims
inside an adversarial manifest. Actual rights approval must be separate.

## Native I/O boundary

Linux uses descriptor-relative O_NOFOLLOW/O_DIRECTORY opens, regular-file and
single-link checks, O_NONBLOCK so a FIFO cannot hang, and renameat2 with
RENAME_NOREPLACE for atomic new-directory publication. Fail if unavailable.
Windows uses CreateFileW/OPEN_REPARSE_POINT and GetFileInformationByHandle
for each ancestor and leaf; directory handles deny delete sharing, input
files deny write/delete sharing, reject reparse points, hardlinks and
non-disk/nonregular files. MoveFileExW without replace flag publishes a new
directory. Only ordinary fixed local drive paths; no UNC/device or alternate
data streams. All files checked before and after processing on the same open
descriptor; metadata is bounded and hash checked. Unknown platforms refused.
Staging joins use local SQLite (disk-backed), removed before publish. Corpus
members and outputs are processed as bounded streams. Limits: 2 MiB metadata,
2 GiB original artifact, 8 GiB decoded member, 1 MiB row, 10 million document
records; these are implementation guardrails, not authorization. Output uses
a fresh private temporary sibling, receipt written after all verified inputs
and output hash. On refusal, no published output; abnormal termination may
leave a partial sibling. Cleanup only removes the explicitly known temporary
files in that staging directory.

The operator must use frozen, trusted input files and parent directories,
and prevent concurrent same-UID filesystem manipulation. This is a local
integrity boundary, not an OS sandbox or independent execution attestation.
Windows path ACL/privilege and Linux atomic primitive availability may vary;
we refuse unsafe platforms and do not claim coverage of arbitrary filesystems.
A symlink test can be skipped on Windows if the OS denies creation privileges;
a Windows directory-junction reparse test separately exercises native denial.
No external packages, source downloads, private texts or training are needed.
