# Карточки магазинов RU/EN · T9 v1.0

**Готовый текст для переноса после GO, не подача.** Основан на `integration/dot-a2-migration-candidate@975700cb65f792a47106016727084beac2589749`, [принятой ограниченной сетевой приёмке](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md), README, настройках и манифестах. Финальная сборка должна соответствовать текстам. Политику, ответы Privacy Practices и условия GO см. в остальных файлах комплекта.

## 1. Название и Summary

| Поле | RU / EN |
|---|---|
| Название (21 символ) | RU/EN T9 Autocomplete |
| RU, 87 символов | Автодополнение RU/EN, исправление опечаток и раскладки, сниппеты. Обработка в браузере. |
| EN, 121 символ | Russian and English typing assistance: autocomplete, typo and keyboard layout correction, snippets. On-device processing. |

В CWS `manifest.description` — до 132 символов, `name` — до 75; в AMO Summary — до 250 символов. Оба варианта укладываются. CWS summary берёт из манифеста, длинный текст — из Dashboard. В RU/EN текстах не фиксируются будущие значения по умолчанию: после решения о consent/disclosure явно раскрыть фактические стартовые режимы, а не утверждать ложный opt-in. В исходном пакете нет `_locales`/`default_locale`, поэтому CWS отдельные RU/EN локализованные карточки нельзя обещать: выбрать основной язык/summary, при наличии доступных локализованных полей использовать второй текст. Либо отдельным будущим изменением обеспечить `_locales` и проверить пакет. Русский/английский **ввод** не равен двуязычному интерфейсу. AMO: перенести обе языковые версии в соответствующие поля, когда доступны.

Рекомендуемая категория CWS: **Workflow & Planning** (продуктивность ввода текста); AMO: **Language Support**. Проверить доступные значения при подаче. Desktop Firefox/Chromium; Android, системный IME и работа на всех сайтах не заявляются.

## 2. Полное описание RU (копировать текст)

RU/EN T9 Autocomplete помогает набирать и исправлять русский и английский текст прямо в поддерживаемых текстовых полях веб-страниц. Подсказки и коррекция рассчитываются в браузере с установленными словарями и моделью; для функций ввода не требуется учётная запись или облачная обработка.

• Автодополнение слов и фраз, включая продолжение в строке (Ghost Text). Принятие видимой подсказки клавишей Tab.
• Настраиваемое контекстное исправление опечаток при вводе пробела или знака препинания, исправление неверной раскладки, транслитерация и русская пунктуация.
• Сниппеты по заданным сокращениям, преобразование выделенного текста, подсказки эмодзи и простые вычисления/перевод единиц прямо при наборе.
• Личный словарь, сессионные подсказки по ограниченному контексту страницы и поля (отключаются в настройках), локальная статистика набора и журнал автозамен. Можно выключить отдельные функции, автоматическое сохранение исходных слов и работу на отдельных сайтах, а также выбрать список разрешённых сайтов.
• Настройки, выбранные персональные данные и статистика управляются в браузере; есть локальные резервные копии JSON, импорт и сброс. Отключение сохранения исходных слов прекращает новые автоматические текстовые записи после подтверждения настройки, но не удаляет уже сохранённые сведения. Резервный файл может содержать персональные слова и не зашифрован.

T9 ограничивает работу в распознаваемых чувствительных полях, включая пароли и одноразовые коды. Фильтры и совместимость зависят от структуры страницы и редактора, поэтому не все чувствительные данные или поля могут быть распознаны. Текст, который вы вводите либо принимаете в поле сайта, доступен этому сайту. В настройках можно управлять обработкой и локальным хранением; не используйте T9 на страницах, где такая обработка нежелательна.

## 3. Full description EN (copy text)

RU/EN T9 Autocomplete helps you type and edit Russian and English text in supported text fields on web pages. Suggestions and corrections are computed in your browser using the installed dictionaries and model; typing assistance does not require an account or cloud inference service.

• Word and phrase completion, including inline suggestions (Ghost Text). Press Tab to accept a visible suggestion.
• Configurable context-aware typo correction when typing a space or punctuation, keyboard-layout correction, transliteration and Russian punctuation.
• Text shortcuts (snippets), selected-text transformations, emoji suggestions and basic calculations or unit conversions while typing.
• Personal vocabulary, configurable session suggestions from limited page and field context, local typing statistics and correction history. You can turn individual features off, disable automatic storage of original words, exclude sites or choose an allowlist.
• Manage settings and selected personal data and statistics in your browser, with local JSON backup, import and reset. Disabling storage of original words stops new automatic text records after the setting is confirmed; it does not erase existing records. Backup files may contain personal words and are not encrypted.

T9 restricts assistance in recognized sensitive fields, including passwords and one-time codes. Detection and compatibility depend on the page structure and editor, so not every sensitive entry or field can be recognized. Text you type or accept into a website's field is accessible to that site. You can control processing and local storage in settings; disable T9 on pages where such processing is undesirable.

## 4. Single purpose / назначение (CWS Privacy Practices)

**RU:** Помощь при наборе и редактировании русского и английского текста в поддерживаемых полях сайтов: подсказки, исправления, текстовые преобразования и сокращения, вычисления при наборе, персональные настройки и статистика этого процесса.

**EN:** Typing and editing assistance for Russian and English text in supported web-page fields: suggestions, corrections, text transformations and snippets, calculations while typing, and local personalization and statistics for that typing workflow.

Не заявлять «100% приватно», «ноль сетевых запросов», «никогда не сохраняет текст», «работает на всех сайтах», отсутствие любой активности браузера, идеальную точность или одобрение магазинами. Подтверждена локальная архитектура, а не универсальная гарантия отсутствия передачи.

## 5. Permissions justification (обе версии манифеста)

| Поле | RU — текст для рецензента | EN — text for reviewer |
|---|---|---|
| `storage` | Локальные настройки, личный словарь и правила, ограниченная история исправлений и статистика нужны для персонализации подсказок, коррекции, отмены и управления данными. | Local extension storage holds settings, personal vocabulary and rules, limited correction history and typing statistics for personalized suggestions, correction, undo and user controls. |
| `host_permissions: ["<all_urls>"]` и `content_scripts.matches: ["<all_urls>"], all_frames: true` | Помощник автоматически работает при вводе в поддерживаемых полях разрешённых браузером сайтов, включая вложенные фреймы. Узкий список заранее выбранных доменов исключил бы основной сценарий. Пользователь управляет разрешёнными/запрещёнными сайтами и может отключить T9. Поля и DOM-контекст обрабатываются локально для ввода, не для рекламы или удалённого сервиса. | Automatic typing assistance must work in eligible fields across browser-permitted websites, including frames, rather than a fixed list of domains. Users can exclude or allow sites, or disable T9. Field and page context is processed on-device for typing assistance, not for advertising or a remote inference service. |
| `activeTab` — **условно, сейчас в обоих манифестах** | Popup определяет домен текущей вкладки для статусной плашки и кнопки включения/отключения T9 на сайте. Не утверждаем необходимость отдельного разрешения при уже предоставленных host grants. | The popup reads the current tab's site to show its status and offer a site-specific enable/disable control. Separate permission necessity is not established where host access is already granted. |
| `web_accessible_resources: privacy-display.html`, matches `<all_urls>` — не отдельное permission API | Только ресурс отображения защищённой подсказки в iframe происхождения расширения на поддерживаемой странице. Контекст/подсказки передаются внутренними сообщениями; ресурсы поставляются с расширением. | A packaged extension-origin iframe displays protected suggestions on supported pages. Context and suggestions use internal messages; the rendering resource is bundled with the extension. |

Код: оба корневых манифеста, `popup.js:253–258` (чтение активного URL), `popup.js:296–309` (списки сайтов), `src/background/04_dictionaries_and_idb.js` (локальные ресурсы), `src/content/07_suggestions_and_actions.js` и `privacy-display.html`. Никаких `tabs`, `downloads`, `clipboardRead`, `clipboardWrite`, `alarms`, `scripting`, optional_permissions в этих манифестах: не придумывать обоснования. Backup/копирование — пользовательские операции через локальный файл/буфер, не причина запрашивать дополнительные разрешения.

**Минимизация:** официальная CWS [проверка excessive permissions](https://developer.chrome.com/docs/webstore/troubleshooting#activetab) прямо указывает, что `activeTab` не требуется при уже предоставленных широких подходящих host permissions и для базового `tabs.query`. Рекомендация: отдельным согласованным patch убрать `activeTab` из обоих манифестов и проверить popup/current-site toggle/allowlist/blacklist с реальными host grants и без них, прежде чем отправлять пакет. Пока это не сделано, строка описывает функцию, **не готовое обоснование необходимости**. Не указывать разрешение как обязательное без подтверждения, не добавлять `tabs` взамен. При ограниченных пользователем host grants доступ к URL может отсутствовать; проверить безопасный disabled UI. Не менять production в этой ветке.

**Reviewer Notes EN (добавить финальные файлы/хэши/команды из packaging):** No account or test credentials are required for typing assistance. Open a supported ordinary webpage with an empty text field; use synthetic text only. In T9 settings enable Russian/English suggestions and Ghost Text, type a prefix and press Tab only when a suggestion appears. Try keyboard-layout correction with a simple synthetic string, open the toolbar popup to disable/re-enable the site, and check the Data/Privacy controls. A password or one-time-code field should not show T9 suggestions. In the personal dictionary, use a synthetic word; turn off automatic original-word storage and confirm its active state. New automatic text records stop, prior entries and explicitly provided words may remain. Test local JSON export/import and full reset only with a disposable profile. The typing engine and language resources are bundled; the final source ZIP and source build instructions are supplied separately. No remote inference is needed. The version-specific network audit identified no external HTTP(S) attributed to T9 in the measured scenarios but retained unknown events and incomplete OS/DNS/UDP coverage.

**Заметки рецензенту RU:** Аккаунт для набора не нужен. Использовать обычное пустое поле с вымышленным текстом: включить RU/EN и Ghost Text, набрать префикс, принять видимую подсказку Tab, проверить смену раскладки, отключение сайта через popup, пароль/одноразовый код и настройки хранения. Добавить вымышленное слово, отключить автоматическое сохранение исходных слов и подтвердить активную настройку, проверить резервный JSON, импорт и сброс в отдельном временном профиле. Движок и языковые ресурсы входят в пакет, инструкции сборки и исходники подаются отдельно. Сетевой аудит конкретной версии не нашёл внешнего HTTP(S) с подтверждённым T9 origin, но неизвестные события и неполное OS/DNS/UDP-покрытие сохранены.

## 6. Перед копированием в кабинеты (не выполнять подачу сейчас)

- CWS: фактический значок 128×128 (candidate `icons/icon-128.png`, права/бренд подтвердить), минимум 1 реальный скриншот, до 5, 1280×800 или 640×400. Не нужен промо-ролик/малый или большой promo tile. Подготовить 1–3 скриншота **финального** билда: обычный вымышленный текст и Ghost Text; переключатели popup; настройки хранения и резервного копирования с вымышленными данными. Не показывать секреты, личные данные или несуществующие функции. Использовать реальный интерфейс (в проверенном пакете преимущественно RU).
- AMO: Name, уникальный Add-on URL (slug проверить; не назначен здесь), Summary, Description, категория, поддерживаемая платформа, license, privacy policy, support email/website, Notes for Reviewers + source submission. Скриншоты рекомендованы, не подтверждены как обязательные при подаче; использовать те же безопасные актуальные кадры. Экспериментальный статус и необходимость оплаты/дополнительных услуг подтверждает владелец, не угадывать.
- Обе площадки: **[назначенный публичный контакт поддержки]**, **[публичный URL утверждённой Privacy Policy]**, **[владелец/издатель]**, **[лицензия после правовой проверки]**. Это решения владельца, а не строки для незамедлительной вставки. Не выбирать флаг «no data» по одному лишь отсутствию подтверждённых исходящих запросов. Ответы Privacy Practices должны соответствовать окончательному runtime и тексту политики.

Официальные источники, проверено 24.12.2026: Google [listing descriptions and limits](https://developer.chrome.com/docs/webstore/best-listing), [manifest format](https://developer.chrome.com/docs/extensions/reference/manifest), [graphics and localization](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), [category](https://developer.chrome.com/docs/webstore/best-practices), [privacy fields/permission justifications](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [minimum permissions](https://developer.chrome.com/docs/webstore/troubleshooting#activetab). Mozilla [submission fields](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/), [Summary and screenshots](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/), [Language Support](https://addons.mozilla.org/en-US/firefox/extensions/category/language-support/). Формы кабинетов не открывались; фактическое поле/лимит перепроверить при подаче, особенно если правила обновились.
