# Передача mixed G2 · только приватные метаданные

[Граф и полные ревизии](graph.json) · [константы контрактов](pins.json). Стандартная библиотека Python 3.12+, проверено на 3.14.3. Запускать из корня этой ветки. Сборщик не запускает код производителей. Ни один статус не разрешает публикацию или замену ресурсов.

## Один пакет за четыре шага

1. Куратор готовит отдельный закрытый каталог META вне Git. В нём только нужные JSON из таблицы ниже, переименованные без изменения байтов. Допускается пустой каталог. Для готового запуска Dot3 указать абсолютный путь RUN к его корню. Ключ `--dot3` читает ровно пять JSON из фиксированных мест, без поиска. До появления запуска убрать этот ключ вместе с путём.
2. Создать пакет в новом каталоге OUT вне Git. Использовать физические абсолютные пути без ссылок. Не класть в META тексты, sidecar атрибуции, логи, ключи, checkpoints или веса.

```sh
python3 -B research/pilot-handoff/handoff.py "$META" "$OUT" --dot3 "$RUN"
(cd "$OUT" && sha256sum -c SHA256SUMS)
```

3. Сверить summary.json с независимо полученными SHA исходных receipts. Передать **только OUT** по закрытому каналу куратору и назначенным исполнителям. Внутри сводка, граф, доступные черновики и SHA256SUMS. Отдельно подтвердить SHA256SUMS по доверенному каналу. Исполнители проверяют суммы в каталоге пакета. Исходные receipts и разрешения остаются у оператора, доступ к ним организуется отдельно.
4. Владелец рассматривает каждый scope отдельно. Оператор после реального положительного решения оформляет отдельный документ вне OUT и отдельно фиксирует его SHA. Для повторной сверки положить копию в META под именем `<action>.scope.json`, запустить с **новым** OUT и отдельным `--pin dictionary="$DICT_SCOPE_SHA"` для словаря, аналогично для других действий. Не вычислять доверенный pin из проверяемой копии. При отказе ничего не активировать.

## Соответствие имён

| Файлы META | Что копировать |
|---|---|
| manifest.json, reviewed_code.json | Канонический mixed manifest и точный объект code_map() из уже проверенной ревизии Dot3. После запуска карту можно взять из completion автоматически. Предшествующие UNPC approvals, evidence, OASST replay и временной порядок проверяет Dot3. |
| completion.json, native_g2.json, g3.json | Вместо --dot3 допускаются копии large_pilot_receipt.json, g2/process_receipt.json, g3/ngram_receipt.json |
| g2.json, admission.json | Также вместо --dot3 копии mixed_g2_output/process_receipt.json и mixed_admission_evidence/admission_receipt.json |
| dictionary.json, morphology.json | dictionary_receipt.json из 01d0874, morphology_receipt.json из 7ec4994 |
| vo.json | post_g2_receipt.json из 12e3631, оба профиля. Не подставлять один из них за native G3. |
| bridge.json, training.json | bridge_receipt.json и training_receipt.json из f1097f5. Поддерживается только mixed_pilot_balanced_gtx1650_fp32 с SHA из pins.json. |
| weights.json | Отдельное свидетельство actual-model-export-v1 по 4dde88e. Ожидается привязка G2 к mixed, G3 к native и vocab к bridge. Это будущий контракт. Проверять применимость вручную. |
| starters.json, modern.json, slang.json, stage.json | verified-starter-v1, verified-lexical-json-v1 для каждого словаря и STAGE.json. Принимаются как наблюдаемые хэши, не как допуск. |

Лимит 4 MiB на JSON. Не добавлять ничего в каталоги производителей. Файлы --dot3 и их псевдонимы нельзя подавать одновременно. Отдельные receipts без родителя могут быть только записаны в индекс. Проверять missing, unlinked, stage_unmatched и blocked. При ошибке формата или конфликте pin сверить исходный документ и версию, не переписывать доказательства.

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

**Границы.** Mixed scope запрещает G4 и морфологию. До соответствующих операций нужны отдельные основания, включая отдельный допуск к bridge до его создания. Training scope привязан к уже существующему bridge. expected_checkpoint_identity вычисляется по формуле Savant. Хэш самого checkpoint возможен только из отдельного export receipt. Никакие файлы модели не читаются.

В 4dde88e обёртка starters не принимает mixed. Форматы curator-dictionary-v1 и curator-morphology-v1 отличаются от новых receipts. Не переименовывать типы для обхода. До Firefox stage нужны проверенные адаптеры, выбор T9NG, полный план девяти ресурсов и отдельная проверка исходных байтов. Статус private stage остаётся NO-GO.

Проверки без данных — `python3 -B research/pilot-handoff/test_handoff.py`.
