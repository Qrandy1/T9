# RU/EN T9 Autocomplete — Privacy Policy drafts

**Не опубликовано / not published.** AMO-only adaptation of the approved kit at `bc1738d`, updated for the consent-bearing `f712cc4` candidate and the integrated version-only 1.0.0 runtime; carrying forward the `975700c` [accepted bounded network evidence](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md). Copy the two independent public drafts only after the owner has filled all placeholders, confirmed the actual v1.0 defaults and finalized the applicable consent/disclosure and data declaration. The first-run implementation is integrated; its user-facing text/product decisions remain draft pending owner confirmation. The bounded C2 evidence is historical and was not rerun on this chain. Do not publish this preamble or claim absolute network silence. Firefox AMO is the sole v1.0 target; Chrome Web Store requirements are outside this release track.

---

## Политика конфиденциальности T9 (RU)

- Оператор: **[ПОДТВЕРЖДЁННОЕ ИМЯ/НАИМЕНОВАНИЕ]**
- Контакт по вопросам данных: **[ПУБЛИЧНЫЙ EMAIL ИЛИ URL]**
- Дата вступления в силу: **[ДАТА УТВЕРЖДЁННОЙ ПУБЛИКАЦИИ]**
- Актуальная политика: **[ПУБЛИЧНЫЙ HTTPS URL]**
- Версия: **[ТОЧНАЯ ВЕРСИЯ УТВЕРЖДЁННОГО РЕЛИЗА]**

### Назначение и передача данных

T9 помогает вводить и редактировать русский и английский текст в поддерживаемых веб-полях. Подсказки, автокоррекция и другие инструменты используют встроенные словари и модель. T9 обрабатывает текст в браузере. В проверенной реализации не обнаружено отдельной функции отправки текста, профиля или статистики на сервер разработчика. В калиброванных проверках этой реализации внешних HTTP(S)-обращений с подтверждённым происхождением из T9 не наблюдалось; ограниченное покрытие наблюдения не позволяет гарантировать отсутствие любой сетевой активности.

Текст, введённый, вставленный, принятый из подсказки или автоматически изменённый в поле, доступен сайту и может быть передан самим сайтом. Браузер, ОС, сайты и другие расширения могут иметь свои сетевые и облачные функции; T9 не управляет ими. Непринятые подсказки отображаются в защищённом фрейме расширения: в испытанных сценариях сайт не прочитал их текст до принятия, но это не исключает все побочные каналы, скриншоты или компрометацию браузера.

### Какие данные обрабатываются и зачем

- **Ввод и контекст:** имеющийся, набранный и выделенный текст допустимого поля, контекст вокруг курсора для подсказок, коррекции, транслитерации и редактирования.
- **Страница:** ограниченный объём видимого DOM и поля для локального подбора слов обрабатывается только при отдельном выборе разрешить контекст страницы и при включённом Session Vocabulary. Галочка при первом запуске пустая. Распознанные скрытые и чувствительные элементы исключаются. Текущий сайт/домен может использоваться для местных правил и адаптации. Можно отдельно выключить словарь сессии, отозвать выбор контекста или ограничить сайты; это само по себе не отключает обработку текущего ввода при действующем основном согласии.
- **Персонализация и история:** добавленные и изученные слова, неизвестные и исключённые слова, частота и время, пары/тройки, подавления и отклонения подсказок, сниппеты, журнал коррекций (исходное/исправленное слово, контекст, время и отмены), статистика скорости, ошибки клавиатуры и числовые показатели использования/ответа. Свободный текст может содержать личные данные или сообщения. Статистика не обязательно анонимна: словесные записи могут содержать исходный текст. DEBUG по умолчанию выключен.

### Чувствительные поля и приватный режим

T9 старается исключать поля с признаками паролей, одноразовых кодов, ключей доступа, платёжных и других чувствительных данных. Фильтр использует тип поля, атрибуты, подписи и признаки контекста и не гарантирует распознавание любого секрета в обычном поле. Для чувствительной информации отключайте T9 на соответствующем сайте либо используйте белый список.

T9 обрабатывает ввод в приватных окнах только после отдельного явного выбора (по умолчанию галочка пустая) и разрешения браузера. Автоматические записи обучения, истории, статистики и лексических событий из приватных веб-вкладок блокируются, временный контекст отделяется от обычных кэшей. Обычный профиль может использоваться для подсказок. Согласие можно менять только в обычном окне. Это не обещание физического затирания памяти.

### Хранение и сроки

Данные профиля находятся в локальном хранилище расширения (`storage.local`, не `storage.sync`). `IndexedDB` используется для локальных кэшей индексов и модели; режим интерфейса хранится в `localStorage` настроек. Сессионный контекст и промежуточные кандидаты/кэши существуют во временной памяти. Само T9 не добавляет отдельное шифрование профиля. Защита зависит в том числе от браузера, ОС и настроек устройства.

Журнал хранит до 50 последних коррекций, пары/тройки — штатно до 2000/1500 записей, неизвестные слова — до 500, подавления/отклонения — до 300 каждого типа, статистика — до 30 дневных корзин и до 100 пар ошибок, до 30 прежних замеров скорости. Это пределы количества записей, а не гарантированный срок удаления. Для личного словаря, сниппетов, настроек и общих числовых итогов фиксированного календарного срока нет: данные остаются до удаления/сброса, очистки браузером или другого предусмотренного ограничения. Размеры временных кэшей ограничены; не гарантируется удаление каждого элемента при закрытии вкладки.

### Настройки, экспорт и удаление

При первом запуске или обновлении без действительного выбора T9 остаётся на паузе и не читает текст поля для помощи при вводе; можно выбрать «не сейчас», базовый режим без автоматического сохранения слов или персонализацию. Оба активных режима используют числовые показатели и выполняют подсказки, исправления и отмену. В базовом режиме новые автоматические лексические записи, исходный текст журнала и обучение по отменам не сохраняются; явно добавленные слова и сниппеты остаются доступны. Персонализация требует отдельного действия. Отзыв и смена режима сами по себе не удаляют прежние записи, которые могут использоваться для подсказок после возобновления. В случае ошибки подтверждения T9 блокирует ввод, но при одновременно отклонённых записи и удалении долговременный отзыв нельзя гарантировать до успешного повтора. Полный подтверждённый сброс очищает профиль и локальные кэши расширения и возвращает в ожидание нового выбора; сброс только настроек сохраняет выбор. Экспорт/импорт не включают само решение и отдельное предпочтение хранения исходных слов; backup или старое значение настройки не служат согласием. Настройка вида интерфейса и разрешения браузера отдельно управляются пользователем.

По запросу T9 создаёт **локальный незашифрованный JSON** выбранных разделов; он может содержать слова, сниппеты, последовательности, домены и модель ошибок клавиатуры. Отдельная команда копирует записи коррекций в буфер обмена. Экспорт личных разделов и копирование журнала сопровождаются предупреждением и подтверждением. Экспорт/копирование не являются функцией автоматической отправки разработчику. Буфер и файлы могут использоваться другими программами или синхронизироваться в соответствии с их настройками. Сброс не удаляет уже скачанные файлы, буфер обмена, скриншоты и данные сайтов. Управляйте внешними копиями отдельно; не передавайте резервные копии или логи с реальными конфиденциальными данными без проверки.

### Связь и изменения

Используйте настройки расширения/браузера для доступа к локальным данным, их изменения и удаления. Для вопросов или обращений об обработке данных используйте указанный контакт, по возможности отправляя синтетический или обезличенный пример, а не реальный текст. Разработчик не утверждает, что может удалённо извлечь или стереть исключительно локальные данные. Актуальная политика с датой размещается по указанному URL. При изменении практик обработки пользовательских данных применяются действующие требования раскрытия и согласия.

---

## T9 Privacy Policy (EN)

- Operator: **[CONFIRMED NAME OR LEGAL ENTITY]**
- Privacy contact: **[PUBLIC EMAIL OR CONTACT URL]**
- Effective date: **[APPROVED PUBLICATION DATE]**
- Current policy: **[PUBLIC HTTPS URL]**
- Version: **[EXACT APPROVED RELEASE VERSION]**

### Purpose and data transfer

T9 helps you type and edit Russian and English text in supported web fields. Suggestions, corrections and related tools use included dictionaries and a model. T9 processes text in the browser. No separate feature for uploading text, profile information or statistics to a developer server was found in the examined implementation. Its calibrated tests found no external HTTP(S) request with a confirmed T9 origin; limited observation coverage cannot establish the absence of all network activity.

Text entered, pasted, accepted from a suggestion or automatically edited into a field is available to the website and may be transmitted by that website itself. The browser, operating system, websites and other extensions may have their own network and cloud features; T9 does not control them. Unaccepted suggestions are displayed in a protected extension frame: the tested pages could not read their text before acceptance, but this does not exclude every side channel, screenshots or a compromised browser.

### Data handled and why

- **Input and context:** existing, typed and selected text in eligible fields and context around the caret, used for suggestions, correction, transliteration and editing.
- **Page context:** a limited amount of visible page DOM and field text is used for locally relevant words only when you separately allow page context and Session Vocabulary is enabled. The first-run checkbox is unchecked. Recognized hidden and sensitive elements are skipped. The current website/domain may be used for local site rules and adaptation. You can turn Session Vocabulary off, withdraw page-context permission or restrict sites separately; this does not by itself stop core current-input processing under an active choice.
- **Personalization and history:** manually entered and learned words, unknown and excluded words, counts and times, word pairs/triples, suppressed corrections and dismissed suggestions, snippets, correction records (original/corrected word, context, time and undo), typing-speed and keyboard-error information, and numeric usage/response measurements. Free text may contain personal data or communications. Statistics are not necessarily anonymous: lexical records may contain original words. DEBUG is off by default.

### Sensitive fields and private browsing

T9 attempts to exclude fields marked as passwords, one-time codes, access keys, payment or other sensitive information. The filter uses field types, attributes, labels and context signals and cannot guarantee detection of a secret in any ordinary text field. For sensitive information, disable T9 on the relevant sites or use an allowlist.

T9 processes input in private windows only after a separate affirmative choice (unchecked initially) and permission from the browser. Automatic writes for learning, history, statistics and lexical events from private web tabs are blocked, and temporary context is separated from normal caches. The normal profile may be read to provide suggestions. Consent can be changed only in an ordinary window. This is not a promise of physical memory erasure.

### Storage and retention

Profile data is stored in the browser's local extension storage (`storage.local`, not `storage.sync`). `IndexedDB` is used for local index/model caches; the options interface mode is held in its `localStorage`. Session context and intermediate candidates/caches exist in temporary memory. T9 does not add separate encryption to its profile. Protection also depends on the browser, operating system and device settings.

The log holds up to 50 recent corrections, word pairs/triples normally up to 2,000/1,500 records, unknown words up to 500, suppressions/dismissals up to 300 each, and statistics up to 30 daily buckets, 100 error pairs and 30 previous speed measurements. These are record limits, not guaranteed deletion deadlines. There is no fixed calendar retention period for the personal dictionary, snippets, settings or aggregate totals: they remain until removed/reset, cleared by the browser or subject to another implemented limit. Temporary cache sizes are bounded; removal of every item upon tab closure is not guaranteed.

### Controls, export and deletion

On first launch or update without a valid decision, T9 stays paused and does not read field text for typing assistance. You may choose Not now, basic mode without automatic word storage, or personalization. Both active modes keep numerical measurements and provide suggestions, correction and undo. Basic mode does not record new automatic lexical records, original correction text or learning from undo; explicitly added words and snippets remain available. Personalization requires a separate affirmative action. Changing modes or withdrawing consent does not erase older records, which may be used for suggestions once active again. If confirmation fails, T9 blocks processing, but if storage simultaneously rejects both writing and deletion, durable withdrawal cannot be guaranteed until a successful retry. A confirmed full reset clears the extension profile and local caches and returns to a pending choice; settings-only reset preserves the choice. Export/import omit the decision and the separate original-word retention preference; a backup or legacy setting is not consent. Interface presentation and browser permissions are separately managed by you.

On request, T9 creates a **local, unencrypted JSON file** with selected sections; it can contain words, snippets, sequences, domains and keyboard-error information. A separate command copies correction records to the clipboard. Export of personal sections and copying the log are preceded by a warning and confirmation. Export/copy are not automatic uploads to the developer. Other programs may use or sync clipboard data/files according to their settings. Reset does not delete already downloaded files, clipboard copies, screenshots or website data. Manage external copies separately and avoid sharing backups or logs containing real confidential data without checking them.

### Contact and changes

Use extension/browser settings to access, change or remove local data. For questions or requests concerning data handling, use the contact above and provide synthetic or de-identified examples where possible rather than real text. The developer does not represent that data held exclusively on your device can be remotely retrieved or erased. The current dated policy will be available at the URL above. Changes in user-data practices are subject to applicable disclosure and consent requirements.
