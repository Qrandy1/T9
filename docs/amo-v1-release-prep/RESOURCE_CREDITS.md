# Firefox · условные Credits для новых данных

**STOP.** На e7726b9 это сведения о пилотах. [Сверка stage](../FIREFOX_V1_STAGED_RESOURCES.md) охватывает только три замены вне Git. Ниже SHA-256 сжатых результатов позволяют выбрать нужную версию. При другом хэше заново связать рецепт, источники и результат. Для каждого принятого блока добавить поля [NOTICE](NOTICE_TEMPLATE.md) и полный применимый текст. Условия издателей приведены по отчётам, права и конечная лицензия производных данных открыты.

## Блоки для словарей и морфологии

**EN · data/en_dict.txt.gz** · `90a77343aa886d4685f1f6cdfc7ee015cf61d8635ab32544ef577b4dba72c4cd`

Based on SCOWLv2, Copyright 2000-2026 by Kevin Atkinson, [rel-2026.02.25](https://github.com/en-wl/wordlist/blob/rel-2026.02.25/Copyright), [generated lists](https://github.com/en-wl/wordlist-diff/tree/71d7dd07676edb60ade43552e10b41314b7e9287), en_US.txt and en_GB-ise.txt. T9 selected English forms, combined them with FrequencyWords 2018 EN and ranked the resulting vocabulary.

[EN report with input hashes](../FIREFOX_EN_DICTIONARY_PILOT.md). Это вариант с FrequencyWords, альтернативные G3 counts исключить. Вставить целиком [SCOWL Copyright](SCOWL-Copyright.txt), SHA-256 `090575a131b4260926c7a6b30a90aca0f5db5fbb5c46778e0c5855227bf6ebc3`. Проверить уровень генерации (>80 для UKACD), AU и область WordNet по исходным условиям, не выводить уровень из числа строк. Утверждение поставщика о COCA не подтверждает отдельные права T9.

**RU · data/ru_dict.txt.gz** · `3ccf07bc19adcb407d2bf8f4c1c085a12b97a6ae923a6b4603f9e832077ce6c1`

Based on OpenCorpora 0.92 revision 417150 via [pymorphy3-dicts-ru 2.4.417150.4580142](https://pypi.org/project/pymorphy3-dicts-ru/2.4.417150.4580142/), wheel SHA-256 `718bac64c73c10c16073a199402657283d9b64c04188b694f6d3e9b0d85440f4`. T9 extracted and sorted word forms, combined them with FrequencyWords 2018 RU and selected a 450,000-row dictionary.

[RU report](../FIREFOX_RU_DICTIONARY_PILOT.md). Mirror declares [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) for data, MIT for code. Проверить первичные условия OpenCorpora, авторство, цепочку исходных словарей и совместимость адаптации.

**Shared input · EN, RU and downstream RU morphology.** hermitdave/FrequencyWords, [2018 lists](https://github.com/hermitdave/FrequencyWords/tree/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018), OpenSubtitles via OPUS. T9 filtered and ranked entries using these frequencies. en_full.txt SHA-256 `7fea67ab954e2c01df6c608c9826e594cf36f8823b3243554f88245fb75dc506`, ru_full.txt `32dfd94138aea2667ec455dcc8512029e39bd4b8ea70b09410d569b69d511a30`. [Publisher](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/README.md) declares [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) content and MIT code. Проверить права OpenSubtitles, применимый ShareAlike, границы адаптации и обе исходные атрибуции. Лицензия итоговой комбинации не выбрана.

**T9RM · data/ru_morph.bin.gz** · `c27d5217f2f9a80ad77c0ab6bb86715932c36c90b71027a5042e5ccdd8906b14`

T9 selected, folded and serialized Russian paradigms, stems and verb entries from the RU dictionary above, OpenCorpora data and T9 curated rules. [Morphology report](../FIREFOX_RU_MORPHOLOGY_PILOT.md). Tools — pymorphy3 2.0.6, pymorphy3-dicts-ru as above, DAWG2-Python 0.9.0, setuptools 84.2.1. Повторить RU credits и подтвердить авторов правил. Этот пилот не использовал старый vocabulary V2 или Navec. Для прежнего T9RM это исключение не действует.

## Корпус · выбирать строго по фактическому train/export manifest

Для data/neural_lm.bin.gz (T9NL) и data/ngrams.bin.gz (T9NG) оформить **две независимые записи**. На stage оба прежние DISPUTED_AB_ONLY. Для каждого источника и каждого экспорта заполнить следующее.

> [output path, SHA-256, format] was produced by [producer, builder revision] using [dataset title, authors, release, URL, exact shards and SHA-256] under [source terms and attribution]. Processing included [actual language filters, deduplication, split, tokenization, vocabulary selection, training or counting and export changes]. [Applicable output terms and preserved credits.]

В закрытом реестре связать входы, фактические доли, разрешённые цели, screening, train split digest, run ID, родительские веса или обучение с нуля, checkpoint digest и экспорт. Отдельно проверить права на обучение, воспроизведение текста, данные третьих лиц и распространение каждого выхода. В NOTICE переносить только публичные сведения.

| Возможная строка атрибуции | Точный предел доказательства |
|---|---|
| Tatoeba contributors, [RU/EN exports](https://downloads.tatoeba.org/exports/per_language/), 19-Dec-2026, rus/eng *_sentences_CC0.tsv.bz2 text and *_sentences_base.tsv.bz2 original-source metadata | [Четыре пары SHA](https://github.com/Qrandy1/T9/blob/e5cba0ea88da30094035c26041fdd48b0824c2a9/docs/CLEAN_CORPUS_TATOEBA_FIRST_REAL_PILOT.md), capture manifest `7268442f653c70de4a84f7d6f8871f823dcc01e640ec981af529cef3aca17d10`. Только диагностика. |
| Mozilla Common Voice contributors, [Russian Sentence Collector](https://github.com/common-voice/common-voice/blob/913cb7a6eedc177d07eeef9b3ea3191072d5baaf/server/data/ru/sentence-collector.txt), CC0 text, SHA `e0869a008310c452f63fd02e4d52f8abc58df2de73e558c486719161e3ad1b87` | [Combined pilot](https://github.com/Qrandy1/T9/blob/e5cba0ea88da30094035c26041fdd48b0824c2a9/docs/CLEAN_CORPUS_COMMON_VOICE_RU_SUPPLEMENT.md), только RU текст без аудио. Проверить происхождение строк. |
| United Nations Parallel Corpus v1.0, Ziemski, Junczys-Dowmunt & Pouliquen (2016), OPUS UNPC raw/en.zip, raw/ru.zip, xml/en-ru.xml.gz | [Adapter report](https://github.com/Qrandy1/T9/blob/457902a1ef04e059e7e9315939cec1d4624d003f/docs/CLEAN_CORPUS_LARGE_SOURCE_ADAPTER_REPORT.md) фиксирует HEAD и ID 556678/556693/556650. Фактические SHA ниже. Проверить разрешения и применимые [условия ООН](https://www.un.org/dgacm/content/uncorpus). |
| OpenAssistant contributors, [OASST2 train](https://huggingface.co/datasets/OpenAssistant/oasst2/blob/179dd21fc55192153d94adb0e0ce8f69e222bf75/data/train-00000-of-00001-88ba0162028a73fc.parquet), SHA `9638227b41b0a4fb69afa5d5c4b52e3fb6abfd56c9870d81bae32c9981e769b1` | [Private screening](../CLEAN_CORPUS_OASST2_CONVERSATION_PILOT.md). Декларация Apache-2.0. Проверить цитаты, права участников, PII, применимость полного LICENSE, NOTICE и отметок изменений. |

[Starter pilot](../CLEAN_STARTER_NGRAMS_PILOT.md) считал пары и тройки из Tatoeba + CV, train SHA `c7b2fd2e763e812145a1d04d6b4481e5d58d8d62d1e635047eea76732a16e5ca`. Замена отклонена. Для data/bigrams.json, data/starter_trigrams.json, data/modern_dict.json и data/slang_dict.json нужны отдельные фактические источники, авторы правок и условия для каждого файла. Новые веса их не закрывают.

## Дополнение к пилотам · применять только по итоговой цепочке экспорта

**Tatoeba contributors, RU/EN attributed originals, 19 Dec 2026, declared CC BY 2.0 FR.** [Отчёт 5240cb3](https://github.com/Qrandy1/T9/blob/5240cb3718efc352c39ae5a2c67a42e7434cb43a/docs/CLEAN_CORPUS_TATOEBA_ATTRIBUTED_PILOT.md), [exports](https://downloads.tatoeba.org/exports/per_language/), [attribution FAQ](https://en.wiki.tatoeba.org/articles/show/faq). Отдельный поток detailed, base ID 0, исключены прежние CC0 IDs. При фактическом использовании связать отобранные ID после дедупликации и split с приватным attribution sidecar. Подготовить проверенный перечень требуемых авторов, ссылок на предложения, условий, уведомлений и изменений для реально использованных записей. Не публиковать сырой sidecar или intake. Одной общей строки о Tatoeba для закрытия проверки недостаточно.

| Вход | SHA-256 |
|---|---|
| RU detailed | 1965eea010b026a1e43664ca85624559a892fea726276242a02e0ddb902103cd |
| EN detailed | 78882e1309849bc7e58f3a5e3528588a64d51eb868f670a0ad04e11cf4b4fc62 |
| Composite revision | cabf192be43f7c4407a6b88280a85a9e95cfb86e6001e2201596e8c3aa1eee8d |
| Attribution sidecar | 5ba390b2a94f33e188235da4d5032a398ad06ca91acae0bb2b04e28f1a46dce2 |

**United Nations Parallel Corpus v1.0 via OPUS.** [Фактическое получение 473405f](https://github.com/Qrandy1/T9/blob/473405fea9c54ef6a2be7c8f2e895ec33ade3bf7/docs/CLEAN_CORPUS_UNPC_REAL_ACQUISITION_REPORT.md), [Ziemski, Junczys-Dowmunt & Pouliquen, LREC 2016](https://aclanthology.org/L16-1561/). SHA-256 внешних объектов до извлечения. В отчёте отмечено расхождение формата с прежним парсером. Получение и подтверждение manifest сами по себе не разрешают переработку или выпуск.

| OPUS-UNPC/v1.0 | SHA-256 |
|---|---|
| raw/en.zip | 33aaf4f35ee3e600bff2172e4e9bda1665b95b8aad9e84dd3a485ac61aca9b85 |
| raw/ru.zip | 1ed7e1d0e4a3b7bf9a3b1cca1893c6eff42d1da9829346ff2f11f123f277f991 |
| xml/en-ru.xml.gz | 9d758f00c4a4fa86067ba616bc03b3da1c49c9fa7b4b0c7417565b388930e58c |

**Альтернативная частотная часть RU/EN.** [Builder 01d0874](https://github.com/Qrandy1/T9/blob/01d08747c8e35773733216f6d53120091b0f005c/scripts/build_train_only_dictionaries.py), [отчёт](https://github.com/Qrandy1/T9/blob/01d08747c8e35773733216f6d53120091b0f005c/docs/FIREFOX_TRAIN_ONLY_DICTIONARIES.md). Применить вместо частотного блока выше только после подтверждённой замены.

> Vocabulary selected from SCOWLv2 US/GB-ise (EN) and OpenCorpora rev. 417150 via pymorphy3-dicts-ru (RU). T9 filtered forms and derived frequencies exclusively from [actual G2 training split and applicable source credits]. Counts were normalized separately by language against a reference volume of 100 million tokens with a denominator floor of one million. Unobserved forms received weight 1.

Сохранить исходные уведомления лексических источников выше. Привязать G2 receipt, train SHA, состав источников и выходные RU/EN SHA после сборки. В отчёте только шесть синтетических токенов для smoke. Не переносить его SHA в релиз. Убирать FrequencyWords/OpenSubtitles только у результатов без прямой или транзитивной зависимости. Отдельно проверить T9RM и прежние overlays.
