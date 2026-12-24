# Независимая adversarial-проверка Tatoeba G0–G3 (Savant)

**Дата:** 24.12.2026  
**База:** `feature/dot-tatoeba-real-g1` @ `8fab030925e8f21fa16b11a9a05058051dd23134` (tree `1749d53094608ecebf3e5ffbf4b71911545db0d5`)  
**Ветка проверки:** `test/savant-tatoeba-independent-review`  
**Worktree:** `C:\Users\Aynar\t9-savant-tatoeba-review`  
**ОС:** Windows, Python 3.14.3 (`C:\Users\Aynar\AppData\Local\Python\bin\python.exe`)  
**Область по последнему указанию:** только блокирующие ошибки допуска реального корпуса и нарушения изоляции; без P2/P3 и без реального запуска с вымышленной авторизацией.

## 1. Результат чистого прогона исходных тестов

Исходный worktree был чистым на коммите `8fab030925e8f21fa16b11a9a05058051dd23134`. Команда:

```powershell
cd C:\Users\Aynar\t9-savant-tatoeba-review
C:\Users\Aynar\AppData\Local\Python\bin\python.exe -B -m unittest discover -s research/clean-corpus-native -p 'test_*.py' -v
```

Наблюдаемый итог (exit code `0`):

```text
Ran 72 tests in 23.877s

OK (skipped=2)
```

- Запущено: **72**.
- Прошли: **70**.
- Пропущены: **2** — оба унаследованных symlink-теста `test_intake.IntakeTests.test_symlink_member_refused` и `test_reparse_or_symlink_ancestor_refused` с причиной `system symlink privilege unavailable` (Windows не разрешил создание symlink). Это не новые падения.
- Все 9 тестов `test_publisher_real_intake`, все тесты `test_publisher_g0`, `test_publisher_fixture`, `test_ngrams`, `test_process`, `test_runner` и остальные `test_intake` прошли. Значит, заявка в отчёте «71 PASS / 1 skip» относится к Linux; на Windows фактически 70 PASS / 2 skip.

## 2. Найденные блокирующие проблемы

### P1 — Проверка «вне репозитория» обходится через Windows 8.3 short name (нарушение изоляции)

**Статус:** доказанный баг, воспроизведён тестом.  
**Место:** `research/clean-corpus-native/publisher_real_intake.py:30-37` (`disjoint_paths`), прежде всего строка 33:

```python
g1.check(not value.is_relative_to(REPO), "private evidence/input/output must be outside repository")
```

**Причина.** `g1.absolute()` (`research/clean-corpus-native/intake.py:122-141`) использует `os.path.abspath()` и не канонизирует альтернативные имена существующих каталогов. Проверка `is_relative_to(REPO)` сравнивает не разрешённые итоговые пути, а исходные строки. На NTFS каталог репозитория имеет короткий 8.3-алиас (на машине проверки: `C:\Users\Aynar\T9-SAV~1`), который:

- указывает на тот же каталог (`os.path.samefile(short, REPO) == True`);
- не является reparse point, поэтому `_windows_dir` / `_win_open` в `intake.py:198-236` его принимают;
- не делает `Path(short).is_relative_to(REPO)` истинным, поэтому `disjoint_paths` его пропускает.

**Минимальное воспроизведение.** Новый тест:

```powershell
C:\Users\Aynar\AppData\Local\Python\bin\python.exe -B -m unittest discover -s research/clean-corpus-native/savant_review -p 'test_*.py' -v
```

Наблюдаемый результат:

```text
test_ordinary_repo_paths_are_rejected ... ok
test_windows_short_name_alias_to_repo_bypasses_containment ... FAIL

AssertionError: IntakeError not raised
Ran 2 tests in 0.008s
FAILED (failures=1)
```

Прямой вывод проверки:

```text
REPO: C:\Users\Aynar\t9-savant-tatoeba-review
SHORT: C:\Users\Aynar\T9-SAV~1 len 23
is_relative_to via short: False False
disjoint_paths ACCEPTED: (WindowsPath('C:/Users/Aynar/T9-SAV~1/q'), WindowsPath('C:/Users/Aynar/T9-SAV~1/e'), WindowsPath('C:/Users/Aynar/T9-SAV~1/o'))
```

**Реальный эффект (доказан на уровне охранной проверки и последующего пути кода).** В `publisher_real_intake.prepare()` (`publisher_real_intake.py:106-160`) после успешного `disjoint_paths` нет другой проверки «вне репозитория»:

1. `evidence_packet()` открывает evidence-каталог через `safe_directory()`, который принимает short alias;
2. `check_quarantine_inventory()` и `verify_decoded_member()` работают с quarantine через тот же alias;
3. `tempfile.mkdtemp(..., dir=out.parent)` создаёт staging внутри каталога репозитория, затем `publish_output(stage, out)` публикует его;
4. в `intake.jsonl` пишется сырой текст принятых записей реального корпуса.

Второй `git_identity()` вызывается до `publish_output()` (строки 146 и 159), поэтому появление нового неотслеживаемого каталога с реальными сырыми данными внутри checkout после этой проверки уже не обнаруживается. Это позволяет:
- положить сырой реальный `intake.jsonl` внутрь репозитория (и затем случайно закоммитить/опубликовать);
- читать evidence/quarantine из каталога репозитория, обходя заявленную изоляцию «private paths outside repository».

**Классификация:** P1 (High), блокирует независимый допуск реального режима на Windows. Не P0, поскольку требуется передать путь через алиас (8.3/иное эквивалентное имя), а не обычный путь; но это именно обход заявленного охранного инварианта изоляции. Аналогичная проверка `root.is_relative_to(...)` используется и в `make_publisher_fixture.py:60`, но она относится к synthetic fixture generator и здесь не разворачивалась.

**Минимальное предлагаемое исправление (не вносилось):** канонизировать путь до сравнения с `REPO` на уровне открытых нативных дескрипторов (например, `GetFinalPathNameByHandleW` для родительского каталога на Windows и `realpath`/проверка открытого каталога на POSIX) и сравнивать уже итоговый длинный путь с итоговым путём репозитория; отдельно отклонять любые пути, чьё итоговое имя находится внутри checkout, а не только строковые совпадения. Также полезно проверять это повторно после создания staging и перед `publish_output()`.

## 3. Что проверено и не дало новых блокирующих находок

- **Проверка пакетов и полномочий:** `publisher_g0.py` проверяет точные поля, канонический JSON, SHA-256, схему, `g0_revision`, `source_id`, `snapshot`, точный список пяти scopes (`text_use`, `dataset_assembly`, `cache_storage`, `dictionary_derivation`, `ngram_derivation`), лицензию `CC0-1.0`, точный каталог четырёх файлов по URL/размерам/датам каталога, отсутствие редиректа (`url == final_url`), окно недельного snapshot, привязку retrieval к review и уникальность compressed-hash членов.
- **Цепочка хэшей:** реальный intake проверяет шесть файлов evidence, compressed SHA/размер и decompressed SHA/размер всех четырёх членов до эмиссии текста; `verified_input` перехэширует compressed-файл до и после чтения; парсер повторно проверяет compressed-hash; итоговый receipt привязан к `intake_sha256`, `review_sha256`, `retrieval_sha256`. Файлы с лишними/недостающими членами, обрезанным/склеенным/с trailing BZ2 отклоняются.
- **Разбор четырёх файлов и исключение переводов:** `ru_base`/`en_base` строят глобальный индекс ID с проверкой формата `NUM_ID`/`BASE_ID`/`\N` и дублей; `ru_cc0`/`en_cc0` требуют 4 колонки, точный код языка (`rus`/`eng`), валидную календарную дату, точный `last_modified`; `missing_base`, `unknown_base` (`\N`) и `translation` (parent != `0`) отклоняются; дубли ID по всем CC0, включая отклонённые строки, и межъязыковые конфликты базы абортят транзакцию. Выход реального G1 помечен `mode="tatoeba-approved-pilot"`, `g2_allowed=false`, `training_allowed=false`, `distribution_allowed=false`, `production_replacement_allowed=false`; реальный `source_id` отсутствует в `ALL_SPECS`, поэтому G2/G3 его отклоняют.
- **PII-фильтр:** `PUBLISHER_SENSITIVE` и `text_check` действительно применяются до записи строки; документация честно называет это неполным эвристическим пре-скрином, а не сертификатом отсутствия PII. Недостаточность эвристики — известное открытое условие, а не новая блокирующая ошибка кода.
- **Дедупликация, split и квота 250k:** `process.py` хранит глобальные семейства и exact/near duplicates на диске, объединяет family/dup union до split, выбирает по одному представителю компоненты, режет whole-family на train/validation, а `cap_publisher_train()` отбрасывает (`quota_excluded`) целые train-семейства в ранговом порядке и не добивает validation; `collect_split_stats()` и G3 повторно сверяют записи/токены, а G3 проверяет `train <= 250000` по обоим языкам и наличие конфигурации квоты. В synthetic-прогоне на 160 записей квота и воспроизводимость работают.
- **Ошибочные режимы:** synthetic manifest с `mode != "synthetic"` отклоняется; реальный receipt не проходит в synthetic G2 (несовместимый mode/поля); G2/G3 не принимают реальный G1.

Отдельно отмечаю как **открытое условие, а не новый подтверждённый P0/P1**: код не аутентифицирует личность независимого ревьюера и владельца — `review.json`/`retrieval.json` проверяются только по хэшам, переданным тому же вызывающему процессу, а evidence `.bin` — по хэшам из этих же файлов. Документация сама это оговаривает («digest only proves identity, not reviewer authenticity…»), поэтому без внешнего доверенного процесса/подписи кто угодно, кто может записать каталог evidence, может сформировать самосогласованный пакет. Реальный режим с фиктивной авторизацией я не запускал.

## 4. Заключение о запуске ограниченного пилота

**Нет: ограниченный пилот на реальном корпусе сейчас запускать нельзя.**

Причины:
1. Подтверждённый P1: контурирование путей «вне репозитория» обходится через Windows 8.3 alias; до исправления и повторной проверки на Windows/ Linux реальный `intake.jsonl` может быть создан внутри checkout или evidence/quarantine прочитаны оттуда.
2. Нет фактического разрешённого приобретения и подлинных внешних артефактов: реальные четыре файла, настоящий retrieval receipt, подлинные owner-scope/reviewer evidence и внешняя проверка независимого ревьюера отсутствуют. Код не может удостоверить их подлинность сам.
3. Не подтверждён реальный wire-формат поля даты `last_modified` и реальные байты/размеры каталога: в документации прямо указано, что формат даты на реальных байтах ещё не проверен, а фикстура принимает только строгий `YYYY-MM-DD HH:MM:SS`.
4. Для G0–G3 (а не только карантинного G1) отсутствует отдельный reviewed real G2/G3 bridge; текущие G2/G3 намеренно отвергают реальный receipt.
5. Для допуска нужна отдельная внешняя запись о подтверждении полномочий и приватности (PII/rights), а также проверка того, что snapshot не изменился.

**Итог по количеству:** воспроизведён **1 новый баг** (P1, нарушение изоляции по путям в Windows). Исходный набор: **72 теста, 70 PASS, 2 skip** на Windows; новый набор: **2 теста, 1 PASS (контроль), 1 FAIL (воспроизведение P1)**. Изменены только новые файлы проверки: `research/clean-corpus-native/savant_review/test_tatoeba_isolation_review.py` и этот отчёт.
