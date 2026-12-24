# Firefox v1.0 — интеграционная цепочка

**24.12.2026 · NO-GO для AMO; собранный unsigned rehearsal.** Первый публичный релиз исключительно Firefox Desktop/AMO. База `integration/dot-firefox-v1-candidate@f712cc4dcf97335fcec8f6315eff2ff82c283a50`, перенесённая подготовка `feature/dot-firefox-v1-release-prep@566048a61c3e9efdd7b83d7b92a65982d105d0e3`. Не merge чужих веток; work/main, права, модели, словари, движок, закрытый RELEASE_TEST, пороги и зависимости не менялись.

## Что объединено

- Версия 1.0.0 во всех девяти source полях, включая оба source-манифеста, package/lock, badges и backup appVersion; `strict_min_version: "153.9.0"`, Gecko ID `ru-t9@dev.local`, permissions `storage, activeTab` и прежние host grants сохранены. Manifest declaration пока отсутствует: условный patch `required:["none"]` остаётся неприменённым до подтверждения владельца.
- Точная база уже включала C1 first-run, A2/A3, Astra migration и принятые редакторские исправления. В исходниках runtime поменялся только литерал backup appVersion; HTML — только badges; generated `options.js` пересобран, остальные generated bundles идентичны базе. `src/background/05b_disclosure.js`, `src/options/01b_disclosure.js` и build.js сохранены байт-в-байт. Никакого отката consent, настроек, редактора или приватности.
- Из прежней AMO-подготовки перенесены packager, тесты, инструкции, исторический отчёт и доказательства. Два новых модуля disclosure внесены в **точный** source allowlist `scripts/prepare_release_rehearsal.py`; никаких wildcard/relaxations. Source ZIP теперь содержит оба читаемых модуля; генерируемые root bundles исключены из source, воспроизведены из него; Firefox runtime 26 файлов.
- Отдельная test-only поправка: прежняя проверка `test_v10_ios_engine.js` жёстко ожидала 113.0; теперь она так же жёстко проверяет утверждённые 153.9.0, прочие assertions, метрики, память/пороги и known-failures не менялись. Исторический 0.9.9 migration harness остаётся историческим; реальный 0.9.9→1.0.0 проверяется новой узкой пробой.

## Новые проверки

| Проверка | Результат |
|---|---|
| `npm ci --no-audit --no-fund`, `node build.js firefox`, `node build.js check` | PASS, сборка из отдельной чистой sparse-копии, 4 bundle sync, 10 JS/CSP/VM; source9/9 versions. Node24.24.0, npm11.21.3, esbuild0.25.12. |
| `node scripts/check_release_package.js --target firefox` | PASS 26/26, 14 788 845 байт, inventory SHA `700cd8fc1c1753b61a66a5ddd50420d446caeacb369996c740e78d3821491c77`; Manifest SHA256 `bc7796874706dfb433eea21155d7d56a9a7e23306199bbcb2a1b50d0eab4e55c`. |
| Node regression | 42/43 выбранных suites на первом запуске (3 зарегистрированных known failures); один старый exact floor assertion FAIL (113.0 vs153.9.0); после его точечной поправки повтор только упавшего suite exit0. Итого 43/43 выбранных suites, не полный 46/46. [Сводка](../research/firefox-v1-release-chain/evidence/node-summary.txt). |
| Python packaging | Новый packager 16/16, существующий generic rehearsal 18/18 synthetic unit tests, exit0. Generic тесты проверили синтетические исходные 64 entries и два allowlisted payload, не отдельную реальную Chromium-приёмку. |
| Strict rights / release output | Реальный `--release` exit1, path отсутствует, checked12, integrity PASS; 12 resource records и пять decisions открыты. [Refusal](../research/firefox-v1-release-chain/evidence/strict-refusal.json). Никаких изменений lock/checker. |
| Actual rehearsal | `--rehearsal` PASS, clean `npm ci` из allowlist source и независимая распаковка exact source ZIP с новой clean пересборкой. XPI26/26, source ZIP65/65; все члены и SHA-256 verified. [Receipt](../research/firefox-v1-release-chain/evidence/rehearsal-receipt.json), [SHA256](../research/firefox-v1-release-chain/evidence/archive-sha256.txt). |

Три ранее существующих Node suites не запускались: `test_stage16_7_metrics_and_protocol.js` запускает cross-split audit с RELEASE_TEST; `test_relevance_and_perf.js` читает validation (`scripts/holdout/`); `test_autocorrect_safety_i.js` импортирует исследовательский benchmark harness. Они исключены из списка только для этого прогона, не удалены и не ослаблены. Среда отклонила материализацию validation/benchmark input; не обходилось. Закрытые наборы не читались и не включались в source/package. Исторический полный C1 Node46/46 и другие проверки остаются в [C1 report](STAGE18_5_C1_FIRST_RUN_CONSENT_REPORT.md); не выдаются за новую независимую проверку.

Архивы не добавлены в git и не отправлялись в магазин:

| Local artifact (только rehearsal) | Size | SHA-256 |
|---|---:|---|
| `t9-1.0.0-firefox-UNSIGNED-NO_GO_REHEARSAL_ONLY.xpi` | 14 791 623 | `acf6f263a950e68f4c7987348b5c0918fe97c0163085835be1a5ab50261ca560` |
| `t9-1.0.0-amo-source-NO_GO_REHEARSAL_ONLY.zip` | 14 948 663 | `8e25cc40245cb64c602d586fa9682e66dc2eee5fdb66660c0f9a640351d4a2c5` |

Привязка: фактический локальный packaging commit `890536f00c56d31750eea18056355b0efb2a267a`, tree `25ef6b5920bfb85564b2997a690bb88e4671091a`; в GitHub через авторизованный connector опубликован эквивалентный commit с **тем же точным tree** `ade1767ed13d6d7587d78764cf7f3454ff6f6edf`. Локальный push transport не имел credentials, connector создаёт commit с независимым author/timestamp; исходный receipt не переписывался. Версия/runtime tree от local `9bd37c7c4764ed9ec970d51f5a2ae10bdd4dcddd` эквивалентен GitHub `4944df100a03bcc37b30508e8b31bea7b3696dcf` (tree `73297b3c3bde8758a41744ce6128c78e3335b637`). Последующие изменения только тесты/документация/сводки, не входы архива.

## Реальный узкий Firefox smoke — 12/12 PASS

Официальный Firefox 162.0.1 Linux x86_64, архив SHA256 `0bba1f8c3c0187f1a1fff7de07ff4eb25a6524eb8ed2de8d638a2eed1e310d1a`; два чистых временных профиля, loopback синтетические страницы. [Harness](../research/firefox-v1-release-chain/firefox_release_smoke.js), [результат](../research/firefox-v1-release-chain/evidence/firefox_release_smoke.json), [первичные попытки и причина](../research/firefox-v1-release-chain/evidence/prior_attempts_summary.json). Native keyboard/pointer на странице сайта, реальные DOM clicks options/disclosure с readback из extension API (Firefox BiDi не поддерживает activation privileged extension tabs). Не было instrumentation runtime или прямой записи выбора в storage. Все 26 хэшей кандидата в smoke **точно совпали** с XPI receipt; старые 26 и новые 26 не изменились после сценариев.

- Fresh install 1.0.0: pending → обычный ввод неизменен; явный «не сейчас» оставил ввод неизменным; basic consent active, auto word storage false. Прогретый реальный T9_STATS (RU451518 EN120318).
- Отдельное защищённое поле `spellcheck=false` не обрабатывалось. В обычном поле видимый защищённый Ghost `программу` принят native Tab: `программу `, cursor10; native mid-sentence `это првиет ` → `это привет `, cursor11.
- Реальный отдельный профиль 0.9.9 exact f712cc4: personal consent и ручное синтетическое слово; temporary same-ID update на 1.0.0 с сохранением того же решения и слова. Реальный full reset вернул pending, store false, пустые dictionary/history; ввод остался неизменным до повторного выбора.

Первые узкие попытки не объявлены PASS: BiDi отвергал activation privileged tab, а фикстура обычного поля ошибочно содержала `spellcheck=false`, что является явным sensitive exclusion согласно `src/content/02_dom_and_tokens.js:116`. После конкретной диагностики единственное разделение исправило фикстуру, а отдельный protected-field negative подтверждён. Итоговый обычный положительный тест различает реальное suppression до выбора и после выбора реальную работу. Без широкого C2/Chromium, без обещания поведения на всех сайтах/полях или на всех ESR. Временное API install/update не является signed AMO install/update.

Воспроизведение (использовать только exact 26 runtime files base/candidate, disposable профили создаёт стенд):

```bash
node research/firefox-v1-release-chain/firefox_release_smoke.js OLD_0_9_9_DIST NEW_1_0_0_DIST FIREFOX_162_0_1_BIN /absolute/path/smoke.json
```

## Исследовательские факты, не подстановка ресурсов

- [SCOWL EN @ d7e44b2](https://github.com/Qrandy1/T9/blob/d7e44b2f59be3a01ac082df8fcea037cbdc2ed1e/docs/FIREFOX_EN_DICTIONARY_PILOT.md): пробный SCOWL+FrequencyWords — 85 077 слов, 445 738 B, 112/112 +121/121, FP=0. Публикация FrequencyWords заявляет CC BY-SA4.0, но права на upstream OpenSubtitles необходимо установить отдельно; результаты не разрешение на распространение частот. Изолированная SCOWL+малые чистые counts дала 104/112 +106/121. Ничего не копировали в data, не снимали требования качества.
- [Savant fallback @ 2f4415b](https://github.com/Qrandy1/T9/blob/2f4415b819c21b77aa77b5f4662bf0a49e935505/research/savant-firefox-neural-fallback/REPORT.md) (DEV, базовый 975700c): без V2 Predict Overall 81,4→42,8% (−38,6 pp), Mirror 87,8→45,3%, Ghost Compose 48/215→0/215; autocorrect не менялся в измеренной ablation. Это не готовая замена и не новое измерение этой ветки. **V2 оставлен включённым**, текущие ресурсы не подменены. Права на веса и N-граммы/P0-04 остаются открытыми.
- При будущей замене ресурсов не запустить старые запрещённые байты из профиля: текущий loader проверяет IDB `NEURAL_LM_CACHE_KEY='neural-lm:v200-1'`, `NGRAMS_CACHE_KEY='ngrams:v200-1'` перед package fetch. Финальная интеграция должна привязать инвалидирование всех затронутых model/dictionary/index caches к новым утверждённым bytes/revision, проверить stale-cache update на реальном профиле и доказать, что не изменяется обучение/пользовательский словарь. Здесь cache keys, model/data не менялись.

## Следующее действие (единая точка)

[OWNER_CHECKLIST](amo-v1-release-prep/OWNER_CHECKLIST.md): права + actual lineage, завершить обязательную production safety/quality на финальном кандидате, подтвердить AMO declaration и RU/EN policy/disclosure/контакт владельца, затем запустить строгий packager с точным чистым commit/tree + отдельной настоящей записью owner approval. Никакого преждевременного `GO`; `--release` нельзя заменить `--inventory-only`. C2 accepted bounded result [1fe6b66](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md) не повторялся, Chromium/CWS не воротá первого релиза. E4 не объединён до исправления его privacy-регрессии; не добавлять незавершённое, не снижать обязательные P0/P1 критерии. Реальная AMO подпись/публикация не выполнена.
