# Независимая сверка агентских результатов — 24.12.2026

База документации: интеграционный кандидат `975700cb65f792a47106016727084beac2589749`. Это отдельная запись проверки, не объединение веток, не приёмка релиза. Производственные файлы не изменены.

## G1–G3: native corpus pipeline

[Результат локального агента `fddb5838`](https://github.com/Qrandy1/T9/blob/fddb5838b50336ae38fb08ba83fc6c5b9f7736de/docs/CLEAN_CORPUS_NATIVE_PIPELINE_REPORT.md). Независимый чистый sparse clone точного SHA, Python `unittest`: 42 tests, 41 PASS, 1 platform skip. Два запуска всех адаптеров на синтетических данных с PYTHONHASHSEED=1/842 дали одни и те же 254 accepted, 2 rejected, train191/validation63 и хэши, совпадающие с отчётом: receipt `49344a3c363f7257f9f67e372274f3fedde4e3e433595cc4e56f6118f70ea070`, G1 `ea525476438faa49ed7f4063ffe114be090ee3f701e71e0adaad52d3da2744c5`, train `859a818812c397fe6f02babb5bfbe05de00cce51324354545ec23870439543ec`, validation `779237e9a049cdc806066168c36e57eed9c92b4f9135737a93c93c1844fd0820`, T9NG `705c51457de3177b10df64372f4d9330b74b65d0af297d34fdb994972bb26b62`. Агент сообщил масштабный synthetic run 100k документов, 3.2M токенов; отдельно не повторён.

**Открытый gate реального пилота.** [Согласованный G0 packet](https://github.com/Qrandy1/T9/blob/306672d0b8dd4139207ccb7037d3dd131e8629c7/docs/CLEAN_CORPUS_G0_FIRST_SOURCE_PACKET.md), [официальный формат](https://tatoeba.org/en/downloads). Три независимых синтетических диагностики с пересчитанными manifest, snapshot и scope:
- контрольная трёхколоночная схема: 2 accepted / 2 rejected;
- корректная вымышленная запись с четвёртым полем даты: `unexpected TSV column count or embedded tab` (intake.py:544–573);
- отдельные RU/EN base members вместо единого base, все файлы заново привязаны к SHA: `source member inventory: unexpected/missing fields` (intake.py:37–39);
- неизвестная база `\\N`: `ambiguous or unknown sentences_base encoding` и отказ всего запуска, тогда как G0 требует построчного отклонения неизвестного основания.

При каждом отказе output отсутствует, fail-closed работает. `run_native.py:74–86` принимает лишь synthetic mode. Это намеренное ограничение прототипа, а не правовой дефект. Реальный режим должен отдельно валидировать ровно четыре одобренных ресурса, метаданные даты, глобальные конфликтующие ID, detached receipts, лимит 0.25M train lexical tokens на язык, запрет обучения, морфологии и дистрибуции; не маскировать реальный вход как synthetic. До независимой проверки publisher-shaped synthetic fixtures реальных файлов не загружали. Не закрывать P0-04.

## C2: egress observatory

[Отчёт `44d9793f`](https://github.com/Qrandy1/T9/blob/44d9793f3473430eaa073a237f117f2d20ea7006/docs/STAGE18_5_C2_EGRESS_OBSERVATORY.md), runtime **3377cad**, НЕ `975700c`. Независимый повтор unit suite на точном SHA — **87/87 JS**, **10/10 Python**, включая отдельную реальную локальную synthetic TCP/UDP calibration: held TCP/UDP observed, short TCP missed, wrong tuple missed. Браузерные/ETW результаты здесь оценены по опубликованным отчётам, не повторены мной в этой серии.

Агент сохранил ранние FAIL и raw unknown, уточнил NetLog/ETW и native Firefox evidence. В corrected Chromium 90/90 CONNECT связаны точными tuple и graph с annotation autofill_query, 243/243 успешных наблюдаемых TCP tuples сопоставлены с независимым OS metadata lower-tier (строгий connid 0); 3 unparsed closed zero bytes; 24/24 real workflows, 12/12 controls + direct controls. Firefox 24/24 workflows, 12/12 controls; 46 CONNECT, 16 exact system principal, 30 unresolved до установки temporary add-on; polling максимальный gap 718 ms; нет полной UDP/DNS/ранней атрибуции. Ни одной подтверждённой внешней HTTP(S) попытки T9 в наблюдавшихся сценариях. **C2 PARTIAL, не PASS**. Повторить на окончательном объединённом SHA с точными inventory bindings; не утверждать универсальное отсутствие данных в сети.

## Состояние интеграции

Миграция и 18.5-A2 уже проверены на `975700c`: 45/45 Node, native migration 5/5, Chromium и Firefox A2/A3; см. [отчёт](STAGE18_5_A2_MIGRATION_INTEGRATION.md). Ветка work не менялась. В момент проверки не обнаружены ожидаемые удалённые refs learning-durability/minimum-permissions; это не доказывает, что агенты не завершили локальную работу. Получить их фактические SHA/refs, оценить отдельно. E4 продолжается отдельно. Ни одна новая исследовательская ветка здесь не объединена с production или work.
