# Firefox AMO v1.0 — единственный owner GO/STOP checklist

**STOP / not for upload.** Версия 1.0.0, текущий Firefox ESR floor 153.9.0, `ru-t9@dev.local`, activeTab и прежние grants сохранены. [Firefox release chain: реальная сборка и 12/12 native smoke](../FIREFOX_V1_RELEASE_CHAIN.md) + [историческая AMO prep](../AMO_FIREFOX_V1_RELEASE_PREP.md). Consent/приватность, настройки и редакторская часть сохранены; неподтверждённая AMO декларация не добавлена. Chromium/CWS отложены. Не повторять принятый bounded C2 аудит без нового риска.

## Решения владельца, которые ещё нужны

- [ ] Подтвердить право на код, графику, таблицы и фактически выбранные данные по доказательствам. Выбрать условия своего кода, утвердить применимые условия результатов и тексты [LICENSE](LICENSE.template), [NOTICE](NOTICE_TEMPLATE.md), [Credits](RESOURCE_CREDITS.md). При пробеле в правах нужна замена либо разрешение правообладателя.
- [ ] Утвердить издателя, оператора, публичный контакт, HTTPS URL и [политику](PRIVACY_POLICY_RU_EN.md), фактический first-run и [тексты AMO](LISTING_RU_EN.md). Сверить [декларацию Mozilla](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) с передачей данных финальной версии. [Условный patch](patches/conditional-firefox-local-only-declaration.patch) не применён. Если none не соответствует поведению, STOP и отдельный пересмотр manifest и gates.
- [ ] После технической приёмки дать отдельное разрешение на упаковку конкретного commit/tree. После проверки архивов отдельно разрешить подачу и затем публичное распространение.

## Технические условия до упаковки

1. Сверить [код и активы](COMPONENTS.md), все 12 входов и 5 решений в lock. На [e7726b9](../FIREFOX_V1_STAGED_RESOURCES.md) целостность 12/12, права открыты. Приватные замены RU/EN/T9RM не в Git, старые V2/T9NG спорны. Не отключать V2. Записать реальное основание для noticesInBothPackages в Firefox-first scope. Если оно не соответствует смыслу поля, STOP, не ставить фиктивный PASS.
2. На approved bytes проверить обязательные P0/P1, редакторы, отмену, сохранность, privacy, качество, размер и stale-cache upgrade без возврата старых данных. Прежние 12/12 smoke и 11/11 private update не заменяют финальную проверку. Predict DEV 8.907 ms >5 ms остаётся открытым. Пороги не менять, RELEASE_TEST не использовать для настройки. [Принятый bounded C2](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md) повторять только при новом риске или запросе reviewer.
3. Зафиксировать в Git согласованный manifest, данные, пересобранные четыре bundles с актуальным fingerprint, lock, LICENSE и NOTICE. Проверить strict provenance. Передать владельцу идентификаторы и SHA-256 manifest, записать approval вне Git. При любом изменении заново связать разрешение с кандидатом.

## Source review ZIP и XPI из чистого checkout

Linux x86-64, Git, Python 3.12, sha256sum, [версии Node/npm и команды пересборки](../AMO_FIREFOX_SOURCE_BUILD.md). Нужен доступ к registry.npmjs.org либо полный проверенный npm cache с dev и платформенным esbuild. Внешние входы — локальная копия репозитория с утверждённым коммитом, независимо записанные полные ID и настоящий JSON владельца. Веса, N-граммы и остальные 7 ресурсов уже должны быть в коммите. Никакой подстановки из stage. Задать REPO, COMMIT, TREE, APPROVAL и OUT абсолютными путями для файлов/каталогов и полными hash для ID. OUT — новый путь вне checkout в существующем физическом каталоге без symlinks.

```bash
set -euo pipefail
: "${REPO:?}" "${COMMIT:?}" "${TREE:?}" "${APPROVAL:?}" "${OUT:?}"
work=$(mktemp -d)
git clone --no-local --no-checkout "$REPO" "$work/src"
cd "$work/src"
git -c core.autocrlf=false checkout --detach "$COMMIT"
test "$(git rev-parse HEAD)" = "$COMMIT"
test "$(git rev-parse 'HEAD^{tree}')" = "$TREE"
test -z "$(git status --porcelain)"
sha256sum manifest.json
python3.12 -B scripts/prepare_firefox_release.py --commit "$COMMIT" --tree "$TREE" \
  --release --approval "$APPROVAL" --output "$OUT"
(cd "$OUT" && sha256sum -c SHA256SUMS)
```

Packager fails closed if strict rights, exact reviewed manifest, any committed input, complete LICENSE/NOTICE or owner record does not match. Required approval fields: schemaVersion 1, target firefox, status APPROVED_FOR_PACKAGING, exact commit/tree/version/manifestSha256, genuine `rightsEvidence`, `privacyAndDeclarationEvidence`, `finalCandidateEvidence`. Record consistency is not a signed legal decision. No `--inventory-only` substitution. `--rehearsal` remains useful for local preparation only and is clearly NO_GO_REHEARSAL_ONLY, never upload. The command performs a clean source-only Firefox build and a separate independent rebuild from the exact source ZIP; archived output must match every runtime byte. See [source instructions](../AMO_FIREFOX_SOURCE_BUILD.md) and [AMO source requirements](https://extensionworkshop.com/documentation/publish/source-code-submission/). Source contains no research files, raw corpora/training data, closed tests, profiles or credentials. Signed AMO upload/publication not part of this engineering task.

**Deferred v1.1:** Chromium/CWS, broader optional network diagnostics, optional locales/editor enhancements; do not defer any mandatory safety, rights or store disclosure criterion for the features actually shipped.

## Контроль перед подачей

- [ ] В RECEIPT.json сверить commit/tree, manifestSha256, ownerApprovalSha256, strictExit 0, verifiedIndependentSourceRebuild true, SHA каждого member и обоих архивов. Проверить одинаковые LICENSE/NOTICE в обоих. SHA256SUMS проверяет архивы, не удостоверяет одобрение.
- [ ] Для AMO выделить только t9-1.0.0-firefox-UNSIGNED-SUBMISSION-CANDIDATE.xpi и t9-1.0.0-amo-source-SUBMISSION-CANDIDATE.zip. Не прикладывать весь OUT, approval или .git. Передать reviewer инструкции README.md из ZIP и реальные SHA. Проверить slug, ID, доступность версии, язык, категорию, разрешения, ссылку политики и контакт в форме.
- [ ] После отдельного разрешения на подачу и получения подписи проверить подписанную установку и обновление на поддерживаемых версиях перед rollout.
