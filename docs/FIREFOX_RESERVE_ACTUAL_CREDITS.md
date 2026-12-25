# Firefox reserve candidate: actual resource credits and attribution handoff (25 Dec 2026)

**PRIVATE DIAGNOSTIC / NO-GO for distribution.** This supersedes the older FrequencyWords-based candidate credits only for the exact artifact hashes listed below. No release-rights claim. Keep source records and applicable original notices; do not copy private source lists or training data into Git or the XPI.

## Exact corpus and source terms

G2 receipt `e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a`, train `506e555ef671ef33436aa68cb8a9bf33ffb13f7d523b45dd036835c1ff19a042`. [Actual reserve work](CLEAN_CORPUS_CONVERSATION_RESERVE.md); 1M RU +1M EN.

| Source | Train RU/EN lexical tokens | Source declaration / credit |
|---|---:|---|
| Tatoeba contributors, attributed originals, 19 Dec 2026 snapshot | 674213 / 617116 | [Tatoeba](https://tatoeba.org), [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/), source revision `cabf192be43f7c4407a6b88280a85a9e95cfb86e6001e2201596e8c3aa1eee8d`. Original sentences only, selected and normalized. Preserve contributor attribution and sentence links. |
| Tatoeba CC0 contributors, same snapshot | 93228 / 262856 | [Tatoeba source](https://downloads.tatoeba.org/exports/per_language/), [CC0](https://creativecommons.org/publicdomain/zero/1.0/), revision `7268442f653c70de4a84f7d6f8871f823dcc01e640ec981af529cef3aca17d10` separate from attributed sources. |
| Mozilla Common Voice contributors (Russian Sentence Collector text only) | 210977 / 0 | [Pinned text](https://github.com/common-voice/common-voice/blob/913cb7a6eedc177d07eeef9b3ea3191072d5baaf/server/data/ru/sentence-collector.txt), declarative CC0; no audio. Individual source-line rights caveat retained. |
| OpenAssistant contributors / LAION, OASST2 reviewed human text | 21582 / 120028 | [Revision 179dd21](https://huggingface.co/datasets/OpenAssistant/oasst2/blob/179dd21fc55192153d94adb0e0ce8f69e222bf75/README.md), Apache-2.0, [license](https://www.apache.org/licenses/LICENSE-2.0). Cite source and retain applicable notices. No user_id read. |

Source declarations are not individual copyright guarantees; conservative text screening is not proof of no personal information. No UNPC in this reserve, so do not attribute UNPC to these artifacts. New larger mixed G2 will require its own exact attribution selection.

## Actual selected attribution — independently generated

`research/clean-corpus-native/prepare_reserve_attribution.py` scanned the verified G2 train and validation hashes and the exact six-file snapshot (ZIP `98ffae87a19c1a62961060a8717fd0799bd5509a2a81d91b2b9469922c9ce4b7`). Every selected attributed sentence ID was matched to its pinned language detail file; exact original base=0, no old CC0 membership, author suitability, no duplicate IDs, no missing matches. No corpus text in output. Both splits are included because evaluation can influence selection, not because validation was used in train statistics.

| Split | selected rows | distinct contributors within split |
|---|---:|---:|
| RU train | 109756 | 391 |
| EN train | 84316 | 829 |
| RU validation | 48960 | 279 |
| EN validation | 40558 | 568 |
| Total | 283590 | 1335 across both languages and splits |

Private attribution JSONL: 56,204,308 B, SHA256 `e8382307dc986e8dc05786a553cc21bb4a8e43f944282ca2a02e7f61b4062b33`. Receipt SHA `c78a048082c4d1126d51c139be9c8f892fa410ac8f6c2a7c3b41efa505978bd4`. Private ZIP SHA `8e2a7ebbaa0cdcd6278419b03f268925d0c0f6939807c3413cb521c2de827b56`, 3,264,875 B. Source attribution kept separately, never used as training input, never committed. Tatoeba [terms](https://tatoeba.org/en/terms_of_use) emphasize author credit; [FAQ](https://en.wiki.tatoeba.org/articles/show/faq) suggests a project-level credit for text. Preserve the more detailed source mapping for subsequent review rather than declare the FAQ an unconditional waiver. Checked 25 Dec 2026 MSK. Do not publish usernames or source map without review.

## Exact new lexical resources

| Output | SHA256 | Actual upstream / changes |
|---|---|---|
| en_dict.txt.gz | `c35cfd92b2c3eb0c826227847074648a5dddb2cc92e9bc35a1ac598ab2eb185e` | SCOWL v2 [Copyright](https://github.com/en-wl/wordlist/blob/rel-2026.02.25/Copyright), US/GB lists, filtered member forms and train-only counts; no FrequencyWords or legacy entries. Preserve full applicable SCOWL Copyright as already pinned by Astra. |
| ru_dict.txt.gz | `0bd9c2ff63b16b2b74dc46e467feb442fa31206760c84a0b08d974cee2c4ac2d` | [OpenCorpora via pymorphy3-dicts-ru 2.4.417150.4580142](https://pypi.org/project/pymorphy3-dicts-ru/2.4.417150.4580142/), selection of dictionary forms, train-only normalized counts. Publisher declares CC BY-SA for data, MIT wrapper. Existing reports identify CC BY-SA 3.0; preserve exact upstream terms and confirm output data license/SA scope before distribution. |
| ru_morph.bin.gz | `bc412188a960ae9e246f375bc2d757d6eab1d40f9f443da6e05bc150890c948b` | Same exact RU dictionary + pinned OpenCorpora morph toolchain; selected and serialized paradigms/stems. Actual ZIP/receipt/raw hashes independently checked, local JS parser reported PASS. No FrequencyWords/modern/legacy neural. |

Primary OpenCorpora downloads page returned only nginx default on 25 Dec; do not claim new primary verification. The pinned package publisher distinguishes dictionary terms from wrapper terms. Do not imply that these data terms determine original T9 code or neural model terms.

## Freeze checklist (only one final pass)

When DeepSeek 1 exports model and DeepSeek 2 outputs T9NG/VO, link exact receipt, bytes, G2, profile/config, validation exclusion and source mapping; Dot 2 links modern/starters/slang separately. For any resource from the exact reserve, use the four-source notices above only to the extent its actual receipt binds those sources. For T9NG/VO include the exact RU OpenCorpora POS tool data attribution. For neural model include actual train-from-scratch, training schedule and export changes once receipt exists. No fabricated weights or model acceptance from G4 bridge readiness. G4 v4 bridge `8e5e6d7a1515e73316385b76c38f097bfc27ce900db05eb0442c5cc38020c03e` accepted locally; separate local training authorized but no result yet. G2 source IDs and exact validation exclusion are recorded.

Finalize code/license/asset holder terms, source-specific original notices and exact derivative distribution treatment; retain Astra original notice text, choose real candidate assets, remove discontinued legacy credits only after verified no retained legacy dependency. Strict rights gate and artifact-quality gate remain unchanged. No publish/merge.

## Actual derivative runs (25 Dec 00:54 MSK; local worker reports)

- G4 training completed 2040/2040 steps, 4 epochs GTX1650 FP32 B256, 311.276 s, chosen raw validation p2 top1 60.902647%, exact top1 56.932952%. T9NL 8705212 B SHA `349f4002a4ce3cfbb279fd4a9ce16e1462078c6b2f575ca7f29e94fc3c1bcf71`; training receipt `c77a7b90b1ea7a9c04192380c4de7f8c6a84331236101cb87b875b03adc95bb8`. Owner training authorization exact `78b9bb3784aac417181c9e90061e9291b4b15e5b4094541d630e9962829d232e`. **NOT ACCEPTED:** original FP32 vs JS/int8 parity max 0.460137 exceeds 0.25, no final manifest, no rerun. Actual diagnostic ZIP `11441edc121acdcf480931086190dc245f33755d5bf8f1d7ace757a4eb328da7` saved locally. Checkpoints retained. Savant investigates fidelity vs implementation parity; do not lower established threshold or manufacture PASS.
- DeepSeek2 actual post-G2 RU VO result [1bc0344](https://github.com/Qrandy1/T9/tree/feature/deepseek-clean-vo-real-admission). Root receipt `b5a37f4dc78903e86724b2846fbfffeab57b4182be715a8f7932ae693bd277c1`; exact owner diagnostic scope `766b268c9a28bf0ae08b5b34b00341b2a3a416f8c9696937830382a8afc92052`. With VO T9NG 136958 B SHA `3f3a800467aea876d72d35f002c5d8d8c217c896b013e44595c75d172f09f160`; 7693 vocab, 319 RU verbs / 428 pairs. Without VO 134203 B SHA `29686cec5a95f670f700465add4129264371abb7ea744a51229fd8217e916b12`; 7614 vocab, bi/tri identical. JS parser reported PASS both. Validation only for integrity, no counts. With-VO exact OpenCorpora source/tool pins plus four corpus source credits apply, output rights decision still open.
- Dot2 [six-resource actual stage eba64ce](https://github.com/Qrandy1/T9/commit/eba64ce69e2d29c2f7bacec0fd50a307324ba5f1): 26/26 inventory, 721 modern forms and 1000 bi/220 tri starter contexts; no final quality run. Separate clean slang/VO followup, wait exact accepted model. Private bytes not verified independently here for either new training or N-gram export; no release claim.


## Actual parity remediation accepted for local staging (25 Dec 2026)

DeepSeek 1 launcher commit `f288379d1cc9522318069fb818ff63a9c214f137`, Savant exporter/checker `bb190b103cd4894d3e6100cd0566845b56928090`. The source best checkpoint `e17d9066741a35ed9d9bec8b853b7e3a9e1cd7fc8739f5576a2ccf3d72a50483` was reported reused in the same exact v4 bridge/config/owner scope. No retraining. Original immutable 2040-step receipt retained. Corrected export ZIP (private, not in Git) 8,997,156 B SHA `10d9037be6bce93289842f62b58271e38a08acedbfa9176b6955d6fdd941d24e`; independently rehashed every member, CRC valid. Model and exporter manifest byte-identical to prior export. Export-only receipt `7faf78a341aee8cb9e1d66c5278ad927843042627cef556ceeefe83bbaa33bf4`, probe v2 `c84670de76f8e4bd5d76ad74aef0561f76e5e8e6abf28aa23c3e9b794a0683f8`, final manifest `0c2817eb31ac4cde834594ce3faa8ed8679bc673d8eb94b054930c5df8a8cdf4`. Original receipt fields except output/metrics/environment are identical to corrected receipt (plus parity_reference).

Independent Node v24.24.0 run of exact Savant JS checker against verified Git blob hashes for engine.js, languages.js and settings.js and actual corrected archive bytes reproduced the producer report exactly: quantized Python ↔ JS max 0.000002146 (limit 0.0001), FP32 → quantized max 0.050526261 (limit 0.25), eight candidates across RU/EN, both PASS. This verifies sampled export parity rather than full model quality. Native Firefox staging requires separate original v1 probe and original receipt, corrected v2 receipt/probe, JS report and exact reserve G2 lineage. Await verified slang, nine-resource stage, whole-candidate tests and resource rights; NO-GO for release. Large mixed G2 is a separate lineage, not a drop-in replacement.

Original diagnostic archive subsequently received and independently SHA/CRC verified. All six shared members are byte-identical between original and corrected ZIPs. Same context/candidate identities; both RU/EN topic selections changed. Independently executed exact Dot 2 native `stage_g4_parity_repair.verify` from `6af753cc48f2b4ceea419cf07af63eaa9bee10a3` with the two archives and pinned reserve G2 process receipt: PASS. Metadata intake only, not a full stage/benchmark or public release clearance.

## New protective-only slang / exact modern adjustment (25 Dec 2026)

New Wiktionary focused snapshot SHA `e45ced56c29f5cfd2fcfa1d1d129eedacf75213a9f7ca6d051fd41ee85f2153b`, collector receipt `f91e43ae4c04a591e123bd4973cd8d8b2216a49afcfcfa35fc0b0c26da563c38`. Owner-private checkpoint ZIP `fb3d373f14e8f03404a4688f7ca37e5fee520a3935360664d13e7ef2ffec55e6`, 2,550,224 B, all 112 inventory-listed entries independently verified, CRC valid. Exact compiled protective-only slang 699 B `f360236a7b00d5698610479cc379f152e781b49f3b5d9c31edbb0ce856151170`, RU29/EN33. Compiler receipt and individual source/attribution/decision records retained privately. Old modern `03091691410fd28517c4bd20af3938ab04269dbdd4fbdbca3fe6bc8d721d2699` -> approved local proposed modern `0d06fbd97e6a1d5d3b31dcc3bb8b5ecdc6c6bb3bec7ea41ea8f6d876285f77be`: independently compared actual JSON: one RU protection overlap removed; no additions, no count changes in retained forms; EN identical, modern RU277/EN443. Owner separately approved exactly this single deterministic removal. No raw labels, source snapshot or approvals in Git. Local nine-resource candidate stage pending. Wiktionary CC BY-SA source attribution/rights remain a distinct release gate.

Parallel larger mixed scope: exact manifest `7b66b08cf53493a207316e055ae8c6dc95a7ed7d3deb40fd5093c35544692106`, code map `8617d091081bb5d6c42036b3efca2eaaa84ffeb51cc5d6702e12e2d4b0317768`, completed UNPC receipt `b65d1c9be51ded2a85a9682100d36a784c51fd07f52be208dda6e225416bc42d` independently verified against private canonical metadata archive and public commit 75cd299. Owner approved exact local private G1–G3; scope delivered separately, no training/distribution. This is a different lineage and not a drop-in for reserve stage; actual mixed counts pending.
