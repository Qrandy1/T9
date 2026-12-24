# Stage 18.5-C2 — независимая техническая приёмка (частичная)

**24.12.2026. Замороженный кандидат** `e539b44d0e0bf4b26085170fa1019180d62b1397` (tree `de4c8bc03fe0d64f73a61a70bb9c9c5f047d5e40`), родитель A+B `7fbb21a85df40d3a52283916add6f8d4a687ea2a`.
**NO-GO для v1.0; C2 остаётся открытым.** Это отчёт о проверенном срезе, а не одобрение магазина. Исторический [аудит](RELEASE_READINESS_AUDIT.md) не переписывается; ниже приведён статус на новом кандидате. Никаких реальных аккаунтов, личных данных, настройки моделей по validation или публикации. Пакеты и производственные файлы не изменены; на ветке только тестовые harnesses и документация.

## 1. Воспроизводимость, качество и ограничения

| Проверка | Результат |
|---|---|
| Чистый клон точного SHA, Node 24.24.0, npm 11.21.3, esbuild 0.25.12 | PASS. Первоначальный npm ci не мог создать домашний кэш. Повтор `npm ci --cache <existing lock-compatible cache> --offline` PASS; lockfile неизменён. |
| `node build.js check`, `node build.js all`, `npm test -- --parallel --workers=3` | PASS, **39/39** Node suites, 116.51 s; прежние 3 known-failures не менялись. C1–C5 rollback/mock, A/B/C1 и проверочные скрипты PASS. |
| `benchmark.js` | 112/112 normal, 5/5 prefix, FP 0/40 слов, 0/16 пар, 0/53 слов предложений, API errors 0. Soft 109/112, strict 112/112. |
| `benchmark_hard.js` | 121/121, FP 0/184, personal model 2/2, API errors 0. |
| `benchmark_predict.js` DEV и validation | exit 0; DEV Top-1 81.4%, MRR .861, validation dedup 360 Top-1 46.7%, MRR .546, API errors 0. Агрегаты исторического validation; не новый независимый holdout. |
| `benchmark_ksr.js` DEV и validation | exit 0; DEV realistic Top-1 43.4%, Top-3 52.6%; validation KSR Top-1 26.5%, Top-3 35.3%, realistic 39.6% / 48.7%; API errors и textMismatch 0. |
| `benchmark_punctuation.js --compare scripts/punctuation_baseline.json --gate` | PASS, 167 TP / 0 FP / 109 FN, protected password/OTP 0/183 вмешательств на каждый тест. |
| Бюджеты бенчмарка | content 316629 B (309.2 KiB / 320 KiB, запас 11051 B), init 0.348 ms, heap 59.2 MiB, cold avg 1.205 ms. Все исходные гейты PASS; показатели зависят от машины. |
| `node scripts/check_release_package.js` | PASS 26/26 каждого пакета, Firefox 14763954 B, Chromium 14763789 B. Inventory SHA-256 Firefox `b81384243f83e5928f8c67572cc26d4835cf03487b37c018777761d4d23932ef`, Chromium `58a969e609b090c708aac9835f57f5182646e5dc0c9298d3a72608877584cc56`. |
| `node scripts/check_release_preflight.js --dist` | FAIL (известный P1-06): 6 строк несоответствий, две исходные причины UI `0.99` вместо `0.9.9`, повторяются в dist. Версии не менялись. |

SHA-256: `background.js 23a86a0c8af2efb6b17fe98aad65635e48e4b8c08cc16e92ea01a313060782d2`; `content.js 7eee0577ea023f87e4adac0ff5bf4812111d9152c11f56558cb577ef64ac32b3`; `engine.js 15e5e5b46091c0d904f8eead0bda9305329f12bd12e0fa0e7d21853210e9d80c`; `options.js 4fcbb1dea105cd3af8adac6fd48e4858f8b91d5c6c41ba7cfec837b4a4f71c99`; `data/neural_lm.bin.gz 9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068`.

## 2. Приватность в настоящем браузере

- **Firefox 162.0.1 (Playwright 1.66.1)**: полный неизменённый `tests/e2e/content_privacy.js` PASS, 42 строки PASS плюс финальное сообщение. Настоящий маркер из личного словаря в renderer, два origin, list/Ghost, spoofed host, поддельный MessageChannel/row index, native Tab/pointer и undo, resize/scroll, blur, OTP, disabled site и приватное окно. `window.find` на всех проверенных конфигурациях получил SecurityError, доступной selection с суффиксом не было. Принятая вставка намеренно видна сайту. Это подтверждает Firefox-часть P0-01/A3; не полный кроссбраузерный гейт.
- Firefox 162.0.1: полный `tests/e2e/context_privacy.js` PASS, включая CSS/ARIA/предков, изменение CSSOM, frame-local scope, OTP/password/CE и whitelist, блокирующий дочерний origin (A2).
- **Firefox ESR 153.8.0**: повторные `content_privacy_bidi_smoke.js`, `background_privacy.js`, `word_storage_options_bidi.js` PASS. Две приватные вкладки: cache hits false,false, обычные false,true, нет приватного обучения/сохранения, private exceptions scoped; web admin и новая retention-команда запрещены; opt-out false,false, нет обучения/журнала/маркера; после включения обучение возобновляется; полный reset очищает проверенные данные. Реальная options-страница: подтверждённое значение storage и действующего состояния, warning перед экспортом/reset, первый клик не меняет предпочтение, полный reset возвращает true. В последнем тесте клики синтетические DOM, фактического скачивания/копирования нет. Повтор B на Firefox 162.0.1 через штатный Playwright также PASS.
- **22/22** EDC-02/07/03/01 в реальном Firefox ESR: повторены все четыре скрипта (2+4+7+9 сценариев); все exit 0. Ограничения сценариев исходных тестов сохранены (EDC-02 искусственная задержка ответа, EDC-01 намеренное отказное поведение execCommand). Не утверждать отсутствие любых ошибок редакторов.
- Chromium: точный Chrome for Testing 161.0.8219.4 загружен из официального storage.googleapis.com и версия проверена. Полный `npm run test:e2e` стартовал, но процесс завершился до UI из-за `process_singleton_posix.cc:299: socket() failed: Operation not permitted`. Повтор в разрешённой среде с отдельным HOME дал ту же ошибку. **Runtime Chromium не проверен**, в том числе C1–C5 persistence, настоящие Chromium IME/clipboard, runtime MV3 wake/restart и A3. Сборка не заменяет тест.

## 3. Дополнительная сетевая проба (новая)

`tests/e2e/c2_privacy_network_bidi.js`, Firefox ESR 153.8.0, локальные страницы на двух портах (разные origin), два отдельных профиля: horizontal и фактический inline Ghost. В каждой из четырёх комбинаций:
- положительный контроль: движок действительно возвращает синтетический личный маркер, renderer видим и правильного layout; DOM/attributes/events страницы не раскрывают полный маркер или суффикс; `window.find` SecurityError и нет читаемой selection;
- явное принятие Tab вставляет полное слово, Backspace восстанавливает префикс, потеря фокуса очищает renderer, OTP не изменяется T9;
- HTTP/S события BiDi фиксируются после запуска адаптера; положительный контроль — реальный fetch страницы на собственный loopback. HTTP/S наружу блокируется адаптером. В отдельной временной копии background обёрнут fetch до старта: он делегирует оригиналу и считает только схемы/категории назначения, не payload, текст, заголовок или полный URL.

| Режим | Реальные page-control | Прочие loopback события | Внешние наблюдаемые HTTP/S | Background packaged fetch | Background loopback harness | Background HTTP/S external / unknown |
|---|---:|---:|---:|---:|---:|---:|
| horizontal | 2 | 4 | 0 | 9 | 1 | 0 / 0 |
| inline Ghost | 2 | 4 | 0 | 9 | 1 | 0 / 0 |

Обе строки PASS. В обоих случаях 0 BiDi-событий для test-only background report **несмотря на подтверждённое получение локальных отчётов сервером**. Это важное ограничение: BiDi page network events не обеспечивают полного наблюдения фонового HTTP. Перехватчик отдельно подтвердил положительные packaged fetch и loopback setup, не было внешних вызовов в исследованных путях. Статический поиск production `fetch(` даёт только пять мест в `src/background/04_dictionaries_and_idb.js`, все используют `chrome.runtime.getURL`; в проверенных entry points не обнаружено XMLHttpRequest/WebSocket/sendBeacon. Renderer `privacy-display.html` запрещает network через CSP connect-src none. Это доказательство для выбранных сценариев и API, **не OS packet capture**, не наблюдение всех браузерных подсистем, не unrestricted egress и не полный C2 сетевой gate. Не перепутать тестовые loopback отчёты с сетевым поведением распространяемого пакета. Для закрытия P1-07 нужен origin-attributed журнал всех функций, включая cold start, updates, экспорт (без отправки), фоновые процессы, и отдельный Chromium-прогон.

## 4. Лимиты и пользовательский контроль — сверка с фактическим кодом

`src/background/01_state_and_caches.js:22–30,47–48` фиксирует 2000 bigram, 1500 trigram, 500 unknown, 50 autocorrect log, 300 suppression, 300 dismissal, 30 day buckets / 100 typo pairs / 30 speed samples, action ledger 200 и undo IDs 300. Применение: `03_adaptive_and_storage.js:69–70,146–148,231–234,586–588`, `05_queries_and_learning.js:794–798,864–867`, `02_typing_stats.js:33,65,187,432–438,535–536`. Это cap записей, **не обещание календарного удаления через 30 дней**. UserDict/сниппеты/агрегаты остаются до удаления. C1 документы RU/EN описывают пределы, отключение новых автоматических лексических записей и то, что старые слова не стираются; при полном сбросе предпочтение возвращается в true (предупреждение видно). Рекомендация: при добавлении consent не считать reset автоматическим повторным согласием, отличать сохранённые данные от текущей обработки. Профиль без отдельного ключа по-прежнему default true. Доказательство не равнозначно нативному повторному открытию production-профиля/миграции между версиями (остаётся gate).

## 5. Повторная сверка официальных требований — 24.12.2026

**Chrome Web Store:** [Disclosure](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements), [FAQ §§6–10,14](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), [Handling](https://developer.chrome.com/docs/webstore/program-policies/data-handling), [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use). Google требует раскрывать локально обрабатываемые данные, публиковать политику, предоставлять заметное объяснение и осознанное подтверждение до обработки. FAQ прямо отделяет UI-объяснение от одной только политики/описания магазина. Факт кода: `settings.js:15,49,82–84` enabled/sessionVocabulary/learning/typing speed включены по умолчанию; `src/background/05_queries_and_learning.js:2539–2545` лишь записывает merged defaults при установке; отдельного first-run consent для обработки видимого контекста и сохранения слов не показано. Поэтому C1 controls не заменяют consent; **P1-02 / P0-05 gate** остаётся. Рекомендован отдельный подэтап для first-run gating, повторного согласия при изменении практик и отдельного необязательного хранения/контекста, включая update/reset, с тестом «до подтверждения нет обработки/записи». UI не менять в аудитной ветке. Google FAQ §9 также говорит о защите хранимых данных шифрованием, основная Handling policy сформулирована широко; код T9 не добавляет отдельное шифрование profile/backup. Проверить применимость к строго локальному профилю и подтвердить решение до релиза, не объявлять нарушение только потому, что отдельной криптографии нет и не обещать шифрование.

**Firefox AMO:** [Add-on Policies §§1.1,4,6](https://extensionworkshop.com/documentation/publish/add-on-policies/), [FAQ](https://extensionworkshop.com/documentation/publish/add-on-policies-faq/), [Built-in data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/). Mozilla определяет transmission как обработку вне расширения/локального браузера; явный локальный backup допустим без согласия на передачу. Если неожиданная функция не относится к основной цели/описанию, требуется opt-in. Следовательно, нельзя автоматически переносить Chrome формулировку о локальных данных на AMO transmission. `required: ["none"]` остаётся кандидатом при полном подтверждении отсутствия передачи; в manifest ещё нет декларации, она требуется для новых листингов с 03.11.2025. Для старых версий Firefox (<140) отдельно проверить требования к consent при фактической передаче. Подтверждение AMO §6.3 запрета раскрытия локального текста сайтам и хранения private-данных оставляет P0-01/P1-01 к окончательной приёмке, несмотря на зелёный Firefox.

**Черновик первого запуска (не утверждён, не реализация):**

RU: «T9 обрабатывает набираемый текст и, при включении словаря сессии, ограниченный видимый контекст страниц локально в браузере для подсказок. Можно разрешить хранение исходных слов и истории для персонализации либо пользоваться без новых автоматических словесных записей. Текст, который вы фактически набрали или вставили, доступен сайту; непринятое предложение защищено в проверенных сценариях; стандартные чувствительные поля исключаются по распознаваемым признакам. Настройки и удаление данных доступны отдельно». Предлагаемые отдельные действия: включить T9; разрешить словарь сессии; разрешить автоматическое хранение. Отказ от необязательного хранения не должен выключать базовую помощь; до отдельного согласия на саму обработку не активировать её.

EN: “T9 processes text you type and, if enabled, limited visible page context locally for suggestions. Personalization can retain words and correction history; you can choose to use T9 without new automatic text retention. Text actually entered or accepted becomes available to the website; unaccepted suggestions are protected in the verified scenarios. Recognized sensitive fields are skipped. Data controls and deletion are available separately.” Separate choices for enabling T9, session vocabulary and automatic retention; declining optional retention preserves basic help. Final text must match final verified implementation and options; no owner/contact, date, public URL or store representation invented.

## 6. 18-D / редакторы — фактические регрессии

Полный `run_e2e.js --firefox`: **FAIL**, после успешных четырёх iframe-проверок — таймаут первоначальной видимости inline Ghost на textarea с soft wrap (`ghost.js:30–55,77`). Повтор на родителе A+B `7fbb21a` в той же версии Firefox с отдельным чистым профилем воспроизвёл именно этот таймаут. Это не доказанная новая регрессия C1; проблема существовала до неё. Отдельный групповой прогон `c2_firefox_remaining.js` — 8/11 групп PASS, три FAIL:

| Группа | Результат |
|---|---|
| geometry textarea / contenteditable | FAIL, не появилось ожидаемое продолжение после soft wrap, 15 s исходный timeout. |
| geometry open shadow / shadow keys | PASS, обе группы (wrapping, nested scroll, resize, zoom, hidden keys + Escape/selection/Tab/Backspace/Ctrl+Right). |
| layout burst textarea / CE | textarea PASS 6 серий; CE FAIL `ghost.js:199`, 1500 ms ожидание. Причина не изолирована; не менять порог. |
| Ghost typing textarea / CE | 8/8 исходных assertions PASS (4 темпа × 2 вида поля). Но continuity хуже прежней цели 18-D: textarea gaps 5/6/6/5, blank frames 22/19/17/13, p95 145/53/39/46 ms; CE gaps 5/5/5/5, blank frames 22/20/23/13, p95 63/37/58/31 ms (50/60/70/100 WPM). Подтверждён известный компромисс защищённой асинхронной отрисовки, не доказана потеря текста. |
| B1/B2 | 9/9 PASS на штатном Playwright Firefox (Tab/Space трёх редакторов, Ctrl+Right, Alt+Right, Alt+2). |
| layout-only | PASS 20/20 textarea/CE, исходные сроки ожидания неизменны. |
| editors-only (первый) | ProseMirror 3/3 и Slate 3/3 PASS. React Tab FAIL: вместо принятия осталось исходное слово, focus=false, DOM/model/form согласованы. Quill не достигнут. Последовательный повтор кандидата и A+B: **12/12 PASS в каждом**, первый React сбой остаётся в журнале. |
| frames-only (первый) | 127.0.0.1 обе проверки, localhost resized/undo PASS; последующий Tab localhost FAIL, исходный текст сохранён, focus=false. В основном прогоне эти же iframe проверки были PASS; последовательный повтор кандидата снова FAIL на той же строке, а родитель A+B прошёл 4/4. То есть 2/2 отдельных frames-only прогона кандидата FAIL в этом окружении против 1/1 PASS родителя; основной прогон обеих версий прошёл iframe. **Кандидатный риск регрессии**, не доказанная причина C1. |
| Ghost typing benchmark (стандартный) | 6/6 строк завершено (auto/long × 50/60/70 WPM); цель 137 chars, auto сохранил 69/70/70 клавиш, long 57/57/56, p95 57/54/50 vs 126/39/124 ms. Окружение с параллельно запущенными аудитными тестами; не делать нормативные сравнения latency. |

**Приоритет P1-C2-01**: geometry и continuity, изучить обычную textarea/CE, координаты каретки после программного заполнения и защищённый renderer ACK; безопасно отказывать при невалидной геометрии, но не терять штатную acceptance. **P1-C2-02**: React/iframe Tab иногда остаётся нативным даже после наблюдения подсказки; проверить гонку актуальной revision/ACK и snapshot в момент доверенного keydown, не отключать fail-closed и не ослаблять assertions. Конкретные guards: `src/content/05_popup_ui.js:84–91,111–127` (matching revision/serial, visibility), `src/content/07_suggestions_and_actions.js:191–194,1014–1019` (проверка target/context/guard перед применением); `tests/e2e/frames.js:26–33` читает защищённую подпись после End, затем сразу Tab. Прочитанная через trusted automation подпись не доказывает, что в момент keydown ACK актуальной ревизии получен. Это гипотеза, не инструментально доказанный причинный диагноз. На обнаруженных шагах введённый текст сохранился; потеря текста не доказана. Повторяемый кандидатный frames-only сбой при зелёном родителе требует проверки перед любым слиянием, независимо от отсутствия changes в content.js; причинная связь с C1 не доказана. **P1-C2-03**: CE layout burst deadline 1.5 s, нужен повтор при одинаковой нагрузке и сравнение родителя. Отдельно выполнить в Windows и Chromium. Исправления production в аудитной ветке не делались.


## 7. Что остаётся до выпуска

- P0-01: Firefox часть подтверждена; реальный Chromium, менее новые поддержанные версии, нет полного proof всех side channels. Не отмечать P0 закрытым.
- P1-01, P1-08/09, P2-03/04: B исправления подтверждены Node и реальным Firefox в проверенных сценариях; нативные restart/migration/Chromium и C2 acceptance остаются.
- P1-02 / P0-05: первый запуск/согласие, решение по retention-at-rest, финальный RU/EN текст и публичный контакт/URL/Privacy Practices; не утверждены владельцем, ничего не отправлено.
- P0-02: декларация AMO, P0-03/04: права и комплект уведомлений; P0-06: reviewer source package/архивы; P0-07: правомочный издатель/статус. Их не закрывает успешная сборка. Словари и веса не менялись, отдельная licensing-ветка не вливалась.
- P1-07: полная матрица двух браузеров, нативная миграция, сеть всех функций; P1-06: версии; P1-04: отдельная проверка минимальных разрешений. P1-05: checker готов, выпуск должен обязать его прохождение.
- P3-01: сделать лимиты и различие opt-out / удаление доступными в основном пользовательском UI, не обещать физическое стирание JS или данных вне расширения.

## 8. Повторение

```sh
npm ci
node build.js check
npm test -- --parallel --workers=3
node scripts/benchmark.js
node scripts/benchmark_hard.js
node scripts/benchmark_predict.js
node scripts/benchmark_ksr.js
node scripts/benchmark_predict.js --holdout
node scripts/benchmark_ksr.js --holdout
node scripts/benchmark_punctuation.js --compare scripts/punctuation_baseline.json --gate
node build.js all
node scripts/check_release_package.js
node scripts/check_release_preflight.js --dist
npx playwright install firefox chromium
node tests/e2e/content_privacy.js
node tests/e2e/context_privacy.js
node tests/e2e/background_privacy.js
node tests/e2e/run_e2e.js --firefox
node tests/e2e/run_e2e.js --firefox --editors-only
node tests/e2e/run_e2e.js --firefox --layout-only
node tests/e2e/run_e2e.js --firefox --frames-only
node tests/e2e/run_e2e.js --firefox --ghost-bench
node tests/e2e/c2_firefox_remaining.js
npm run test:e2e
node tests/e2e/content_privacy.js --chromium
```

ESR-сценарии: указать `T9_FIREFOX_ESR_PATH` и `T9_FIREFOX_BIDI_ADAPTER` (проверенный [адаптер](https://github.com/Qrandy1/T9/blob/98f2fd0d5b45fce3b857dabd08b2283ce6f4158e/research/editor-compatibility/firefox-bidi-adapter.js)), затем `node tests/e2e/c2_privacy_network_bidi.js`, `word_storage_options_bidi.js`, `content_privacy_bidi_smoke.js`, EDC скрипты (см. [EDC-документы](STAGE18_5_INTEGRATION_REHEARSAL.md)). Тестовые хелперы работают только на disposable copy, без реальных аккаунтов. Чтобы не скрывать сбои первых проверок от последующих, отдельный C2 runner запускает исходные assertions 18-D в независимых группах; экспортированы прежние helper functions без изменения обычного вызова и критериев.
