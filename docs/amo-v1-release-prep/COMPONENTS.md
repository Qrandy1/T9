# Firefox 1.0.0 · аудит кода и оформления на e7726b9

Рабочий лист для [NOTICE](NOTICE_TEMPLATE.md). Хэши PNG и emoji.js сверяются с [реестром](../RELEASE_PROVENANCE_LOCK.json). Git фиксирует поступление файла, авторство по нему не устанавливаем.

| Область | Что найдено и что перенести |
|---|---|
| icons/icon-48.png и icons/icon-128.png | Оба появились в 0df511b. Получить от владельца автора, исходный рисунок, происхождение встроенных знаков или шрифта, условия модификации и распространения. Записать размеры, изменения и точные credits для обоих PNG либо заменить и обновить lock. |
| emoji.js и символы интерфейса | Текстовые символы и таблица соответствий. Отдельно подтвердить происхождение ключей, переводов и отбора. При заимствовании данных сохранить уведомление именно этого набора. Набор картинок emoji не найден. |
| options.css, popup.css, privacy-display и src/content | CSS использует доступные семейства (Segoe UI, Roboto, Inter, системные и monospace), наследование и fallback. В составе нет файлов шрифта, подключаемой библиотеки значков или обнаруженного встроенного шрифта. Название в CSS само по себе не идентифицирует поставку шрифта. |
| JS, HTML, CSS, сборочные скрипты | [build.js](../../build.js) соединяет локальные модули, добавляет fingerprint в background.js и вызывает esbuild transformSync для content.js с legalComments inline. Импорта библиотек npm в runtime не обнаружено. Вручную подтвердить происхождение перенесённых фрагментов, правил и таблиц у авторов. Проверить также скрипты только из source ZIP. |

## Зависимости для сборки и тестов

[Lockfile](../../package-lock.json) содержит 63 dev-записи с учётом платформенных вариантов. Пакеты не копируются в XPI или source ZIP. esbuild используется при сборке, редакторы и Playwright нужны тестам. Таблица служит для сверки, её не вставлять как список библиотек расширения.

При обнаружении включённого кода найти точный tarball по resolved и integrity в lock, зафиксировать файлы, автора и изменения. Для MIT сохранить copyright и полный permission notice с disclaimer, для BSD-3-Clause также условия и disclaimer в применимой форме, для Apache-2.0 полный LICENSE, применимые исходные уведомления и NOTICE, отметки изменённых файлов. Проверить вложенные лицензии и исключения конкретного пакета. Если включены сторонние исходники, которых нет в allowlist, остановить выпуск до проверки состава и воспроизводимости.

| npm | Версия | Поле license |
|---|---|---|
| @esbuild/aix-ppc64 | 0.25.12 | MIT |
| @esbuild/android-arm | 0.25.12 | MIT |
| @esbuild/android-arm64 | 0.25.12 | MIT |
| @esbuild/android-x64 | 0.25.12 | MIT |
| @esbuild/darwin-arm64 | 0.25.12 | MIT |
| @esbuild/darwin-x64 | 0.25.12 | MIT |
| @esbuild/freebsd-arm64 | 0.25.12 | MIT |
| @esbuild/freebsd-x64 | 0.25.12 | MIT |
| @esbuild/linux-arm | 0.25.12 | MIT |
| @esbuild/linux-arm64 | 0.25.12 | MIT |
| @esbuild/linux-ia32 | 0.25.12 | MIT |
| @esbuild/linux-loong64 | 0.25.12 | MIT |
| @esbuild/linux-mips64el | 0.25.12 | MIT |
| @esbuild/linux-ppc64 | 0.25.12 | MIT |
| @esbuild/linux-riscv64 | 0.25.12 | MIT |
| @esbuild/linux-s390x | 0.25.12 | MIT |
| @esbuild/linux-x64 | 0.25.12 | MIT |
| @esbuild/netbsd-arm64 | 0.25.12 | MIT |
| @esbuild/netbsd-x64 | 0.25.12 | MIT |
| @esbuild/openbsd-arm64 | 0.25.12 | MIT |
| @esbuild/openbsd-x64 | 0.25.12 | MIT |
| @esbuild/openharmony-arm64 | 0.25.12 | MIT |
| @esbuild/sunos-x64 | 0.25.12 | MIT |
| @esbuild/win32-arm64 | 0.25.12 | MIT |
| @esbuild/win32-ia32 | 0.25.12 | MIT |
| @esbuild/win32-x64 | 0.25.12 | MIT |
| @juggle/resize-observer | 3.4.0 | Apache-2.0 |
| compute-scroll-into-view | 3.2.2 | MIT |
| direction | 1.0.4 | MIT |
| esbuild | 0.25.12 | MIT |
| eventemitter3 | 5.0.4 | MIT |
| fast-diff | 1.3.0 | Apache-2.0 |
| is-hotkey | 0.2.1 | MIT |
| is-plain-object | 5.1.0 | MIT |
| lodash | 4.18.1 | MIT |
| lodash-es | 4.18.1 | MIT |
| lodash.clonedeep | 4.5.0 | MIT |
| lodash.isequal | 4.5.0 | MIT |
| orderedmap | 2.1.1 | MIT |
| parchment | 3.0.0 | BSD-3-Clause |
| playwright | 1.66.1 | Apache-2.0 |
| playwright-core | 1.66.1 | Apache-2.0 |
| prosemirror-commands | 1.7.2 | MIT |
| prosemirror-history | 1.5.3 | MIT |
| prosemirror-keymap | 1.2.3 | MIT |
| prosemirror-model | 1.25.13 | MIT |
| prosemirror-schema-basic | 1.2.5 | MIT |
| prosemirror-state | 1.4.4 | MIT |
| prosemirror-transform | 1.13.0 | MIT |
| prosemirror-view | 1.44.4 | MIT |
| quill | 2.0.3 | BSD-3-Clause |
| quill-delta | 5.1.0 | MIT |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| rope-sequence | 1.3.4 | MIT |
| scheduler | 0.28.0 | MIT |
| scroll-into-view-if-needed | 3.2.1 | MIT |
| slate | 0.148.0 | MIT |
| slate-dom | 0.148.0 | MIT |
| slate-history | 0.148.0 | MIT |
| slate-react | 0.148.0 | MIT |
| tiny-invariant | 1.3.1 | MIT |
| w3c-keyname | 2.2.8 | MIT |
