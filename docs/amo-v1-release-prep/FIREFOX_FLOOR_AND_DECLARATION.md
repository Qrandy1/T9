# Firefox desktop v1.0: проверенный минимум и AMO declaration

24.12.2026 • base `975700cb65f792a47106016727084beac2589749` • version-only commit `336528498386f973017d172baa3f6d555cafe9c7`. Ничего не отправлялось в AMO. Chromium отложен.

> Исторический отчёт отдельной подготовки до C1. В [интеграционной цепочке](../FIREFOX_V1_RELEASE_CHAIN.md) значения версии/ESR/ID/activeTab сохранены, а C1 технически интегрирован: новый выбор и полный сброс возвращают pending (не старый default true). Для 42596f6 ниже приведена отдельная рекомендация с точным патчем. В рабочий manifest он не внесён.

## Выбор минимальной версии

Рекомендация: **`strict_min_version: "153.9.0"`**, сохранить `ru-t9@dev.local`. Mozilla [enterprise release notes](https://firefox-admin-docs.mozilla.org/release-notes/version/firefox-162...latest/) указывают 162 как текущую ветку и 153.9.0 как текущую ESR с 8 декабря 2026 г.; ESR 140 закончила поддержку. Выбран фактически проверенный текущий patch, не весь диапазон ESR 153. [Advisory 153.9](https://www.mozilla.org/en-US/security/advisories/mfsa2026-138/) подтверждает дату и исправления безопасности. Доступность более старых версий не проверена. [Mozilla signing root certificate](https://support.mozilla.org/en-US/kb/root-certificate-expiration) требует ≥128 либо ≥115.13 ESR для действующей подписи/обновлений после 14.03.2025; это граница подписи, не доказательство совместимости T9. Начальный 113.0 не является обоснованным заявлением поддержки. Firefox Android не заявлен.

| Реальный официальный Linux x86_64 браузер | Установить 1.0.0 на чистый профиль | Старый 0.9.9: ручное слово + opt-out | Temp update того же ID/профиля до 1.0.0 + backup | Реальный quit/reinstall в том же профиле |
|---|---:|---:|---:|---:|
| Firefox 162.0.1 | PASS | PASS | PASS | PASS |
| Firefox ESR 153.9.0 | PASS | PASS | PASS | PASS |

В обеих проверках `AddonManager` и `runtime.getManifest()` показали действительный ID/версию, badge `v1.0.0`, маркер миграции UI `uiStyleVersion=2`, реальный `T9_STATS` (571836 слов, словарь готов), одно синтетическое слово сохранилось после обновления и после quit/reinstall; штатная форма и checkbox отключили запись исходных слов, подтверждённое и физически записанное `false` сохранилось. Реальный файл backup скачан локально (9337 байт каждый, `appVersion=1.0.0`). DOM form/requestSubmit/checkbox были автоматизированы программно через реальную options-страницу, не прямой инъекцией storage. На чистом профиле политика `true` подтверждена фоновым API/checkbox, сохранённый ключ отсутствует (штатный default), **это не согласие впервые установленного пользователя**.

Временные add-ons устанавливались официальным BiDi WebExtension install; проверен `temporarilyInstalled=true`. После реального quit временный add-on отсутствует и явно переустанавливается на том же disposable profile. Это не AMO-signed установка, не AMO permission-consent prompt, не store update/upgrade из опубликованного ID. [Mozilla temporary install behavior](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) отдельно описывает удаление при restart. Подписанный XPI и реальная магазинная миграция остаются отдельным gate после законной подписи/review, до публичного rollout соответствующего обновления. Уникальность ID проверит AMO, произвольно не менять ([MDN ID](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings#id)).

### Воспроизводимость

Официальные архивы `https://archive.mozilla.org/pub/firefox/releases/<release>/linux-x86_64/en-US/firefox-<release>.tar.xz` проверены по `SHA256SUMS` из соответствующего release directory:

- 162.0.1: `0bba1f8c3c0187f1a1fff7de07ff4eb25a6524eb8ed2de8d638a2eed1e310d1a`
- 153.9.0esr: `59d3245692ab4522bac50a8fe06d55e5783f95fe0bae9416bc93b113d3d8bc99`

Чистые сборки из точных base 0.9.9 и version-only 1.0.0, отдельные worktrees, `node build.js firefox`. Запуск из release-prep worktree:

```bash
node research/firefox-v1-release-prep/firefox_install_update.js \
  /path/to/975700c/dist/firefox /path/to/3365284/dist/firefox \
  /path/to/162.0.1/firefox 162.0.1 /tmp/unique-stable.json
node research/firefox-v1-release-prep/firefox_install_update.js \
  /path/to/975700c/dist/firefox /path/to/3365284/dist/firefox \
  /path/to/153.9.0esr/firefox 153.9.0 /tmp/unique-esr.json
```

[Результат stable](../../research/firefox-v1-release-prep/evidence/stable-install-update.json), [ESR](../../research/firefox-v1-release-prep/evidence/esr-install-update.json), сохранены [initial stable](../../research/firefox-v1-release-prep/evidence/stable-install-update-first.json) и [initial ESR](../../research/firefox-v1-release-prep/evidence/esr-install-update-first.json). Первые попытки завершились timeout из-за ошибочного обязательного физического ключа `storeOriginalWords=true` на clean profile; исправлен именно harness: в `loadUserData` и `T9_WORD_STORAGE_POLICY` default true при отсутствующем ключе. Противоположный явно выбранный false проверялся как физически записанный. Подтверждённое значение и UI не ослаблены, иных повторов для зелёного статуса не делалось.

Стенд копирует только version-only dist во временную папку, меняет только manifest floor; в этой матрице исходный `activeTab` оставлен, независимая проверка его минимизации выполняется отдельно. 26/26 checked files; old inventory SHA-256 `51ba3cee303b5c7677437756e398240f9357b97ca7ce352d1168dfacd229e18c`; version-only inventory `569cc233cb122d8cfd68bb3013abd09d4827563402e1e5cfda4faa84b221f54a`; tested candidate + minimum `ef3715b3eb647a06473ab3b8772889f44eb19db1db30faa1083cbc2dd932c83c`. Tested manifest SHA `fa90abb9b9456c2946643adbd49da4e3a6e81799723686749c59cef796ff5469`. До/после все входные и тестовые package bytes идентичны. Только синтетическая disposable profile и deny proxy, внешний endpoint отсутствует; не новый C2 аудит.

## AMO data_collection_permissions для 42596f6

**Рекомендация для Firefox Desktop 1.0.0 — `required: ["none"]`, без optional.** В проверенных путях расширение не передаёт данные внешнему сервису ни по умолчанию, ни после включения персонализации. Локальная обработка текста и история подробно раскрыты в [политике](PRIVACY_POLICY_RU_EN.md). Отдельный экран T9 управляет обработкой в браузере. Утверждение владельца и проверка соответствия финальной версии остаются открытыми.

### Что показал реальный Firefox

Проверены [агрегаты 1fe6b66](https://github.com/Qrandy1/T9/tree/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/research/c2-egress-observatory/evidence) и [отчёт](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md). Firefox 162.0.1 Linux, runtime `975700cb65f792a47106016727084beac2589749`, стенд `f372b1cc463b27088d0338f824ad00dc9afe1111`. SHA-256 файла `firefox-bound-sanitized.json.gz` — `e2482f44aeaf9603a7e0bc0219c5cd718949a435c18207e0f20e4aea2a9e7200`, `combined-gate.json` — `8a638200b7fc00ee8e495e15204c11bd4fc32bb7a68b1f39d92f7370e03d6bde`. Оба совпали с опубликованными контрольными суммами.

- 12/12 контролей источника и 24/24 сценария. В нативных внешних HTTP-каналах Firefox 0 от расширения, 33 от системного контекста браузера, 0 неизвестных. Совпадений маркеров в наблюдаемом трафике прокси нет.
- Прокси заблокировал 48 внешних CONNECT. Для 18 установлена связь с системным контекстом браузера, 30 без установленного источника возникли до явной временной установки. Нативные каналы и CONNECT считаются раздельно.
- Статус Firefox `PARTIAL-UNATTRIBUTED`. Остались 5 нераспознанных локальных маршрутов, пробелы раннего запуска, фонового BiDi, выборки сокетов, DNS и UDP. Нет доказательства для постоянной подписанной установки. Новый сетевой прогон на 42596f6 или девяти замещённых ресурсах не проводился.

### Что изменилось с 975700c

Сверены [изменения до 42596f6](https://github.com/Qrandy1/T9/compare/975700cb65f792a47106016727084beac2589749...42596f647eab2b636c58cf33bdefede69191f4cd) и пути назначения в поставляемом коде. Версия и минимум Firefox изменились, разрешения сохранились. Появились выбор режима, проверка его записи, изоляция приватных запросов и проверка идентичности кэшей. Дополнительного канала передачи в этих изменениях не найдено.

| Поток | Назначение и вывод |
|---|---|
| Словари и модель | Все пять мест `fetch` в [загрузчике](../../src/background/04_dictionaries_and_idb.js) и background.js используют `chrome.runtime.getURL`. Один путь для двух starter JSON, ещё два для modern и slang, один для [двух словарей](../../languages.js), один для T9RM, T9NG и T9NL. [Пути](../../src/background/01_state_and_caches.js) заданы в пакете. Ввод и URL сайта не формируют адрес запроса. |
| Текст, домен, режим, статистика | Внутренние сообщения, storage.local, локальные кэши. [Выбор](../../src/background/05b_disclosure.js) открывает options.html#disclosure. Popup использует текущую вкладку для переключателя сайта. В просмотренных путях нет удалённого вывода модели, аналитического сервиса, storage.sync или внешнего обработчика сообщений. |
| Страница и ввод | [Защищённый фрейм](../../src/content/05_popup_ui.js) загружается с origin расширения и получает подписи через MessageChannel. [Правки поля](../../src/content/04_caret_and_editing.js), включая автоматические и события редактора, видны сайту. Сайт может сам отправлять содержимое. Доступ к полю не даёт права раскрывать сайту профиль или непринятые подсказки. |
| Экспорт и копирование | [Действия настроек](../../src/options/05_event_bindings.js) используют Blob, локальный файл и команду записи отмен в буфер. Есть предупреждение и подтверждение для личных данных. Удалённого получателя в коде нет. Синхронизация буфера или каталога другими приложениями возможна. FAQ прямо описывает локальный backup. Для буфера вывод основан на конкретном пользовательском действии и отсутствии сетевой отправки. |
| Чистое оформление | PNG статичны, emoji.js задаёт замороженную таблицу, глифы выводит система. Генератор и входы находятся только в source ZIP. |

[Политика Mozilla §6 и §6.3](https://extensionworkshop.com/documentation/publish/add-on-policies/) определяет передачу за пределы дополнения или локального браузера и отдельно ограничивает утечки и хранение данных приватного просмотра. [Built-in consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) обязателен для новых расширений с 03.11.2025, поддерживается на Desktop с 140. [FAQ](https://extensionworkshop.com/documentation/publish/add-on-policies-faq/) разбирает локальное сохранение. Проверенная [редакция первоисточников](https://github.com/mozilla/extension-workshop/tree/ea3fd355f2e5efe454ea7a9b55213758864c44f4/src/content/documentation).

### Точная правка

[Патч](patches/conditional-firefox-local-only-declaration.patch) меняет только `browser_specific_settings.gecko.data_collection_permissions` в manifest.json. Значение поля приведено ниже.

```json
{"required":["none"]}
```

| SHA-256 | Значение |
|---|---|
| manifest.json до правки | `bc7796874706dfb433eea21155d7d56a9a7e23306199bbcb2a1b50d0eab4e55c` |
| manifest.json после, 1382 B | `8c9bcba3690b4215191f7088eedc44b0f4e74e29cf5af974252198e2dd9cdd9b` |
| manifest.chrome.json без изменений | `9bef3d3be88abea721e663ea102955825ac886e6173011e09bb4b2522b031316` |

Применять по [инструкции сборки](OWNER_CHECKLIST.md) после [решения владельца](OWNER_DECISIONS.md). При новом внешнем получателе, передаче телеметрии, незаявленном раскрытии сайту или сохранении приватного ввода остановить выпуск. Для передачи установить реальные категории, обязательность и механизм согласия до отправки. Для утечки или записи приватного ввода исправить поведение. Замена строки в manifest сама по себе эти вопросы не закрывает.
