# Firefox Desktop 1.0.0 · финальная упаковка резерва G2

**STOP / NO-GO.** [Сводка по e50fa3bb](RESOURCE_CREDITS.md) фиксирует 1M RU + 1M EN. Семь файлов проверены на preflight, для Neural V2 есть отдельный независимый PASS исправленного экспорта. Ждём slang и stage девяти замен. Права, качество полной сборки, AMO declaration и одобрение владельца открыты.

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
- [ ] Зафиксировать утверждённые входы, manifest, lock, два текста, [README](../AMO_FIREFOX_SOURCE_BUILD.md) и четыре пересобранных bundle в Git. Сверить fingerprint с принятым stage, все различия runtime и итоговую инвентаризацию. При изменениях пересмотреть затронутые решения и доказательства.

## 3. Принять конкретный кандидат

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
| `t9-1.0.0-amo-source-SUBMISSION-CANDIDATE.zip` | 67 файлов, 64 SOURCE_FILES + README.md, LICENSE и NOTICE. Четыре генерируемых корневых bundle исключены |
| `RECEIPT.json`, `SHA256SUMS`, `README.txt` | Только локальный контроль, не отправлять |

- [ ] В RECEIPT.json сверить `status=OWNER_APPROVED_RIGHTS_GATE_PASS_UNSIGNED_SUBMISSION_CANDIDATE`, checkout, target, version, manifest.manifestSha256, ownerApprovalSha256, packagingInputsSha256, toolchain, `rightsGate.strictExit=0`, `verifiedIndependentSourceRebuild=true`, `unsigned=true`, `uploaded=false`.
- [ ] Для каждого архива сверить размер (до 200000000 B по проверке упаковщика), SHA-256, точный состав и SHA каждого файла с `archives.*.entries`. Оба текста и 9 ресурсов должны совпасть с коммитом в обоих архивах. У README.md должна быть ровно одна подстановка статуса. Исключить private receipts, attribution JSONL, approvals, исследовательские материалы, закрытые тесты, профили и секреты.
- [ ] Подготовить для reviewer имена, SHA, инструкции README.md и [заметки](LISTING_RU_EN.md). Проверить доступность ID, версии и slug, категорию, лицензию, языки, контакт и URL политики. Отдельно согласовать подачу двух архивов. Подписанную установку и обновление проверить до отдельного решения о публичном выпуске.
