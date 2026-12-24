# Упаковка v1.0 / AMO source submission

**Подготовительная инструкция, NO-GO на 975700c.** Ничего не загружать в магазины. SHA `975700cb65f792a47106016727084beac2589749`; проверка 24.12.2026: `node scripts/check_release_preflight.js` exit 1 (оба UI badge `0.99`), `node scripts/check_release_provenance.js` integrity 12/12, exit 1 по 12 незакрытым ресурсам + 5 общим решениям. Сборку/сетевые прогоны не повторяли: точный кандидат уже имеет [отчёт C2](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md#1-exact-transfer-and-invariants) с двумя 26/26 inventory. Это не готовые архивы v1.0.

## 1. До упаковки: три коротких изменения в будущем release commit

- Применить отдельно одобренный version/manifest patch; сохранить Gecko ID, проверить актуальные декларации и UI/backup appVersion. Не менять schemaVersion профиля ради версии продукта. Закоммитить сгенерированные bundle-файлы после сборки.
- Закрыть права на фактические ресурсные байты, модель, код и ассеты; обновить `docs/RELEASE_PROVENANCE_LOCK.json` только с проверенными SHA/evidence. Финализировать реальные `LICENSE`, `NOTICE` и необходимые per-component license texts по допустимым scope; использовать [шаблон](NOTICE_TEMPLATE.md), **не помещать DRAFT** в архив.
- Не ослабляя gate, расширить **точными именами** финальных notice-файлов `build.js` (`RUNTIME_FILES` / при необходимости явный набор license-файлов), `scripts/check_release_package.js` (`RUNTIME_FILES`, допустимые директории, независимый exact tree), `scripts/prepare_release_rehearsal.py` (`RUNTIME`, `SOURCE`; `verify_release_rehearsal.py` импортирует их) и соответствующие тесты. Обновить `docs/AMO_SOURCE_BUILD.md` на фактическую финальную ревизию/среду, убрать статус “rehearsal only” из *окончательной* инструкции. Сейчас notice отсутствуют во всех этих allowlist; добавление только `LICENSE` в корень не доставляет его в пакеты. Не добавлять wildcard и не ослаблять проверку лишних файлов.

## 2. Воспроизводимая команда: запускать только после закрытия GO-ворот

На чистом checkout **одобренного** будущего release commit (не 975700c и не ветка этого kit). Проверенная ранее среда: Debian 13 x86_64, Node 24.24.0, npm 11.21.3, esbuild 0.25.12 из lock, Python 3.12.16; использовать эти версии или зафиксировать реально проверенную другую среду и соответствующий README. Установки Node: [официальный источник](https://nodejs.org/en/download). До запуска определить `RELEASE_SHA` как полный SHA согласованной ревизии и `APPROVED_FF_MANIFEST_SHA256`/`APPROVED_CWS_MANIFEST_SHA256` как точные хэши манифестов из одобренного решения по разрешениям/декларациям (не генерировать автоматически вместо решения). Ни один gate пропускать нельзя.

```bash
set -euo pipefail
: "${RELEASE_SHA:?полный SHA утверждённого release commit}"
: "${APPROVED_FF_MANIFEST_SHA256:?SHA256 одобренного Firefox manifest}"
: "${APPROVED_CWS_MANIFEST_SHA256:?SHA256 одобренного Chromium manifest}"
printf '%s  manifest.json\n%s  manifest.chrome.json\n' "$APPROVED_FF_MANIFEST_SHA256" "$APPROVED_CWS_MANIFEST_SHA256" | sha256sum -c -
test "$(git rev-parse HEAD^{commit})" = "$RELEASE_SHA"
test -z "$(git status --porcelain --untracked-files=normal)"
node scripts/check_release_preflight.js
node -e 'const ff=require("./manifest.json"),ch=require("./manifest.chrome.json"),d=ff.browser_specific_settings?.gecko?.data_collection_permissions; if(require("./package.json").version!=="1.0.0"||ff.manifest_version!==3||ch.manifest_version!==3||!ff.browser_specific_settings?.gecko?.id||!d||typeof d!=="object"||Array.isArray(d))process.exit(1)'
# Presence/approved hash is not taxonomy or consent validation; do official lint separately.
node scripts/check_release_provenance.js   # STRICT, НЕ --inventory-only
# Дополнительно необходимы одобренные декларации, consent/security и GO checklist;
# одни лишь успешные команды разрешения не устанавливают.
test -s LICENSE && test -s NOTICE || exit 1
npm ci --no-audit --no-fund
node build.js all
node build.js check
node scripts/check_release_preflight.js --dist
node scripts/check_release_package.js
for target in firefox chrome; do
  cmp LICENSE "dist/$target/LICENSE"
  cmp NOTICE "dist/$target/NOTICE"
  node scripts/check_release_provenance.js --root "dist/$target"
done
test -z "$(git status --porcelain --untracked-files=normal)"
TREE=$(git rev-parse HEAD^{tree})
STAGE=$(mktemp -d /tmp/t9-v1-approved.XXXXXXXX)
# Existing deterministic archive writer; intermediate evidence, never automatic approval.
python3 scripts/prepare_release_rehearsal.py --rehearsal --require-git --output "$STAGE/a"
python3 scripts/prepare_release_rehearsal.py --rehearsal --require-git --output "$STAGE/b"
for f in t9-1.0.0-firefox-UNSIGNED-REHEARSAL.xpi t9-1.0.0-chrome-UNSIGNED-REHEARSAL.zip \
         t9-1.0.0-amo-source-REHEARSAL.zip REHEARSAL.json SHA256SUMS; do
  cmp "$STAGE/a/$f" "$STAGE/b/$f"
done
(cd "$STAGE/a" && sha256sum -c SHA256SUMS)
mkdir "$STAGE/rebuild"
unzip -q "$STAGE/a/t9-1.0.0-amo-source-REHEARSAL.zip" -d "$STAGE/rebuild"
(cd "$STAGE/rebuild" && npm ci --no-audit --no-fund && \
 node build.js all && node build.js check && node scripts/check_release_package.js)
python3 scripts/verify_release_rehearsal.py --archives "$STAGE/a" \
  --rebuilt "$STAGE/rebuild" --expected-commit "$RELEASE_SHA" --expected-tree "$TREE"
printf 'Verified intermediate bytes: %s\ncommit=%s tree=%s\n' "$STAGE/a" "$RELEASE_SHA" "$TREE"
```

Сохранить `REHEARSAL.json`, `SHA256SUMS`, команды/tool versions и финальную отдельную owner GO-запись с точным `commit/tree`, хэшами артефактов, scope прав/деклараций и подтверждёнными checklist-воротами. `REHEARSAL.json` всегда имеет `NO_GO_REHEARSAL_ONLY` — это квитанция технической сверки, не разрешение на отправку. **Текущая 0.9.9 репетиция не превращается в релиз переименованием.** Только после успешного *нового* прохода с финальными notice, README, правами, версиями и GO владельца создать локальные upload-копии, сохранив ту же терминальную сессию с `$STAGE`:

```bash
set -euo pipefail
: "${STAGE:?verified staging directory from the previous command}"
(cd "$STAGE/a" && sha256sum -c SHA256SUMS)
mkdir "$STAGE/submission"
cp "$STAGE/a/t9-1.0.0-chrome-UNSIGNED-REHEARSAL.zip" "$STAGE/submission/t9-1.0.0-cws.zip"
cp "$STAGE/a/t9-1.0.0-firefox-UNSIGNED-REHEARSAL.xpi" "$STAGE/submission/t9-1.0.0-amo-UNSIGNED.xpi"
cp "$STAGE/a/t9-1.0.0-amo-source-REHEARSAL.zip" "$STAGE/submission/t9-1.0.0-amo-source.zip"
cmp "$STAGE/a/t9-1.0.0-chrome-UNSIGNED-REHEARSAL.zip" "$STAGE/submission/t9-1.0.0-cws.zip"
cmp "$STAGE/a/t9-1.0.0-firefox-UNSIGNED-REHEARSAL.xpi" "$STAGE/submission/t9-1.0.0-amo-UNSIGNED.xpi"
cmp "$STAGE/a/t9-1.0.0-amo-source-REHEARSAL.zip" "$STAGE/submission/t9-1.0.0-amo-source.zip"
(cd "$STAGE/submission" && sha256sum t9-1.0.0-*)
```

Отдельно зафиксировать final names и SHA в owner GO-записи. Это только локальная упаковка; не подписывает XPI, не использует API и не публикует. Если формат/allowlist/ресурсы изменены после заморозки, заново собрать и сравнить точный новый commit; сетевую проверку повторять при новом риске, не из-за переименования.

## 3. Какие файлы предназначены для каких будущих шагов

| Файл | Назначение, после GO |
|---|---|
| `t9-1.0.0-cws.zip` | CWS, полный Chromium payload; `manifest.json` **в корне**. |
| `t9-1.0.0-amo-UNSIGNED.xpi` | AMO, полный Firefox payload; unsigned локальный XPI. Подписание выполняет Mozilla в её процессе, не этот скрипт. |
| `t9-1.0.0-amo-source.zip` | Отдельный source upload к тому же version в AMO. Readable modules `src/`, обе variant manifests, exact approved frozen runtime data/assets, `build.js`, package.json/lock, checker, README и утверждённые notices; четыре generated root bundles воспроизводятся. |
| `REHEARSAL.json`, SHA256SUMS, owner GO, отчёты | Локальные доказательства, не содержимое extension/source ZIP; если reviewer запросит отдельное пояснение, передавать только согласованное. |

Текущая explicit source allowlist — 62 файла до notices, runtime — по 26. После добавления notices ожидаемые новые количества фиксируются в новой квитанции, не подгоняются к 26/62. В archive не входят `.git`, `node_modules`, `dist` (source ZIP), `research/`, RELEASE_TEST, training code/corpora/cache/checkpoints, личные данные, предыдущие архивы, credentials или ключи. Без собственных approved resources текущая сборка использует frozen бинарники как входы; одинаковые байты не доказывают историю обучения/права. Не передавать неразрешённые исследовательские входы даже ревьюеру; если магазин запросит обязательные дополнительные сведения, остановить подачу до их согласованной подготовки.

### README для AMO

Использовать существующий `docs/AMO_SOURCE_BUILD.md` как основу, заменить status/header и environment на финальные факты; включить exact install instructions/versions, `npm ci`, `node build.js all`, `node build.js check`, `node scripts/check_release_package.js`, expected output `dist/firefox/`, данные frozen inputs и точные hashes/expected bytes; никаких аккаунтов или облачной обработки. Подтвердить все лицензии/атрибуции и отсутствие unlisted build dependencies; reviewer сравнивает извлечённые файлы, не только checksum ZIP. Текущая среда отличается от указанного AMO default Ubuntu 24.04.4 ARM64 Node 24.14.0/npm 11.9.0; эту разницу **явно указать**, а не подразумевать одинаковый cross-platform output.

Официальные источники, проверено 24.12.2026: [CWS prepare](https://developer.chrome.com/docs/webstore/prepare), [CWS publish](https://developer.chrome.com/docs/webstore/publish) (ZIP ≤2 GB), [AMO source submission](https://extensionworkshop.com/documentation/publish/source-code-submission/) (отдельный source archive к каждой версии, ≤200 MB, readable source/build tools+lockfile), [AMO third-party usage](https://extensionworkshop.com/documentation/publish/third-party-library-usage/), [AMO package](https://extensionworkshop.com/documentation/publish/package-your-extension/), [Mozilla signing](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/). Порядок действий для владельца только после GO, никаких API-команд публикации в kit.
