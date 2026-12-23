# T9: независимый аудит совместимости веб-редакторов

Дата: 23 декабря 2026 г. • База `integration/stage-18`: `12c2ed5a84be56669f63e4e165d086c936625f80` • Ветка `feature/dot-editor-compatibility`.

## 1. Вывод и границы

Цель — не только появление подсказки, но и сохранность текста, DOM и внутренней модели редактора: не терять/не дублировать символы, не менять соседний текст/параграфы, не повреждать форматирование или историю, не перехватывать нативные команды при безопасном отказе. Не считать скриншот с Ghost или успешный `execCommand` доказательством сохранности документа.

Все новые тесты, фикстуры, свидетельства и отчёт находятся в `research/editor-compatibility/`. Исходные манифесты, сборочные и рабочие модули, PLAN.md, существующие baseline и чужие ветки не редактировались. Тестовые страницы синтетические; сетевые сайты и аккаунты не используются. Сборка использует существующий lockfile (Node v24.24.0, Playwright 1.66.1, Quill 2.0.3). Временные профили без персональных данных, настройки обучения и адаптивного подавления отключены для воспроизводимости.

**Итог аудита:**

- Firefox ESR, настоящий unpacked extension: native матрица 75 строк — **59 PASS / 1 FAIL / 5 SKIP / 10 N/A**. Управляемые редакторы, консолидированные 65 отдельных случаев — **54 PASS / 2 FAIL (один и тот же PM undo defect) / 3 BASELINE_LIMITATION / 1 MIXED / 5 SKIP**. Отдельные styled CE real extension проверки — 2/2 PASS. Не складывать повторные, native и control counts как независимые дефекты.
- 7/7 штатных Node-контролей PASS. 2/5 VM контрактов PASS, 3/5 нарушения. Три целевых P1 regression path воспроизведены в Firefox (stock EDC-03; управляемый delay EDC-02; forced fallback EDC-01) и один P1 bare ProseMirror Backspace в stock Firefox. P0 необратимая потеря документа не доказана. Дополнительно P2 условное неверное применение default settings до hydration.
- Chromium — **BLOCKED** до выполнения assertions; Firefox реальный OS IME — **SKIP**, синтетические composition events и WebDriver не заменяют его. Полную совместимость Chromium, внешних сайтов и IME не заявляем.


## 2. Срез и история

Проверен актуальный remote `integration/stage-18` и локальный HEAD `12c2ed5` до создания worktree. Ветка уже содержит объединение `work@1223ac0`, `feature/17.7H-fixes@9c6445b`, `feature/18-ghost-reliability@f80d0df`, `feature/dot-stage20-preflight@c5d3338`. Другие независимые remote: `feature/18.5-background-privacy`, `feature/18.5-content-privacy`, `research/neural-error-detector`. Ни одна из них в аудит не сливалась. [План на зафиксированном кандидате](https://github.com/Qrandy1/T9/blob/12c2ed5a84be56669f63e4e165d086c936625f80/PLAN.md#L498-L519).

**Исторические свидетельства PLAN (не текущий прогон):** на интеграционном срезе 30/30 Node; Firefox отдельно editors-only 12, layout-only 20, frames-only 4 PASS; полный Firefox E2E остановился на soft-wrap textarea (ожидание inline Ghost), то же воспроизведено на прединтеграционном Ghost-срезе. Chromium был заблокирован `socket() Operation not permitted`. На Windows ранее запускались отдельные проверки Firefox, Chromium и темпов 50–100 WPM. История не доказывает текущую браузерную матрицу и не подтверждает, что soft-wrap — регрессия слияния.

## 3. Архитектура и исходное покрытие

| Слой | Предохранители | Критический пробел для сохранности текста |
|---|---|---|
| `02_dom_and_tokens.js:1–38,108–192` | поиск target через composedPath / открытый ShadowRoot, `getRootNode().getSelection()`, input(text/search)/textarea, подъём к CE root, фильтры чувствительных/неподдерживаемых полей | closed ShadowRoot, сложные управляемые редакторы и нетиповые caret/selection нуждаются в отдельно проверенном безопасном отказе |
| `04_caret_and_editing.js:139–406,424–607` | block/node ranges, mid-word tail, контроль строк и offset, `canReplaceRange` ограничивает замену одним text node | multi-node range нельзя заменять без семантики marks/atoms; безопасный отказ предпочтительнее повреждения структуры |
| `04_caret_and_editing.js:723–809` | нативный `execCommand`, setter для controlled input, проверка полного значения, память selection для точного Undo/Redo | редактор может преобразовать принятое значение; bool результата не разделяет фактическую правку, отказ и переформатирование (EDC-03) |
| `04_caret_and_editing.js:811–931` | Quill StaticRange beforeinput, затем нативное редактирование, generic beforeinput / paste и DOM fallback | отмена события/любое отличие DOM считается успехом без проверки ожидаемого результата/модели (EDC-01); управляемая модель может откатить или преобразовать DOM |
| `07_suggestions_and_actions.js:152–195` | Ghost acceptance проверяет exact snapshot текста, node/offset, focus и geometry | задержанные события model re-render, быстрое переключение между полями и перерисовка каретки требуют E2E |
| `08_autocorrect_and_events.js:199–499` | request id, epoch и checks input slice/context; отложенная автокоррекция после trigger | для CE поздний typo-ответ снова ищет suffix около уже перемещённой каретки; контекст слабее (EDC-02) |
| `08_autocorrect_and_events.js:888–1017,1864–1930` | обработка input, native paste/history, запрет подстановок во время composing, повторный запрос | synthetic `composition` не заменяет проверку настоящего browser/OS IME; нативная история разных моделей может отличаться |

**Existing E2E:** `tests/e2e/editor_models.js` — React controlled textarea, Quill, ProseMirror, Slate: DOM/model/form or serialized value, Ghost Tab, Space, Backspace, Undo/Redo, Escape/selection/Ctrl+Right. Но текст частично нормализуется, для ProseMirror исходный тест ограничен одним параграфом, Quill Delta/JSON сводятся к тексту; исходный набор не доказывает сохранность marks/embeds/параграфов. `tests/e2e/{fields,frames,ghost,ghost_typing,reliability,history,layout,races}.js` покрывают controls, открытый ShadowRoot, iframe resize/два origin, просроченные подсказки, раскладку, геометрию, несколько режимов ввода. Полный раннер fail-fast; новые строки независимы, с ожидаемым и фактическим результатом per case. Закрытые ShadowRoot, кастомные неиспользованные библиотеки Draft/Lexical и реальные внешние редакторы вне данного подтверждения.

**Политика Slate:** в интеграционной реализации `[data-slate-editor="true"]` intentionally preview-only (`04…:677–685`). Нативный Tab/Space, выбор текста и история должны сохранять модель; само отсутствие мутации Ghost не дефект. Не обходить этот guard ради зелёной матрицы.

## 4. Новый стенд

[README](README.md) содержит команды. `run.js` запускает локальный HTTP и штатное unpacked расширение в Playwright, подаёт только синтетические действия и фиксирует PASS/FAIL/SKIP/N/A/BLOCKED. `native-matrix.js` содержит input, textarea, rich contenteditable и вложенную разметку, открытый ShadowRoot, iframe. `framework-matrix.js` использует реальные пакеты React, Quill, ProseMirror, Slate, сравнивает DOM, модель, сериализацию/form value, caret и history. Программный setup устанавливает только фикстурное начальное состояние; фактические изменения идут через браузерные клавиши/вставку. Проверки совместимости с rich editor сравнивают соседние marks/ссылки, а не лишь plain text. Измерение IME через Chromium CDP отличается от работы настоящего системного IME; синтетический CompositionEvent явно маркируется отдельно. Реальная вставка должна наблюдать trusted paste и точный payload. Символы NBSP, генерируемые rich DOM для сохранения визуальных пробелов, нормализуются в некоторых проверках; исходные HTML/Delta/JSON сохраняются там, где это доступно. Это не гарантия byte-for-byte для всех Unicode edge cases.

## 5. Текущие проверенные результаты

### Настройка, сборка и Node

`npm ci` — PASS (38 пакетов), `node build.js all` — PASS (оба browser dist, существующие root bundles уже актуальны), `npm run e2e:fixtures` — PASS. [7/7 штатных отдельных Node-контролей](results/node-controls.json) — PASS, exit 0 каждый: `test_editor_ux_hardening`, `test_phase2_edit_selection_editors`, `test_ghost_display`, `test_regressions_and_popup`, `test_autocorrect_v2_content`, `test_autocorrect_safety_i`, `test_speed_documents`. Их mock/component покрытие включает IME lifecycle, ShadowRoot, midword, selection, layout, fast async autocorrect, field focus, native history model и Unicode. Полный Node suite и эталонные quality benchmarks заново не измерялись; это аудит совместимости, не изменение движка.

### Детерминированные контракты (Node VM)

[Результат](results/contracts.json): 2 положительных контроля PASS, 3 safety contract VIOLATION, exit 1 по замыслу. `contracts.js` извлекает фактические функции кандидата 12c2ed5 из исходных модулей; DOM и транспорт намеренно минимально подставлены. Эти сценарии воспроизводят ошибочные постусловия программного контракта, **не имитируют успешно пройденный браузерный тест**. Риск P1-кандидат до подтверждения реальным workflow.

### Chromium

Playwright CDN вернул HTTP 403 (бинарники отсутствовали). Доступный distro Chromium 156.0.8078.129 проверен отдельно с реальным процессом. Persistent extension profile не запустился: `FATAL:chrome/browser/process_singleton_posix.cc:297 ... socket() failed: Operation not permitted (1)`, SIGABRT. Независимая попытка обычного запуска штатного [component test](results/chromium-blocked.json) (не unpacked E2E, Node background mock) завершилась тем же fatal до browser context. **Ни одно новое браузерное assertion для Chromium не оценено.** Это BLOCKED инфраструктуры, не FAIL расширения. Не объявлять весь Chromium совместимым; запустить `run.js --browser chromium` на Windows/Linux с разрешённым Playwright browser process и временным unpacked профилем.

### Firefox ESR: реальные browser evidence

Использован Firefox ESR **153.8.0** (Linux, headless), не эмуляция: native WebDriver BiDi `session.new`, временно установлен unpacked `ru-t9@dev.local`. Стандартный Playwright browser download ограничен, поэтому локальный BiDi адаптер повторно использует тестовые матрицы. В нём `insertText` реализуется последовательностью настоящих WebDriver key actions; это не Playwright bulk insertion и не системный IME. Отдельно проверены storage readback, активные background настройки и прогрев словарного индекса (571836 слов). React/ReactDOM 19.3.1, Quill 2.0.3, ProseMirror view 1.44.4/state 1.4.4/model 1.25.13, Slate/slate-react/slate-history 0.148.0. Существующий профиль пользователя не используется.

**Дополнительная styled CE проверка [(2/2 PASS)](results/firefox-rich-ghost.json):** в `<em>` после соседнего `<strong data-keep="1">alpha</strong>` реальный Ghost «прогр» → «программу для » → Backspace исходный префикс, caret 11 → 20 → 11; реальный autocorrect «првиет» → «привет » → Backspace «првиет », caret 12 → 13 → 13. Соседний `strong` не изменён, italic span сохранён в HTML. Полное raw значение и разметка записаны.

**Три P1 контрактных дефекта с браузерными воспроизведениями разных уровней:**

- **EDC-03**: stock Firefox с настоящим extension logic и синтетическим formatter; `првиет` → `привет ` → formatter `ПРИВЕТ ` → нативный лишний Space: `ПРИВЕТ  `, caret 8 вместо 7. Все input events trusted, page errors 0. [Первое наблюдение](results/edc03-firefox.json), [повтор после прогрева и проверки active settings](results/firefox-bidi-edc03-rerun.json). Это не артефакт VM.
- **EDC-02**: [реальная инструментированная регрессия](results/firefox-delayed-ce.json), только временная копия bundle с контролируемой задержкой transport callbacks (T9_QUERY 1500 мс, T9_AUTOCORRECT 900 мс), без изменения логики автокоррекции/движка. Фактический результат ответа real engine «привет», reason `typo`. Same-node positive control PASS: первый абзац «один првиет » становится «один привет », второй без изменений. При перемещении настоящей каретки после enqueue в другой параграф «два првиет » callback меняет **второй**, хотя запрос был в первом. Первый остаётся «один првиет ». Результат FAIL; исходная и итоговая разметка, caret и ответ сохранены. Это подтверждает дефект при позднем ответе (длительность задержки тестовая, частота в реальных приложениях не измерена).
- **EDC-01**: [реальный Firefox при принудительном fallback](results/firefox-cancel-beforeinput.json). В отдельной disposable копии симулирован `execCommand` false, чтобы целенаправленно проверить ветку generic beforeinput. Actual native keypress Space и реальный DOM handler. Positive control: обработчик перехватил beforeinput и действительно применил «привет », caret 7 (PASS). Cancel-no-change обработчик вызвал `preventDefault`, не изменив DOM; T9 подавил исходный Space, итог «првиет», caret 6 вместо «првиет », caret 7 (FAIL). Trace содержит реальный ввод букв и canceled synthetic replacement event. Дефект fallback подтверждён условно, **не доказано**, что штатный Firefox или конкретный внешний редактор обычно попадает в этот путь без принудительной симуляции false.

**EDC-06, readiness (P2 / условное изменение текста вопреки настройке):** в исходных параллельных Firefox shards несколько имён/первых слов получали заглавную, хотя storage readback `autoCapitalize:false`; теплые повторы прошли. [Инструментированная отдельная регрессия](results/firefox-settings-hydration.json) задержала только применение фактически прочитанной настройки в content script (1200 мс), не изменяя ввод/редактирование. После hydration контроль `alpha` PASS; до hydration реальный ввод `alpha` стал `Alpha`, остаётся после получения false (FAIL). Настройка storage и background active false подтверждены. Это доказательство условной race readiness, не измерение частоты/латентности в нормальной среде. `[initSettingsSync]` асинхронно применяет значения, а `activateRuntime` подключает keydown до завершения чтения; редактирующие функции в этот промежуток используют defaults. Рекомендация: до подтверждения settings ready не вмешиваться в нативный ввод и не применять defaults, затем выполнить актуальный запрос актуального target.


### Матрица Firefox: native поверхности (включая Shadow DOM и iframe)

[Консолидированные 75 строк](results/firefox-bidi-native-consolidated.json): **59 PASS, 1 FAIL (EDC-03), 5 SKIP, 10 N/A, 0 BLOCKED**. Это итог каждого сценария с учётом точного повтора, не сумма прогонов. [Первый raw run](results/firefox-bidi-native.json): 38 PASS, 22 raw FAIL, 5 SKIP, 10 N/A. [21 тёплый повтор](results/firefox-bidi-native-warm-retries.json): 20 PASS, один строгий caret mismatch. В [независимом native-control](results/firefox-bidi-native-controls.json) Firefox Undo выбирает исходный заменённый токен, а не оставляет caret collapsed; [точный третий CE-повтор](results/firefox-bidi-native-ce-history-retry.json) подтвердил selection `[6,11]` и Redo исходной подсказки caret 20. Поэтому это нативная семантика Undo, а не потеря текста. Первоначальные ошибки ожиданий stale Tab (актуальное совместимое продолжение действительно можно принять) и холодного focus не скрыты: окончательные rows указывают источник повтора, состояние до/после и raw evidence. Быстрые 5/5 stale-повторов увидели актуальное совместимое продолжение без потери набранного префикса. Тёплые повторы проверяли активный dictionary и настройки. Нативный mixed typing без T9 [5/5 PASS](results/firefox-bidi-native-baseline-typing.json).

| Сценарий | input | textarea | ContentEditable | Shadow input | iframe textarea |
|---|---|---|---|---|---|
| Видимая подсказка / активность extension | PASS | PASS | PASS | PASS | PASS |
| Обычный RU/EN ввод | PASS | PASS | PASS | PASS | PASS |
| Быстрые trusted key events | PASS | PASS | PASS | PASS | PASS |
| Быстрый ввод + Tab / свежесть Ghost | PASS | PASS | PASS | PASS | PASS |
| Автозамена Space + Backspace | PASS | PASS | PASS | PASS | PASS |
| Ghost Tab + Undo/Redo | PASS | PASS | PASS | PASS | PASS |
| Замена выделенного фрагмента / caret | PASS | PASS | PASS | PASS | PASS |
| Правка середины / хвост сохранён | PASS | PASS | PASS | PASS | PASS |
| Перенос строки | N/A | PASS | PASS | N/A | PASS |
| Смена фокуса / поля | PASS | PASS | PASS | PASS | PASS |
| Trusted Ctrl+V (RU/EN + Ж🙂) | PASS | PASS | PASS | PASS | PASS |
| Native CDP composition (Firefox не поддерживает) | SKIP | SKIP | SKIP | SKIP | SKIP |
| Synthetic composition guard (не IME) | PASS | PASS | PASS | PASS | PASS |
| Controlled formatter: ровно один Space | FAIL | N/A | N/A | N/A | N/A |
| Вложенные HTML marks/link | N/A | N/A | PASS | N/A | N/A |

| Поверхность | PASS | FAIL | SKIP | N/A |
|---|---:|---:|---:|---:|
| input | 11 | 1 | 1 | 2 |
| textarea | 12 | 0 | 1 | 2 |
| contenteditable | 13 | 0 | 1 | 1 |
| shadow-input | 11 | 0 | 1 | 3 |
| iframe-textarea | 12 | 0 | 1 | 2 |

**Критически важные результаты:** trusted paste с emoji и UTF-16 caret 5/5, autocorrect+Backspace 5/5, synthetic composition guard 5/5 (не OS IME), nested HTML markup PASS. ContentEditable Undo точный текст с native selected-token caret, а Redo возвращает ожидаемый текст и caret. EDC-03 воспроизведён повторно, остается FAIL.


### Матрица Firefox: управляемые редакторы

Основной [57-строчный raw run](results/firefox-bidi-framework.json): **46 PASS, 6 FAIL, 5 SKIP**. В отличие от native консолидированного набора, здесь явно сохраняем первичные строгие assertions и отдельно указываем повтор/атрибуцию. Контролируемая React input и textarea проверяют exact DOM value, значение модели и FormData; Quill — visible DOM и Delta, ProseMirror — модель и JSON; Slate — DOM/text model и сериализация с отдельно проверенными block boundaries. Нативный OS IME не оценён для всех пяти. Числа не включают повторы и baseline без расширения.

| Сценарий | React textarea | React input | Quill | ProseMirror | Slate |
|---|---|---|---|---|---|
| Обычный/быстрый mixed RU/EN | PASS | PASS | PASS | PASS | PASS |
| Замена середины, selection/caret | PASS | PASS | PASS | PASS | PASS |
| Перенос / модель & сериализация | PASS | N/A | PASS | PASS | PASS |
| Focus switch с pending Ghost | PASS | PASS | PASS | PASS | PASS |
| Ghost Tab/Backspace (Slate preview) | PASS | PASS | PASS | PASS | PASS |
| Space autocorrect + Backspace | PASS | PASS | PASS | FAIL | PASS |
| Ghost/Native history Undo/Redo | PASS | PASS | PASS | PASS | FAIL |
| Trusted Ctrl+V после keyboard selection | PASS | PASS | PASS | FAIL | PASS |
| Native OS IME | SKIP | SKIP | SKIP | SKIP | SKIP |
| Synthetic composition selection | PASS | PASS | PASS | PASS | FAIL |
| Synthetic composition Undo/Redo | PASS | PASS | PASS | FAIL | FAIL |
| Форматирование соседнего mark | N/A | PASS | N/A | N/A | N/A |
| Форматирование соседнего mark | N/A | N/A | PASS | PASS | N/A |

| Поверхность | PASS | raw FAIL | SKIP |
|---|---:|---:|---:|
| react | 10 | 0 | 1 |
| react-input | 10 | 0 | 1 |
| quill | 11 | 0 | 1 |
| prosemirror | 8 | 3 | 1 |
| slate | 7 | 3 | 1 |

**Атрибуция 6 raw FAIL (повторы не затирают raw evidence):**

- ProseMirror bare autocorrect Backspace — **P1 EDC-07**, подтверждён несколькими реальными запусками; DOM/model/JSON после `првиет` → Space `привет ` → Backspace содержат `привет` (caret6) вместо `првиет ` (caret7). Trace: Backspace не prevented, затем trusted `deleteContentBackward`. У rich-context сценария поведение корректно. Это недоступная специальная отмена пользовательской опечатки, а не доказанная необратимая потеря соседнего документа.
- ProseMirror clipboard-preparation navigation — наблюдавшееся расхождение возникает **до Ctrl+V**. Exact no-extension control тоже после clipboard seed/refocus End и Home возвращается к caret16 (DOM кратко проходит offset0, модель остается16 и reconciles обратно). Реальный T9 затем по штатному правилу inline Ghost принимает ArrowRight при фактическом конце строки. Simplified refocus control проходит. Это подтверждённое межкомпонентное ограничение model/DOM selection после refocus, не установленный stale Ghost дефект T9 и не доказательство порчи clipboard payload.
- ProseMirror synthetic composition Undo/Redo — raw Undo удалил только последний символ (`alpha приве omega`), отдельный повтор и baseline PASS (`alpha beta omega`→Redo `alpha привет omega`), rich-history PASS. Неразрешённая интермиттирующая группировка искусственной composition/history: не подтверждён системный IME или однозначный дефект T9.
- Slate native-history: raw ожидание отмены отдельного Space не совпало с группировкой contiguous insert_text; контроль без T9 и с T9 возвращает полную исходную группу при Redo. Preview-only намеренный; не считать потерей текста или дефектом расширения.
- Slate — обе synthetic composition проверки воспроизводят удвоение `alpha приветпривет omega` с caret18 **также без расширения**. Это ограничение synthetic lifecycle/Slate fixture, не T9-attributable ошибка; native IME всё ещё SKIP.

**Дополнительные [4/4 PASS](results/firefox-bidi-framework-rich-extra.json)**: Quill и ProseMirror форматирование через real Ghost Tab/Backspace и autocorrect Space/Backspace сохраняло соседний strong mark в DOM/Delta/PM JSON; synthetic composition middle-selection + exact Undo/Redo также сохраняла форматирование. Не экстраполировать на embeds/любой rich editor.

**Итоговая [консолидация 65 случаев](results/firefox-bidi-framework-consolidated.json): 54 PASS / 2 FAIL / 3 BASELINE_LIMITATION / 1 MIXED / 5 SKIP.** 2 FAIL — два независимых сценария одного EDC-07 (bare PM Backspace, один с полной event trace), не два разных дефекта. `BASELINE_LIMITATION` означает воспроизведение того же исходного препятствия без T9; `MIXED` — raw failure и успешные повторы без установленной причины. [Положительные baseline controls](results/firefox-bidi-framework-baseline.json), [точные PM/Slate контролируемые повторы](results/firefox-bidi-framework-final-controls.json), [event traces](results/firefox-bidi-framework-final-traces.json), [raw Slate synthetic baseline](results/firefox-bidi-framework-slate-synthetic-baseline-raw.json) сохранены. [Исключённый exploratory run](results/firefox-bidi-framework-exploratory-excluded.json) учитывал ещё не выверенные настройки и первоначальный некорректный oracle Backspace; он не входит в итог, но не удалён.

| Консолидированная поверхность | PASS | FAIL | BASELINE_LIMITATION | MIXED | SKIP |
|---|---:|---:|---:|---:|---:|
| React textarea | 10 | 0 | 0 | 0 | 1 |
| React single-line input | 10 | 0 | 0 | 0 | 1 |
| Quill | 13 | 0 | 0 | 0 | 1 |
| ProseMirror | 12 | 2 | 1 | 1 | 1 |
| Slate | 9 | 0 | 2 | 0 | 1 |

**Actual ProseMirror clipboard:** [финальный исправленный test setup](results/firefox-bidi-framework-final-corrected.json) использует официальную model selection API только как предусловие `[6,10]`, затем реальный trusted `Ctrl+V` payload `Привет + EN`. Результат phase PASS: `alpha Привет + EN omega`, exact DOM/модель/JSON, caret `[17,17]`; не заявляет успешную keyboard-navigation после refocus. Slate native history в том же повторе совпала с baseline группировкой и точным Redo. В консолидации новые audit assertions уточнены только по реально наблюдаемым контролям; существующие тесты/критерии проекта не менялись.


## 6. Реестр рисков и воспроизводимые регрессии

**P0 не установлен:** необратимая потеря всего пользовательского документа не воспроизведена. Четыре P1 имеют реальные браузерные свидетельства с разной степенью контролируемого вмешательства (два stock, один задержанный response, один forced fallback).

Критичность: P0 — подтверждённая необратимая потеря/порча пользовательского документа; P1 — ошибочная правка чужого участка, поглощение/дублирование введённых символов или нарушение представления model/DOM с высоким риском; P2 — отказ безопасного режима, геометрия, временная некорректность UI/history без подтверждённой потери текста; P3 — пробел покрытия. Контрактные кандидаты не равны подтверждённому инциденту реального редактора.

| ID | Приоритет | Изолированное воспроизведение | Причина | Рекомендация для следующей ветки |
|---|---|---|---|---|
| EDC-02 | **P1 подтверждён** (наивысший риск) | `contracts.js`, [browser repro](results/firefox-delayed-ce.json), delayed typo: в одном CE запрос после «один првиет », затем каретка в другом параграфе «два првиет ». Callback предложил исправить второй узел вместо отказа. Контроль без перемещения исправляет первый. | `08…:407–473` пересчитывает suffix у текущей каретки, для обычного typo отсутствует строгая привязка первоначального текста/range/node/context; `handleKeyUp` и `handleMouseUp` не инвалидируют этот запрос так, чтобы исключить повторяющийся suffix. | Привязать запрос к конкретному root, оригинальному text node/range/caret, left context, revision/selection epoch; при структурном re-render или изменении caret отменять действие, а не переискать слово. Проверить два параграфа, одинаковые suffix, mouse/key navigation, быстрые события и focus. |
| EDC-01 | **P1 при forced fallback** | `contracts.js`, [browser repro](results/firefox-cancel-beforeinput.json), canceled fallback beforeinput без DOM change: `replaceContentEditableText` вернул `true`, исходный текст «првиет» остался неизменным. Контроль при реальной обработке beforeinput возвращает true с «привет ». В реальном браузере при принудительном fallback исходный Space проглочен, исходный typo остался; без forced native false частота не установлена. | `04…:865–891,927–931`: `preventDefault()` само по себе считается успешной правкой; `08…:1381–1391` в этом случае подавляет нативный Space. | Не смешивать canceled-with-no-change и committed. Ввести результаты `applied / declined / handled-but-transformed / uncertain` и точное постусловие. При отказе сохранить нативный trigger, не мутировать повторно модель, восстановить исходное выделение/каретку. |
| EDC-03 | **P1 подтверждён** | `contracts.js`, [stock Firefox повтор](results/firefox-bidi-edc03-rerun.json): controlled formatter после native execCommand выставил `ПРИВЕТ `, helper вернул `false`, хотя trigger уже присутствовал. Из-за этого keydown может пропустить нативный второй Space. Браузерная регрессия `native-matrix.js:controlled-formatter-space` подтвердила 2 пробела и caret 8/8 вместо одного с caret 7/7. | `04…:742–768` exact `nextVal` не совпадает с форматом модели, boolean false при `handled`, caller не подавляет оригинальный trigger (`08…:1381–1391`). | Разделить успешную семантическую/преобразованную правку и полный отказ. Определять факт потребления trigger по подтверждённой model values / selection; отменять подстановку ещё до мутации, если способ не восстановим. Добавить uppercase/phone mask/model sanitizer, events count и native Undo; не заменять на грубую DOM мутацию. |
| EDC-07 | **P1 подтверждён** | ProseMirror bare `првиет` → Space `привет ` → Backspace `привет` caret6, вместо `првиет ` caret7. [Повтор](results/firefox-bidi-framework-pm-rerun.json), [trace](results/firefox-bidi-framework-final-traces.json): ключ не prevented, затем native `deleteContentBackward`, DOM/model/JSON содержат исправленный, а не исходный токен. | Сильная гипотеза, подтверждённая selection shape: `08…:745–790` CE undo использует raw `sel.getRangeAt(0)`, а Ghost undo — `editorRange` (`08…:520`). При Backspace реально anchor/focus `{type:1,name:P,offset:1,previous:{type:3,text:"привет "}}`. `04…:408–421` нормализует такой equivalent caret; без нормализации suffix range выходит из text node в parent, что отклоняет `canReplaceRange` (`04…:681–685`). Hook результата helper в браузере не снимался; это наиболее вероятная причина, не утверждение о точном внутреннем вызове. | Нормализовать/валидировать equivalent caret перед каждым CE undo, сохранить same-block no-multi-node guard. Проверить raw text-node и parent offsets, bare/rich PM, actual Undo/Redo и Backspace, без искусственной правки marks. |
| EDC-04 | P2 / исторический известный риск | soft-wrap textarea: полный Firefox E2E ранее остановился при ожидании inline Ghost (PLAN, тот же сбой до слияния). | Не установлена причина в этом аудите; прежняя среда и замечания касались geometry/soft-wrap. | Повторить `--ghost-only` на целевом Windows/Linux; изолировать geometry и сравнить pre-integration, не менять timeout для сокрытия дефекта. |
| EDC-06 | P2, условно подтверждённая race readiness | [Firefox settings hydration](results/firefox-settings-hydration.json): до применения `autoCapitalize:false` ввод `alpha` стал `Alpha`; теплый контроль PASS. | `01_config_and_state.js:697–718`, `08_autocorrect_and_events.js:1881–1926`, `07_suggestions_and_actions.js:960–985`: default settings активны между lazy focus и storage callback. | До settings ready оставить нативное редактирование; при поздней инициализации использовать текущий field snapshot. Измерить частоту без инструментирования, не делать вывод о privacy режиме в этом аудите. |
| EDC-05 | P3 / открытое покрытие | Реальный Chromium не запустился; Firefox OS IME нельзя подтверждать CDP или синтетическим событием. Closed Shadow DOM, Lexical/Draft/реальные сайты не проверены. | Infra / отсутствующие интерфейсы и редакторы, а не дефект ядра. | Прогон на поддерживаемой Windows/Linux машине с Playwright браузерами; ручные native OS IME (RU/EN и нелатинская IME), multi-origin iframe, внешние сайты только на синтетических локальных репликах; не затрагивать персональные аккаунты. |

Важно: для `Ctrl+Z` проверять модель и сериализацию не только DOM. Для Space autocorrect текущий контракт `tryUndoLastAutocorrect` сохраняет trigger (`привет ` → Backspace → `првиет `), а Ghost Backspace восстанавливает исходный префикс без добавленного пробела. Slate preview-only следует нативной семантике. В отчёте это разные типы проверки. Не изменять существующие тестовые ожидания, чтобы скрыть различия.

## 7. Рекомендуемые следующие шаги

1. Начать с EDC-02 и EDC-07: browser repro с управляемой задержкой уже подтверждён; исправление выполнять в отдельной ветке. Никогда не применять позднюю правку в другой узел, даже если его suffix совпадает; восстановление исходной опечатки должно учитывать эквивалентные границы DOM caret в ProseMirror.
2. Развести результат программной правки и отмены события для EDC-01/03. Для форматируемых/управляемых редакторов получать согласованное постусловие значения, model transaction и selection; неоднозначный вариант должен безопасно оставить нативное действие редактору. Сначала регрессии, затем исправление (не сделано в аудите).
3. Оставить этот стенд независимым от production и quality gates. После проверки инфраструктуры добавить матричный запуск стандартного Playwright в чистых профилях Firefox и Chromium, а также запуск `contracts.js` как обязательный gate после устранения нарушений. Артефакты каждого браузера хранить отдельно.
4. Реальный системный IME, вложенный cross-origin iframe, closed ShadowRoot, ProseMirror embeds/marks и больше типов rich редакторов требуют отдельных доказательств до обещаний полной совместимости. Firefox BiDi, Chromium CDP, synthetic composition и VM mocks должны иметь разные метки в результатах.
