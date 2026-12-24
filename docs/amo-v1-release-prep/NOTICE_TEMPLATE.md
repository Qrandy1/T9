# T9 v1.0 — Credits / NOTICE template

**DRAFT. НЕ ВСТАВЛЯТЬ В РЕЛИЗ ИЛИ МАГАЗИН ДО ЗАПОЛНЕНИЯ.** Это список атрибуций, а не предоставление прав. Источники: [RELEASE_LICENSE_DECISIONS](../RELEASE_LICENSE_DECISIONS.md), [RELEASE_PROVENANCE_LOCK](../RELEASE_PROVENANCE_LOCK.json), [RELEASE_CREDITS_DRAFT](../RELEASE_CREDITS_DRAFT.md), [RELEASE_TRAINING_PROVENANCE_AUDIT](../RELEASE_TRAINING_PROVENANCE_AUDIT.md). На e7726b9 по [staged report](../FIREFOX_V1_STAGED_RESOURCES.md) integrity 12/12, strict rights 12 ресурсных записей + 5 общих решений открыты.

## Как собрать два файла

1. Заполнить [LICENSE.template](LICENSE.template) для корневого LICENSE. Для корневого NOTICE взять блок ниже, повторяя секцию для каждого источника и результата. Credits входят в NOTICE. Отдельного файла Credits в allowlist нет.
2. Выбрать по точным байтам [ресурсы и корпус](RESOURCE_CREDITS.md) и [код и графику](COMPONENTS.md). Таблица ниже относится к прежнему checkout. Удалять исторический источник только после проверки всех зависимых результатов, включая overlay, морфологию и словарь модели.
3. Включить обязательные оригиналы непосредственно в два файла, без ссылок на локальный docs/ вместо текстов. Сохранить авторство, исключения, исходные указания об изменениях, применимые NOTICE и отказ от гарантий. Проверить отсутствие шаблонов вручную. Проверка упаковщика на TODO и [PENDING ограничена.

```text
TODO — draft only
RU/EN T9 Autocomplete 1.0.0 · Firefox · Credits
Contact [public contact]
[component and distributed paths] · SHA-256 [output]
Based on [work, authors and designated attribution parties, copyright]
Source [canonical URL, revision, exact member and input digest]
Original terms [name/version, URL, original notices and disclaimers]
Changes by [party] [actual processing and previous modifications]
Distributed under [approved terms and scope, exact section of LICENSE]
[verbatim applicable notices, including required third-party acknowledgments]
```

## Условные строки для замен

[Отдельный кандидат](../../research/firefox-clean-assets/README.md) пока не поставляется. После выбора использовать строки только для заменённых файлов, добавив подтверждённого правообладателя, условия и SHA по форме выше.

- T9 icons (48 and 128 px). Rasterized from project-specific SVG geometry without embedded font or third-party icon artwork.
- T9 Russian and English emoji suggestions. Independently compiled word associations, normalized and exported as a frozen JavaScript map. Emoji glyphs are rendered by the platform.
- Для train-only словарей, Tatoeba attributed originals и UNPC см. [условные строки и фактические SHA](RESOURCE_CREDITS.md). Сохранить раздельные указания CC0 и CC BY 2.0 FR, добавить требуемую атрибуцию выбранных записей. Применимость к каждому выходу проверить отдельно.

## Historical checkout — fill only for retained inputs

- T9 version `[1.0.0 after approval]`; copyright `[year, actual holder(s)]`; code license `[owner-approved full license and scope]`; notice contact `[approved contact]`; release identity in external RECEIPT.json (never embed a self-referential commit hash).
- For every shipped component: `[exact paths, version/revision, SHA-256, rights holder(s), original URL, applicable full license and attribution, alterations, scope of derivative files, permission/evidence reference]`. Do not replace original license text with translations; separate code/data notices.

| Shipped component | Known attribution and processing; unresolved decisions to fill before publishing |
|---|---|
| `data/ru_dict.txt.gz` | Danakt Frost (2020), danakt/russian-words, [pinned MIT notice](https://github.com/danakt/russian-words/blob/d68c007fe9260d2d40ce413f13f77335c5af1e62/LICENSE); T9 фильтрует/отбирает и объединяет с частотами и ручными дополнениями; `[verify chain, full notice]`. |
| `data/en_dict.txt.gz` | dwyl/english-words contributors, [pinned Unlicense](https://github.com/dwyl/english-words/blob/20f5cc9b3f0ccc8ce45d814c532b7c2031bba31c/LICENSE.md), [README](https://github.com/dwyl/english-words/blob/20f5cc9b3f0ccc8ce45d814c532b7c2031bba31c/README.md) lists Infochimps/Moby; selection/filtering. `[resolve upstream rights]`; not cleared by repository label. |
| Frequency input to both wordlists | hermitdave/FrequencyWords 2018 RU/EN from OpenSubtitles/OPUS; [pinned README](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/README.md) declares code MIT/content [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Selection, normalized/adjusted frequencies and adapted sort; `[upstream data rights, applicable attribution, full license, adaptation scope/share-alike]`. Merely swapping allowed English vocabulary leaves these frequencies. |
| `data/ru_morph.bin.gz` | pymorphy3 + [pymorphy3-dicts-ru 2.4.417150.4580142](https://pypi.org/project/pymorphy3-dicts-ru/2.4.417150.4580142/), OpenCorpora chain; MIT code/CC BY-SA 3.0 declared dictionary data, selected serialized morphological paradigms/stems; historical Navec vocabulary lineage uncertain, embeddings **not shipped**; `[OpenCorpora/AOT/Zaliznyak lineage, Navec historical scope, full notices and deterministic reproduction]`. |
| `data/modern_dict.json`, `data/slang_dict.json` | Generator and/or manually curated history; `[actual sources and contributor permissions, exact patches, attribution]`. |
| `data/bigrams.json`, `data/starter_trigrams.json` | `[actual inputs, creators, permission, license, adaptation]` currently unresolved. |
| `data/ngrams.bin.gz`, `data/neural_lm.bin.gz` | Historical candidate sources in [model registry](../RELEASE_MODEL_SOURCES.md) are **not verified used datasets**. `[actual sharded revisions/hashes, training and export lineage, rights and output-specific licenses, attribution]` or separate approved clean rebuild and acceptance. No claim OASST/Common Voice/Tatoeba/UN replacements already used. |
| `icons/icon-128.png`, `icons/icon-48.png`, `emoji.js`, original code | `[author(s)/contributor rights, source, full license text, required notices]`; no blanket MIT, public-domain or ownership assertion. |
| Tooling/dependency code | Node lock includes dev/build/test dependencies, not copied `node_modules`. `[review final lockfile and any bundled code, exact source URLs/versions, required original notices for distributed source and outputs]`. |

## GO conditions for this notice

- `[ ]` rights holder and approved license for **original code and assets**; exact contributor approval where needed.
- `[ ]` actual resources/corpora, each applicable scope and restrictions verified; resolve or replace unresolved. Never assume free distribution permits restricted inputs or that a byte-identical rebuild verifies rights.
- `[ ]` exact per-artifact license decisions and evidence populated in `RELEASE_PROVENANCE_LOCK.json`; strict checker PASS, human approval recorded.
- `[ ]` fill all placeholders, retain full required texts from verified upstream revisions, credit alterations and preserve applicable SA scope; owner validates. Do not publish this template or any conditional data-source credits.
- `[ ]` approved notice files explicitly included in the Firefox archive and AMO source ZIP; verify exact byte members against frozen source and package allowlists. Submission is separately authorized, not implied by this template.
