# CRO-02: Chromium C3b — настоящий incognito и тестовый инспектор OOPIF

Дата: 24.12.2026. Runtime-база: `6cd999906db2d96218af733d7e5e5668f030fcc0`. Предшествующее независимое свидетельство: [STAGE18_5_C2_CHROMIUM_CI.md](STAGE18_5_C2_CHROMIUM_CI.md).

## Подтверждённая причина исходного timeout

В [первом Windows-прогоне](https://github.com/Qrandy1/T9/actions/runs/51587365786) тест C3b не получил popup до тайм-аута. Он смешивал три различимые ситуации: ошибку query, отсутствие защищённого renderer и отсутствие доверенного чтения отрисованной метки. Преждевременно считать это нарушением приватности было бы неверно.

На отдельном [диагностическом прогоне 51589837954](https://github.com/Qrandy1/T9/actions/runs/51589837954), workflow commit `19422126aff0487116b9b56fbb71f0bf1efbbfe8`, Chromium 161.0.8219.4 Windows Server 2025, production payload идентичен базе (26/26, inventory SHA-256 `404831539ebff1da7a98d36048a54db945a1270ab8b1b865a8306998d3ef0d38`). Обычные C1/C2/C4/C5 прошли. В тестовом временном профиле трассировка фона сохраняла только тип сообщения, факт ответа, статус и число кандидатов — без текста, URL или идентификаторов. Исходная проверка была сохранена и снова упала.

Непосредственные измерения после её timeout:

- Редактор находится в реальном приватном окне, введён синтетический префикс, focus/visibility true. Фон получил запрос `T9_QUERY` от incognito sender, ответ ok=true, suggestions=5, blocked=false, hasError=false.
- Родительский host и popup существуют, open=true, privacyReady=true, opacity=1, itemCount=5, slots=10, extension frame visible=true.
- Старый доверенный инспектор вернул 0 labels. `Page.getFrameTree` для page target имел 0 childFrames, rendererInFrameTree=false.
- `Target.getTargets` показал одну extension iframe target с **тем же incognito browserContextId и parentFrameId текущего page root**. Доверенный CDP attach к именно этому target подтвердил exact renderer location, 10/10 непустых отрисованных слотов и synthetic-prefix label=true. Никакой label не был передан странице или записан в лог.

Таким образом, первый тайм-аут **CRO-02 — ошибка тестового наблюдения OOPIF, а не отсутствие работающего popup**. На этом этапе ещё не подтверждались последующие C3b storage/cache/cleanup assertions; их необходимо запустить после исправления.

## Исправление (только тестовый код)

В `tests/e2e/profile_privacy.js` исправлено чтение protected renderer в настоящем Chromium incognito. Same-process direct child читается как раньше через Page.createIsolatedWorld при точной проверке URL. Если renderer находится в отдельном процессе и не фигурирует в Page.getFrameTree, инспектор ищет совпадающие TargetInfo в Target.getTargets. Новый `tests/e2e/incognito_renderer_target.js` требует точный chrome-extension URL, тип iframe, совпадение browserContextId и parentFrameId и **единственный** подходящий target. Если доказательства принадлежности нет, ответ пустой; тест не принимает чужую метку. Затем Runtime.evaluate с проверкой location считывает только extension-owned DOM в доверенном CDP; данные не встраиваются в page world, CDP session отсоединяется.

14 положительных и отрицательных контролей в `tests/test_incognito_renderer_target.js`: в том числе чужой профиль, другой parent, отсутствие identity, неправильный URL/type, неоднозначность. Исходные критерии, таймауты, шаги user actions и все C1–C5 assertions сохранены; diagnostic wrapper доступен только при явном env-флаге на одноразовом тестовом профиле. Код расширения, манифесты и веса не изменялись. См. первичную документацию [CDP TargetInfo / parentFrameId](https://chromedevtools.github.io/devtools-protocol/tot/Target/#type-TargetInfo) и [Chromium OOPIF](https://www.chromium.org/developers/design-documents/oop-iframes/).

## Проверка после исправления

Локальный чистый клон: npm ci, build check/all, package checker 26/26 × 2, **42/42 Node suites** (171.38 с, два worker), 3 прежних известных исключения без изменения, 14/14 target controls. Runtime inventory обоих браузеров соответствует точной базе. Никакого браузерного запуска в обычном Linux-окружении не предполагается за Chromium PASS; фактические данные браузера только из Windows CI.

Windows [повторная приёмка 51590535020](https://github.com/Qrandy1/T9/actions/runs/51590535020), [job 159454491517](https://github.com/Qrandy1/T9/actions/runs/51590535020/job/159454491517), CI commit `f6be28f4dae8b44150f6ae1a80d98a820e16ee5a`, tree `62fed627d2b3b97bdc9894202f7b48bbfc73c216`, общий run **success**. Встроенный Chromium 161.0.8219.4, Windows Server 2025, Node 24.24.0, runtime 26/26, inventory совпадает с базой. Два самостоятельных profile-only прогона на новых временных профилях:

| Прогон | Итог |
|---|---|
| Обычный, без диагностики | **C1–C5 5/5 PASS**, 61.65 с. C3b actual incognito storage/cache scope assertions исполнены полностью. |
| С включённой диагностикой | **C1–C5 5/5 PASS**, 58.04 с. Открытый popup по-прежнему 5 items/10 slots, Page.getFrameTree по-прежнему не содержит renderer (0 childFrames), но исправленный доверенный инспектор находит 10 labels, принадлежащих точному incognito renderer. |

Проверены C3a learning-off и C3b с настоящим incognito, временным игнорированием подсказки/подавлением автозамены, Tab, Escape, отсутствие записей в проверенных категориях обычного storage, сохранение normal suggestion/autocorrect и очистка временных scope после закрытия окна. Результат ограничен существующими assertions и сценарием: не является доказательством всех путей хранения и полного сетевого мониторинга. Изначальная ошибка инспектора воспроизведена, затем устранена; не ослаблены проверки и не изменён production.

**CRO-02 закрыт как дефект тестового инспектора; C3b реального Chromium и профильная матрица теперь подтверждены на этой версии.** Исходный отдельный A3 `content_privacy.js --chromium` в обычном профиле проходил, но A3 private renderer adversarial probe остаётся NOT VERIFIED (это отдельная проверка от C3b). CRO-01 iframe Tab и CRO-03 CE soft-wrap не исправлялись и не перепроверялись этим profile-only прогоном; полный Chromium E2E/C2 остаётся открыт. Никакой публикации, изменений версии, словарей, моделей или work/main. Не делать вывод о readiness v1.0 только на основании этих двух положительных прогонов.

Для будущей интеграции переносить отдельно только тестовый helper, assertions-preserving inspector и его регрессионные тесты; CI workflow ограничен этой веткой и не нужен в main/work.
