# Машинный контракт G2 → G4 для смешанного чистого корпуса

**Кому:** локальный Дот (G2), владелец данных.
**Что это:** контракт на будущий выход G2 для смешанного корпуса из отдельно допущенных источников: Tatoeba CC0, Tatoeba attributed originals, Common Voice RU, OASST2, UNPC.
**Чего здесь нет:** это не разрешение на скачивание/использование этих источников. Код G4 не скачивает их и не считает автоматически разрешёнными; перечень семейств — только классификация. Никакой код Дота в этой ветке не изменялся.

## 1. Каталог G2

G2 передаёт ровно три файла в каталоге вне Git checkout:

```text
train.jsonl
validation.jsonl
process_receipt.json
```

- `process_receipt.json` — canonical compact JSON UTF-8 (ключи sort_keys, `ensure_ascii=False`, разделители `,` и `:`), один завершающий `\n`.
- `train.jsonl` и `validation.jsonl` — по одному canonical JSON-объекту на строку, каждая строка завершается `\n`, UTF-8 без BOM, без пустых строк.
- Никаких `vocab.json`, `corpus_packed.npz`, `last_ckpt.pt`, `cache_manifest.json`, старых train/validation из другой версии или файлов `release_test` в каталоге быть не должно.

## 2. Режим и top-level receipt (новый смешанный контракт)

Новый режим **не** является переименованием существующего `real-unpc-large-pilot`. Используется отдельная строка:

```text
mode = "mixed-approved-clean-corpus-v1"
```

`process_receipt.json` должен иметь **ровно** эти 15 полей (ни больше, ни меньше):

```json
{
  "schema_version": 1,
  "stage": "G2",
  "mode": "mixed-approved-clean-corpus-v1",
  "manifest_sha256": "<64 lowercase hex, не нули>",
  "scope_sha256": "<64 lowercase hex, не нули>",
  "admission_receipt_sha256": "<64 lowercase hex, не нули>",
  "train_sha256": "<sha256 точных байтов train.jsonl>",
  "validation_sha256": "<sha256 точных байтов validation.jsonl>",
  "train_bytes": 0,
  "validation_bytes": 0,
  "counts": {
    "train": {
      "records": 0,
      "groups": 0,
      "lexical_tokens": {"ru": 0, "en": 0, "total": 0}
    },
    "validation": {
      "records": 0,
      "groups": 0,
      "lexical_tokens": {"ru": 0, "en": 0, "total": 0}
    }
  },
  "sources": [],
  "config": {
    "train_cap_per_language": {"ru": null, "en": null},
    "validation_percent": 25,
    "seed": 0
  },
  "policy": {
    "version": "t9-mixed-g2-v1",
    "boundary": "token_runs_preserve_gap",
    "normalization": "NFC_lowercase_fold_yo",
    "real_product_decontamination": false
  },
  "dedup_work": {}
}
```

Требования к полям:
- `schema_version == 1`, `stage == "G2"`.
- `manifest_sha256`, `scope_sha256`, `admission_receipt_sha256` — SHA-256 соответствующих внешних документов G2 (не нули). Они входят в owner authorization и identity.
- `train_sha256`/`validation_sha256` и `train_bytes`/`validation_bytes` должны точно совпадать с фактическими байтами файлов. G4 пересчитывает их до и после чтения и отказывает при любом расхождении.
- `counts.train` и `counts.validation` — точные суммы по строкам соответствующего файла: число записей, число уникальных `family_id` и число лексических токенов RU/EN (по письменности токена, как в `process.py`).
- `config.train_cap_per_language` — `{"ru": positive int | null, "en": positive int | null}`; если задан, фактические train-токены языка не должны превышать cap. `validation_percent` — целое `1..99`, `seed` — целое `>= 0`.
- `policy` — ровно 4 поля с указанными значениями; `real_product_decontamination` должно быть `false`.
- `dedup_work` — JSON-объект с диагностикой дедупликации (содержимое не задаёт права).

### 2.1. Список `sources`

`len(sources) >= 2`, каждый элемент — ровно эти 8 полей:

```json
{
  "source_id": "<id источника>",
  "revision": "<64 lowercase hex, точная ревизия источника>",
  "source_family": "unpc",
  "admission_receipt_sha256": "<sha256 отдельного admission receipt источника>",
  "license_evidence_sha256": "<sha256 license evidence источника>",
  "artifact_sha256": ["<sha256 допущенного artifact того же источника>"],
  "train": {
    "records": 0,
    "groups": 0,
    "lexical_tokens": {"ru": 0, "en": 0, "total": 0}
  },
  "validation": {
    "records": 0,
    "groups": 0,
    "lexical_tokens": {"ru": 0, "en": 0, "total": 0}
  }
}
```

- `source_family` берётся только из таксономии:
  `tatoeba_cc0`, `tatoeba_attributed_originals`, `common_voice_ru`, `oasst2`, `unpc`.
  Наличие строки в таксономии **не означает разрешение**; каждый источник должен иметь собственный `admission_receipt_sha256` и `license_evidence_sha256`, а итоговое обучение дополнительно требует owner authorization.
- `(source_id, revision)` должны быть уникальны. В `sources` должно быть минимум два разных `source_family`, иначе режим не считается смешанным и G4 отказывает.
- `artifact_sha256` — непустой уникальный список SHA-256 артефактов источника; `source_sha256` любого документа этого источника обязан входить в этот список.
- Суммы `train`/`validation` по всем sources обязаны совпадать с `counts`.
- Фактическое соотношение источников G4 не задаёт и не переписывает: оно берётся из G2 и фиксируется в `bridge_receipt.json` (`sources` с семействами, admission/license/artifact hashes и train/validation counts). Квот по источникам G4 не вводит.

## 3. Формат строк `train.jsonl` / `validation.jsonl`

Каждая строка — ровно эти 10 полей:

```json
{
  "source_id": "<из sources>",
  "revision": "<из sources>",
  "doc_id": "<стабильный id документа>",
  "declared_family_id": "<объявленное семейство>",
  "family_id": "<компонента family после dedup>",
  "lang": "ru",
  "source_sha256": "<должен быть в artifact_sha256 источника>",
  "tokens": ["<нормализованные ru/en токены>"],
  "token_runs": [["<непрерывный лексический run>", "..."]],
  "split": "train"
}
```

- `split` строго совпадает с файлом (`train` или `validation`).
- `lang` — `ru` или `en`.
- Токены: `[а-я]+(?:-[а-я]+)*` или `[a-z]+(?:[-'][a-z]+)*`, длина `1..28`, уже NFC/lowercase/ё→е (как после `process.normalize`).
- `token_runs` — непустой список непустых списков; развёртка обязана точно совпасть с `tokens`. Границы run сохраняются: G4 вставляет `<bos>` перед каждым run.
- `doc_id`, `declared_family_id`, `family_id` удовлетворяют `[A-Za-z0-9][A-Za-z0-9._:-]{0,255}`.
- `train` и `validation` должны быть разделены по `family_id`, `declared_family_id`, `(source_id, doc_id)` и хэшу точной последовательности токенов.
- G4 не допускает совпадений 5-грамм и точных коротких примеров с DEV/holdout. Закрытый `RELEASE_TEST` не читается.
- Валидация используется только для оценки/аудита и **никогда** для построения vocab или частот; vocab и частоты строятся только по выбранным train-документам.

## 4. Что G4 делает с принятым G2

Команда:

```bash
python -B research/training/g2_to_v2_adapter.py \
  --g2-dir <private>/mixed_g2_output \
  --output <private>/g4_mixed \
  --config research/training/configs/mixed_pilot_balanced.json
```

- Проверяет receipt/файлы/строки/источники/DEV-деконтаминацию.
- Строит vocab только по train (сначала RU ID, затем EN ID; `special_count=5`), с ограничениями caps профиля (`38000` RU / `21995` EN).
- Для профилей с `train_selection_policy="deterministic_whole_family"` при превышении лимита языков отбирает целые `family_id` в порядке SHA-256(`"t9-g4-train-select-v1\0<seed>\0<family>"`), без квот по источникам. Отброшенные семейства не переносятся в validation. В receipt пишется `train.selection` (`source_quotas_applied: false`).
- Пишет вне Git: `vocab.json`, `train.npz`, `validation.npz`, `bridge_receipt.json`.

## 5. Обязательные проверки G2 перед передачей

1. `python -B research/clean-corpus-native/...` (ваш G2 run) завершён и выдал точный G2-каталог.
2. Каждый источник имеет отдельный admission receipt/license evidence и точную ревизию; все документы ссылаются на admitted artifact.
3. Никаких `release_test`, старых кэшей, старых train/validation и старых весов в каталоге нет.
4. Для фактического обучения G4 дополнительно потребуется owner authorization JSON с внешне закреплённым SHA-256, привязанная к точному bridge receipt/config/G2 receipt/sources и разрешающая только `model_training` (production replacement и distribution должны быть `false`).

## 6. Что проверяет G4 при отказе

- неизвестный `mode`, несовпадение `policy.version`, неверный `stage`/`schema_version`;
- несовпадение SHA-256/размера/числа строк/счётчиков/языковых объёмов;
- неизвестный `source_id`/`revision`, `source_family` вне таксономии, `source_sha256` не из `artifact_sha256`;
- `< 2` источников или `< 2` разных семейств;
- пересечения train/validation по family/declared family/doc/exact tokens;
- 5-граммовые или точные короткие пересечения с DEV/holdout;
- переданный approval, не совпадающий с exact bridge receipt/config/G2/sources, с неверным SHA, scope escalation или разрешением production replacement/distribution;
- любой путь внутри Git checkout или alias-путь.
