# RU/EN T9 Autocomplete

Умное локальное расширение-клавиатура и Т9-автодополнение для браузеров **Firefox**, **Chrome**, **Microsoft Edge** и **Яндекс Браузер** на чистом Vanilla JS/HTML/CSS (Manifest V3).

---

## Возможности

- **Быстрое Т9-автодополнение (< 1 мс):** префиксный индекс поверх встроенных частотных словарей (~97 тыс. слов RU/EN) прямо у текстового курсора.
- **Умный автокорректор (SymSpell):** исправляет опечатки по пробелу и знакам препинания (`. , ! ? ; :`) с учётом частоты слова и физического расстояния между соседними клавишами. Никогда не трогает корректные слова, короткие (< 3 букв), цифры, `@упоминания`, `#хэштеги`, ссылки и email.
- **Забытая раскладка:** автоматически переводит `ghbdtn` → `привет`, `руддщ` → `hello`, а также умеет переводить выделенный фрагмент или последнюю фразу по `Alt+R` или `Pause`.
- **Удобства мобильной клавиатуры:**
  - эквивалентность `е`/`ё` + опция **«Авто-ё»** (`елка` → `ёлка`, `еще` → `ещё`);
  - поддержка дефисных слов (`кто-то`, `по-моему`, `e-mail`);
  - двойной пробел → `. ` и автозаглавная буква;
  - подсказки эмодзи (`огонь` → `🔥`, клик или `Alt+E`).
- **Личный словарь и адаптивное обучение:** мгновенное запоминание слова при отмене автозамены по `Backspace`, авто-запоминание при двукратном вводе нового слова, повышение приоритета часто выбираемых слов и предсказание следующего слова по пользовательским биграммам.
- **Текстовые сниппеты («Замена текста»):** сокращения вроде `;mail` → `example@mail.ru` или `тк` → `так как` с раскрытием по пробелу/пунктуации и отменой по `Backspace`.
- **Редактирование в середине слова и совместимость:** корректная замена слова целиком без дублирования хвоста, изоляция интерфейса в Shadow DOM, поддержка `<input>`, `<textarea>` и `contenteditable` (Telegram Web K/A, ВК, Discord/Slate, Draft.js, Shadow DOM редакторы).
- **Модульные языковые пакеты и бэкап:** включение/отключение языков на лету в `options.html`, а также экспорт и импорт всех настроек, словаря, биграмм, сниппетов и чёрного списка в JSON.

---

## Скриншоты и демонстрация

> Плейсхолдеры для визуальных материалов — замените пути после записи GIF/скриншотов в каталог `docs/`:

| Сценарий | Превью (плейсхолдер) |
| --- | --- |
| Автодополнение и выбор клавишами `Tab` / `1–5` | `![Подсказки у курсора](docs/preview-suggestions.gif)` |
| Автозамена опечаток, раскладка и отмена по `Backspace` | `![Автокоррекция и раскладка](docs/preview-autocorrect.gif)` |
| Текстовые сниппеты и страница настроек (`options.html`) | `![Настройки и сниппеты](docs/preview-options.png)` |

---

## 100% локальная работа и приватность

- **Ноль сетевых запросов:** все частотные словари находятся локально внутри расширения (`data/*.txt`). Расширение никогда не отправляет вводимый текст, статистику или настройки на внешние серверы.
- **Локальное хранение:** личный словарь, биграммы, сниппеты и настройки хранятся исключительно в локальном хранилище браузера (`chrome.storage.local`).
- **Автозащита чувствительных полей:** Т9 и автозамена полностью отключаются в полях паролей (`type="password"`, `autocomplete="current-password|new-password"`), кодов подтверждения (`one-time-code`, `inputmode="numeric|tel|decimal"`, `otp`), банковских карт (`cc-*`, `cvv`, `cvc`), капчи и редакторов кода (`.monaco-editor`, `.CodeMirror`, `.cm-editor`, `.ace_editor`, `<pre>`, `<code>`).

---

## Установка

### Firefox (Manifest V3)
1. Откройте в адресной строке `about:debugging#/runtime/this-firefox`.
2. Нажмите **«Загрузить временное дополнение…»** (`Load Temporary Add-on…`).
3. Выберите файл `manifest.json` в корне проекта (или в `dist/firefox/manifest.json` после сборки).

### Chrome / Edge / Яндекс Браузер (Chromium MV3)

**Способ 1 — сборка через Node.js:**
```bash
node build.js chrome
```
Затем:
1. Откройте `chrome://extensions` (или `edge://extensions` / `browser://extensions`).
2. Включите **«Режим разработчика»** (`Developer mode`).
3. Нажмите **«Загрузить распакованное расширение»** (`Load unpacked`) и выберите папку `dist/chrome`.

**Способ 2 — вручную без Node.js:**
Скопируйте `manifest.chrome.json` поверх `manifest.json` во временную копию папки проекта и загрузите её через `chrome://extensions` → **Load unpacked**.

*(При пробуждении service worker в Chromium словари загружаются в память лениво при первом запросе без потери пользовательского словаря и настроек.)*

---

## Как добавить новый язык

Архитектура языков вынесена в единый модуль `languages.js`:

1. Поместите частотный словарь формата `<слово> <частота>` (например, `data/de_50k.txt` из репозитория FrequencyWords) в папку `data/`.
2. Откройте `languages.js` и добавьте новую запись в массив `RAW_LANGUAGES`:
   ```js
   {
     id: 'de',
     name: 'Deutsch',
     shortLabel: 'DE',
     dictPath: 'data/de_50k.txt',
     enabledByDefault: false,
     lowerLetters: 'a-zäöüß',
     upperLetters: 'A-ZÄÖÜ',
     keyboardRows: ['qwertzuiopü+', 'asdfghjklöä', 'yxcvbnm,.-'],
     keyAliases: {},
     foldMap: null,
     ambiguousFoldForms: [],
     curatedStrictFoldForms: [],
     layoutSwitchTarget: null
   }
   ```
3. Откройте страницу настроек расширения (`options.html`) — новый язык автоматически появится в разделе **«Языки»**. При переключении чекбокса `background.js` сразу пересоберёт активный индекс в памяти.

---

## English Documentation

### Overview
**RU/EN T9 Autocomplete** is a zero-dependency Vanilla JS/HTML/CSS browser extension (Manifest V3) for **Firefox** and **Chromium-based browsers** (Chrome, Edge, Yandex Browser). It provides sub-millisecond prefix autocomplete, keyboard-aware SymSpell typo correction, automatic keyboard layout conversion (`QWERTY ↔ ЙЦУКЕН`), text snippets, personal adaptive dictionary & bigram prediction, and Shadow DOM editor compatibility.

### 100% Offline & Private
- **Zero network traffic:** dictionaries are bundled inside `data/` and processed locally in memory. Nothing you type ever leaves your device.
- **Local storage only:** user dictionary (`userDict`), boosts, bigrams, snippets, disabled domains, and preferences reside strictly in `chrome.storage.local` with JSON export/import backup support.
- **Strict field exclusions:** automatically disabled on password fields, OTP / numeric inputs, credit-card (`cc-*`, `cvv`) inputs, CAPTCHAs, and code editors (Monaco, CodeMirror, Ace, `<pre>`, `<code>`).

### Installation
- **Firefox:** open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → select `manifest.json`.
- **Chrome / Edge / Chromium:** run `node build.js chrome` (or copy `manifest.chrome.json` as `manifest.json` into a clean directory), open `chrome://extensions`, enable *Developer mode*, click *Load unpacked*, and select `dist/chrome`.

### Adding a New Language Pack
1. Place a frequency list (`<word> <frequency>` per line) inside `data/` (e.g., `data/es_50k.txt`).
2. Add one descriptor entry to `RAW_LANGUAGES` inside `languages.js` (`id`, `name`, `shortLabel`, `dictPath`, `lowerLetters`, `upperLetters`, `keyboardRows`).
3. Toggle the new pack in the **Languages** (`Языки`) section of `options.html`; `background.js` will rebuild the in-memory index automatically.
