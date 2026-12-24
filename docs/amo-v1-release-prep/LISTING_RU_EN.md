# AMO listing RU/EN · T9 v1.0

**Черновик Firefox Desktop 1.0.0 на e7726b9.** [Приёмка установки](../FIREFOX_V1_RELEASE_CHAIN.md), [проверка Ghost и обновления](../FIREFOX_V1_STAGED_RESOURCES.md), [условия подачи](OWNER_CHECKLIST.md). Сверить с финальными ресурсами до переноса в AMO.

## Release notes · RU

При первом запуске T9 ждёт вашего выбора. Можно включить базовый режим без автоматического сохранения слов или персонализацию. Если выбрать «Не сейчас», подсказки останутся на паузе. В поддерживаемых полях нажмите Tab, чтобы принять видимое продолжение на русском или английском. Для отдельного сайта подсказки можно отключить через кнопку расширения.

## Release notes · EN

On first use, choose basic mode without automatic word storage or enable personalization. Choose “Not now” to keep T9 paused. In supported fields, press Tab to accept a visible Russian or English inline suggestion. Use the toolbar popup to turn assistance off for a specific site.

## 1. Название и Summary

| Поле | RU / EN |
|---|---|
| Название (21 символ) | RU/EN T9 Autocomplete |
| RU, 87 символов | Автодополнение RU/EN, исправление опечаток и раскладки, сниппеты. Обработка в браузере. |
| EN, 121 символ | Russian and English typing assistance: autocomplete, typo and keyboard layout correction, snippets. On-device processing. |

AMO Summary — до 250 символов. Оба варианта укладываются. Выбрать доступные поля локализации в фактическом кабинете; русский/английский ввод не равен двуязычному UI. First-run choice реализован; до публикации владелец подтверждает его формулировки и AMO declaration.

Категория: **Language Support** (проверить действующие значения при подаче). Только Firefox Desktop, только подтверждённые версии; Android, системный IME и работа на всех сайтах не заявляются.

## 2. Полное описание RU (копировать текст)

RU/EN T9 Autocomplete помогает набирать и исправлять русский и английский текст прямо в поддерживаемых текстовых полях веб-страниц. Подсказки и коррекция рассчитываются в браузере с установленными словарями и моделью; для функций ввода не требуется учётная запись или облачная обработка. Пока при установке/обновлении без действительного выбора пользователь не разрешит обработку, T9 на паузе. Можно выбрать базовый режим без автоматического сохранения слов, персонализацию или отложить выбор. Контекст страницы и приватные окна требуют отдельных разрешений.

• Автодополнение слов и фраз, включая продолжение в строке (Ghost Text). Принятие видимой подсказки клавишей Tab.
• Настраиваемое контекстное исправление опечаток при вводе пробела или знака препинания, исправление неверной раскладки, транслитерация и русская пунктуация.
• Сниппеты по заданным сокращениям, преобразование выделенного текста, подсказки эмодзи и простые вычисления/перевод единиц прямо при наборе.
• Личный словарь, сессионные подсказки по ограниченному контексту страницы и поля (отключаются в настройках), локальная статистика набора и журнал автозамен. Можно выключить отдельные функции, автоматическое сохранение исходных слов и работу на отдельных сайтах, а также выбрать список разрешённых сайтов.
• Настройки, выбранные персональные данные и статистика управляются в браузере; есть локальные резервные копии JSON, импорт и сброс. Отключение сохранения исходных слов прекращает новые автоматические текстовые записи после подтверждения настройки, но не удаляет уже сохранённые сведения. Полный сброс возвращает ожидание выбора. Резервный файл может содержать персональные слова и не зашифрован.

T9 ограничивает работу в распознаваемых чувствительных полях, включая пароли и одноразовые коды. Фильтры и совместимость зависят от структуры страницы и редактора, поэтому не все чувствительные данные или поля могут быть распознаны. Текст, который вы вводите либо принимаете в поле сайта, доступен этому сайту. В настройках можно управлять обработкой и локальным хранением; не используйте T9 на страницах, где такая обработка нежелательна.

## 3. Full description EN (copy text)

RU/EN T9 Autocomplete helps you type and edit Russian and English text in supported text fields on web pages. Suggestions and corrections are computed in your browser using the installed dictionaries and model; typing assistance does not require an account or cloud inference service. On install or update without a valid decision, T9 remains paused until you enable basic mode without automatic word storage or personalization. Choosing “Not now” keeps T9 paused. Page context and private windows require separate choices.

• Word and phrase completion, including inline suggestions (Ghost Text). Press Tab to accept a visible suggestion.
• Configurable context-aware typo correction when typing a space or punctuation, keyboard-layout correction, transliteration and Russian punctuation.
• Text shortcuts (snippets), selected-text transformations, emoji suggestions and basic calculations or unit conversions while typing.
• Personal vocabulary, configurable session suggestions from limited page and field context, local typing statistics and correction history. You can turn individual features off, disable automatic storage of original words, exclude sites or choose an allowlist.
• Manage settings and selected personal data and statistics in your browser, with local JSON backup, import and reset. Disabling storage of original words stops new automatic text records after the setting is confirmed; it does not erase existing records. Full reset returns to a pending choice. Backup files may contain personal words and are not encrypted.

T9 restricts assistance in recognized sensitive fields, including passwords and one-time codes. Detection and compatibility depend on the page structure and editor, so not every sensitive entry or field can be recognized. Text you type or accept into a website's field is accessible to that site. You can control processing and local storage in settings; disable T9 on pages where such processing is undesirable.

## 4. Single purpose / назначение

**RU:** Помощь при наборе и редактировании русского и английского текста в поддерживаемых полях сайтов: подсказки, исправления, текстовые преобразования и сокращения, вычисления при наборе, персональные настройки и статистика этого процесса.

**EN:** Typing and editing assistance for Russian and English text in supported web-page fields: suggestions, corrections, text transformations and snippets, calculations while typing, and local personalization and statistics for that typing workflow.

Не заявлять «100% приватно», «ноль сетевых запросов», «никогда не сохраняет текст», «работает на всех сайтах», отсутствие любой активности браузера, идеальную точность или одобрение магазинами. Подтверждена локальная архитектура, а не универсальная гарантия отсутствия передачи.

## 5. Permissions justification (Firefox manifest)

| Поле | RU — текст для рецензента | EN — text for reviewer |
|---|---|---|
| `storage` | Локальные настройки, личный словарь и правила, ограниченная история исправлений и статистика нужны для персонализации подсказок, коррекции, отмены и управления данными. | Local extension storage holds settings, personal vocabulary and rules, limited correction history and typing statistics for personalized suggestions, correction, undo and user controls. |
| `host_permissions: ["<all_urls>"]` и `content_scripts.matches: ["<all_urls>"], all_frames: true` | Помощник автоматически работает при вводе в поддерживаемых полях разрешённых браузером сайтов, включая вложенные фреймы. Узкий список заранее выбранных доменов исключил бы основной сценарий. Пользователь управляет разрешёнными/запрещёнными сайтами и может отключить T9. Поля и DOM-контекст обрабатываются локально для ввода, не для рекламы или удалённого сервиса. | Automatic typing assistance must work in eligible fields across browser-permitted websites, including frames, rather than a fixed list of domains. Users can exclude or allow sites, or disable T9. Field and page context is processed on-device for typing assistance, not for advertising or a remote inference service. |
| `activeTab` — **оставлен в проверенном Firefox-кандидате** | Popup определяет домен текущей вкладки для статусной плашки и кнопки включения/отключения T9 на сайте. Не заявляем доказанную необходимость отдельного разрешения на всех грантах; на выбранном ESR удаление вызвало неразрешённое отклонение при восстановлении сайта. | The popup reads the current tab's site to show its status and offer a site-specific enable/disable control. Separate permission necessity is not universally established; removal produced an unresolved site re-enable discrepancy on the selected ESR. |
| `web_accessible_resources: privacy-display.html`, matches `<all_urls>` — не отдельное permission API | Только ресурс отображения защищённой подсказки в iframe происхождения расширения на поддерживаемой странице. Контекст/подсказки передаются внутренними сообщениями; ресурсы поставляются с расширением. | A packaged extension-origin iframe displays protected suggestions on supported pages. Context and suggestions use internal messages; the rendering resource is bundled with the extension. |

Код: корневой Firefox-манифест, `popup.js:253–258` (чтение активного URL), `popup.js:296–309` (списки сайтов), `src/background/04_dictionaries_and_idb.js` (локальные ресурсы), `src/content/07_suggestions_and_actions.js` и `privacy-display.html`. Никаких `tabs`, `downloads`, `clipboardRead`, `clipboardWrite`, `alarms`, `scripting`, optional_permissions в исходном Firefox-манифесте: не придумывать обоснования. Backup/копирование — пользовательские операции через локальный файл/буфер, не причина запрашивать дополнительные разрешения.

**Минимизация:** `activeTab` оставлен, а не расширен. На актуальном Firefox 162.0.1 A/B с/без разрешения — по 12/12; на выбранном ESR 153.9.0 контрольный вариант — 12/12, но вариант удаления дал реальный сбой восстановления коррекции после включения сайта (storage/UI восстановились, синтетическое слово осталось неисправленным). Последующий точечный повтор 4/4 обоих вариантов не доказал причину исходного сбоя. Поэтому избыточность не доказана; не обещать reviewer безусловную необходимость и не удалять ради сокращения перечня. При запросе AMO отдельно исследовать зависимость до изменения. `tabs`, optional_permissions или новые host grants не добавлялись; ограниченные пользователем host grants и restricted pages остаются границами доступа.

**Reviewer Notes EN (добавить финальные файлы/хэши/команды из packaging):** No account or test credentials are required for typing assistance. On first install check the T9 pause, choose Not now and confirm it remains paused, then choose basic mode without automatic word storage in the options privacy/disclosure view. Page context and private browsing choices start unchecked. Open a supported ordinary webpage with an empty text field; use synthetic text only. In T9 settings enable Russian/English suggestions and Ghost Text, type a prefix and press Tab only when a suggestion appears. Try keyboard-layout correction with a simple synthetic string, open the toolbar popup to disable/re-enable the site, and check the Data/Privacy controls. A password or one-time-code field should not show T9 suggestions. In the personal dictionary, use a synthetic word; turn off automatic original-word storage and confirm its active state. New automatic text records stop, prior entries and explicitly provided words may remain. Test local JSON export/import and full reset only with a disposable profile; full reset returns to pending and typing remains paused. The typing engine and language resources are bundled; the final source ZIP and source build instructions are supplied separately. No remote inference is needed. The version-specific network audit identified no external HTTP(S) attributed to T9 in the measured scenarios but retained unknown events and incomplete OS/DNS/UDP coverage.

**Заметки рецензенту RU:** Аккаунт для набора не нужен. При первом запуске проверить паузу и «Не сейчас», затем выбрать базовый режим без автоматического сохранения слов. Отдельные галочки контекста страницы и приватных окон изначально пусты. Использовать обычное пустое поле с вымышленным текстом: включить RU/EN и Ghost Text, набрать префикс, принять видимую подсказку Tab, проверить смену раскладки, отключение сайта через popup, пароль/одноразовый код и настройки хранения. Добавить вымышленное слово, отключить автоматическое сохранение исходных слов и подтвердить активную настройку, проверить резервный JSON, импорт и полный сброс в отдельном временном профиле: после полного сброса снова требуется выбор. Движок и языковые ресурсы входят в пакет, инструкции сборки и исходники подаются отдельно. Сетевой аудит конкретной версии не нашёл внешнего HTTP(S) с подтверждённым T9 origin, но неизвестные события и неполное OS/DNS/UDP-покрытие сохранены.

## 6. Перед копированием в кабинеты (не выполнять подачу сейчас)

- AMO: Name, уникальный Add-on URL (slug проверить; не назначен здесь), Summary, Description, категория, поддерживаемая платформа, license, privacy policy, support email/website, Notes for Reviewers + source submission. Скриншоты рекомендованы, не подтверждены как обязательные при подаче; использовать те же безопасные актуальные кадры.
- Данные владельца: **[назначенный публичный контакт поддержки]**, **[публичный URL утверждённой Privacy Policy]**, **[владелец/издатель]**, **[лицензия после правовой проверки]**. Это решения владельца, а не строки для незамедлительной вставки. Не выбирать флаг «no data» по одному лишь отсутствию подтверждённых исходящих запросов. Декларация AMO должна соответствовать окончательному runtime и тексту политики.

Официальные источники, проверено в принятом kit 24.12.2026: Mozilla [submission fields](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/), [Summary and screenshots](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/), [Language Support](https://addons.mozilla.org/en-US/firefox/extensions/category/language-support/). Формы кабинетов не открывались; фактическое поле/лимит перепроверить при подаче.
