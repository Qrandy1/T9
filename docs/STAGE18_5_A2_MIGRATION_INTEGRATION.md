# T9 — промежуточная интеграция A2 + native profile migration

24.12.2026 UTC. Ветка `integration/dot-a2-migration-candidate`. Это отдельный технический кандидат, **не** выпуск v1.0, не merge в work/main, не утверждение P0/C2 закрытых.

## База и состав

- Первый parent: `248845bb59521f083070cec5d7810f1dff04010c` (A2 sensitive fields 8bcdca2, независимые 44/44 и кумулятивный A3 d266aa9).
- Второй parent: `de3ffd57115ea6d075273c03f5a3c4ac9dd1ec17` (Astra native migration). Общий ancestor `6cd999906db2d96218af733d7e5e5668f030fcc0`.
- Merge commit: `9ee4301439866dd7a2985b26e39241c2528ec3d4`, exact tree `74dc0241e6d76a1477a7d4317f3bfe798b5c1383`. Локальный merge без конфликта (включая PLAN); remote tree побайтово совпал с локально проверенным tree.
- Runtime diff от 6cd9999: 4 content source modules + content.js из A2; 2 background source modules + background.js из migration. `git diff --exit-code` подтвердил отсутствие отличий A2 content и background Astra соответственно. Engine, модель, словари, manifest, версия, пороги и остальные production-файлы неизменны. Все тесты и документы parents сохранены.
- Test-only commit `daedd6951effa4d1592bfc581b8f7f95042d89d8`, tree `5c9a76d36a804b7aed0f519b0b3cb610af42a01b`. В candidate tree удалены шесть устаревших одноразовых branch-scoped diagnostic workflows, сохранены документы, тесты и исходные Git commits/ветки. Их заменяет один новый read-only, branch-scoped CI. Добавлен реальный Chromium A2 тест (22 динамических перехода, ordinary/private, реальное наблюдение sender и positive query/commit, отсутствие canary, закрытие защищённого renderer); существующий A3 harness только экспортирует четыре helper, оригинальный entry point прежний. Новый тест ещё не был реально пройден при подготовке этого отчёта.

## Независимая локальная проверка

Чистый checkout точного merge tree: Node v24.24.0, npm 11.21.3, Linux. `npm ci`, `node build.js check`, `node build.js all`, `node scripts/check_release_package.js` PASS; после Node повторная сборка и inventory совпали. Полный `PYTHONDONTWRITEBYTECODE=1 node tests/run_all.js --parallel --workers 2` **45/45** за 164,59 s, три прежних known failures без изменений.

| Пакет | Файлов | Bytes | inventory SHA-256 |
|---|---:|---:|---|
| Firefox | 26/26 | 14 767 704 | 51ba3cee303b5c7677437756e398240f9357b97ca7ce352d1168dfacd229e18c |
| Chromium | 26/26 | 14 767 539 | c89267d3997ffaf879a8dee666727e5784f1621116ae2fc0a9a811fddd4b5371 |

DEV diagnostics, выполнялись последовательно без закрытого RELEASE_TEST:
- benchmark: 112/112 autocorrect, 0/40 words, 0/16 pairs, 0/53 sentence FP; hard 121/121, FP 0/184, personal model 2/2; API errors 0.
- Predict DEV mirror 87,8% Top-1 / MRR 0,918; overall 81,4% / 0,861, avg 3,441 ms p50 3,108/p95 7,262, neutral MRR 0,986 без изменений.
- KSR DEV Top-1 30,9%, Top-3 38,8%; realistic compose 43,4/52,6%; avg 1,833 ms/step, API errors 0, textMismatch 0.
- Punctuation gate PASS: TP167 FP0 FN109, protected controls 0/183.
- content.js 318965 B (запас 8715 B); VM init 0,392 ms/frame; background heap 59,2 MiB в Node; оба в существующих бюджетах. Эти измерения не переносить на реальный browser paint или другие машины.

## Браузерная приёмка

[Windows CI run 51633568002](https://github.com/Qrandy1/T9/actions/runs/51633568002) на точном test-only commit daedd695. Статус при подготовке: queued. Три независимых jobs: full Chromium incl C1–C5 + ordinary A3 + private A3 + native A2; full Firefox + ordinary/private A3 + A2; native Chromium install/update и fault paths + Firefox update/restart с точным historical 12c2ed5 и synthetic fixture. Не объявлять pass по факту постановки CI. Порогов, таймаутов исходных тестов и production не меняли.

Дальше: ретест/разбор любых интеграционных отказов, обновить PLAN с фактическим результатом, затем добавить только завершённые и проверенные learning durability, E4, network/permissions/provenance/corpus work. Остальные агенты продолжают свои независимые ветки. Сетевой proof C2 и источник/права, consent, версии, лицензии, финальная упаковка и подписание требуют отдельного решения. Уникальные hashes старых архивов не относятся к данному merge.

## Первые реальные результаты (24.12.2026, 20:31 МСК)

[51633568002](https://github.com/Qrandy1/T9/actions/runs/51633568002) фактически исполнил commit `daedd695`/tree `5c9a76d3`; оба пакета совпали с Linux inventory. Сверены job logs и exit codes:

| Проверка | Реальный итог |
|---|---|
| Chromium full E2E (job 159598589288) | **PASS**, 94 PASS lines, 3/3 fixtures, reliability, C1–C5, реальное incognito C3; 257,00 s |
| Chromium A3 ordinary / private | **33/118 PASS**, exact real private browser context, six editor fixtures |
| Chromium native A2 | **22/22 transitions** (11+11 normal/real private), реальные положительные query/commit, no sensitive marker на фоне и в storage, clean private close; 11 дополнительных renderer-empty controls; без mock транспорта |
| Firefox full E2E (job 159598590233) | **39 PASS lines**, step success |
| Firefox A3 ordinary/private | **42 PASS**, step success |
| Firefox A2 targeted harness | **PARTIAL**: 11 private transitions PASS, затем снято EBUSY на временном sqlite-shm при cleanup; cleanup мог скрыть первоначальный сценарный сбой |
| Actual Chromium migration (job 159598590105) | **PASS 5/5 modes**: native/read/partial/options/reset; actual 0.9.9→0.9.10→0.9.11 events and previousVersion, fault/retry/IDB/restart preserved |
| Actual Firefox migration | **PASS** update/repeat/restart, настоящий временный add-on; не signed store installation |

Точечный test-only commit `7110437` сохраняет первичную ошибку, при отказе cleanup выдаёт обе ошибки и ограниченно повторяет удаление *собственного* temporary profile (никакие проверки, пороги и время сценария не ослаблены). [Retry 51634685680](https://github.com/Qrandy1/T9/actions/runs/51634685680) job 159602359425: cleanup уже не замаскировал причину; 11 private transitions PASS, далее ProseMirror DOM/model/submitted все `Прогр` вместо `прогр`. Источник settings.js:27 default autoCapitalize=true; test не фиксировал эту постороннюю к A2 настройку. Дифференциальное доказательство причины ещё не получено, поэтому не считать runtime regression исправленной. В `d250a7e` временный FF control copy явно задаёт autoCapitalize=false, ждёт сохранённое readback и оставляет точные исходные lower-case assertions, sensitive-message/renderer/model checks без изменений. Так фиксируется предусловие проверки privacy; обычная авто-капитализация по-прежнему тестируется отдельно. [Targeted retry 51635067155](https://github.com/Qrandy1/T9/actions/runs/51635067155) выполняется, итог не заявлен. Производственный runtime не менялся ни в одном retry.

## Итог закрытия узкого Firefox A2 gate (20:36 МСК)

[51635067155](https://github.com/Qrandy1/T9/actions/runs/51635067155) job 159603609300 на `d250a7e`: 11 actual private transitions и четыре editor cases (ProseMirror, Quill, React, Slate с explicit preview refresh) **PASS после фикса precondition autoCapitalize=false**, включая точные lowercase DOM/model/submission. Это подтверждает, что предыдущая ошибка регистров была зависимой от fixture configuration, а не потерей/дублированием текста. Ordinary profile остановился *до ввода* при readback ранней тестовой записи: true вместо false. Потенциальна гонка раннего preference write с initial install migration; точная причинность не установлена, не считать новым production fix и не скрывать. Предыдущие native migration fault tests остаются пройденными; известный gap между read/write отдельно документирован Astra.

`4cf03793d61c58f32ddd29876c57f1ee8b20f083` tree `76b72dea294aff1151e05a32146f676096da79bd` меняет только тест: в отдельной disposable Firefox copy наблюдает реальный onInstalled migration promise, ждёт его завершения и использует confirmed profile patch + actual readback перед текстовым тестом; отказ остаётся отказом. Никаких изменений production, privacy assertions, expected text, критериев времени сценария. [51635520099](https://github.com/Qrandy1/T9/actions/runs/51635520099) job 159605122147: Firefox 162.0.1, exact Firefox package 26/26, 14 767 704 B и inventory SHA совпали; **22/22 sensitive transitions + 8/8 editor/model/submission checks**, actual private и normal профили, оба с successful positive query/renderer and protected negative, процесс cleanup прошёл. Slate explicitly refreshed preview as in original harness. Exit 0. Не доказательство атомарности записи настройки *во время* install migration и не все нестандартные чувствительные поля.

**Итог промежуточной интеграции:** технические gates A2 + migration на неизменном merged runtime `9ee4301` прошли в описанной матрице: 45/45 Node; original full chromium 94 PASS, ordinary A3 33, actual private A3 118, native A2 22; full Firefox 39, A3 42, focused native A2 22+8; Chromium migration 5/5 modes, Firefox migration/restart PASS; DEV gates и оба пакета PASS. Исторический общий workflow остаётся red из-за описанного отдельного FF A2 теста, закрытого точным targeted retry. Это не финальная приёмка версии v1.0; C2 OS/network, consent, rights, stable branches B durability/E4/permissions, окончательная source archive и publisher decisions остаются отдельными. Source/runtime ни в одном test-only retry не менялись.
