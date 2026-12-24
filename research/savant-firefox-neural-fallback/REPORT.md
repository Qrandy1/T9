# Savant: Firefox fallback без `neural_lm.bin.gz`

**Ветка:** `research/savant-firefox-neural-fallback`  
**База:** `integration/dot-a2-migration-candidate` @ `975700cb65f792a47106016727084beac2589749`  
(tree `c5a98ecae745879938ffa322b74d98b079353805`)  
**Worktree:** `C:\Users\Aynar\t9-savant-firefox-neural-fallback`  
**ОС проверки:** Windows, Node 26.13.1, Firefox 162.0.1 (Playwright Firefox, headless)  
**Скоуп:** только собственная ветка; общий `build.js`, `PLAN.md`, `src/`, root bundles, `data/` и ветки других агентов не изменялись. `RELEASE_TEST` не читался и не запускался.

## 1. Вердикт

**Технически минимальный рабочий Firefox-вариант без `data/neural_lm.bin.gz` возможен.** Пакет собирается без файла, расширение не падает, а автокоррекция, пунктуация, словари, N-граммы, русская морфология, обычные подсказки и однoсловный Ghost работают.

**Но это не равнозначная замена текущей v1.0.** При отсутствии файла теряются и нейрореранкер, и **весь семантический канал**, а также 2-словный Ghost Compose и адаптация стиля под сайт. На DEV:
- Predict Overall Top-1 `81.4% → 42.8%` (`-38.6 п.п.`), MRR `0.861 → 0.510` (`-0.351`);
- Predict Mirror Top-1 `87.8% → 45.3%` (`-42.5 п.п.`);
- KSR Overall Top-1 `30.9% → 23.2%` (`-7.7 п.п.`), Top-3 `38.8% → 32.9%` (`-5.9 п.п.`);
- KSR реальный ввод Top-1 `43.4% → 34.1%` (`-9.3 п.п.`), Top-3 `52.6% → 46.0%` (`-6.6 п.п.`);
- Ghost Compose: срабатывания Predict `48/215 → 0/215`, full-phrase Top-1 `66.0% → 42.8%`; в KSR `composeFull 28 → 0`, `composeWord 109 → 2`;
- автокоррекция (обычный/hard) и пунктуация **не изменились**.

Если относить к v1.0 только автокоррекцию, пунктуацию, обычные подсказки/однословный Ghost и контекст по N-граммам/морфологии, вариант можно честно показывать как урезанный. Если v1.0 обещает текущий Predict/KSR/Ghost Compose/семантику — нейромодель нужно восстановить с подтверждённым происхождением и правами.

## 2. Зависимость функций от `neural_lm.bin.gz`

### Загрузка и состояние

- `src/background/01_state_and_caches.js:79-81`: `NEURAL_LM_PATH = 'data/neural_lm.bin.gz'`, `NEURAL_LM_CACHE_KEY = 'neural-lm:v200-1'`, `NEURAL_LM_CACHE_SCHEMA = 'neural-lm-v200-1'`.
- `src/background/04_dictionaries_and_idb.js:448-583`: `readNeuralLmFromIDB()`, `writeNeuralLmToIDB()`, `loadNeuralLm()`. Штатный `loadNeuralLm()` сначала читает `neural-lm:v200-1` из IndexedDB (**строка 536**), и только при промахе делает `fetchBinaryGz(NEURAL_LM_PATH)` (**строка 557**), после успешного парсинга пишет кэш (**строка 573**).
- `src/background/04_dictionaries_and_idb.js:893-901`: `ensureReady()` вызывает `loadNeuralLm()` в общем `Promise.all`.
- При успехе создаются оба объекта: `neuralLm = parsed` и `semanticEmbeddings = createSemanticViewFromNeuralLm(parsed)` (`src/background/04_dictionaries_and_idb.js:541-568`). Они попадают в `getEngineContext()` (`src/background/01_state_and_caches.js:573-575`).
- Проверки на отсутствие есть в потребителях: `if (!neuralLm)` / `if (!semanticEmbeddings)` — например, `src/engine/05_prefix_and_fuzzy.js:355-409,1656-1664`, `src/background/05_queries_and_learning.js:1202-1215,2082-2092,2374-2384,2471-2500,2511-2535`.

### Что сохраняется без файла

- **Автокоррекция:** `T9_AUTOCORRECT` → `queryAutocorrectOnly()` (`src/background/06_message_handlers.js:296-355`, `src/engine/06_query_and_autocorrect.js:1100+`). Автокоррекция не обращается к `neuralLm`/`semanticEmbeddings`: работают SymSpell, fuzzy/layout, правила опечаток, split/join, русская морфология, пользовательские/стартовые N-граммы. Метрики не изменились.
- **Пунктуация и типографика:** общий модуль `src/shared/01_contextual_punctuation.js` не использует нейромодель; метрики совпали полностью.
- **Обычные подсказки и Ghost:** префиксный поиск по словарям, modern/slang overlay, SymSpell, fuzzy-prefix, пользовательский словарь, Session Vocabulary, фразы, грамматика/падежи, `ru_morph.bin.gz` и бинарные N-граммы `ngrams.bin.gz` (T9NG v2) продолжают работать. Ghost по-прежнему показывает и принимает по Tab однословные подсказки.
- **Следующее слово (базовый путь):** пользовательские и starter bigram/trigram, корпусные `ngrams.bin.gz`, фразовые пары, русская морфология, пользовательский словарь/сессия; после запятой — базовый `getPostCommaNextSuggestions()`.
- **Диагностика:** `T9_STATS` продолжает отдавать `neuralVocabSize=0`, `neuralBytes=0`, `semanticVectorsCount=0`, `semanticSource=''`, при этом `totalWords=571836`, `ngramsBytes=832874`, `ruMorphNounCount=27398`.
- **Безопасность/приватность:** `clearAllQueryContextCaches()` и `runWithIncognitoOverrides()` безопасно работают с `null` (`if (neuralLm)`, `replace(null, ...)` в `src/background/01_state_and_caches.js:439-444,470-484`).

### Что теряется без файла

Потеря шире, чем отключение настройки `neuralRerank=false`: при `neuralRerank=false`, но наличии файла `neuralLm` и `semanticEmbeddings` всё равно загружены, поэтому семантические бусты продолжают работать. Без файла оба объекта `null`.

- **Нейрореранкер префикса:** `applyPrefixNeuralRerank()` не выполняется (`src/engine/05_prefix_and_fuzzy.js:1656-1664`): не работают `findNeuralPrefixCandidates()` (спасание коротких 1–2-буквенных префиксов), `scoreNeuralCandidates()`, `computeNeuralRerankMultipliers()`, `applyPrefixNeuralOverrideFloor()` и нейро-переопределение Top-1.
- **Семантический канал:** не строятся `semanticCtxVec` и не работают `buildSemanticContextVector()`, `computeSemanticBoost()`, `computePhraseSemanticBoost()`, `findSemanticPrefixCandidates()`, `findSemanticNextWordCandidates()`, `lookupSemanticVectorRow()`, `ensureNeuralSemanticIso()` (`src/engine/04_grammar_and_phrases.js:1672-2295`, `src/engine/05_prefix_and_fuzzy.js:379-409,1292+`). Тематические слова `topicWords` в Predict/KSR фактически перестают давать семантический сигнал.
- **2-словный Ghost Compose:** `prefixRes.neuralMeta` не заполняется, `computeNeuralGhostCompose()` не вызывается (`src/engine/05_prefix_and_fuzzy.js:1960-1967`, `src/engine/06_query_and_autocorrect.js:1043-1071`; next-word — `src/background/05_queries_and_learning.js:2511-2535`). Однословный Ghost остаётся.
- **Next-word нейро-путь:** `applyNextWordNeuralRerank()` возвращается сразу (`src/background/05_queries_and_learning.js:2074-2092`): нет нейро-инъекции `findNeuralNextWordCandidates()`, нейро-реранжирования, нейро-источника `'neural'`, OOV-фолбэка по редкому предыдущему слову (`:2471-2500`), нейро-реранка после запятой (`queryPostCommaNextWordSuggestions`, `:2374-2384`) и нейро-обогащения тематических слов сессией (`buildNeuralTopicWordsWithSession`, `:1654-1672`).
- **Адаптация стиля под сайт:** `getDomainStyleProfile()`, `computeDomainStyleLogitBias()`, `applyDomainStyleBiasToLogits()` требуют `semanticEmbeddings` (`src/engine/04c_neural_reranker.js:1406-1515`); без модели настройка `siteStyleAdaptation` фактически ничего не делает.
- **Диагностические поля нейро/семантики:** нулевые; в экспериментальном профиле UI явно сообщает об исключении модели.

## 3. Опциональная сборка

Скрипт: `research/savant-firefox-neural-fallback/build_firefox_no_neural.js`

Команда:

```powershell
node research/savant-firefox-neural-fallback/build_firefox_no_neural.js
```

Что делает скрипт:
1. Берёт существующие root runtime files (те же 14 `RUNTIME_FILES`, что в `build.js`), `manifest.json`, каталоги `data/` и `icons/`.
2. Создаёт **отдельный** каталог `dist/firefox-no-neural` (не трогает `dist/firefox` и общий `build.js`).
3. **Полностью пропускает** `data/neural_lm.bin.gz`: файла нет в пакете ни под каким путём, он не заменён заглушкой и не спрятан в архиве.
4. Только в копии пакета:
   - дописывает в конец `background.js` профильный guard:
     ```js
     loadNeuralLm = function savantNoNeuralLm() {
       return Promise.resolve();
     };
     ```
     Это отключает и чтение старого `neural-lm:v200-1` из IndexedDB, и бесполезный `fetch` отсутствующего файла, и запись кэша. Без этого штатный runtime на обновлении с полной версии мог бы продолжить использовать ранее закэшированные нейровеса, хотя файла в пакете нет.
   - в копии `options.html` заменяет переключатели `opt-semantic-rerank`, `opt-neural-rerank`, `opt-ghost-compose`, `opt-site-style-adaptation` на видимое примечание «Нейромодель исключена из этой сборки»;
   - в копии `options.js` меняет диагностические строки на «исключена из сборки» / «исключён из сборки».

Состав пакета:
- baseline с нейромоделью: **26 файлов, 14 767 704 байта**;
- fallback: **25 файлов, 6 163 456 байт**;
- файлов с именем `neural_lm.bin.gz`: **0**;
- `manifest.json` SHA-256: `37284800839bbb7aed207f9be3195acdaef29d2a8f31913da0e017ceeff9aa15`;
- инвентарь пакета (пути, размеры, SHA-256 всех 25 файлов): `research/savant-firefox-neural-fallback/results/package_inventory.json`;
  - `package_inventory.inventory_sha256`: `09a3a98cfe953b835b8eda45a58803e7edd9d06d85eeec2bd361e6594b344a7b`.

## 4. Проверки деградации

### 4.1. Контрактный тест (Node, изолированная копия пакета)

```powershell
node research/savant-firefox-neural-fallback/test_fallback_profile.js
```

Результат (`results/no-neural/contract.json`, exit 0):
- `neuralPresent: false`, `fileCount: 25`;
- `neuralFetches: 0`, `neuralIdbReads: 0`, `neuralIdbWrites: 0` — даже при заранее подготовленной записи `neural-lm:v200-1` в mock IndexedDB;
- `stats.totalWords = 571836`, `stats.ngramsBytes = 832874`, `stats.ruMorphNounCount = 27398`;
- `stats.neuralVocabSize = 0`, `stats.semanticVectorsCount = 0`;
- `T9_QUERY('прив')` → `привет` первым; `T9_AUTOCORRECT('првиет')` → `привет`; `T9_NEXT_WORD('доброе')` → `утро` первым;
- `consoleErrors: []`.

### 4.2. Реальный Firefox smoke/probe

```powershell
node research/savant-firefox-neural-fallback/probe_firefox_no_neural.js
```

Результат (`results/no-neural/firefox_smoke.json`, exit 0, Firefox 162.0.1):
- `packageHasNeuralFile: false`;
- Ghost по префиксу `прив` → `привет`, Tab → поле `привет `;
- автозамена `првиет` + пробел → поле `привет `;
- next-word Ghost после `доброе ` → `утро`;
- `pageErrors: []`, `consoleErrors: []`.

## 5. DEV-метрики до/после

Методика: baseline — чистый checkout `975700c` с `data/neural_lm.bin.gz`; fallback — изолированная копия того же checkout без `data/neural_lm.bin.gz` (без правок кода). Сырые логи: `research/savant-firefox-neural-fallback/results/baseline/` и `results/no-neural/`. Пороговые значения и наборы не менялись. `RELEASE_TEST` не запускался.

| Команда / метрика | С нейромоделью (baseline) | Без нейромодели | Изменение |
|---|---:|---:|---:|
| `node scripts/benchmark.js` — normal autocorrect | 112/112 (100.0%) | 112/112 (100.0%) | 0 |
| `scripts/benchmark.js` — soft / strict | 109/112 / 112/112 | 109/112 / 112/112 | 0 |
| `scripts/benchmark.js` — FP слова / пары / предложения | 0/40 / 0/16 / 0/53 | 0/40 / 0/16 / 0/53 | 0 |
| `scripts/benchmark.js` — context-prefix v98 | 5/5 | 5/5 | 0 |
| `node scripts/benchmark_hard.js` — hard autocorrect | 121/121 (100.0%) | 121/121 (100.0%) | 0 |
| `scripts/benchmark_hard.js` — FP слова/контекст | 0/184 | 0/184 | 0 |
| `scripts/benchmark_hard.js` — personal model | 2/2 | 2/2 | 0 |
| `node scripts/benchmark_predict.js` — DEV Mirror Top-1 (181) | 87.8% | 45.3% | **−42.5 п.п.** |
| Predict DEV Mirror Top-3 | 96.1% | 61.9% | **−34.2 п.п.** |
| Predict DEV Mirror Top-5 | 96.7% | 68.0% | **−28.7 п.п.** |
| Predict DEV Mirror MRR | 0.918 | 0.539 | **−0.379** |
| Predict DEV Overall Top-1 (215) | 81.4% | 42.8% | **−38.6 п.п.** |
| Predict DEV Overall MRR | 0.861 | 0.510 | **−0.351** |
| Predict Ghost Compose triggered / first-token Top-1 / full-phrase Top-1 | 48/215 / 81.4% / 66.0% | 0/215 / 43.3% / 42.8% | срабатывания 0 |
| `node scripts/benchmark_ksr.js` — DEV Mirror Top-1 (70) | 34.4% | 28.4% | **−6.0 п.п.** |
| KSR DEV Mirror Top-3 | 42.1% | 37.2% | **−4.9 п.п.** |
| KSR DEV Overall Top-1 | 30.9% | 23.2% | **−7.7 п.п.** |
| KSR DEV Overall Top-3 | 38.8% | 32.9% | **−5.9 п.п.** |
| KSR реальный ввод Top-1 / Top-3 | 43.4% / 52.6% | 34.1% / 46.0% | **−9.3 / −6.6 п.п.** |
| KSR реальный ввод `composeFull` / `composeWord` | 28 / 109 | 0 / 2 | — |
| `node scripts/benchmark_punctuation.js` — TP / FP / FN | 167 / 0 / 109 | 167 / 0 / 109 | 0 |
| Punctuation precision / recall | 100.0% / 60.5% | 100.0% / 60.5% | 0 |
| Обычный набор / Ghost | `benchmark.js` 112/112; Ghost Compose активен (Predict 48/215) | `benchmark.js` 112/112; Firefox Ghost smoke PASS (префикс + next-word), Ghost Compose отключён | обычный набор 0; Ghost Compose потерян |

Примечания к кодам выхода: baseline `benchmark_predict.js` завершился с кодом `1` из-за встроенного порога `avg >= 5.0 мс` (`avg=7.147`), baseline `benchmark_ksr.js` — с кодом `1` из-за порога `avg >= 3.5 мс` (`avg=3.609`); это ограничения скорости на машине проверки, а не сбой точности. Fallback-прогоны завершились с кодом `0`. Полный `scripts/benchmark_ghost.js` на этой машине нестабильно прерывался на собственных timing-assertions (baseline: `undo 0 !== 1` на `long/50`; fallback: временной обрыв `let me kno` vs `let me know`), поэтому как метрика Ghost взят реальный Firefox smoke выше и Ghost Compose-срезы Predict/KSR.

## 6. Что можно честно обещать и что нужно восстановить

**Можно честно обещать без `neural_lm.bin.gz`:**
- автокоррекцию опечаток, раскладки, split/join и русской морфологии;
- умную пунктуацию и типографику;
- префиксные подсказки и однословный Ghost на словарях, N-граммах, морфологии и пользовательском словаре;
- next-word на N-граммах/фразах/морфологии без нейро- и семантического реранжирования;
- работу без падений, без `fetch` и без записи/чтения нейро-кэша в экспериментальном профиле.

**Нельзя обещать без нейромодели:** семантический подбор, нейрореранкер, 2-словный Ghost Compose, адаптацию стиля под сайт, нейро-инъекцию/OOV-fallback следующего слова и текущее качество Predict/KSR.

**Что нужно восстановить для равнозначной v1.0:** действующий `data/neural_lm.bin.gz` формата T9NL v1 с подтверждённым происхождением/лицензией и правами (текущий SHA-256 наблюдаемого файла: `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068`), либо законно переобученную модель с тем же контрактом и проверкой паритета. Это восстановит `parseNeuralLmBuffer`, `createSemanticViewFromNeuralLm`, нейрореранкер, семантические функции и Ghost Compose.

**Отдельно о правах:** исключение `neural_lm.bin.gz` не очищает остальные ресурсы. В fallback-пакете остаются `data/ngrams.bin.gz`, `data/ru_dict.txt.gz`, `data/en_dict.txt.gz`, `data/modern_dict.json`, `data/slang_dict.json`, `data/ru_morph.bin.gz`, `data/bigrams.json`, `data/starter_trigrams.json`; их происхождение и права требуют отдельного подтверждения (см. также `docs/RELEASE_LICENSE_DECISIONS.md`, где в L01 упомянуты и `ngrams.bin.gz`).

## 7. SHA и сохранённые материалы

- Base commit: `975700cb65f792a47106016727084beac2589749`
- Base tree: `c5a98ecae745879938ffa322b74d98b079353805`
- Package inventory SHA-256 (канонический построчный `path\tbytes\tsha256\n`): `09a3a98cfe953b835b8eda45a58803e7edd9d06d85eeec2bd361e6594b344a7b`
- `dist/firefox-no-neural` manifest SHA-256: `37284800839bbb7aed207f9be3195acdaef29d2a8f31913da0e017ceeff9aa15`
- `data/neural_lm.bin.gz` (остаётся в источнике, отсутствует в fallback-пакете) SHA-256: `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068`
- Build script: `research/savant-firefox-neural-fallback/build_firefox_no_neural.js`
- Contract test: `research/savant-firefox-neural-fallback/test_fallback_profile.js`
- Firefox smoke: `research/savant-firefox-neural-fallback/probe_firefox_no_neural.js`
- Результаты: `research/savant-firefox-neural-fallback/results/`
  - `build_firefox_no_neural.json`
  - `package_inventory.json`
  - `baseline/{benchmark,hard,predict,ksr,punctuation}.txt`
  - `no-neural/{benchmark,hard,predict,ksr,punctuation}.txt`
  - `no-neural/contract.json`
  - `no-neural/firefox_smoke.json`
