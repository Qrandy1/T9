# Передача mixed G2 · только приватные метаданные

[Граф и полные ревизии](graph.json) · [константы контрактов](pins.json). Стандартная библиотека Python 3.12+, проверено на 3.14.3. Запускать из корня этой ветки. Сборщик не запускает код производителей. Ни один статус не разрешает публикацию или замену ресурсов.

## Выбор сценария

Сценарий задаётся ключом CLI. Значение mode внутри обоих receipts одинаково. Вход META — отдельный закрытый каталог дополнительных JSON, допускается пустой. OUT — новый каталог вне Git. Использовать абсолютные физические пути без ссылок. Сборщик читает только перечисленные JSON. Не копировать в META корпус, sidecar атрибуции, логи, модели или checkpoints.

### Резерв conversation_only_reserve_no_unpc

1. Для [реального резерва 9d3faae](https://github.com/Qrandy1/T9/blob/9d3faae6a375ee487de2b5c81d8d3f277d004b0c/docs/CLEAN_CORPUS_CONVERSATION_RESERVE.md) один раз создать пакет из приватного ZIP куратора. Проверяются 12 JSON, включая четыре пары source admission/license. Хэши двух split берутся из привязанного strict receipt. Текст split и хэш всего входного архива не читаются и не проверяются.

```sh
python3 -B research/pilot-handoff/handoff.py "$META" "$OUT" --reserve-zip "$RESERVE_ZIP"
(cd "$OUT" && sha256sum -c SHA256SUMS)
```

2. Передать по защищённому каналу только семь файлов OUT, можно одним ZIP. Отдельно сверить SHA-256 переданного ZIP. Внутри summary, граф выбранного сценария, два точных receipts (strict и admission), два черновика (dictionary и vo) и SHA256SUMS. Исходное решение владельца в пакет не копируется. В первой сводке matches_curator_diagnostic_only означает совпадение исходного диагностического решения с опубликованным pin.
3. После распаковки проверить SHA256SUMS. Для следующего шага указать PACKET на распакованный каталог. Добавить фактический bridge_receipt.json как META/bridge.json и при наличии другие receipts. Использовать исходный пакет без правок и новый OUT на каждый запуск.

```sh
python3 -B research/pilot-handoff/handoff.py "$META" "$OUT" --reserve-packet "$PACKET"
```

Повторный запуск берёт из PACKET только strict-receipt.json и admission-receipt.json. Сверяются опубликованный SHA strict и связанный им admission SHA. Статус curator_reference_only означает ссылку на ранее записанное решение. Разрешения из пакета не импортируются. Для новой версии данных нужен отдельный проверенный pin. Не подавать чужой completion, native G2, G3, старые scopes или входы UNPC. В strict указаны четыре семейства и 1 млн RU + 1 млн EN train. OASST2 сохраняет 40-hex revision, SHA артефактов хранятся отдельно.

### Основной mixed_unpc_conversation

Используется Dot3 [0f9fce5](https://github.com/Qrandy1/T9/commit/0f9fce55f4ad257ce85a4964cf9e742ed9a9c6f6), пять семейств, cap 5 млн на язык. Прежнее преобразование OASST2 в хэш не принимается. При готовом запуске указать RUN на корень Dot3. До запуска можно убрать --dot3 и передать только manifest и reviewed_code.

```sh
python3 -B research/pilot-handoff/handoff.py "$META" "$OUT" --dot3 "$RUN"
(cd "$OUT" && sha256sum -c SHA256SUMS)
```

Передать только OUT. Проверить хэши receipts по независимым данным оператора. Опции --dot3, --reserve-zip и --reserve-packet взаимоисключающие.

## Соответствие имён

| Файлы META | Что копировать |
|---|---|
| manifest.json, reviewed_code.json | Канонический mixed manifest и точный объект code_map() из уже проверенной ревизии Dot3. После запуска карту можно взять из completion автоматически. Предшествующие UNPC approvals, evidence, OASST replay и временной порядок проверяет Dot3. |
| completion.json, native_g2.json, g3.json | Вместо --dot3 допускаются копии large_pilot_receipt.json, g2/process_receipt.json, g3/ngram_receipt.json |
| g2.json, admission.json | Также вместо --dot3 копии mixed_g2_output/process_receipt.json и mixed_admission_evidence/admission_receipt.json |
| dictionary.json, morphology.json | dictionary_receipt.json из 01d0874, morphology_receipt.json из 7ec4994 |
| vo.json | post_g2_receipt.json из 12e3631, оба профиля. Не подставлять один из них за native G3. |
| bridge.json, training.json | bridge_receipt.json и training_receipt.json из f1097f5. Поддерживается только mixed_pilot_balanced_gtx1650_fp32 с SHA из pins.json. |
| launcher.json | final_manifest.json из d05a661 после реального экспорта. Сверяются bridge, config, checkpoint identity, training receipt, authorization pin, модель и статус parity. В сводку не попадают пути и логи. |
| native_dictionary.json, modern_counts.json | Только основной сценарий, 9195bc0. Словарь на native G2 и RESEARCH_ONLY_NO_GO_MODERN_COUNTS. Не подставлять словарь на strict receipt в цепочку native. |
| weights.json | Отдельное свидетельство actual-model-export-v1 по 4dde88e. Ожидается привязка G2 к mixed, G3 к native и vocab к bridge. Это будущий контракт. Проверять применимость вручную. |
| starters.json, modern.json, slang.json, stage.json | verified-starter-v1, verified-lexical-json-v1 для каждого словаря и STAGE.json. Принимаются как наблюдаемые хэши, не как допуск. |

Лимит 4 MiB на JSON. Не добавлять ничего в каталоги производителей. Файлы --dot3 и их псевдонимы нельзя подавать одновременно. В резерве не передавать повторно manifest, G2 и admission. Отдельные receipts без родителя могут быть только записаны в индекс. Проверять missing, unlinked, stage_unmatched и blocked. При ошибке формата или конфликте pin сверить исходный документ и версию, не переписывать доказательства.

## Решения и границы проверки

Каноническая запись — UTF-8 без BOM, ключи сортируются, компактные разделители, один LF в конце (функция canonical). Все поля решения в черновике равны null. При подтверждении использовать точные значения соответствующего контракта. Для mix, vo и training дополнительно требуется фактическое approved_at_utc в формате YYYY-MM-DDTHH:MM:SSZ. Не добавлять поля времени в словарь и морфологию.

| action | Поля положительного решения только после подтверждения |
|---|---|
| mix | decision = owner-approved-exact-private-mixed-pre-split-diagnostic |
| dictionary | dictionary_training_diagnostic_allowed = true |
| morphology | morphology_diagnostic_allowed = true |
| vo | decision = owner-approved-clean-ru-pos-vo-mixed-g2 |
| training | decision = owner-approved-clean-neural-v2-training и model_training_allowed = true |

В actions значение matches_external_pin означает совпадение полей и внешнего SHA только этого scope. Проверку полномочий, файлов и разрешённой цели выполняют оператор и штатный валидатор. unverified_no_external_pin оставляет документ неподтверждённым. await_owner обозначает черновик. missing_inputs требует входов из required_evidence. missing_existing_scope требует найти оригинал по recorded_scope_pins. Не переоформлять прошлое решение задним числом.

Для проверки уже оформленного решения положить оригинал в META под именем `<action>.scope.json`, добавить независимый `--pin dictionary="$DICT_SCOPE_SHA"` или аналогичный параметр по одному на действие. Не выводить доверенный pin из проверяемой копии. Строка mix применима только к основному сценарию.

**Bridge и обучение.** Если локальная техническая подготовка уже входит в явно подтверждённую цель, повторное разрешение на упаковку не запрашивается. Сборщик не запускает bridge, не расширяет scope и не отменяет прямые ограничения исходной цели. Черновик training появляется только после сверки конкретного bridge с G2, источниками, словарём и FP32 config. Для обучения нужно отдельное решение владельца. expected_checkpoint_identity вычисляется по Savant. Файловые хэши берутся из launcher или export receipt. Никакие файлы модели не читаются.

**Последующая сборка.** В 9195bc0 поддержаны train-only-dictionary-v1 и verified-starter-v1 с mixed native G2/G3. В исходном 4dde88e этих расширений нет. Для T9RM 7ec4994 остаётся несовместимость с curator-morphology-v1. Нужны проверка всех девяти ресурсов и отдельный actual-model-export-v1 с G3 evidence для staging. В резерве нет native G3. Оба профиля VO сохраняются раздельно, автоматической подстановки нет. Статус private stage остаётся NO-GO.

Проверки без данных — `python3 -B research/pilot-handoff/test_handoff.py`.
