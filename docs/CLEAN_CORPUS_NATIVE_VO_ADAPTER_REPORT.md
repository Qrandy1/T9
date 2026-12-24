# T9 — clean G3 RU Verb → Object adapter (synthetic-only, 24.12.2026)

Ветка `feature/deepseek-clean-vo-bridge` от `8c1467c`
(`docs(clean-corpus): UNPC exact source candidate, evidence and controlled scale runbook`).
Изменения только в research-слое G3; production runtime, `scripts/build_ngrams.py`,
`data/ngrams.bin.gz`, старые словари/веса и UNPC-файлы не изменялись и не
использовались. Реальные UNPC записи не обрабатывались.

## Что реализовано

- Отдельный train-only адаптер `research/clean-corpus-native/vo_adapter.py`
  для RU `Verb → Object` skip-пар с существующей формулой T9NG v2 из
  `scripts/build_ngrams.py` (код только как reference, без импорта builder-а).
- Закреплённая POS-база: `pymorphy3==2.0.6` (код MIT) +
  `pymorphy3-dicts-ru==2.4.417150.4580142` (данные OpenCorpora,
  **CC BY-SA 3.0**). Перед использованием проверяются точные версии
  дистрибутивов, `__version__` пакета, все 11 файлов словаря по размеру и
  SHA-256, путь загруженного `MorphAnalyzer` словаря и его метаданные
  (`opencorpora.org`, `source_revision=417150`, `corpus_revision=4580142`).
  Манифест данных SHA-256:
  `5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6`.
  Любое несовпадение — fail-closed `AdapterError`, без публикации выхода.
- `ngrams.py --vo-adapter pinned-opencorpora` подключает адаптер только к
  synthetic G2 (`pilot is None`, `mode=="synthetic"`); pilot/real scope
  отклоняется. Без флага поведение прежнее: `vo_gate` заблокирован, VO=0.
- Русская морфология/политика повторяют `RuPosCache` и RU-списки формулы:
  VERB/INFN, stop-verbs, NOUN без имён/топонимов/stop-objects, skip-модификаторы,
  banned prev/next. EN VO остаётся заблокированным: чистой одобренной EN
  POS-базы нет, эвристики/закрытые наборы не используются.
- Границы сохранены: второй проверенный по SHA/размеру проход только по
  `train.jsonl` (validation не парсится), обработка по строкам/документам,
  только внутри одного `token_runs`, с разрывом на смене скрипта, пунктуации,
  пропуске/недопустимом токене и границе документа; строки вне выбранного
  словаря обрывают пару как в production-формуле.
- Счёт и packing детерминированы: дистанции 0..3 дают точные целые единицы
  веса `1/420` (189/336/280/240), SQLite-таблицы `vo_dist` → `vo` →
  `vo_verb_tot`/`vo_obj_tot`; выбор по min-count, PMI ≥ 1.35,
  `c**0.55 * max(0.5, pmi - 0.8)`, лимитам и лексическим tie-break; глобальный
  99.5-й перцентиль силы по обоим языкам при >200 рёбрах и u8 1..255 как в
  `build_binary_payload`. T9NG v2 VO CSR декодируется independent decoder-ом и
  штатным `engine.js::parseCorpusNgramsBuffer` /
  `forEachCorpusVerbObject`.
- Receipt (`ngram_receipt.json`) фиксирует `vo_gate` (статус, scope, RU/EN
  counts, selected keys/entries, pinned dependency, manifest SHA, loaded
  dictionary metadata, formula/packing policy), `counts.vo`, SHA адаптера в
  `producer`; повторный запуск на том же fixture даёт байт-идентичные
  `ngram_receipt.json` и артефакты.
- `run_native.py` и `tatoeba_pilot.py` включают `vo_adapter.py` в code digests
  для целостности цепочки.

## Проверки

Только synthetic fixtures, без тяжёлых замеров/GPU и без реальных корпусов:

```text
python -B research/clean-corpus-native/test_vo_adapter.py -v   # 10 pass
python -B research/clean-corpus-native/test_ngrams.py -v       # 5 pass
python -B research/clean-corpus-native/test_runner.py -v       # 3 pass
```

`test_vo_adapter.py` покрывает: pins/лицензии/метаданные словаря; классификатор
против политики production; точные counts и веса дистанций; границы
документа/run/скрипта/пунктуации/словаря; stop-verb/stop-object/banned/Name
негативы; синтез положительного VO и byte-identical replay; independent
decoder + Node JS parser и `forEachCorpusVerbObject`; совпадение VO scoring с
pure production-функцией; побайтовый parity packing/quantization с production
(включая >200 рёбер и 99.5% cap); отказ при несовпадении версий/данных;
отказ pilot/real scope; сохранение disabled-режима VO=0; отказ кросс-язычных
VO rows и порчи веса.

`test_ngrams.py` (включая pure production score/pack parity и JS parser) и
`test_runner.py` (синтетический G1→G2→G3 replay) проходят без изменений
контракта. Адаптер хранит промежуточные counts на диске и обрабатывает строки
потоково; в RAM только выбранный словарь (cap 450k/120k), bounded batch,
кеш классификатора и выбранные CSR-строки — без загрузки всего корпуса/рёбер.

## Точная команда после G2

После проверенного synthetic G2-выхода (в окружении с точно закреплёнными
`pymorphy3==2.0.6` и `pymorphy3-dicts-ru==2.4.417150.4580142`):

```text
python -B research/clean-corpus-native/ngrams.py --input <verified-G2-output> --output <new-G3-output> --vo-adapter pinned-opencorpora
```

Для реального UNPC G2 эта команда намеренно не допускается до отдельного
решения по scope: G3 принимает только synthetic receipt, а adapter отвергает
pilot/real режим. Старый VO-контракт без флага остаётся VO=0. EN VO,
реальные UNPC данные, G4/обучение, morphology-релиз и production replacement
остаются открытыми.
