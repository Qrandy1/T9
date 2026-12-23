  function formatDiagBytes(bytes) {
    const val = Number(bytes) || 0;
    if (val <= 0) return '0 Б';
    if (val < 1024) return `${val} Б`;
    if (val < 1048576) return `${(val / 1024).toFixed(1)} КБ`;
    return `${(val / 1048576).toFixed(2)} МБ`;
  }

  function getActiveSuppressedEntry(orig, repl) {
    const o = String(orig || '').trim().toLowerCase();
    const r = String(repl || '').trim().toLowerCase();
    if (!o) return null;
    const map = currentSuppressedAutocorrects || {};
    const wordKey = `${o}\t*`;
    if (map[wordKey] && map[wordKey].suppressed) {
      return { key: wordKey, entry: map[wordKey] };
    }
    const pairKey = r ? `${o}\t${r}` : '';
    if (pairKey && map[pairKey] && map[pairKey].suppressed) {
      return { key: pairKey, entry: map[pairKey] };
    }
    return null;
  }

  function renderSuppressedRules() {
    if (!suppressedRulesListEl || !suppressedRulesCountEl) return;
    const map = currentSuppressedAutocorrects || {};
    const active = [];
    let pending = 0;
    for (const key of Object.keys(map)) {
      const entry = map[key];
      if (entry && entry.suppressed && entry.original) {
        active.push({ key, ...entry });
      } else if (entry && entry.undoCount === 1) {
        pending += 1;
      }
    }
    active.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    suppressedRulesCountEl.textContent = 'Активных запретов — ' + active.length +
      ' · пар с одной отменой без запрета — ' + pending + '. История адаптации хранится отдельно от серии v2.';
    if (btnClearSuppressedRulesEl) btnClearSuppressedRulesEl.disabled = active.length + pending === 0;
    suppressedRulesListEl.textContent = '';

    if (active.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-row';
      li.textContent = 'Адаптивных правил подавления пока нет';
      suppressedRulesListEl.appendChild(li);
      return;
    }

    for (let i = 0; i < active.length; i += 1) {
      const rule = active[i];
      const li = document.createElement('li');
      li.className = 'list-row';

      const mainSpan = document.createElement('span');
      mainSpan.className = 'row-main';
      mainSpan.textContent =
        rule.replaced === '*'
          ? `${rule.original} → не исправлять`
          : `${rule.original} ↛ ${rule.replaced}`;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'row-meta';

      const tagSpan = document.createElement('span');
      tagSpan.className = 'row-tag';
      tagSpan.textContent =
        rule.source === 'undo'
          ? `авто · ${rule.undoCount || 2}× отм.`
          : rule.source === 'toast'
            ? 'из тоста'
            : rule.source === 'popup'
              ? 'из меню'
              : 'вручную';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-del';
      delBtn.dataset.suppressedKey = rule.key;
      delBtn.title = `Разрешить автозамену «${rule.original}»`;
      delBtn.textContent = '×';

      metaSpan.appendChild(tagSpan);
      metaSpan.appendChild(delBtn);
      li.appendChild(mainSpan);
      li.appendChild(metaSpan);
      suppressedRulesListEl.appendChild(li);
    }
  }

  function renderAutocorrectLog() {
    const total = Array.isArray(currentAutocorrectLog) ? currentAutocorrectLog.length : 0;
    let undoneCount = 0;
    for (let i = 0; i < total; i += 1) {
      if (currentAutocorrectLog[i] && currentAutocorrectLog[i].undoneByBackspace) {
        undoneCount += 1;
      }
    }
    if (diagAutocorrectSummaryEl) {
      diagAutocorrectSummaryEl.textContent = `Последние ${total} / 50 · отменено ${undoneCount}`;
    }
    renderSuppressedRules();
    if (!autocorrectLogBodyEl) return;

    const onlyUndone = Boolean(filterUndoneOnlyEl && filterUndoneOnlyEl.checked);
    const ordered = currentAutocorrectLog.slice().reverse();
    const visible = onlyUndone ? ordered.filter((item) => item && item.undoneByBackspace) : ordered;

    autocorrectLogBodyEl.textContent = '';
    if (visible.length === 0) {
      const tr = document.createElement('tr');
      tr.className = 'empty-diag-row';
      const td = document.createElement('td');
      td.colSpan = 5;
      td.textContent = onlyUndone
        ? 'Отменённых автозамен (Backspace) пока нет.'
        : 'Автозамены пока не выполнялись.';
      tr.appendChild(td);
      autocorrectLogBodyEl.appendChild(tr);
      return;
    }

    for (let i = 0; i < visible.length; i += 1) {
      const item = visible[i];
      if (!item) continue;
      const tr = document.createElement('tr');

      const origTd = document.createElement('td');
      origTd.textContent = item.original || '';

      const replTd = document.createElement('td');
      replTd.textContent = item.replaced || '';

      const prevTd = document.createElement('td');
      prevTd.textContent = item.prevWord ? item.prevWord : '—';

      const statusTd = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `diag-badge ${item.undoneByBackspace ? 'is-undone' : 'is-ok'}`;
      badge.textContent = item.undoneByBackspace ? 'Отменено Backspace'
        : item.lateEdited ? 'Поздняя правка (≤10 с)' : 'Без отмены Backspace';
      statusTd.appendChild(badge);

      const actionTd = document.createElement('td');
      const activeRule = getActiveSuppressedEntry(item.original, item.replaced);
      const actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = activeRule ? 'diag-action-btn is-suppressed' : 'diag-action-btn';
      actBtn.dataset.original = item.original || '';
      actBtn.dataset.replaced = item.replaced || '';
      actBtn.dataset.suppressedKey = activeRule ? activeRule.key : '';
      actBtn.textContent = activeRule ? 'Разрешить' : 'Не исправлять';
      actionTd.appendChild(actBtn);

      tr.appendChild(origTd);
      tr.appendChild(replTd);
      tr.appendChild(prevTd);
      tr.appendChild(statusTd);
      tr.appendChild(actionTd);
      autocorrectLogBodyEl.appendChild(tr);
    }
  }

  function renderSemanticDiagStatus(res) {
    if (!diagSemanticEl) return;
    const semEnabled = currentSettings.semanticRerank !== false;
    const vecs = res ? Number(res.semanticVectorsCount) || 0 : 0;
    if (!semEnabled) {
      diagSemanticEl.textContent =
        vecs > 0 ? `выключено (${vecs.toLocaleString('ru-RU')} вект.)` : 'выключено в настройках';
      return;
    }
    if (!res) {
      diagSemanticEl.textContent = '—';
      return;
    }
    if (vecs <= 0) {
      diagSemanticEl.textContent = 'не загружена';
      return;
    }
    const ruV = Number(res.semanticRuVectors) || 0;
    const enV = Number(res.semanticEnVectors) || 0;
    const semDim = Number(res.semanticDim) || 0;
    const semBytes = Number(res.semanticBytes) || 0;
    const sizeNote = semBytes > 0 ? `${formatDiagBytes(semBytes)} · ` : '';
    const dimNote = semDim > 0 ? `, dim=${semDim}` : '';
    const modelNote = res.semanticSource === 'neural_lm' ? ' · neural_lm' : '';
    const srcNote = res.semanticLoadedFromCache ? 'IDB' : 'gz';
    diagSemanticEl.textContent = `${sizeNote}${vecs.toLocaleString('ru-RU')} вект. (RU ${ruV.toLocaleString('ru-RU')} / EN ${enV.toLocaleString('ru-RU')}${dimNote})${modelNote} · ${srcNote}`;
  }

  function renderRuMorphDiagStatus(res) {
    if (!diagRuMorphEl) return;
    if (!res) {
      diagRuMorphEl.textContent = '—';
      return;
    }
    const nouns = Number(res.ruMorphNounCount) || 0;
    const adjs = Number(res.ruMorphAdjCount) || 0;
    const verbStems = Number(res.ruMorphVerbStemCount) || 0;
    if (nouns <= 0 && adjs <= 0 && verbStems <= 0) {
      diagRuMorphEl.textContent = 'не загружен';
      return;
    }
    const morphBytes = Number(res.ruMorphBytes) || 0;
    const sizeNote = morphBytes > 0 ? `${formatDiagBytes(morphBytes)} · ` : '';
    const srcNote = res.ruMorphLoadedFromCache ? 'IDB' : 'файл';
    diagRuMorphEl.textContent = `${sizeNote}${nouns.toLocaleString('ru-RU')} сущ. / ${adjs.toLocaleString('ru-RU')} прил. / ${verbStems.toLocaleString('ru-RU')} осн. гл. · ${srcNote}`;
  }

  function renderNeuralDiagStatus(res) {
    if (!diagNeuralEl) return;
    const neuralEnabled = currentSettings.neuralRerank !== false;
    const vocab = res ? Number(res.neuralVocabSize) || 0 : 0;
    if (!neuralEnabled) {
      diagNeuralEl.textContent =
        vocab > 0 ? `выключено (${vocab.toLocaleString('ru-RU')} слов)` : 'выключено в настройках';
      return;
    }
    if (!res) {
      diagNeuralEl.textContent = '—';
      return;
    }
    if (vocab <= 0) {
      diagNeuralEl.textContent = 'не загружен';
      return;
    }
    const dim = Number(res.neuralDim) || 0;
    const neuralBytes = Number(res.neuralBytes) || 0;
    const sizeNote = neuralBytes > 0 ? `${formatDiagBytes(neuralBytes)} · ` : '';
    const dimNote = dim > 0 ? `dim=${dim} · ` : '';
    const srcNote = res.neuralLoadedFromCache ? 'IDB' : 'файл';
    diagNeuralEl.textContent = `${sizeNote}${vocab.toLocaleString('ru-RU')} слов · ${dimNote}${srcNote}`;
  }

  function renderSemanticGate(gate) {
    const volume = document.getElementById('diag-gate-volume');
    const undo = document.getElementById('diag-gate-undo');
    const late = document.getElementById('diag-gate-late');
    if (!gate || !gate.comparable || gate.seriesVersion !== 2) {
      volume.textContent = 'Нет данных серии v2';
      undo.textContent = late.textContent = '—';
      return;
    }
    const { eligibleApplied: n, undone, lateEdited, minRequiredApplied, maxRevertRate } = gate;
    const status = ok => ok ? 'выполнено' : 'не выполнено';
    const share = count => {
      if (!n) return 'нет данных';
      const percent = 100 * count / n;
      const digits = count / n < maxRevertRate && percent.toFixed(1) === (100 * maxRevertRate).toFixed(1) ? 3 : 1;
      return count + '/' + n + ' (' + percent.toFixed(digits).replace('.', ',') + '%)';
    };
    volume.textContent = 'Автозамены ' + n + '/' + minRequiredApplied + ' · ' + status(n >= minRequiredApplied);
    undo.textContent = 'Отмены Backspace ' + share(undone) + ' · нужно < ' + maxRevertRate * 100 +
      '% · ' + status(n > 0 && undone / n < maxRevertRate);
    late.textContent = 'Поздние правки за 10 с — ' + lateEdited + ' · вместе с отменами ' + share(undone + lateEdited);
  }

  function renderUsageMetricsDiag(metrics) {
    renderSemanticGate(metrics && metrics.semanticGate);
    if (!diagUsageEl) return;
    if (!metrics || typeof metrics !== 'object') {
      diagUsageEl.textContent = 'Accept: — · Автозамены (без сниппетов): — · Поздн. (≤10 с): —';
      if (diagUsageSubEl) {
        diagUsageSubEl.textContent = 'пока нет данных (счётчики не накапливаются в инкогнито)';
      }
      return;
    }

    const sug = metrics.suggestions || {};
    const shown = Number(sug.shown) || 0;
    const rank1 = Number(sug.acceptedRank1) || 0;
    const rank2 = Number(sug.acceptedRank2) || 0;
    const rank3p = Number(sug.acceptedRank3Plus) || 0;
    const accepted = Number(sug.acceptedTotal) || (rank1 + rank2 + rank3p);
    const dismissed = Number(sug.dismissed) || 0;

    const acTotals = metrics.autocorrectTotals || {};
    const byType = metrics.autocorrect || {};
    // Основная доля отмен считается СТРОГО по автозаменам без сниппетов и пунктуации (D3).
    const coreApplied =
      acTotals.nonSnippetApplied !== undefined
        ? Number(acTotals.nonSnippetApplied) || 0
        : Number(acTotals.coreApplied) || 0;
    const coreUndone =
      acTotals.nonSnippetUndone !== undefined
        ? Number(acTotals.nonSnippetUndone) || 0
        : Number(acTotals.coreUndone) || 0;
    const coreLateEdited =
      acTotals.nonSnippetLateEdited !== undefined
        ? Number(acTotals.nonSnippetLateEdited) || 0
        : Number(acTotals.coreLateEdited) || 0;

    const snippetRow = byType.snippet || { applied: acTotals.snippetApplied || 0, undone: acTotals.snippetUndone || 0, lateEdited: acTotals.snippetLateEdited || 0 };
    const punctRow = byType.punctuation || { applied: acTotals.punctuationApplied || 0, undone: acTotals.punctuationUndone || 0, lateEdited: acTotals.punctuationLateEdited || 0 };

    const acceptStr = shown > 0 ? `${((accepted / shown) * 100).toFixed(1)}% (${accepted}/${shown})` : '—';
    const revertStr = coreApplied > 0 ? `${((coreUndone / coreApplied) * 100).toFixed(1)}% (${coreUndone}/${coreApplied})` : '—';
    const editCombined = coreUndone + coreLateEdited;
    const editStr = coreApplied > 0 ? `${((editCombined / coreApplied) * 100).toFixed(1)}% (${editCombined}/${coreApplied})` : '—';

    diagUsageEl.textContent = `Accept: ${acceptStr} · Revert BS: ${revertStr} · BS + поздн. (≤10 с): ${editStr}`;

    if (diagUsageSubEl) {
      const parts = [];
      parts.push(`ранги ${rank1}/${rank2}/${rank3p} · закрыто ${dismissed}`);

      const src = metrics.sources || {};
      const srcParts = [];
      for (const k of ['neural', 'ngram', 'morph', 'userDict', 'session']) {
        const v = Number(src[k]) || 0;
        if (v > 0) srcParts.push(`${k}:${v}`);
      }
      if (src.unknown) srcParts.push('неизвестно ' + src.unknown);
      for (const [type, label] of [['inline', 'Ghost в строке'], ['chip', 'Ghost рядом'], ['popup', 'Плашка']]) {
        const row = metrics.views?.[type];
        if (row && row.shown) {
          parts.push(label + ' — показов ' + row.shown + ', принято ' + row.accepted +
            ', закрыто ' + row.closed + ', продолжили ввод ' + row.continued);
        }
      }
      if (srcParts.length > 0) {
        parts.push(`источники ${srcParts.join(', ')}`);
      }

      const typeParts = [];
      for (const t of ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph']) {
        const row = byType[t];
        if (!row) continue;
        const a = Number(row.applied) || 0;
        const u = Number(row.undone) || 0;
        const le = Number(row.lateEdited) || 0;
        if (a > 0 || u > 0 || le > 0) {
          typeParts.push(le > 0 ? `${t} ${u}/${a} (поздн. ${le})` : `${t} ${u}/${a}`);
        }
      }
      if (typeParts.length > 0) {
        parts.push(`автозамены: ${typeParts.join(', ')}`);
      }

      const snA = Number(snippetRow.applied) || 0;
      const snU = Number(snippetRow.undone) || 0;
      if (snA > 0 || snU > 0) {
        parts.push(`сниппеты ${snU}/${snA}`);
      }

      const puA = Number(punctRow.applied) || 0;
      const puU = Number(punctRow.undone) || 0;
      const puL = Number(punctRow.lateEdited) || 0;
      if (puA > 0 || puU > 0 || puL > 0) {
        parts.push(puL > 0 ? `пунктуация ${puU}/${puA} (поздн. ${puL})` : `пунктуация ${puU}/${puA}`);
      }

      if (coreLateEdited > 0) {
        parts.push(`поздн. правки ${coreLateEdited}`);
      }

      const lat = metrics.latency || {};
      const latParts = [];
      if (lat.engine && (Number(lat.engine.count) || 0) > 0) {
        latParts.push(`движок p50 ${lat.engine.p50Label || '—'}/p95 ${lat.engine.p95Label || '—'} (n=${lat.engine.count})`);
      }
      if (lat.client && (Number(lat.client.count) || 0) > 0) {
        latParts.push(`ответ p50 ${lat.client.p50Label || '—'}/p95 ${lat.client.p95Label || '—'} (n=${lat.client.count})`);
      }
      if (lat.ready && (Number(lat.ready.count) || 0) > 0) {
        latParts.push(`готовн. p50 ${lat.ready.p50Label || '—'}/p95 ${lat.ready.p95Label || '—'}`);
      }
      if (lat.render && (Number(lat.render.count) || 0) > 0) {
        latParts.push(`отобр. p50 ${lat.render.p50Label || '—'}/p95 ${lat.render.p95Label || '—'}`);
      }
      if (latParts.length > 0) {
        parts.push(`задержки: ${latParts.join('; ')}`);
      } else if ((Number(lat.count) || 0) > 0) {
        parts.push(`задержка p50 ${lat.p50Label || '—'} / p95 ${lat.p95Label || '—'}`);
      }

      diagUsageSubEl.textContent = parts.join(' · ');
    }
  }

  function renderDiagnostics(res) {
    if (!res || !res.ok) return;
    lastDiagStats = res;
    if (diagLoadTimeEl) {
      const loadMs = Math.round(Number(res.loadTimeMs) || 0);
      const decompMs = Math.round(Number(res.decompressMs) || 0);
      const srcNote = res.loadedFromCache ? `из кэша IDB · ${decompMs} мс` : `распак. ${decompMs} мс`;
      diagLoadTimeEl.textContent = `${loadMs} мс (${srcNote})`;
    }
    if (diagDbSizeEl) {
      const totalBytes =
        (Number(res.dictBytes) || 0) +
        (Number(res.ngramsBytes) || 0) +
        (Number(res.semanticBytes) || 0) +
        (Number(res.ruMorphBytes) || 0) +
        (Number(res.neuralBytes) || 0);
      const sizeStr = totalBytes > 0 ? `${formatDiagBytes(totalBytes)} · ` : '';
      const ngramKeys = (Number(res.corpusBigramKeys) || 0) + (Number(res.corpusTrigramKeys) || 0);
      const ngramNote = ngramKeys > 0 ? ` · N-грамм: ${ngramKeys.toLocaleString('ru-RU')}` : '';
      diagDbSizeEl.textContent = `${sizeStr}${(res.totalWords || 0).toLocaleString('ru-RU')} слов${ngramNote}`;
    }
    renderSemanticDiagStatus(res);
    renderRuMorphDiagStatus(res);
    renderNeuralDiagStatus(res);
    if (diagSymSpellEl) {
      if (res.symSpellReady) {
        const cpuMs = Math.round(Number(res.symSpellCpuMs || res.symSpellTimeMs) || 0);
        diagSymSpellEl.textContent = `${cpuMs} мс · ${(res.del1Keys || 0).toLocaleString('ru-RU')} ключей`;
      } else {
        const pct = Math.round((Number(res.symSpellProgress) || 0) * 100);
        diagSymSpellEl.textContent = res.symSpellHotReady
          ? `горячее ядро готово · ${pct}%…`
          : `сборка ${pct}%…`;
      }
    }
    if (diagAvgPingEl) {
      const samples = (Number(res.pingSampleCount) || 0) + (Number(res.engineSampleCount) || 0);
      if (samples > 0) {
        const pingStr = Number(res.avgPingMs || 0).toFixed(2);
        const engStr = Number(res.avgEngineMs || 0).toFixed(2);
        diagAvgPingEl.textContent = `${pingStr} мс (движок ${engStr} мс)`;
      } else {
        diagAvgPingEl.textContent = 'нет замеров';
      }
    }
    if (diagCacheStatsEl) {
      const cs = res.cacheStats || {};
      const total = (Number(cs.hits) || 0) + (Number(cs.misses) || 0);
      const ratePct = total > 0 ? Number(cs.hitRate || 0).toFixed(1) : '0.0';
      diagCacheStatsEl.textContent = `${ratePct}% (${cs.size || 0} / ${cs.capacity || 1500})`;
    }
    if (Array.isArray(res.autocorrectLog)) {
      currentAutocorrectLog = res.autocorrectLog;
    }
    if (isPlainObject(res.suppressedAutocorrects)) {
      currentSuppressedAutocorrects = res.suppressedAutocorrects;
    }
    if (isPlainObject(res.typingStats)) {
      currentTypingStats = res.typingStats;
    }
    if (isPlainObject(res.usageMetrics)) {
      currentUsageMetrics = res.usageMetrics;
    }
    renderAutocorrectLog();
    renderTypingStats(currentTypingStats);
    renderUsageMetricsDiag(currentUsageMetrics);
  }

  const HEATMAP_LAYOUTS = {
    ru: [
      ['ё', 'й', 'ц', 'у', 'к', 'е', 'н', 'г', 'ш', 'щ', 'з', 'х', 'ъ'],
      ['ф', 'ы', 'в', 'а', 'п', 'р', 'о', 'л', 'д', 'ж', 'э'],
      ['я', 'ч', 'с', 'м', 'и', 'т', 'ь', 'б', 'ю']
    ],
    en: [
      ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
      ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
      ['z', 'x', 'c', 'v', 'b', 'n', 'm']
    ]
  };

  function renderKeyboardHeatmap(stats) {
    if (!keyboardHeatmapEl) return;
    const rows = HEATMAP_LAYOUTS[activeHeatmapLayout] || HEATMAP_LAYOUTS.ru;
    const keyMisses = stats && isPlainObject(stats.keyMisses) ? stats.keyMisses : {};

    if (btnHeatmapRuEl) btnHeatmapRuEl.classList.toggle('is-active', activeHeatmapLayout === 'ru');
    if (btnHeatmapEnEl) btnHeatmapEnEl.classList.toggle('is-active', activeHeatmapLayout === 'en');

    let maxOnLayout = 0;
    let totalOnLayout = 0;
    let topKey = '';
    for (let r = 0; r < rows.length; r += 1) {
      for (let c = 0; c < rows[r].length; c += 1) {
        const ch = rows[r][c];
        const cnt = keyMisses[ch] && Number(keyMisses[ch].count) ? Number(keyMisses[ch].count) : 0;
        totalOnLayout += cnt;
        if (cnt > maxOnLayout) {
          maxOnLayout = cnt;
          topKey = ch;
        }
      }
    }

    keyboardHeatmapEl.textContent = '';
    for (let r = 0; r < rows.length; r += 1) {
      const rowEl = document.createElement('div');
      rowEl.className = 'kb-row';
      for (let c = 0; c < rows[r].length; c += 1) {
        const ch = rows[r][c];
        const info = keyMisses[ch];
        const cnt = info && Number(info.count) ? Number(info.count) : 0;
        let heat = 0;
        if (cnt > 0 && maxOnLayout > 0) {
          const ratio = cnt / maxOnLayout;
          heat = ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.2 ? 2 : 1;
        }

        const keyEl = document.createElement('div');
        keyEl.className = 'kb-key';
        keyEl.dataset.key = ch;
        keyEl.dataset.heat = String(heat);

        let titleText = `Клавиша «${ch.toUpperCase()}»: ${cnt} промахов`;
        if (cnt > 0 && info && isPlainObject(info.wrong)) {
          const wrongPairs = Object.keys(info.wrong)
            .map((wk) => ({ key: wk, count: Number(info.wrong[wk]) || 0 }))
            .filter((item) => item.count > 0)
            .sort((a, b) => b.count - a.count)
            .slice(0, 3)
            .map((item) => `${item.key === '_omit' ? 'пропуск' : item.key.toUpperCase()} (${item.count})`);
          if (wrongPairs.length > 0) {
            titleText += ` · вместо неё: ${wrongPairs.join(', ')}`;
          }
        }
        keyEl.title = titleText;

        const lblSpan = document.createElement('span');
        lblSpan.className = 'kb-label';
        lblSpan.textContent = ch.toUpperCase();
        keyEl.appendChild(lblSpan);

        if (cnt > 0) {
          const cntSpan = document.createElement('span');
          cntSpan.className = 'kb-count';
          cntSpan.textContent = cnt > 99 ? '99+' : String(cnt);
          keyEl.appendChild(cntSpan);
        }

        rowEl.appendChild(keyEl);
      }
      keyboardHeatmapEl.appendChild(rowEl);
    }

    if (heatmapSummaryEl) {
      if (totalOnLayout > 0) {
        heatmapSummaryEl.textContent = `Промахов в раскладке (${activeHeatmapLayout.toUpperCase()}): ${totalOnLayout} · чаще всего: «${topKey.toUpperCase()}» (${maxOnLayout})`;
      } else {
        heatmapSummaryEl.textContent = `Промахов в раскладке (${activeHeatmapLayout.toUpperCase()}) пока не зафиксировано`;
      }
    }
    renderPersonalHeatmapStatus(stats);
  }

  function renderPersonalHeatmapStatus(stats) {
    if (!heatmapEngineStatusEl) return;
    const activePairs =
      stats && typeof stats.personalKeyActivePairs === 'number'
        ? Math.max(0, Math.round(stats.personalKeyActivePairs))
        : 0;
    const adaptiveOn = currentSettings.adaptiveAutocorrect !== false;
    if (!adaptiveOn) {
      heatmapEngineStatusEl.classList.remove('is-active');
      heatmapEngineStatusEl.textContent =
        activePairs > 0
          ? `Персональная модель отключена (выключено «Адаптивное автоисправление» · обучено ${pluralize(activePairs, 'пара клавиш', 'пары клавиш', 'пар клавиш')})`
          : 'Персональная модель отключена (выключено «Адаптивное автоисправление»)';
    } else if (activePairs > 0) {
      heatmapEngineStatusEl.classList.add('is-active');
      heatmapEngineStatusEl.textContent = `Активно в движке: ${pluralize(activePairs, 'пара клавиш', 'пары клавиш', 'пар клавиш')}`;
    } else {
      heatmapEngineStatusEl.classList.remove('is-active');
      heatmapEngineStatusEl.textContent =
        'Активно в движке: 0 пар клавиш (активация от 3 устойчивых промахов)';
    }

    if (heatmapPairsListEl) {
      const pairs = stats && Array.isArray(stats.personalKeyPairs) ? stats.personalKeyPairs : [];
      heatmapPairsListEl.textContent = '';
      heatmapPairsListEl.hidden = pairs.length === 0;
      heatmapPairsListEl.classList.toggle('is-disabled', !adaptiveOn);

      const maxVisible = Math.min(pairs.length, 16);
      for (let i = 0; i < maxVisible; i += 1) {
        const pair = pairs[i];
        if (!pair || !pair.expected || !pair.typed) continue;

        const li = document.createElement('li');
        li.className = 'heatmap-pair-chip';

        const lbl = document.createElement('span');
        const discStr = Number(pair.discount || 0).toFixed(2);
        lbl.textContent =
          pair.kind === 'omit'
            ? `пропуск ${String(pair.expected).toUpperCase()} (−${discStr})`
            : `${String(pair.typed).toUpperCase()} → ${String(pair.expected).toUpperCase()} (−${discStr})`;

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'heatmap-pair-del';
        delBtn.dataset.typed = pair.typed;
        delBtn.dataset.expected = pair.expected;
        delBtn.title = 'Сбросить эту пару';
        delBtn.textContent = '×';

        li.appendChild(lbl);
        li.appendChild(delBtn);
        heatmapPairsListEl.appendChild(li);
      }
    }
  }

  function renderSpeedPeriod(el, speed) {
    if (!speed) {
      el.textContent = 'Пока нет замеров';
      return;
    }
    const seconds = Math.round(speed.activeMs / 1000);
    const rate = key => speed.activeMs
      ? speed[key + 'Cpm'] + ' зн/мин · ' + speed[key + 'Wpm'].toLocaleString('ru-RU') + ' WPM'
      : '—';
    el.textContent = [
      'Активное время ' + Math.floor(seconds / 60) + ' мин ' + seconds % 60 + ' с',
      'Вручную ' + speed.manual + ' зн. · ' + rate('manual'),
      'Итого ' + speed.output + ' зн. · ' + rate('output'),
      'Из подсказок ' + speed.suggested + ' зн.'
    ].join('\n');
  }

  function renderTypingStats(stats) {
    const s = stats && typeof stats === 'object' ? stats : null;
    const today = (s && s.today) || { corrections: 0, suggestions: 0, charsSaved: 0 };
    const week = (s && s.last7Days) || { corrections: 0, suggestions: 0, charsSaved: 0 };
    const all = (s && s.allTime) || { corrections: 0, suggestions: 0, charsSaved: 0, undos: 0 };
    renderSpeedPeriod(document.getElementById('speed-today'), today.speed);
    renderSpeedPeriod(document.getElementById('speed-week'), week.speed);
    const avgCpm = week.speed?.activeMs ? week.speed.manualCpm : (s && Number(s.avgCpm)) || 0;
    const speedSamples = (s && Number(s.speedSamplesCount)) || 0;

    if (statTodayValEl) {
      statTodayValEl.textContent = String((today.corrections || 0) + (today.suggestions || 0));
    }
    if (statTodaySubEl) {
      statTodaySubEl.textContent = `испр. ${today.corrections || 0} · подск. ${today.suggestions || 0}`;
    }
    if (statWeekValEl) {
      statWeekValEl.textContent = String((week.corrections || 0) + (week.suggestions || 0));
    }
    if (statWeekSubEl) {
      statWeekSubEl.textContent = `испр. ${week.corrections || 0} · подск. ${week.suggestions || 0}`;
    }
    if (statAllValEl) {
      statAllValEl.textContent = String((all.corrections || 0) + (all.suggestions || 0));
    }
    if (statAllSubEl) {
      statAllSubEl.textContent = `сэкономлено ~${(all.charsSaved || 0).toLocaleString('ru-RU')} симв.`;
    }
    if (statSpeedValEl) {
      statSpeedValEl.textContent = avgCpm > 0 ? `${avgCpm} зн/мин` : '—';
    }
    if (statSpeedSubEl) {
      statSpeedSubEl.textContent =
        week.speed?.activeMs ? 'вручную за 7 дней' : speedSamples > 0
          ? `замеров: ${speedSamples} (скольз. окно)`
          : 'наберите серию текста';
    }

    renderKeyboardHeatmap(s);

    if (!topTyposListEl) return;
    const topTypos = s && Array.isArray(s.topTypos) ? s.topTypos : [];
    topTyposListEl.textContent = '';

    if (topTypos.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-row';
      li.textContent = 'Частых опечаток пока не накопилось';
      topTyposListEl.appendChild(li);
      return;
    }

    for (let i = 0; i < topTypos.length; i += 1) {
      const item = topTypos[i];
      if (!item) continue;
      const li = document.createElement('li');
      li.className = 'list-row';

      const mainSpan = document.createElement('span');
      mainSpan.className = 'row-main';
      mainSpan.textContent = `${i + 1}. ${item.original} → ${item.replaced}`;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'row-meta';
      const tagSpan = document.createElement('span');
      tagSpan.className = 'row-tag';
      tagSpan.textContent = `${item.count || 0}×`;
      metaSpan.appendChild(tagSpan);

      li.appendChild(mainSpan);
      li.appendChild(metaSpan);
      topTyposListEl.appendChild(li);
    }
  }

  function fetchStats(overrideLangIds) {
    if (!chrome.runtime || !chrome.runtime.sendMessage) return;
    if (symSpellPollTimer) {
      clearTimeout(symSpellPollTimer);
      symSpellPollTimer = null;
    }
    try {
      const msg = { type: 'T9_STATS' };
      if (Array.isArray(overrideLangIds)) {
        msg.enabledLanguages = overrideLangIds;
      }
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          if (statsSummaryEl) statsSummaryEl.textContent = 'Системный словарь загружен';
          return;
        }
        currentLangCounts = res.langCounts && typeof res.langCounts === 'object' ? res.langCounts : {};
        const parts = [];
        for (let i = 0; i < LANGUAGES_LIST.length; i += 1) {
          const lang = LANGUAGES_LIST[i];
          const count = currentLangCounts[lang.id];
          if (typeof count === 'number' && count > 0) {
            parts.push(`${lang.shortLabel || lang.id.toUpperCase()}: ${count.toLocaleString('ru-RU')}`);
          }
        }
        const langsDetail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
        if (statsSummaryEl) {
          const triNote = res.corpusTrigramKeys
            ? ` · триграмм: ${res.corpusTrigramKeys.toLocaleString('ru-RU')}`
            : '';
          statsSummaryEl.textContent = `В базе ${res.totalWords.toLocaleString('ru-RU')} слов${langsDetail} · биграмм: ${res.bigramCount || 0}${triNote}`;
        }
        renderDiagnostics(res);
        renderLanguages();
        if (!res.symSpellReady) {
          symSpellPollTimer = setTimeout(() => {
            symSpellPollTimer = null;
            fetchStats(overrideLangIds);
          }, 350);
        }
      });
    } catch (_) {
      if (statsSummaryEl) statsSummaryEl.textContent = 'Системный словарь';
    }
  }

