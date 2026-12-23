# Независимый стенд совместимости редакторов T9

База аудита — `integration/stage-18` @ `12c2ed5a84be56669f63e4e165d086c936625f80`. Все страницы синтетические и локальные, без пользовательских аккаунтов, внешних сайтов и персональных данных. Существующие исходники, манифесты, PLAN.md, эталонные метрики и ожидания штатных тестов не изменены.

## Запуск обычного браузерного стенда

Из корня репозитория (Node 22+, рекомендуемый 24):

```sh
npm ci
npx playwright install chromium firefox
node research/editor-compatibility/run.js --browser both --out /tmp/editor-compatibility.json
```

Стенд собирает обычные `dist/chrome`, `dist/firefox` и офлайн-bundle существующих React, Quill, ProseMirror и Slate фикстур; эти каталоги игнорируются Git. Подключает собраное расширение к временному профилю, раздаёт HTML и bundles только через loopback HTTP. Все страницы одного профиля используют настройки `learningEnabled:false`, `learnOnUndo:false`, `adaptiveAutocorrect:false`, `autoCapitalize:false`, `popupLayout:'ghost'`. Это контроль условий, а не изменение стандартных настроек расширения. `--browser chromium|firefox|both` и `--suite all|native|framework` позволяют повторить выборочно. Для Chromium, совместимого с загрузкой unpacked extensions, можно явно установить `T9_CHROMIUM_PATH=/absolute/path/to/chromium`. Обновлять эталон или менять production для улучшения результатов запрещено.

Пример проверки одного регрессионного кандидата (в отдельном профиле):

```sh
T9_NATIVE_EDITOR=input T9_NATIVE_CASE=controlled-formatter-space \
  node research/editor-compatibility/run.js --browser chromium --suite native --out /tmp/formatter.json
```

- `native-matrix.js`: обычные input/textarea, contenteditable, nested HTML, открытый ShadowRoot, iframe; реальные клавиатурные операции, проверка подсказки, Backspace, Undo/Redo, selection, middle, focus, RU/EN, native clipboard с проверкой trusted-события, CDP IME и отдельная синтетическая проверка composition.
- `framework-matrix.js`: настоящие локальные пакеты из lockfile React, Quill, ProseMirror, Slate. Проверяются DOM/модель/сериализация, положение каретки, клавиши и форматирование; Slate штатно preview-only (не требовать применения подсказки в ущерб безопасному отказу).
- `contracts.js`: детерминированные контракты реальных функций из `src/`, исполняемых в Node VM с подставленным минимальным DOM/transport. Это не браузер и не доказательство реального пользовательского события.

`PASS` = конкретная проверка успешно выполнена; `FAIL` = выполнена и нарушено утверждение, требуются анализ причины и контроль; `SKIP` = необходимый интерфейс отсутствует; `N/A` = неприменимо к полю; `BLOCKED` = стенд не запустился или инфраструктурная ошибка. Exit 0: все применимые проверенные строки PASS; 1: неуспешная проверка; 2: неполный прогон без FAIL. Нативные CE сравнения допускают NBSP вместо визуального пробела из-за собственной сериализации браузера; `Slate` fixture экспортирует текст без границ абзацев, поэтому границы отдельно проверяются в DOM. Не трактовать это как побайтовую проверку всех пробельных символов и невидимых знаков.

## Firefox ESR через WebDriver BiDi (проверенный альтернативный режим)

Подробная установка, контрольная сумма пакета и ограничения: [FIREFOX_BIDI_ENVIRONMENT.md](FIREFOX_BIDI_ENVIRONMENT.md).

Если браузеры Playwright недоступны, но установлен Firefox ESR с поддержкой `webExtension.install`:

```sh
npm ci
npm run build
npm run e2e:fixtures
T9_FIREFOX_ESR_PATH=/absolute/path/to/firefox-esr \
  node research/editor-compatibility/firefox-bidi-run.js --suite all --out /tmp/firefox-bidi.json
```

Это настоящий процесс Firefox со свежим профилем, реальным временно установленным расширением `ru-t9@dev.local` и native WebDriver клавиатурой/указателем. `firefox-bidi-adapter.js` переиспользует матрицы; его `insertText` реализован последовательными реальными нажатиями клавиш, поэтому это **не** доказательство поведения bulk insertText, CDP или OS IME. Native paste считается проверенным только после trusted clipboard event. CompositionEvent, созданный в JS, остаётся synthetic. `--no-build` можно использовать только при наличии актуальных собранных dist/fixture bundles. Настройки проверяются чтением из настоящего storage временного расширения и локальной передачей заранее известных тестовых ключей. Изменён только временный disposable add-on copy для задания параметров; рабочий dist не изменяется. Раннер не скачивает браузеры и не требует аккаунтов. Для повторов отдельных framework rows используйте `--include "<regex>"`; `--baseline` запускает выбранные native-editor controls без установленного T9 и не является проверкой расширения. `T9_NATIVE_CASE_REGEX`, `T9_NATIVE_EDITOR_REGEX`, `T9_NATIVE_WARMUP_MS=4500` позволяют повторить тёплые native rows. [Сырые и консолидированные JSON](results/) сохраняют раздельно фактические наблюдения, повторы и baseline; агрегаты не подменяют raw outcomes.

### Целевые rich-text регрессии Firefox

```sh
T9_FIREFOX_ESR_PATH=/absolute/path/to/firefox-esr \
  node research/editor-compatibility/rich-ghost-regression.js --out /tmp/rich-ghost.json
T9_FIREFOX_ESR_PATH=/absolute/path/to/firefox-esr \
  node research/editor-compatibility/delayed-ce-regression.js --out /tmp/delayed-ce.json
T9_FIREFOX_ESR_PATH=/absolute/path/to/firefox-esr \
  node research/editor-compatibility/cancel-beforeinput-regression.js --out /tmp/cancel-beforeinput.json
T9_FIREFOX_ESR_PATH=/absolute/path/to/firefox-esr \
  node research/editor-compatibility/settings-hydration-regression.js --out /tmp/settings-hydration.json
```

Первая команда проверяет реальный Ghost Tab/Backspace и Space autocorrect/Backspace внутри `<em>` с соседним неизменяемым `<strong>` (точные текст, raw HTML и caret). Вторая создаёт временную инструментированную копию уже собранного расширения, задерживает **только** callback транспорта реальных ответов `T9_QUERY`/`T9_AUTOCORRECT`, проверяет положительный сценарий без перемещения каретки и второй сценарий с другим абзацем. Не меняет рабочий `dist`, манифесты, production-логику редактора или движок. Без положительного контроля результат второго теста не считать доказательством stale mutation. Это инструментированная браузерная регрессия, отдельно от обычного E2E. Третья команда принудительно моделирует `execCommand` false только в disposable CE copy, чтобы активировать fallback; реальный beforeinput и клавиша Space с положительным handled-контролем проверяются в Firefox. Это доказательство дефекта при forced fallback, не утверждение, что штатный Firefox всегда возвращает false. Четвёртая команда задерживает только применение прочитанных content-side настроек на 1200 мс, проверяет сохранённый `autoCapitalize:false` и actual lower-case keyboard input до/после hydration; длительность искусственная, не измерение реальной латентности.

## Контрактные регрессии

```sh
node research/editor-compatibility/contracts.js
```

Exit 0 — все safety assertions соблюдены, exit 1 — зарегистрированы нарушения (на базе аудита ожидаются три), exit 2 — ошибка самого harness. Результаты записаны в `results/contracts.json`. Не игнорировать ненулевой exit при будущем исправлении.

## Штатные Node-контроли, выполненные без изменения assertions

```sh
for s in test_editor_ux_hardening test_phase2_edit_selection_editors test_ghost_display test_regressions_and_popup test_autocorrect_v2_content test_autocorrect_safety_i test_speed_documents; do
  node "tests/$s.js" || exit $?
done
```

Эти тесты используют существующую тестовую среду/моки; они не заменяют реальный E2E.
