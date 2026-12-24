# T9 — G0: узкий первый допуск чистого RU/EN корпуса (proposal, not operational)

Дата: 24.12.2026 UTC. База: cc21dd431710d88f7ee03a94b672faf157e0eddc (изолированный G1–G3 pilot). Дополняет [CLEAN_CORPUS_ROADMAP](CLEAN_CORPUS_ROADMAP.md), [CLEAN_CORPUS_PILOT_REPORT](CLEAN_CORPUS_PILOT_REPORT.md), новую [историю ресурсов](https://github.com/Qrandy1/T9/blob/74bc999be8bcfeccc2e97c608cc2a54c067858c1/docs/T9_HISTORICAL_PROVENANCE_EVIDENCE.md) и [pre-Colab addendum](https://github.com/Qrandy1/T9/blob/e69dff573b148ffe4155bd540974d3dd35202fd8/docs/T9_LOCAL_TRAINING_PRE_COLAB_ADDENDUM.md).

**Решение на этом шаге: PROPOSED — не operational allowlist.** Проверены только первичные условия и файловые каталоги; ни одного исходного файла корпуса не получено, raw bytes/hashes, количество принятых записей и фактическое обучение неизвестны. Владелец одобряет конкретный scope и ограниченный эксперимент; CC0 не отменяет проверку чужих прав и персональных данных. Не записывать фиктивный approved real-data receipt, не закрывать P0-04.

## 1. Почему первый источник теперь конкретный

Ранее исследование охватывало список кандидатов. После локального расследования есть свидетельство E14 фактического вклада 9 HF шардов в shipped T9NG, включая Gazeta и DialogSum; V2 cache lineage по-прежнему неизвестна. Пересборка новых N-грамм эффективнее попыток угадывать старые источники. Архитектуру и текущие бинарники сохранять в замороженном эталоне.

Рекомендую **Tatoeba, только отдельно публикуемые CC0 originals RU/EN**. Обычный экспорт содержит CC BY 2.0 FR и не допущен к этому эксперименту. [Условия платформы, §6](https://tatoeba.org/en/terms_of_use), [официальная инструкция CC0](https://en.wiki.tatoeba.org/articles/show/cc0-contributions), [страница форматов](https://tatoeba.org/en/downloads), [CC0 1.0 legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en), проверены 24.12.2026. По документации CC0 относится к самостоятельно составленным исходным предложениям; отдельно существуют лицензии переводов/аудио. CC0 охватывает copyright/related rights в пределах прав сделавшего заявление, включая возможность коммерческого использования в соответствующем объёме. Это существенно проще для проектного пилота, чем NC/ND или неочищенный агрегат, но не гарантирует законность каждой строки и не разрешает сбор PII.

## 2. Exact candidate members (метаданные, не скачанные файлы)

Официальные per-language каталоги [RU](https://downloads.tatoeba.org/exports/per_language/rus/) и [EN](https://downloads.tatoeba.org/exports/per_language/eng/) показали следующий еженедельный snapshot (время в отображении каталога). Не использовать плавающие URLs как immutable revision. Адреса ниже служат **рецептом кандидата**, а не выполненной загрузкой.

| Member / folder | Last modified (index) | Compressed bytes | Назначение |
|---|---|---:|---|
| rus/rus_sentences_CC0.tsv.bz2 | 19-Dec-2026 06:35 | 518547 | Текст только CC0 RU |
| eng/eng_sentences_CC0.tsv.bz2 | 19-Dec-2026 06:35 | 1288887 | Текст только CC0 EN |
| rus/rus_sentences_base.tsv.bz2 | 19-Dec-2026 06:53 | 6823416 | ID и признак source/original |
| eng/eng_sentences_base.tsv.bz2 | 19-Dec-2026 06:53 | 6813047 | ID и признак source/original |

Общий объём **15 443 897 B (~15,44 MB)**, из них только два CC0 text files 1 807 434 B. Это метаданные compressed transfer, не число accepted tokens или документов. Важное уточнение по сравнению с roadmap: не нужны all-language 7 966 099 B CC0 и 64 268 106 B base archives. Для обычных language dumps, подробных авторских профилей, аудио, комментариев, списков/юзернеймов/translation links допуск не запрашивается. Не скачивать их.

После отдельного одобрения и готовности adapter:
1. Получить только четыре названных members через официальные URLs из индексных каталогов в приватный quarantine вне Git checkout, ограниченные time/bytes, no redirect to unrelated/mirror source. Повторно проверить дату, точный размер и поколение до/после получения. Если недельный snapshot сменился или bytes/metadata не согласуются, не подменять за спиной владельца: зафиксировать новую версию, перепроверить scope/согласованность, затем новый receipt. Записать UTC, URL, Last-Modified/ETag при наличии, compressed/decompressed SHA-256, bytes, копию applicable evidence/версию страницы; эти значения сейчас неизвестны. Не использовать current dump как доказательство historical bytes.
2. Verify формат по документации и actual member schema; для CC0 опубликованы ID, язык, текст, дата модификации, для base — ID/признак. Строгий UTF-8/TSV, canonical IDs, лимиты декомпрессии, запрет дублированных/противоречивых IDs; неоднозначный ряд не исправлять догадкой. Проверять ISO 639-3 rus/eng согласно соответствующей выгрузке.
3. Допуск text row только при членстве в CC0 snapshot нужного языка и однозначном matched ID в соответствующем base того же поколения, base ровно 0. Unknown/missing/translated/conflicting/duplicate (или unmatched) — отказ для строки, при структурной ошибке snapshot — fail-closed. Не использовать отсечённые строки для vocabulary, частот, N-грамм, train/validation или warm cache. Base — служебные признаки, не текстовый корпус.
4. Ограниченная локальная санитарная проверка: исключить явно чужие цитаты, сомнительные вставки, PII/идентификаторы, потенциально личную переписку и неподдерживаемые языки; не сохранять rejected text в логах. Не утверждать, что CC0 или regex доказывают отсутствие всех персональных данных. Минимальный private receipt: source/member/hash, ID и дата только принятых rows, aggregate rejection reasons, code/config, split/family and output hashes. Не публиковать raw корпус, rejected text, ID-level private working logs или private paths. Проектная атрибуция Tatoeba/CC0/version в Credits добровольно независимо от того, требует ли CC0 attribution.
5. Не запускать старый скачивающий train.py/build_ngrams.py в режиме, который падает обратно на исторический каталог. Existing G1–G3 pilot намеренно принимает только synthetic; новый отдельный реальный adapter требуется от исполнителя. Никаких synthetic labels на настоящих данных.

## 3. Draft decision scopes (не фиктивное одобрение)

| Scope | Рекомендация для owner decision |
|---|---|
| text_use / dataset_assembly / cache_storage | Только 4-member acquisition, matched CC0 originals, локальный immutable quarantine/sanitized working cache, restricted usage. Условно допустимо после подтверждения actual snapshot, прав и фильтра. |
| dictionary_derivation / ngram_derivation | Локальный изолированный пилот train-only на принятых строках. Частоты/словоформы и T9NG v2 не заменяют production. |
| morphology_derivation | Не допущено этим решением: внешний POS/morph dependency отдельно. |
| model_training | Не запускать на этом этапе. G4 требует свежей native M2 + actual accepted lineage; оценить объём/качество и согласовать отдельно. |
| dictionary_distribution / ngram_distribution / morphology_distribution / weights_distribution / dataset_distribution | Открыто для финального рассмотрения; никаких raw/derived publication сейчас. CC0 scope — сильный аргумент, но new artifact receipt, rights, quality, privacy, other dependencies и owner approval самостоятельны. |

Правовое основание предлагаемого ограниченного эксперимента — опубликованная CC0 dedication/условия в отношении принятых оригинальных предложений, не универсальная лицензия на Tatoeba. Не выдавать внутреннее решение за правовой совет или юридическую гарантию.

## 4. Первый benchmark и дальнейшее масштабирование

Порядок после запуска готового real adapter:
- Q0: inventory и агрегаты до/после filter, accepted RU/EN rows/tokens отдельно, unique forms, dedup/families, короткие строки, median tokens, rejects. Эти числа неизвестны сейчас. Не ставить quota на raw compressed bytes и не разбивать фразы искусственно.
- Q1: небольшой CPU pilot, целевой верхний предел 0,25M train lexical tokens на язык; только в рамках фактической доступности. Val отделяется до статистик, same-source/version/duplicate families не пересекаются; при недостаточности зафиксировать shortfall, не набирать копиями. Не считать изолированные короткие предложения длинными диалогами.
- Q2: произвести isolated frequency/NG quality diagnostic; проверить wire-format, raw vs smoothed production weights, VO/morph prerequisites. В неизменяемом DEV-наборе проверить coverage/rank/качество как диагностический эксперимент. Старые показатели 112/112+121/121, punctuation 167/0/109, существующие DEV Predict/KSR, byte/heap/latency budgets сохраняются; вырожденный маленький pilot не обязан сразу достигнуть release quality, но не может быть принят как замена при ухудшении. Не читать или настраиваться по RELEASE_TEST.
- Q3: только после Q0/Q1/Q2 и review: выбрать следующий одобренный domain. Ни исходные 41M исторических NG tokens, ни плановый 140M neural budget не являются автоматической новой целью. Оптимизировать diversity, vocabulary coverage и quality; не повторять документы ради размера.

### Резервный источник объёма: United Nations Parallel Corpus v1.0

Официальные [описание](https://www.un.org/dgacm/en/content/uncorpus), [каталог загрузок](https://www.un.org/dgacm/en/content/uncorpus/download) (индексированные official results; прямое открытие страниц в исследовательском инструменте недоступно), [оригинальная публикация §2 и Table 1](https://www.un.org/dgacm/sites/www.un.org.dgacm/files/files/UNCORPUS/un.pdf#page=1) (текст доступен). Издатель определяет 1990–2014 official records как PD и устанавливает специальный corpus disclaimer: указание UN как источника, ссылка на Ziemski/Junczys-Dowmunt/Pouliquen 2016, отказ от гарантий и сохранение иммунитетов. Это специфическое разрешительное свидетельство именно для данного корпуса, не для всего UN.org. Table 1: 133089 aligned EN–RU documents, 23239280 aligned segments, 601002317 EN/569888234 RU Moses tokens. Это грубая доступность formal material, **не** принятые T9-токены. Официальный каталог указывает en-ru tar.gz части .00/.01/.02; байты, контрольные суммы и прямые ссылки ещё нужно проверить, не брать mirror. Для pilot не скачивать до решения по конкретному архиву.

UN может дать объём, но официально-деловой домен не заменяет разговорную русскую речь. Допускать только проверяемые документы RU/EN 1990–2014, не dev/test 2015, с family по symbol, датам, параллельным языкам и дубликатам. Формальный компонент ограничить отдельной небольшой квотой (например 1–3M accepted tokens на язык только как эксперимент, после измерений), исключить third-party contributions и PII; не смешивать автоматически с разговорным компонентом. При необходимости следующий modern domain выбирать из уже рассмотренных [roadmap candidates](CLEAN_CORPUS_ROADMAP.md) с отдельным rights scope/review (технические CC BY 4.0 docs, OGL guidance, проверенные авторские тексты). Никаких Telegram, Gazeta, DialogSum, SAMSum, C4/OpenWebText bulk, неподтверждённых учительских генераций и неизвестных checkpoint.

## 5. Handoff

G0 source metadata packet готов для рассмотрения. Локальный Dot занимается отдельной production-grade адаптацией synthetic G1–G3; ему передать exact filenames/metadata, не реальные bytes. После готовности adapter и явно согласованной четырёхфайловой квоты — отдельный real pilot receipt; при изменившемся snapshot перепроверить. Текущий release registry, production и runtime не меняются. Техническая приёмка и права остаются самостоятельными воротами.
