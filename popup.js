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

  let currentSettings = SETTINGS_MOD ? SETTINGS_MOD.mergeSettings({}) : { ...DEFAULT_SETTINGS };
  let currentSiteKey = '';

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

    if (!currentSettings.enabled) {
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
      chrome.storage.local.get(DEFAULT_SETTINGS, (items) => {
        currentSettings = normalizeSettings(items);
        renderUI();
      });
    }

    if (chrome.tabs && chrome.tabs.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const activeTab = Array.isArray(tabs) && tabs.length > 0 ? tabs[0] : null;
        currentSiteKey = activeTab ? getSiteKey(activeTab.url) : '';
        renderUI();
      });
    }

    if (chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({ type: 'T9_STATS' }, (res) => {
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

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      const patch = {};
      for (const key of Object.keys(changes)) {
        patch[key] = changes[key].newValue;
      }
      currentSettings = normalizeSettings({ ...currentSettings, ...patch });
      renderUI();
    });
  }

  loadInitialState();
})();
