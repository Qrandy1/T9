# OASST2 conversation supplement — real private diagnostic, 24.12.2026

**Not training authorization; not a new production corpus.** Purpose:
measure conversational supply to complement formal UNPC. Explicit owner
approval was obtained for exactly one public train artifact, private
screening, no validation, model training, distribution or replacement.
The UNPC branch/authorized scope remains unchanged.

## Exact source

[Publisher dataset card @179dd21](https://huggingface.co/datasets/OpenAssistant/oasst2/blob/179dd21fc55192153d94adb0e0ce8f69e222bf75/README.md)
and [publisher FAQ](https://github.com/LAION-AI/Open-Assistant/blob/main/docs/docs/faq.md)
explicitly declare Apache-2.0 data licensing, including commercial uses.
[Research paper](https://arxiv.org/abs/2304.07327) explains human contributions
and conversation trees. Applicable attribution/license notices required;
third-party quotes, private information and actual contribution rights
remain subject to content screening and review. Don't equate publisher
declaration with universal per-message rights. Only the exact publisher
train shard, no validation, all-trees or spam export, was acquired.

* Dataset revision `179dd21fc55192153d94adb0e0ce8f69e222bf75`.
* [Exact train file](https://huggingface.co/datasets/OpenAssistant/oasst2/blob/179dd21fc55192153d94adb0e0ce8f69e222bf75/data/train-00000-of-00001-88ba0162028a73fc.parquet).
* Compressed bytes **63,494,018**, publisher LFS SHA-256 verified against actual bytes:
  `9638227b41b0a4fb69afa5d5c4b52e3fb6abfd56c9870d81bae32c9981e769b1`.
* Exact publisher README SHA `52bd472cf3cae04a4b21ecd5316f929741c47d991d4763b041c3a94de072dc31`.
* Private owner scope SHA `130337f5ad1c181b56100786740ff8aceed3631cbdb57564b0aa2e698e23f5d0`.

## Actual admission

`scripts/pilot_oasst2_conversations.py` pins source/size, requires scoped
approval and output outside Git. Only specified Parquet columns read;
**user_id is never read**. Publisher tree/message IDs become opaque hashes.
Strict filter: RU/EN reviewed human (synthetic=false, deleted=false,
review_result=true, review_count≥2, ready_for_export); required PII and
appropriateness review labels, no positive flagged risk labels, conservative
toxicity thresholds, reject multi-line, quotations, links/code/identifiers,
explicit self-identification, non-RU/EN scripts and overly short/long/
repetitive text. This is a conservative heuristic, not universal PII or
copyright detection. No raw text in logs or Git.

Actual 128575 publisher train rows, 61278 EN +13336 RU before screening.
13247 accepted, 5257 conversation tree families, 191 exact-normalized
duplicate rows identified (globally deduplicate before actual split).

| Language | Human prompter rows | Human assistant rows | Eligible lexical tokens |
|---|---:|---:|---:|
| RU | 1581 | 946 | 45085 |
| EN | 6838 | 3882 | 252264 |
| Total | 8419 | 4828 | 297349 |

Exact-unique observed 45010 RU +250907 EN lexical tokens. Most exclusions:
other language/role 53961; toxicity review 28405; length 13084; flagged
human review 7823; other review/synthetic/deleted/metadata/screening.
No loosening of filters to fill a quota. This is potentially useful EN
conversational supplementation but insufficient by itself for a RU model.
Human assistant text is not necessarily ordinary texting.

Input / output replay verified byte-for-byte, private only:
* `intake.jsonl`: 6,923,200 B, SHA
  `34292a43f85e992c3afd08bc3f34a907125a246a8bc36f6668f89e3d0577e87b`.
* Diagnostic receipt SHA
  `8d8575c66f263c209a0900e5834c2629ce83135bd2a1dc915cfd5ae90ea2bcc6`.

This is a new pre-split diagnostic intake, not the native G1 receipt or
approval for any model. If selected alongside UNPC/Tatoeba/CV, separately
scope final redistribution/training use and implement global family/exact/
near/DEV dedup on all admitted pre-split rows; never simply append to
existing G2 train and leave validation unchanged. No real model trained,
no bytes of text/Parquet/member IDs committed.
