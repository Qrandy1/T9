# T9 clean-corpus actual-use registry (v1)

**Статус:** проект отдельного реестра фактических входов и результатов для следующего разрешённого цикла P0-04, база T9 `6cd999906db2d96218af733d7e5e5668f030fcc0`. Не интегрирован в действующий тренер, не восстановление исторического lineage и не основание объявить текущие словари/вес разрешёнными. Здесь нет реального корпуса, модели, пользовательского текста или нового обучения. Все примеры и «approved»-решения в fixture заведомо вымышленные.

Связанные материалы: [основной roadmap](../../docs/CLEAN_CORPUS_ROADMAP.md), [исторический аудит](../../docs/RELEASE_TRAINING_PROVENANCE_AUDIT.md), [release lock](../../docs/RELEASE_PROVENANCE_LOCK.json). Release lock проверяет поставляемые ресурсы; этот реестр дополняет его цепочкой входов/этапов фактического запуска. Совпадение хэша не является разрешением на использование.

## Запуск (с корня репозитория)

Требуется Python 3.9+ (только standard library; `jsonschema` — необязательная дополнительная проверка структурной схемы). Никаких сетевых запросов, установки пакетов, импорта тренера или `torch.load`.

```sh
# Только схема и семантика заявленного графа; отсутствие файлов не проверяется.
python -B research/clean-corpus-registry/validate_registry.py \
  research/clean-corpus-registry/example.synthetic.json --schema-only --allow-synthetic

# Полная проверка нового синтетического snapshot вне репозитория.
tmp=$(mktemp -d)
python -B research/clean-corpus-registry/make_synthetic_fixture.py --root "$tmp/example"
python -B research/clean-corpus-registry/validate_registry.py \
  "$tmp/example/registry.json" --verify-files --root "$tmp/example" --allow-synthetic

# Синтетические позитивные/негативные проверки (временный каталог у каждого теста).
python -B research/clean-corpus-registry/test_validate_registry.py
```

Генератор отказывается переписывать существующий каталог. После проверки временный fixture можно удалить. Пример `example.synthetic.json` хранит только вымышленные метаданные; его evidence-файлы создаются во временном каталоге генератором, не поставляются в репозитории. Для реального разрешённого запуска в будущем:

```sh
python -B research/clean-corpus-registry/validate_registry.py \
  /trusted/run/registry.json --schema-only
python -B research/clean-corpus-registry/validate_registry.py \
  /trusted/run/registry.json --verify-files --root /trusted/run
```

- `--schema-only`: проверяет версию, форму полей, ссылки/порядок этапов, заявленные права и агрегаты, выводит `SCHEMA-ONLY … file_bytes_not_checked`. Не читает evidence-файлы, не проверяет содержимое sidecar и **не подтверждает** даже их наличие.
- `--verify-files`: дополнительно потоково считает SHA-256 и размер **каждого объявленного файла**, проверяет согласованность evidence JSON, числового NPZ, cache/checkpoint/export и M2. Вывод `FILES-VERIFIED` означает только пройденные технические проверки. Выводит SHA-256 канонического JSON реестра (ключи сортированы, компактный UTF-8), отличный от SHA-256 форматированного файла.
- Режимы взаимоисключающие и обязательные. `--root` нужен только для `--verify-files`; `--allow-synthetic` требуется даже для структурной проверки примера. Пример выводится с префиксом `SYNTHETIC-`. Код 0 — проверки режима прошли, 1 — реестр/свидетельство отклонены, 2 — неверная CLI-команда.
- `registry.schema.json` — опубликованная структурная схема Draft 2020-12. Самодостаточный валидатор реализует структурные и дополнительные межобъектные/file-level ограничения без зависимости от стороннего schema engine. Одна лишь стандартная проверка JSON Schema не заменяет CLI.
- Реальный snapshot должен быть закрытым, неизменяемым на время проверки и принадлежать проверяющему. Валидатор запрещает escape/абсолютные/Windows-алиасные пути, symlink, hardlink и не-regular files (на POSIX — descriptor-relative `O_NOFOLLOW`; на платформе без `openat` проверяются reparse points, resolved ancestry и метаданные, всё равно нужен доверенный неизменяемый snapshot). Не запускать на конкурентно изменяемом/враждебном каталоге.

## Контракт фактического запуска

### Версия, состояние, файлы и контекст

`schema_version: 1`, `state: complete`, уникальный `run_id`, UTC начало/окончание/дата формирования реестра. Незавершённый или только запланированный цикл не проходит этот actual-use gate. Планируемые источники и объёмы хранятся отдельно в roadmap, не в `uses`.

`purpose`: `synthetic` (только явный fixture), `pilot` (внутренняя подготовка: не допускает `release_outputs`), `release_candidate` (хотя бы один объявленный распространяемый артефакт, все права и условия его полного lineage разрешены). `release_candidate` проверяет **объявленные** outputs этого запуска, не все файлы пакета расширения; package gate остаётся отдельным.

`files[]`: уникальные `id`, относительный POSIX `path`, `role`, `classification`, точное число байтов и lower-case SHA-256. Сырые шарды/артефакты реального запуска имеют classification `approved_nonpersonal` после документированного review. Это заявление ответственного лица, не автоматический PII classifier. `public_evidence` и `restricted_evidence` — метаданные источников/прав/контракта; не смешивать реальные и synthetic файлы. Все file entries должны использоваться одним из полей реестра; произвольные неописанные content inputs не допустимы в графе.

`run_context`: immutable Git commit, подтверждение clean checkout, seed и ссылки на SHA-256 файлов:
- code manifest (хэши именно использованных исходников builder/extractor/trainer и dependency locks, либо byte-exact archive кода; сверка с Git независимым проверяющим);
- config (точные source selection, языковые/доменные квоты, budgets, повторения, веса, аргументы, отбор/фильтры), tokenizer & normalization (версия, спецтокены, правила Unicode и разметки), environment (версии Python/библиотек/ОС/архитектуры; позже GPU/CUDA и детерминизм), admission policy (allowlist, исключения, дедуп, rights/privacy gates);
- decontamination (только hashes разрешённых benchmark inputs, policy и явный `closed_release_test_accessed: false`). Четыре пути из текущего `compute_decontam_filter_hash` проверяются в штатном порядке: `scripts/benchmark_ksr.js`, `scripts/benchmark_predict.js`, `scripts/holdout/ksr.json`, `scripts/holdout/predict.json` (DEV и существующая validation, не закрытый RELEASE_TEST). Хэшируется `path + LF + sha256 + LF` для каждого. Отсутствие входа не считается подтверждённой чистотой. Сам закрытый RELEASE_TEST никогда не нужен реестру; его содержимое/хэши не используются при подборе корпуса.
Код/конфигурация/окружение/политики фиксируются до подготовки, а stage reports связывают их хэши с каждым фактическим этапом.

### Источники и shard-level admission

`sources[]`: отдельный источник и заявленный издатель/версия с первичным `primary_url`, immutable `revision` (`git-sha1`, `git-sha256` либо `sha256`) и файл `source_snapshot`. Замороженный snapshot — точные исходные bytes архивного релиза **или** pin-метаданные/машиночитаемый release manifest издателя, содержащий доказательство конкретной редакции, имена и хэши файлов; явно описать тип в snapshot, не выдавать хэш метаданных за хэш архива. При `revision.kind=sha256` значение равно хэшу именно этого snapshot. Провайдер без Git может использовать byte-addressed snapshot + точные SHA каждого фактического сырого шарда. URL не заменяет pin/byte hash. Registry проверяет их согласованность внутри evidence, но не делает сетевых запросов и не доказывает публикацию upstream. При отсутствии версии/ревизии для **исключённого** кандидата допустимы явные `revision={kind:"unresolved",value:null}`, `version:null`, `primary_url:null`, а snapshot — хэшированное свидетельство отказа, не фиктивный SHA неизвестного релиза. Допуск такого источника исключён.

`license`: явный идентификатор SPDX/expression с версией либо `LicenseRef-…` для конкретного custom grant/PD evidence (не переименовывать public domain или custom grant в CC0). Для unversioned licenses указать `unversioned` и сохранить точные primary evidence bytes/URL и SHA-256 в `files`. `NOASSERTION` / null version / отсутствие primary evidence допустимы только для исключённого материала. Синтаксис SPDX исчерпывающе не разбирается, права из текста идентификатора не выводятся. Запись должна исходить от первичного правообладателя или доказанной цепочки, не от неподтверждённого зеркала.

`rights`: роль принявшего решение, UTC до начала использования, отдельные решения `approved|blocked|unresolved|not_applicable` для всех полей `scopes`. Наличие чистого SPDX заголовка не разрешает составление датасета, обучение и распространение производных по умолчанию:

| Scope | Предмет отдельного решения |
|---|---|
| text_use / dataset_assembly | Исходные тексты или лексическая база, извлечение и сборка/преобразование |
| cache_storage | Хранение рабочей копии/индексов, не их распространение |
| dictionary_derivation / morphology_derivation / ngram_derivation | Конкретные производные словари, морфология и статистики |
| model_training | Обучение и входы, в том числе косвенные словарные, N-граммные и морфологические зависимости |
| dictionary_distribution / morphology_distribution / ngram_distribution / weights_distribution | Распространение каждого выходного типа в заявленном релизном контексте |
| dataset_distribution | Отдельное право на распространение корпуса/кэша; в v1 реестра корпус и кэш не могут быть release outputs |

Отдельные upstream rights и privacy review обязательны для допуска; pending obligations (атрибуция, ShareAlike, лицензия ресурсов, условия контракта) блокируют допуск, пока не выполнены применимые условия. Указываются сами обязательства и состояние `satisfied|pending|none`, evidence копия решения. Decision sidecar связывает source ID/версию/revision/snapshot hash, точные primary license evidence SHA, роли/время/решения и записи об обязательствах. Это запись **человеческого** решения и evidence integrity, а не автоматическое решение права или подтверждение его автора.

`shards[]`: ID источника, конкретный неизменяемый member/path, один disposition:
- `admitted`: `reason_code=approved_processed`, file ref к сырым bytes (конкретный SHA-256, размер), запись фактической обработки хотя бы в одном этапе. Два admitted shards с одним SHA-256 не допускаются (дублирование байтов). Одинаковый контент после преобразований или частичные совпадения этим не обнаруживаются; для них нужен отдельный audited dedup.
- `excluded`: `file:null`, reason_code `rights_blocked`, `privacy_blocked`, `unavailable_optional`, `hash_mismatch_rejected`, `not_selected`, `duplicate_rejected` и конкретная причина. Не скачивать/хранить отвергнутые материалы в snapshot. Если разрешённый shard фактически обрабатывался, но дал 0 допустимых токенов, он остаётся admitted с `processed_zero` в конкретном этапе; не прятать случившийся доступ за исключением.
- `neural_input`: null или точная соответствующая строка configured M2 `corpus_sources` (`name, url, kind, token_budget, repeat`) в конфигурационном порядке `shards[]`. URL — исходный провайдерский pin (для Git содержит полный revision; очевидные mutable paths нельзя), впоследствии локальный offline adapter читает объявленный file по SHA; это **не инструкция скачивать URL текущим тренером**. Исключённый shard не может остаться в конфигурации, кроме разрешённого `unavailable_optional`, для которого до запуска всё равно проверены права. Configured list не подменяет actual admission; admitted counted sequence обеих neural preparation phases связывается с ним.

### Граф этапов и actual counters

`stages[]` — топологически упорядоченная история. `inputs` — только admitted raw files или ранее произведённые content outputs; одна запись file не может иметь двух producers. Все raw file refs в конкретном этапе соответствуют 1:1 `uses[]` **в порядке обработки**. Не забывать прямые сторонние входы, в т.ч. морфологическую базу pymorphy (как отдельный разрешённый raw reference shard или доказанный ранее построенный morphology input). Для всех выходов transitively проверяются необходимые scopes **всех** предков, а не только непосредственного текста. Шесть словарных входов + выбранный эффективный N-gram input для neural M2 должны присутствовать с точными хэшами либо быть явно отмечены штатным `<missing>` для реально отсутствующего optional input. Старый fallback не выдаётся за использованный.

| `kind` | `unit` у counted shard | Значение и необходимые выходы |
|---|---|---|
| dictionary_build | lexical_tokens | Фактические обработанные/принятые лексические элементы, не исходные заявленные частоты; dictionary outputs |
| morphology_build | lexical_tokens | Фактические лексические элементы для morphology; зависит от dictionary |
| ngram_build | ngram_valid_tokens | Принятые валидные словарные токены (не weighted counts), ngram outputs; dictionary + morphology/reference |
| neural_vocab_scan | vocab_scan_tokens | Длины принятых очищенных предложений первого прохода (текущий `seen += len(s)`, до фильтрации частот по словарю); ordered vocab evidence |
| neural_tokenize | packed_token_ids | Фактические сохранённые IDs, включая BOS/COMMA/NUM/UNK; cache vocab, trainer cache manifest и packed NPZ. Языковые счётчики — **метки документа** RU/EN, не алфавит каждого токена; code-switching возможен |
| neural_train | — | Frozen cache → checkpoint и checkpoint evidence; токены подготовки не считаются заново в эпохах |
| neural_export | — | Exact checkpoint + cache vocab → конечный gzip export и его штатный export manifest |

Каждый прямой reference shard (например, морфологический lookup) имеет `role: reference`, `unit: reference_lookups` и учитывается отдельно, не складывается с corpus tokens. `uses[]` требует `measurement: actual`, `status: contributed|processed_zero`, `coverage: full|prefix|sample`, точные tokens по RU/EN/other и total; `records_seen` — сколько физических посещений извлечённых документов/лексических records, `unique_records_seen` — сколько различных стабильных ordinal records внутри **этого** шарда/прохода, `records_contributing` — сколько посещений дали хотя бы один counted/lookup элемент. Если токенов 0, contributing тоже 0. Повторения обозначены `repeat`; weighting хранится положительной десятичной строкой `weight`. `token_budget` — конфигурационное ограничение, null при отсутствии, не измерение; последний документ может превысить бюджет. `totals` суммируются по отдельной единице; per-shard uniques в сумме **не** глобальная дедупликация. Нельзя складывать vocab scan, tokenization, dictionary, N-gram и epochs/repeats в «уникальный объём» корпуса.

На каждый фактический shard/stage нужен `selection_manifest`: run/stage/shard ID, raw SHA, coverage/budget/repeat/weight, record counts, `order_rule` (детерминированная версия отбора и порядка), `ordinal_stream_sha256` точной последовательности record ordinals/групп исходных ordinal ranges, repeat index и outcome (канонические JSONL записи + LF; **не** текст/слова, URL или ID пользователя). Будущий instrumentation должен формировать digest потоково с actual processing, сохранять привязку к code/config и при независимом повторе пересчитывать его в таком же порядке. Валидатор сверяет хэш и метаданные этого sidecar, не воспроизводит отбор из сырого корпуса.

На каждый stage нужен отдельный `stage_report` actual run observation: run/stage IDs, kind, exact run context с SHA, входные/выходные file refs и SHA, selection refs/SHA, actual uses и их totals. Подлинность фактических счётчиков требует audited instrumentation/оператора; не заполнять их руками по модельному бюджету или чужому старому логу. Исторический `CORPUS_SOURCES` — не список использованных шардов.

### Сверка текущего формата trainer cache / export

Существующий `scripts/train_neural_lm.py` на закреплённой базе не пишет этот внешний реестр. Для последующего разрешённого цикла instrumentation/runner должен создать независимые sidecars, не импортируя незнакомые модели и не используя чужую историческую cache. Точный ordered words UTF-8 + LF evidence (хэш совпадает с текущим `compute_vocab_order_hash`) связывает первый/второй проходы с `vocab.json`. Обязательны `cache_manifest.json`, `corpus_packed.npz`:
- проверяется текущий M2 protocol 2, normalization `fold_ru_v1_token_scan_v2`, exact canonical inputs manifest SHA, special tokens, corpus_scale и vocabulary partition;
- exact configured source rows в M2 и actual admitted order/repeat, stage token budget для первого прохода `int(token_budget * scale * 0.45)`, для второго `int(token_budget * scale)`; `scale` фиксируется до 6 знаков. Изменение протокола/алгоритма в будущем требует нового явного контракта валидатора, не обхода проверки;
- все шесть reference hashes и выбранный `ngram_priority_input` должны совпасть с exact lineage обоих этапов; M2 старой формы без N-gram поля отклоняется;
- NPZ читается как ZIP строго с тремя numeric NPY arrays; без NumPy pickle и без чтения исходного текста. Проверяются размеры/dtype/shape, реальные doc offsets/lang tags, stream bytes всех token IDs, гистограмма (bounded uint16) и ID bounds. Packed total/document-language token counts и число документов сравниваются с actual tokenization aggregates. `vocab.json.counts` должен равняться фактической histogram + 1 (сглаживание текущего тренера), а не только длине массива;
- внешний `checkpoint_manifest` связывает exact checkpoint SHA, run ID, M2 protocol/input-manifest/vocab-order digest и три cache file hashes. Это **новый sidecar** для будущего запуска (не попытка читать pickle). Stage report также связывает эти файлы и config/env;
- штатный export `*.manifest.json`: gzip SHA, размер/имя, protocol и vocab order/partition соответствуют exact snapshot. Готовый gzip hash и graph ancestry подтверждают связь записей, но не математическое происхождение или качество весов.

`release_outputs` может ссылаться только на generated dictionary/morphology/ngram/weights. Не поставлять raw shard, packed cache, checkpoint, review evidence или benchmark input. Реальные записи/файлы могут содержать ограничения на распространение и служебные сведения: сохранять в контролируемом хранилище, публично только разрешённый минимальный evidence/credits, никогда не включать приватные данные или ссылки с токенами доступа.

## Границы проверки и следующая приёмка

**PASS не уравнивается с юридическим разрешением, доказанной полнотой corpus discovery, отсутствием персональных данных или release approval.** Протокол доверяет проверенной human review и честной instrumentation; не устанавливает, что указанный первичный URL действительно выдаёт эти bytes, что license text применим ко всем документам, что не было незадекларированных входов, что decision author уполномочен, что запрещённые тексты не были прочитаны, или что реальные веса следуют из заявленного checkpoint. Не сканирует все лишние файлы корня (проверяет все **объявленные**), не даёт правовой оценки ShareAlike/data/model-weights и не проверяет seed/детерминизм модели численно. Не выводит права из корпуса, модели или лицензии кода.

Последующий разрешённый цикл: сначала заморозить primary rights/attribution, точные редакции, privacy review и allowlist, затем получать только разрешённые byte-addressed shards в чистый offline-by-default run. До actual processing снять snapshot кода, config, tokenizer/environment, admission/decontamination policy; вести audit provenance для всех прямых/косвенных входов без закрытых примеров. Запускать в изолированном sandbox с read-allowlist, без старого corpus/cache/checkpoint, незаявленных исходников и сети на этапе подготовки/обучения. Сформировать sidecars самим инструментом при обработке, журналировать ошибки/optional skips (не удалять неудачные попытки), заморозить snapshot и выполнить `--verify-files` независимым агентом. Сопоставить результаты с реальной конфигурацией/логами и отдельно подтвердить права/обязательства, качество/dedup/PII и отсутствие train/validation leakage. Закрытая приёмка только после заморозки критериев и кандидата независимым держателем теста; не подстраивать корпус по закрытым результатам. Release package/provenance gates остаются обязательными.

## Результаты текущей изолированной проверки

- Synthetic schema-only, synthetic file verification: PASS, 50 локально сгенерированных evidence files / 38 949 bytes, canonical fixture SHA-256 `325865077f5355fe753f36d5d2226449f1147055ac478d430941c4d7a69f33e7`.
- `python -B research/clean-corpus-registry/test_validate_registry.py`: **64/64 PASS** в облаке, including optional draft 2020-12 check. Негативные тесты: legacy M2/effective N-gram, packed token counts/IDs/vocab histogram, checkpoint/export lineage, missing/duplicate/excluded shards, unresolved/conditional rights, timing, tamper with rehashed sidecars, path traversal/symlink/hardlink/FIFO, synthetic separation, no closed release test access flag.
- Не скачивались реальные источники и не выполнялось обучение, не менялись trainer/runtime/weights/dictionaries/benchmarks. Проверка реальных corpus artifacts и authenticity/rights decisions остаётся отдельным будущим блокером.
