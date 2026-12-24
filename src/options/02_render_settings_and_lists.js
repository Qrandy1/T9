  function normalizeSettings(raw) {
    return SETTINGS_MOD ? SETTINGS_MOD.mergeSettings(raw) : { ...DEFAULT_SETTINGS, ...(raw || {}) };
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function pluralize(count, one, few, many) {
    const mod100 = count % 100;
    const mod10 = count % 10;
    if (mod100 >= 11 && mod100 <= 14) return `${count} ${many}`;
    if (mod10 === 1) return `${count} ${one}`;
    if (mod10 >= 2 && mod10 <= 4) return `${count} ${few}`;
    return `${count} ${many}`;
  }

  function normalizeSiteInput(raw) {
    if (SETTINGS_MOD) return SETTINGS_MOD.normalizeSitePattern(raw);
    return String(raw || '').trim().toLowerCase();
  }

  function setFeedback(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.classList.remove('is-error', 'is-ok');
    if (kind === 'error') el.classList.add('is-error');
    if (kind === 'ok') el.classList.add('is-ok');
  }

  function flashSaved() {
    if (!saveBadgeEl) return;
    saveBadgeEl.textContent = 'Сохранено';
    setTimeout(() => {
      if (saveBadgeEl) saveBadgeEl.textContent = 'Сохраняется автоматически';
    }, 1000);
  }

  function updateStorageUsage() {
    if (!storageUsageTextEl || !chrome.storage || !chrome.storage.local) return;
    if (typeof chrome.storage.local.getBytesInUse === 'function') {
      try {
        chrome.storage.local.getBytesInUse(null, (bytes) => {
          if (!chrome.runtime.lastError && typeof bytes === 'number') {
            storageUsageTextEl.textContent = `Хранилище: ${(bytes / 1024).toFixed(1)} КБ`;
          }
        });
        return;
      } catch (_) {}
    }
    chrome.storage.local.get(null, (items) => {
      const json = JSON.stringify(items || {});
      const kb = (json.length / 1024).toFixed(1);
      storageUsageTextEl.textContent = `Хранилище: ~${kb} КБ`;
    });
  }

  function storageSetChecked(patch) {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.set !== 'function') {
      return Promise.reject(new Error('Хранилище браузера недоступно'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const ok = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err || 'Ошибка записи в хранилище')));
      };
      try {
        const ret = chrome.storage.local.set(patch, () => {
          const lastErr = chrome.runtime && chrome.runtime.lastError;
          if (lastErr) fail(lastErr.message || lastErr);
          else ok();
        });
        if (ret && typeof ret.then === 'function') {
          ret.then(ok, fail);
        }
      } catch (err) {
        fail(err);
      }
    });
  }

  function storageGetChecked(keys) {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') {
      return Promise.reject(new Error('Хранилище браузера недоступно'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const ok = (items) => {
        if (settled) return;
        settled = true;
        resolve(items);
      };
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err || 'Ошибка чтения хранилища')));
      };
      try {
        const ret = chrome.storage.local.get(keys, (items) => {
          const lastErr = chrome.runtime && chrome.runtime.lastError;
          if (lastErr) fail(lastErr.message || lastErr);
          else ok(items);
        });
        if (ret && typeof ret.then === 'function') {
          ret.then(ok, fail);
        }
      } catch (err) {
        fail(err);
      }
    });
  }

  let policyToken = '';
  function renderWordStoragePolicy() {
    if (!optStoreOriginalWordsEl || !wordStorageStatusEl) return;
    optStoreOriginalWordsEl.checked = currentStoreOriginalWords === true;
    optStoreOriginalWordsEl.disabled = wordStorageBusy || currentStoreOriginalWords === null;
    if (btnRefreshWordStorageEl) btnRefreshWordStorageEl.disabled = wordStorageBusy;
    wordStorageStatusEl.textContent = wordStorageBusy
      ? 'Проверяем состояние фонового движка…'
      : currentStoreOriginalWords === null
        ? 'Состояние не подтверждено. Повторите проверку.'
        : currentStoreOriginalWords
          ? 'Подтверждено: автоматическое хранение слов разрешено.'
          : 'Подтверждено: новые автоматические текстовые записи отключены.';
  }

  function requestWordStoragePolicy(value) {
    return new Promise((resolve, reject) => {
      if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
        reject(new Error('Фоновая служба недоступна')); return;
      }
      const message = { type: 'T9_WORD_STORAGE_POLICY' };
      if (typeof value === 'boolean') { message.storeOriginalWords = value; message.expected = policyToken; }
      let done = false;
      const timer = setTimeout(() => finish(null, new Error('Время подтверждения истекло')), 15000);
      function finish(response, error) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (error || !response || !response.ok || typeof response.storeOriginalWords !== 'boolean') {
          reject(error || new Error(response?.error || response?.reason || 'Нет подтверждения фоновой службы'));
        } else { policyToken = response.expected; resolve(response.storeOriginalWords); }
      }
      try {
        const ret = chrome.runtime.sendMessage(message, (response) => {
          const err = chrome.runtime.lastError;
          finish(response, err ? new Error(err.message || String(err)) : null);
        });
        if (ret && typeof ret.then === 'function') ret.then(r => finish(r), err => finish(null, err));
      } catch (error) { finish(null, error); }
    });
  }

  async function updateWordStoragePolicy(value, preserveFeedback = false) {
    if (!optStoreOriginalWordsEl) return;
    if (wordStorageBusy) {
      wordStorageRefreshPending = true;
      return;
    }
    wordStorageBusy = true;
    renderWordStoragePolicy();
    try {
      const confirmed = await requestWordStoragePolicy(value);
      if (typeof value === 'boolean' && value !== confirmed) throw new Error('Значение изменилось до подтверждения');
      currentStoreOriginalWords = confirmed;
      if (!preserveFeedback) {
        setFeedback(wordStorageFeedbackEl, typeof value === 'boolean' ? 'Настройка сохранена и применена фоновой службой' : '', 'ok');
      }
    } catch (error) {
      currentStoreOriginalWords = null;
      setFeedback(wordStorageFeedbackEl, 'Не удалось подтвердить настройку. Проверьте её повторно: ' + (error.message || String(error)), 'error');
    } finally {
      wordStorageBusy = false;
      renderWordStoragePolicy();
      if (wordStorageRefreshPending) {
        wordStorageRefreshPending = false;
        updateWordStoragePolicy(undefined, true);
      }
    }
  }

  function profileOperationError(res) {
    const err = chrome.runtime && chrome.runtime.lastError;
    return (err && err.message) || (res && (res.error || res.reason)) || 'нет подтверждения фоновой службы';
  }

  function valuesEqualForReadback(a, b) {
    if (a === b) return true;
    if (a == null || b == null || typeof a !== typeof b) return false;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (!valuesEqualForReadback(a[i], b[i])) return false;
      }
      return true;
    }
    if (typeof a === 'object') {
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (let i = 0; i < ka.length; i += 1) {
        const k = ka[i];
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!valuesEqualForReadback(a[k], b[k])) return false;
      }
      return true;
    }
    return false;
  }

  function savePatch(patch, opts) {
    const prevSettings = currentSettings;
    currentSettings = normalizeSettings({ ...currentSettings, ...patch });
    renderAll();
    if (!chrome.storage || !chrome.storage.local) {
      if (opts && typeof opts.onError === 'function') opts.onError(new Error('Хранилище недоступно'));
      return;
    }
    storageSetChecked(patch).then(
      () => {
        flashSaved();
        updateStorageUsage();
        if (opts && typeof opts.onSuccess === 'function') opts.onSuccess();
      },
      (err) => {
        currentSettings = prevSettings;
        renderAll();
        if (opts && typeof opts.onError === 'function') opts.onError(err);
      }
    );
  }

  function switchTab(tabName) {
    const target = panelsByTab[tabName] ? tabName : 'typing';
    for (let i = 0; i < tabBtns.length; i += 1) {
      const btn = tabBtns[i];
      const active = btn.dataset.tab === target;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (const key of Object.keys(panelsByTab)) {
      if (panelsByTab[key]) {
        panelsByTab[key].hidden = key !== target;
      }
    }
    if (target === 'data') {
      fetchStats(currentSettings.enabledLanguages);
    }
  }

  function detectMatchingPreset() {
    for (const key of Object.keys(SETTING_PRESETS)) {
      const patch = SETTING_PRESETS[key].patch;
      let allMatch = true;
      for (const field of Object.keys(patch)) {
        if (currentSettings[field] !== patch[field]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) return key;
    }
    return '';
  }

  function populatePriorityLanguageOptions() {
    if (!optPriorityLanguageEl) return;
    const prev = currentSettings.priorityLanguage;
    optPriorityLanguageEl.textContent = '';

    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = 'Авто (по частоте словаря)';
    optPriorityLanguageEl.appendChild(autoOpt);

    for (let i = 0; i < LANGUAGES_LIST.length; i += 1) {
      const lang = LANGUAGES_LIST[i];
      const opt = document.createElement('option');
      opt.value = lang.id;
      opt.textContent = `${lang.name} (${lang.shortLabel || lang.id.toUpperCase()})`;
      optPriorityLanguageEl.appendChild(opt);
    }
    optPriorityLanguageEl.value = prev;
  }

  function renderLanguages() {
    if (!languagesListEl || !languagesCountEl) return;
    const enabledSet = new Set(currentSettings.enabledLanguages || []);
    languagesCountEl.textContent = pluralize(enabledSet.size, 'язык', 'языка', 'языков');
    languagesListEl.textContent = '';

    for (let i = 0; i < LANGUAGES_LIST.length; i += 1) {
      const lang = LANGUAGES_LIST[i];
      const isEnabled = enabledSet.has(lang.id);
      const label = document.createElement('label');
      label.className = 'lang-row';

      const left = document.createElement('span');
      left.className = 'lang-left';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isEnabled;
      cb.dataset.langId = lang.id;

      const pill = document.createElement('span');
      pill.className = 'lang-pill';
      pill.textContent = lang.shortLabel || lang.id.toUpperCase();

      const nameSpan = document.createElement('span');
      nameSpan.className = 'lang-name';
      nameSpan.textContent = lang.name || lang.id;

      left.appendChild(cb);
      left.appendChild(pill);
      left.appendChild(nameSpan);

      const meta = document.createElement('span');
      meta.className = 'lang-meta';
      const count = currentLangCounts && typeof currentLangCounts[lang.id] === 'number'
        ? currentLangCounts[lang.id]
        : null;
      if (!isEnabled) {
        meta.textContent = 'выключен';
      } else if (count !== null && count > 0) {
        meta.textContent = `${count.toLocaleString('ru-RU')} слов`;
      } else {
        meta.textContent = 'активен';
      }

      label.appendChild(left);
      label.appendChild(meta);
      languagesListEl.appendChild(label);
    }
  }

  function isDarkResolvedTheme() {
    if (currentSettings.theme === 'dark') return true;
    if (currentSettings.theme === 'light') return false;
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    );
  }

  function renderLivePreview() {
    if (!previewPopupEl || !previewListEl) return;
    const accent = currentSettings.accentColor || '#2563eb';
    const alpha = Math.min(1, Math.max(0.5, (Number(currentSettings.popupOpacity) || 90) / 100));
    const dark = isDarkResolvedTheme();
    const bg = dark ? `rgba(24, 33, 49, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
    const rgba = (hex, a) => (SETTINGS_MOD ? SETTINGS_MOD.hexToRgba(hex, a) : `rgba(37,99,235,${a})`);

    previewPopupEl.setAttribute('data-theme', currentSettings.theme);
    previewPopupEl.setAttribute('data-layout', currentSettings.popupLayout);
    previewPopupEl.setAttribute('data-density', currentSettings.popupDensity);
    previewPopupEl.style.setProperty('--t9-font-size', `${currentSettings.popupFontSize}px`);
    previewPopupEl.style.setProperty('--t9-radius', `${currentSettings.popupRadius}px`);
    previewPopupEl.style.setProperty('--t9-bg', bg);
    previewPopupEl.style.setProperty('--t9-backdrop', currentSettings.popupBlur ? 'blur(14px)' : 'none');
    previewPopupEl.style.setProperty('--t9-active-text', accent);
    previewPopupEl.style.setProperty('--t9-active-bg', rgba(accent, dark ? 0.24 : 0.12));
    previewPopupEl.style.setProperty('--t9-badge-bg', rgba(accent, dark ? 0.2 : 0.1));
    previewPopupEl.style.setProperty('--t9-badge-border', rgba(accent, 0.34));
    previewPopupEl.style.setProperty('--t9-badge-text', dark ? '#e2e8f0' : accent);

    if (previewToastEl) {
      previewToastEl.hidden = !currentSettings.showAutocorrectToast;
      previewToastEl.style.setProperty('--toast-dot', accent);
      previewToastEl.style.setProperty('--toast-border', rgba(accent, 0.4));
    }

    const acceptLabel =
      currentSettings.acceptKey === 'both'
        ? 'Tab / Enter'
        : currentSettings.acceptKey === 'enter'
          ? 'Enter'
          : 'Tab';
    const isGhost = currentSettings.popupLayout === 'ghost';
    if (previewGhostEl) {
      previewGhostEl.hidden = !isGhost;
    }
    if (previewGhostKeyEl) {
      previewGhostKeyEl.hidden = currentSettings.showKeyHints === false;
      previewGhostKeyEl.textContent = acceptLabel;
    }
    previewPopupEl.hidden = isGhost;
    const sampleWords = ['привет', 'привычка', 'привести', 'пример', 'приветствие', 'привлечь', 'привод', 'приём'];
    const count = Math.min(Math.max(Number(currentSettings.maxSuggestions) || 5, 3), 8);
    const showHints = currentSettings.showKeyHints !== false;
    const digitMode = currentSettings.digitSelectionMode;

    previewListEl.textContent = '';
    for (let i = 0; i < count; i += 1) {
      const li = document.createElement('li');
      li.className = 'preview-item';
      if (i === 0) li.classList.add('is-active');

      const left = document.createElement('span');
      left.className = 'preview-item-left';

      if (showHints && digitMode !== 'off') {
        const num = document.createElement('span');
        num.className = 'preview-num';
        num.textContent = digitMode === 'alt_digits' ? `⌥${i + 1}` : String(i + 1);
        left.appendChild(num);
      }

      const w = document.createElement('span');
      w.textContent = sampleWords[i];
      left.appendChild(w);
      li.appendChild(left);

      if (showHints && i === 0) {
        const badge = document.createElement('span');
        badge.className = 'preview-badge';
        badge.textContent = acceptLabel;
        li.appendChild(badge);
      }
      previewListEl.appendChild(li);
    }

    if (previewFooterEl && previewHintEl) {
      previewFooterEl.hidden = !showHints;
      const posWord = currentSettings.popupPlacement === 'above' ? 'Над курсором' : 'Под курсором';
      previewHintEl.textContent = `${posWord} · ${acceptLabel} · Esc`;
    }
  }

  function renderSites() {
    if (!sitesListEl || !sitesCountEl) return;
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const sites = isWhitelist ? currentSettings.allowedSites : currentSettings.disabledSites;

    sitesCountEl.textContent = pluralize(sites.length, 'домен', 'домена', 'доменов');
    if (sitesListTitleEl) {
      sitesListTitleEl.textContent = isWhitelist
        ? 'Разрешённые домены (белый список, поддерживается *.example.com):'
        : 'Заблокированные домены (чёрный список, поддерживается *.example.com):';
    }
    if (btnClearSitesEl) btnClearSitesEl.disabled = sites.length === 0;
    sitesListEl.textContent = '';

    if (sites.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-row';
      li.textContent = isWhitelist
        ? 'Белый список пуст — добавьте хотя бы один домен'
        : 'Чёрный список пуст';
      sitesListEl.appendChild(li);
      return;
    }

    for (let i = 0; i < sites.length; i += 1) {
      const site = sites[i];
      const li = document.createElement('li');
      li.className = 'list-row';

      const name = document.createElement('span');
      name.className = 'row-main';
      name.textContent = site === 'local-file' ? 'local-file (локальные файлы)' : site;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-del';
      delBtn.dataset.site = site;
      delBtn.title = `Убрать ${site}`;
      delBtn.textContent = '×';

      li.appendChild(name);
      li.appendChild(delBtn);
      sitesListEl.appendChild(li);
    }
  }

  function formatSource(source) {
    if (source === 'undo') return 'Backspace Undo';
    if (source === 'auto') return 'авто';
    if (source === 'bulk') return 'импорт списком';
    return 'вручную';
  }

  function renderDict() {
    if (!dictListEl || !dictCountEl) return;
    const query = String((inputSearchDictEl && inputSearchDictEl.value) || '').trim().toLowerCase();
    const allEntries = Object.values(currentUserDict || {}).filter(
      (item) => item && typeof item.word === 'string'
    );
    allEntries.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));

    const filtered = query
      ? allEntries.filter((item) => item.word.toLowerCase().includes(query))
      : allEntries;

    dictCountEl.textContent = query
      ? `${filtered.length} из ${pluralize(allEntries.length, 'слова', 'слов', 'слов')}`
      : pluralize(allEntries.length, 'слово', 'слова', 'слов');

    if (btnClearDictEl) {
      btnClearDictEl.disabled = allEntries.length === 0;
      if (!confirmClearDictArmed) {
        btnClearDictEl.textContent = 'Очистить словарь';
      }
    }

    dictListEl.textContent = '';

    if (filtered.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-row';
      li.textContent = allEntries.length === 0 ? 'Личный словарь пока пуст' : 'Ничего не найдено';
      dictListEl.appendChild(li);
      return;
    }

    for (let i = 0; i < filtered.length; i += 1) {
      const entry = filtered[i];
      const li = document.createElement('li');
      li.className = 'list-row';

      const wordSpan = document.createElement('span');
      wordSpan.className = 'row-main';
      wordSpan.textContent = entry.word;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'row-meta';

      const tagSpan = document.createElement('span');
      tagSpan.className = 'row-tag';
      tagSpan.textContent = `${formatSource(entry.source)} · ${entry.count || 1}×`;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-del';
      delBtn.dataset.word = entry.word;
      delBtn.title = `Удалить «${entry.word}»`;
      delBtn.textContent = '×';

      metaSpan.appendChild(tagSpan);
      metaSpan.appendChild(delBtn);
      li.appendChild(wordSpan);
      li.appendChild(metaSpan);
      dictListEl.appendChild(li);
    }
  }

  function renderIgnoredWords() {
    if (!ignoredListEl || !ignoredCountEl) return;
    const allEntries = Object.values(currentIgnoredWords || {}).filter(
      (item) => item && typeof item.word === 'string'
    );
    allEntries.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));

    ignoredCountEl.textContent = pluralize(allEntries.length, 'слово', 'слова', 'слов');
    if (btnClearIgnoredEl) btnClearIgnoredEl.disabled = allEntries.length === 0;
    ignoredListEl.textContent = '';

    if (allEntries.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-row';
      li.textContent = 'Список исключений пуст';
      ignoredListEl.appendChild(li);
      return;
    }

    for (let i = 0; i < allEntries.length; i += 1) {
      const entry = allEntries[i];
      const li = document.createElement('li');
      li.className = 'list-row';

      const wordSpan = document.createElement('span');
      wordSpan.className = 'row-main';
      wordSpan.textContent = entry.word;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-del';
      delBtn.dataset.ignoredWord = entry.word;
      delBtn.title = `Удалить «${entry.word}»`;
      delBtn.textContent = '×';

      li.appendChild(wordSpan);
      li.appendChild(delBtn);
      ignoredListEl.appendChild(li);
    }
  }

  function renderNgrams() {
    if (!ngramsListEl || !ngramsCountEl) return;
    const query = String((inputSearchNgramsEl && inputSearchNgramsEl.value) || '').trim().toLowerCase();
    const combined = [];

    if (Array.isArray(currentUserTrigrams)) {
      for (let i = 0; i < currentUserTrigrams.length; i += 1) {
        const item = currentUserTrigrams[i];
        if (!Array.isArray(item) || item.length < 3) continue;
        const prev2 = String(item[0] || '').trim().toLowerCase();
        const prev = String(item[1] || '').trim().toLowerCase();
        const next = String(item[2] || '').trim().toLowerCase();
        if (!prev2 || !prev || !next) continue;
        combined.push({
          kind: 'trigram',
          prev2,
          prev,
          next,
          label: `${prev2} ${prev} → ${next}`,
          count: Number(item[3]) || 1,
          updatedAt: Number(item[4]) || 0
        });
      }
    }

    if (Array.isArray(currentUserBigrams)) {
      for (let i = 0; i < currentUserBigrams.length; i += 1) {
        const item = currentUserBigrams[i];
        if (!Array.isArray(item) || item.length < 2) continue;
        const prev = String(item[0] || '').trim().toLowerCase();
        const next = String(item[1] || '').trim().toLowerCase();
        if (!prev || !next) continue;
        combined.push({
          kind: 'bigram',
          prev2: '',
          prev,
          next,
          label: `${prev} → ${next}`,
          count: Number(item[2]) || 1,
          updatedAt: Number(item[3]) || 0
        });
      }
    }

    combined.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);

    const filtered = query
      ? combined.filter((item) => item.label.includes(query))
      : combined;

    ngramsCountEl.textContent = query
      ? `${filtered.length} из ${pluralize(combined.length, 'связки', 'связок', 'связок')}`
      : pluralize(combined.length, 'связка', 'связки', 'связок');

    if (btnClearNgramsEl) {
      btnClearNgramsEl.disabled = combined.length === 0;
    }

    ngramsListEl.textContent = '';

    if (filtered.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-row';
      li.textContent = combined.length === 0 ? 'Контекстных связок пока нет' : 'Ничего не найдено';
      ngramsListEl.appendChild(li);
      return;
    }

    const visibleLimit = Math.min(filtered.length, 120);
    for (let i = 0; i < visibleLimit; i += 1) {
      const entry = filtered[i];
      const li = document.createElement('li');
      li.className = 'list-row';

      const mainSpan = document.createElement('span');
      mainSpan.className = 'row-main';
      mainSpan.textContent = entry.label;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'row-meta';

      const tagSpan = document.createElement('span');
      tagSpan.className = 'row-tag';
      tagSpan.textContent = `${entry.kind === 'trigram' ? 'триграмма' : 'биграмма'} · ${entry.count}×`;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-del';
      delBtn.dataset.ngramKind = entry.kind;
      delBtn.dataset.prev2 = entry.prev2;
      delBtn.dataset.prev = entry.prev;
      delBtn.dataset.next = entry.next;
      delBtn.title = `Удалить связку «${entry.label}»`;
      delBtn.textContent = '×';

      metaSpan.appendChild(tagSpan);
      metaSpan.appendChild(delBtn);
      li.appendChild(mainSpan);
      li.appendChild(metaSpan);
      ngramsListEl.appendChild(li);
    }
  }

  function resetSnippetEditForm() {
    editingSnippetKey = null;
    if (snippetFormTitleEl) snippetFormTitleEl.textContent = 'Добавить сниппет';
    if (btnSaveSnippetEl) btnSaveSnippetEl.textContent = 'Добавить сниппет';
    if (btnCancelSnippetEl) btnCancelSnippetEl.hidden = true;
    if (inputSnippetTriggerEl) inputSnippetTriggerEl.value = '';
    if (inputSnippetExpansionEl) inputSnippetExpansionEl.value = '';
    if (inputSnippetCaseSensitiveEl) inputSnippetCaseSensitiveEl.checked = false;
  }

  function renderSnippets() {
    if (!snippetsTableBodyEl || !snippetsCountEl || !tabSnippetsCountEl) return;
    const query = String((inputSearchSnippetsEl && inputSearchSnippetsEl.value) || '').trim().toLowerCase();
    const allEntries = Object.entries(currentSnippets || {})
      .filter(([, item]) => item && typeof item.trigger === 'string' && typeof item.expansion === 'string')
      .map(([key, item]) => ({ key, ...item }));
    allEntries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    tabSnippetsCountEl.textContent = String(allEntries.length);
    snippetsCountEl.textContent = pluralize(allEntries.length, 'сниппет', 'сниппета', 'сниппетов');
    if (btnClearSnippetsEl) btnClearSnippetsEl.disabled = allEntries.length === 0;

    const filtered = query
      ? allEntries.filter(
          (item) =>
            item.trigger.toLowerCase().includes(query) ||
            item.expansion.toLowerCase().includes(query)
        )
      : allEntries;

    snippetsTableBodyEl.textContent = '';

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.className = 'empty-row';
      td.textContent =
        allEntries.length === 0
          ? 'Сниппетов пока нет. Добавьте первый выше (например, ;mail или тк).'
          : 'Ничего не найдено';
      tr.appendChild(td);
      snippetsTableBodyEl.appendChild(tr);
      return;
    }

    for (let i = 0; i < filtered.length; i += 1) {
      const item = filtered[i];
      const tr = document.createElement('tr');

      const tdTrig = document.createElement('td');
      tdTrig.className = 'snippet-trigger';
      tdTrig.textContent = item.trigger;

      const tdExp = document.createElement('td');
      tdExp.textContent = item.expansion;

      const tdCase = document.createElement('td');
      tdCase.className = 'row-tag';
      tdCase.textContent = item.caseSensitive ? 'точный' : 'авто';

      const tdActions = document.createElement('td');
      tdActions.className = 'col-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'row-edit';
      editBtn.dataset.key = item.key;
      editBtn.title = `Редактировать «${item.trigger}»`;
      editBtn.textContent = '✎';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-del';
      delBtn.dataset.key = item.key;
      delBtn.title = `Удалить «${item.trigger}»`;
      delBtn.textContent = '×';

      tdActions.appendChild(editBtn);
      tdActions.appendChild(delBtn);

      tr.appendChild(tdTrig);
      tr.appendChild(tdExp);
      tr.appendChild(tdCase);
      tr.appendChild(tdActions);
      snippetsTableBodyEl.appendChild(tr);
    }
  }

  function renderAll() {
    if (document.documentElement) {
      document.documentElement.setAttribute('data-theme', currentSettings.theme);
    }

    // Active preset highlight
    const activePreset = detectMatchingPreset();
    for (let i = 0; i < presetBtns.length; i += 1) {
      presetBtns[i].classList.toggle('is-selected', presetBtns[i].dataset.preset === activePreset);
    }

    // Tab 1
    optEnabledEl.checked = currentSettings.enabled;
    optTyposEl.checked = currentSettings.autocorrectTypos;
    optAggressivenessEl.value = currentSettings.autocorrectAggressiveness;
    optMinPrefixEl.value = String(currentSettings.minPrefixLength);
    valMinPrefixEl.textContent = String(currentSettings.minPrefixLength);
    optMinAutocorrectEl.value = String(currentSettings.minAutocorrectLength);
    valMinAutocorrectEl.textContent = String(currentSettings.minAutocorrectLength);
    optBackspaceUndoEl.checked = currentSettings.backspaceUndoEnabled;
    optLearnOnUndoEl.checked = currentSettings.learnOnUndo;
    if (optAdaptiveAutocorrectEl) {
      optAdaptiveAutocorrectEl.checked = currentSettings.adaptiveAutocorrect !== false;
    }
    optKeyboardProximityEl.checked = currentSettings.keyboardProximity;
    optYoModeEl.value = currentSettings.yoMode;
    optHyphenSupportEl.checked = currentSettings.hyphenSupport;
    optDoubleSpaceEl.checked = currentSettings.doubleSpaceDot;
    optAutoCapEl.checked = currentSettings.autoCapitalize;
    optSmartRuCommasEl.value = currentSettings.punctuationMode;
    optTypographySpacesEl.checked = currentSettings.typographySpaces !== false;
    optTypographyQuotesEl.checked = currentSettings.typographyQuotes !== false;
    optTypographyEllipsisEl.checked = currentSettings.typographyEllipsis !== false;
    optTypographyDashEl.checked = currentSettings.typographyDash !== false;
    optTypographyRangesEl.checked = currentSettings.typographyRanges !== false;
    optIgnoreUppercaseEl.checked = currentSettings.ignoreUppercase;
    optIgnoreDigitsEl.checked = currentSettings.ignoreWordsWithDigits;
    optIgnoreUrlsEl.checked = currentSettings.ignoreUrlsAndTags;
    if (optProtectSlangEl) {
      optProtectSlangEl.checked = currentSettings.protectSlang !== false;
    }

    // Tab 2
    optSuggestionsEl.checked = currentSettings.showSuggestions;
    optMaxSuggestionsEl.value = String(currentSettings.maxSuggestions);
    valMaxSuggestionsEl.textContent = String(currentSettings.maxSuggestions);
    optPopupDelayEl.value = String(currentSettings.popupDelayMs);
    valPopupDelayEl.textContent = `${currentSettings.popupDelayMs} мс`;
    optBigramSuggestionsEl.checked = currentSettings.bigramSuggestions;
    if (optSemanticRerankEl) {
      optSemanticRerankEl.checked = currentSettings.semanticRerank !== false;
    }
    if (optNeuralRerankEl) {
      optNeuralRerankEl.checked = currentSettings.neuralRerank !== false;
    }
    if (optGhostComposeEl) {
      optGhostComposeEl.checked = currentSettings.ghostCompose !== false;
    }
    if (optSiteStyleAdaptationEl) {
      optSiteStyleAdaptationEl.checked = currentSettings.siteStyleAdaptation !== false;
    }
    if (optSessionVocabularyEl) {
      optSessionVocabularyEl.checked = currentSettings.sessionVocabulary !== false;
    }
    optEmojiEl.checked = currentSettings.emojiSuggestions;
    if (optSelectionToolbarEl) {
      optSelectionToolbarEl.checked = currentSettings.selectionToolbarEnabled !== false;
    }
    if (optInlineCalculatorEl) {
      optInlineCalculatorEl.checked = currentSettings.inlineCalculatorEnabled !== false;
    }
    optAcceptKeyEl.value = currentSettings.acceptKey;
    optDigitModeEl.value = currentSettings.digitSelectionMode;
    optInsertSpaceEl.checked = currentSettings.insertSpaceAfterAccept;
    if (btnRecordLayoutHotkeyEl && recordingTarget !== 'layoutHotkey') {
      btnRecordLayoutHotkeyEl.textContent = currentSettings.layoutHotkey || 'Отключено';
    }
    if (btnRecordPauseHotkeyEl && recordingTarget !== 'pauseTabHotkey') {
      btnRecordPauseHotkeyEl.textContent = currentSettings.pauseTabHotkey || 'Отключено';
    }

    // Tab 3
    populatePriorityLanguageOptions();
    renderLanguages();
    optLayoutEl.checked = currentSettings.autocorrectLayout;
    optLayoutDirectionEl.value = currentSettings.layoutDirection;
    if (optTranslitSuggestionsEl) {
      optTranslitSuggestionsEl.checked = currentSettings.translitSuggestions !== false;
    }

    // Tab 4
    for (let i = 0; i < themeRadios.length; i += 1) {
      themeRadios[i].checked = themeRadios[i].value === currentSettings.theme;
    }
    optPopupLayoutEl.value = currentSettings.popupLayout;
    optGhostDisplayEl.value = currentSettings.ghostDisplay;
    optGhostDisplayEl.disabled = currentSettings.popupLayout !== 'ghost';
    optPopupPlacementEl.value = currentSettings.popupPlacement;
    optPopupFontSizeEl.value = String(currentSettings.popupFontSize);
    valPopupFontSizeEl.textContent = `${currentSettings.popupFontSize} px`;
    optPopupDensityEl.value = currentSettings.popupDensity;
    optPopupRadiusEl.value = String(currentSettings.popupRadius);
    valPopupRadiusEl.textContent = `${currentSettings.popupRadius} px`;
    optPopupOpacityEl.value = String(currentSettings.popupOpacity);
    valPopupOpacityEl.textContent = `${currentSettings.popupOpacity}%`;
    optPopupBlurEl.checked = currentSettings.popupBlur;
    optAccentColorEl.value = currentSettings.accentColor;
    for (let i = 0; i < colorSwatches.length; i += 1) {
      colorSwatches[i].classList.toggle(
        'is-active',
        (colorSwatches[i].dataset.color || '').toLowerCase() === currentSettings.accentColor.toLowerCase()
      );
    }
    optShowKeyHintsEl.checked = currentSettings.showKeyHints;
    optShowToastEl.checked = currentSettings.showAutocorrectToast;
    optToastDurationEl.value = String(currentSettings.toastDurationMs);
    valToastDurationEl.textContent = `${(currentSettings.toastDurationMs / 1000).toFixed(1)} сек`;
    renderLivePreview();

    // Tab 5
    document.getElementById('opt-typing-speed').checked = currentSettings.typingSpeedEnabled;
    optLearningEnabledEl.checked = currentSettings.learningEnabled;
    optLearnThresholdEl.value = String(currentSettings.autoLearnThreshold);
    valLearnThresholdEl.textContent = String(currentSettings.autoLearnThreshold);
    optSnippetsEnabledEl.checked = currentSettings.snippetsEnabled;
    optSnippetTriggerEl.value = currentSettings.snippetTriggerMode;
    renderDict();
    renderIgnoredWords();
    renderNgrams();
    renderSnippets();

    // Tab 6
    optSiteModeEl.value = currentSettings.siteFilterMode;
    optDisableCodeEditorsEl.checked = currentSettings.disableInCodeEditors;
    optDisableContentEditableEl.checked = currentSettings.disableInContentEditable;
    renderSites();

    // Tab 7
    optDebugEl.checked = currentSettings.debug;
    if (typeof renderPersonalHeatmapStatus === 'function') {
      renderPersonalHeatmapStatus(currentTypingStats);
    }
    if (typeof renderSemanticDiagStatus === 'function' && lastDiagStats) {
      renderSemanticDiagStatus(lastDiagStats);
    }
    if (typeof renderNeuralDiagStatus === 'function' && lastDiagStats) {
      renderNeuralDiagStatus(lastDiagStats);
    }
  }

