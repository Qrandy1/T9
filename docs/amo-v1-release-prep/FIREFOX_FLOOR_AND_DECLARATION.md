# Firefox desktop v1.0: проверенный минимум и AMO declaration

24.12.2026 • base `975700cb65f792a47106016727084beac2589749` • version-only commit `336528498386f973017d172baa3f6d555cafe9c7`. Ничего не отправлялось в AMO. Chromium отложен.

> Исторический отчёт отдельной подготовки до C1. В [интеграционной цепочке](../FIREFOX_V1_RELEASE_CHAIN.md) значения версии/ESR/ID/activeTab сохранены, а C1 технически интегрирован: новый выбор и полный сброс возвращают pending (не старый default true). Декларация по-прежнему не применена; владелец должен утвердить финальные формулировки и классификацию.

## Выбор минимальной версии

Рекомендация: **`strict_min_version: "153.9.0"`**, сохранить `ru-t9@dev.local`. Mozilla [enterprise release notes](https://firefox-admin-docs.mozilla.org/release-notes/version/firefox-162...latest/) указывают 162 как текущую ветку и 153.9.0 как текущую ESR с 8 декабря 2026 г.; ESR 140 закончила поддержку. Выбран фактически проверенный текущий patch, не весь диапазон ESR 153. [Advisory 153.9](https://www.mozilla.org/en-US/security/advisories/mfsa2026-138/) подтверждает дату и исправления безопасности. Доступность более старых версий не проверена. [Mozilla signing root certificate](https://support.mozilla.org/en-US/kb/root-certificate-expiration) требует ≥128 либо ≥115.13 ESR для действующей подписи/обновлений после 14.03.2025; это граница подписи, не доказательство совместимости T9. Начальный 113.0 не является обоснованным заявлением поддержки. Firefox Android не заявлен.

| Реальный официальный Linux x86_64 браузер | Установить 1.0.0 на чистый профиль | Старый 0.9.9: ручное слово + opt-out | Temp update того же ID/профиля до 1.0.0 + backup | Реальный quit/reinstall в том же профиле |
|---|---:|---:|---:|---:|
| Firefox 162.0.1 | PASS | PASS | PASS | PASS |
| Firefox ESR 153.9.0 | PASS | PASS | PASS | PASS |

В обеих проверках `AddonManager` и `runtime.getManifest()` показали действительный ID/версию, badge `v1.0.0`, маркер миграции UI `uiStyleVersion=2`, реальный `T9_STATS` (571836 слов, словарь готов), одно синтетическое слово сохранилось после обновления и после quit/reinstall; штатная форма и checkbox отключили запись исходных слов, подтверждённое и физически записанное `false` сохранилось. Реальный файл backup скачан локально (9337 байт каждый, `appVersion=1.0.0`). DOM form/requestSubmit/checkbox были автоматизированы программно через реальную options-страницу, не прямой инъекцией storage. На чистом профиле политика `true` подтверждена фоновым API/checkbox, сохранённый ключ отсутствует (штатный default), **это не согласие впервые установленного пользователя**.

Временные add-ons устанавливались официальным BiDi WebExtension install; проверен `temporarilyInstalled=true`. После реального quit временный add-on отсутствует и явно переустанавливается на том же disposable profile. Это не AMO-signed установка, не AMO permission-consent prompt, не store update/upgrade из опубликованного ID. [Mozilla temporary install behavior](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) отдельно описывает удаление при restart. Подписанный XPI и реальная магазинная миграция остаются отдельным gate после законной подписи/review, до публичного rollout соответствующего обновления. Уникальность ID проверит AMO, произвольно не менять ([MDN ID](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings#id)).

### Воспроизводимость

Официальные архивы `https://archive.mozilla.org/pub/firefox/releases/<release>/linux-x86_64/en-US/firefox-<release>.tar.xz` проверены по `SHA256SUMS` из соответствующего release directory:

- 162.0.1: `0bba1f8c3c0187f1a1fff7de07ff4eb25a6524eb8ed2de8d638a2eed1e310d1a`
- 153.9.0esr: `59d3245692ab4522bac50a8fe06d55e5783f95fe0bae9416bc93b113d3d8bc99`

Чистые сборки из точных base 0.9.9 и version-only 1.0.0, отдельные worktrees, `node build.js firefox`. Запуск из release-prep worktree:

```bash
node research/firefox-v1-release-prep/firefox_install_update.js \
  /path/to/975700c/dist/firefox /path/to/3365284/dist/firefox \
  /path/to/162.0.1/firefox 162.0.1 /tmp/unique-stable.json
node research/firefox-v1-release-prep/firefox_install_update.js \
  /path/to/975700c/dist/firefox /path/to/3365284/dist/firefox \
  /path/to/153.9.0esr/firefox 153.9.0 /tmp/unique-esr.json
```

[Результат stable](../../research/firefox-v1-release-prep/evidence/stable-install-update.json), [ESR](../../research/firefox-v1-release-prep/evidence/esr-install-update.json), сохранены [initial stable](../../research/firefox-v1-release-prep/evidence/stable-install-update-first.json) и [initial ESR](../../research/firefox-v1-release-prep/evidence/esr-install-update-first.json). Первые попытки завершились timeout из-за ошибочного обязательного физического ключа `storeOriginalWords=true` на clean profile; исправлен именно harness: в `loadUserData` и `T9_WORD_STORAGE_POLICY` default true при отсутствующем ключе. Противоположный явно выбранный false проверялся как физически записанный. Подтверждённое значение и UI не ослаблены, иных повторов для зелёного статуса не делалось.

Стенд копирует только version-only dist во временную папку, меняет только manifest floor; в этой матрице исходный `activeTab` оставлен, независимая проверка его минимизации выполняется отдельно. 26/26 checked files; old inventory SHA-256 `51ba3cee303b5c7677437756e398240f9357b97ca7ce352d1168dfacd229e18c`; version-only inventory `569cc233cb122d8cfd68bb3013abd09d4827563402e1e5cfda4faa84b221f54a`; tested candidate + minimum `ef3715b3eb647a06473ab3b8772889f44eb19db1db30faa1083cbc2dd932c83c`. Tested manifest SHA `fa90abb9b9456c2946643adbd49da4e3a6e81799723686749c59cef796ff5469`. До/после все входные и тестовые package bytes идентичны. Только синтетическая disposable profile и deny proxy, внешний endpoint отсутствует; не новый C2 аудит.

## AMO data_collection_permissions: условие, не принятая декларация

Актуальные первичные правила, сверено 24.12.2026:

- [AMO Add-on Policies §4, §6](https://extensionworkshop.com/documentation/publish/add-on-policies/): минимум разрешений; data transmission определяется обработкой/передачей за пределами дополнения или локального браузера. §6.3 отдельно требует безопасности и защиты от раскрытия данных веб-сайтам.
- [Firefox built-in consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/): Firefox desktop 140+, для новых extensions с 03.11.2025 обязательна достоверная декларация. Если обрабатываются передаваемые данные, используются фактические категории и требуемое согласие; ниже 140 для передачи нужен свой consent fallback. Выбранный 153.9.0 поддерживает built-in declaration.
- [MDN manifest schema](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings#data_collection_permissions): `required` принимает `none` или перечисление категорий передаваемых необходимых данных, `optional` только фактически передаваемые/необязательные категории; не декларировать несуществующую передачу. [FAQ local backup](https://extensionworkshop.com/documentation/publish/add-on-policies-faq/) отдельно отличает сознательное сохранение локального файла от загрузки его на сервер.
- [No Surprises / consent policies](https://extensionworkshop.com/documentation/publish/add-on-policies/): ясное описание поведения, scope и пользовательские решения. Не путать отсутствие своего сервера с отсутствием локальной обработки, не выдавать installed default за affirmative consent.

По фактам проверенного runtime и принятого владельцем [bounded C2 на 975700c](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md): локальная обработка текста/сайтового контекста и профиля, пять прямых fetch к собственным packaged resources, нет подтверждённого внешнего запроса T9; перед вставленной подсказкой защищённый renderer, после вставки данные становятся обычным содержимым поля сайта; сознательный local backup и clipboard отдельны. Сетевой аудит не повторяем и не трактуем PARTIAL как математическую гарантию.

**Условный вариант для нового AMO-листинга**, если владелец подтверждает классификацию именно финального runtime как не передающего данные в смысле AMO и согласует disclosure/first-run consent, ID, privacy policy и отсутствующие owner/store decisions:

```json
"data_collection_permissions": {
  "required": ["none"]
}
```

`none` здесь означает отсутствие передачи по определению AMO, а не отсутствие локального чтения или записи текста. Это предложение, не принятое решение. Не включать `optional:[]`/категории наугад. Если новая версия реально передаёт что-либо вне add-on/local browser, классифицировать фактические потоки и выполнить applicable consent before transmission; не применять `none`. **До решения patch не применять; actual manifest declaration отсутствует, upload-ready gate STOP.** [Отдельный условный patch](patches/conditional-firefox-local-only-declaration.patch) только после синхронизации verified minimum, проверить `git apply --check` на окончательных байтах и consent/AMO prompt. Публичный листинг, политика, consent и права — отдельные unresolved gates, никаких аккаунтов/подачи.
