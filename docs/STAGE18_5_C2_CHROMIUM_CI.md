# Stage 18.5-C2: независимый Chromium CI (24.12.2026)

**Итог: частичная реальная приёмка, NO-GO.** Chromium действительно запустился на отдельном Windows-раннере. A3 обычного профиля прошёл в пределах сценариев, но три независимые серии завершились ошибкой. Не путать `continue-on-error` в отдельных шагах CI с успешным тестом: окончательная квитанция `prepare=success privacy=success frames=failure profile=failure full=failure`, общий run failure. Тесты, production, версии, модели, ресурсы и критерии не изменялись.

## Точное происхождение проверки

- Тестируемый кандидат: `6cd999906db2d96218af733d7e5e5668f030fcc0`, tree `a92a08aa82e2cf9d5e7621fde564d89524c52463` (подтверждены живым логом).
- Отдельная ветка `test/dot-chromium-6cd9999`, workflow SHA `696d5a28e874535ef6598911c5931bc3e5405fd0`. Workflow checkout использовал именно commit кандидата, а не изменяемую ветку.
- [GitHub Actions run 51587365786](https://github.com/Qrandy1/T9/actions/runs/51587365786), [job 159443988078](https://github.com/Qrandy1/T9/actions/runs/51587365786/job/159443988078). Windows Server 2025, Playwright bundled Chromium 161.0.8219.4, Node 24.24.0, npm 11.21.3. Фактические тесты выполнялись 24.12.2026 12:48–12:49 UTC.
- `npm ci`, установка bundled Chromium, `node build.js check`, `node build.js chrome`, `node scripts/check_release_package.js --target chrome` PASS. Runtime 26/26, 14 764 399 Б; inventory SHA-256 `404831539ebff1da7a98d36048a54db945a1270ab8b1b865a8306998d3ef0d38`, совпадает с кандидатом.
- Один job с read-only contents, timeout 25 минут, временные профили и локальные синтетические страницы. Workflow не публикует и не подписывает расширение; не использует секреты, личные данные, реальные профили или закрытые релизные примеры. Исторический блок socket() на другом Linux-окружении не помешал этому Windows-прогону.

## Матрица результатов

| Команда | Реальный итог | Что установлено |
|---|---|---|
| `node tests/e2e/content_privacy.js --chromium` | PASS, 33 строки PASS | Реальный engine выдаёт synthetic marker; обычный list/Ghost на двух origin, spoofed host, resize/scroll, blur/stale DOM, window.find/selection, forged click/index, native Tab/undo, OTP, dynamic password, отключённый origin. Непринятый marker не прочитан обычной страницей в проверенных сценариях. Реальный приватный renderer-window **NOT VERIFIED**, строка теста прямо это сообщает. |
| `node tests/e2e/run_e2e.js --frames-only` | FAIL, 1 PASS до отказа | 127.0.0.1 resized iframe, inline Ghost, Tab/undo/redo сначала работает. Затем отдельный клавиатурный сценарий в том же origin отказал при Tab после Shift+ArrowLeft/End. Последующие проверки до завершения не дошли. |
| `node tests/e2e/run_e2e.js --profile-only` | FAIL, 4 PASS до отказа | C4 iframe/динамические поля/SPA, C5 точная отмена, C1 reset/restart/settings-only, C2 export/import двух чистых профилей/restart — отдельные PASS. C3b real incognito: окно создано, тест не смог дождаться первого popup. Проверки storage/cache/cleanup после этой точки **не выполнены**, C3 целиком не PASS. |
| `node tests/e2e/run_e2e.js` | FAIL, 1 PASS до отказа | Обычная textarea Ghost geometry прошла. CE soft-wrap не прошёл критерий горизонтального выравнивания. Shadow, typing, editor matrix, остальные последующие проверки этого полного прогона не выполнялись. |

В обычном A3 `window.find` поддерживался и возвращал false, readableSelection=false; реального приватного окна A3 не было. Это свидетельство именно ограниченных проверок доступа страницы, не гарантия всех side-channel или полного сетевого мониторинга. Ранее Firefox A3 и полный E2E имеют отдельные подтверждения; этот Chromium результат их не отменяет.

## Подтверждённые отказы (три независимых входа в неизменённые тесты)

### CRO-01 — P1: Tab после выделения в iframe теряет фокус вместо принятия

- Доказательство, 12:48:32 UTC: `AssertionError: 127.0.0.1 iframe ["прогр",5,5,false]`; ожидалось `["программу ",10,10,true]`.
- Путь: `tests/e2e/frames.js:12`, `:33`, `:118`. В `textareaKeys` после Shift+ArrowLeft, End, видимого Ghost и чтения защищённого renderer активной подсказки следует настоящий Tab. Предыдущий отдельный resized-frame Tab/undo/redo PASS.
- Исходный текст сохранился; перенос фокуса и отсутствие принятия подтверждены. Причина не доказана. Симптом похож на исторические iframe Tab/ACK отказы Firefox до исправления повторного paint, но это не доказательство одинаковой причины, и прежний фикс остаётся.
- Следующий шаг: повторить в Chromium с наблюдением revision, paint serial/ACK и native focus в момент keydown, сопоставить с Firefox на том же SHA. Не ослаблять защиту принятия до ACK; не принимать скрытый/устаревший кандидат.

### CRO-02 — P1 / блокирует C3b-приёмку: real incognito popup не подтверждён

- Доказательство, 12:49:27 UTC: `Timed out waiting for C3b incognito popup for прогр (last=null)`.
- Путь: `tests/e2e/profile_privacy.js:132`, `:746`, `:1158`; вызывающий `run_e2e.js:537`. До тайм-аута тест удостоверяется, что расширению дан доступ в инкогнито, создаёт настоящее incognito window/tab, подключает CDP и вводит синтетический префикс. `getIncogPopup()` возвращает null как при отсутствующем/закрытом UI, так и при невозможности прочитать labels renderer через CDP/OOPIF.
- Нельзя на основании одного null утверждать, что production вообще не показал подсказку либо что перепутаны кэши, и нельзя утверждать отсутствие утечки в непроверенных последующих шагах. Причина не установлена.
- Следующий шаг: раздельно проверить реальный target/window, content injected/settings readiness, sender.incognito и query result, наличие host/open popup, renderer ACK/labels и доступность доверенного CDP inspector. После устранения или подтверждения проблемы заново выполнить все storage/cache/temporary ignore/close-reopen C3b и отдельно A3 private renderer. Не отключать инкогнито-изоляцию и не выводить текст в логи.

### CRO-03 — P1: CE soft-wrap, горизонтальная геометрия Ghost

- Доказательство, 12:49:34 UTC: `contenteditable soft wrap {"mode":"inline","dx":4.015625,"dy":0,"width":36,"overflow":162}`.
- Путь: `tests/e2e/ghost.js:74` (assert `abs(dx)<3 && abs(dy)<3`), `:78`; `run_e2e.js:517`. dx 4.015625 px, на 1.015625 px больше предела; вертикальное совпадение, ширина и переполнение здесь корректны; обычная textarea PASS.
- На этом кейсе подтверждён отказ критерия выравнивания, не потеря текста. Сопоставить реальный DOM Range caret с формулой эталона (canvas monospace) и масштабом/метриками Firefox/Chromium; отдельно подтвердить реальный визуальный сдвиг. Не ослаблять критерий без доказательства ошибки эталона.
- Дальнейшие группы полного Chromium прогона не проверены, нельзя переносить Firefox editor matrix на Chromium.

## Заключение и запись в план

C2 и A1/A3 в целом открыты: обычный Chromium A3 подтверждён, actual private A3 не проверен, C3b отказал до проверок хранения, полный Chromium E2E не PASS. Закрыты только конкретные наблюдения выше; новых нарушений прав, consent или сетевых требований этот прогон не устанавливает. Ветка тестов не предназначена для слияния в work/main; CI запускается только при изменении своего workflow на узкой ветке, обновление отчёта и PLAN само по себе не запускает повторный job. Не отправлять расширение в магазины.
