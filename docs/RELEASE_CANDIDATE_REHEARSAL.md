# T9: объединённый кандидат подготовительной упаковки (24.12.2026)

**Не релиз v1.0, не подписано и не отправлено.** Версия 0.9.9 остаётся прежней. Ветка `feature/dot-release-candidate-rehearsal` — интеграционная репетиция только проверенных веток Dot, не слияние в `work`.

## Состав и границы

| Вход | Проверенный SHA | Роль |
|---|---|---|
| `feature/dot-training-provenance-lock` | `b66f7a0bff3ab488b6aa7c8b5fb8c25047aa1787` | База: 18.5-A/B/C, EDC, исправления ACK/Ghost/scroll, привязка тренировочного кэша к N-граммам |
| `feature/dot-stage20-release-archives` | `18f229ccc3f040bc55909b344285bbd8c90fc490` | Воспроизводимая упаковка и проверка из исходного ZIP |
| `feature/dot-release-licensing` | `2bf73e726a5682a1a6062c934f69dd38f02305b9` | Реестр хэшей ресурсов, черновики атрибуции, независимые проверки прав |

Обе ветки объединены последовательными merge-коммитами без неразрешённых конфликтов; изменения раздельных разделов PLAN сохранены. Не объединялись сторонние или исследовательские ветки. Перед работой `origin/work` = `1223ac046078137cc7502a4685f2eba890e8bcf0`, `origin/integration/stage-18` = `12c2ed5a84be56669f63e4e165d086c936625f80`. Производственный runtime, исходники, модели, ресурсы, манифесты, версии, алгоритмы и критерии качества побайтово идентичны `b66f7a0`. `content.js` = 317 239 Б (на 415 Б больше ранней репетиции 2b69074). Пакеты старой ветки не переиспользовались.

## Привязка к кандидату

`scripts/prepare_release_rehearsal.py --require-git` требует корень чистого Git checkout. Проверяются точные байты всех входов из указанного коммита (включая четыре корневых бандла) независимо от вывода git status; это обнаруживает в том числе незаметные статусу изменения assume-unchanged. До упаковки и непосредственно перед доставкой проверяется неизменность commit/tree. Внешний `REHEARSAL.json` сохраняет commit и tree. Git-метаданные не попадают в архив; обычная тестовая репетиция без Git явно имеет `checkout:null`. `verify_release_rehearsal.py` принимает пару ожидаемых полных commit/tree, отклоняет несовпадающие или некорректные поля, независимо сверяет все байты. Receipt не подпись и не юридическое заключение.

## Результат локальной репетиции

Сборка чистого клона и независимого извлечения исходного ZIP: Debian 13 x86_64, Node 24.24.0, npm 11.21.3, esbuild 0.25.12, Python 3.12.16; две упаковки с одинаковым checkout дали идентичные 5 файлов (3 архива, REHEARSAL.json, SHA256SUMS). Независимая пересборка из пустого каталога без Git/бандлов/зависимостей, с отдельным npm cache, дала **26/26 Firefox, 26/26 Chromium, 62/62 source**; проверены SHA-256 всех архивов. Ни training, ни исследовательские источники не включены, атрибуция лишь черновик в репозитории и не считается финальным NOTICE.

| Архив | Файлов | Байт | SHA-256 |
|---|---:|---:|---|
| Firefox unsigned XPI | 26 | 14 767 342 | `99cde1a5c43476ffd94f6c9d9e4a16a518b2d07df7d434e4e385dccb108642c2` |
| Chromium unsigned ZIP | 26 | 14 767 177 | `71a9f2b44da03976c206a4ab067d5c0b49ca8a92cde5e1ed24e0b30ced2f5bcb` |
| AMO source ZIP | 62 | 14 917 557 | `241218cc14d1ed1a3b9a7222ab74360d7b6f1f30ac295b2ff94ae28b117348b2` |

Runtime inventory SHA-256 Firefox `3d1d503f7c9e15b66524959d168beccef3bbe818ac685435b7486f542c054578`, Chromium `404831539ebff1da7a98d36048a54db945a1270ab8b1b865a8306998d3ef0d38` совпадают с технической базой. SHA-256 весов `9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068` без изменения.

### Проверки кандидата на чистой копии

- `npm ci`, `node build.js all`, `node build.js check`, проверка обоих runtime-пакетов — PASS.
- Полный Node-suite **41/41** (163.72 с, два worker); 3 прежних известных исключения в `known_failures.json` не изменены. 18/18 Python-тестов архива (включая 5 новых тестов commit/tree: отсутствие Git, грязный статус, несовпадение байтов при assume-unchanged, смена HEAD при упаковке, неверная квитанция).
- Автокоррекция 112/112, hard 121/121; ложные срабатывания 0/40, 0/16, 0/53, hard 0/184. Пунктуация: TP167, FP0, FN109, защищённые поля 0/183 вмешательств. Бюджет 317 239 Б ≤ 320 КиБ, init 0.346 мс, heap 59.3 МБ.
- Полный штатный Firefox E2E на Mozilla Firefox 162.0.1 прошёл с exit 0 с первого прогона на этой копии: 39 строк PASS, включая iframe (2 origin), 3 сценария геометрии, Shadow DOM, layout bursts, 8/8 Ghost typing (50/60/70/100 WPM, textarea/CE), 12/12 editor tests (ProseMirror, Slate, React, Quill), B1/B2. Это дополнительный полный успешный прогон после 43937c2, не доказательство отсутствия флейков; прежние эпизодические симптомы и Chromium runtime сохраняются в открытом C2. Тесты не ослаблялись; реальных аккаунтов и личных данных не использовалось.
- Проверены байты архивов до документационного отчёта. Отчёт и PLAN не входят в allowlist архивов. Для повторной упаковки финального коммита с отчётом сравнить три хэша выше, а точные commit/tree записать во внешнюю квитанцию; не подменять её квитанцией старого коммита.

### Повторение

```sh
# Только чистая копия выбранного кандидата; output вне дерева репозитория.
npm ci
node build.js all
python scripts/prepare_release_rehearsal.py --rehearsal --require-git --output /tmp/t9-candidate
python tests/test_release_rehearsal.py
COMMIT=$(git rev-parse HEAD)
TREE=$(git rev-parse HEAD^{tree})
mkdir /tmp/t9-candidate-source
unzip /tmp/t9-candidate/t9-0.9.9-amo-source-REHEARSAL.zip -d /tmp/t9-candidate-source
# Независимый каталог без .git, node_modules и сгенерированных файлов:
(cd /tmp/t9-candidate-source && npm ci && node build.js all && node build.js check && node scripts/check_release_package.js)
python scripts/verify_release_rehearsal.py --archives /tmp/t9-candidate --rebuilt /tmp/t9-candidate-source --expected-commit "$COMMIT" --expected-tree "$TREE"
node scripts/check_release_provenance.js --inventory-only
# Без --inventory-only строгая проверка прав должна вернуть ненулевой код.
```

Отдельный исходный ZIP воспроизводит исполняемый runtime, но не полный Git и не историческое обучение. При добавлении LICENSE/NOTICE или изменении runtime нужно отдельно расширить оба allowlist и повторить приёмку.

## Статус ворот

Проверка хэш-реестра: 12/12 ресурсов совпали; **строгие права намеренно NO-GO** (12 ресурсных записей и 5 общих решений ещё открыты). Нет доказательства прав на использованные обучающие корпуса, publisher approval, итогового NOTICE. Прежние consent/версия/декларации/Chromium runtime/подпись не закрыты. Пакеты unsigned 0.9.9 служат только репетицией. Финальная приёмка на RELEASE_TEST не выполнялась. Не публиковать архивы в магазины.
