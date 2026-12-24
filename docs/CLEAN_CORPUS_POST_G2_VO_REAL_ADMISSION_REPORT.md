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

## Проверки (только synthetic, без тяжёлых замеров)

- `python -B research/clean-corpus-native/test_post_g2_vo.py -v` — 4 теста:
  synthetic integration с обоими профилями, JS parser/decoder и replay;
  отказы (synthetic-as-real, unknown mode, scope pin/separate, train/validation
  tamper, noncanonical receipt, old morphology, source/config, old VO refusal);
  проверка real-shape admission на временном unit fixture без выдачи
  real-кандидата; `eval-dev` на фиктивных DEV-кейсах.
- Старый code map не изменён: `post_g2_vo.py` и `test_post_g2_vo.py` —
  новые файлы; существующие `intake.py`, `process.py`, `ngrams.py`,
  `vo_adapter.py`, `run_native.py`, `tatoeba_pilot.py`, `large_pilot.py`,
  `unpc_opus.py` и т.п. не редактировались. Реальный UNPC/G2, обучение,
  distribution и production replacement остаются открытыми.
