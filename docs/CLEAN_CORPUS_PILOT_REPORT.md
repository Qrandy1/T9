# T9 v1.0 — G1–G3: технический пилот чистого корпуса (synthetic only)

**24.12.2026 • база `feature/dot-clean-corpus-roadmap@238bb550b74224400c3ff9ffb8433b5028cfbf1a` • ветка `feature/dot-clean-corpus-pilot`. P0-04 остаётся открытым, релиз NO-GO.**

Проверен отдельный CPU-only прототип, а не новый источник права, статистическая реплика исторического корпуса или готовая модель. Все исходные тексты в этом запуске написаны специально для маленького вымышленного fixture, все source/license/reviewer decisions в нём **заведомо синтетические**. Реальные корпуса не скачивались и не использовались; закрытые примеры и `RELEASE_TEST` не читались, исторические наборы и запрещённая исследовательская ветка не использованы. Trainer/runtime, данные, веса, словари, версии, пороги, benchmark inputs и release provenance lock не изменялись. Полноценное обучение, даже штатный `--prepare-only` старого тренера, не запускалось. Реально существующие релизные ресурсы хэшировались/копировались лишь в отдельной проверке состава неизменённого пакета, **не** в пайплайне подготовки.

Входы задачи: [CLEAN_CORPUS_ROADMAP](CLEAN_CORPUS_ROADMAP.md), [TRAINING_PROTOCOL](../scripts/TRAINING_PROTOCOL.md), [registry v1](../research/clean-corpus-registry/README.md). Новый изолированный инструмент, команды и тесты: [research/clean-corpus-pilot](../research/clean-corpus-pilot/README.md). Все runtime-совместимые файлы генерируются только вне checkout, в временном дереве результата; не коммитятся ни корпуса, ни бинарные ресурсы, ни готовые receipts.

## 1. Архитектура и границы G1–G3

| Этап / файл | Что действительно выполняется | Что **не** утверждается |
|---|---|---|
| G1 `intake.py` | Строгий локальный manifest, полное preflight разрешений, exact revision/member/bytes/SHA-256, bound evidence, secure open, проверка и наблюдение всех фактически прочитанных шардов | Нет real mode, проверки права обладателем, внешнего скачивания или универсального data loader |
| G2 `preprocess.py` | Строгая воспроизводимая лексическая нормализация RU/EN, счётчики решений, exact/near dedup, транзитивные семейства, split & quotas до G3 | Не production tokenizer/decontam, не доказательство отсутствия всех PII, не масштабируемый корпусный обработчик |
| G3 `artifacts.py` | Train-only словари и наблюдаемые словоформы, точные N-граммные counts, T9NG v2 wire output, упорядоченный входной vocab | Нет вероятностной калибровки/smoothing production, VO/POS/T9RM, весов, embeddings, packed cache или export |
| Receipts `receipts.py` | Actual observations, hash/code/config/toolchain, граф зависимостей, replay, связь с проверками registry v1 и prepare-проекция M2 | Не полный release registry и не native training/cache/resume receipt |
| Runner `run_pilot.py` | Только synthetic opt-in, проверяемое immutable evidence, частичный сбой/retry и no-replace publication, строгий verify/reuse | Не исполняет тренер, не получает реальные источники, не вносит данные в пакет |

### G1 — offline fail-closed admission

`prepare` сначала требует явный `--allow-synthetic`, проверяет фиксированные внешние пути input/output (не checkout, не его предок, не друг внутри друга), отклоняет symlink/parent traversal. Сначала допускается чтение только `manifest.json`: проверяются schema, synthetic purpose, полный набор прав и scopes, source/shard keys, точные относительные пути, уникальные ID/member/hash, лимиты и полный inventory. При заблокированной/неопределённой области или ошибке **любого** источника отказ до открытия любого сырого шарда. Затем проверяются точные метаданные всех источников: неизменяемая revision по SHA-256 member snapshot, каждый member+байты+хэш, license evidence marker и решение, привязанное к ревизии, scope, upstream/privacy review и obligations. Лишь после этого открываются raw JSONL; точные байты проверяются по SHA-256 и размеру, протокол использует эти уже проверенные in-memory bytes, а не повторное чтение непроверенного пути.

Считывание через POSIX descriptor-relative `openat/O_NOFOLLOW` от pinned root/ancestor, nonblocking и проверку regular file/nlink (нет hardlink/FIFO/symlink), `fstat` до/после, строгий JSON (нет duplicate keys/nonfinite), безопасный `os.open` без произвольного manifest path, точный inventory без discovery/fallback. Повторный intake перед и после publication/reuse отсеивает выявленную замену входов. В `manifest.shards` `admitted/approved_processed` — **синтетическая декларация предполагаемого допуска**, не готовое фактическое свидетельство; actual observations выдаются только после проверенных чтений, G2/G3 receipts после фактического выполнения. При ошибке intake не возвращает snapshot, не подставляет «успешный» шард. Прямой receipt-helper также заново проверяет metadata+scopes, member/license/decision binding и считает записи по уже проверенным raw bytes, не доверяет указанному флагу в памяти.

Текущие жёсткие bounds: manifest/evidence до 2 MiB каждый, shard до 8 MiB, total intake до 32 MiB, до 100k records на приёме и G2 до 2k документов/2M суммарных символов. Это размер маленького прототипа, не архитектура загрузки A/B/C. Учёт времени прав/версия fixture воспроизводимы, synthetic marker не является лицензией. CLI не принимает real-data purpose/обычные source declarations при любом `--allow-synthetic`; происхождение именно вымышленных строк в fixture известно из исходника, но одна самостоятельно объявленная метка `synthetic` не доказывает авторство/неперсональность стороннего текста. Обязательно доверенное управление входом, не использовать генератор на чужих материалах.

### G2 — сначала семейства и split, потом статистика

- NFC, case lowercase, RU `ё`→`е`, унификация ограниченного набора апострофов/дефисов; только RU/EN лексические формы длиной ≤28. Строгий фильтр управляющих/неподдерживаемых букв, подозрительных идентификаторов/разметки/URL; не пытаться «очистить» предположительно личный текст. Короткие предложения (<3 слов), недостаток заявленного алфавита (≥2 и ≥50%), неподдерживаемые токены/числа/разрывы учитываются отдельными причинами. Границы пунктуации и пропуски не склеиваются в ложную N-грамму. Счётчики обозначают фактически принятые **лексические** токены, не bytes, raw words или packed IDs. Отдельно агрегаты исключений документа и normalization drops (по shard и source).
- Exact dedup по точной нормализованной последовательности токенов; near-duplicate: Jaccard множеств триграмм по лексической последовательности ≥4/5, целочисленная проверка, all-pairs в жёстких pilot bounds. Учитывается транзитивное объединение exact/near edges и исходных declared family IDs, до назначения split. Детерминированный представитель duplicate-component; обычные различные версии семейства остаются в одном split. SHA-ranked component IDs с seed=202601, validation_percent=35 по числу групп; без распределения окон до split. Нельзя делить, повторять или «добирать» части групп ради квоты. Контроль disjoint family/component IDs и уникальности scoped record identities, exact/near across splits. Отдельные G2 `blocked_5grams` принимают только явные SHA-256 синтетических нормализованных пятиграмм; проверено на synthetic, не читались production DEV/VALIDATION и закрытые примеры. Истинная product decontamination остаётся gate перед реальными данными.
- Runner задаёт explicit minima/maxima на каждый язык (train 60–180, internal_val 20–120 лексических токенов RU и EN независимо) и не запускает артефакты при shortfall/empty split. `neural_input.token_budget` также жёсткий cap на фактическую сумму train+internal_val accepted lexical tokens конкретного шарда, без overshoot/repeat. Эти цифры — логические квоты специально для маленького fixture, не 55:45 план реального корпуса.

### G3 — чистые наблюдаемые зависимости

Используются только маркированные `train` строки, проверяется согласованность split, identities, script и токенов. Словари `ru_dict.txt.gz` / `en_dict.txt.gz` — UTF-8 `word count`, deterministic sort (частота DESC, слово ASC); `word_forms.json` — observed form, occurrence count, document frequency. Не старые белые списки/частоты, не морфологическое восстановление. Общий train-only подсчёт и отдельные фактические проходы dictionary/N-gram/vocab сверяются. Raw `ngram_counts.json` — только последовательные совместимые слова в lexical run и одном алфавите, без перехода через punctuation/drop/другой язык; раздельные exact occurrence/types. Из них deterministic T9NG v2 CSR gzip с ограничением successors ≤255 и 850 KiB fail-closed; независимый тест декодировал новые байты непосредственно неизменённым JS T9NG parser из `src/engine/04e_binary_ngrams.js` (сам parser + standalone byte helpers, не production data/engine initialization). Структура v2 подтверждена, но веса здесь квантованные **сырые** counts, не production KN/PMI/другие smoothed scores, `vo_entries=0`; не устанавливать в runtime.

`vocab_order.txt` — 5 native special tokens + RU/EN partitions (caps 38 000/21 995, без наполнения неизвестными словами). Score-formula аналогична текущей `2*count + 1.2*sqrt(freq) + 250` при наличии слова в именно emitted N-gram binary, но обе счётные составляющие взяты из свежего train-only корпуса. No legacy overlays, modern/slang, bigrams/starter, embeddings, weights, fallback, model fitting; absent resources не выдаются за пустые «разрешённые» релизные файлы. Словоформы не являются `ru_morph.bin.gz` и не дают морфологическую сертификацию. Id-order SHA-256 соответствует функции native M2 `compute_vocab_order_hash` (отдельный тест AST-изолированного чистого helper из неизменённого trainer source, без импорта/запуска тренера).

## 2. Actual-use, registry и prepare fingerprint

В этой фазе `receipts.json` формируется только из фактически возвращённых G1–G3 structured observations и materialized artifacts. Exact graph содержит source/member/source snapshot/rights evidence hashes, `code-manifest.json` observed SHA каждого разрешённого исходника/схемы/протокола и toolchain, строго зафиксированный JSON config, normalized train & internal-val & decisions hashes, само значение и SHA каждой зависимости каждого артефакта, per-shard `records_seen`, `records_contributing`, реальные lexical/NG valid/vocab scan counts. `evidence/train.json` и `internal-val.json` отдельные вершины; артефакты зависят от train, а не val. Evidence inputs — copied immutable synthetic bytes. Не используются estimates или configured token_budget как замена actual counts; admitted shard, не участвовавший в train, явно отделён. 3 units actual-use не суммировать в «уникальные токены обучения». Кодовый манифест вычисляет действительные on-disk hashes исходников нового инструмента, validator/schema и trainer **source file** + training protocol (чтение исходника как metadata, не trainer import). Base SHA — точный родитель этой ветки, не ложная аттестация того, что непроверенный процесс запустил конкретный clean commit. Файлы кода должны быть доверенно заморожены перед запуском; fresh-process verify воспроизводит результат по текущим SHA, но это не доказательство исполнения перед лицом злонамеренного same-UID редактора кода.

Verifier использует реальный существующий `validate_registry.py`: `EvidenceRoot`, `relative_path`, `strict_json`, `canonical`, `expected_decision`, `counts`, `aggregate` и другие проверки. Затем phase-specific проверка перечитывает сначала метаданные и G1 gates (до raw/derived corpus reads), воспроизводит G2 split/decisions/counters, G3 в новом temp, сравнивает каждый output hash/count и DAG; final identity snapshots (dev/inode/mode/nlink/size/mtime/ctime), no-follow/fstat и повторная сверка всех файлов, включая сам receipt. Отдельные strict-v1 проверки отвергают этот **незавершённый** G1–G3 набор как полноценный training/packaging record. Не добавлен «успешный» фальшивый v1 checkpoint/export.

`evidence/m2-prepare.json` — отдельно именованная `t9-clean-prepare-m2-projection-v1`, canonical JSON digest: реальные admitted rows/revisions/raw hashes/scopes и configured source descriptors, config+code+train+val+decisions, dictionary hashes и явное `<missing>` для несуществующих overlays, фактический выбранный T9NG binary, exact special/vocab-order SHA, caps. Production protocol reference v2 сохранён, но `inputs_manifest_hash=null`, `corpus_scale=null`, `production_decontam_filter_hash=null`, `production_cache_compatible=false`: production filter inputs, packed corpus, training steps/checkpoint/resume/export не создавались. Prepare `cache_key` связывает input/config/code/M2 projection и observation graph. Не переносить его в `vocab.json`/checkpoint и не считать native M2 PASS. G4 обязан сформировать native M2 в новом инструментированном разрешённом цикле и полноценный v1 registry.

## 3. Transaction и проверка безопасности

`run_pilot.prepare()` работает в новой private `.partial-*` sibling directory и валидирует её до публикации. Поддерживаемый cloud Linux использует атомарный `renameat2(RENAME_NOREPLACE)`, pinned parent fd и проверку inode parent/stage до и после. Сверяются исходный snapshot и on-disk code до/после проверки; уже опубликованный результат дополнительно replay-валидируется и сравнивается cache key/identity. Cache hit в существующем target — **только** при fresh input replay и той же config/code/bytes/M2/DAG, затем повторной проверке источника. Аналогично при победителе конкурентного корректного prepare. Никакого refresh старого target или попытки принять частичную директорию.

Обычный injected сбой до публикации очищает свой staging, затем новый запуск возможен. Отказ при подмене stage/parent не удаляет чужой каталог; foreign mutation, обнаруженная уже после rename, оставляет подозрительный target для диагностики, но не возвращает успех и не позволит reuse без полной валидации. После аварийного kill может остаться неподтверждённый partial sibling, не считающийся результатом. Оператор выбирает новый output path или явно разбирает старый, а не автоматически затирает его. Используемые оператором корни и parent должны быть приватными/контролируемыми и неизменяемыми; это не абсолютная защита от злонамеренного same-UID процесса, подменяющего файлы после последней проверки, произвольных mount races или изменения кода между импортом и digest. Реальные входы будущего цикла требуют read-only/frozen workspace и независимой проверки.

Независимые отрицательные regressions покрывают: blocked rights (включая rehashed decision и late source, audit hook запрещает преждевременные raw/derived opens), неизвестный/незаявленный шард/дублированное имя/байты/record ID, traversal/symlink/hardlink/FIFO, позднюю замену input и receipt file, nofollow exclusive receipt writes (нет mkdir through symlink), только synthetic opt-in, нарушенные quotas и shard budget, exact/near family leakage, неверный `vocab_order`, rehashed artifact/M2/graph tampering, legacy directory/file/config injection, изменение input либо config, partial failure и retry, atomic no-replace при позднем occupied target, stage inode substitution и same-inode byte tampering before rename (postpublish отказ), source mutation при обычном reuse и при concurrent winner. Независимый audit hook в успешном прогоне запрещал network/socket и чтение фактических запрещённых/legacy путей; ошибок не возникло, декой-файлы в unrelated cwd не изменили результат. Это наблюдение выполненного синтетического теста, не внешнее security certification.

## 4. Воспроизведение и измеренные факты

Проверка в Linux x86_64, CPython 3.12.16 / Unicode 15.0.0 / zlib runtime 1.4, Node v24.24.0. Все действия только с synthetic temporary files; fixture не требует сети. Запустить из корня exact checkout:

```sh
P=research/clean-corpus-pilot
T=$(mktemp -d)
python -B "$P/run_pilot.py" make-synthetic --root "$T/input"
PYTHONHASHSEED=1 python -B "$P/run_pilot.py" prepare --input "$T/input" --output "$T/one" --allow-synthetic
PYTHONHASHSEED=842 python -B "$P/run_pilot.py" prepare --input "$T/input" --output "$T/two" --allow-synthetic
diff -r "$T/one" "$T/two"
python -B "$P/run_pilot.py" verify --output "$T/one" --allow-synthetic
python -B "$P/run_pilot.py" prepare --input "$T/input" --output "$T/one" --allow-synthetic
python -B -m unittest discover -s "$P" -p 'test_*.py' -v
python -B research/clean-corpus-registry/test_validate_registry.py
```

Фактически: `prepared`, `prepared`, `diff` exit 0 (полное дерево байт-в-байт), затем `verified`, `reused`. 25 файлов (24 graph nodes + canonical receipt), суммарно 129 064 bytes; 4 фактических шарда / 2 synthetic sources / 6 582 raw shard bytes, 32 records. 30 normalized candidate records; 26 retained after dedup, 24 connected families; 16 train families + 8 internal-val families, обе языковые квоты соблюдены. Никаких пересечений exact/near/declared family между выбранными splits.

| Shard | Фактически прочитано records / bytes | Train docs / lexical | Internal val docs / lexical | Исключено docs |
|---|---:|---:|---:|---:|
| ru-alpha | 6 / 1 557 | 6 / 77 | 0 / 0 | 0 |
| ru-beta | 10 / 2 410 | 4 / 49 | 3 / 41 | 3 |
| en-alpha | 6 / 1 022 | 5 / 80 | 1 / 18 | 0 |
| en-beta | 10 / 1 593 | 2 / 37 | 5 / 76 | 3 |
| **Всего** | **32 / 6 582** | **17 / 243** | **9 / 135** | **6** |

RU/EN accepted lexical train: **126 / 117** (обе train-квоты выполнены); internal-val: **41 / 94** (измерено около 30% RU, 70% EN, обе synthetic val-квоты выполнены, но это **не** сбалансированный 55:45 сплит и не evidence качества). Excluded: exact duplicates 2 records/27 normalized lexical tokens, near duplicates 2/31, no lexical tokens 2/0; 436 normalized lexical tokens reconciled = 243 + 135 + 58. Нулевые dropout reasons не означают их отсутствие в будущих источниках. Все G3 counters train-only: lexical 243, NG-valid 243, vocabulary scan 243 (разные actual-use units, 12 rows, не 729 уникальных токенов). 119 RU и 89 EN observed forms. Реальные counts: 209 bigram occurrences / 207 types; 175 trigram occurrences / 175 types; emitted T9NG 174 bi keys / 207 entries, 173 tri keys / 175 entries, 0 VO. Vocab 213 IDs = 5 special +119 RU +89 EN; без обучения.

| Изолированный файл `artifacts/` | Bytes | SHA-256 |
|---|---:|---|
| `ru_dict.txt.gz` | 783 | `b89956a7293bcbf06bb72e4b74105e75790d9d56fcbcc5fbcad7f1c97f8dcf74` |
| `en_dict.txt.gz` | 401 | `7c97ee677e6288feeefd934df4f82b093d49b228589e002a22063559f01fdd65` |
| `word_forms.json` | 4 288 | `e023a08f62fb0061afc3b604eae9603e582953cefd385757e258484ee0835736` |
| `ngram_counts.json` | 13 610 | `016604e9b1951d4e35c47c1f5ef9c4cb2f6cf445988f41af0562c16899b3aebc` |
| `ngrams.bin.gz` (prototype) | 2 318 | `1a61cfcde3bfda6771e770a69d74c5f37c54d27a41acddb732f32fab695713ca` |
| `vocab_order.txt` | 2 481 | `47f8cba34d3ee5096bfefa52ff4452e568920746534dc42cfd59ef079a0a7900` |

| Наблюдаемый digest (два полных запуска совпали) | SHA-256 |
|---|---|
| `input_digest` | `f4ba46d4f2497cf86a14e67c4c5a5b0a79965e56526dd8211e4dfa4b5fdce01f` |
| `config_digest` | `231718521e61c8e0e29a12b96c3583e33ac9a9d3e78db4125b933d6b8e8a8489` |
| `code_digest` | `acf2694d02279ff4a1d5bbe39ac641ce89901f1ea444a0b1464c76c4820bac6d` |
| `train_sha256` | `9b1701b240e575fda5c15966f689ba943509bffb70842862471e55c3f4289811` |
| `internal_val_sha256` | `dfe854be8c6d890d7bd48d72566a3feeae19dfdca292f9880d34c772d9372cd1` |
| `decisions_sha256` | `eba2b54cc6769896a43c7303af918ba0603d21f6025d444178585ddf2267632d` |
| `policy_sha256` | `09a757a2895f27d5a7bc595ba33993ad82b0bfafd82612dadc3955ea600bb55d` |
| `m2_prepare_digest` (не native M2) | `2297d34d3da039f4ecdd638da98a1dc340695c16ec5db0ae347a386827073a3d` |
| `cache_key` (prepare-only) | `ef29127004e1b2dec4fcc2a0a35c909514a05a0796e96d3dcc6f479f29b04f68` |
| whole `receipts.json` | `95980894559a76acf187ae6a841de52b36242f648dce07b01544151967b8dde3` |

Отдельный валидный variant (изменён только один изолированный accepted internal-val record, ID/family сохранены) изменил input/internal-val/cache/M2 fingerprints, но **train bytes и все 6 G3 artifact SHA**, включая vocab-order, остались прежними. Изменённый одобренный synthetic input или config не может reuse прошлую папку; обычная повреждённая копия input/output отвергается. Это положительная наблюдаемая проверка отсутствия утечки данного val-документа в G3, не гарантия decontamination на всех естественных данных.

## 5. Проверки (факты, не прогноз качества)

| Проверка | Результат |
|---|---|
| `test_intake.py` | 46/46 PASS |
| `test_preprocess.py` | 29/29 PASS |
| `test_artifacts.py` | 17/17 PASS, включая unchanged JS parser |
| `test_receipts.py` | 21/21 PASS, включая native vocab hash helper |
| независимый `test_runner_integration.py` | 32/32 PASS, 15.816 s, 0 skip |
| unified `unittest discover` | **145/145 PASS**, 16.384 s, 0 skip, exit 0 |
| существующий `test_validate_registry.py` | 64/64 PASS, 1.117 s |
| существующий `test_release_package.js` | 12/12 PASS |
| существующий `test_release_rehearsal.py` | 18/18 PASS |
| существующий `test_release_provenance.js` | 6/6 PASS |

В ходе независимого ревью воспроизведены и исправлены, затем повторно проверены: premature reading cached derived evidence до прав, локальный ID разных шардов ошибочно конфликтовал, output bytes/inode replacement между чтениями, mid-reuse source change, stage identity swap и postpublish content tampering, symlink-parent write side effect, forged direct-helper snapshot с изменённой scope/лицензией. Никаких grandfathered «зелёных» результатов по промежуточному коду; приведены финальные результаты.

### Независимая проверка неизменённого релизного пакета

Отдельный QA собрал **чистую** detached base `238bb550…` и кандидат (`npm ci` / locked cache offline где доступно, `node build.js all`, `node build.js check`); 4 root bundles synced, CSP/VM 10 JS PASS, файлы production не изменились. `check_release_package.js` strict: Firefox и Chrome **26/26** разрешённых runtime файлов, размер и inventory совпадают базе. `check_release_provenance.js --inventory-only` 12/12 PASS, строгие rights gates ожидаемо exit 1 (12 resource и 5 общих pending/blocked решений), не подменены synthetic receipt. `check_release_preflight.js --dist` на базе и кандидате ожидаемо exit 1 с теми же 6 version issues (UI `0.99` vs `0.9.9`), не исправлялись.

| Package / inventory | Bytes (runtime) | SHA-256 inventory |
|---|---:|---|
| Firefox | 14 764 564 | `3d1d503f7c9e15b66524959d168beccef3bbe818ac685435b7486f542c054578` |
| Chromium | 14 764 399 | `404831539ebff1da7a98d36048a54db945a1270ab8b1b865a8306998d3ef0d38` |

Local unsigned rehearsal (не публикация/подпись), `prepare_release_rehearsal.py --rehearsal --require-git` на **чистом локальном code-commit tree `2006d427914299dc5207feeef0398b63ca531b0a`**; `verify_release_rehearsal.py` с `--expected-commit --expected-tree` и независимым rebuild из пустого каталога распакованного source ZIP (без `.git`, прежних root bundles и node_modules, `npm ci --offline`, `node build.js all/check`) подтвердил **26/26 + 26/26 runtime + 62/62 AMO-source**. Все три archive hashes и exact entry names/bytes равны исходной базе. Ни pilot code/fixtures/evidence, ни `RELEASE_TEST`, ни исследовательские элементы в package inventory не попали. Tree code-commit указан вместо SHA локальной author/committer metadata; при публикации идентичность дерева и цепочка собственных коммитов проверяются отдельно. Второй коммит добавляет только этот отчёт и одну фактическую запись PLAN.

| Unsigned rehearsal local archive | Entries | SHA-256 (равно базе) |
|---|---:|---|
| Firefox XPI | 26 | `99cde1a5c43476ffd94f6c9d9e4a16a518b2d07df7d434e4e385dccb108642c2` |
| Chromium ZIP | 26 | `71a9f2b44da03976c206a4ab067d5c0b49ca8a92cde5e1ed24e0b30ced2f5bcb` |
| AMO source ZIP | 62 | `241218cc14d1ed1a3b9a7222ab74360d7b6f1f30ac295b2ff94ae28b117348b2` |

Ни benchmark измерения, ни весь Node-suite (может затронуть закрытые или исторические данные), ни browser/full neural eval/обучение в этом этапе не запускались. Не выдаём проверку package structure за runtime/browser compatibility или release acceptance.

## 6. Гипотезы и блокеры; ворота до реального пилота/G4–G7

**Гипотезы:** маленький синтетический fixture показывает техническую осуществимость fail-closed intake и train-only lineage. Это не измерение объёма разрешённых доступных текстов, масштабируемости, вероятностей N-грамм, качества автокоррекции, выигрыша KSR/F1 или бюджета обучения. Применимость нормализации, near threshold и language quotas к реальной смеси доменов предстоит проверить только на разрешённых материалах. O(n²) near-dedup и in-memory copies нужно заменить/проверить на масштабном строго детерминированном алгоритме до больших шардов, не менять silently критерии. Нельзя считать отсутствие случая PII в synthetic fixture доказательством для corpus intake.

| Ворота / блокер | Следующий конкретный шаг / stop-condition |
|---|---|
| **G0, P0-04: права** | Владелец отдельно подтверждает approved allowlist (точные source/member/shard revision+SHA, license evidence, очищенные nonpersonal materials, territories, scopes получения/сборки/обучения/распространения derived). Проверка независимым компетентным reviewer, не self-asserted JSON. См. дорожную карту A→B; спорные legacy corpus and FrequencyWords остаются исключёнными. OpenCorpora/AOT/Зализняк (морфология) и объём современных RU диалогов не решены. При любой неизвестности остановиться, не скачивать ради измерения. |
| **G1–G3 real adapter** | Новый явно разрешённый offline runner с реальным подписанным/версионированным G0 allowlist, безопасным парсером exact approved data formats, rights/PII item-level, reproducible actual raw/copy/receipt, frozen code root and toolchain. Не переключать текущий `synthetic` marker на «реальный». Измерить доступный accepted yield, домены/квоты, deterministic bounded dedup, forward-only source selection; приготовить реальную DEV+product-VALIDATION деконтаминацию и independent audit без закрытых примеров. Производственные smoothing/VO/overlay sources/morphology dependencies отдельно утвердить. Пересобрать только чистые необходимые ресурсы, train-only статистика, без legacy fallback. |
| **G4** | После утверждённого real intake, подготовки, проверенных словарей/NG и отдельного разрешения на обучение: адаптер фактического pipeline к native M2, свежий vocab/packing (`vocab.json`, `corpus_packed.npz`, true packed IDs/targets/repeats), actual cache metadata/checkpoint bindings, никакого старого cache/resume/model/embeddings/hidden download. Native M1–M3: disjoint documents, causal-left, fixed validation raw vs EMA, hard p2 metrics, exact model ID order, архитектура/budgets заморожены. Training с нуля, только позже; отдельно измерить 100–500-step smoke throughput и пересчитать бюджет. |
| **G5** | Сформировать T9RM из нового чистого neural vocabulary и отдельно допущенной морфологии; historic embeddings fallback исключён. Если прав/доказанного analyzer нет, остановить этап (observed form ≠ T9RM). |
| **G6** | Заморозить SHA полного реального actual-use v1 registry: права/inputs, stage counters, code/env, vocab/packing/metadata, checkpoint и actual export; native M2 checkpoint/cache/export validation, independent hash checks и совместимые per-output rights/NOTICE. Не редактировать исторические metadata или release lock ради зелёного gate; обновление lock только в отдельном разрешённом релизном цикле. |
| **G7** | Применить существующие незаниженные quality/safety/runtime/size gates, browser matrix и packaging. DEV/VALIDATION до freeze, RELEASE_TEST только отдельному custodian один terminal test на frozen candidate, публиковать сводные метрики без доступа команды к закрытым примерам/подстройки по ним. Финальные attribution/SA/consent/store/version/signing и решение владельца отдельно. |

**Итог:** выполнена подготовительная техническая часть G1–G3 **только на синтетике**, её код и проверяемые контракты можно использовать как основу следующей задачи. Никаких новых production data grants или release-ready ресурсов нет. P0-04 не закрыт.
