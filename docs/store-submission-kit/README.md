# T9 v1.0 — Store Submission Kit (RU/EN)

**Копируйте только после GO.** Подготовлено 24.12.2026 на точном `integration/dot-a2-migration-candidate@975700cb65f792a47106016727084beac2589749` (tree `c5a98ecae745879938ffa322b74d98b079353805`). Явная задача — сократить будущую подачу, не отправлять расширение сейчас. Все предложения к production остаются файлами patch; текущий runtime не менялся. Аккаунты, формы после авторизации и магазины не открывались. [C2-свидетельство `1fe6b66`](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md) принято владельцем в пределах доказательств, не превращено в абсолютную сетевую гарантию; новые сетевые замеры не выполнялись.

## Куда идти (один маршрут)

1. [RELEASE_CHECKLIST](RELEASE_CHECKLIST.md) — решение GO/STOP, короткий критический путь. Сейчас NO-GO: права/NOTICE, согласие и защита хранения, версия/декларация/permissions, данные издателя и финальная упаковка.
2. [LISTING_RU_EN](LISTING_RU_EN.md) — название, короткие и полные листинги RU/EN, single purpose, permissions justification, reviewer notes и asset checklist. Длина RU/EN Summary 87/121 символ, оба в пределах лимитов текущих публичных инструкций. Отдельные RU/EN локализованные карточки CWS зависят от `_locales`/актуальных полей, не заявлять двуязычие UI.
3. [PRIVACY_PRACTICES](PRIVACY_PRACTICES.md) — поля CWS/AMO, классификация фактической локальной обработки, remote code, Limited Use, условные ответы, источники и решения владельца. [PRIVACY_POLICY_RU_EN](PRIVACY_POLICY_RU_EN.md) — два самостоятельных черновика публичной политики. Не публиковать preamble/placeholders.
4. [MANIFEST_PATCH](MANIFEST_PATCH.md) — точный минимальный version patch на 1.0.0, отдельные неприменённые условные patches для AMO декларации, minimum Firefox и `activeTab`; не считать owner decision принятым. `git apply --check` выполнять на выбранном candidate перед применением, не применять автоматически.
5. [PACKAGING_AND_NOTICE](PACKAGING_AND_NOTICE.md) и [NOTICE_TEMPLATE](NOTICE_TEMPLATE.md) — команды чистой упаковки, source submission, Credits/NOTICE. Не загружать историческую unsigned rehearsal и не обходить проверку прав.

## Что нужно заполнить человеком

Реальный издатель/поддержка/контакт по данным, стабильный публичный HTTPS URL утверждённой Privacy Policy, точная дата вступления в силу и версия, права на все распространяемые байты и применимые notices, business/account/trader/существующий ID, подтверждения фактического согласия/хранения/декларации и реальные скриншоты финальной сборки. Не подставлять личные сведения владельца в Git. Проверить действующие поля Dashboard и объявления об изменениях правил на дату подачи. Ни одна заглушка или черновик не заменяет эти решения.

## Проверки документационного комплекта

- Точный clean candidate проверен через свежий `git ls-remote`; все четыре patch-файла отдельно прошли `git apply --check`. Disposable source-only copy: version-only patch и условная комбинация прошли build/check, 9/9 source + 17/17 dist version fields (version-only), 17/17 dist (combined) и оба 26/26 package inventory; это механическое доказательство patch, не браузерная/consent/signing проверка.
- На нетронутой базе строгий version preflight exit 1 из-за 2 меток `0.99`; inventory 12/12 PASS, строгие права exit 1 (12 ресурсов и 5 общих решений незакрыты). Команды упаковки проверены синтаксически `bash -n`; новые upload-архивы не создавались.
- Локальные ссылки и diff/whitespace проверены. Изменены только документы и инертные patch-файлы этого kit, одна фактическая строка PLAN. Ни один patch не применён к production; исходные runtime/версии/manifest/data неизменны.
