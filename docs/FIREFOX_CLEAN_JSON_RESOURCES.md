# Firefox v1.0 — замена четырёх спорных JSON

**24.12.2026 · NO-GO.** Base [`e7726b94`](https://github.com/Qrandy1/T9/commit/e7726b941d6debe83c8d8f0598e2de536bb47951), ветка `feature/dot-firefox-clean-json-resources`. Реализованы воспроизводимые offline-пути генерации и stage lineage, не подмена production-данных и не автоматическое разрешение прав. Существующий trainer/G3, starter builder, runtime/engine, данные в Git, Firefox 1.0/manifest/consent и строгий publisher gate неизменны. Никаких новых корпусов, закрытых holdout/RELEASE_TEST, Chromium/C2 аудита или AMO.

## Зависимости и безопасные варианты

| Файл | Фактические потребители | Конкретный путь замены |
|---|---|---|
| `modern_dict.json` | `src/background/04_dictionaries_and_idb.js` fetchModernDictOverlay/loadDictionaries: добавление форм, замена частот из overlay; exact overlay SHA участвует в IDB index key | `{}` совместим, но **качество не принято** (5 FP). Новый [lexical builder](../scripts/build_clean_lexical_json.py) добавляет отсутствующие в проверенном новом RU/EN dictionary формы с точными измеренными independent approved counts; не меняет частоты существующих форм и не выводит «modern» по частоте. Нужен действительно независимый source receipt, пока отсутствует. |
| `slang_dict.json` | background/04 loadSlangDict: RAM exact/normalized sets → `src/engine/05b_fuzzy_layout.js` isProtectedSlangWord/защита от ложных замен; встроенная regex смеха/междометий сохраняется | `{}` совместим, но combined ablation ухудшает FP. Тот же builder принимает только явно помеченные `register=slang` независимые записи с pinned source receipt. Частота, попадание в словарь или DEV-case **не** присваивают slang label. Нужен разрешённый размеченный источник. |
| `bigrams.json` | background/04 loadStarterBigrams: `prev:[next]`; нормализованные RAM maps, background/05 context/next-word; engine/04_grammar, 05_prefix, 05b_fuzzy_layout, 06_query | [verified-starter wrapper](../scripts/build_verified_starter_json.py) проверяет фактические G2/G3 receipts, SHA, train counters и семьи, вызывает неизменённый `build_starter_ngrams_pilot.py`, не копирует старые пары. |
| `starter_trigrams.json` | background/04 `prev2\tprev:[next]`; те же context/next-word и ranking paths | Тот же train-only builder по фактическим семействам, independent family count≥3, существующие caps, deterministic rank. |

Просто скопировать новые словарные строки с теми же частотами в modern overlay не восстанавливает утраченную массу: базовый индекс уже содержит их. Назначать «сленг» всем частотным/обычным словам или повышать частоты из-за конкретных примеров DEV было бы настройкой под контроль. В этой ветке **нет** нового реально утверждённого lexical source и частоты/слова старых JSON не используются для генерации. Возможность технически создать чистой формы JSON реализована, доказательство восстановления качества остаётся открыто; не выдавать пустые файлы за готовую замену. [Starter diagnostic 499998 train tokens](CLEAN_STARTER_NGRAMS_PILOT.md) дал 109/112 и Predict77.7%, не принят; его bytes здесь не использовались. Никаких «чистых N-грамм» из старых disputed T9NG.

## Однократная последовательная абляция на разрешённой приватной копии

Ранее авторизованный candidate ZIP заново verified (original SHA256 `b83250580a8682f349c5a4aa623c3cd6dc94e32d5c83c8db0cd5ac86d4602c1e`, manifest `7cf4817c17762de6b65af5aec7a28c484cb02b2da02ce3189cf28beec7dfdf0b`, шесть файлов по SHA/size/CRC/readback). Private stage воспроизвёл прежний exact fingerprint `5e722cf15d2052ed2d56767d241ac7084f9635fe531670704fe4f21330e38c98`, 26 files. Только новые RU/EN/T9RM; старые T9NL/T9NG и остальные JSON только A/B. Первое staging offline npm отказалось до публикации stage (cache cold); warmed exact public lockfile dependencies separately with lifecycle scripts disabled, actual private stage then succeeded without network. Первый запуск ablation harness исправил только ImportError до запуска тестов; ни один benchmark по этой причине не повторялся.

Preplanned A=explicit canonical `{}\n` modern only; B=тот же modern-empty + `{}\n` slang. Baseline — предыдущий [реально измеренный staged result](FIREFOX_V1_STAGED_RESOURCES.md), повтор не запускался. A и B отдельные неизменяемые временные runtime copies: на каждой build/check/actual parsers/package26/26, только intended paths+generated background fingerprint changed, source data outside Git. Predict/KSR один раз на B; A только две correction suites для локализации incremental effect. Никаких raw predictions/слов или private manifest в отчёте. [Aggregate machine-readable evidence](../research/firefox-clean-json-resources/evidence/ablation-summary.json), [reproduce private ablation](../research/firefox-clean-json-resources/run_private_json_ablation.py).

| DEV metric | Исторический exact baseline | A: без modern | B: без modern + slang |
|---|---:|---:|---:|
| Basic correction | 112/112 | 112/112, exit0 | 112/112, **exit1** |
| Basic FP, words/pairs/sentence | 0/40,0/16,0/53 | 0/40,0/16,0/53 | 0/40,0/16,**1/53** |
| Hard correction | 121/121 | 121/121, **exit1** | 121/121, **exit1** |
| Hard FP | 0/184 | **5/184 (2.7%)** | **20/184 (10.9%)** |
| Predict overall Top1/MRR | 80.9%/.858 | не запускался | 80.9%/.858, mirror87.3%, API0 |
| Predict avg ms (limit <5) | 8.907, exit1 | — | **5.043, exit1**, p50 4.319 / p95 10.805 |
| KSR Top1 / Top3 | 30.9%/38.9% | — | **30.6%/38.2%**, exit0, API0/textMismatch0 |
| Realistic KSR Top1 / Top3 | 43.6%/52.8% | — | **43.1%/52.0%** |

A fingerprint `d06b03d00409572c7e836be351a2f9b23b0278a28026bc7b492a3f4b4f883e76`, B fingerprint `6c9290607043720f6d80fe547cb62afaec69b4cfd99feb0dba36981859c7a18e`. Both actual parser modern/slang topLevelKeys=0 where disabled; old map keys not copied; total combined runtime index 536727→535077, T9NL/T9NG unchanged. Added slang removal after empty modern increases false positives, **incremental conditional effect**, not separate slang-only factorial estimate. Качество Predict unchanged, isolated actual latency significantly lower than prior run but still FAIL (0.043ms over gate). No known concurrent browser/benchmark/build workloads through timing window; host load not controlled, no retest loops and no threshold changes. Empty pair **не принята**. No actual clean starter/lexical quality run without actual reviewed sources.

## Рабочие offline producer paths

**1. New lexical additions / explicitly labelled register.** `scripts/build_clean_lexical_json.py`: input directory outside Git with `manifest.json` pinned by separate SHA, exact `bases/ru_dict.txt.gz` and `bases/en_dict.txt.gz` + separately pinned producer/source receipts; `sources/<id>.jsonl` with roles `independent-augmentation-counts` or `explicit-slang-labels`. All rows/files exact size/hash, normalized single script, no conflicting counts, no extra paths, no symlinks. Scope local only (`LOCAL_RESEARCH_NO_GO`, manifest algorithm `clean-lexical-json-v1`); receipts `SYNTHETIC_TEST_ONLY` or `OPERATOR_REVIEWED_LOCAL_TEST_ONLY` bind exact artifact+source name/revision/declared license/review evidence. These are provenance consistency, not a legal determination. Counts source JSONL rows have only `{word,count}` (positive measured int); slang rows only `{word,register:"slang"}`. Output canonical sorted JSON `data/modern_dict.json`, `data/slang_dict.json`, `RECEIPT.json` binding actual byte hashes and source receipts, no old overlays read, status `RESEARCH_ONLY_NO_GO_LEXICAL_JSON`, qualityAcceptance false. Synthetic tests12/12 incl repeat determinism, base frequency preservation, no frequency-derived slang, path/digest/receipt/conflict checks. No independent real lexical source admitted in this task.

```bash
python -B scripts/build_clean_lexical_json.py \
  --input-dir /external/pinned-lexical-inputs \
  --manifest-sha256 EXACT_REVIEWED_MANIFEST_SHA256 \
  --output /external/new-lexical-output
```

**2. Future actual G2 train → starter JSON.** `scripts/build_verified_starter_json.py` validates native exact G2 and G3 receipts (SHA, identity, admission scope, train/validation declared split linkage, actual train bytes/rows/families/language counts/source-use counters), copies only verified train to private temp, calls original `scripts/build_starter_ngrams_pilot.py` unchanged with existing independent-family threshold/caps, binds produced byte hashes and actual builder receipt. Does not read validation/closed sets, raw corpus, legacy JSON, old model or training code; diagnostics are not production replacement/training authority. Separate pin for previously admitted diagnostic mode; not wildcard corpus permission. Output `bigrams.json`, `starter_trigrams.json`, original builder `receipt.json`, wrapper `lineage.json`. Synthetic 14/14 PASS incl actual unchanged builder invocation twice, repeated bytes and family/counter/digest refusals, previous diagnostic mode simulated receipt only. New actual G2 train not available and no model training in this task.

```bash
python -B scripts/build_verified_starter_json.py \
  --train /external/train.jsonl \
  --g2-receipt /external/process_receipt.json --g2-sha256 EXACT_G2_SHA256 \
  --g3-receipt /external/ngram_receipt.json --g3-sha256 EXACT_G3_SHA256 \
  --out /external/new-starters
# Prior allowed diagnostic pilot mode also requires --pilot-admission-sha256 EXACT_ADMISSION_SHA256.
```

## Unified v2 manifest for all nine resources — actual preflight verified

`stage_firefox_resources.py manifest` creates one machine-readable manifest of **all nine** using a separate pinned reviewed plan and actual replacement bytes + producer receipts. No fabricated receipt. Plan fields `{schemaVersion:2,scope:"LOCAL_STAGING_NO_GO",base:{commit,tree},legalReleaseAuthority:"NONE",resources:{...all-nine}}`; per-resource plan row only `disposition`, `rights`, `lineage`. Replacement `replace-local-test-only` uses `OPERATOR_REVIEWED_REPLACEMENT_PREFLIGHT` (or explicitly operator-reviewed local test scope), actual path `data/<resource>` and lineage `{kind:"receipt-bound",receiptType,receiptPath:"receipts/<name>.json",receipt:{bytes,sha256}}`. Supported producer mappings:

| Resource | Producer receipt type |
|---|---|
| `data/bigrams.json`, `data/starter_trigrams.json` | `verified-starter-v1`, actual verified G2/G3 wrapper `lineage.json` |
| `data/modern_dict.json`, `data/slang_dict.json` | `verified-lexical-json-v1`, actual lexical `RECEIPT.json`; empty ablation `kind:empty-compatible-v1,recipe:UTF8_EMPTY_OBJECT_LF_NO_INPUTS` is format-only, NOT quality approval |
| `data/ru_dict.txt.gz`, `data/en_dict.txt.gz` | `curator-dictionary-v1` for existing private pilot output; `native-g3-v1` future actual train stats |
| `data/ru_morph.bin.gz` | `curator-morphology-v1` checked output bytes |
| `data/ngrams.bin.gz` | `native-g3-v1` future actual output, not copied old bytes |
| `data/neural_lm.bin.gz` | `actual-model-export-v1` future explicit model exporter revision/code SHA; actual G2/G3/training receipts, checkpoint/config/vocab and final T9NL bytes. Forward contract only, no such actual export/rights supplied here. |

Retained old row must use `lineage:{kind:"base-resource-ab-comparator",commit,tree}`, exact pinned base metadata and declared disputed/unreviewed local A/B status. Old model/NG cannot be relabelled approved; for current actual stage all four retained old resources declared `retain-disputed-ab-only` / `DISPUTED`. Replacements must differ from base, exact artifact/receipt SHA/size gates, exact file-tree without symlink/extra files; stage parser checks T9NL/T9NG/T9RM and JSON/dictionaries, deterministic full fingerprint, no archive creation. `manifest` command requires independent reviewed plan digest, then separate manifest digest for stage, no publisher authority. Existing v1/private archive staging remains supported solely for previous bounded research. New unified manifest14/14 synthetic tests (all-nine replacement routing, actual synthetic lexical+starter producers, exact bytes, scope and rejection tests); original staging11/11 PASS.

```bash
python -B scripts/stage_firefox_resources.py manifest \
  --source /clean/checkout --input-dir /external/resources-and-receipts \
  --plan /external/reviewed-plan.json --plan-sha256 EXACT_REVIEWED_PLAN_SHA256 \
  --commit EXACT_COMMIT --tree EXACT_TREE --output /external/new-manifest.json
# Independently verify manifest hash/lineage, then:
python -B scripts/stage_firefox_resources.py \
  --source /clean/checkout --input-dir /external/resources-and-receipts \
  --manifest /external/new-manifest.json --manifest-sha256 EXACT_REVIEWED_MANIFEST_SHA256 \
  --commit EXACT_COMMIT --tree EXACT_TREE --output /external/new-stage
```

**Actual v2 mechanism test**: reviewed all nine metadata rows from existing private RU/EN/T9RM candidate receipts + two canonical empty JSON diagnostic inputs; four others disputed A/B. Initially dirty checkout refused before stage; committed helper-only hardening, rebound plan to exact clean local `bddfbcfc09dceead4c5a37ea2b56cebd4420db35` tree `90abe1993841d4ecf83822231da43f14b16b678c` (remote exact-tree equivalent `3f1d5fb857f0dfaf582dda0c5a1a1c33b5b17e86`). No private actual generated manifest or producer receipt copied into Git. Actual manifest SHA `d04c2e23cc892b6e0074759ba2f988476d4fa3316d6fcaa19fa10c32e1bdc1ff`; `legalReleaseAuthority:NONE`. Actual helper exit0, all 26 private stage package hashes byte-for-byte identical to already measured B; identical fingerprint `6c9290607043720f6d80fe547cb62afaec69b4cfd99feb0dba36981859c7a18e`, actual parsers and package checker PASS, **no additional quality/timing run**. [Hash/count-only actual stage receipt](../research/firefox-clean-json-resources/evidence/unified-v2-stage-summary.json), [final exact synthetic unit counts](../research/firefox-clean-json-resources/evidence/unit-summary.json).

## Что остаётся после получения actual clean T9NL/T9NG

1. Получить independently approved count augmentation and register-labelled lexical sources or explicit owner decision on released features; generate and evaluate without DEV tuning. Canonical empty modern/slang **not quality accepted**; false positives/quality gate open. Do not copy old disputed files as fallback.
2. Generate starters from actual admitted G2 train through verified wrapper (prior low-volume pilot failed; do not silently reuse). Bind actual G3 output hashes and actual new T9NL exporter receipts; rights for all resources, lineage and full NOTICE remain owner decisions. Do not manipulate strict gate or pretend actual train/export occurred.
3. Prepare one reviewed nine-resource manifest with replacement receipts and actual bytes, verify local staging fingerprint and targeted update, full mandatory quality/safety/latency/format gates on frozen actual Firefox candidates. Isolated Predict still **5.043ms >5ms**; no criterion changed.
4. Only after owner/legal decisions and rights lock/NOTICE match actual frozen approved bytes, strict `node scripts/check_release_provenance.js` exit0 and existing [publisher packager/checklist](amo-v1-release-prep/OWNER_CHECKLIST.md). Current old Git resource strict integrity12/12 (zero integrity issues), rights17 open, exit1. No package for release created, no AMO action.
