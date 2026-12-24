# Firefox AMO v1.0 — единственный owner GO/STOP checklist

**STOP / not for upload.** Версия 1.0.0, текущий Firefox ESR floor 153.9.0, `ru-t9@dev.local`, activeTab и прежние grants сохранены. [Firefox release chain: реальная сборка и 12/12 native smoke](../FIREFOX_V1_RELEASE_CHAIN.md) + [историческая AMO prep](../AMO_FIREFOX_V1_RELEASE_PREP.md). Consent/приватность, настройки и редакторская часть сохранены; неподтверждённая AMO декларация не добавлена. Chromium/CWS отложены. Не повторять принятый bounded C2 аудит без нового риска.

| Оставшийся обязательный gate | Критерий GO |
|---|---|
| **1. P0-04 / права и approved bytes** | Куратор предоставляет утверждённые source/revision, SHA, фактическое происхождение данных, N-грамм, весов и применимые права на все реально распространяемые ресурсы и исходный код. Установить права FrequencyWords upstream отдельно; исследовательские SCOWL scores и Savant fallback не разрешают релиз и не заменяют V2. Принять replacement только после оценки по действующим критериям качества, не читать RELEASE_TEST для настройки. Заполнить provenance lock по фактам и полный `LICENSE` + `NOTICE`/Credits, разрешить применимость `noticesInBothPackages` в Firefox-first scope по фактам, не обходить checker. `node scripts/check_release_provenance.js` strict exit0 (inventory12/12 сейчас только целостность). [NOTICE template](NOTICE_TEMPLATE.md). |
| **2. Final runtime acceptance** | Заморозить exact commit/tree после утверждённых inputs. Перепроверить changed paths, действующие обязательные P0/P1 редакторские/отмена/сохранность/приватность/качество и размер на итоговом Firefox. При изменении ресурсов доказать cache invalidation и stale-cache update, отсутствие возврата blocked bytes. E4 не объединять, пока его privacy regression не исправлена и не принята; обязательные safety criteria не менять. Никакого отключения V2 как обхода P0-04. Нативная установка/согласие/отказ/обычный Ghost/коррекция/update/reset на текущей цепочке 12/12, это не подпись AMO и не финальная приёмка новых данных. [Принятый C2 bounded result](https://github.com/Qrandy1/T9/blob/1fe6b6604c89573d3d84fb5b426a69482aa8c84a/docs/STAGE18_5_C2_FINAL_CANDIDATE.md) не повторять без нового риска / запросa рецензента. |
| **3. Owner privacy + AMO declaration/listing** | Согласовать фактические first-run choices/UI/disclosure, [RU/EN policy](PRIVACY_POLICY_RU_EN.md), публичный HTTPS URL/оператора/контакт/лицензию, [listing и reviewer notes](LISTING_RU_EN.md). Firefox [built-in data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) требует точной декларации: `required:["none"]` только если владелец подтверждает фактическую классификацию окончательного runtime как не передающего данные в смысле AMO. [Условный patch](patches/conditional-firefox-local-only-declaration.patch) пока не применён; не расширять permissions, не утверждать абсолютную приватность. Решение владельца должно соответствовать действующим [AMO policies](https://extensionworkshop.com/documentation/publish/add-on-policies/). |
| **4. Final package + separate store approval** | Строгий one-point recipe ниже на чистом точном commit/tree, с actual approved declaration и committed notices: reproducible unsigned XPI + source ZIP из точных allowlist, independent source rebuild and archive SHA/member verification. Затем отдельное разрешение владельца на подписанную AMO-подачу, review/ID/version availability, подписанная установка и upgrade до публичного rollout. Не путать packaging GO, submission GO и distribution GO. |

## Один рецепт после замены ресурсных байтов и закрытия 1–3

В чистом checkout замороженного утверждённого кандидата (дополнительных файлов/новых inputs не подставлять после approval):

```bash
# Exact approval JSON is actual owner record, not a template or assumed signature.
# output name must not exist and must be outside the checkout.
python -B scripts/prepare_firefox_release.py \
  --commit "$(git rev-parse HEAD)" --tree "$(git rev-parse 'HEAD^{tree}')" \
  --release --approval /absolute/path/to/actual-owner-review.json \
  --output /absolute/path/to/new-final-output
(cd /absolute/path/to/new-final-output && sha256sum -c SHA256SUMS)
```

Packager fails closed if strict rights, exact reviewed manifest, any committed input, complete LICENSE/NOTICE or owner record does not match. Required approval fields: schemaVersion 1, target firefox, status APPROVED_FOR_PACKAGING, exact commit/tree/version/manifestSha256, genuine `rightsEvidence`, `privacyAndDeclarationEvidence`, `finalCandidateEvidence`. Record consistency is not a signed legal decision. No `--inventory-only` substitution. `--rehearsal` remains useful for local preparation only and is clearly NO_GO_REHEARSAL_ONLY, never upload. The command performs a clean source-only Firefox build and a separate independent rebuild from the exact source ZIP; archived output must match every runtime byte. See [source instructions](../AMO_FIREFOX_SOURCE_BUILD.md) and [AMO source requirements](https://extensionworkshop.com/documentation/publish/source-code-submission/). Source contains no research files, raw corpora/training data, closed tests, profiles or credentials. Signed AMO upload/publication not part of this engineering task.

**Deferred v1.1:** Chromium/CWS, broader optional network diagnostics, optional locales/editor enhancements; do not defer any mandatory safety, rights or store disclosure criterion for the features actually shipped.
