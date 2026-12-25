# Firefox 1.0.0 · резерв G2 e50fa3bb

**NO-GO для выпуска.** Семь подтверждённых замен, отдельно проверенный экспорт Neural V2, slang ожидается. Нет финального stage, разрешения на распространение или оценки качества всей девятки. [Чек-лист владельца](OWNER_CHECKLIST.md) · [LICENSE](LICENSE.template) · [NOTICE](NOTICE.template) · [Права и атрибуция](NOTICE_TEMPLATE.md) · [README для AMO](../AMO_FIREFOX_SOURCE_BUILD.md).

## Граница данных

[Куратор, 32f00ce](https://github.com/Qrandy1/T9/blob/32f00ce273c8fee2862e0b3900f280d88903652c/docs/FIREFOX_RESERVE_ACTUAL_CREDITS.md) · [Состав резерва](https://github.com/Qrandy1/T9/blob/32f00ce273c8fee2862e0b3900f280d88903652c/docs/CLEAN_CORPUS_CONVERSATION_RESERVE.md) · [Первые шесть](../../research/firefox-real-g2-staging/aggregate-stage-summary.json) · [Семь, 3409650](../../research/firefox-eight-resource-staging/aggregate-seven-preflight.json). Все хэши ниже SHA-256. Здесь приведены опубликованные агрегаты. Исходные файлы, закрытые квитанции и данные авторов остаются у владельца.

| Объект | SHA-256 |
|---|---|
| G2 process receipt, mixed contract | `e50fa3bbb535d1b606f58a34571f9d07a60b8f3f2d439afd7f8c096cfd6ab05a` |
| Admission | `09835f8a8bbe64980c6d55b3e46d02e4802d051969e3b2c91a157330018bc50c` |
| Train, 147972160 B, 255860 записей, 252106 семейств | `506e555ef671ef33436aa68cb8a9bf33ffb13f7d523b45dd036835c1ff19a042` |
| Validation, 69350184 B, до исключений G4 | `df19c43c1569820026397d6f238683effc3d32e00c0461bd825bc708b6d84b8b` |
| Preflight семи, INCOMPLETE_SEVEN_RESOURCE_NO_GO | `40f0ec3e6e58738175e49cea9e7ade25da99ed1fb3603abfc9fd376a5c62b46e` |
| Закрытый комплект семи, 2910147 B, 53 файла | `54818958ca8ff5cd5ef9f47d08a98cba68075cd370efee2391ec743d484660e7` |

У семи записей `stagePerformed:false`, `legalReleaseAuthority:NONE`. [Preflight](../FIREFOX_EIGHT_RESOURCE_STAGING.md) привязан к `eba64ce`, не использовать его хэш вместо хэша нового манифеста. Исторические поля об отсутствии принятой модели в этом отчёте предшествуют исправлению из 32f00ce.

| Вход по ключу NOTICE | RU train, токены | EN train, токены | Заявленные условия |
|---|---:|---:|---|
| A · Tatoeba, оригиналы с атрибуцией | 674213 | 617116 | CC BY 2.0 FR |
| B · Tatoeba, отдельная выборка CC0 | 93228 | 262856 | CC0 1.0 |
| C · Mozilla Common Voice, русский текст | 210977 | 0 | CC0 1.0 |
| D · OpenAssistant / LAION, OASST2 | 21582 | 120028 | Apache-2.0 |
| Всего | 1000000 | 1000000 | |

A–D описывают входной train. Показатели не определяют вклад конкретного автора в выходной файл. Для частот, modern, starter и T9NG используются только train-данные. Для G4 validation используется отдельно при оценке и выборе. Другой mixed G2, включая UNPC, требует новой сверки. У этого набора нет основания добавлять UNPC, FrequencyWords, OpenSubtitles, старые словари danakt/dwyl, Navec или старые веса в credits. При обнаружении зависимости остановить перенос и проверить её отдельно.

## Сверка файлов перед freeze

Размер и SHA относятся к файлу в пакете, для gzip до распаковки. Номера строк совпадают с группами квитанций ниже. Результаты с другим SHA требуют повторной проверки происхождения.

| № | Путь | Байт | SHA-256 | Основание |
|---|---|---:|---|---|
| 1 | `data/ru_dict.txt.gz` | 1927069 | `0bd9c2ff63b16b2b74dc46e467feb442fa31206760c84a0b08d974cee2c4ac2d` | F + A–D RU |
| 2 | `data/en_dict.txt.gz` | 354633 | `c35cfd92b2c3eb0c826227847074648a5dddb2cc92e9bc35a1ac598ab2eb185e` | E + A, B, D EN |
| 3 | `data/ru_morph.bin.gz` | 238321 | `bc412188a960ae9e246f375bc2d757d6eab1d40f9f443da6e05bc150890c948b` | 1 + F |
| 4 | `data/bigrams.json` | 152059 | `e9838c48d911fd1073f1b5e7e8fed3b76dc9e03c4b420393ba4820eb47b0a709` | A–D |
| 5 | `data/starter_trigrams.json` | 35019 | `231e763769df748fa1d31887ba1b4b9c27a3755b75595929780944b2ae512444` | A–D |
| 6 | `data/modern_dict.json` | 11883 | `03091691410fd28517c4bd20af3938ab04269dbdd4fbdbca3fe6bc8d721d2699` | A–D, исключение по 1–2 |
| 7 | `data/ngrams.bin.gz` | 136958 | `3f3a800467aea876d72d35f002c5d8d8c217c896b013e44595c75d172f09f160` | A–D + F, with_vo |
| 8 | `data/neural_lm.bin.gz` | 8705212 | `349f4002a4ce3cfbb279fd4a9ce16e1462078c6b2f575ca7f29e94fc3c1bcf71` | A–D, G4 v4, отдельно |
| 9 | `data/slang_dict.json` | — | **WAIT** | Нет принятого результата |

### Квитанции 1–7

По [контракту stage](../../scripts/stage_firefox_resources.py) каждый файл получает свой тип и ссылку на подлинную квитанцию. Для собственно девятки проверить также все указанные в контракте дополнительные файлы, их размеры и SHA.

| № | receiptType и содержимое | SHA-256 квитанции |
|---|---|---|
| 1–2 | `train-only-dictionary-v1`, общая для пары, g2 + scope | `dee70aac69683d4cbf148b9754ab34093f160d65fc37baf2bbebbdd0f9f8638b` |
| 3 | `train-only-morphology-v1`, словарь 1 + scope | `f9319c914d372aba185b27b063eb2724b919aa4dcfab7b8aef01fdcb02e8fef9` |
| 4–5 | `verified-starter-v1`, общая lineage.json, g2 + review + admission, g3Required false | `5d283ce5e8e16459a5b2df1df7e146d1665dcb141e09becfde30d791a17d6aff` |
| 4–5 | Вложенная квитанция сборщика | `b8d865fa6f94c8a647a5256a2833511a3c65deaea4d3aa5733c5b19b0b79f75f` |
| 6 | `verified-lexical-json-v1` до добавления slang, g2 + modernCompiler + modernScope | `63d769e5f2fb0f00b36e06ab91e0343459e4e50c0f1b763c36b5e7830d023bbb` |
| 6 | Компилятор независимых частот | `affb9f759672ab06561df5655c6a2f93e86c0e2e9f8bb222cee1ac3e07b7ab90` |
| 7 | `post-g2-vo-v1`, только профиль with_vo, g2 + postG2 + scope | `886b37780e84a29039ff47e5ab41da4acd224d6ec1e4834cb62bd04c2df9a6f5` |
| 7 | Корневая postG2 | `b5a37f4dc78903e86724b2846fbfffeab57b4182be715a8f7932ae693bd277c1` |
| 7 | Локальный допуск RU POS/VO | `766b268c9a28bf0ae08b5b34b00341b2a3a416f8c9696937830382a8afc92052` |

[Сверка 1–6](../FIREFOX_REAL_G2_RESOURCE_STAGING.md) даёт 450000 RU и 110641 EN, T9RM с 335 парадигмами, 1000/220 контекстов и 721 новую форму. В [T9NG](../FIREFOX_EIGHT_RESOURCE_STAGING.md) 7693 слова, 15303 bi / 16075 tri, 319 глаголов / 428 пар RU. Альтернативный `without_vo` (134203 B) исключён. PASS парсера проверяет формат. Для modern сохранить старую квитанцию как историю и привязать фактически использованную при добавлении slang, даже если SHA самого modern не изменился.

### 8 · Neural V2, независимый PASS для локальной приёмки

[Итог 32f00ce](https://github.com/Qrandy1/T9/blob/32f00ce273c8fee2862e0b3900f280d88903652c/PLAN.md) и [условия native intake](../FIREFOX_G4_PARITY_REPAIR_INTAKE.md). G4 v4 исключил 1099 OOV-коллизий из validation, train и vocab без изменений. Сверить в оригиналах точные config, vocab, набор исключений, происхождение начальных весов, допуск обучения и checkpoint family. Не приписывать SHA checkpoint исходной квитанции. Зафиксированы FP32 B256, GTX 1650, 2040/2040 шагов, 4 эпохи. Исправление [Savant](https://github.com/Qrandy1/T9/commit/bb190b103cd4894d3e6100cd0566845b56928090) и [экспорт](https://github.com/Qrandy1/T9/commit/f288379d1cc9522318069fb818ff63a9c214f137) согласовали фильтрацию тем в пробах. Модель и exporter manifest побайтно сохранены, повторного обучения не было.

| Роль | SHA-256 |
|---|---|
| G4 v4 bridge | `8e5e6d7a1515e73316385b76c38f097bfc27ce900db05eb0442c5cc38020c03e` |
| Разрешение только на обучение | `78b9bb3784aac417181c9e90061e9291b4b15e5b4094541d630e9962829d232e` |
| Первичная training_receipt.json | `c77a7b90b1ea7a9c04192380c4de7f8c6a84331236101cb87b875b03adc95bb8` |
| Исходный ZIP, историческая проба FAIL 0.460137 | `11441edc121acdcf480931086190dc245f33755d5bf8f1d7ace757a4eb328da7` |
| Best checkpoint по отчёту исполнителя | `e17d9066741a35ed9d9bec8b853b7e3a9e1cd7fc8739f5576a2ccf3d72a50483` |
| Исправленный ZIP, 8997156 B | `10d9037be6bce93289842f62b58271e38a08acedbfa9176b6955d6fdd941d24e` |
| Export-only receipt | `7faf78a341aee8cb9e1d66c5278ad927843042627cef556ceeefe83bbaa33bf4` |
| Проба v2 | `c84670de76f8e4bd5d76ad74aef0561f76e5e8e6abf28aa23c3e9b794a0683f8` |
| Final manifest экспорта | `0c2817eb31ac4cde834594ce3faa8ed8679bc673d8eb94b054930c5df8a8cdf4` |

В `g4-parity-repair-v2` primary receipt остаётся исходной. Отдельно нужны `g2, config, vocab, manifest, parity` (v1) и `correctedReceipt, correctedManifest, correctedParity, jsParity` (native). Не заменять exporter manifest итоговым manifest запуска. Оба ZIP сверены по SHA/CRC, шесть общих файлов идентичны. Независимый Node 24.24.0 на восьми RU/EN кандидатах дал max Python quantized ↔ JS 0.000002146 ≤ 0.0001 и FP32 → quantized 0.050526261 ≤ 0.25. Приёмка `stage_g4_parity_repair.verify` на 6af753c прошла. Это проверка экспорта и документов. Общая приёмка девятки впереди.

### 9 · Slang, ожидается

[На 6af753c](../FIREFOX_SLANG_RECOVERY_STAGING.md) есть только новый снимок метаданных English Wiktionary `e45ced56c29f5cfd2fcfa1d1d129eedacf75213a9f7ca6d051fd41ee85f2153b`, collector `f91e43ae4c04a591e123bd4973cd8d8b2216a49afcfcfa35fc0b0c26da563c38`. Это не SHA словаря. Старые 865 байт / 74 метки с прежним провалом FP, legacy и пустой результат исключены.

После отдельного допуска связать фактический snapshot, решения по страницам и ревизиям, авторскую карту, compiler и lexical receipts с парой 1–2 и входами 6. По [контракту](../FIREFOX_MIXED_G2_RESOURCE_STAGING.md) в строке slang использовать `verified-lexical-json-v1` без дополнительных mixed G2 evidence. Доказательства происхождения меток хранить отдельно. Проверить размер, SHA, числа меток RU/EN, отсутствие продвижения меток в подсказки или автотранслит и неизменность modern. При конфликте STOP. Зафиксировать факты в строке 9, LICENSE и NOTICE после проверки прав.
