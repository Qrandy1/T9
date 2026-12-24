# T9 — post-G2 RU Verb → Object real admission (synthetic integration only, 24.12.2026)

Ветка `feature/deepseek-clean-vo-real-admission` от
`45cbee1bb06d3f3423fca6b647311e1facefa5c4`.
Работа аддитивная: существующие файлы нативного G1–G3, UNPC pipeline и его
code map не изменялись. Реальные корпуса не читались и не скачивались; GPU,
RAM и диск не нагружались. Production, веса, старые бинарники, старые
морфологические файлы и UNPC-файлы не использовались.

## Что добавлено

- `research/clean-corpus-native/post_g2_vo.py` — отдельный post-G2 admission
  и сборка двух T9NG v2 профилей из одного проверенного G2 за один запуск.
- `research/clean-corpus-native/test_post_g2_vo.py` — короткая synthetic
  integration проверка (оба профиля → independent decoder → штатный JS
  `parseCorpusNgramsBuffer` / `forEachCorpusVerbObject`), воспроизводимый
  replay, негативные проверки допуска, старой морфологии и старого VO.
- Команда `eval-dev` для подготовки оценки реального кандидата на DEV после
  получения данных (пишет новый JSON в указанный приватный файл; production
  baseline не загружает).

## Mixed G2 contract (mixed-approved-clean-corpus-v1 / t9-mixed-g2-v1)

Продолжение от `1c07d0f3ab51325c7dbd8ec5d0c6bd3bc94b396d`; новый режим добавлен
явно, без переименования UNPC и без подделки старого receipt (контракт
`research/training/G2_TO_G4_CONTRACT.md` из `0b8ce9b`).

- Top-level `process_receipt.json` обязан иметь ровно 15 полей mix-контракта:
  `mode="mixed-approved-clean-corpus-v1"`, `policy={"version":"t9-mixed-g2-v1",
  "boundary":"token_runs_preserve_gap","normalization":"NFC_lowercase_fold_yo",
  "real_product_decontamination":false}`, `manifest_sha256`, `scope_sha256`,
  `admission_receipt_sha256`, `train/validation` SHA-256 и размеры, точные
  `counts`, `sources`, `config` (`train_cap_per_language`, `validation_percent`,
  `seed`), `dedup_work`; старые поля `pilot_admission_sha256`/`intake_sha256`
  к mixed не применяются.
- `sources` — минимум два источника и минимум две разные `source_family` из
  таксономии `tatoeba_cc0`, `tatoeba_attributed_originals`, `common_voice_ru`,
  `oasst2`, `unpc`; у каждого ровно 8 полей. `revision` сохраняется как есть:
  точные **40-hex** (например OASST2
  `179dd21fc55192153d94adb0e0ce8f69e222bf75`) или **64-hex** без подмены
  artifact SHA; `artifact_sha256` — отдельный непустой уникальный список
  64-hex; сохраняются `admission_receipt_sha256`,
  `license_evidence_sha256`, per-source `train`/`validation` records, groups и
  lexical counts. Суммы records/lexical сходятся с общими `counts`, но сумма
  per-source `groups` может быть больше глобального `counts.groups`, если
  глобальная семья объединяет источники; оба значения проверяются отдельно.
- Mixed train и validation строки проверяются bounded streaming по контракту
  (ровно 10 полей, canonical JSON, source/revision из `sources`,
  `source_sha256` из `artifact_sha256`, tokens/token_runs, family counts).
  Validation для mixed читается только как admission-аудит этого receipt и
  **никогда не используется для vocab/частот/VO**; для legacy-режимов
  validation по-прежнему только хэшируется.
- Для mixed один общий выбор bi/tri на `mixed train` (с `vo_adapter` pinned
  OpenCorpora train-only) строит оба профиля: `without_vo` и `with_vo`.
  Выбранные bi/tri rows (ключи, followers, веса) одинаковы byte-for-byte в
  декодированном виде; на fixture с совпадающим словарём совпадают и сырые
  `words`/bi/tri-секции T9NG. Новый VO-блок — только RU, EN остаётся пустым.
  Корневой receipt сохраняет исходные `sources` (40/64-hex revisions,
  artifacts, admission/license, per-source groups), mixed policy/config,
  `mixed_contract` с `bi_tri_rows_identical=true` и chain на оба профиля.
  Для mixed owner scope дополнительно содержит `policy_version`,
  `admission_receipt_sha256`, `source_ids` и `source_families`; decision для
  реального mixed — `owner-approved-clean-ru-pos-vo-mixed-g2`.

### Admission gates

- **Exact G2 receipt**: `process_receipt.json` читается bounded safe I/O,
  обязан быть каноническим JSON; проверяются `stage=G2`, `schema_version=1`,
  `mode`, точные SHA-256/размеры `train.jsonl` и `validation.jsonl`, все
  обязательные поля receipt и его SHA в отдельном owner scope. Validation
  только хешируется и никогда не парсится для counts.
- **Mode allowlist**: только реальные режимы
  `real-unpc-large-pilot`, `real-tatoeba-common-voice-diagnostic`,
  `real-tatoeba-pilot` (для каждого — свой обязательный набор источников).
  Неизвестный/пустой режим, synthetic G2 в real-режиме и real-режим в
  synthetic-integration отклоняются. Synthetic integration требует явного
  флага `--synthetic-integration` и маркируется
  `admission_kind="synthetic-integration"`, `real_admission=false`.
- **Source/config**: проверяются объявленные source entries (уникальные
  source/revision, суммы records и lexical tokens по train/validation,
  SHA-256 canonical `sources`) и `config` (seed/validation_percent/
  posting_limit/max_db_bytes/min_lang_tokens, caps, domain_caps/source_domains,
  domain_train_lexical_tokens, DEV exclusion hashes). Владелец отдельно
  пинит SHA-256 canonical `sources` и `config` в scope.
- **Отдельный owner scope RU POS/VO**: канонический JSON, внешне закреплённый
  `--owner-scope-sha256`, лежащий отдельно от G2-каталога; его SHA не может
  совпадать с SHA receipt/manifest/pilot admission/train/validation. Scope
  содержит `decision="owner-approved-clean-ru-pos-vo-post-g2"`,
  `admission_kind="real"`, точный `mode`, полную связку G2 hashes,
  `source_ids`, `sources_sha256`, `config_sha256`, pinned `pos_dependency`
  (`pymorphy3==2.0.6` MIT + `pymorphy3-dicts-ru==2.4.417150.4580142`
  OpenCorpora CC BY-SA 3.0, data manifest SHA-256
  `5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6`),
  `allowed_scope=["ru_pos_vo_train_only"]`, явный `denied_scope` (training,
  morphology export, distribution, production replacement, old VO reuse,
  validation counts и т.п.) и UTC-время решения. Любая старая/другая
  морфология или несовпадение pin отклоняется fail-closed.
- **Отказ от старых спорных VO**: старые production-бинарники/веса/словари и
  legacy morphology не читаются. Clean G3 base обязан иметь
  `vo_gate.enabled=false`, `vo_entries=0` и декодированный `vo_rows=[]`;
  проверка `verify_clean_base_profile` явно отказывает base с любым VO
  (протестировано подстановкой with-VO профиля как base).

### Профили и receipt-chain

Один запуск создаёт новый каталог:

```text
<output>/
  post_g2_receipt.json
  without_vo/   # неизменный clean G3 (VO=0)
  with_vo/      # тот же clean G3 bi/tri + новый RU VO
```

- `without_vo` собирается неизменным `ngrams.run(..., pilot=gate)` (VO
  отключён); его receipt и артефакты связаны с точным G2 receipt.
- `with_vo` использует те же чистые G3 функции ingest/vocab/raw counts,
  добавляет pinned RU VO через `vo_adapter.collect_compatible` (только train,
  только выбранный RU vocab, границы run/script/document), затем общий
  `g3.choose_binary`/`g3.pack_binary` с существующей формулой scoring и
  T9NG v2 VO CSR (глобальный 99.5% cap, u8 1..255). EN VO остаётся пустым;
  все VO rows проверяются как RU. Пять общих clean-артефактов
  (`ru_dict.txt.gz`, `en_dict.txt.gz`, `observed_forms.tsv`,
  `raw_bigrams.tsv`, `raw_trigrams.tsv`) побайтно совпадают с `without_vo`,
  не-VO counts сверяются; счётчики `with_vo` доказывают, что validation не
  участвовала (`observations=84`, `weighted_units=17640` на synthetic fixture
  при наличии сильных VO-пар в validation).
- Корневой `post_g2_receipt.json` содержит summary точного G2 receipt/scope,
  pinned dependency, `old_vo_policy`, `shared_clean_artifacts`, оба профиля с
  receipt SHA/размерами/артефактами/T9NG metadata, полный `outputs` map
  (все файлы профилей), `receipt_chain` (G2 receipt → owner scope →
  `without_vo` receipt → `with_vo` receipt) и SHA исходников. CLI печатает
  SHA-256 корневого receipt; повторный запуск на том же fixture даёт
  байт-идентичные receipts и артефакты.

## Команды после получения реального G2

Для mixed G2 (`mixed-approved-clean-corpus-v1`) команда та же — явный флаг
режима не нужен, режим проверяется по exact receipt. Для synthetic mixed
fixture нужен явный `--synthetic-integration` (никогда не real admission).

Точная команда одного запуска (после проверки G2 и подготовки отдельного
owner scope; пути приватные, вне Git):

```text
cd research/clean-corpus-native
python -B post_g2_vo.py run --g2 <PRIVATE_G2_DIR> --owner-scope <PRIVATE_OWNER_SCOPE_JSON> --owner-scope-sha256 <SCOPE_SHA256> --output <NEW_PRIVATE_OUTPUT_DIR>
```

Шаблон owner scope (заполнить фактические значения из exact G2 receipt и
утвердить отдельно; canonical JSON: sorted keys, compact separators, UTF-8,
LF; `--owner-scope-sha256` — SHA-256 его байтов):

```json
{
  "schema_version": 1,
  "decision": "owner-approved-clean-ru-pos-vo-post-g2",
  "admission_kind": "real",
  "mode": "real-unpc-large-pilot",
  "g2_receipt_sha256": "<sha256 process_receipt.json>",
  "g2_receipt_bytes": 0,
  "train_sha256": "<G2 train_sha256>",
  "train_bytes": 0,
  "validation_sha256": "<G2 validation_sha256>",
  "validation_bytes": 0,
  "manifest_sha256": "<G2 manifest_sha256>",
  "g2_scope_sha256": "<G2 scope_sha256>",
  "pilot_admission_sha256": "<G2 pilot_admission_sha256>",
  "intake_sha256": "<G2 intake_sha256>",
  "sources_sha256": "<sha256 canonical receipt.sources>",
  "config_sha256": "<sha256 canonical receipt.config>",
  "source_ids": ["<sorted source_id>"],
  "pos_dependency": {
    "id": "pinned-opencorpora-ru-pos-v1",
    "package": "pymorphy3-dicts-ru",
    "version": "2.4.417150.4580142",
    "data_license": "CC BY-SA 3.0",
    "data_manifest_sha256": "5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6",
    "code_package": "pymorphy3",
    "code_version": "2.0.6",
    "code_license": "MIT"
  },
  "allowed_scope": ["ru_pos_vo_train_only"],
  "denied_scope": ["distribution", "g4_training", "legacy_vo_reuse", "model_training", "morphology_export", "production_replacement", "validation_counts"],
  "approved_at_utc": "2026-12-24T00:00:00Z"
}
```

`<sha256 canonical ...>` считается по тем же байтам:
`json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"`.
Для чистого synthetic integration используется отдельный флаг
`--synthetic-integration` и `decision="synthetic-integration-only-not-real"`
(никогда не real). При другом имени реального режима/источника адаптер
откажет fail-closed до отдельного review.

### Команды DEV-оценки после получения реального кандидата

На одобренной машине с Node, только после сборки реального кандидата в
приватном каталоге (коммитить отчёт нельзя):

```text
cd research/clean-corpus-native
python -B post_g2_vo.py eval-dev --profile <PRIVATE_OUTPUT>/without_vo --output <NEW_PRIVATE_DEV_JSON_WITHOUT>
python -B post_g2_vo.py eval-dev --profile <PRIVATE_OUTPUT>/with_vo --output <NEW_PRIVATE_DEV_JSON_WITH>
```

`eval-dev` загружает только committed DEV-литералы через существующий
`tatoeba_dev.js`, проверяет совпадение штатного JS parser и independent
decoder, считает candidate-only Predict/KSR диагностику и явно помечает
`production_baseline_loaded=false`, `production_quality_claim=false`.
Это не полный production Predict/KSR и не сравнение с production baseline.

Для **mixed** owner scope (mode `mixed-approved-clean-corpus-v1`, policy
`t9-mixed-g2-v1`) используется отдельный набор полей вместо legacy
`pilot_admission_sha256`/`intake_sha256`:

```json
{
  "schema_version": 1,
  "decision": "owner-approved-clean-ru-pos-vo-mixed-g2",
  "admission_kind": "real",
  "mode": "mixed-approved-clean-corpus-v1",
  "policy_version": "t9-mixed-g2-v1",
  "g2_receipt_sha256": "<sha256 process_receipt.json>",
  "g2_receipt_bytes": 0,
  "train_sha256": "<G2 train_sha256>",
  "train_bytes": 0,
  "validation_sha256": "<G2 validation_sha256>",
  "validation_bytes": 0,
  "manifest_sha256": "<G2 manifest_sha256>",
  "g2_scope_sha256": "<G2 scope_sha256>",
  "admission_receipt_sha256": "<G2 admission_receipt_sha256>",
  "sources_sha256": "<sha256 canonical receipt.sources>",
  "config_sha256": "<sha256 canonical receipt.config>",
  "source_ids": ["<sorted source_id>"],
  "source_families": ["<sorted source_family>"],
  "pos_dependency": {
    "id": "pinned-opencorpora-ru-pos-v1",
    "package": "pymorphy3-dicts-ru",
    "version": "2.4.417150.4580142",
    "data_license": "CC BY-SA 3.0",
    "data_manifest_sha256": "5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6",
    "code_package": "pymorphy3",
    "code_version": "2.0.6",
    "code_license": "MIT"
  },
  "allowed_scope": ["ru_pos_vo_train_only"],
  "denied_scope": ["distribution", "g4_training", "legacy_vo_reuse", "model_training", "morphology_export", "production_replacement", "validation_counts"],
  "approved_at_utc": "2026-12-24T00:00:00Z"
}
```

`pos_dependency` и `source_ids`/`source_families` проверяются против exact
receipt/sources; `sources_sha256` пинит все оригинальные `sources` (включая
40/64-hex revisions, artifact/admission/license hashes и per-source family
counts). Для синтетического mixed fixture используется
`admission_kind="synthetic-integration"` и
`decision="synthetic-integration-only-not-real"` только с флагом
`--synthetic-integration`; такой результат никогда не получает
`real_admission=true`.

### Минимальный handoff локальному Доту

1. Не переименовывать mixed в UNPC и не пересобирать/не подменять старый
   receipt: передать ровно три файла G2 вне Git checkout
   (`train.jsonl`, `validation.jsonl`, `process_receipt.json`) с exact
   mixed-полями. В `sources` сохранить реальные 40-hex (OASST2
   `179dd21fc55192153d94adb0e0ce8f69e222bf75`) или 64-hex revision как есть,
   отдельные 64-hex `artifact_sha256`, `admission_receipt_sha256`,
   `license_evidence_sha256` и per-source train/validation records/groups.
2. Отдельно утвердить owner scope на exact receipt + pinned POS (шаблон выше),
   вычислить SHA-256 его канонических байтов и выполнить `python -B
   post_g2_vo.py run ...` с `--owner-scope` и `--owner-scope-sha256` в новый
   приватный output.
3. Передать/сохранить `post_g2_receipt.json` (корневой receipt с
   `mode=mixed-approved-clean-corpus-v1`, `policy_version=t9-mixed-g2-v1`,
   `real_admission=true`, `mixed_contract.bi_tri_rows_identical=true` и
   original `g2.sources`), его SHA-256 и пути `without_vo/` / `with_vo/`.
   Production/обучение/дистрибуция остаются запрещены.
4. После получения реального mixed G2 выполнить две команды `eval-dev` выше
   для `without_vo` и `with_vo` на одобренной машине с Node; отчёты хранить
   вне Git.

## Проверки (только synthetic, без тяжёлых замеров)

- `python -B research/clean-corpus-native/test_post_g2_vo.py -v` — 6 тестов:
  mixed-contract fixture с двумя источниками (`oasst2` 40-hex revision и
  `unpc` 64-hex), общей глобальной семьёй (per-source groups > global),
  shared bi/tri выборкой, byte-identical bi/tri, JS parser/decoder и replay;
  отрицательные подмены source/revision/artifact/family/groups/mode/receipt/
  scope/морфологии; legacy synthetic integration; real-shape admission без
  выдачи real-кандидата; `eval-dev` на фиктивных DEV-кейсах.
- Старый code map не изменён: `post_g2_vo.py` и `test_post_g2_vo.py` —
  новые файлы; существующие `intake.py`, `process.py`, `ngrams.py`,
  `vo_adapter.py`, `run_native.py`, `tatoeba_pilot.py`, `large_pilot.py`,
  `unpc_opus.py` и т.п. не редактировались. Реальный UNPC/G2, обучение,
  distribution и production replacement остаются открытыми.
