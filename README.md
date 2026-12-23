# RU/EN T9 Autocomplete

Умное 100% локальное расширение-клавиатура и Т9-автодополнение для браузеров **Firefox**, **Chrome**, **Microsoft Edge** и **Яндекс Браузер** на чистом Vanilla JS/HTML/CSS (Manifest V3, без внешних зависимостей).

---

## Возможности

- **Быстрое Т9-автодополнение и Ghost Text:** префиксный индекс поверх сжатых частотных словарей RU/EN (`data/ru_dict.txt.gz`, `data/en_dict.txt.gz`, ~570 тыс. словоформ), современного слоя IT/речи (`data/modern_dict.json`), словаря сленга (`data/slang_dict.json`, 8 829 форм), бинарной языковой модели N-грамм + `Verb → Object` (`data/ngrams.bin.gz` v2, 262 тыс. связей), русской падежной морфологии (`data/ru_morph.bin.gz`) и локального int8-нейрореранкера с унифицированным тематическим поиском (`data/neural_lm.bin.gz`).
- **Контекстный автокорректор v2 (SymSpell + фонетика + раскладка):** исправляет опечатки по пробелу и знакам препинания (`. , ! ? ; :`) с учётом частоты, расстояния клавиш (`ЙЦУКЕН`/`QWERTY`), фонетических/гласных замен, согласования и контекстных биграмм. Включает защиты для сленга, растяжек, аббревиатур, ссылок, `@упоминаний`, `#хэштегов` и цифр, а также адаптивное подавление ложных срабатываний при отмене по `Backspace`.
- **Забытая раскладка и умный транслит:**
  - автоматическое исправление неверной раскладки (`ghbdtn` → `привет`, `руддщ` → `hello`, `Alt+R` или `Pause`);
  - режим подсказок транслита на лету (`privet` → `привет`) без помех обычному английскому вводу;
  - кнопка **«Транслит»** в мини-панели выделения текста (с сохранением регистра и пунктуации).
- **Встроенный калькулятор и конвертер величин (`=`):** при наборе `=2450*1.2`, `=(1500+320)/4`, `=15% от 8400`, `=100+20%`, `=120 км в мили`, `=25 c в f`, `=512 мб в гб`, `=3 ч 40 мин в мин`, `=10 кг в фунты` результат появляется прямо в плашке подсказок (без `eval` / `new Function`).
- **Мини-панель выделения текста:** быстрое исправление опечаток/раскладки, перевод транслита, смена регистра и копирование для выделенного фрагмента.
- **Удобства мобильной клавиатуры:** опция **«Авто-ё»** (`елка` → `ёлка`), дефисные слова (`кто-то`, `e-mail`), двойной пробел → `. `, автозаглавная буква, умные русские запятые и подсказки эмодзи (`огонь` → `🔥`).
- **Сниппеты, личный словарь и локальная статистика:** сокращения (`;mail` → адрес), авто-обучение новым словам, дашборд в `options.html` с графиками/счётчиками, топ-10 частых опечаток, средней скоростью печати (зн/мин) и **тепловой картой опечаток** на мини-клавиатуре (`ЙЦУКЕН` / `QWERTY`).
- **Совместимость редакторов:** Shadow DOM UI, `<input>`, `<textarea>` и `contenteditable` (Telegram Web K/A, ВК, Discord/Slate, Draft.js, Notion/Shadow DOM).

---

## Пунктуация и отмены

В настройках выберите режим «Пунктуация (RU)». «Осторожный» обрабатывает вводные слова и противопоставления. «Умный» учитывает контекст фразы, «Расширенный» добавляет типографику. Например, в двух последних режимах после «я думаю что» расширение ждёт продолжения и ставит запятую после пробела за словом «завтра».

- Чтобы отменить правку сразу после пробела, нажмите Backspace при включённой отмене или используйте Ctrl+Z в редакторе с историей. При включённых обучении и адаптации три отмены разных правок одной группы отключают её при вводе. Кнопка «Сбросить отмены» возвращает все группы пунктуации.
- В диагностике условия допуска смысловых замен рассчитаны по всей серии v2. Нужно минимум 500 автозамен и строго меньше 2% отмен Backspace. Сниппеты и пунктуация в расчёт не входят. Поздние правки за 10 секунд показаны отдельно.
- Журнал содержит до 50 последних замен. Его очистка сохраняет общие показатели. При копировании отмен в JSON поле `sampled` показывает размер журнала, а `undone` содержит выбранные записи со словами и контекстом. Перед передачей этого файла проверьте его содержимое.

## 100% локальная работа и приватность

- **Ноль сетевых запросов:** все словари, n-граммы, парсер калькулятора и транслит работают оффлайн внутри расширения. Никакие тексты и статистика не отправляются наружу.
- **Локальное хранение:** личный словарь, биграммы/триграммы, сниппеты, настройки и статистика хранятся только в `chrome.storage.local` (с экспортом/импортом JSON и полным сбросом).
- **Автозащита чувствительных полей:** Т9, калькулятор, автокорректор и сбор статистики полностью отключаются в полях паролей (`type="password"`, `current-password`/`new-password`), кодах подтверждения (`one-time-code`, `otp`), банковских полях (`cc-*`, `cvv`, `cvc`), капчах и редакторах кода (`.monaco-editor`, `.CodeMirror`, `.cm-editor`, `.ace_editor`, `<pre>`, `<code>`).

---

## Структура проекта

- `src/engine/`, `src/background/`, `src/content/`, `src/options/` — исходные модули логики (собираются детерминированно в корневые `engine.js`, `background.js`, `content.js`, `options.js`).
- `languages.js`, `settings.js`, `emoji.js`, `popup.*`, `options.*`, `manifest.json`, `manifest.chrome.json` — конфигурация языков, настроек, UI и манифесты MV3.
- `data/` — сжатые словари и бинарные модели (`ru_dict.txt.gz`, `en_dict.txt.gz`, `ngrams.bin.gz`, `ru_morph.bin.gz`, `neural_lm.bin.gz`), `modern_dict.json`, `slang_dict.json`, `bigrams.json`, `starter_trigrams.json`.
- `tests/` — автотесты (`tests/test_*.js`), общий мок-окружение (`tests/helpers/mock_env.js`) и единый раннер (`tests/run_all.js`).
- `scripts/` — бенчмарк качества/памяти (`scripts/benchmark.js`) и генератор словаря сленга (`scripts/build_slang_dict.js`).
- `build.js`, `package.json` — сборка модулей из `src/`, статические проверки и упаковка `dist/firefox` и `dist/chrome`.

---

## Установка

### Firefox (Manifest V3)
1. Откройте `about:debugging#/runtime/this-firefox`.
2. Нажмите **«Загрузить временное дополнение…»** (`Load Temporary Add-on…`).
3. Выберите `manifest.json` в корне проекта (или `dist/firefox/manifest.json` после `npm run build:firefox`).

### Chrome / Edge / Яндекс Браузер (Chromium MV3)
1. Выполните сборку:
   ```bash
   npm run build:chrome
   ```
2. Откройте `chrome://extensions` (или `edge://extensions` / `browser://extensions`), включите **Developer mode** и загрузите папку `dist/chrome` через **Load unpacked**.

---

## Разработка и тестирование

Требуется только **Node.js** (внешних npm-зависимостей нет):

```bash
npm run assemble   # Собрать engine.js, background.js, content.js, options.js из src/
npm run check      # Проверить синхронизацию src/ <-> корня, синтаксис JS и правила CSP/VM
npm test           # Прогнать node build.js check + все 13 автотестов (tests/run_all.js)
npm run bench      # Прогнать бенчмарк точности, FP и потребления памяти (scripts/benchmark.js)
npm run build      # Собрать модули и дистрибутивы dist/firefox и dist/chrome
```

> При правке кода в `src/` всегда запускайте `npm run assemble` (или `npm run build`), а перед тестированием проверяйте `npm test` и `npm run bench`.

---

## Как добавить новый язык

1. Поместите частотный словарь формата `<слово> <частота>` в `data/` (рекомендуется `.txt.gz`).
2. Добавьте описание языка в `RAW_LANGUAGES` в [languages.js](languages.js).
3. Перезагрузите расширение — язык автоматически появится в настройках (`options.html`).

---

## English Overview

**RU/EN T9 Autocomplete** is a 100% offline, zero-dependency Vanilla JS/HTML/CSS browser extension (Manifest V3) for **Firefox** and **Chromium-based browsers**:
- Sub-millisecond prefix autocomplete & Ghost Text backed by ~570k RU/EN forms, modern/slang overlays (`modern_dict.json`, `slang_dict.json`), and corpus n-grams.
- Context-aware SymSpell + keyboard-proximity autocorrect v2, automatic `QWERTY ↔ ЙЦУКЕН` layout repair, selection toolbar, smart Latin-to-Cyrillic transliteration, inline `=` arithmetic & RU/EN unit converter (CSP-safe recursive descent parser, no `eval`/`new Function`), and local typing stats with a keyboard typo heatmap.
- Modular sources live under `src/` and compile deterministically via `npm run assemble` / `npm run build`; run `npm test` and `npm run bench` to verify all 13 suites and accuracy benchmarks.
