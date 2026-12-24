# T9: историческое происхождение ресурсов — очищенный реестр доказательств

Дата: 2026-12-24. Проверяемая база: [6cd9999](https://github.com/Qrandy1/T9/commit/6cd999906db2d96218af733d7e5e5668f030fcc0). Этот документ дополняет `docs/RELEASE_TRAINING_PROVENANCE_AUDIT.md`, `docs/RELEASE_MODEL_SOURCES.md`, `docs/RELEASE_PROVENANCE_LOCK.json` и `docs/RELEASE_TRAINING_BUNDLE_LOCK.json`. Он не меняет production, веса, датасеты, требования выпуска или критерии качества.

## Краткий результат

- Установлено фактическое использование девяти Hugging Face шардов для **поставляемых N-грамм T9NG v2**: 41 001 952 принятых токена, 927 исключённых предложений.
- Для предыдущей **двухслойной модели Stage 13** первичные журналы подтверждают подготовку 47 502 935 токенов и 161 901 документа из девяти шардов и последующее обучение/экспорт. Эти числа не относятся к четырёхслойному весу.
- Текущий четырёхслойный T9NL криптографически идентифицирован на уровне поставляемых байтов. Прямые метаданные экспорта, сохранённый FP32 parity probe, независимый inference и история Git связывают его с выполненным Colab-прогоном. Подлинные `vocab.json`, `corpus_packed.npz` и FP32 checkpoint этого прогона не обнаружены. **Фактическая смесь V2, source revisions, per-source counts и факт восстановления конкретного checkpoint остаются не доказанными.**
- Восстановлена побайтовая цепочка локального генератора и патчей bigram/trigram overlay, раннего modern, slang-генератора, иконок и emoji.js; доказаны реальные старые Navec/FastText/GloVe-входы и фактические версии морфологических зависимостей.
- Сохранение каждой составляющей зависит от прав на исходники и условия распространения. Этот технический реестр не является юридическим заключением и не закрывает release NO-GO.

Уровни: **A** — артефакт/хеш/фактический журнал, **C** — только документ или сообщение, **I** — осторожный вывод, **U** — неизвестно. Метки применяются к конкретному факту, а не ко всей цепочке прав. Идентификаторы E01–E20 — обезличенные обозначения хранимых отдельно первичных свидетельств. Приватные ссылки, персональные данные, внутренние пути/идентификаторы чатов и журналы здесь не публикуются.

## Хронология

Время UTC.

| Дата | Событие | Свидетельство |
|---|---|---|
| 28.11.2026 | Собственные иконки, Unicode-таблица, начальная карта биграмм, финальные RU/EN словари 450k/120k | A: E01–E04, позднее подтверждены независимой копией 30.11 |
| 01–02.12 | Первые Tatoeba N-граммы; локальные генераторы и патчи curated bigram/starter/modern/slang | A: E01/E05; b651689, 5824c3e, a2abc54 |
| 11–12.12 | Старые T9EB Navec hudlit + GloVe, затем FastText; отдельный news trial; финальная морфологическая сборка | A: E06–E11; d413c4d, 0eb04e8, 4504866 |
| 13.12 08:54–09:42 | Локальное Stage13: реальные 9 шардов, 47,5M токенов, обучение и экспорт 2-слойного T9NL | A: E12–E13; 42f9b92 |
| 19.12 10:55 | Реальная сборка T9NG v2 из 9 HF шардов, 41M токенов | A: E14 и 7b099c4 |
| 19.12 12:10 | Удалён прежний standalone T9EB, семантика использует T9NL | A: 7b099c4 |
| 19.12 15:50 | Исторический input ZIP для Colab | A: E15 |
| 19.12 15:52–17:29 | 23 сохранённых ревизии notebook; текущая содержит сведения о запуске из готового кеша, success return code и проверке экспорта | A: E16 |
| 19.12 17:29:47–56 | Появление FP32 probe и четырёхслойного gzip; численный паритет | A: E17–E18 |
| 19.12 18:17 | b8d174a вводит нынешний точный weight | A: Git |
| 21.12 | Более поздний ZIP с manifest schema v2; не исторический вход 19.12 | A: E19 |
| 24.12 | Текущая проверка 12/12 resource hashes | A: 6cd9999 и существующий lock |

## 1. Модель и состав обучающего кеша

### 1.1 Идентификация бинарников

| Артефакт | Размер B / параметры | SHA-256 |
|---|---|---|
| T9NL текущий gzip, b8d174a/21d4d50/6cd9999 | 8 602 853; v1, dim128, FFN512, 4 layers, 4 heads, topic128, vocab60000 (38000 RU, 21995 EN, 5 special) | `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068` |
| Текущий raw | 9 798 884 | `65aee10cba1cf7e9950d4a63310b4a2c09670c5e1e5ee582678313d344868eab` |
| Legacy gzip 42f9b92/7b099c4 | 8 000 893; dim128, FFN256, 2 layers, 4 heads, topic64, vocab60000 | `8b6b8f72e46803de5c4e4b462814a7d90bbd5db3c20fc6fad11b1218646b1e58` |
| Legacy raw | 9 221 448 | `36116444c674fc450643a5c507f5ffc6d704927bb331cec0781ba0b80fb7426b` |
| FP32 parity probe (E17) | 1 493, 4 фиксированные синтетические пробы | `21fc1695da21620ff2165b300841a27f16dd40222484e5ead7fc0b602473aa72` |
| Текущий word block UTF-8/LF без padding | 834 159 B | `0e6a49b1929a261d9086411c4ba76a65cdbe58608528910785e46ad68ebee21a` |
| Legacy word block | 818 388 B | `687034692c14a9e5460d0ff41469262bd2c06e240f575bd895688dceaa44357a` |

Git blob текущего веса: `d1c6029429c07b6c70f63e816817810f1cab3655`. Первый коммит [b8d174a](https://github.com/Qrandy1/T9/commit/b8d174a10ebbdafe2bd7e907079e342fb5547776). Пересечение vocabulary 51 909; по 8 091 уникальных, только 94/60000 совпадают по позиции. Прямой штатный resume старой двухслойной модели в новую архитектуру несовместим; не установлено, какой FP32 checkpoint использовался в новом прогоне.

Независимый inference на историческом JS-движке, без обучения:

| Метрика | Legacy | Current |
|---|---:|---:|
| совпадение context ID | 3/11 | 11/11 |
| контексты целиком | 0/4 | 4/4 |
| full rank | 1/4 | 4/4 |
| Top-1 | 3/4 | 4/4 |
| MAE (16 logits) | 10,33725 | 0,05897 |
| max abs diff | 19,36084 | 0,20088 |
| Pearson | 0,56949 | 0,99996244 |

Значение max abs diff совпадает с интеграционным измерением в b8d174a:PLAN.md. Метаданные пары: parity 19.12 17:29:47Z, gzip 17:29:54–56Z. **A:** связь текущего int8 с FP32 экспортом очень сильная; это не SHA-256 исходного checkpoint.

Экспортированный словарь сопоставлен с историческими reference dictionaries по нормализации исходного trainer (без раскрытия слов). Новые RU: 37702 base + 218 modern-only + 80 slang-only; EN: 21871 base + 50 modern-only + 74 slang-only. Все 59995 non-special tokens объясняются базой и overlays. Legacy RU 35254+218+2528, EN21669+50+276. Это доказывает согласованность словарного слоя, но не фактический список обучающих документов.

### 1.2 Исторический ZIP и выполненный Colab

E15, 19.12.2026 15:50:29Z, 3 884 096 B, SHA `4d69292e4ee547ac2e229241908d094140facb5bb8af1611adcec5c2ea14c62d`. Проверены все 12 членов; trainer SHA `6982aeb16464143f9a3275020c360a20402763ef43d56a646e6d9c544ebc7321` = b8d174a. 11/12 совпадают с каждым из 7b099c4 и b8d174a отдельно; архив смесь исторических версий, не точный snapshot единственного commit. Нет cache, checkpoint, output weight или сырого Parquet. Hashes:

| Input ZIP member | SHA-256 |
|---|---|
| ru_dict.txt.gz | `05df75b0cabcdbfe640a62b7b581c73cd7567682e7ae6bdf7af3726b133835db` |
| en_dict.txt.gz | `95745db24efd142dc4b0acd353a3139d74795906430459f2fbe2d22efb48c8b8` |
| ngrams.bin.gz | `0d5e4e041583b4230270d5d767479f98da9b971b58b40c37849930c2638d20a0` |
| bigrams.json | `fd0011f4ff2ecdcd66d8e81e2b6bd94c018b742714960d8c6fc44f3c87311a73` |
| starter_trigrams.json | `524b6d1ec161810b8dc34cc9916d72bdea4d65a658d96ccb222e59f1c385e9b9` |
| modern_dict.json (historical) | `4f309aaf0cea928c67091aa830565aa317e815fa2c08dbe78d433030b9e53362` |
| slang_dict.json (historical) | `6dcdff17cea4e530b0e32fde7deebdfb1507fde42b7b078641267756db98515f` |
| benchmark_ksr.js | `c49b74fe96888da703d4273b9c068cc97e5a1bc3af424e5895eb4cf653418634` |
| benchmark_predict.js | `8f1df2b1917bf730fdc77adbaefe07dbcce9d1d69a259486ad556695ddeb8d18` |
| holdout/ksr.json | `451a6cb050742141283bbf0d000d5dfdbd363f4363396dde231e85f26257203a` |
| holdout/predict.json | `06cff6b729e99a1eebb478ecdd9432fcf8d8d226bcd4dca17fb89081468cef53` |

E16: notebook 19.12.2026 15:52:36Z–17:29:48Z, 30 185 B SHA `9de8612ea0f22cb86ba53327174cfa0153e5e9f74d4b1c3c014de8992705b86d`. Saved execution 24: mount error; 25: input archive not found at expected path; 27: local cache hit, downloading/preparing skipped; 28: training command returncode=0; 30: T9NL export size/header and download calls. Это агрегированные наблюдения, не сырой вывод. Список 23 ревизий получен, содержимое предшествующих версий не доступно через стандартное API для данного MIME-типа. Нужные файлы кеша/чекпоинта в доступном архиве отсутствуют.

Фактически напечатанные параметры исполненной ячейки 28: epochs4 batch256 lr0.003 corpus-scale1.0 k-global2048 layers4 ffn512 topic128 ema0.999 workers2 save1000 eval2000, флаг resume. Текст сохранённой ячейки содержит другие batch1024, lr0.0045, save500, eval1000; предпочитать фактический output, а не план/исходник. Не свидетельствует о конкретном числе завершённых эпох/батчей или наличии previous checkpoint.

Исторический trainer b8d174a строки 793–809: существующая пара vocab/cache загружается без source manifest; 811–818: active_sources только при успешном скачивании; 2083–2115: resume условен на наличие checkpoint, с архитектурной проверкой; 2313–2320: экспорт best_state, если доступен. Старый trainer SHA `d4103dea1eda50aec5cb5ebc8aa4cc7155343edb5454c287e3320ce1dd7ed60d` (42f9b92); b8d174a trainer выше. Поздний E19 ZIP 3 902 274 B SHA `b69442c61981bc9cad0cb743088074e582577d9a4849584277dad0557cceeb85`, manifest SHA `ea4cda02989137122e1cca63d2141cfd9184bee4c0d7f59cd10afdde074b4cc5`, trainer SHA `3326029428d0a98ee19e373923971240e022c422686066269625cc24920de51e`; 13 members; **не** архив обучения 19.12.

**U:** исторические байты исходного v2 cache/checkpoint, конкретное восстановленное состояние, список фактически принятых v2 шардов, число принятых records и upstream hashes. Флаг resume сам по себе не доказывает восстановление. Если lineage не удастся подтвердить, следует рассматривать чистое переобучение после проверки разрешений.

## 2. Корпуса: доказано фактическое использование

E12 (Stage13 13.12.2026 08:54:55Z, SHA `a033cbb0dfb0a4c778f2de8f9aaac3444e05e793861933251b676514151a3e91`) подтверждает 9 successful downloads, vocab/tokenize/corpus counts; Stage13 CUDA training 3 epochs batch128, 35 748 steps; E13 (09:42:02Z, SHA `e2d6c16960f123afd25362921a9c82cbd29e2ce33a5dcbe98e8f3a68a5fcd565`) повторный прогон с готовым кешем batch192 / 3 epochs / 23 832 steps и 8.00 MB export. Это прежний двухслойный вес, не Stage16.5.

E14 (19.12.2026 10:55:41Z, SHA `273932aedeca70354980c310fdc02a2d39f2f5b4fbfff015007c924d3b5d052e`) фиксирует все девять реальных загрузок и per-source ingest. Конечный T9NG 832 874 B, SHA `0d5e4e041583b4230270d5d767479f98da9b971b58b40c37849930c2638d20a0`, raw 1 463 344 B SHA `a7881778040d08b9bc6b6037a86cfbed7fd9573598becbd702061c134b870281`; T9NGv2 vocabulary31328 (20180 RU/11148 EN), 130752 bigram edges +115159 trigram +16202 verb/object =262113 edges. Соответствует header, размеру, mtime, 7b099c4 и историческому ZIP. Пробный вариант (832–834 KB, иной edge count) не финальный.

URL исторических загрузок: `https://huggingface.co/api/datasets/<repo>/parquet/<subset>/<split>/0.parquet`; immutable revisions и SHA-256 Parquet **U** для всех строк. MB — округлённые объёмы, не исходные checksum. Документы Stage13 — принятые после обработки, не полный row count.

| Источник / subset/split/shard | MB | Stage13 токены | Stage13 docs | T9NG v2 токены | T9NG исключено предложений |
|---|---:|---:|---:|---:|---:|
| Den4ikAI/russian_dialogues default/train/0 | 274,8 | 5 500 081 | 68 377 | 4 500 051 | 8 |
| Vikhrmodels/GrandMaster-PRO-MAX default/train/0 | 138,6 | 5 500 148 | 19 179 | 5 000 079 | 121 |
| IlyaGusev/gazeta default/train/0 | 251,6 | 5 000 010 | 7 055 | 3 500 108 | 68 |
| allenai/c4 ru/train/0 | 245,1 | 5 500 416 | 14 243 | 4 500 365 | 39 |
| OpenAssistant/oasst2 default/train/0 | 63,5 | 4 000 886 | 3 921 | 4 500 043 | 153 |
| knkarthick/dialogsum default/train/0 | 6,5 | 2 500 076 | 15 198 | 3 500 179 | 209 |
| HuggingFaceH4/ultrachat_200k default/train_sft/0 | 244,0 | 6 500 695 | 6 626 | 5 500 573 | 172 |
| allenai/c4 en/train/0 | 312,3 | 6 500 084 | 18 227 | 5 000 263 | 125 |
| Skylion007/openwebtext plain_text/train/0 | 302,8 | 6 500 539 | 9 075 | 5 000 291 | 32 |
| **Итого** | — | **47 502 935** | **161 901** | **41 001 952** | **927** |

Stage13 UNK=8,65%; RU docs 22 339 214 tokens, EN docs 25 163 721. T9NG RU 18 018 957, EN 22 982 995 tokens. T9NG source row counts не записаны. Для этих двух успешных прогонов не найдено failed download одного из девяти указанных шардов.

### 2.1. Stage16.5 — настройки из точного входного ZIP, не подтверждение actual use

18 шардов 11 репозиториев, 9 optional, общий бюджет 140 млн tokens при scale1.0. Все строки имеют U по actual current-weight use; источник версии не фиксирован и raw hash неизвестен. Опциональный шард может не участвовать, но отсутствие его фактического использования не доказано. Repeat относится к настройке прохода, не отдельному источнику.

| Источник, split | Шарды, плановый бюджет млн, * optional | Декларация лицензии / условия; дополнительная проверка | Историческое использование |
|---|---|---|---|
| [Den4ikAI/russian_dialogues](https://huggingface.co/datasets/Den4ikAI/russian_dialogues/blob/main/README.md) default/train | 0=10; 1*=6 | MIT в карточке; Telegram-источники требуют проверки прав на сообщения и законности обработки | Stage13/T9NG 0 A; V2 U |
| [Vikhrmodels/GrandMaster-PRO-MAX](https://huggingface.co/datasets/Vikhrmodels/GrandMaster-PRO-MAX) default/train | 0=12; 1*=8 | Apache-2.0; составные инструкции и генерации — проверить исходные условия | 0 A; V2 U |
| [IlyaGusev/gazeta](https://huggingface.co/datasets/IlyaGusev/gazeta/blob/main/README.md) default/train | 0=10 | unknown; карточка ограничивает личным некоммерческим использованием; [правила первичного источника](https://www.gazeta.ru/credits.shtml) | 0 A; V2 U |
| [allenai/c4](https://huggingface.co/datasets/allenai/c4/blob/main/README.md) ru/train и en/train | RU 0=10,1*=10; EN 0=10,1*=10 | ODC-BY 1.0 и [Common Crawl terms](https://commoncrawl.org/terms-of-use/); права на отдельный веб-текст не гарантируются | RU0/EN0 A; V2 U |
| [d0rj/samsum-ru](https://huggingface.co/datasets/d0rj/samsum-ru) default/train | 0*=2,5 repeat2 | CC BY-NC-ND 4.0; перевод SAMSum, отдельная проверка разрешений | V2 U |
| [d0rj/dialogsum-ru](https://huggingface.co/datasets/d0rj/dialogsum-ru) default/train | 0*=2,5 repeat2 | MIT на карточке перевода, [upstream DialogSum](https://github.com/cylnlp/DialogSum) CC BY-NC-SA 4.0; расхождение лицензий | V2 U |
| [OpenAssistant/oasst2](https://huggingface.co/datasets/OpenAssistant/oasst2/blob/main/README.md) default/train | 0=7 | Apache-2.0; права и privacy исходных сообщений отдельно | 0 A; V2 U |
| [knkarthick/dialogsum](https://huggingface.co/datasets/knkarthick/dialogsum/tree/main) default/train | 0=3 repeat2 | CC BY-NC-SA 4.0; составной корпус | 0 A; V2 U |
| [knkarthick/samsum](https://huggingface.co/datasets/knkarthick/samsum/blob/main/README.md) default/train | 0*=3 repeat2 | CC BY-NC-ND 4.0, исследовательское некоммерческое назначение | V2 U |
| [HuggingFaceH4/ultrachat_200k](https://huggingface.co/datasets/HuggingFaceH4/ultrachat_200k/blob/6a1489c88ba570d49cf8a98a02999de5b2356cac/README.md) default/train_sft | 0=10,1*=10 | MIT в карточке; отфильтрованные сгенерированные диалоги, verify upstream | 0 A; V2 U |
| [Skylion007/openwebtext](https://huggingface.co/datasets/Skylion007/openwebtext/blob/main/README.md) plain_text/train | 0=10,1*=6 | CC0 для упаковки, не для автоматически извлечённого веб-текста | 0 A; V2 U |

Публичные карточки подтверждают декларации, а не лицензии конкретной исторической ревизии. Не считать free extension равнозначным разрешению. Для current N-grams Gazeta и DialogSum реально приняты, поэтому вопросы прав не теоретические. Для V2 нет доказательства отсутствия этих источников. Ngram vocabulary также мог влиять косвенно при подготовке neural vocabulary (trainer b8d174a использует его как priority set).

### 2.2 Legacy Tatoeba

Старый text N-grams использовал rus/eng Tatoeba per-language exports. Исторические агрегаты 01.12: 1 242 096 RU / 2 042 101 EN sentences; 11.12: 1 244 084 RU / 2 042 529 EN. Последний старый файл 4504866:data/ngrams.txt.gz, 768756 B SHA `f1bc48588176ef37d348e433c4fb63cca95db81f7926b5e28e82d80d936fe139`; raw SHA `42ead4a696ce32f7c7efff6255affec092d0abe2a6f10f767786f21a4a87573d`. Удалён при 7b099c4, заменён текущими девятью HF источниками. Общие языковые экспорты [Tatoeba](https://tatoeba.org/en/downloads) CC BY 2.0 FR. Версии и hashes исторических входов U.

## 3. Воспроизводящие ревизии RU/EN

Входы из `RELEASE_PROVENANCE_LOCK.json` точны для воспроизводящего набора. Теперь исторические журналы подтверждают реальные скачивания этих семейств и совпавшие промежуточные counts. Исторические downloaded source hashes и точные ревизии не записаны. 
| Источник | Воспроизводящая revision | SHA-256 | Заявленная лицензия |
|---|---|---|---|
| [danakt/russian-words](https://github.com/danakt/russian-words/tree/d68c007fe9260d2d40ce413f13f77335c5af1e62) russian.txt | d68c007fe9260d2d40ce413f13f77335c5af1e62 | `ba83a6c3b175e0a2258c775bd0d375aebdb005512bbb03bf85d43181a4786bf8` | MIT repo; upstream проверить |
| [FrequencyWords](https://github.com/hermitdave/FrequencyWords/tree/525f9b560de45753a5ea01069454e72e9aa541c6) RU2018 | 525f9b560de45753a5ea01069454e72e9aa541c6 | `32dfd94138aea2667ec455dcc8512029e39bd4b8ea70b09410d569b69d511a30` | data CC BY-SA 4.0, code MIT, OpenSubtitles/OPUS |
| FrequencyWords EN2018 | 525f9b560de45753a5ea01069454e72e9aa541c6 | `7fea67ab954e2c01df6c608c9826e594cf36f8823b3243554f88245fb75dc506` | те же |
| [dwyl/english-words](https://github.com/dwyl/english-words/tree/20f5cc9b3f0ccc8ce45d814c532b7c2031bba31c) words_alpha.txt | 20f5cc9b3f0ccc8ce45d814c532b7c2031bba31c | `3ed0c94610d8bcf7c11bbb49c56aa49c7234d32b66824df91f554169e572da48` | Unlicense repo; upstream Infochimps/Moby права не установлены |

Исторические E02–E04: 28.11 16:32–16:48Z, ранний итог 471103 RU/120000 EN superseded; финальный build скачал все 4 inputs, morph valid1 528 670, intersection356477, high-freq extra158, added283, padded93082, EN alpha370102; финал450000/120000. Результат raw SHA RU `1753c9e8c2b90ac271efc901af8c4fdd9c1941655ef71e3ea9012d7a7a33a70e` и EN `e45e9ea42a08b2de0d066347a64ea578d65a87d89b581d5e2cf02dcd2a1aa135`. Builder b651689 SHA `c51dc7c076fd9a6a795f186836008456e8c8672ce3c1870d3b20129e5251c1c5`. Датированная независимая резервная копия 30.11.2026 содержит **точные gzip hashes** как текущий release и builder. Высокая уверенность в lineage, не в неисследованных upstream правах.

## 4. Поставляемые ресурсы: сверенный реестр 6cd9999

Все 12 SHA-256 ниже независимо вычислены по точным Git blob 6cd9999 и совпали с release lock. Источник/уверенность относится к найденным доказательствам, а не правовой очистке.

| Ресурс | Источник / revision / фактическое доказательство | SHA-256 | Лицензия / оставшиеся вопросы и уверенность |
|---|---|---|---|
| ru_dict.txt.gz | danakt + FrequencyWords RU; b651689; E02–04 и exact raw reproduction | `05df75b0cabcdbfe640a62b7b581c73cd7567682e7ae6bdf7af3726b133835db` | A высокая lineage; MIT repo и CC BY-SA 4.0 data, upstream/применимость |
| en_dict.txt.gz | dwyl + FrequencyWords EN; b651689; E02–04 и exact raw reproduction | `95745db24efd142dc4b0acd353a3139d74795906430459f2fbe2d22efb48c8b8` | A высокая, Unlicense repo и CC BY-SA 4.0 data, upstream права |
| ngrams.bin.gz | 9 HF active shards; 7b099c4; E14 | `0d5e4e041583b4230270d5d767479f98da9b971b58b40c37849930c2638d20a0` | A actual sources, U upstream hashes; смешанные условия §2 |
| neural_lm.bin.gz | b8d174a, E15–18; exact weight/parity/Colab export | `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068` | A weight/export; U actual v2 shard/checkpoint lineage и права |
| ru_morph.bin.gz | historical pymorphy3/ru dict/modern/RU Navec vocabulary; 4504866; E10–11 | `70476095eff43722081ca56afc87279cc7f4b6c18a3684b5cddcc22049f561a5` | A высокая lineage; data CC BY-SA 3.0, code MIT, Navec pack и seed |
| bigrams.json | curated local generator + patches; b651689/5824c3e/4504866; exact replay | `fd0011f4ff2ecdcd66d8e81e2b6bd94c018b742714960d8c6fc44f3c87311a73` | A byte-exact, собственное авторство/seed и upstream словари подтвердить |
| starter_trigrams.json | local generator + direct patch; 5824c3e/4504866; exact replay | `524b6d1ec161810b8dc34cc9916d72bdea4d65a658d96ccb222e59f1c385e9b9` | A byte-exact; права на seed оформить |
| modern_dict.json | historical generator/patch exact; later 17.7 changes 15d432c/08676b0 | `5d761f39667fb486d5558d6b8849ca6c88743af06a195705b2a4312742b6bfbe` | A historical base & Git diff, U происхождение поздних добавлений |
| slang_dict.json | generator+local Git patches; 8658db0 | `c7572369cc10daed2612cd92e6a8584d0a4b66c00442c5fed91ba46497ab3b87` | A historical generation & later diff, seed/поздние права отдельно |
| emoji.js | собственная таблица Unicode, direct authoring, 0df511b, exact replay | `e79f887ab5c8cd549b5b0742c8dadf4dcf76476f1ebfe5d8a30da90d6932bb88` | A byte-exact; собственная лицензия |
| icons/icon-48.png | собственный PNG generator, 0df511b | `59ea745c9e83b6151699ea39efaeb708396d058eced9d558211cec1192ec9609` | A byte-exact, права ассета |
| icons/icon-128.png | тот же генератор, 0df511b | `48b6566b0395f43be7a13a9cb305f1316d3d8a68b0d2080ca859cb3fa9a9e0e2` | A byte-exact, права ассета |

Две разные historical overlay versions не смешивать: original ZIP modern `4f309aaf0cea928c67091aa830565aa317e815fa2c08dbe78d433030b9e53362`, slang `6dcdff17cea4e530b0e32fde7deebdfb1507fde42b7b078641267756db98515f`; later historical slang `96cc010150cd2a26e716b9a8eb3ea8ab9b852de9160476452bd3fed716f4ab90`. В 6cd9999 иные modern и slang, но исходный neural weight тот же.

## 5. Historical embeddings / морфология

Старый отдельный T9EB удалён из современного пакета с 7b099c4. Однако морфологическая сборка использует его RU vocabulary для приоритета, не значения весов.

| Дата UTC | Фактически подтверждённые входы и размеры | Исторический выход |
|---|---|---|
| 11.12 19:31–19:35 | Navec hudlit pack 53012480 B + GloVe 6B50d HF mirror 171350515 B | d413c4d packed15390/7695 dim32 SHA `858ad7532ab47e0b6527893212fa5cc8d6a6924a21d234bb8985c338cb17c982` |
| 11.12 21:26 | Navec hudlit + FastText wiki-news-300d-1M ZIP 681808098 B | 0eb04e8 packed15401/7700 SHA `5d0c9587bee6e92271909ac05f3c49f43a47358f3ad3223e871eb0fd541fe092` |
| 12.12 12:48 | Navec news trial 26634240 B + FastText | packed15394/7697, не финальный |
| 12.12 12:50 | снова Navec **hudlit** 53012480 B + cached FastText681808098 B | 4504866 packed15397/7698 dim32, 709490 B SHA `e4cf7e06476836051a8574797153a943bd5aafe289f7015a595c8a295269ffd0`, raw SHA `9828a4ff04a4374fcd981a3b28e0ad7c85cc410ab9fd4bccf95eed91c56301fe` |

Подтверждённые public source IDs:
- [Navec hudlit v1 12B 500K 300d 100q](https://storage.yandexcloud.net/natasha-navec/packs/navec_hudlit_v1_12B_500K_300d_100q.tar); [Navec repository](https://github.com/natasha/navec) MIT для кода/репозитория, pack terms отдельно. Ранее полученный official pack SHA `0a89ec8198d0ae9ee3bbb31bbf2c0115bf033e56a337b74d6ca1fe5623165446` не является установленным historical download hash.
- [FastText wiki-news-300d-1M](https://fasttext.cc/docs/en/english-vectors.html) CC BY-SA 3.0.
- [Stanford GloVe](https://nlp.stanford.edu/projects/glove/) PDDL1.0 vectors / Apache2.0 code; фактический historical mirror JeremiahZ/glove. Historical input SHA и immutable revisions U.

E10 действительно устанавливал pymorphy3 2.0.6, pymorphy3-dicts-ru 2.4.417150.4580142, DAWG2-Python 0.9.0, setuptools 84.2.1 — 12.12 13:55:09Z. E11 в 14:16:37Z подтверждает RU dict441228 и RU embeddings15397, 406 paradigms/27398 nouns/10000 adjs/4139 verbStems/4333 exact verbs. Current T9RM 235656 B gzip, raw987960 B SHA `20a879c5c5b29aacb1ccc64b9c2a291a30a85b72dc347bac1ed820dc46c2f240`. Historical builder SHA `e7f0043e6a193a926c2345fb95fc80b723eda4c6a6653f9581ef5a1390bd3fea` from 4504866. Предыдущая репродукция при seed1 отличается одним raw byte, исторические wheel hashes/hash seed U. [pymorphy3-dicts-ru 2.4.417150.4580142](https://pypi.org/project/pymorphy3-dicts-ru/2.4.417150.4580142/) — MIT code, CC BY-SA 3.0 data OpenCorpora. Нужны license scope и воспроизводимость. EN FastText/GloVe не прямые входы RU morphology. В текущем neural trainer при fresh init собственные embeddings; нет прямой загрузки старых Navec/FastText/GloVe тензоров; resume lineage неизвестна.

## 6. Curated словари и исходные ассеты: новые доказательства

Локальные historical source generators восстановлены и воспроизведены в памяти из сохранённых исходников/правок без записи в рабочий проект. В E01 подтверждено создание буквальных maps/seed words, последующая нормализация и расширение, а не скачивание внешних фраз; права на каждое seed не удостоверены.

### 6.1 Биграммы / стартовые триграммы / modern

| Дата UTC / событие | SHA-256 |
|---|---|
| 28.11 16:25:58 initial bigrams, 606 keys/2295 pairs | `ea5b2444bc272298f49a23f0f97ee3aed38cfd2ceba046a65a2914dc4de69566` |
| 16:27 normalization, 47600 B | `2c21a4fbfdca145c6fe74005b637c62cb0e5fd2d1c8c530a0b07659b7c176a78` |
| 17:08 direct patch, 47580 B, independent 30.11 backup exact | `9bbb55dd8794f04434a3ed2b6af0ffd23d4760e3c068d395971fb42351e8764f` |
| 01.12 19:37 local generator expand_bigrams.js 49501 B | `60aa522b127778c42de739d9e17b57abcd5368c5e528730c81f7d84f65c960d2` |
| exact replay with historical RU/EN, 877 keys | `ab2ae9d6dcb1f2785f5770a4a908fcc8b561fec8299d25ec9e5c96bb724529b8` |
| 19:48 direct patch, exact b651689 | `0df10d8d7bf07391af58a9da040e87430385c940d2b54aff7d4819d8dcf6cb32` |
| 02.12 07:50 recovered build_modern_datasets.js | `7ff95e354dd8ef56f769701909e50d10100972d961e6bc0d6348690e26d4dbb1` |
| output exact 5824c3e bigrams 1014 keys/5327 pairs | `51db1266e899e2f2c60d18bea9fdf7b08be05655742ed8ef49e6d90e92c90694` |
| output exact 5824c3e starter 222 keys | `9a7fac4641163b34bf555c4cc8d8fc1fa57d96058570c80f241b428cd2b5a648` |
| output exact 5824c3e modern RU567/EN131 | `ed381746995c91b27566bada15c44fb51b29c2091c149e8df891a6a3e0b275db` |
| 02.12 08:07 updated build_modern_datasets.js | `8ac0718038ef8b4000d31f9bc96352ab42bda3f071652ed342479e82b2ca87e7` |
| output modern RU582/EN131 | `3faf514c307c80e3f44731a90991af9b1c9681c8c8193c15cd5aa4f9530e5ab7` |
| 14:55 edit modern RU597/EN131, exact a2abc54/historical ZIP | `4f309aaf0cea928c67091aa830565aa317e815fa2c08dbe78d433030b9e53362` |
| 11.12 21:32 bigram patch | `44f305841fae55f83c42b5e6b157a595a4641ce33b1caa8a77eee9ab2f80b2a6` |
| 12.12 14:12 final bigram patch exact 4504866/release | `fd0011f4ff2ecdcd66d8e81e2b6bd94c018b742714960d8c6fc44f3c87311a73` |
| 12.12 14:21 final starter patch exact 4504866/release | `524b6d1ec161810b8dc34cc9916d72bdea4d65a658d96ccb222e59f1c385e9b9` |

6cd9999 bigrams 1019 keys/5353 pairs. Все 4456 пар b651689 сохраняются; точный full lineage подтверждён. Modern later Git patches 15d432c +1779 RU/+405 EN; 08676b0 +238/−88 RU; final2526/536, SHA `5d761f39667fb486d5558d6b8849ca6c88743af06a195705b2a4312742b6bfbe`; **U:** источник новых 17.7 lexical entries/rights. 

### 6.2 Slang

Generator local seeded rules, no corpus download, reproducible исторические outputs:
- a2abc54 RU8391/EN429 SHA `bca5dcfe242bebad47d3c1a69289bda5f396300658674cc07e73f2a390f1ab46`.
- 4504866 +4 RU/+5 EN SHA `6dcdff17cea4e530b0e32fde7deebdfb1507fde42b7b078641267756db98515f`.
- 6d78e56 RU8425/EN434 exact `96cc010150cd2a26e716b9a8eb3ea8ab9b852de9160476452bd3fed716f4ab90`.
- 15d432c +84 RU/+74 EN SHA `d9a406561eddd199776c6033f889a05df65e69d748286ffb001ef8d9244d0563`; 8658db0 −10 RU, release RU8499/EN508 exact `c7572369cc10daed2612cd92e6a8584d0a4b66c00442c5fed91ba46497ab3b87`.
- 6cd9999 generator SHA `6e69cf263c4e0bc4df3ce9e4a4697184a41b3c1bcee7626e7463994707c0539d` reproduces 96cc010…, current data includes later patches. A generator/use; U individual seed and later entries rights.

### 6.3 PNG и emoji.js

28.11 11:41:47Z собственный inline PNG generator, SHA `f80f9a06ffb0f69f4bdf5345c2fc76953f5330f5b74dfad59e99a1e7c1749c48`. Создаёт 5×7 bitmap glyphs и RGBA background без внешних изображений или fonts. Побайтный replay 48/128 PNG совпал с 0df511b, independent backup 30.11 и 6cd9999. 28.11 11:54:08Z direct emoji.js creation, Unicode codes/trigger map, exact SHA `e79f887ab5c8cd549b5b0742c8dadf4dcf76476f1ebfe5d8a30da90d6932bb88` = 0df511b/backup/release. Более поздние концепты иконок не входят в release. Авторство и собственную лицензию зафиксировать отдельно; не автоматически приписывать внешнюю лицензию.

Ranker/grammar/punctuation code: versioned local JS rules, не самостоятельные pretrained weights. Release hashes: `src/engine/01b_weights.js` `d9ab5d7061657da3230c68ad47c3aa29abaca6f02b69c7c104128ed647896b50`; `04_grammar_and_phrases.js` `ba9eed3541d46c05899bc3d7b3b2382cb4384cc75c80b1363bcc94f3700723a3`; `04b_ru_morphology.js` `b3da6fe831c8150485bd5b86f93773b537907f09b614475a7736eaed1ec88353`; `04d_scoring_pipeline.js` `06de51d79ae0816905980ba7b989a0ed8b021fd7cd1fdf12a7fe30d7a4777291`; `src/shared/01_contextual_punctuation.js` `4c865d36a188087a8e8914d52b6a94a8fe7369918384c8d9590078d3209db103`. Git history: T9_WEIGHTS 51f60db, scorer pipeline 7dab7c5, punctuation f445ac6. Runtime userDict/personal boosts/user ngrams are per-profile data, not distributed source corpora; no personal backups accessed.

## 7. Обезличенные свидетельства, SHA-256 реальных файлов

Идентификаторы E01–E20 локальны для данного реестра. Доказательства имеют проверенные хеши и сохранены владельцем отдельно; не размещены здесь. Hashes объединены по свидетельствам, если несколько прогонов.

| ID | Дата UTC / содержание | SHA-256 |
|---|---|---|
| E01 | 28.11–02.12, исходный журнал создания curated resources и иконок | `485006af7fbb01f9dde8effddf6e233a9bdb4f3cbb00a9597ade40e1d3cac71c` |
| E02 | 28.11 16:32, ранний dict build | `383b1551379a31161c776d624b6fb2d031449a74da193991badfb84bd218ad88` |
| E03 | 28.11 16:45, real input downloads and final counts | `bde56f6c44258d7e5d994abfd7cdf2142392332e822f72f8814d9f4d90b930c4` |
| E04 | 28.11 16:48, final dict build | `6a44334229dda68e7075e03ce8032e9b71cbd3ec0aafc2eea00543f2c0c64ce0` |
| E05 | 01.12, 11.12, historical Tatoeba ingest / final text ngrams | `6c3cf5a10b3f74bbe1b10c360edc0161988a3997826f140a37ea6b2a065ff55a`; `87cea6e0dc5cbfc56133693427f14876b5de6bae561497edcae5c95f91545ce4`; `aa62a0164fa432b10798a67180070190914a75648085a4cf496b946197b6fe7c` |
| E06 | 11.12 19:31, first embeddings | `6281e4a08780439ddd26b4c9dfd73eb256c2f25f610a0aebad69a02b7764ac28` |
| E07 | 11.12 19:35, GloVe+Navec | `d9dd2f47bd188daba97613265b9916d97edd6774c4ecbf288a4713f6c54d5ffb` |
| E08 | 11.12 21:26, FastText+Navec | `36acb5d5976afad795fc45b199f8dd4a4ad33019216e6bf51f0e069477a2262a` |
| E09 | 12.12 12:48 Navec news trial; 12:50 final hudlit | `308dc228b27abf7050a8a3e32eb47369b6e4582ece1bc39cab1fa5f6422dfba0`; `2207a0dfd4ebdede80aac4a2a2d67a7a5033a0faa48747cb16b00cc147e68f42` |
| E10 | 12.12 13:55, exact installed morphology package versions | `660ec6f696975372f97504eb8c152d494af3b0f77a0384360897bd0029b03083` |
| E11 | 12.12 14:08 and 14:16, morphology output counts | `ff773b13c29a6499b79db280c36842acbda12f9206ca9e43f5cc6e5648a472bb`; `3a323e78ba93840c26f0a193f08dc3260cf142daebc0d190bfb48249a9df093c` |
| E12 | 13.12 08:54, actual prior-model corpus ingested + training | `a033cbb0dfb0a4c778f2de8f9aaac3444e05e793861933251b676514151a3e91` |
| E13 | 13.12 09:42, actual old-model repeat export | `e2d6c16960f123afd25362921a9c82cbd29e2ce33a5dcbe98e8f3a68a5fcd565` |
| E14 | 19.12 10:55, actual T9NG nine-shard ingestion/export | `273932aedeca70354980c310fdc02a2d39f2f5b4fbfff015007c924d3b5d052e` |
| E15 | 19.12 15:50, historical Colab input ZIP | `4d69292e4ee547ac2e229241908d094140facb5bb8af1611adcec5c2ea14c62d` |
| E16 | 19.12 15:52–17:29 current notebook version with outputs | `9de8612ea0f22cb86ba53327174cfa0153e5e9f74d4b1c3c014de8992705b86d` |
| E17 | 19.12 17:29 FP32 parity probe | `21fc1695da21620ff2165b300841a27f16dd40222484e5ead7fc0b602473aa72` |
| E18 | 19.12 17:35–17:39, export integration history | `41a3226ac3702f226842ce14bd65787f11e9694436c1e2792586ef55f8245faf`; `804782d48f1013a95e61e9d0c2e1bd811e399c6d4d95d5b6da1ad2448e6dce4e` |
| E19 | 21.12 16:50, later ZIP not input of 19.12 | `b69442c61981bc9cad0cb743088074e582577d9a4849584277dad0557cceeb85` |
| E20 | 19.12 17:29 and b8d174a release weight | `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068` |

## 8. Решение по сохранению и пересборке

- **Сохранение после проверки прав:** собственные icons/emoji/rules и исторические curated bigram/starter/modern/slang, генераторы которых восстановлены. Новые 17.7 additions подтвердить отдельно. Не публиковать внутренний archive evidence.
- RU/EN: exact reproduction и реальные inputs подтверждены, но CC BY-SA scope/OpenSubtitles и происхождение dwyl остаются открытыми. Оценка возможной замены не равна уже полученным правам.
- T9RM: документировать точные historical input+packages и deterministic rebuild; если права на Navec vocabulary или upstream dictionary не подтверждены, выбрать разрешённую vocabulary и перестроить.
- T9NG: реально включает Gazeta и DialogSum, поэтому при невозможности установить основания/разрешения вероятна пересборка на разрешённых закреплённых входах. Удаление URLs из будущего скрипта не меняет прошлый бинарник.
- Neural V2: если original prepared cache, checkpoint и per-source lineage не восстановлены, планировать отдельно согласованное clean retraining после разрешения source rights, не resume неизвестного checkpoint. Actual v2 sources не объявлять ни включёнными, ни исключёнными.
- Будущий manifest должен фиксировать источник, immutable revision, SHA-256 каждого реально полученного и принятого shard, лицензию и scope, accepted/rejected count, cache/vocab SHA, trainer/config/commit, checkpoint SHA и экспорт raw/gzip. Отдельно хранить подтверждения успешных фактических стадий и численный parity. Не считать будущий manifest ретроактивным доказательством current weight.

**Заключение:** утверждения «происхождение всех N-грамм неизвестно» и «неизвестно, как созданы все curated таблицы и иконки» следует уточнить на основании найденных фактических журналов и byte-exact replay. Вопрос состава четырёхслойного веса остаётся открыт: экспорт сейчас подтверждён, но upstream corpus и checkpoint не установлены. Отчёт фиксирует только реконструкцию происхождения; никаких изменений production или публикации исходных доказательств.
