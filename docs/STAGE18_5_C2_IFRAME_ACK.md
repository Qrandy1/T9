# 18.5-C2: диагностика Tab во вложенном iframe и гонка ACK

Дата: 24.12.2026. Исходный кандидат: `6128b8c` (C2 audit, код C1 `e539b44`), контроль A+B: `7fbb21a`. Изолированная ветка, без изменения алгоритмов, версий, манифестов, настроек или критериев качества. Все вводимые строки синтетические.

## Воспроизведение

На Firefox 162.0.1 (Playwright v1589) повторили неизменённый `node tests/e2e/run_e2e.js --firefox --frames-only` поочерёдно на родителе A+B и C2, три чистых профиля каждого. A+B — 3/3 полных прогонов; C2 — 2/3 (ещё один отдельный успешный прогон). Ошибка C2 на 127.0.0.1 в `tests/e2e/frames.js:33`: после выделения, End, считывания подсказки и Tab ожидалось `["программу ",10,10,true]`, получено `["прогр",5,5,false]`. Это тот же класс симптома, что ранее на localhost. Сохранность текста подтверждена; частота и причинность C1 не доказаны. Git blob content.js у A+B и C2 идентичен (`86d86f31d5b564d88f4d2e7369531296974e6009`), исходники content также совпадают; поэтому нельзя считать это новой ошибкой кода C1.

Независимый `tests/e2e/c2_iframe_readiness.js` фиксирует публичную готовность, ревизию, наличие слотов, геометрию, opacity, фокус и каретку; приватный текст считывается только доверенным драйвером из extension-origin iframe. До изменения 6/6 immediate и 6/6 matched-ready повторов прошли. Снимок перед Tab не фиксирует внутренний serial, поэтому это не доказательство отсутствия гонки. Исходный тест не изменён и не заменён новым.

## Подтверждённая причина отдельного воспроизводимого класса отказов (P1)

`src/content/05_popup_ui.js`: `paintProtectedDisplay` на каждый вызов увеличивал `protectedPaintSerial`, в том числе при полностью идентичном payload (ревизия, слоты, текст, типографика, геометрия, объявление). Повторный вызов возможен от ResizeObserver/MutationObserver/scroll в `src/content/08_autocorrect_and_events.js:1834–1885`. При этом старый renderer оставался видимым и `data-t9-privacy-ready=true`, но `protectedViewReady` сравнивал последний отправленный serial с подтверждённым. До свежего ACK `applySuggestion` отказывался, а Tab штатно переводил фокус (`src/content/07_suggestions_and_actions.js:1014–1019`, `src/content/08_autocorrect_and_events.js:1568–1573`). Сам отказ правильный для нового/изменённого payload; ошибкой является искусственно созданный новый serial отрисовки при точном no-op.

Детерминированный `tests/e2e/c2_repaint_ack.js` работает с одноразовой **тестовой копией** пакета: подсчитывает вызовы paint без вывода текста, задерживает ACK дубликата на 1200 мс, меняет класс предка без CSS-эффекта, проверяет реальный Tab. До исправления на 127.0.0.1 serial 1→2, на localhost 2→3, ревизия 11 и видимость одинаковы, payload дублирован; 0/2 принятия, текст сохранён. Это достоверное воспроизведение гонки, но не инструментальный захват причины каждого исторического случайного отказа.

## Исправление

`src/content/05_popup_ui.js`: точное сравнение полного payload в пределах текущей ревизии и жизненного цикла защищённого порта. Идентичный paint не продвигает serial и не пересылает payload; любое различие геометрии, текста, слотов, стилей либо объявления требует новый ACK. При скрытии/инвалидации/перенавигации временное сравнение очищается. Дополнительная строка существует только в изолированной памяти content script до инвалидации, не сохраняется и не попадает в DOM/логи/сеть. Не изменены проверка подлинного пользовательского действия, проверка целостности renderer iframe, актуальность serial/revision, слоты, фокус, контекст, геометрия и обработка native Tab. Бандл пересобран из исходника.

Контроли с test-only задержкой ACK реально изменённой геометрии: до подтверждения Tab обязан оставить исходный текст; после ACK — принять видимую подсказку и восстановить исходный префикс через Backspace. Никаких обходов проверок и принудительного перехвата Tab.

## Проверки и остаточные риски

- Чистый локальный клон коммита с изменением: `npm ci --cache <cache> --offline`, `node build.js all`, `node build.js check`, точное соответствие пакетов 26/26 файлов для обеих платформ. Исходный `content.js` 316629 Б; новый 316824 Б (+195 Б), запас 10856 Б до 320 КиБ. Firefox 14764149 Б, Chromium 14763984 Б; package checker PASS, не означает готовность релиза.
- Исходный неизменённый `frames-only` на чистом клоне: 3/3 полного прогона (12/12 групп), оба origin — Tab, Escape, выделение, undo/redo, Backspace и Ctrl+Right. В полной Firefox серии iframe также 4/4. Новый диагностический прогон 4/4 immediate и 4/4 matched-ready.
- Детерминированный ACK stress: улучшение 0/2 → 2/2 no-op. Контроли 2/2 отказа до ACK изменённой геометрии, 2/2 принятия после ACK с undo. Всего 6/6 сценариев на двух origin; на pending-контролях подтверждено, что новый serial=2, ACK serial=1.
- Firefox A3 `content_privacy.js`: PASS (оба origin, list/Ghost, spoofed host, forged pointer/index, resize/scroll, blur, OTP, disabled site, private window, обычный Tab и undo). A2 `context_privacy.js`: PASS (CSS/ancestor/ARIA, CSSOM, frame-local, password/OTP/CE, whitelist).
- Firefox editors-only 12/12 (ProseMirror, Slate, React, Quill), layout-only 20/20.
- Полный Node: 39/39 suites PASS (332.18 с), только прежние 3 known failures из `tests/known_failures.json`; C1–C5 и `test_protected_renderer_fail_closed.js` пройдены.
- Бенчмарки: 112/112 автозамен, FP 0/40, 0/16, 0/53; hard 121/121, FP 0/184; пунктуация 167 TP / 0 FP / 109 FN, protected 0/183. Content init 0.342 мс, heap 57.7 МБ, бюджет соблюдён. Замеры зависят от загрузки среды; не оценивать как сравнительный выигрыш скорости.
- Полная Firefox E2E остаётся FAIL: прежний soft-wrap textarea `ghost.js:45,77` (15000 мс), caret rect 0×0, подсказка отсутствует. Это подтверждено ранее и на A+B, поэтому не относить к новому исправлению ACK. Отдельный CE layout-burst риск не проверялся повторно в этой задаче.
- Chromium 161.0.8219.4: официальный Chrome for Testing получен, версия проверена; повтор запуска `--frames-only` в одноразовом профиле остановился до тестов: `process_singleton_posix.cc:299 socket() failed: Operation not permitted`. Chromium runtime не подтверждён; проверка A3/P0-01 остаётся открытой до доступной среды. Не обходить ограничения запуска.

C2 не закрыт: подтвердили и устранили один воспроизводимый класс случайного Tab-отказа, а не все возможные отказы. Сохранены неизменённые тесты, требования C1/C2, остаточные проблемы Ghost geometry/CE, consent/права/версия/публикация. Не сливать с work автоматически.

### Воспроизведение

```sh
npm ci
node build.js all
node build.js check
node tests/e2e/run_e2e.js --firefox --frames-only
node tests/e2e/c2_iframe_readiness.js --runs=3
node tests/e2e/c2_repaint_ack.js
node tests/e2e/content_privacy.js
node tests/e2e/context_privacy.js
node tests/e2e/run_e2e.js --firefox --editors-only
node tests/e2e/run_e2e.js --firefox --layout-only
npm test
node scripts/check_release_package.js
```
