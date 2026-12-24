# Предложение минимального release patch v1.0

База: `975700cb65f792a47106016727084beac2589749`. **Ни один patch не применён к production.** Это подготовка следующего явно одобренного release commit, а не утверждение готовности или разрешение публикации.

## 1. Минимальный переход версии

Один обязательный [version-1.0.0.patch](patches/version-1.0.0.patch) для версии `1.0.0` (не `1.0`, чтобы соблюсти текущий трёхкомпонентный preflight). Формат корректен для обоих магазинов: [Chrome manifest version](https://developer.chrome.com/docs/extensions/reference/manifest/version), [Mozilla manifest version](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/version). Владелец перед применением проверяет, что в соответствующем реальном store ID нет уже выданной версии ≥ `1.0.0`.

| Точный файл | Поле / literal | Было → станет |
|---|---|---|
| `package.json` | `version` | `0.9.9` → `1.0.0` |
| `package-lock.json` | `version` и `packages[""].version` | оба `0.9.9` → `1.0.0`; зависимости и integrity не меняются |
| `manifest.json`, `manifest.chrome.json` | `version` | оба `0.9.9` → `1.0.0` |
| `popup.html` | `span.version` | `v0.99` → `v1.0.0` |
| `options.html` | `span.badge` | `v0.99` → `v1.0.0` |
| `src/options/05_event_bindings.js` | JSON backup `appVersion` | `0.9.9` → `1.0.0` |
| `options.js` | сгенерированный `appVersion` | синхронное изменение по исходнику; `node build.js all` не должен вносить новые правки |

Не менять независимо версионируемые schema/backup format, IDs миграций, старые версии в исторических fixtures/reportах, зависимости, модели/словари или критерии. `tests/e2e/stage20_profile_migration.js` специально ожидает `0.9.9` в подготовленном fixture, а Firefox/Chromium историческая цепочка `0.9.9` → `0.9.10` → `0.9.11` не является доказательством реального signed обновления до `1.0.0`. Не выполнять глобальный search/replace; на окончательном артефакте отдельная проверка `0.9.9` → `1.0.0` с подтверждением ID и сохранённых данных, без ослабления исторического теста.

**Описание карточки не меняется version-only patch.** CWS берёт Summary из `manifest.description` (≤132 символов, [официальный формат](https://developer.chrome.com/docs/extensions/reference/manifest)); длинное описание вводится в Dashboard. Выберите один базовый язык из [листинга RU/EN](LISTING_RU_EN.md) и отдельно, если утверждён новый summary, замените `description` в **обоих** манифестах точной строкой `Автодополнение RU/EN, исправление опечаток и раскладки, сниппеты. Обработка в браузере.` (87 символов) или `Russian and English typing assistance: autocomplete, typo and keyboard layout correction, snippets. On-device processing.` (121 символ). Это optional metadata edit, не исправление версии; повторить сборку и package-check. Второй локализованный CWS summary не появится сам без `_locales`/`default_locale`. Не добавлять локализацию runtime в минимальный patch.

## 2. Независимые условные решения владельца

| Patch / статус | Предложение и GO |
|---|---|
| [conditional-firefox-no-transmission.patch](patches/conditional-firefox-no-transmission.patch) — **условный, не сертифицирован** | Только в Firefox `manifest.json`, в `browser_specific_settings.gecko`: `"data_collection_permissions": {"required": ["none"]}`. Новые AMO submissions с 03.11.2025 требуют декларацию. Значение `none` допустимо **только** если владелец подтверждает точный финальный runtime, сведения о передачах и правдивую публичную политику: согласно AMO, передача относится к обработке за пределами дополнения/локального браузера; явный локальный бэкап сам по себе допускается. Принятый текст оказывается в поле сайта; не приписывать сайту/браузеру неустановленную передачу T9. На принятом ограниченном аудите `1fe6b66` нет подтверждённых T9-origin external requests, но есть остаточные неизвестные события. Не превращать это автоматически в декларацию. Если подтверждена реальная передача — этот patch **не применять**: выяснить соответствующие типы данных, required/optional и реализовать фактический consent и его соблюдение; не угадывать категории. |
| [conditional-firefox-minimum-128.patch](patches/conditional-firefox-minimum-128.patch) — рекомендуется для desktop без отдельной поддержки старого ESR | Текущий `strict_min_version: "113.0"` не подходит для обещания signed installs/updates: после истечения корневого сертификата 14.03.2025 Mozilla указывает Firefox 128+ либо ESR 115.13+. Предлагается `128.0` как консервативный нижний предел desktop без обещаний старого ESR; применение только после выбора/проверки целевой совместимости (более высокий подтверждённый минимум допустим, прежний 162.0.1 тест не доказывает 128). При actual transmission и использовании только встроенного consent требуется desktop ≥140 либо корректный custom consent для старых поддерживаемых версий/отключение передачи. Для `none` сама поддержка built-in consent не является поводом выдумывать передачу. `gecko_android` отсутствует: Android не заявлять. |
| [conditional-remove-active-tab.patch](patches/conditional-remove-active-tab.patch) — решение о минимальных permissions до submission | Сейчас оба manifests объявляют `storage`,`activeTab`, host `<all_urls>` и content scripts `all_frames`. В `popup.js:253–256` активная вкладка запрашивается стандартным `tabs.query`, URL нужен локальному site toggle. [CWS troubleshooting — activeTab](https://developer.chrome.com/docs/webstore/troubleshooting#activetab) и [Mozilla tabs](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs) указывают, что имеющихся matching host grants достаточно; `activeTab` может быть избыточен. Не подавать ложное обоснование. Предпочтителен removal после focused popup/site toggle check обеих платформ (http/https, restricted/host-withheld, local-file access только если разрешён). Проверить disable/enable site, сохранение настроек и отсутствие нового доступа. Если grant временно нужен в поддерживаемом конкретном режиме, сохранить лишь с подтверждённым обоснованием или изменить режим отдельно. Не добавлять `tabs` и не расширять host access. Это не заменяет оценку необходимости `<all_urls>` и `storage` по single purpose. |

Официальные источники, проверены 24.12.2026: [MDN browser_specific_settings: ID, declaration, minimum](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings); [Mozilla built-in collection consent §§No data collection, Updates, Older Firefox](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/); [AMO policies §6](https://extensionworkshop.com/documentation/publish/add-on-policies/), [FAQ о локальном экспорте](https://extensionworkshop.com/documentation/publish/add-on-policies-faq/); [Mozilla certificate advisory (точный ESR 115.13+)](https://support.mozilla.org/en-US/kb/root-certificate-expiration). Firefox MV3 требует ID при подписании; сохранить `ru-t9@dev.local` только после проверки уникальности/принадлежности владельцу, не менять ID/Chrome store item произвольно: это нарушает цепочку обновления и доступ к profile data. AMO Windows/Firefox release не объявлять signed, пока магазин действительно не выдал подписанный артефакт.

## 3. Применение после решения (в отдельной release-ветке)

Из корня точной базы с доступными proposal files, до каждой операции убедиться в ожидаемом SHA и чистом рабочем дереве:

```sh
patch_dir="$PWD/docs/store-submission-kit/patches"
git apply --check "$patch_dir/version-1.0.0.patch"
git apply "$patch_dir/version-1.0.0.patch"
# Далее только соответствующие одобренные решения, порядок композиции:
# git apply --check "$patch_dir/conditional-firefox-no-transmission.patch" && git apply "$patch_dir/conditional-firefox-no-transmission.patch"
# git apply --check "$patch_dir/conditional-firefox-minimum-128.patch" && git apply "$patch_dir/conditional-firefox-minimum-128.patch"
# git apply --check "$patch_dir/conditional-remove-active-tab.patch" && git apply "$patch_dir/conditional-remove-active-tab.patch"
npm ci --no-audit --no-fund
node build.js all
node build.js check
node scripts/check_release_preflight.js --dist
node scripts/check_release_package.js
```

Пути к patch должны быть доступны в release-ветке (ссылка на этот kit либо выбранные proposal files); если интеграционный SHA изменился, проверять контекст и смысл заново, не принуждать несовместимый patch. После фактического изменения runtime/permissions выполнить только соответствующие focused проверки (версии UI, backup, signed migration, popup/site toggles и consent как применимо); отдельная проверка store approval, provenance/rights и release checklist остаётся необходимой. Сетевой аудит `1fe6b66` не повторялся.

**Локальная проверка kit (не release build):** на точном `975700c` исходный preflight выявил два несоответствия badge `v0.99`; `git apply --check` отдельно прошёл для всех четырёх proposal files. На одноразовой копии только runtime/build paths (без research и закрытых tests), с установленными ранее зависимостями из проверенного совпадающего lockfile `87df6631…`, version-only patch дал 9/9 согласованных исходных полей, build/check PASS, 17/17 полей с dist, оба package allowlists 26/26. Все три conditional patches наложились в указанном порядке; повторные build/check, 17/17 version и 26/26+26/26 package PASS. Это **синтаксическая/сборочная проверка композиции**, не тест permissions в браузере, не подпись, не проверка фактического consent и не GO. Временная копия удалена; diff production восьми версионных файлов в рабочей ветке остался пустым.
