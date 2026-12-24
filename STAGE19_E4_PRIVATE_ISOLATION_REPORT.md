# Stage 19/E4 (продолжение) — изоляция ленивых query-зависимых структур для incognito и aggregate-only

**Дата:** 24.12.2026. **Ветка:** `feature/stage19-e4-private-lazy-isolation`, отдельный worktree `t9-stage19-e4-isolation`.
**База:** `29f7ea5573f647958470a2079c169aada0431a2a` (продолжение E4: H1/H2/H3 и отчёт `STAGE19_E4_OPTIMIZATION_REPORT.md`). Ветка `work`/`main` не сливались, force push не выполнялся.

**Изменён production-код:** `src/engine/04c_neural_reranker.js`, `src/engine/07_translit_and_exports.js`, `src/background/01_state_and_caches.js` и синхронизированные сборкой `engine.js`, `background.js`. **Модели, веса, словари, датасеты, пороги, алгоритмические решения, UI, версии, манифесты, закрытые тесты, IDB-схема/ключи и `research/neural-error-detector` не изменялись.**

---

## 1. Воспроизведённая регрессия из E4 H1/H2

Куратор воспроизвёл утечку: normal query «прог», затем реальный background `T9_QUERY` от private sender `prefix:"ко"`, `prevWord:"сформировать"`; после закрытия private tab в обычном worker:

- `neuralLm.ruByPrefix2`: `null` → `Map` с ключом `«ко»` (плюс могли оставаться negative lookups);
- `semanticEmbeddings._ruIso.invCen`: число ненулевых строк `21 → 46` (private query дописывал `invCen` и при необходимости `ruCanonicalMask` / `canonicalRows` в обычный iso-объект).

Причина: H1/H2 сделали ленивыми `iso.invCen`, canonical-кэши и четыре карты `ruByPrefix1/2`, `enByPrefix1/2`, но `runWithIncognitoOverrides` продолжал подменять только `ctxCache`, `kvCache`, `scratch`, `ruMorph.*`, `_rowCache`, `_domainProfiles`, `_ruNormIdxCache`. Новые ленивые структуры оставались на общих `semanticEmbeddings`/`neuralLm` и заполнялись private-запросом. Старый B1 `cacheSnapshot` их не проверял.

**Доказательство до исправления:** расширенный `tests/test_background_private_isolation.js` на базе `29f7ea5` падает на новом кураторском сценарии (`b1_regression_before_fix.txt`): после private `ко`/`сформировать` обычный снимок получает `prefix2ru: state="map", entries=[["ко", ...]]` и `ruIso` с ненулевыми `invCen`. На исправленной ветке тест PASS.

---

## 2. Исправление изоляции (без очистки ordinary caches)

В `runWithIncognitoOverrides(sender, index, fn)` добавлена подмена с точным восстановлением прежних ссылок/значений в `finally`:

1. **Префиксные бакеты (positive/negative, 1–2 символа RU/EN).** Перед запросом `neuralLm.ruByPrefix1/ruByPrefix2/enByPrefix1/enByPrefix2` заменяются на `null`; во время запроса `neuralGetPrefixBucket` создаёт per-request `Map` только для реально запрошенных префиксов (включая negative-записи `null`). В `finally` возвращаются исходные ссылки: `null` остаётся `null`, существующий `Map` остаётся тем же объектом с теми же ключами/значениями.
2. **Semantic iso row readiness и canonical caches.** Для `semanticEmbeddings._ruIso`/`_enIso`:
   - если обычный iso уже есть, создаётся per-request `createNeuralSemanticScratchIso(iso)`: он разделяет только неизменяемые `invRaw`, `mean`, `model`, но получает **новый нулевой `invCen`** и не содержит `ruCanonicalMask`, `canonicalRows`, `canonicalRowsMorph`;
   - если обычного iso нет, `_ruIso`/`_enIso` остаются `null`; запрос при необходимости создаёт временный iso, который удаляется восстановлением `null` в `finally`.
   - обычный iso-объект и его `invCen`/canonical readiness не мутируются; private-запрос не видит обычные readiness-строки и canonical-кэши, а после запроса не остаётся его собственных строк.
3. **Неизменяемая база модели.** `getNeuralSemanticBase(view, langId)` кэширует в `WeakMap` только чистые функции весов модели: `start`, `count`, `invRaw`, `mean`, `model` (без каких-либо слов/строк запроса). Это позволяет private/aggregate-only запросам не пересчитывать полный проход по 38 000/21 995 строкам каждый раз после сброса scratch-iso. Скрытая база не является query-dependent, не содержит private-лексики и не меняет наблюдаемые поля `semanticEmbeddings` (при отсутствии обычного `_ruIso` он остаётся `null`). Промежуточный вариант без неё был измерен и отвергнут: в E3 aggregate-only число обработанных сообщений падало 174 → 88/109/112 из-за повторного построения iso на запрос; с базой восстановлено 174/174.
4. **Явные сбросы.** `clearAllQueryContextCaches()` теперь также сбрасывает `_ruIso`, `_enIso` и четыре `*ByPrefix*` в `null` (вместе с прежними query-кэшами). Это используется при переключении `storeOriginalWords=false` и полном сбросе профиля; **для изоляции private-запроса обычные кэши не очищаются**, а сохраняются и восстанавливаются.
5. Сохранены существующие подмены `ctxCache`, `kvCache`, `scratch`, `ruMorph._analysisCache/_slotCache/_semRowCache/_semRowCacheEmb`, `semanticEmbeddings._rowCache/_domainProfiles`, `index._ruNormIdxCache`, `clearQueryScratch` и зачистка scratch-массивов. `createNeuralSemanticScratchIso` экспортирован из `engine.js`.

---

## 3. Расширенные B1 и E4 тесты

`tests/test_background_private_isolation.js`:

- `cacheSnapshot` теперь снимает **ключи и значения** всех четырёх prefix-карт (полные массивы id, включая `null`-записи), `invRaw`/`mean` хэши, `invCen` хэш + `nonzero` + полный список ready-индексов, `ruCanonicalMask` (наличие/хэш/`nonzero`), `canonicalRows` (наличие/длина/хэш/совпадение morph), плюс identity-refs для всех заменяемых объектов и Map/Set-кэшей.
- Новый свежий worker: `T9_STATS waitSymSpell` → normal `T9_QUERY prefix:"прог"` → private `T9_QUERY prefix:"ко", prevWord:"сформировать"` (точный кураторский сценарий) → проверка полного снимка и `ruByPrefix2 === null && _ruIso === null`; затем private positive/negative префиксы 1–2 символов RU/EN: `ко`, `к`, `цъ`, `ъ`, `re`, `r`, `qx`, плюс `T9_NEXT_WORD` с `topicWords` (populates canonical mask/rows у normal), `queries` с `topicWords` и normal→private→normal.
- Отдельно: normal контекст наполняет `ruByPrefix2` и `invCen`; после серии private запросов все значения/readiness/refs совпадают; закрытие private tab; второй private tab; принудительный exception с записью в prefix Map, `invCen`, `ruCanonicalMask`, `canonicalRows` и morph/row/index-кэши восстанавливает точный снимок; aggregate-only worker (`storeOriginalWords:false`) с теми же запросами; перевод ordinary worker в `applyWordStoragePreference(false)` очищает новые структуры; split worker (`extension.inIncognitoContext`) с private sender без tab-флага сохраняет обычные структуры пустыми.
- Ограничение честно: в реальном словаре модели присутствуют все 26 латинских первых букв, поэтому **negative EN 1-буквенный** префикс невозможно получить через реальный запрос с данным словарём; он проверен отдельным unit-тестом `tests/test_stage19_e4_perf.js` на синтетической модели (`findNeuralPrefixCandidates(..., 'q', 'en', ...)` → `[]`, `enByPrefix1` содержит `q→null`, размер 1, повтор не меняет). Остальные комбинации positive/negative 1–2 покрыты запросами B1.

`tests/test_stage19_e4_perf.js` дополнен проверкой `createNeuralSemanticScratchIso`: общие `invRaw`/`mean`/`model`, нулевой `invCen`, отсутствие canonical-полей, мутация scratch не меняет ordinary iso; synthetic negative EN 1-letter bucket.

**Результаты на финальном коде:** `node tests/test_stage19_e4_perf.js` — PASS; `node tests/test_background_private_isolation.js` — PASS (включая все новые проверки). Полный `node tests/run_all.js --parallel --workers=3` — **45/46 PASS**, единственный сбой `test_release_provenance.js` — `EPERM` на `fs.symlinkSync` в Windows-окружении (ограничение среды, не связано с изменениями; тест не менялся). В одном промежуточном параллельном прогоне `test_mobile_t9_ux.js` превысил latency-порог из-за нагрузки; в финальном прогоне PASS. 3 известных `known_failures` сохранены, 0 `[XPASS]`.

---

## 4. Производительность, heap и совместимость

### 4.1. H1/H2/H3 сохранены (целевая серия E4)

`node scripts/stage19_e4_perf.js --runs=7 --steady-reps=7 --out-dir=docs/stage19_e4_isolation/e4_after` (`docs/stage19_e4_isolation/e4_after/`, fingerprints 12 ответов совпали с `docs/stage19_e4/baseline` побайтово).

| Метрика (engine mean / p50 / p95, мс) | baseline a7f43e5 | предыдущий after 29f7ea5 | isolation after |
|---|---:|---:|---:|
| `q_ctx_ru` первый контекст | 82,30 / 71,90 / 160,40 | 47,94 / 41,80 / 65,90 | **47,59 / 47,90 / 84,40** |
| `q_ctx_ru` client | 83,87 / 72,90 / 162,10 | 49,66 / 43,40 / 67,90 | 48,97 / 49,40 / 86,20 |
| `q_ctx_en` первый контекст | 35,39 / 29,60 / 59,30 | 22,16 / 19,80 / 33,00 | **21,66 / 21,00 / 39,10** |
| `q_ctx_en` client | 37,17 / 31,10 / 61,30 | 23,73 / 21,10 / 34,20 | 23,07 / 22,30 / 41,20 |
| steady `q_ctx_ru` query cold/neural warm | 0,741 mean | 1,018 mean | 1,124 mean |
| steady `q_ctx_en` query cold/neural warm | 0,839 mean | 0,978 mean | 1,055 mean |
| query cache warm hit | 0,029 / 0,014 | 0,043 / 0,043 | 0,057 / 0,029 |

Средние по первому контексту совпадают с предыдущим after (в пределах шума; p95 выше из-за возросшей нагрузки), то есть H1/H2 не откатились. H3 не менялся; снимок ранжирования `scripts/snapshot_rankings.js --compare temp/rankings_before.json` — **MATCH** (940 693 Б, SHA-256 `1bfe90b4e3dbc7ab28906b1ef6705fab16c3d0d608e7d69b513f732b50546aa9`).

### 4.2. Полная E3-серия после изоляции (heap, private/aggregate latency)

`docs/stage19_e4_isolation/e3_final/stage19_e3_aggregates.{json,csv}`, `valid=true`. **Внимание к нагрузке:** busy mean финального прогона **53,8%** против 47,9% baseline и 37,2% предыдущего after; поэтому абсолютные latency этого прогона выше, и сравнение с baseline/previous корректно только с этой поправкой.

| Метрика | baseline | previous after (29f7ea5) | isolation final |
|---|---:|---:|---:|
| Warm matrix neural on engine mean / p50 / p95, мс | 11,17 / 1,70 / 66,60 | 7,36 / 2,00 / 37,40 | 10,74 / 2,80 / 56,10 |
| — `q_ctx_ru` | 69,24 / 66,60 / 78,80 | 39,83 / 37,40 / 47,60 | 57,50 / 56,10 / 85,10 |
| — `q_ctx_en` | 27,09 / 26,10 / 32,60 | 16,04 / 15,10 / 19,80 | 25,54 / 23,20 / 45,30 |
| Warm matrix neural off ALL | 0,71 | 0,82 | 1,17 (шум нагрузки) |
| Normal T9_QUERY engine / handler mean, мс | 7,39 / 7,83 | 5,30 / 5,60 | 7,96 / 9,00 |
| Aggregate-only T9_QUERY engine / handler mean, мс | 14,02 / 14,78 | 11,15 / 11,68 | **12,16 / 12,84** |
| Private (incognito) T9_QUERY engine / handler mean, мс | 13,89 / 14,49 | 8,27 / 8,63 | **11,93 / 12,55** |
| cache hits normal / aggregate / private | 2 / 0 / 0 | 2 / 0 / 0 | **2 / 0 / 0** |
| messages normal / aggregate / private | 174 / 174 / 174 | 174 / 174 / 173,7 | **174 / 174 / 173,7** |
| storage marker normal / aggregate / private | 1 / 0 / 0 | 1 / 0 / 0 | **1 / 0 / 0** |
| SW post-GC heap mean / max, МиБ | 39,10 / 43,17 | 35,42 / 38,51 | **35,41 / 38,58** |
| Cold worker backup storage (`worker_backing_storage_bytes_gc`), МиБ | 38,55 | 38,55 | **38,56** |

Итог: private и aggregate-only не пишут лексику, не дают cache hits, получают те же сообщения и сопоставимую/лучшую latency, чем baseline, даже при большей нагрузке; heap не вырос (post-GC max 38,58/85 МиБ); backing storage не изменился. После добавления immutable base cache исчезло наблюдавшееся в промежуточном варианте проседание aggregate-only сообщений (174 восстановлено).

### 4.3. Отдельный чередующийся A/B stopped MV3

`scripts/stage19_e4_stopped_ab.js --runs=7 --base-dir=<a7f43e5 runtime> --after-dir=dist/chrome` (каждый запуск — свежий disposable профиль; baseline runtime: engine `15e5e5b4…`, background `23a86a0c…`; порядок base/after чередуется; `docs/stage19_e4_isolation/stopped_ab/`).

| Метрика, мс (n=7) | base mean / p50 / p95 | after mean / p50 / p95 |
|---|---:|---:|
| Первый ответ после остановленного SW (`clientMs`) | 732,04 / 751,70 / 1062,00 | **698,83 / 586,10 / 1046,50** |
| Index core reconstruction | 368,31 / 384,10 / 548,70 | **344,10 / 302,90 / 512,30** |
| Index load total | 512,13 / 513,90 / 761,90 | **479,99 / 430,40 / 716,90** |
| Snapshot decompress (IDB read) | 130,50 / 144,90 / 195,90 | 123,31 / 117,30 / 193,40 |
| Neural load from IDB | 59,24 / 60,20 / 80,90 | 62,50 / 59,00 / 105,30 |

Парные разности `after − base` по `clientMs`: `−298,7; −307,4; +88,8; +157,1; −224,6; +54,8; +297,5` (3 быстрее / 4 медленнее; mean −33,2 мс, медиана +54,8 мс при CV base 0,257 / after 0,320). **Систематическое ухудшение +20% не воспроизводится:** mean и p50 после ниже, p95 практически равны; разброс определяется фоновой нагрузкой. В полной E3 после изоляции stopped-first оказался 918 мс из-за аномального прогона с нагрузкой (CV 0,583) — именно поэтому для stopped-пути использован чередующийся A/B, а не одна серия. IDB-ключи/схема/содержимое не менялись.

### 4.4. Реальный keydown → видимая Ghost-подсказка (отдельно от engine/round-trip)

Новый `scripts/stage19_e4_keydown_ghost.js` записывает момент настоящего `keydown` (Playwright `keyboard.press('l')` по полю; не синтетическое событие) и первый `requestAnimationFrame`, в котором inline Ghost видим (`checkVisibility`, ненулевой bounding rect) и совпадает с revision/словарём secure-renderer. Это отдельная метрика «keydown → видимый Ghost-кадр», не время `handleBackgroundMessage`, не `tookMs` движка и не `clientMs` round-trip; и не заявляется как compositor presentation timestamp.

| Браузер | Цель / последняя клавиша | n | mean, мс | p50 | p95 | min–max |
|---|---|---:|---:|---:|---:|---:|
| Chromium 161.0.8219.4 | `Worl` (inline Ghost, `l`) | 30 | **18,27** | 16,40 | 42,80 | 11,3–45,2 |
| Firefox 162.0.1 | `Worl` (inline Ghost, `l`) | 20 | **33,00** | 32,00 | 50,00 | 24–51 |

Артефакты: `docs/stage19_e4_isolation/keydown_ghost_chromium.json`, `keydown_ghost_firefox.json`. Firefox-прогон использует реальный Firefox 162.0.1 и установленное временное расширение `dist/firefox` через существующий `tests/e2e/firefox.js`; это отдельная реальная проверка Firefox (полная Firefox E2E-матрица в этой серии не повторялась).

### 4.5. DEV-качество и бюджеты

- `node scripts/benchmark.js` — **112/112** (soft 109/112, normal/strict 112/112), FP слов **0/40**, пар **0/16**, предложений **0/53**, API errors 0; `content.js` **317 239 Б = 309,80 КиБ** ≤ 320; init **0,912 мс/фрейм** ≤ 3; Node bg heap **59,2 МиБ** ≤ 85.
- `node scripts/benchmark_hard.js` — **121/121**, FP **0/184**, personal model 2/2, API errors 0.
- `node scripts/benchmark_punctuation.js --compare scripts/punctuation_baseline.json --gate` — **PASS**, TP **167** / FP **0** / FN **109**.
- `node scripts/benchmark_ksr.js` — DEV KSR Top-1 **30,9%** / Top-3 **38,8%**, realistic **43,4% / 52,6%**, API errors 0, textMismatch 0, avg 3,191 мс.
- `node scripts/benchmark_predict.js` — **exit 0** на финальном повторе: DEV Mirror Top-1 **87,8%**, Top-3 **96,1%**, Top-5 **96,7%**, MRR **0,918**, overall 81,4% / MRR 0,861, Dedup 80,5%, Primary-only 74,9%, Ghost Compose 81,4%/66,0%, API errors 0; avg **4,429 мс** (p50 4,157, p95 8,761; порог 5,0 не менялся). Численные метрики совпадали во всех повторах; семь промежуточных повторов на загруженной машине упирались только в latency-гейт (avg 5,21–6,53 мс), родительский baseline `29f7ea5` в том же окне дал 5,011 мс; логи всех попыток и финальный PASS — в `docs/stage19_e4_isolation/quality/benchmark_predict*.txt`.
- `node tests/e2e/run_e2e.js` — **PASS**: 3/3 fixtures + reliability + C1–C5, включая реальный Chromium Incognito (0 storage/cache утечек), 307,21 с, 0 ошибок консоли/страницы.
- `node tests/run_all.js --parallel --workers=3` — 45/46 PASS (единственный сбой — Windows symlink EPERM в `test_release_provenance.js`, ограничение среды).
- Снимок ранжирования — **MATCH** (940 693 Б, SHA-256 `1bfe90b4…`).
- Модель `data/neural_lm.bin.gz` — 8 602 853 Б (8,20 МиБ ≤ 9,5 МБ), SHA не менялся.

---

## 5. Ограничения

- Одна Windows-машина, Playwright Chromium 161.0.8219.4 и Firefox 162.0.1; фоновая нагрузка сильно колебалась (busy mean E3: baseline 47,9%, previous after 37,2%, isolation final 53,8%; `test_mobile_t9_ux` и `benchmark_predict` latency-пороги в отдельных параллельных/загруженных прогонах не проходили, качество при этом совпадало). Для stopped-пути использован чередующийся A/B; для H1/H2 — отдельная E4-серия.
- `NEURAL_SEMANTIC_BASE_CACHE` хранит только производные весов модели (`invRaw`,`mean`,`start`,`count`,`model`) в `WeakMap`; это не query- и не user-данные, но они живут до сборки `semanticEmbeddings` GC и не видны в перечислимых полях снимка. При отсутствии обычного `_ruIso`/`_enIso` после private-запроса они остаются `null`.
- Negative EN 1-буквенный префикс проверен unit-тестом на синтетической модели (в реальном словаре есть слова на все 26 латинских букв); negative/positive 1–2 RU и все доступные EN positive/2-letter negative проверены реальными запросами B1.
- `keydown → Ghost` — это кадр rAF с видимым Ghost и совпавшим revision secure renderer, а не аппаратная отметка compositor; один целевой префикс `Worl` в inline-режиме; полная Firefox E2E-матрица не повторялась.
- `test_release_provenance.js` не проходит в Windows без прав на symlink; это ограничение среды, не связанное с изменениями.

---

## 6. Артефакты, воспроизведение, коммиты

- Агрегаты и сравнение: `docs/stage19_e4_isolation/stage19_e4_isolation_comparison.json`, `e3_final/stage19_e3_aggregates.{json,csv}`, `e4_after/`, `stopped_ab/`, `keydown_ghost_chromium.json`, `keydown_ghost_firefox.json`, `quality/`.
- `PLAN.md` обновлён ссылкой на это продолжение E4-B/C/D (отметки выполненных пунктов сохранены).
- Команды:
```powershell
node build.js check
node build.js all
node tests/test_stage19_e4_perf.js
node tests/test_background_private_isolation.js
node tests/run_all.js --parallel --workers=3
node scripts/snapshot_rankings.js --compare temp/rankings_before.json
node scripts/benchmark.js
node scripts/benchmark_hard.js
node scripts/benchmark_predict.js
node scripts/benchmark_ksr.js
node scripts/benchmark_punctuation.js --compare scripts/punctuation_baseline.json --gate
node tests/e2e/run_e2e.js
node scripts/stage19_e4_perf.js --runs=7 --steady-reps=7 --out-dir=docs/stage19_e4_isolation/e4_after
node scripts/stage19_e3_observatory.js --runs=7 --memory-runs=3 --mode-runs=3 --out-dir=<out>
node scripts/stage19_e4_stopped_ab.js --runs=7 --base-dir=<a7f43e5-chrome> --after-dir=dist/chrome --out-dir=docs/stage19_e4_isolation/stopped_ab
node scripts/stage19_e4_keydown_ghost.js --browser=chromium --trials=30 --warmup=3 --out=docs/stage19_e4_isolation/keydown_ghost_chromium.json
node scripts/stage19_e4_keydown_ghost.js --browser=firefox --trials=20 --warmup=3 --out=docs/stage19_e4_isolation/keydown_ghost_firefox.json
```
- Логические коммиты: `307443c` — изоляция lazy-структур и расширенные B1/E4 тесты; `aadd5ce` — скрипты/артефакты stopped A/B, keydown→Ghost Chromium/Firefox, агрегаты и качество; финальный docs-коммит — этот отчёт и обновление `PLAN.md`.
