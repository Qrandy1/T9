# Firefox v1.0 — staged resources (24.12.2026)

**PRIVATE RESEARCH / NO-GO, не пакет для распространения.** Интеграционная ветка от exact `81df5c575bdaa8fd392cda85737d4b40f4bba5a8`. Сохранены E4+private isolation, C1 consent, ресурсные fingerprints, IDB isolation, версия 1.0.0, Firefox ESR 153.9.0, неизменные permissions/Gecko ID и AMO packager. Из `ea0cbc79710a5faeab41fa40d266bf706e0af925` перенесены исключительно `src/engine/05b_fuzzy_layout.js` и `tests/test_ru_lexicon_robustness.js`; generated engine/background пересобраны с E4. Из `c904e1dcd55c4e5c53cd56f130a5c7b0eff46ff6` — шесть отдельных исследовательских отчётов и пять builder scripts (syntax PASS, не запускались). Не merge старой ветки/PLAN, не запуск trainer/G3/OASST2, никакие production data, rights lock/checker, RELEASE_TEST и манифесты не изменены.

## Что именно проверено в приватной временной копии

Исходный загруженный ZIP 3 041 976 B, expected SHA256 `b83250580a8682f349c5a4aa623c3cd6dc94e32d5c83c8db0cd5ac86d4602c1e` совпал; exact семь entries, шесть members по manifest SHA/size/CRC и readback проверены, без symlinks, traversal, encrypted/nonregular/duplicate paths. Manifest SHA `7cf4817c17762de6b65af5aec7a28c484cb02b2da02ce3189cf28beec7dfdf0b`, статус `PRIVATE_RESEARCH_NOT_APPROVED_FOR_RELEASE`. Архив, его manifest/receipts, текстовые данные, модельные файлы и private generated runtime ни разу не добавлялись в Git или public artifacts. Зафиксированы только хэши, counts и dispositions; [machine-readable staging summary](../research/firefox-v1-staged-resources/evidence/stage-summary.json).

В изолированном stage заменены лишь `data/ru_dict.txt.gz` (450000 raw rows), `data/en_dict.txt.gz` (85077 raw rows), `data/ru_morph.bin.gz` (T9RM v1: 27399 nouns, 10000 adjectives, 4193 verb stems, 4312 exact verbs, 365 paradigms). Legacy T9NL 60000 vocab и T9NG 31328 vocab byte-for-byte unchanged — **DISPUTED_AB_ONLY**, не новые/утверждённые веса и N-граммы. Остальные JSON resources старые, тоже не объявляются cleared. Combined runtime index с неизменным overlay: old RU451518 EN120318 → staged RU451397 EN85330 (total536727), morphology nouns27398→27399; Ngram pairs130752/model vocab60000 unchanged.

Чистая old-source сборка `npm ci`, `node build.js firefox`, `node build.js check`, Firefox package checker26/26; synthetic RU robustness PASS. Old fingerprint `1a8bd4c23fde879f27ff53e409345aa5cc49ad2a7dfe2d49059a7dda15f837da` → private staged `5e722cf15d2052ed2d56767d241ac7084f9635fe531670704fe4f21330e38c98`. Staging helper independently reproduced committed baseline 26/26, exact packaged stage26/26, `build.js check` and package checker verified new header with actual bytes and parsers, stable fingerprint twice. **Changed source only three data paths; changed runtime only those three + generated background fingerprint.** No staged artifact ZIP or XPI created. Actual benchmark copy every 26 file SHA matched private stage before/after. Committed old `data/` hashes and generated old runtime remain the published branch's bytes; release strict gate old integrity12/12 checked/no integrity issues, strict exit1 / inventory-only exit0, rights17 (12 resources +5 decisions). Private stage not a publisher checkout, strict gate not run/modified there, and no release notices faked.

Local helper run base commit `22c57176f9c3b65e1ac174c8ec3542818a589a0c`, tree `b374e235a176510019dbcc72eba6ed4185dd21ca`; exact remote equivalent `6d49500340810ac4bb67ea22c14ad1283bce9b62` (same tree) from authorized GitHub connector, no direct transport credentials. Curator source integration local `62dd0209c84728d69f77512e595cd1a118cfa5ca` equivalent `1d0566ac6a7e95390312009269c769355cc81686`; individual reports local `31ecfdb6b0eeb5b459ccd9d2c54947993ceb5ec2` equivalent `5cc64b32b7b394de34c476f0f6293559e4b1a9eb`. Subsequent changes only PLAN/docs/hash-count evidence, not stage source/runtime bytes.

## Единственный целевой прогон — фактические результаты

Однократно на приватной combined candidate copy с прежним V2/T9NG, using only existing inline DEV cases, no RELEASE_TEST/holdout/external datasets. Никаких изменений thresholds или tuning. [Aggregate summary with exits](../research/firefox-v1-staged-resources/evidence/dev-summary.json). Сравнение с историческим [combined new dictionaries + new morphology, old V2/T9NG](FIREFOX_RU_MORPHOLOGY_PILOT.md), не с новым обучением:

| Проверка | Исторический comparator | Новый staged run |
|---|---:|---:|
| Basic autocorrect | 112/112 | **112/112**, exit0; prefix5/5, FP0/40,0/16,0/53, API0 |
| Hard autocorrect | 121/121 | **121/121**, exit0; FP0/184, personal model2/2, API0 |
| RU morphology | 21/23 strict +2 known failures | **21/23 + те же 2 known failures**, exit0; T9RM actual parser, IDB wake zero gz fetches, T9_NEXT_WORD, cases9 positive/19 negative, .0076ms/op <.05 |
| Predict DEV overall Top-1/MRR, 215 cases | 80.9%/.858 | **80.9%/.858**, mirror87.3%, API0, compose48/215, neutral MRR unchanged; **exit1: avg8.907ms >5ms** (p50 6.476 / p95 25.223) |
| KSR DEV Top-1/Top-3, 93 sentences | 30.9%/38.9% | **30.9%/38.9%**, exit0; API0/textMismatch0; avg3.209ms/step |
| Realistic KSR Top-1/Top-3 | 43.6%/52.8% | **43.6%/52.8%**, exit0 |

Predict quality exactly reproduced prior values; **latency gate remains open**. Concurrent Firefox test/browser load may have affected measured time; cause not established, no attempt to mask by reruns. This is not a full green benchmark or an acceptance of new weights. One future isolated targeted timing measurement is appropriate before final resource acceptance, not today. Basic correction budgets PASS (cold2.621ms, warm0.098ms, content320898B/init1.048ms, heap57.2MB). No raw candidate words or prediction logs included in Git.

## Real Firefox resource upgrade / normal Ghost — 11/11 PASS

Actual Linux Firefox 162.0.1 temporary unsigned same-ID addon; first unconfined browser startup was blocked by the environment due an external Mozilla request, before any scenario. Safer disposable-profile run with mandatory loopback-only proxy denied42 external CONNECT, zero HTTP/upgrade, failover direct disabled, remote services disabled; no forwarding and no universal C2 claim. No account/AMO access. [Harness](../research/firefox-v1-staged-resources/firefox_private_resource_ab.js), [hash/count-only receipt](../research/firefox-v1-staged-resources/evidence/firefox_private_resource_ab.json).

- Old 4 cache families cold; staged update only dictionary/index and RU morphology cold, disputed unchanged T9NG/T9NL warm. Exact canonical word/frequency/language tuple hash and binary IDB decompressed SHA checked against actual package parse, not just flags. Same staged fingerprint browser restart all4 warm, old rows inert.
- 9 seeded synthetic profile fields and unrelated IDB entry exactly retained through update/restart, no reset/erasure. Real RU and EN normal Ghost renderer and native Tab acceptance tested before and after (only length/caret metadata, not suggested text). Runtime all26 unchanged before/after; fixture-only version increment 1.0→1.0.1 to observe actual same-ID temporary update, production manifest/version remains 1.0.0.
- This confirms replacement cache behavior for these bytes and normal Ghost; no new broad C2/Chromium, no universal claim, not signed store update.

## Resource staging helper (future approved bytes)

`scripts/stage_firefox_resources.py` + 11/11 synthetic unit tests, no changes G3/trainer/release allowlist or strict rights. Fail-closed exact clean source commit/tree, separate pinned SHA256 of reviewed manifest, exact safe external regular input names and member SHA/size, no symlinks/traversal/Git ancestors. Compatible private archive adapter stages only 3 allowed inputs; generic future manifest requires all9 resource dispositions with exact SHA/bytes and explicit local-only scope/base. `replace-local-test-only` differs from old bytes, retaining means exact same digest with required scope; T9NL/T9NG retained must remain `retain-disputed-ab-only`/`DISPUTED`. No old bytes quietly relabeled. Validate actual T9NL/T9NG/T9RM parsers and dictionaries/JSON, source/target allowlist, exact generated fingerprint diff. Offline locked npm dependency install before writing any private bytes. Output new private non-Git directory with allowlisted source, unsigned unpacked `source/dist/firefox`, `STAGE.json`; no archives, no publish/approval. On failure delete partial output. Use POSIX external directory; if workspace root has a `.git` marker, use a permission700 external `/tmp` directory, not a bypass.

```bash
python -B scripts/stage_firefox_resources.py \
  --source /absolute/clean/checkout \
  --input-dir /absolute/private/external/resources \
  --manifest /absolute/private/reviewed/manifest.json \
  --manifest-sha256 EXACT_REVIEWED_SHA256 \
  --commit EXACT_APPROVED_COMMIT --tree EXACT_APPROVED_TREE \
  --output /absolute/private/new-disposable-stage
```

After clean approved model/morph/dictionary bytes supplied and owner agrees actual legal scope, prepare manifest and repeat staging/preflight, targeted cache/quality/performance and mandatory final acceptance; then separate committed final approved resources under rights gate and complete `LICENSE`/`NOTICE`, actual lineage and owner approval as [owner checklist](amo-v1-release-prep/OWNER_CHECKLIST.md) + [resource ready recipe](FIREFOX_RESOURCE_READY.md). Do not use stage output for AMO. No release without strict publisher gate exit0, truthful declaration, and separate authorization.

## Research attribution, still open

- [SCOWL EN](FIREFOX_EN_DICTIONARY_PILOT.md): retain upstream Copyright and determine UKACD/other notice applicability. FrequencyWords 2018 publisher content CC BY-SA4.0, code MIT; underlying OpenSubtitles rights separate unresolved.
- [OpenCorpora RU](FIREFOX_RU_DICTIONARY_PILOT.md), [morph](FIREFOX_RU_MORPHOLOGY_PILOT.md): pymorphy OpenCorpora rev417150 mirror data declared CC BY-SA3.0, independent original source/license still unresolved. If composite adaptation rights confirmed, preserve both notices, change record and applicable ShareAlike; no guessed license decision.
- [Starter N-gram pilot](CLEAN_STARTER_NGRAMS_PILOT.md) 499998 train tokens, 109/112 correction, Predict77.7%: not admitted and not substituted. [OASST2](CLEAN_CORPUS_OASST2_CONVERSATION_PILOT.md) publisher Apache2.0 metadata, scoped private diagnostic 13247 reviewed human rows and aggregate tokens only; not approval for actual-message training/distribution. No new corpus training/intake in this branch.

P0-04 remains **NO-GO**. Need actual approved clean T9NL/T9NG, source/derivative rights closure on every packaged resource and code, comprehensive notices, exact final quality/performance/privacy and remaining mandatory store gates. This staged integration lets the owner validate resources without publishing them.
