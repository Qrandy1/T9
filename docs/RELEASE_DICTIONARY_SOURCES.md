# Реестр источников словарей и языковых ресурсов (этап 20)

Срез: ветка `work`, коммит [1223ac0](https://github.com/Qrandy1/T9/commit/1223ac046078137cc7502a4685f2eba890e8bcf0), 23 декабря 2026 г. Это реестр для подготовки релизного кандидата, а не утверждение, что права на все ресурсы установлены. Лицензия сборочного скрипта, лицензия исходных данных и право распространять производный бинарник — разные вещи. Условия и карточки внешних ресурсов проверены на дату среза; фактическая версия каждого входа на момент предыдущей сборки не установлена.

Область: восемь файлов данных словарей, морфологии и статистических N-грамм, а также связанная таблица эмодзи. Происхождение нейронных весов `data/neural_lm.bin.gz`, исходных тренировочных корпусов для них, независимых контрольных наборов и сторонних dev-зависимостей проверяется отдельно. В этом реестре ни содержимое таких контрольных наборов, ни сырые корпуса не исследовались.

**Статусы:** «источник установлен» означает, что есть явная ссылка в коде и карточка лицензиара; «условно» — известен возможный источник, но нет закреплённой версии/сквозного подтверждения; «блокер» — не подтверждены права на распространение, найдены ограничительные условия или требуется определить применимость лицензии. Ни один статус не заменяет проверку финального кандидата.

## 1. Инвентарь файлов, попадающих в расширение

[build.js](../build.js) копирует каталог `data/` целиком в оба дистрибутива, а `emoji.js` — в составе файлов рантайма. Поэтому проверять нужно даже резервные словари; то, что файл сжат или используется редко, не отменяет проверку.

| Файл | Происхождение по репозиторию | Статус |
|---|---|---|
| [ru_dict.txt.gz](../data/ru_dict.txt.gz) | [build_dicts.ps1](../scripts/build_dicts.ps1): список danakt, частоты FrequencyWords RU, локальная фильтрация/дополнения | Источники установлены; атрибуция, ShareAlike и версия входов не закрыты |
| [en_dict.txt.gz](../data/en_dict.txt.gz) | Тот же сборщик: dwyl `words_alpha.txt`, FrequencyWords EN, фильтрация, дополнения, восстановление contractions | Блокер: источник dwyl имеет отдельную оговорку о правах; частоты CC BY-SA |
| [modern_dict.json](../data/modern_dict.json) | Локальный оверлей IT и современной лексики, в истории с `5824c3e`; воспроизводимый генератор именно этого JSON и список внешних источников не найдены | Условно: подтвердить авторство/исходники у владельца |
| [slang_dict.json](../data/slang_dict.json) | [build_slang_dict.js](../scripts/build_slang_dict.js): заданные словарные списки, локальные правила формообразования и фильтрация опечаток | Условно: источник затравочных списков/права не задокументированы |
| [bigrams.json](../data/bigrams.json) | Загружается в [04_dictionaries_and_idb.js](../src/background/04_dictionaries_and_idb.js); первый коммит `b651689`, последний `4504866` | Условно: источник и генератор этого JSON явно не определены |
| [starter_trigrams.json](../data/starter_trigrams.json) | Локальные стартовые триграммы; первый коммит `5824c3e`, последний `4504866`; не следует автоматически считать их производными текущего `ngrams.bin.gz` | Условно: подтвердить происхождение |
| [ngrams.bin.gz](../data/ngrams.bin.gz) | [build_ngrams.py](../scripts/build_ngrams.py): 9 настроенных входов, локальные словари, морфоанализатор; квантованные статистики unigram/bigram/trigram/verb→object | Блокер: точный состав сборки и права на распространение не доказаны, есть NC-источники |
| [ru_morph.bin.gz](../data/ru_morph.bin.gz) | [build_ru_morph.py](../scripts/build_ru_morph.py): `pymorphy3.MorphAnalyzer()`, RU-словарь и оверлей, словник нейронного артефакта при наличии; локальные морфоправила | Блокер: данные pymorphy под отдельной лицензией; версия морфословаря и применимость ShareAlike не установлены |
| [emoji.js](../emoji.js) | Локальная таблица RU/EN-триггеров и Unicode-символов, первый коммит `0df511b`; внешнего импорта таблицы в коде не найдено | Условно: подтвердить собственное составление, не путать Unicode-символы и лицензии графических наборов |

### Контрольные SHA-256 исходных файлов

Это хеши **готовых ресурсов**, не доказательство происхождения входов. Их можно сверить командой `sha256sum data/{ru_dict.txt.gz,en_dict.txt.gz,modern_dict.json,slang_dict.json,bigrams.json,starter_trigrams.json,ngrams.bin.gz,ru_morph.bin.gz}`.

| Ресурс | SHA-256 |
|---|---|
| `ru_dict.txt.gz` | `05df75b0cabcdbfe640a62b7b581c73cd7567682e7ae6bdf7af3726b133835db` |
| `en_dict.txt.gz` | `95745db24efd142dc4b0acd353a3139d74795906430459f2fbe2d22efb48c8b8` |
| `modern_dict.json` | `4f309aaf0cea928c67091aa830565aa317e815fa2c08dbe78d433030b9e53362` |
| `slang_dict.json` | `96cc010150cd2a26e716b9a8eb3ea8ab9b852de9160476452bd3fed716f4ab90` |
| `bigrams.json` | `fd0011f4ff2ecdcd66d8e81e2b6bd94c018b742714960d8c6fc44f3c87311a73` |
| `starter_trigrams.json` | `524b6d1ec161810b8dc34cc9916d72bdea4d65a658d96ccb222e59f1c385e9b9` |
| `ngrams.bin.gz` | `0d5e4e041583b4230270d5d767479f98da9b971b58b40c37849930c2638d20a0` |
| `ru_morph.bin.gz` | `70476095eff43722081ca56afc87279cc7f4b6c18a3684b5cddcc22049f561a5` |

## 2. Словари и морфология — источники, условия и черновик Credits

| Источник и конкретный вход | Условия по первичному источнику | Что необходимо подтвердить/добавить |
|---|---|---|
| Danakt Frost, [russian-words](https://github.com/danakt/russian-words), [russian.txt](https://raw.githubusercontent.com/danakt/russian-words/master/russian.txt) | [MIT, copyright 2020 Danakt Frost](https://github.com/danakt/russian-words/blob/master/LICENSE); список морфологических форм RU в Windows-1251 | Сохранить полное уведомление MIT и автора; установить upstream commit/хеш и происхождение исходной подборки |
| Hermit Dave, [FrequencyWords](https://github.com/hermitdave/FrequencyWords): [RU 2018](https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/ru/ru_full.txt), [EN 2018](https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_full.txt) | В [README издателя](https://github.com/hermitdave/FrequencyWords#license) код — MIT, а содержимое — **CC BY-SA 4.0**. Частоты построены из OpenSubtitles 2018 (OPUS). | Атрибутировать Hermit Dave, указать преобразования и ссылку на [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); определить лицензирование изменённых/производных словарей с учётом ShareAlike и исходных прав; закрепить версии |
| [OPUS OpenSubtitles](https://opus.nlpl.eu/datasets/OpenSubtitles) / [OpenSubtitles](https://www.opensubtitles.org/) | Источник FrequencyWords. OPUS просит указывать ссылку на OpenSubtitles; не заявляет владение авторскими правами на все оригинальные тексты | Добавить обе ссылки и библиографическую атрибуцию OpenSubtitles 2018, проверить исходные ограничения и применимость к частотам |
| [dwyl/english-words](https://github.com/dwyl/english-words), [words_alpha.txt](https://raw.githubusercontent.com/dwyl/english-words/master/words_alpha.txt) | [Unlicense репозитория](https://github.com/dwyl/english-words/blob/master/LICENSE.md), но README отдельно относит права на исходный список к Infochimps. В [Moby credits](https://github.com/dwyl/english-words/blob/master/word_list_moby_credits.txt) указан Moby Word Lists, Grady Ward. | Установить точную цепочку именно `words_alpha.txt`: источник, оригинальная редакция, условия и соответствие фактическому составу. Не считать Unlicense универсальным разрешением на чужие данные; при необходимости заменить источником с доказуемыми правами |
| [pymorphy3](https://github.com/no-plagiarism/pymorphy3) и [pymorphy3-dicts](https://github.com/no-plagiarism/pymorphy3-dicts) | MIT для Python-кода/генераторов, не означает MIT для данных | Зафиксировать версии, сохранить необходимые уведомления о коде, если его части распространяются |
| [pymorphy3-dicts-ru](https://pypi.org/project/pymorphy3-dicts-ru/) / OpenCorpora | PyPI издателя отдельно указывает MIT для кода и [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) для данных. README генератора указывает OpenCorpora как источник RU-словаря. Оригинальный сайт OpenCorpora при проверке недоступен. | Зафиксировать точный пакет/дамп, автора/атрибуцию OpenCorpora, проверить оригинальную лицензию; согласовать ShareAlike для `ru_morph.bin.gz` и производных комбинаций с другими входами. Не применять MIT-метку к морфологическим данным |

Само преобразование списков (нормализация, отбор слов, смешивание частот, добавление слов, сжатие), а также квантование и агрегация статистик не дают основания автоматически считать результат полностью собственным или свободным от исходных условий. И наоборот, применение конкретной лицензии к итоговому произведению/базе данных зависит от характера извлечения и применимых прав; его нужно обосновать отдельно.

## 3. N-граммы: настроенные корпусные источники

Согласно [build_ngrams.py](../scripts/build_ngrams.py), загрузчик допускает частичный успех и работает с `active_sources`: девять **настроенных** входов не доказывают, что все девять вошли в текущий бинарник. [PLAN.md](../PLAN.md) описывает предыдущую сборку на девяти многодоменных входах; версий, хешей shard'ов и полного машинного манифеста этого запуска в текущем дереве не найдено. Ниже — проверка карточек именно настроенных наборов, а не факт их использования в конкретном байтовом артефакте. Старый Tatoeba из истории проекта относится к прежнему текстовому N-граммному формату, а не к списку текущего генератора T9NG v2.

| Ключ генератора | Набор и выбранный split, shard 0 | Метка/условия и риск |
|---|---|---|
| `ru_dialogues` | [Den4ikAI/russian_dialogues](https://huggingface.co/datasets/Den4ikAI/russian_dialogues), default/train | MIT в карточке; автор Denis Petrov; диалоги собраны из Telegram. Перед выпуском проверить права на собранные сообщения и остаточный риск персональных данных |
| `ru_grandmaster` | [Vikhrmodels/GrandMaster-PRO-MAX](https://huggingface.co/datasets/Vikhrmodels/GrandMaster-PRO-MAX), default/train | Apache-2.0 в карточке; смесь/синтетические инструкции, проверить применимые условия исходных компонентов, сохранить credits и NOTICE при необходимости |
| `ru_gazeta` | [IlyaGusev/gazeta](https://huggingface.co/datasets/IlyaGusev/gazeta), default/train | `unknown` в метаданных; раздел Licensing Information карточки ограничивает использование личными некоммерческими целями, права заявлены за Gazeta.ru. **Блокер для публичного/коммерческого релиза**, если вклад материала присутствует и не установлено разрешение или другое применимое основание |
| `ru_c4` | [allenai/c4](https://huggingface.co/datasets/allenai/c4), ru/train | ODC-BY для базы; дополнительно [Common Crawl Terms](https://commoncrawl.org/terms-of-use) для содержимого; проверить права оригинальных веб-источников и атрибуцию |
| `oasst2` | [OpenAssistant/oasst2](https://huggingface.co/datasets/OpenAssistant/oasst2), default/train | Apache-2.0 в карточке; проверить происхождение контента, приложить credits и NOTICE при необходимости |
| `en_dialogsum` | [knkarthick/dialogsum](https://huggingface.co/datasets/knkarthick/dialogsum), default/train | **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)**; [оригинальный DialogSum, Chen et al.](https://github.com/cylnlp/DialogSum). NC ограничивает коммерческое использование; ShareAlike для производных материалов. **Блокер** до установления применимости условий/прав на результат, либо исключения и пересборки |
| `en_ultrachat` | [HuggingFaceH4/ultrachat_200k](https://huggingface.co/datasets/HuggingFaceH4/ultrachat_200k), default/train_sft | MIT в карточке; фильтрация первоначального UltraChat, диалоги сгенерированы ChatGPT. Указать исходную работу Ding et al. 2023 и проверить условия источника |
| `en_c4` | [allenai/c4](https://huggingface.co/datasets/allenai/c4), en/train | Та же ODC-BY/условия Common Crawl, отдельный шард; проверка права на исходное содержимое и атрибуции |
| `en_openwebtext` | [Skylion007/openwebtext](https://huggingface.co/datasets/Skylion007/openwebtext), plain_text/train | CC0-1.0 в карточке относится к упаковке корпуса по словам составителей, не к правам на извлечённый веб-текст; требуется проверка исходных прав |

Для каждого из этих наборов сохранить upstream revision, точный URL/имя parquet, SHA-256, лицензию, исходные условия, отметку `active`, количество принятых токенов, версию генератора и исходных словарей. Метка MIT/Apache/CC0/ODC в карточке сама по себе не подтверждает полноту прав на чужие тексты. Рекомендуется исключить ограничительные и непроверяемые входы из будущего публичного кандидата, если не получено доказуемое разрешение или обоснование; изменение входов потребует пересборки и отдельного объективного сравнения качества. Не ослаблять действующие бенчмарки и не подгонять по закрытому тесту.

### Библиографические ссылки для credits

- Denis Petrov, Russian dialogues dataset for conversational agents (2023), [карточка](https://huggingface.co/datasets/Den4ikAI/russian_dialogues).
- Sergey Bratchikov, Aleksandr Nikolich, Konstantin Korolev; [Vikhr: The Family of Open-Source Instruction-Tuned Large Language Models for Russian](https://arxiv.org/abs/2405.13929) (2024).
- Ilya Gusev, Dataset for Automatic Summarization of Russian News (2020), [карточка и лицензирование](https://huggingface.co/datasets/IlyaGusev/gazeta#licensing-information).
- C4, Google/AllenAI и Common Crawl, [карточка](https://huggingface.co/datasets/allenai/c4#licensing-information).
- OpenAssistant, [OASST2](https://huggingface.co/datasets/OpenAssistant/oasst2).
- Yulong Chen, Yang Liu, Liang Chen, Yue Zhang, [DialogSum: A Real-Life Scenario Dialogue Summarization Dataset](https://aclanthology.org/2021.findings-acl.449/) (2021).
- Ning Ding et al., [Enhancing Chat Language Models by Scaling High-quality Instructional Conversations](https://arxiv.org/abs/2305.14233) (2023); фильтр HuggingFaceH4, UltraChat 200k.
- Aaron Gokaslan, Vanya Cohen, Ellie Pavlick, Stefanie Tellex, [OpenWebText Corpus](https://huggingface.co/datasets/Skylion007/openwebtext#citation-information) (2019).

Эти ссылки — заготовка для атрибуции, не замена полным лицензиям/уведомлениям. Не включать в итоговое перечисление удалённые входы как фактически использованные; сохранить их историю в манифесте.

## 4. Чек-лист закрытия этапа 20

- [ ] Восстановить или собрать каждые распространяемые данные только из подтверждённых входов. Для каждой реплики исходного ресурса зафиксировать неизменяемую ревизию, хеш, разрешённое назначение, автора, ссылку на условия и изменения. `build_dicts.ps1` сейчас скачивает `master` и переиспользует кэш, `build_ngrams.py` — плавающие parquet URL с допустимым пропуском источника.
- [ ] Закрыть ограничения Gazeta и DialogSum и происхождение `words_alpha.txt`; не считать бесплатность расширения равнозначной разрешению на распространение. Проверить права на Telegram/web-корпуса и на локальные оверлеи/JSON.
- [ ] Обосновать применимую лицензию производных словарей, морфологии и статистических таблиц (CC BY-SA 3.0/4.0, NC-SA и прочие условия). Никаких blanket-утверждений «всё MIT». При невозможности установить права заменить входы и пересобрать.
- [ ] Внести подтверждённые атрибуции в README Credits / Licenses и добавить тексты требуемых лицензий/NOTICE. На этом срезе в корне нет LICENSE/NOTICE, а `RUNTIME_FILES` и `RUNTIME_DIRS` не упаковывают README или документы лицензий. При релизной упаковке отдельно обеспечить доступность notices в обоих пакетах (и в GitHub-релизе); выбрать лицензию собственного кода отдельно.
- [ ] Сверить хеши ресурсов кандидата, проверить содержимое обоих финальных архивов и сохранность лицензий, после любых изменений ресурсных файлов повторить предусмотренные планом измерения качества и бюджетов. Релизный независимый тест не использовать для выбора входов/настроек.

Результат текущего подэтапа — установлен перечень распространяемых ресурсов, задокументированы доступные источники и конкретные пробелы. Закрытие пункта «подтвердить происхождение и права» остаётся открытым, пока не выполнен чек-лист; это не юридическое заключение.
