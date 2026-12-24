# T9 v1.0 — draft third-party credits / черновик уведомлений

Firefox-first 1.0.0 — [актуальные условные Credits](amo-v1-release-prep/RESOURCE_CREDITS.md), [код и активы](amo-v1-release-prep/COMPONENTS.md), [комплект NOTICE](amo-v1-release-prep/NOTICE_TEMPLATE.md). Ниже историческая база.

**DRAFT / НЕ ДЛЯ ПУБЛИКАЦИИ.** Checked 2026-12-24 against integration/stage-18@12c2ed5. This is an attribution inventory, not a license grant, legal clearance, or final NOTICE. See [decisions](RELEASE_LICENSE_DECISIONS.md), [pinned provenance](RELEASE_PROVENANCE_LOCK.json) and [full corpus registry](RELEASE_MODEL_SOURCES.md).

Этот документ не назначает лицензию на T9, не подтверждает права на все исходные материалы и не помещается автоматически в расширение. Перед выпуском нужны оригинальные полные обязательные тексты лицензий, точные уведомления правообладателей, области применения, сведения об изменениях, согласование владельца и проверка обоих пакетов.

## Draft English notices for established inputs

| Component | Attribution and proposed scope (subject to approval) |
|---|---|
| Russian word list | Danakt Frost (2020), danakt/russian-words, [MIT notice at pinned revision](https://github.com/danakt/russian-words/blob/d68c007fe9260d2d40ce413f13f77335c5af1e62/LICENSE). T9 filters, selects and combines words with frequency data and curated entries. Preserve original full MIT notice. |
| Frequency tables for Russian and English | hermitdave/FrequencyWords, 2018 RU and EN tables, [pinned README](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/README.md), derived from OpenSubtitles/OPUS. Content declared [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); code MIT. T9 normalizes, filters, adjusts frequencies, intersects word lists and selects/sorts entries. Preserve credits and identify applicable share-alike data scope; verify underlying rights. |
| English word list | dwyl/english-words contributors; [pinned Unlicense](https://github.com/dwyl/english-words/blob/20f5cc9b3f0ccc8ce45d814c532b7c2031bba31c/LICENSE.md), [upstream information](https://github.com/dwyl/english-words/blob/20f5cc9b3f0ccc8ce45d814c532b7c2031bba31c/README.md), including Infochimps/Moby. T9 uses the alpha list for vocabulary selection. Upstream rights unresolved: do not publish on the strength of the repository label alone. |
| Russian morphology | pymorphy3 and Russian dictionary package, [version 2.4.417150.4580142](https://pypi.org/project/pymorphy3-dicts-ru/2.4.417150.4580142/), based on OpenCorpora. Code MIT; dictionary data declared CC BY-SA 3.0. T9 selects and serializes morphology, paradigms and stems. Historical reconstruction is nearly exact, not exact. Preserve original credits and applicable license notices. |
| Historical morphology vocabulary | [Navec](https://github.com/natasha/navec) configured in historical embedding builder. T9 morphology reads RU vocabulary from historical embeddings; vector resource itself is no longer shipped. Actual pack lineage/license scope remains open; retain conditional entry until confirmed. |
| Original code, icons, emoji mapping, curated dictionaries | Rights holders and license to be confirmed by project owner. No blanket MIT or public-domain statement. |

## Черновик русских уведомлений

- Русский словарь: Danakt Frost (2020), danakt/russian-words, MIT репозитория; фильтрация, отбор слов, объединение с частотами и ручными дополнениями.
- Частоты RU/EN: hermitdave/FrequencyWords, таблицы 2018, OpenSubtitles/OPUS; заявленная CC BY-SA 4.0 для содержимого, MIT для кода. T9 изменяет отбор, частоты и порядок записей; условия применимой лицензии данных сохраняются. Проверить нижележащие права.
- Английские слова: dwyl/english-words, заявленный Unlicense, исходные Infochimps/Moby; цепочка прав ещё не подтверждена.
- Морфология: pymorphy3, pymorphy3-dicts-ru, OpenCorpora; MIT кода и CC BY-SA 3.0 словарных данных, отбор и сериализация. Исторический RU vocabulary — возможный источник Navec, права требуют уточнения.

Ссылки, ревизии и хэши указаны выше и в реестре, не удалять из окончательных уведомлений. Точный текст лицензий копировать из проверенных upstream snapshot, не переводить как замену оригиналу.

## Conditional credits — do not present as actual training inputs

The corpus list in RELEASE_MODEL_SOURCES.md is a list of configured candidates, not a list of datasets demonstrably used by the frozen model or N-gram artifact. Keep it as a research record. Publish actual corpus credits only after recovering verified input metadata or after an approved replacement training run. Do not equate public access, a dataset label or free distribution with confirmed rights. Do not include an attribution implying that a replacement candidate is already shipped.

## Build and test dependencies

package-lock.json includes 63 non-root packages marked dev-only (57 MIT, 4 Apache-2.0, 2 BSD-3-Clause). Apache-2.0: @juggle/resize-observer, fast-diff, playwright, playwright-core. BSD-3-Clause: parchment, quill. Node modules are not directly copied into either release package. This inventory does not rule out bundled fragments; confirm against the final bundle and retain applicable notices when distributing code.

## Finalization checklist

- [ ] Owner confirms rights to original code and assets, including contributors; chooses license only for material they can license. See [GitHub licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository).
- [ ] Verify rights and attribution for each actual derived resource, including original text/database and applicable jurisdiction; resolve incompatible restrictions.
- [ ] Finalize per-component LICENSE/NOTICE texts, changes, authors, version hashes and attribution links. Code and data may have different licenses.
- [ ] Explicitly include these approved notices in both actual packages and the source distribution; confirm package contents independently.
- [ ] Confirm actual model and N-gram corpus manifests; only then finalize their credits and weight license.
- [ ] Freeze and verify inventory, rerun quality gates and record owner approval. Do not publish this draft.
