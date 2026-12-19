  /**
   * Конвейер именованных скореров ядра T9.
   * Каждый скорер — объект `{ id, pipeline, stage, score(cand, ctx) -> delta }`,
   * зарегистрированный в упорядоченном списке.
   * Параметр `ctx.disabledScorers` используется исключительно в тестовом/абляционном режиме.
   */

  const SCORER_REGISTRY = [];

  function normalizeDisabledScorers(raw) {
    if (!raw) return null;
    if (raw instanceof Set) {
      return raw.size > 0 ? raw : null;
    }
    if (Array.isArray(raw)) {
      if (raw.length === 0) return null;
      const set = new Set();
      for (let i = 0; i < raw.length; i += 1) {
        const id = String(raw[i] || '').trim();
        if (id) set.add(id);
      }
      return set.size > 0 ? set : null;
    }
    if (typeof raw === 'object') {
      const keys = Object.keys(raw);
      if (keys.length === 0) return null;
      const set = new Set();
      for (let i = 0; i < keys.length; i += 1) {
        if (raw[keys[i]]) set.add(keys[i]);
      }
      return set.size > 0 ? set : null;
    }
    if (typeof raw === 'string' && raw.trim()) {
      return new Set([raw.trim()]);
    }
    return null;
  }

  function isScorerDisabled(disabledSet, id) {
    return Boolean(disabledSet && disabledSet.has(id));
  }

  function registerPipelineScorers(pipeline, scorers) {
    if (!Array.isArray(scorers)) return scorers;
    for (let i = 0; i < scorers.length; i += 1) {
      const sc = scorers[i];
      if (!sc || !sc.id) continue;
      SCORER_REGISTRY.push({
        id: sc.id,
        pipeline: sc.pipeline || pipeline,
        stage: sc.stage || 'scoring',
        ablatable: sc.ablatable !== false,
        description: sc.description || ''
      });
    }
    return scorers;
  }

  function listRegisteredScorers() {
    return SCORER_REGISTRY.map((s) => ({ ...s }));
  }

  function runScorerPipeline(scorers, cand, ctx, disabledSet) {
    if (!disabledSet) {
      for (let i = 0; i < scorers.length; i += 1) {
        const delta = scorers[i].score(cand, ctx);
        if (delta) cand.score += delta;
      }
      return cand.score;
    }
    for (let i = 0; i < scorers.length; i += 1) {
      const sc = scorers[i];
      if (disabledSet.has(sc.id)) continue;
      const delta = sc.score(cand, ctx);
      if (delta) cand.score += delta;
    }
    return cand.score;
  }
