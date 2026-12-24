# T9 — точечное локальное расследование финального Neural V2 (24.12.2026)

Дополнение к [историческим доказательствам](T9_HISTORICAL_PROVENANCE_EVIDENCE.md) и [pre-Colab addendum](T9_LOCAL_TRAINING_PRE_COLAB_ADDENDUM.md). Время UTC. Scope: только Antigravity/локальные артефакты, 13–19 декабря и явно связанные сохранённые копии. Google Drive повторно не открывался; старые скрипты и обучение не запускались, удалённые файлы не восстанавливались. Отчёт не содержит сырых журналов, приватных идентификаторов/путей или текстов корпусов.

**Итог: частичная фактическая цепочка подтверждена; исходники финальной 4-layer модели не установлены.** Установлены точный V2 trainer/ZIP, факт существования готовой пары cache в Colab и успешного запуска, экспорт и идентичность shipped weights. Прямое использование неизменённого кеша старой Stage13 либо прямой resume её checkpoint исключается; новый V2-cache, его source manifest/log и FP32 checkpoint не найдены. Никаких новых оснований считать уже известные 18 кандидатов фактически вошедшими в V2 нет.

## 1. Точный переход 13 → 19 декабря

| Улика (UTC) | Наблюдение, не реконструированная команда | Достоверность |
|---|---|---|
| A21, 13.12 07:59:56, step 141 | Локальная проверка CUDA на GTX 1650 в `temp/venv`. | Факт по tool command/output |
| A21, 13.12 08:00:13, step 144 | `temp/venv/Scripts/python.exe scripts/train_neural_lm.py --epochs 3 --batch-size 128 --lr 0.003 --parity-out temp/parity.json`. | Факт о старом запуске |
| A21 step 221, 08:54:57 | `47,502,935 tokens`, 161901 docs, CUDA GTX 1650, dim128 **layers=2**, heads4, ffn256; best state restored. 09:42 повтор из кеша с batch192. | Факт, **не V2** |
| A21 steps 365/369/370 09:59–10:01 | Весь `temp/` удалён; предыдущая проверка зафиксировала успешную очистку, включая `neural_cache`, `neural_corpora`, venv. | Факт об этом каталоге, не об иных копиях |
| E18 «Google Colab Neural Ranker Training», 19.12 15:18:07 step 0 | Пользователь просит подготовить T4 Colab; в исходном задании не указан фактически состоявшийся V2 run. 15:31 локальный Python без torch/pyarrow. | Факт о подготовке |
| E18 steps 67–80 15:33:44–15:36:15 | Редактирование trainer: layers2→4, FFN256→512, topic64→128, CLI/cache/resume. | Факт о коде, не о тренировке |
| E18 steps 91/93/96 15:36:35–15:36:59 | Ноутбук записан, затем конкретная команда `py -m py_compile scripts/train_neural_lm.py scripts/pack_colab_bundle.py`, compile 6 ячеек, `py scripts/pack_colab_bundle.py`. Exit 0, 12 members. | Факт о сборке, **не запуск обучения на ПК** |
| E18 step 126 15:47:36 | Инструкция загрузить ZIP, notebook, включить T4; скачать model/parity после завершения. Step 123 «~120M» — предварительная оценка, не счётчик. | Факт о переписке |
| E15/E16, 19.12 15:50–17:29 (предыдущая локально сохранённая проверка) | ZIP 3884096 B, SHA `4d69292e4ee547ac2e229241908d094140facb5bb8af1611adcec5c2ea14c62d`, trainer `6982aeb16464143f9a3275020c360a20402763ef43d56a646e6d9c544ebc7321` = b8d174a. Сохранённый notebook SHA `9de8612ea0f22cb86ba53327174cfa0153e5e9f74d4b1c3c014de8992705b86d`: exec27 cache hit, exec28 returncode=0, exec30 export/check. | Факт о входном архиве/сохранённом исполнении; не новый доступ к Drive |
| E18 step 131 17:35:21 | Локальный tool stdout: T9NL v1 dim128 ffn512 layers4 heads4 topic128 vocab60000 8602853 B. Steps 133–137 перемещён полученный `parity_probe.json`. | Факт об экспорте и интеграции |
| b8d174a, 19.12 18:17 | Первая Git фиксация нынешнего веса. SHA `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068`. Повторно сверён с живым `data/neural_lm.bin.gz`. | Криптографический факт |

13 декабря читались `temp/neural_corpora/*.parquet` и `temp/neural_cache/{vocab.json,corpus_packed.npz,best_model.pt}`. Старый trainer 42f9b92 не имел `--resume`/last_ckpt. 19 декабря V2 notebook использует runtime `/content/t9_work/{data,corpora,cache}` и отдельные persistent cache/checkpoints/out каталоги. Сначала извлекает bundle, при наличии копирует `vocab.json` и `corpus_packed.npz` из persistent cache, иначе `--prepare-only`; затем train с `--root-dir /content/t9_work --data-dir .../data --corpus-dir .../corpora --cache-dir .../cache --ckpt-dir <persistent checkpoints> --resume --out <persistent out>/neural_lm.bin.gz --parity-out .../parity_probe.json`. **Фактически напечатанные** параметры E16 exec28: epochs4, batch256, LR0.003, corpus-scale1.0, k-global2048, num-layers4, ffn512, topic128, EMA0.999, workers2, save1000, eval2000. Другие числа в текущем тексте ячеек — изменения плана. Нельзя заключить, что все четыре эпохи реально прошли или что `last_ckpt.pt` найден.

Исторический ZIP содержал семь data reference members (`ru_dict.txt.gz`, `en_dict.txt.gz`, `ngrams.bin.gz`, `bigrams.json`, `starter_trigrams.json`, `modern_dict.json`, `slang_dict.json`), trainer и четыре benchmark/decontamination members. Не содержал Parquet, packed cache, checkpoint или neural weight. Полный список hashes уже в E15; эти словари/NG — возможное косвенное влияние через priority vocabulary, не доказательство обучения на их corpus.

## 2. Новая проверка именно локального Antigravity

Сверены не только transcript_full, но и целевые SQLite базы conversations read-only/immutable. Они содержат те же step indices, без дополнительных шагов:

| Метка | Чат/этап | DB steps = transcript indices | SHA-256 DB |
|---|---|---:|---|
| V2-DB1 / E18 | Google Colab Neural Ranker Training | 141 = 141, 0 лишних | `6b639bc2f73d0326f5e4edf79e94479adde72ee4d9de38f1f23039543ab25fc7` |
| V2-DB2 / A21 | Stage13 GTX 1650 | 865 = 865, 0 лишних | `449a8f653e0001c0a1490a68e8f366e910460686562a1e5bcb48b0ff515d61c6` |
| V2-DB3 / A23 | V2 design | 386 = 386, 0 лишних | `97c1ebed5004c493d96910297bdc9a6e6430ca634dd90848c78314b4d30977d0` |
| V2-DB4 / E18 | V2 integration | 340 = 340, 0 лишних | `d89fe951419b98b935f211244cc228c9474f48d85ceb08e4e9aa5390edef38af` |

DB1 `steps.step_payload`: `[resume] Loading` только steps 79/80 (редактирование кода); места `[tokenize]`/ `[corpus] Total=` — source/edit template, не numeric training stdout. Проверена и дополнительная gen_metadata row 53: 5/5 шаблонов tokenize/corpus, 1/1 шаблон resume/ckpt, 0 буквальных числовых результатов. Executor metadata не содержит искомых markers. DB3 не содержит training marker; DB4 references cache/checkpoint относятся к PLAN/проверке тестов, нет tokenize/corpus/resume stdout. Исходные две app logs main.log/language_server.log не содержат целевых cache/checkpoint/training markers. Три task logs DB1 №102/107/109 существуют, relevant source/training output не найден. User-uploaded image относится к вопросу о лимите Antigravity, не к Colab corpus (step123–124); не открывалась.

Целевой повторный поиск только по известным именам cache/checkpoint/Parquet/ZIP/model/log в первоначальном project temp/root/data/scripts, Downloads (кроме архива предыдущего аудита), Desktop, LocalTemp, целевом brain folder, ожидаемых локальных t9_colab. Не обнаружены `vocab.json`, `corpus_packed.npz` (включая временные варианты), `last_ckpt.pt`, `best_model.pt` или ни один из 18 исторических Parquet basename. Три temp copies neural_lm имеют тот же V2 SHA, timestamps 23–24 декабря — поздние копии, не исходный checkpoint. Локальный ZIP от 21.12 (3902274 B, SHA `b69442c61981bc9cad0cb743088074e582577d9a4849584277dad0557cceeb85`) содержит 13 members, manifest schema v2 описывает files, не corpus identity; ни cache, ни Parquet, ни checkpoint. Это не E15. Read-only targeted query таблицы downloads в локальных Chrome/Edge Default profile за 13–20 декабря: 0 совпадений по именам; без записи и без запроса произвольной истории/URL. Это не доказательство отсутствия любых скачиваний, лишь ограниченный отрицательный результат. Секреты, чужие чаты, закрытую исследовательскую копию и RELEASE_TEST не читали.

### Криптографическая разница между V1 и V2

Самостоятельный read-only gzip/header/ordered UTF-8 vocabulary decode, не импорт trainer:

| Файл | header | SHA-256 compressed | SHA-256 ordered word block (без padding) |
|---|---|---|---|
| 42f9b92 (Stage13) | layers2 dim128 ffn256 topic64 | `8b6b8f72e46803de5c4e4b462814a7d90bbd5db3c20fc6fad11b1218646b1e58` | `687034692c14a9e5460d0ff41469262bd2c06e240f575bd895688dceaa44357a` |
| current V2 | layers4 dim128 ffn512 topic128 | `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068` | `0e6a49b1929a261d9086411c4ba76a65cdbe58608528910785e46ad68ebee21a` |

Оба 60000 слов, но **94/60000 совпадающих ID позиций**, 51909 общих уникальных слов, по 8091 exclusive. Word block V2 834159 bytes vs V1 818388. В b8d174a lines 793–809 trainer при cache hit возвращает `vmeta['words']` непосредственно, export (1686–1694) пишет эти слова в том же порядке. Отсюда сильное исключение прямого, неизменённого переноса именно кэша, давшего 42f9b92. Изменённый/пересобранный корпус с теми же upstream источниками не исключён; vocabulary overlap не измеряет вклад документов. Архитектурная проверка resume 2083–2116 и несовпадающие слои/FFN/topic также исключают прямой restore старой Stage13 без конверсии; конверсия не найдена.

## 3. Источники: 18 настроек ≠ actual lineage

Статический AST trainer b8d174a (никакого импорта): 18 members, 9 optional. Все URL незакреплённые HF `/api/datasets/<repo>/parquet/<subset>/<split>/<shard>.parquet`; immutable revisions и upstream SHA **нигде** не зафиксированы. Prefix файла: указанный ниже + _0.parquet / _1.parquet.

| Dataset, subset/split | Файлы, shards | Planned budget tokens M | Условный rights triage (см. прежний §2.1) |
|---|---|---:|---|
| Den4ikAI/russian_dialogues default/train | ru_dialogues 0,1* | 10+6 | MIT declaration, права на сообщения Telegram/PII проверить |
| Vikhrmodels/GrandMaster-PRO-MAX default/train | ru_grandmaster 0,1* | 12+8 | Apache-2.0, права компонентов отдельно |
| IlyaGusev/gazeta default/train | ru_gazeta 0 | 10 | срочно уточнять разрешение, ограничения первичного источника |
| allenai/c4 ru/train + en/train | ru_c4 0,1*, en_c4 0,1* | 10+10+10+10 | ODC-BY упаковки/data base не очищает underlying веб-права |
| d0rj/samsum-ru default/train | ru_samsum 0* | 2.5 | upstream NC/ND, перевод/разрешения |
| d0rj/dialogsum-ru default/train | ru_dialogsum 0* | 2.5 | MIT карточки vs upstream NC/SA, отдельное разрешение/проверка |
| OpenAssistant/oasst2 default/train | oasst2 0 | 7 | Apache-2.0 декларация, сообщения/PII |
| knkarthick/dialogsum default/train | en_dialogsum 0 | 3 | NC/SA upstream, проверить права |
| knkarthick/samsum default/train | en_samsum 0* | 3 | NC/ND upstream, проверить права |
| HuggingFaceH4/ultrachat_200k default/train_sft | en_ultrachat 0,1* | 10+10 | MIT declaration, upstream/generated rights |
| Skylion007/openwebtext plain_text/train | en_openwebtext 0,1* | 10+6 | CC0 упаковки, не всех исходных веб-текстов |

* optional. 82M planned mandatory + 58M optional = 140M maximum sum of configured budgets (not actual count; whole-document overshoot/skip possible). Оценка «~120M» переписки не является статистикой. **Ни один ряд таблицы не подтверждён именно в V2.** Девять shard0 были реально приняты Stage13 и T9NG по прежним доказательствам, но это другие артефакты. Права здесь — условный triage если источник окажется использован; не новое юридическое заключение и не доказательство лицензии исторической ревизии.

## 4. Почему даже нахождение двух cache files не закроет всю цепочку

Новое конкретное ограничение из точного trainer: 292–336 `download_file` принимает уже существующий файл по условию size>=100000, без сверки SHA или revision. 811–818 строит temporary active_sources только по успешности операции; 898–966 выводит per-source token/doc/skip counts в stdout. 968–984 `vocab.json` сохраняет только words, ru_count, en_count, counts; packed NPZ только tokens/doc_starts/doc_langs, без ID source per document, upstream hashes/revisions или active_sources. 1974–1981 `arch_meta` содержит только dimensions; 1896–1913 last checkpoint не привязывает hash cache; 2163–2178 `best_model.pt` field source = raw/ema (вариант весов, **не** источник датасета). 2083–2116 resume проверяет лишь архитектуру, не fingerprint tokenizer/corpus. Экспорт 2313–2320 выбирает best state, если оно имеется. Поэтому подлинный V2 cache с совпавшим ordered vocab подтвердил бы часть цепочки, checkpoint + независимый numerical/export match — ещё часть; для rights lineage всё равно нужен первичный per-source preparation stdout и точный список байтов/ревизий (либо иной подлинный provenance manifest), а не только веса.

**Оценка звеньев:**

- exact trainer/ZIP и final quantized export → shipped: **подтверждено**, SHA выше + сохранённый parity 21fc1695da21620ff2165b300841a27f16dd40222484e5ead7fc0b602473aa72 и ранее независимый numerical parity.
- prepared cache → завершившийся V2 run: **сильное частичное свидетельство** E16 exec27/28 и код cache hit. Неизвестны historical bytes, identity, actual sources.
- input shards → V2 cache: **не подтверждено**, нет actual logs/shard hashes/revisions/accepted records. Конфигурация 18 members и прошлые Stage13/T9NG не заменяют это.
- конкретный resume/best checkpoint → V2 export: **не подтверждено** fp32 bytes/hash/actual restore; флаг не доказательство. Прямая несовместимая Stage13 исключена.
- **Можно ли избежать переобучения?** Только если появится аутентичная фактическая цепочка и будут отдельно подтверждены права на все реально использованные данные, включая indirect dependencies. На сегодня уверенно избегать retraining нельзя; старые веса в замороженном benchmark, при отсутствии lineage — новый разрешённый clean corpus и clean retraining без наследования неизвестного checkpoint. Не считать находку одного checkpoint или SHA лицензией.

Поиск остановлен: конкретные локальные зацепки исчерпаны, базы чатов не содержат скрытых дополнительных шагов, кеш/метаданные отсутствуют в проверенных местах. Не предпринимать опасное восстановление удалённых данных и не повторять общий аудит.
