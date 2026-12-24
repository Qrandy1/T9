# Этап 20: воспроизводимая релизная упаковка (локальная репетиция)

**NO-GO для публикации.** Проверен исходный кандидат `2b69074`; версия 0.9.9 не менялась. Это отдельная ветка документации и инструментов, без изменений производственного кода, моделей, словарей, манифестов и ветки work. Архивы создаются локально и не публикуются, подпись не выполнялась.

## Требования и решение

Официальная документация проверена 24.12.2026:

- [AMO source code submission](https://extensionworkshop.com/documentation/publish/source-code-submission/): T9 собирает модули и минифицирует content.js, поэтому необходим отдельный пакет читаемых исходников и инструкция сборки. Проверяющий должен получить совпадающие файлы. Указаны ОС, архитектура, Node/npm/esbuild и lockfile. AMO ограничивает источник 200 МБ; окружение по умолчанию отличается от нашего, это явно сообщено в README. Не считать проверенным ARM64.
- [AMO submitting an add-on](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/): ZIP/XPI с содержимым расширения, источник отдельно; подписанный XPI выдаёт Mozilla. Не использовать unsigned репетицию как готовый продукт.
- [Chrome Web Store prepare](https://developer.chrome.com/docs/webstore/prepare): ZIP с manifest.json в корне; версия и метаданные подтверждаются до подачи.

`scripts/prepare_release_rehearsal.py` требует `--rehearsal`, использует уже собранные пакеты, запускает проверку бандлов и существующий checker. Независимый точный allowlist: 26 файлов каждого runtime, 62 файла source (34 модуля src, 22 негенерируемых runtime-файла, второй манифест, build.js, package.json, package-lock.json, checker, отдельный README). Четыре сгенерированных бандла в исходном ZIP отсутствуют и воссоздаются из модулей. `src/`, `data/`, `icons/`, dist проверяются по точному инвентарю; неизвестные директории/файлы и symlinks не копируются и блокируют сборку при попадании в контролируемые пути. `.git`, raw corpora, research, holdout, temp, node_modules, секреты и профили не входят в allowlist. Не читаются произвольные папки. Замороженные ресурсы копируются только в том виде, в котором уже находятся в runtime. Это не доказательство прав или повторного обучения модели.

Архивы ZIP_STORED: сортировка имён, фиксированное время 1980-01-01, регулярные файлы 0644, отсутствие директорий-обёрток и ZIP64. После записи проверяются полный инвентарь, типы, содержимое и CRC. Локальный `REHEARSAL.json` содержит SHA-256, размеры и полный инвентарь; `SHA256SUMS` предназначен для ручной проверки. Выходная папка новая и вне исходников; существующие файлы не перезаписываются. Архивы называются `UNSIGNED-REHEARSAL`, статус в отчёте всегда `NO_GO_REHEARSAL_ONLY`.

## Проверка

Debian 13.7 x86_64, Node 24.24.0, npm 11.21.3, esbuild 0.25.12, Python 3.12.16; две независимые упаковки дали побайтово идентичные все пять выходных файлов:

| Пакет | Файлов | Байт | SHA-256 |
|---|---:|---:|---|
| Firefox .xpi (unsigned) | 26 | 14 766 927 | `1515636bea578b9443743adea75e962ad9aaef286d53d928a6d0c3bf71b91207` |
| Chromium .zip | 26 | 14 766 762 | `11049183983570d67457c5d029d48b12e6773df9e350e33b4342000b0dcedacb` |
| AMO source .zip | 62 | 14 916 363 | `3d783a9bb9e374f037d99db9fdc1409370fa487964b2ba55a0c228596f141f5b` |

Source ZIP отдельно распакован в новый пустой каталог **без Git, node_modules и сгенерированных бандлов**. `npm ci` из новой папки кэша, `node build.js all`, `node build.js check`, `node scripts/check_release_package.js` PASS. После изменения только README повторно собрали финальный архив с локальным npm cache и подтвердили тот же результат. `verify_release_rehearsal.py` проверил 26/26 Firefox, 26/26 Chromium, 62/62 source и все SHA. Синтетические unit-тесты **13/13** (детерминизм, лишний ресурс/исходник/dist, отсутствие модуля, symlink файла и каталога, traversal, подмена архива и пересобранного бандла, недопустимое место вывода, отказ от перезаписи). Пакеты меньше предела AMO, manifest в корне. Никаких реальных аккаунтов, внешней передачи, публикации или подписи.

## Как повторить

```sh
npm ci
node build.js all
python scripts/prepare_release_rehearsal.py --rehearsal --output /tmp/t9-review
python tests/test_release_rehearsal.py
# Извлечь только сгенерированный нами проверенный source ZIP в новый каталог:
mkdir /tmp/t9-source-review
unzip /tmp/t9-review/t9-0.9.9-amo-source-REHEARSAL.zip -d /tmp/t9-source-review
cd /tmp/t9-source-review
npm ci
node build.js all
node build.js check
node scripts/check_release_package.js
cd /path/to/T9
python scripts/verify_release_rehearsal.py --archives /tmp/t9-review --rebuilt /tmp/t9-source-review
```

Файл `docs/AMO_SOURCE_BUILD.md` попадает в source ZIP как README.md. Если изменятся список runtime, модули или обязательные лицензии/NOTICE, **явно пересмотреть оба allowlist**, а не автоматически копировать неизвестные файлы. Требования по лицензированию, декларациям, privacy/consent, версии, миграциям, Chromium runtime и подписанию остаются открыты. Этап 20 не закрыт; пакет нельзя отправлять в магазины, пока все блокеры не закрыты. Для актуального объединённого кандидата повторить генерацию и сравнение заново; хэши выше относятся только к `2b69074` с инструментами упаковки и указанным README.
