# Как завершить LICENSE и NOTICE для Firefox

**Права открыты.** Рабочие тексты для [резерва e50fa3bb](RESOURCE_CREDITS.md) находятся в [LICENSE.template](LICENSE.template) и [NOTICE.template](NOTICE.template). В [прежнем шаблоне](https://github.com/Qrandy1/T9/blob/e7726b941d6debe83c8d8f0598e2de536bb47951/docs/amo-v1-release-prep/NOTICE_TEMPLATE.md) описан другой набор файлов. Сохранять применимые оригинальные уведомления. Не переносить его список источников целиком.

## Tatoeba · атрибуция выбранных оригиналов

[Сверка куратора](https://github.com/Qrandy1/T9/blob/32f00ce273c8fee2862e0b3900f280d88903652c/docs/FIREFOX_RESERVE_ACTUAL_CREDITS.md) и [формат карты](https://github.com/Qrandy1/T9/blob/32f00ce273c8fee2862e0b3900f280d88903652c/research/clean-corpus-native/prepare_reserve_attribution.py). Снимок 19.12.2026, только оригиналы с base=0, без ID из CC0, пропусков и дублей. Выборка охватывает обе части G2, так как validation влияет на выбор результата. Числа авторов пересекаются.

| Часть CC BY 2.0 France | Строки | Разные авторы |
|---|---:|---:|
| RU train | 109756 | 391 |
| EN train | 84316 | 829 |
| RU validation | 48960 | 279 |
| EN validation | 40558 | 568 |
| Всего | 283590 | 1335 |

| Контрольный объект у куратора | SHA-256 |
|---|---|
| Снимок из шести файлов | `98ffae87a19c1a62961060a8717fd0799bd5509a2a81d91b2b9469922c9ce4b7` |
| Отобранная карта JSONL, 56204308 B | `e8382307dc986e8dc05786a553cc21bb4a8e43f944282ca2a02e7f61b4062b33` |
| Квитанция карты | `c78a048082c4d1126d51c139be9c8f892fa410ac8f6c2a7c3b41efa505978bd4` |
| Закрытый ZIP карты, 3264875 B | `8e2a7ebbaa0cdcd6278419b03f268925d0c0f6939807c3413cb521c2de827b56` |

**Решение до выпуска.** Сопоставить [условия Tatoeba](https://tatoeba.org/en/terms_of_use), [FAQ](https://en.wiki.tatoeba.org/articles/show/faq) и §4 [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/legalcode.fr). Зафиксировать, какие авторы, названия при наличии, ссылки и изменения должны быть указаны для каждого результата. Общая благодарность проекту в FAQ не снимает автоматически индивидуальную атрибуцию.

Для проверки по закрытой карте использовать формат ниже. В NOTICE может попасть только отдельно одобренная публичная форма. Не публиковать имена, ID, ссылки на конкретные строки или карту без проверки прав и приватности. Не включать JSONL, архив, исходный текст или split в Git, XPI и ZIP для AMO. Если согласованного способа выполнить требования нет, выпуск заблокирован.

```text
Tatoeba • [approved author credit] • [title if supplied]
https://tatoeba.org/en/sentences/show/[sentence_id]
CC BY 2.0 France • https://creativecommons.org/licenses/by/2.0/fr/
[applicable earlier notices and modifications] • T9 selection and normalization
```

## Доказательства и нерешённые вопросы

В [NOTICE](NOTICE.template) уже есть URLs, версии, авторские группы, изменения и хэши результатов. Зафиксировать решение и доказательство для **каждого** применения, включая права на предоставление исходного ZIP рецензентам и распространение данных в XPI.

| Ключ | Проверить перед переносом |
|---|---|
| A, B | Сохранить раздельные условия Tatoeba для [CC0 и base](https://github.com/Qrandy1/T9/blob/32f00ce273c8fee2862e0b3900f280d88903652c/docs/CLEAN_CORPUS_TATOEBA_FIRST_REAL_PILOT.md) и attributed originals. Для A использовать отобранную карту выше, исключить полный предварительный список пилота. |
| C | [Common Voice](https://github.com/Qrandy1/T9/blob/32f00ce273c8fee2862e0b3900f280d88903652c/docs/CLEAN_CORPUS_COMMON_VOICE_RU_SUPPLEMENT.md), SHA `e0869a008310c452f63fd02e4d52f8abc58df2de73e558c486719161e3ad1b87`. Заявление CC0 относится к тексту. У отдельных строк нет подтверждённых ссылок на первоисточник. Проверить сторонние права и персональные данные. |
| D | [OASST2 train-00000-of-00001-88ba0162028a73fc.parquet](https://huggingface.co/datasets/OpenAssistant/oasst2/blob/179dd21fc55192153d94adb0e0ce8f69e222bf75/data/train-00000-of-00001-88ba0162028a73fc.parquet), SHA `9638227b41b0a4fb69afa5d5c4b52e3fb6abfd56c9870d81bae32c9981e769b1`. Проверить права участников, цитаты, PII, изменения и применимость §4 Apache-2.0. Сохранить полную лицензию, применимые copyright, patent, trademark и attribution notices, текст upstream NOTICE при наличии, пометки в изменённых файлах при необходимости. Наличие отдельного NOTICE не подтверждено. |
| E | [SCOWL](../FIREFOX_EN_DICTIONARY_PILOT.md), US `4ff7e0b6d86763e1e042ffd746e94cdf4432618702deac303a1669e2a838db04`, GB-ise `82b22843c9958a1efac291e0ea7dbef22ce227dd4e5ca0fd84043cbc62e0a4f1`. Сохранить полный Copyright, включая Kevin Atkinson, Alan Beale, Benjamin Titze, J Ross Beresford и Princeton. Установить уровень генерации для UKACD (>80, требуется заметное указание), применимость AU и WordNet. Заявление об условиях COCA относится к поставщику. |
| F | [OpenCorpora](../FIREFOX_RU_DICTIONARY_PILOT.md), wheel `718bac64c73c10c16073a199402657283d9b64c04188b694f6d3e9b0d85440f4`. Проверить первичные условия, версии, авторов и цепочку AOT/Зализняк. На 25.12 у куратора первичная страница не подтвердилась. MIT кода и обёртки не определяет лицензию данных. |
| F · T9RM и VO | [Пины сборщиков](../../scripts/stage_mixed_lineage.py), pymorphy3 2.0.6, pymorphy3-dicts-ru 2.4.417150.4580142, для морфологии также DAWG2-Python 0.9.0 и setuptools 84.2.1. [RU POS](https://github.com/Qrandy1/T9/blob/12e363179192b9dedc6a466e0a6efcc785ed799d/docs/CLEAN_CORPUS_POST_G2_VO_REAL_ADMISSION_REPORT.md) data manifest `5ae8f72ce43cec5f37754b96d2a8658f8aa2cdd040f679f6fa5c1f9e30481cf6`. Проверить авторство правил T9. Не перечислять инструменты как поставляемые библиотеки без фактического включения кода. |
| Slang · условно | Только после подтверждения [фактической выборки](../FIREFOX_SLANG_RECOVERY_STAGING.md). Для English Wiktionary проверить [Copyrights](https://en.wiktionary.org/wiki/Wiktionary:Copyrights), [§7 Wikimedia](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en#7._Licensing_of_Content), импорт, исключения и параллельные условия. Членство в категории права не подтверждает. |

**ShareAlike остаётся открытым.** Раздельно установить применимые права на базы, наличие адаптации или сборника и границы лицензирования RU-словаря, T9RM, фильтрации modern и POS/VO внутри T9NG. Для Wiktionary отдельно рассмотреть отбор и нормализацию меток. Для каждого затронутого файла записать версию и совместимость условий, обязательные атрибуции и изменения, отсутствие дополнительных ограничений. Не переносить SA на весь код или веса по умолчанию. При конфликте условий получить разрешение или заменить вход и обновить зависимые результаты.

Условная строка для подтверждённого Wiktionary, пока вне NOTICE. Заполнить по принятому списку ревизий, проверить ссылки на страницу и историю, прежние изменения и исключения.

```text
English Wiktionary contributors • [page and revision URL] • [history URL]
[applicable attribution, license/version/URL and notices]
T9 selected and normalized RU/EN register labels for protection only.
[approved distribution terms for data/slang_dict.json]
```

## Оригиналы для двух корневых файлов

- В конце NOTICE.template сохранён [SCOWL Copyright из ac96a12](https://github.com/Qrandy1/T9/blob/ac96a129639d7cb55fa6a2867fda4125e407267d/docs/amo-v1-release-prep/SCOWL-Copyright.txt), SHA-256 `090575a131b4260926c7a6b30a90aca0f5db5fbb5c46778e0c5855227bf6ebc3`.
- В LICENSE.template включён французский [оригинал CC BY 2.0 FR](https://github.com/creativecommons/cc-legal-tools-data/blob/07c5be40c481b193df1211c98dc417a640a4a2e8/docs/licenses/by/2.0/fr/legalcode.fr.html) из блока plain-text-marker с восстановленной нумерацией и переносами, включая уведомление CC. SHA-256 исходного HTML `212d28dacc5fa636a4c88e2b0c79aa323620d9138a70a959840878ec37d2a561`.
- Полные CC0-1.0 и Apache-2.0 встроены в LICENSE.template. Отдельно подготовлены [CC BY-SA 3.0 Unported](conditional/CC-BY-SA-3.0.txt) и [CC BY-SA 4.0 International](conditional/CC-BY-SA-4.0.txt). Источник четырёх копий — Debian base-files 13.8+deb13u7, `/usr/share/common-licenses/`. Сверить применимые редакции по оригиналам [3.0](https://creativecommons.org/licenses/by-sa/3.0/legalcode) и [4.0](https://creativecommons.org/licenses/by-sa/4.0/legalcode). Вставить только подтверждённые тексты в LICENSE с точной областью применения.
- Для [набора 2d601bc](https://github.com/Qrandy1/T9/blob/2d601bcdf6a2b149ccf2d9aefff5b7b82dd326e4/research/firefox-clean-assets/README.md) подготовлены точные файлы и [их перенос](OWNER_CHECKLIST.md). Упаковщик проверит три результата и три исходника. Подтвердить авторов и права на графику, соответствия RU/EN и генератор. Автор коммита не устанавливает правообладателя. [Варианты лицензии](OWNER_DECISIONS.md) относятся только к подтверждённым собственным материалам.
- После одобрения перенести обе завершённые версии в корень под именами `LICENSE`, `NOTICE`. Удалить редакторские указания и заполнить все пробелы, сохранив неизменными оригинальные тексты, включая пример в приложении Apache. Дополнительные файлы из docs в архивы не попадают. [Проверка упаковки](OWNER_CHECKLIST.md).
