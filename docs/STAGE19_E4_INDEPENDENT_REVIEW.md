# E4 независимая оценка (24.12.2026)

Проверен точный [29f7ea5573f647958470a2079c169aada0431a2a](https://github.com/Qrandy1/T9/commit/29f7ea5573f647958470a2079c169aada0431a2a), база a7f43e5. [Отчёт автора](https://github.com/Qrandy1/T9/blob/29f7ea5573f647958470a2079c169aada0431a2a/STAGE19_E4_OPTIMIZATION_REPORT.md). Независимый чистый clone и node tests/test_stage19_e4_perf.js: все три группы PASS. Автор: тот же Windows CPU, 7 повтора, итоговый cold-context RU 82.30→47.94 ms, p95 160.40→65.90; EN 35.39→22.16 ms; чередующийся cold start 2236→1892 ms, RU parse 352→209 ms. Snapshot MATCH, 112/112 +121/121, нулевые FP; Node 45/46 (Windows symlink EPERM), реальный Chromium PASS. Не подтверждал эти временные выигрыши на другом CPU. Full E3 stopped MV3 465.59→561.90 ms (+20.7%); требуется повтор A/B, нельзя считать доказанно шумом или регрессией. Нет Firefox E4 и keydown-to-Ghost paint.

## Подтверждённый новый блокер изоляции 18.5-B

`src/engine/04c_neural_reranker.js`: neuralGetPrefixBucket записывает только запрошенный префикс в model.ruByPrefix1/2/enByPrefix1/2 (включая negative null); neuralEnsureSemanticInvCen меняет readiness отдельных строк. `src/background/01_state_and_caches.js:447` runWithIncognitoOverrides свопает ctxCache, kvCache, scratch, морфологические и semantic row/domain caches, но не новые prefix fields и semantic view _ruIso/_enIso.

На неизменённом bundle 29f7ea5 воспроизведено в существующем background VM harness `tests/test_background_private_isolation.js` с настоящими packaged model/data, синтетическими sender/вводом, без реального аккаунта. Добавлен отдельный диагностический локальный вызов, production не модифицировался:

```js
const w = createWorker({ enabled:true, learningEnabled:true, adaptiveAutocorrect:true });
await w.send(sender(1,false), {type:'T9_QUERY',prefix:'прог',prevWord:'сформировать',limit:5,waitSymSpell:true,neuralRerank:true});
const snap = () => w.eval(`JSON.stringify({
  bucket:neuralLm.ruByPrefix2 ? [...neuralLm.ruByPrefix2.keys()] : null,
  ruRows:semanticEmbeddings._ruIso ? Array.from(semanticEmbeddings._ruIso.invCen).filter(x=>x!==0).length : null
})`);
const before=snap();
const res=await w.send(sender(9,true), {type:'T9_QUERY',prefix:'ко',prevWord:'сформировать',limit:5,neuralRerank:true,semanticRerank:true});
w.closeTab(9);
const after=snap();
```

Actual result: private `ok=true,cached=false,suggestions=5`; normal state before `{bucket:null,ruRows:21}`; after private close `{bucket:["ко"],ruRows:46}`. Private query prefix and accessed row readiness remain in ordinary model memory. No evidence of network or disk exposure; this specifically violates B1 no residual private query-context state. Old B1 snapshot excludes these newly query-dependent fields. Both H1/H2 affected, not reason to discard H3 or proven quality benefit.

**Decision:** E4 performance candidate useful but integration blocked pending scoped isolation correction (positive/negative RU/EN prefixes, lazy row readiness and any associated semantic canonical caches). Preserve ordinary caches across private/no-store operations; restore on exceptions; extend existing B1 tests to new fields; repeat full Node, actual browsers, C1–C5, ranking/quality and paired stopped-worker benchmarks. No work merge until tested. No model or resource change.
