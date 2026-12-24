(function () {
  'use strict';

  const SETTINGS_MOD =
    typeof globalThis !== 'undefined' &&
    globalThis.T9_SETTINGS &&
    typeof globalThis.T9_SETTINGS === 'object'
      ? globalThis.T9_SETTINGS
      : null;

  const DEFAULT_SETTINGS = SETTINGS_MOD
    ? SETTINGS_MOD.DEFAULT_SETTINGS
    : {
        enabled: true,
        siteFilterMode: 'blacklist',
        disabledSites: [],
        allowedSites: [],
        autocorrectTypos: true,
        autocorrectLayout: true,
        showSuggestions: true,
        theme: 'auto'
      };

  const toggleEnabledEl = document.getElementById('toggle-enabled');
  const toggleTyposEl = document.getElementById('toggle-typos');
  const toggleLayoutEl = document.getElementById('toggle-layout');
  const toggleSuggestionsEl = document.getElementById('toggle-suggestions');
  const btnToggleSiteEl = document.getElementById('btn-toggle-site');
  const btnOpenOptionsEl = document.getElementById('btn-open-options');
  const allOptionsMetaEl = document.getElementById('all-options-meta');
  const siteDomainEl = document.getElementById('site-domain');
  const statusPillEl = document.getElementById('status-pill');
  const dictMetaEl = document.getElementById('dict-meta');
  const optionsCardEl = document.getElementById('options-card');
  const recentCardEl = document.getElementById('recent-autocorrect-card');
  const recentListEl = document.getElementById('recent-autocorrect-list');
  const recentCountEl = document.getElementById('recent-autocorrect-count');
  const btnOpenHistoryEl = document.getElementById('btn-open-history');

  let currentSettings = SETTINGS_MOD ? SETTINGS_MOD.mergeSettings({}) : { ...DEFAULT_SETTINGS };
  let currentSiteKey = '';
  let currentAutocorrectLog = [];
  let currentSuppressedAutocorrects = {};

  function normalizeSettings(raw) {
    if (SETTINGS_MOD) {
      return SETTINGS_MOD.mergeSettings(raw);
    }
    return { ...DEFAULT_SETTINGS, ...(raw || {}) };
  }

  function siteMatchesList(siteKey, list) {
    if (!siteKey || !Array.isArray(list)) return false;
    for (let i = 0; i < list.length; i += 1) {
      if (SETTINGS_MOD) {
        if (SETTINGS_MOD.matchSitePattern(siteKey, list[i])) return true;
      } else if (list[i] === siteKey) {
        return true;
      }
    }
    return false;
  }

  function getSiteKey(rawUrl) {
    if (!rawUrl) return '';
    try {
      const url = new URL(rawUrl);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        return url.hostname.toLowerCase().replace(/^www\./, '');
      }
      if (url.protocol === 'file:') {
        return 'local-file';
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  function formatSiteDisplay(siteKey) {
    if (!siteKey) return 'Системная страница';
    if (siteKey === 'local-file') return 'Локальные файлы';
    return siteKey;
  }

  let disclosureActive = false, privateTab = false, generation = 0;
  function refreshDisclosure() {
    const check = ++generation;
    disclosureActive = false;
    currentAutocorrectLog = [];
    currentSuppressedAutocorrects = {};
    dictMetaEl.textContent = 'Локальный словарь';
    if (allOptionsMetaEl) allOptionsMetaEl.textContent = 'языки, тема, бэкап →';
    renderUI();
    try {
      chrome.runtime.sendMessage({ type: 'T9_DISCLOSURE_STATE' }, result => {
        if (check !== generation) return;
        disclosureActive = !chrome.runtime.lastError && result?.active === true &&
          (!privateTab || result.privateWindows === true);
        if (disclosureActive && !privateTab) loadPersonalSummary(check);
        renderUI();
      });
    } catch (_) {}
  }

  function renderUI() {
    if (document.documentElement) {
      document.documentElement.setAttribute('data-theme', currentSettings.theme);
    }

    toggleEnabledEl.checked = currentSettings.enabled;
    toggleTyposEl.checked = currentSettings.autocorrectTypos;
    toggleLayoutEl.checked = currentSettings.autocorrectLayout;
    toggleSuggestionsEl.checked = currentSettings.showSuggestions;

    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const isSiteInactive = Boolean(currentSiteKey) && (
      isWhitelist
        ? !siteMatchesList(currentSiteKey, currentSettings.allowedSites)
        : siteMatchesList(currentSiteKey, currentSettings.disabledSites)
    );

    siteDomainEl.textContent = formatSiteDisplay(currentSiteKey);

    if (!currentSiteKey) {
      btnToggleSiteEl.disabled = true;
      btnToggleSiteEl.textContent = 'Недоступно на этой странице';
      btnToggleSiteEl.classList.remove('is-blocked');
    } else if (isSiteInactive) {
      btnToggleSiteEl.disabled = false;
      btnToggleSiteEl.textContent = 'Включить на этом сайте';
      btnToggleSiteEl.classList.add('is-blocked');
    } else {
      btnToggleSiteEl.disabled = false;
      btnToggleSiteEl.textContent = 'Отключить на этом сайте';
      btnToggleSiteEl.classList.remove('is-blocked');
    }

    if (!disclosureActive) {
      statusPillEl.textContent = 'Пауза / Paused';
      statusPillEl.classList.add('is-paused');
    } else if (!currentSettings.enabled) {
      statusPillEl.textContent = 'Выключено';
      statusPillEl.classList.add('is-paused');
    } else if (isSiteInactive) {
      statusPillEl.textContent = isWhitelist ? 'Не в белом списке' : 'Выкл. на сайте';
      statusPillEl.classList.add('is-paused');
    } else {
      statusPillEl.textContent = 'Активно';
      statusPillEl.classList.remove('is-paused');
    }

    optionsCardEl.classList.toggle(
      'is-dimmed',
      !currentSettings.enabled || isSiteInactive
    );

    renderRecentAutocorrects();
  }

  function isEntrySuppressed(orig, repl) {
    const o = String(orig || '').trim().toLowerCase();
    const r = String(repl || '').trim().toLowerCase();
    if (!o) return false;
    const map = currentSuppressedAutocorrects || {};
    const wordRule = map[`${o}\t*`];
    if (wordRule && wordRule.suppressed) return true;
    const pairRule = r ? map[`${o}\t${r}`] : null;
    return Boolean(pairRule && pairRule.suppressed);
  }

  function renderRecentAutocorrects() {
    if (!recentCardEl || !recentListEl) return;
    const total = Array.isArray(currentAutocorrectLog) ? currentAutocorrectLog.length : 0;
    if (total === 0) {
      recentCardEl.hidden = true;
      recentListEl.textContent = '';
      if (recentCountEl) recentCountEl.textContent = '';
      return;
    }

    let undoneCount = 0;
    for (let i = 0; i < total; i += 1) {
      if (currentAutocorrectLog[i] && currentAutocorrectLog[i].undoneByBackspace) {
        undoneCount += 1;
      }
    }
    recentCardEl.hidden = false;
    if (recentCountEl) {
      recentCountEl.textContent = undoneCount > 0 ? `${total} · отм: ${undoneCount}` : String(total);
    }

    const latest = currentAutocorrectLog.slice(-4).reverse();
    recentListEl.textContent = '';
    for (let i = 0; i < latest.length; i += 1) {
      const item = latest[i];
      if (!item || !item.original || !item.replaced) continue;

      const li = document.createElement('li');
      li.className = 'recent-row';

      const pair = document.createElement('span');
      pair.className = 'recent-pair';

      const origSpan = document.createElement('span');
      origSpan.className = 'recent-orig';
      origSpan.textContent = item.original;
      origSpan.title = item.original;

      const arrowSpan = document.createElement('span');
      arrowSpan.className = 'recent-arrow';
      arrowSpan.textContent = '→';

      const replSpan = document.createElement('span');
      replSpan.className = 'recent-repl';
      replSpan.textContent = item.replaced;
      replSpan.title = item.replaced;

      pair.appendChild(origSpan);
      pair.appendChild(arrowSpan);
      pair.appendChild(replSpan);

      if (item.undoneByBackspace) {
        const undoTag = document.createElement('span');
        undoTag.className = 'recent-badge-undone';
        undoTag.textContent = 'отм';
        pair.appendChild(undoTag);
      }

      const suppressed = isEntrySuppressed(item.original, item.replaced);
      const actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = suppressed ? 'recent-action-btn is-suppressed' : 'recent-action-btn';
      actBtn.dataset.original = item.original;
      actBtn.dataset.replaced = item.replaced;
      actBtn.dataset.suppressed = suppressed ? '1' : '0';
      actBtn.textContent = suppressed ? 'Защищено' : 'Не испр.';
      actBtn.title = suppressed
        ? `Разрешить автозамену для «${item.original}»`
        : `Больше не исправлять «${item.original}»`;

      li.appendChild(pair);
      li.appendChild(actBtn);
      recentListEl.appendChild(li);
    }
  }

  function savePartialSettings(patch) {
    currentSettings = normalizeSettings({ ...currentSettings, ...patch });
    renderUI();
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.set(patch);
    }
  }

  function loadInitialState() {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(DEFAULT_SETTINGS, items => {
        currentSettings = normalizeSettings(items);
        renderUI();
      });
    }

    if (chrome.tabs && chrome.tabs.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const activeTab = Array.isArray(tabs) && tabs.length > 0 ? tabs[0] : null;
        currentSiteKey = activeTab ? getSiteKey(activeTab.url) : '';
        privateTab = activeTab?.incognito === true || chrome.extension?.inIncognitoContext === true;
        refreshDisclosure();
      });
    } else refreshDisclosure();
  }

  function loadPersonalSummary(check) {
    chrome.storage?.local?.get({autocorrectLog: [], suppressedAutocorrects: {}}, items => {
      if (check !== generation || chrome.runtime.lastError) return;
      currentAutocorrectLog = Array.isArray(items?.autocorrectLog) ? items.autocorrectLog : [];
      currentSuppressedAutocorrects = items?.suppressedAutocorrects || {};
      renderUI();
    });
    if (chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({ type: 'T9_STATS' }, (res) => {
          if (check !== generation) return;
          if (chrome.runtime.lastError || !res || !res.ok) {
            dictMetaEl.textContent = 'Словарь готов';
            return;
          }
          dictMetaEl.textContent = `${res.totalWords.toLocaleString('ru-RU')} слов`;
          if (allOptionsMetaEl && typeof res.userDictCount === 'number') {
            allOptionsMetaEl.textContent =
              res.userDictCount > 0 ? `словарь: ${res.userDictCount} →` : 'языки, тема, бэкап →';
          }
        });
      } catch (_) {
        dictMetaEl.textContent = 'Локальный словарь';
      }
    }
  }

  toggleEnabledEl.addEventListener('change', () => {
    savePartialSettings({ enabled: toggleEnabledEl.checked });
  });

  toggleTyposEl.addEventListener('change', () => {
    savePartialSettings({ autocorrectTypos: toggleTyposEl.checked });
  });

  toggleLayoutEl.addEventListener('change', () => {
    savePartialSettings({ autocorrectLayout: toggleLayoutEl.checked });
  });

  toggleSuggestionsEl.addEventListener('change', () => {
    savePartialSettings({ showSuggestions: toggleSuggestionsEl.checked });
  });

  btnToggleSiteEl.addEventListener('click', () => {
    if (!currentSiteKey) return;
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const fieldKey = isWhitelist ? 'allowedSites' : 'disabledSites';
    const list = (currentSettings[fieldKey] || []).slice();
    const filtered = list.filter((p) =>
      SETTINGS_MOD ? !SETTINGS_MOD.matchSitePattern(currentSiteKey, p) : p !== currentSiteKey
    );
    if (filtered.length < list.length) {
      savePartialSettings({ [fieldKey]: filtered });
    } else {
      list.push(currentSiteKey);
      savePartialSettings({ [fieldKey]: list });
    }
  });

  btnOpenOptionsEl.addEventListener('click', () => {
    if (chrome.runtime && typeof chrome.runtime.openOptionsPage === 'function') {
      chrome.runtime.openOptionsPage();
      if (typeof window !== 'undefined' && typeof window.close === 'function') {
        window.close();
      }
      return;
    }
    if (chrome.tabs && typeof chrome.tabs.create === 'function' && chrome.runtime && chrome.runtime.getURL) {
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
      if (typeof window !== 'undefined' && typeof window.close === 'function') {
        window.close();
      }
    }
  });

  if (recentListEl) {
    recentListEl.addEventListener('click', (event) => {
      const btn = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('.recent-action-btn')
        : null;
      if (!btn || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      const original = btn.dataset.original || '';
      const replaced = btn.dataset.replaced || '*';
      const isSuppressed = btn.dataset.suppressed === '1';
      if (!original) return;

      const payload = isSuppressed
        ? { type: 'T9_UNSUPPRESS_AUTOCORRECT', original }
        : { type: 'T9_SUPPRESS_AUTOCORRECT', original, replaced, mode: 'word', source: 'popup' };

      chrome.runtime.sendMessage(payload, (res) => {
        if (res && res.ok && res.suppressedAutocorrects) {
          currentSuppressedAutocorrects = res.suppressedAutocorrects;
          renderRecentAutocorrects();
        }
      });
    });
  }

  if (btnOpenHistoryEl) {
    btnOpenHistoryEl.addEventListener('click', () => {
      if (chrome.tabs && typeof chrome.tabs.create === 'function' && chrome.runtime && chrome.runtime.getURL) {
        chrome.tabs.create({ url: chrome.runtime.getURL('options.html#data') });
        if (typeof window !== 'undefined' && typeof window.close === 'function') {
          window.close();
        }
        return;
      }
      if (chrome.runtime && typeof chrome.runtime.openOptionsPage === 'function') {
        chrome.runtime.openOptionsPage();
        if (typeof window !== 'undefined' && typeof window.close === 'function') {
          window.close();
        }
      }
    });
  }

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.privacyDisclosureCommit || changes.storeOriginalWords || changes.privacyDisclosureDecision) refreshDisclosure();
      const patch = {};
      for (const key of Object.keys(changes)) {
        if ((!disclosureActive || privateTab) && (key === 'autocorrectLog' || key === 'suppressedAutocorrects')) continue;
        if (key === 'autocorrectLog') {
          currentAutocorrectLog = Array.isArray(changes[key].newValue) ? changes[key].newValue : [];
        } else if (key === 'suppressedAutocorrects') {
          const nv = changes[key].newValue;
          currentSuppressedAutocorrects = nv && typeof nv === 'object' && !Array.isArray(nv) ? nv : {};
        } else {
          patch[key] = changes[key].newValue;
        }
      }
      currentSettings = normalizeSettings({ ...currentSettings, ...patch });
      renderUI();
    });
  }

  loadInitialState();
})();
