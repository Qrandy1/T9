# Firefox Desktop 1.0.0 · финальная упаковка резерва G2

**STOP / NO-GO.** [Только решения владельца](OWNER_DECISIONS.md) · [Декларация и сетевые факты](FIREFOX_FLOOR_AND_DECLARATION.md). [Сводка по e50fa3bb](RESOURCE_CREDITS.md) фиксирует 1M RU + 1M EN. Семь файлов проверены на preflight, для Neural V2 есть отдельный независимый PASS исправленного экспорта. Ждём slang и stage девяти замен. Права, качество полной сборки, AMO declaration и одобрение владельца открыты.

[Цепочка e7726b9](https://github.com/Qrandy1/T9/tree/e7726b941d6debe83c8d8f0598e2de536bb47951) · [история сборки](../FIREFOX_V1_RELEASE_CHAIN.md) · [packager](../../scripts/prepare_firefox_release.py) · [allowlist](../../scripts/prepare_release_rehearsal.py). Прежние технические результаты относятся к другим байтам. Chromium/CWS отложены.

## 1. Получить замороженный stage

- [ ] Закрыть строку 9 в [реестре](RESOURCE_CREDITS.md) по фактическим файлам, атрибуции и квитанциям. Убедиться, что строки 1–8 совпали по байтам и SHA, выбран только `with_vo`, у модели есть оригинал и native repair. Отклонить legacy, empty, disputed A/B, подмену корпуса и отключение V2.
- [ ] Сохранить отдельно полные base commit/tree, SHA плана, независимо проверенного манифеста v2, `STAGE.json` и инвентаря runtime. В `STAGE.json` сверить `base`, `manifestSha256`, `manifestKind=pinned-candidate-manifest-v2`, `resources` с парсерами, `modelParityReplay` с обеими границами и SHA отчёта. Для всех 9 путей нужны `replace-local-test-only` и `OPERATOR_APPROVED_LOCAL_TEST_ONLY`.
- [ ] Проверить 26 файлов, `changedSource` ровно девять data, `changedRuntime` те же девять плюс background.js, новый `fingerprintAfter`. Ожидаемый статус `NO_GO_LOCAL_RESOURCE_STAGING_ONLY`, `notReleaseApproval=true`. Не переносить допуск на локальное тестирование в release lock.
- [ ] После разрешения на использование конкретных байтов сформировать отдельный кандидат. Убедиться, что разрешено размещение выбранных результатов в целевом Git и обоих архивах. При запрете на размещение STOP. Не копировать закрытый stage, доказательства, исходные корпуса или черновики в пакет.

## 2. Закрыть P0-04 и решения владельца

- [ ] Пройти [проверку авторства и ShareAlike](NOTICE_TEMPLATE.md). Согласовать по каждому пути правообладателя, условия, изменения, источник и версии. Закрыть Tatoeba, права на строки, VO, модель, slang, графику, emoji, код, таблицы и зависимости. Проверить фактически встроенные фрагменты и исходники только из ZIP. Утвердить полные [LICENSE](LICENSE.template) и [NOTICE](NOTICE.template) в корне. Сверить оригинальные тексты и отсутствие незаполненных полей вручную.
- [ ] В [RELEASE_PROVENANCE_LOCK.json](../RELEASE_PROVENANCE_LOCK.json) обновить по фактам 9 data, 2 PNG и emoji.js, включая SHA, bytes, gitBlob, lastChange, происхождение, ссылки на решения и устаревшие описания входов. [Строгий checker](../../scripts/check_release_provenance.js) требует у каждой записи `rights=cleared` и содержательное `decisionEvidence`. В текущем lock открыты все 12 и пять решений ниже. Значение `cleared` допустимо только при реальном основании.

| requiredDecisions · для каждого status=cleared и evidence | Что должно быть документировано |
|---|---|
| originalCodeAndAssets | Права на код, преобразования, иконки и таблицы |
| thirdPartyRightsAndLicenseScopes | Применимые лицензии, уведомления, исключения, совместимость и границы SA |
| actualCorpusAndModelLineage | Реальные входы, квитанции и SHA всех производных, включая V2 и VO |
| noticesInBothPackages | Владелец подтвердил смысл поля для Firefox-first и основание включения текстов. При неразрешённом требовании второго браузера STOP. После сборки сверить оба архива |
| releaseOwnerApproval | Документированное решение владельца для данных и условий выпуска. Отдельное разрешение на упаковку привязывается к итоговым commit/tree вне Git |

- [ ] Согласовать [первый запуск и политику RU/EN](PRIVACY_POLICY_RU_EN.md), оператора, контакт, публичный HTTPS URL, [listing и reviewer notes](LISTING_RU_EN.md), [разрешения](PERMISSIONS.md), [Firefox floor и declaration](FIREFOX_FLOOR_AND_DECLARATION.md). MV3, 1.0.0 во всех девяти полях, Gecko ID `ru-t9@dev.local`, minimum `153.9.0`, storage, activeTab, `<all_urls>`. В базе отсутствует `browser_specific_settings.gecko.data_collection_permissions`. [Условная правка](patches/conditional-firefox-local-only-declaration.patch) допустима только при подтверждении соответствия `required:["none"]` реальному поведению и [правилам Mozilla](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/). При ином результате STOP и отдельный пересмотр.

### Перенос декларации и оформления после решений 1–3

До фиксации итоговых SHA использовать отдельный чистый checkout кандидата. Команды ниже меняют только Firefox manifest и три пути оформления, подготавливают их к коммиту. Нужны исходные байты 42596f6 для этих четырёх путей и шесть файлов из [artwork/firefox](../../artwork/firefox). При несовпадении остановиться и сверить изменения.

```bash
set -euo pipefail
test -z "$(git status --porcelain)"
patch=docs/amo-v1-release-prep/patches/conditional-firefox-local-only-declaration.patch
sha256sum -c - <<'PINS'
fd973f4576f7226262d93693bf45ac2a6614cafe72da6acc23ac53185684729a  docs/amo-v1-release-prep/patches/conditional-firefox-local-only-declaration.patch
bc7796874706dfb433eea21155d7d56a9a7e23306199bbcb2a1b50d0eab4e55c  manifest.json
e79f887ab5c8cd549b5b0742c8dadf4dcf76476f1ebfe5d8a30da90d6932bb88  emoji.js
59ea745c9e83b6151699ea39efaeb708396d058eced9d558211cec1192ec9609  icons/icon-48.png
48b6566b0395f43be7a13a9cb305f1316d3d8a68b0d2080ca859cb3fa9a9e0e2  icons/icon-128.png
PINS
python3.12 -B - <<'PY'
from pathlib import Path
import sys
sys.path.insert(0, "scripts")
from prepare_firefox_release import ARTWORK_SOURCES, ARTWORK_OUTPUTS, sha
for path, digest in (ARTWORK_SOURCES | ARTWORK_OUTPUTS).items():
    src = Path("artwork/firefox") / Path(path).name
    if src.is_symlink() or sha(src.read_bytes()) != digest:
        raise SystemExit("Unexpected artwork input " + str(src))
PY
git apply --check --index "$patch"
git apply --index "$patch"
cp artwork/firefox/emoji.js emoji.js
cp artwork/firefox/icon-48.png artwork/firefox/icon-128.png icons/
git add -- emoji.js icons/icon-48.png icons/icon-128.png
sha256sum -c - <<'PINS'
8c9bcba3690b4215191f7088eedc44b0f4e74e29cf5af974252198e2dd9cdd9b  manifest.json
1f64f8d8da37fd2eee8f3274a9b05cee4d3fe966454f2b918357fb708f0a5cdc  emoji.js
ffe4d4220fcfa12fdeb72498fe74966c67baf8fcb9f9b72dd9126a79f477de03  icons/icon-48.png
7a052d7b3039bbfd1774a6eaa3bab2bbb1870bea4c1a186d3e009b1f255fa1dd  icons/icon-128.png
PINS
git diff --cached --check
git diff --cached --stat
```

Сверить четыре пути и зафиксировать отдельным коммитом. До подтверждения прав хранить у трёх записей `rights=pending`, `decisionEvidence=null`. SHA этого коммита нужен для `lastChange` в следующем обновлении lock. До обновления проверка целостности ожидаемо отклонит новые байты. Не подставлять upstream commit вместо коммита целевого пути.

| Путь в XPI и source ZIP | Байт | gitBlob | Происхождение |
|---|---:|---|---|
| emoji.js | 8832 | `b34203f5849a7e6b81438f19b7dddba0dad1d737` | words.txt → build.py |
| icons/icon-48.png | 660 | `0936c552cae68f2d7ca0996dfc34e2492fd99eea` | mark.svg → build.py |
| icons/icon-128.png | 1350 | `b248ab5f08921fd04c0bffc12b6709fecc020e67` | mark.svg → build.py |

[Исходный набор](https://github.com/Qrandy1/T9/tree/2d601bcdf6a2b149ccf2d9aefff5b7b82dd326e4/research/firefox-clean-assets) сохранён без перекодирования. Для 128 px местный zlib 1.3.2 дал 1351 B с теми же пикселями. Упаковщик требует 1350 B с утверждаемым SHA выше. Строгий режим проверяет все шесть SHA и добавляет в source ZIP ровно три исходника. При замене набора пересмотреть пины, права, NOTICE и состав исходников вместе. `SOURCE_FILES` для stage, rehearsal и runtime allowlist не менялись.

## 3. Принять конкретный кандидат

- [ ] Зафиксировать утверждённые входы, lock, два текста, [README](../AMO_FIREFOX_SOURCE_BUILD.md) и четыре пересобранных bundle в Git. Сверить fingerprint с принятым stage и все различия runtime. Для stage на исходной базе дополнительно ожидаются только manifest.json, emoji.js и две PNG из раздела 2. Убедиться, что все девять data совпали с принятыми байтами. При изменениях пересмотреть затронутые решения и доказательства.
- [ ] Один итоговый проход по обязательным P0/P1 на замороженных байтах. Подтвердить редакторы, отмену и сохранность, приватность, согласие/отказ/сброс, Ghost, коррекцию, FP, Predict/KSR, latency, размер, установку и обновление на Firefox Stable и ESR. Проверить старый IDB и отсутствие возврата старых ресурсов. Пороги сохранить, RELEASE_TEST не использовать для настройки. У прежнего [DEV](../FIREFOX_V1_STAGED_RESOURCES.md) Predict 8.907 ms при лимите 5 ms. Результаты старой сборки и PASS паритета не закрывают этот пункт. Не повторять [ограниченный C2](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md) без нового риска или запроса reviewer.
- [ ] Получить строгий exit 0, записать полные lowercase commit, tree и SHA-256 manifest.json независимо от упаковочного checkout. Запросить отдельное внешнее решение владельца JSON с `schemaVersion=1`, `target=firefox`, `status=APPROVED_FOR_PACKAGING`, `commit`, `tree`, `version=1.0.0`, `manifestSha256`, непустыми строками `rightsEvidence`, `privacyAndDeclarationEvidence`, `finalCandidateEvidence`. Проверить подлинность и основания вручную. Любое изменение commit/tree требует нового разрешения.

## 4. Строгая сборка после выполнения пунктов 1–3

Linux x86-64, Git, Python 3.12, Bash, GNU sha256sum и [окружение Node/npm](../AMO_FIREFOX_SOURCE_BUILD.md). Задать `REPO` (локальный репозиторий с доступным утверждённым коммитом), `APPROVAL` (обычный внешний файл), `OUT` (новое имя в существующем внешнем каталоге) абсолютными путями без symlinks. `COMMIT`, `TREE` и `MANIFEST_SHA256` взять из проверенной записи. Все входы, включая девять файлов, должны уже быть в коммите. Не подставлять файлы из stage после checkout.

```bash
set -euo pipefail
: "${REPO:?}" "${APPROVAL:?}" "${OUT:?}" "${COMMIT:?}" "${TREE:?}" "${MANIFEST_SHA256:?}"
work=$(mktemp -d)
git clone --no-local --no-checkout "$REPO" "$work/src"
cd "$work/src"
git -c core.autocrlf=false checkout --detach "$COMMIT"
test "$(git rev-parse HEAD)" = "$COMMIT"
test "$(git rev-parse 'HEAD^{tree}')" = "$TREE"
test -z "$(git status --porcelain)"
printf '%s  manifest.json\n' "$MANIFEST_SHA256" | sha256sum -c -
node scripts/check_release_provenance.js
python3.12 -B scripts/prepare_firefox_release.py --release \
  --commit "$COMMIT" --tree "$TREE" --approval "$APPROVAL" --output "$OUT"
(cd "$OUT" && sha256sum -c SHA256SUMS)
```

При ошибке остановиться. `--inventory-only` и `--rehearsal` не дают разрешения на сборку релиза. Packager дважды выполняет чистую сборку, второй раз из упакованного source ZIP. До добавления уведомлений он сравнивает 26 файлов с коммитом.

## 5. Сверить результаты и остановиться до разрешения на подачу

| Артефакт при текущем allowlist | Проверка |
|---|---|
| `t9-1.0.0-firefox-UNSIGNED-SUBMISSION-CANDIDATE.xpi` | 28 файлов, 26 runtime + LICENSE и NOTICE |
| `t9-1.0.0-amo-source-SUBMISSION-CANDIDATE.zip` | 70 файлов, 64 SOURCE_FILES + artwork/firefox/{mark.svg, words.txt, build.py} + README.md, LICENSE и NOTICE. Четыре генерируемых корневых bundle исключены |
| `RECEIPT.json`, `SHA256SUMS`, `README.txt` | Только локальный контроль, не отправлять |

- [ ] В RECEIPT.json сверить `status=OWNER_APPROVED_RIGHTS_GATE_PASS_UNSIGNED_SUBMISSION_CANDIDATE`, checkout, target, version, manifest.manifestSha256, ownerApprovalSha256, packagingInputsSha256, toolchain, `rightsGate.strictExit=0`, `verifiedIndependentSourceRebuild=true`, `unsigned=true`, `uploaded=false`.
- [ ] Для каждого архива сверить размер (до 200000000 B по проверке упаковщика), SHA-256, точный состав и SHA каждого файла с `archives.*.entries`. Оба текста и 9 ресурсов должны совпасть с коммитом в обоих архивах. У README.md должна быть ровно одна подстановка статуса. Исключить private receipts, attribution JSONL, approvals, исследовательские материалы, закрытые тесты, профили и секреты.
- [ ] Подготовить для reviewer имена, SHA, инструкции README.md и [заметки](LISTING_RU_EN.md). Проверить доступность ID, версии и slug, категорию, лицензию, языки, контакт и URL политики. Отдельно согласовать подачу двух архивов. Подписанную установку и обновление проверить до отдельного решения о публичном выпуске.
