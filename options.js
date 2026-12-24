// @generated from src/options/* — edit modules in src/options/ and run "node build.js assemble"
(function () {
  'use strict';

  const REGISTRY =
    typeof globalThis !== 'undefined' &&
    globalThis.T9_LANGUAGE_REGISTRY &&
    typeof globalThis.T9_LANGUAGE_REGISTRY === 'object'
      ? globalThis.T9_LANGUAGE_REGISTRY
      : null;

  const SETTINGS_MOD =
    typeof globalThis !== 'undefined' &&
    globalThis.T9_SETTINGS &&
    typeof globalThis.T9_SETTINGS === 'object'
      ? globalThis.T9_SETTINGS
      : null;

  const LANGUAGES_LIST = REGISTRY
    ? REGISTRY.languages
    : [
        { id: 'ru', name: 'Русский', shortLabel: 'RU' },
        { id: 'en', name: 'English', shortLabel: 'EN' }
      ];

  const DEFAULT_SETTINGS = SETTINGS_MOD ? SETTINGS_MOD.DEFAULT_SETTINGS : {};
  const SETTING_KEYS = SETTINGS_MOD ? SETTINGS_MOD.SETTING_KEYS : Object.keys(DEFAULT_SETTINGS);
  const SETTING_PRESETS = SETTINGS_MOD ? SETTINGS_MOD.SETTING_PRESETS : {};

  const MAX_BIGRAMS = 2000;
  const MAX_TRIGRAMS = 1500;
  const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024;
  const BACKUP_SCHEMA_VERSION = 2;
  const COMBINED_PATTERNS = REGISTRY ? REGISTRY.buildCombinedPatterns(LANGUAGES_LIST) : null;
  const PURE_LEARNABLE_RE = COMBINED_PATTERNS
    ? COMBINED_PATTERNS.learnableWordRe
    : /^(?:[а-яё]+(?:-[а-яё]+)*|[a-z]+(?:-[a-z]+)*)$/i;
  const ALNUM_LEARNABLE_RE = COMBINED_PATTERNS
    ? new RegExp(
        `^[${COMBINED_PATTERNS.lowerClass}0-9]+(?:${COMBINED_PATTERNS.hasApostrophe ? "[-']" : '-'}[${COMBINED_PATTERNS.lowerClass}0-9]+)*$`
      )
    : /^[a-zа-яё0-9]+(?:[-'][a-zа-яё0-9]+)*$/i;

  const statsSummaryEl = document.getElementById('stats-summary');
  const saveBadgeEl = document.getElementById('save-badge');
  const btnUiModeEl = document.getElementById('btn-ui-mode');
  const presetBtns = Array.from(document.querySelectorAll('.preset-btn'));
  const presetFeedbackEl = document.getElementById('preset-feedback');

  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
  const tabSnippetsCountEl = document.getElementById('tab-snippets-count');
  const panelsByTab = {
    typing: document.getElementById('panel-typing'),
    suggestions: document.getElementById('panel-suggestions'),
    languages: document.getElementById('panel-languages'),
    appearance: document.getElementById('panel-appearance'),
    dictionaries: document.getElementById('panel-dictionaries'),
    privacy: document.getElementById('panel-privacy'),
    data: document.getElementById('panel-data')
  };

  // Tab 1 controls
  const optEnabledEl = document.getElementById('opt-enabled');
  const optTyposEl = document.getElementById('opt-autocorrect-typos');
  const optAggressivenessEl = document.getElementById('opt-aggressiveness');
  const optMinPrefixEl = document.getElementById('opt-min-prefix');
  const valMinPrefixEl = document.getElementById('val-min-prefix');
  const optMinAutocorrectEl = document.getElementById('opt-min-autocorrect');
  const valMinAutocorrectEl = document.getElementById('val-min-autocorrect');
  const optBackspaceUndoEl = document.getElementById('opt-backspace-undo');
  const optLearnOnUndoEl = document.getElementById('opt-learn-on-undo');
  const optAdaptiveAutocorrectEl = document.getElementById('opt-adaptive-autocorrect');
  const optKeyboardProximityEl = document.getElementById('opt-keyboard-proximity');
  const optYoModeEl = document.getElementById('opt-yo-mode');
  const optHyphenSupportEl = document.getElementById('opt-hyphen-support');
  const optDoubleSpaceEl = document.getElementById('opt-double-space');
  const optAutoCapEl = document.getElementById('opt-auto-cap');
  const optSmartRuCommasEl = document.getElementById('opt-smart-ru-commas');
  const optTypographySpacesEl = document.getElementById('opt-typography-spaces');
  const optTypographyQuotesEl = document.getElementById('opt-typography-quotes');
  const optTypographyEllipsisEl = document.getElementById('opt-typography-ellipsis');
  const optTypographyDashEl = document.getElementById('opt-typography-dash');
  const optTypographyRangesEl = document.getElementById('opt-typography-ranges');
  const optIgnoreUppercaseEl = document.getElementById('opt-ignore-uppercase');
  const optIgnoreDigitsEl = document.getElementById('opt-ignore-digits');
  const optIgnoreUrlsEl = document.getElementById('opt-ignore-urls');
  const optProtectSlangEl = document.getElementById('opt-protect-slang');

  // Tab 2 controls
  const optSuggestionsEl = document.getElementById('opt-show-suggestions');
  const optMaxSuggestionsEl = document.getElementById('opt-max-suggestions');
  const valMaxSuggestionsEl = document.getElementById('val-max-suggestions');
  const optPopupDelayEl = document.getElementById('opt-popup-delay');
  const valPopupDelayEl = document.getElementById('val-popup-delay');
  const optBigramSuggestionsEl = document.getElementById('opt-bigram-suggestions');
  const optSemanticRerankEl = document.getElementById('opt-semantic-rerank');
  const optNeuralRerankEl = document.getElementById('opt-neural-rerank');
  const optGhostComposeEl = document.getElementById('opt-ghost-compose');
  const optSiteStyleAdaptationEl = document.getElementById('opt-site-style-adaptation');
  const optSessionVocabularyEl = document.getElementById('opt-session-vocabulary');
  const optEmojiEl = document.getElementById('opt-emoji');
  const optSelectionToolbarEl = document.getElementById('opt-selection-toolbar');
  const optInlineCalculatorEl = document.getElementById('opt-inline-calculator');
  const optAcceptKeyEl = document.getElementById('opt-accept-key');
  const optDigitModeEl = document.getElementById('opt-digit-mode');
  const optInsertSpaceEl = document.getElementById('opt-insert-space');
  const btnRecordLayoutHotkeyEl = document.getElementById('btn-record-layout-hotkey');
  const btnClearLayoutHotkeyEl = document.getElementById('btn-clear-layout-hotkey');
  const btnRecordPauseHotkeyEl = document.getElementById('btn-record-pause-hotkey');
  const btnClearPauseHotkeyEl = document.getElementById('btn-clear-pause-hotkey');

  // Tab 3 controls
  const languagesCountEl = document.getElementById('languages-count');
  const languagesListEl = document.getElementById('languages-list');
  const langFeedbackEl = document.getElementById('lang-feedback');
  const optPriorityLanguageEl = document.getElementById('opt-priority-language');
  const optLayoutEl = document.getElementById('opt-autocorrect-layout');
  const optLayoutDirectionEl = document.getElementById('opt-layout-direction');
  const optTranslitSuggestionsEl = document.getElementById('opt-translit-suggestions');

  // Tab 4 controls + Live Preview
  const themeRadios = Array.from(document.querySelectorAll('input[name="theme"]'));
  const optGhostDisplayEl = document.getElementById('opt-ghost-display');
  const optPopupLayoutEl = document.getElementById('opt-popup-layout');
  const optPopupPlacementEl = document.getElementById('opt-popup-placement');
  const optPopupFontSizeEl = document.getElementById('opt-popup-font-size');
  const valPopupFontSizeEl = document.getElementById('val-popup-font-size');
  const optPopupDensityEl = document.getElementById('opt-popup-density');
  const optPopupRadiusEl = document.getElementById('opt-popup-radius');
  const valPopupRadiusEl = document.getElementById('val-popup-radius');
  const optPopupOpacityEl = document.getElementById('opt-popup-opacity');
  const valPopupOpacityEl = document.getElementById('val-popup-opacity');
  const optPopupBlurEl = document.getElementById('opt-popup-blur');
  const colorSwatches = Array.from(document.querySelectorAll('.color-swatch'));
  const optAccentColorEl = document.getElementById('opt-accent-color');
  const optShowKeyHintsEl = document.getElementById('opt-show-key-hints');
  const optShowToastEl = document.getElementById('opt-show-toast');
  const optToastDurationEl = document.getElementById('opt-toast-duration');
  const valToastDurationEl = document.getElementById('val-toast-duration');
  const previewPopupEl = document.getElementById('preview-popup');
  const previewGhostEl = document.getElementById('preview-ghost');
  const previewGhostKeyEl = document.getElementById('preview-ghost-key');
  const previewListEl = document.getElementById('preview-list');
  const previewFooterEl = document.getElementById('preview-footer');
  const previewHintEl = document.getElementById('preview-hint');
  const previewToastEl = document.getElementById('preview-toast');

  // Tab 5 controls
  const optLearningEnabledEl = document.getElementById('opt-learning-enabled');
  const optLearnThresholdEl = document.getElementById('opt-learn-threshold');
  const valLearnThresholdEl = document.getElementById('val-learn-threshold');
  const btnClearStatsEl = document.getElementById('btn-clear-stats');
  const statsClearFeedbackEl = document.getElementById('stats-clear-feedback');

  const dictCountEl = document.getElementById('dict-count');
  const inputSearchDictEl = document.getElementById('input-search-dict');
  const addWordFormEl = document.getElementById('add-word-form');
  const inputAddWordEl = document.getElementById('input-add-word');
  const inputBulkWordsEl = document.getElementById('input-bulk-words');
  const btnBulkImportWordsEl = document.getElementById('btn-bulk-import-words');
  const dictFeedbackEl = document.getElementById('dict-feedback');
  const dictListEl = document.getElementById('dict-list');
  const btnClearDictEl = document.getElementById('btn-clear-dict');

  const ignoredCountEl = document.getElementById('ignored-count');
  const addIgnoredFormEl = document.getElementById('add-ignored-form');
  const inputAddIgnoredEl = document.getElementById('input-add-ignored');
  const ignoredFeedbackEl = document.getElementById('ignored-feedback');
  const ignoredListEl = document.getElementById('ignored-list');
  const btnClearIgnoredEl = document.getElementById('btn-clear-ignored');

  const ngramsCountEl = document.getElementById('ngrams-count');
  const inputSearchNgramsEl = document.getElementById('input-search-ngrams');
  const ngramsFeedbackEl = document.getElementById('ngrams-feedback');
  const ngramsListEl = document.getElementById('ngrams-list');
  const btnClearNgramsEl = document.getElementById('btn-clear-ngrams');

  const optSnippetsEnabledEl = document.getElementById('opt-snippets-enabled');
  const optSnippetTriggerEl = document.getElementById('opt-snippet-trigger');
  const snippetsCountEl = document.getElementById('snippets-count');
  const snippetFormTitleEl = document.getElementById('snippet-form-title');
  const snippetFormEl = document.getElementById('snippet-form');
  const inputSnippetTriggerEl = document.getElementById('input-snippet-trigger');
  const inputSnippetExpansionEl = document.getElementById('input-snippet-expansion');
  const inputSnippetCaseSensitiveEl = document.getElementById('input-snippet-case-sensitive');
  const btnSaveSnippetEl = document.getElementById('btn-save-snippet');
  const btnCancelSnippetEl = document.getElementById('btn-cancel-snippet');
  const snippetFeedbackEl = document.getElementById('snippet-feedback');
  const inputSearchSnippetsEl = document.getElementById('input-search-snippets');
  const snippetsTableBodyEl = document.getElementById('snippets-table-body');
  const btnClearSnippetsEl = document.getElementById('btn-clear-snippets');

  // Tab 6 controls
  const optSiteModeEl = document.getElementById('opt-site-mode');
  const sitesListTitleEl = document.getElementById('sites-list-title');
  const sitesCountEl = document.getElementById('sites-count');
  const addSiteFormEl = document.getElementById('add-site-form');
  const inputAddSiteEl = document.getElementById('input-add-site');
  const siteFeedbackEl = document.getElementById('site-feedback');
  const sitesListEl = document.getElementById('sites-list');
  const btnClearSitesEl = document.getElementById('btn-clear-sites');
  const optDisableCodeEditorsEl = document.getElementById('opt-disable-code-editors');
  const optDisableContentEditableEl = document.getElementById('opt-disable-contenteditable');
  const storageUsageTextEl = document.getElementById('storage-usage-text');
  const optStoreOriginalWordsEl = document.getElementById('opt-store-original-words');
  const wordStorageStatusEl = document.getElementById('word-storage-status');
  const wordStorageFeedbackEl = document.getElementById('word-storage-feedback');
  const btnRefreshWordStorageEl = document.getElementById('btn-refresh-word-storage');
  let currentStoreOriginalWords = null;
  let wordStorageBusy = false;
  let wordStorageRefreshPending = false;
  let exportPrivacyConfirmation = null;
  let clipboardPrivacyConfirmation = 0;

  // Tab 7 controls
  const expSettingsEl = document.getElementById('exp-settings');
  const expDictsEl = document.getElementById('exp-dicts');
  const expSnippetsEl = document.getElementById('exp-snippets');
  const expSitesEl = document.getElementById('exp-sites');
  const expKeyModelEl = document.getElementById('exp-key-model');
  const expUsageMetricsEl = document.getElementById('exp-usage-metrics');
  const btnExportJsonEl = document.getElementById('btn-export-json');
  const btnImportJsonEl = document.getElementById('btn-import-json');
  const inputImportJsonEl = document.getElementById('input-import-json');
  const backupFeedbackEl = document.getElementById('backup-feedback');
  const importConfirmBoxEl = document.getElementById('import-confirm-box');
  const importConfirmSummaryEl = document.getElementById('import-confirm-summary');
  const importDroppedListEl = document.getElementById('import-dropped-list');
  const btnImportConfirmEl = document.getElementById('btn-import-confirm');
  const btnImportCancelEl = document.getElementById('btn-import-cancel');
  const btnResetSettingsEl = document.getElementById('btn-reset-settings');
  const btnResetAllEl = document.getElementById('btn-reset-all');
  const resetFeedbackEl = document.getElementById('reset-feedback');
  const optDebugEl = document.getElementById('opt-debug');
  const diagLoadTimeEl = document.getElementById('diag-load-time');
  const diagDbSizeEl = document.getElementById('diag-db-size');
  const diagSemanticEl = document.getElementById('diag-semantic');
  const diagRuMorphEl = document.getElementById('diag-ru-morph');
  const diagNeuralEl = document.getElementById('diag-neural');
  const diagSymSpellEl = document.getElementById('diag-symspell');
  const diagAvgPingEl = document.getElementById('diag-avg-ping');
  const diagCacheStatsEl = document.getElementById('diag-cache-stats');
  const diagAutocorrectSummaryEl = document.getElementById('diag-autocorrect-summary');
  const diagUsageEl = document.getElementById('diag-usage');
  const diagUsageSubEl = document.getElementById('diag-usage-sub');
  const btnRefreshDiagEl = document.getElementById('btn-refresh-diag');
  const filterUndoneOnlyEl = document.getElementById('filter-undone-only');
  const btnCopyUndoneJsonEl = document.getElementById('btn-copy-undone-json');
  const btnClearAutocorrectLogEl = document.getElementById('btn-clear-autocorrect-log');
  const diagFeedbackEl = document.getElementById('diag-feedback');
  const autocorrectLogBodyEl = document.getElementById('autocorrect-log-body');
  const suppressedRulesCountEl = document.getElementById('suppressed-rules-count');
  const btnClearSuppressedRulesEl = document.getElementById('btn-clear-suppressed-rules');
  const suppressedRulesListEl = document.getElementById('suppressed-rules-list');
  const btnResetTypingStatsEl = document.getElementById('btn-reset-typing-stats');
  const statTodayValEl = document.getElementById('stat-today-val');
  const statTodaySubEl = document.getElementById('stat-today-sub');
  const statWeekValEl = document.getElementById('stat-week-val');
  const statWeekSubEl = document.getElementById('stat-week-sub');
  const statAllValEl = document.getElementById('stat-all-val');
  const statAllSubEl = document.getElementById('stat-all-sub');
  const statSpeedValEl = document.getElementById('stat-speed-val');
  const statSpeedSubEl = document.getElementById('stat-speed-sub');
  const btnHeatmapRuEl = document.getElementById('btn-heatmap-ru');
  const btnHeatmapEnEl = document.getElementById('btn-heatmap-en');
  const keyboardHeatmapEl = document.getElementById('keyboard-heatmap');
  const heatmapSummaryEl = document.getElementById('heatmap-summary');
  const heatmapEngineStatusEl = document.getElementById('heatmap-engine-status');
  const heatmapPairsListEl = document.getElementById('heatmap-pairs-list');
  const topTyposListEl = document.getElementById('top-typos-list');
  const typingStatsFeedbackEl = document.getElementById('typing-stats-feedback');

  let currentSettings = SETTINGS_MOD ? SETTINGS_MOD.mergeSettings({}) : {};
  let currentUserDict = {};
  let currentIgnoredWords = {};
  let currentSuppressedAutocorrects = {};
  let currentUserBigrams = [];
  let currentUserTrigrams = [];
  let currentSnippets = {};
  let currentLangCounts = {};
  let currentAutocorrectLog = [];
  let currentTypingStats = null;
  let currentUsageMetrics = null;
  let lastDiagStats = null;
  let activeHeatmapLayout = 'ru';
  let symSpellPollTimer = null;
  let editingSnippetKey = null;
  let confirmClearDictArmed = false;
  let confirmResetAllArmed = false;
  let pendingImportResult = null;
  let recordingTarget = null; // 'layoutHotkey' | 'pauseTabHotkey' | null
  // Draft copy. Keep the two languages and the three equally weighted
  // actions together. Nothing on this screen saves until a choice is made.
  const disclosureCopy = {
    ru: {
      title: 'Настройте приватность T9',
      input: 'Для подсказок и исправлений T9 обрабатывает ввод, небольшой контекст редактора и выделенный текст в браузере. Словари и модель работают локально. Сайт видит введённый и принятый текст. Чувствительные поля распознаются не всегда. Отключайте T9 на конфиденциальных сайтах.',
      storage: 'В обоих режимах сохраняются локальные числовые показатели. Без автосохранения T9 не записывает новые слова, связки и тексты исправлений и не учится на отменах. С персонализацией T9 сохраняет эти данные в профиле для улучшения подсказок.',
      history: 'Смена режима и отзыв согласия не удаляют прежние записи. После запуска T9 может использовать их и в разрешённых приватных окнах. Удалить их можно в настройках. Копирование и экспорт выполняются отдельно. JSON не зашифрован.',
      page: 'Разрешить ограниченные видимые фрагменты страницы для контекстных подсказок',
      private: 'Разрешить обработку в приватных окнах без сохранения ввода, если разрешено браузером',
      basic: 'Начать без автоматического сохранения слов', personal: 'Начать с персонализацией',
      later: 'Не сейчас', revoke: 'Отозвать согласие', retry: 'Проверить ещё раз', settings: 'Открыть настройки и управление данными',
      pending: 'T9 на паузе до вашего выбора.', off: 'T9 на паузе. Вы можете вернуться позже.',
      active: 'Выбран режим без автосохранения слов.', learning: 'Выбрана персонализация.',
      limits: 'Действуют общий выключатель и ограничения сайтов.',
      busy: 'Проверяем выбор…', error: 'Не удалось подтвердить выбор. Проверьте состояние и повторите.',
      locked: 'Менять согласие можно только в обычном окне.'
    },
    en: {
      title: 'Choose your T9 privacy settings',
      input: 'For suggestions and corrections, T9 processes your typing, limited editor context and selected text in your browser. The dictionaries and model run locally. Sites see text you type or accept. Sensitive fields are not always recognized. Disable T9 on confidential sites.',
      storage: 'Both modes keep local numerical metrics. Without automatic storage, T9 does not record new words, word combinations or correction text, or learn from undo. Personalization saves these records in your browser profile to improve suggestions.',
      history: 'Changing modes or withdrawing consent keeps earlier records. Once active, T9 can use them even in private windows if you allow private processing. Delete them in settings. Copy and export are separate actions. JSON backups are not encrypted.',
      page: 'Allow limited visible page text for contextual suggestions',
      private: 'Allow processing in private windows without saving input, subject to browser permission',
      basic: 'Start without automatic word storage', personal: 'Start with personalization',
      later: 'Not now', revoke: 'Withdraw consent', retry: 'Check again', settings: 'Open settings and manage data',
      pending: 'T9 is paused until you choose.', off: 'T9 is paused. You can return later.',
      active: 'Automatic word storage is off.', learning: 'Personalization is selected.',
      limits: 'The main switch and site restrictions still apply.',
      busy: 'Checking your choice…', error: 'Could not confirm your choice. Check the current status and try again.',
      locked: 'Use a regular window to change consent.'
    }
  };

  function initDisclosure() {
    const panel = document.getElementById('disclosure');
    if (!panel) return;
    const field = name => document.getElementById('disclosure-' + name);
    const lang = field('lang');
    if (!lang) return;
    lang.value = /^ru/i.test(chrome.i18n?.getUILanguage?.() || 'ru') ? 'ru' : 'en';
    let state, busy = false, error = false, dirty = false;
    function render() {
      const t = disclosureCopy[lang.value] || disclosureCopy.ru;
      panel.lang = lang.value;
      for (const id of ['title','input','storage','history','page','private','basic','personal','settings','retry']) {
        field(id).textContent = t[id];
      }
      field('later').textContent = state?.active ? t.revoke : t.later;
      field('actions').disabled = busy || error || !state || state.readOnly;
      field('retry').hidden = !error;
      field('status').textContent = busy ? t.busy : error ? t.error : state?.readOnly ? t.locked :
        state?.active ? (state.mode === 'personal' ? t.learning : t.active) + ' ' + t.limits :
        state?.mode === 'later' ? t.off : t.pending;
    }
    function sync(mode) {
      if (busy) { dirty = true; return; }
      busy = true;
      render();
      const request = mode ? {
        type: 'T9_DISCLOSURE_CHOOSE', expected: state.expected, mode,
        page: field('context').checked, privateWindows: field('incognito').checked
      } : { type: 'T9_DISCLOSURE_STATE' };
      let done = false;
      const timer = setTimeout(() => finish(null), 15000);
      function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        busy = false;
        error = !result?.ok || typeof result.expected !== 'string' || (mode && mode !== result.mode);
        if (!error) {
          state = result;
          field('context').checked = state.page;
          field('incognito').checked = state.privateWindows;
        }
        render();
        const refresh = dirty && !error;
        dirty = false;
        if (refresh) sync();
      }
      try {
        chrome.runtime.sendMessage(request, res => finish(chrome.runtime.lastError ? null : res));
      } catch (_) { finish(null); }
    }
    lang.addEventListener('change', render);
    for (const mode of ['basic','personal','later']) {
      field(mode).addEventListener('click', () => sync(mode));
    }
    field('retry').addEventListener('click', () => sync());
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes.privacyDisclosureDecision || changes.privacyDisclosureCommit ||
          changes.storeOriginalWords)) sync();
    });
    sync();
  }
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
  function recordDropped(dropped, section, item, reason) {
    if (!Array.isArray(dropped)) return;
    dropped.push({ section, item: String(item || ''), reason });
  }

  function validateLearnableTokenReason(word, effectiveSettings) {
    const cfg = effectiveSettings || currentSettings;
    const allowDigits = !cfg.ignoreWordsWithDigits;
    const allowHyphen = cfg.hyphenSupport !== false;
    if (!word) return 'пустое слово';
    if (!allowHyphen && word.indexOf('-') !== -1) {
      return 'дефисы запрещены настройкой «Поддержка дефисов»';
    }
    if (!allowDigits && /\d/.test(word)) {
      return 'цифры запрещены настройкой «Игнорировать слова с цифрами»';
    }
    const re = allowDigits ? ALNUM_LEARNABLE_RE : PURE_LEARNABLE_RE;
    if (!re.test(word)) {
      return 'недопустимые символы в слове';
    }
    return '';
  }

  function sanitizeUserDict(raw, effectiveSettings, dropped) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const entry = raw[k];
      if (!isPlainObject(entry) || typeof entry.word !== 'string') {
        recordDropped(dropped, 'Личный словарь', k, 'некорректный формат записи');
        continue;
      }
      const word = entry.word.trim().toLowerCase();
      const rejectReason = validateLearnableTokenReason(word, effectiveSettings);
      if (rejectReason) {
        recordDropped(dropped, 'Личный словарь', word || k, rejectReason);
        continue;
      }
      const count = Number(entry.count);
      const addedAt = Number(entry.addedAt);
      const source = typeof entry.source === 'string' && entry.source.trim() ? entry.source.trim() : 'manual';
      out[word] = {
        word,
        count: Number.isFinite(count) && count >= 1 ? Math.round(count) : 1,
        source,
        addedAt: Number.isFinite(addedAt) && addedAt > 0 ? addedAt : Date.now()
      };
    }
    return out;
  }

  function sanitizeIgnoredWords(raw, dropped) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const entry = raw[k];
      const rawWord = isPlainObject(entry) && typeof entry.word === 'string' ? entry.word : k;
      const word = String(rawWord || '').trim().toLowerCase();
      if (!word || /\s/.test(word)) {
        recordDropped(dropped, 'Исключения', rawWord || k, 'пустое слово или пробелы');
        continue;
      }
      const addedAt = isPlainObject(entry) ? Number(entry.addedAt) : 0;
      out[word] = { word, addedAt: Number.isFinite(addedAt) && addedAt > 0 ? addedAt : Date.now() };
    }
    return out;
  }

  function sanitizeSuppressedAutocorrects(raw, dropped) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const entry = raw[k];
      if (!isPlainObject(entry)) {
        recordDropped(dropped, 'Подавление автозамен', k, 'некорректный формат записи');
        continue;
      }
      const orig = String(entry.original || '').trim().toLowerCase();
      const repl = String(entry.replaced || '').trim().toLowerCase();
      if (!orig || !repl || orig === repl) {
        recordDropped(dropped, 'Подавление автозамен', k, 'некорректная пара замены');
        continue;
      }
      const key = `${orig}\t${repl}`;
      const undoCount = Math.max(0, Math.min(999, Math.round(Number(entry.undoCount) || 0)));
      const updatedAt = Number(entry.updatedAt);
      out[key] = {
        original: orig,
        replaced: repl,
        undoCount,
        suppressed: Boolean(entry.suppressed),
        source:
          entry.source === 'undo' || entry.source === 'toast' || entry.source === 'popup'
            ? entry.source
            : 'manual',
        updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now()
      };
    }
    return out;
  }

  function sanitizeUserBoosts(raw, dropped) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const word = String(k || '').trim().toLowerCase();
      if (!word || /\s/.test(word)) {
        recordDropped(dropped, 'Рейтинг слов (boost)', k, 'пустое слово или пробелы');
        continue;
      }
      const val = Number(raw[k]);
      if (Number.isFinite(val) && val > 0) {
        out[word] = Math.min(Math.round(val), 10000);
      } else {
        recordDropped(dropped, 'Рейтинг слов (boost)', word, 'некорректное значение счётчика');
      }
    }
    return out;
  }

  function sanitizeUserBoostTimestamps(raw, validBoosts, dropped) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    const hasFilter = isPlainObject(validBoosts);
    for (const k of Object.keys(raw)) {
      const word = String(k || '').trim().toLowerCase();
      if (!word || /\s/.test(word)) {
        recordDropped(dropped, 'Время использования (boost)', k, 'пустое слово или пробелы');
        continue;
      }
      if (hasFilter && !Object.prototype.hasOwnProperty.call(validBoosts, word)) {
        recordDropped(dropped, 'Время использования (boost)', word, 'нет соответствующего слова в рейтинге boost');
        continue;
      }
      const ts = Number(raw[k]);
      if (Number.isFinite(ts) && ts > 0) {
        out[word] = Math.round(ts);
      } else {
        recordDropped(dropped, 'Время использования (boost)', word, 'некорректная метка времени');
      }
    }
    return out;
  }

  function sanitizeUserBigrams(raw, effectiveSettings, dropped) {
    if (!Array.isArray(raw)) return [];
    const dedup = new Map();
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i];
      if (!Array.isArray(item) || item.length < 2) {
        recordDropped(dropped, 'Биграммы', `#${i + 1}`, 'некорректный формат записи');
        continue;
      }
      const prev = String(item[0] || '').trim().toLowerCase();
      const next = String(item[1] || '').trim().toLowerCase();
      const prevReason = validateLearnableTokenReason(prev, effectiveSettings);
      const nextReason = validateLearnableTokenReason(next, effectiveSettings);
      if (prevReason || nextReason) {
        recordDropped(dropped, 'Биграммы', `${prev} ${next}`.trim(), prevReason || nextReason);
        continue;
      }
      const count = Number(item[2]);
      const updatedAt = Number(item[3]);
      const safeCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 1;
      const safeUpdated = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
      const key = `${prev}\t${next}`;
      const existing = dedup.get(key);
      if (!existing || safeCount > existing[2]) {
        dedup.set(key, [prev, next, safeCount, safeUpdated]);
      }
    }
    const list = Array.from(dedup.values());
    if (list.length > MAX_BIGRAMS) {
      list.sort((a, b) => b[2] - a[2] || b[3] - a[3]);
      for (let i = MAX_BIGRAMS; i < list.length; i += 1) {
        recordDropped(dropped, 'Биграммы', `${list[i][0]} ${list[i][1]}`, `превышен лимит (${MAX_BIGRAMS})`);
      }
      list.length = MAX_BIGRAMS;
    }
    return list;
  }

  function sanitizeUserTrigrams(raw, effectiveSettings, dropped) {
    if (!Array.isArray(raw)) return [];
    const dedup = new Map();
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i];
      if (!Array.isArray(item) || item.length < 3) {
        recordDropped(dropped, 'Триграммы', `#${i + 1}`, 'некорректный формат записи');
        continue;
      }
      const prev2 = String(item[0] || '').trim().toLowerCase();
      const prev1 = String(item[1] || '').trim().toLowerCase();
      const next = String(item[2] || '').trim().toLowerCase();
      const r0 = validateLearnableTokenReason(prev2, effectiveSettings);
      const r1 = validateLearnableTokenReason(prev1, effectiveSettings);
      const r2 = validateLearnableTokenReason(next, effectiveSettings);
      if (r0 || r1 || r2) {
        recordDropped(dropped, 'Триграммы', `${prev2} ${prev1} ${next}`.trim(), r0 || r1 || r2);
        continue;
      }
      const count = Number(item[3]);
      const updatedAt = Number(item[4]);
      const safeCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 1;
      const safeUpdated = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
      const key = `${prev2}\t${prev1}\t${next}`;
      const existing = dedup.get(key);
      if (!existing || safeCount > existing[3]) {
        dedup.set(key, [prev2, prev1, next, safeCount, safeUpdated]);
      }
    }
    const list = Array.from(dedup.values());
    if (list.length > MAX_TRIGRAMS) {
      list.sort((a, b) => b[3] - a[3] || b[4] - a[4]);
      for (let i = MAX_TRIGRAMS; i < list.length; i += 1) {
        recordDropped(dropped, 'Триграммы', `${list[i][0]} ${list[i][1]} ${list[i][2]}`, `превышен лимит (${MAX_TRIGRAMS})`);
      }
      list.length = MAX_TRIGRAMS;
    }
    return list;
  }

  function sanitizeUserSnippets(raw, dropped) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const k of Object.keys(raw)) {
      const item = raw[k];
      if (!isPlainObject(item) || typeof item.trigger !== 'string' || typeof item.expansion !== 'string') {
        recordDropped(dropped, 'Сниппеты', k, 'некорректный формат записи');
        continue;
      }
      const trigger = item.trigger.trim();
      const expansion = item.expansion.trim();
      if (!trigger || /\s/.test(trigger) || !expansion) {
        recordDropped(dropped, 'Сниппеты', trigger || k, 'пустой триггер/замена или пробел в триггере');
        continue;
      }
      const updatedAt = Number(item.updatedAt);
      const caseSensitive = item.caseSensitive === true;
      const mapKey = caseSensitive ? trigger : trigger.toLowerCase();
      out[mapKey] = {
        trigger,
        expansion,
        caseSensitive,
        updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now()
      };
    }
    return out;
  }

  function sanitizeKeyMisses(raw, dropped) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const ch of Object.keys(raw)) {
      if (ch.length !== 1) {
        recordDropped(dropped, 'Модель клавиатуры', ch, 'ожидается один символ клавиши');
        continue;
      }
      const item = raw[ch];
      if (!isPlainObject(item) || !isPlainObject(item.wrong)) {
        recordDropped(dropped, 'Модель клавиатуры', ch, 'некорректный формат записи');
        continue;
      }
      const wrongOut = {};
      let sumWrong = 0;
      for (const wKey of Object.keys(item.wrong)) {
        if (wKey !== '_omit' && wKey.length !== 1) continue;
        const wCnt = Number(item.wrong[wKey]);
        if (!Number.isFinite(wCnt) || wCnt < 1) continue;
        const cleanCnt = Math.min(100000, Math.round(wCnt));
        wrongOut[wKey] = cleanCnt;
        sumWrong += cleanCnt;
      }
      if (sumWrong <= 0) {
        recordDropped(dropped, 'Модель клавиатуры', ch, 'нет валидных промахов');
        continue;
      }
      const rawTotal = Number(item.count);
      const cleanTotal =
        Number.isFinite(rawTotal) && rawTotal >= 1
          ? Math.min(1000000, Math.max(sumWrong, Math.round(rawTotal)))
          : sumWrong;
      out[ch] = { count: cleanTotal, wrong: wrongOut };
    }
    return out;
  }

  const BACKUP_USAGE_VERSION = 2;
  const BACKUP_USAGE_AC_TYPES = ['typo', 'layout', 'lookback', 'split/merge', 'ru-morph', 'snippet', 'punctuation'];
  const BACKUP_USAGE_SOURCES = ['neural', 'ngram', 'morph', 'userDict', 'session'];
  const BACKUP_USAGE_LATENCY_BUCKETS = 10;
  const BACKUP_USAGE_LATENCY_STAGES = ['ready', 'engine', 'client', 'render'];
  const BACKUP_USAGE_LATENCY_MSG_TYPES = ['T9_QUERY', 'T9_NEXT_WORD', 'T9_AUTOCORRECT'];

  function sanitizeUsageMetrics(raw) {
    const safeInt = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(1000000000, Math.floor(n)) : 0;
    };
    const emptyHist = () => ({
      buckets: new Array(BACKUP_USAGE_LATENCY_BUCKETS).fill(0),
      count: 0,
      sumMs: 0
    });
    const sanitizeHist = (h) => {
      const out = emptyHist();
      if (!isPlainObject(h)) return out;
      let sumBuckets = 0;
      if (Array.isArray(h.buckets)) {
        for (let i = 0; i < BACKUP_USAGE_LATENCY_BUCKETS; i += 1) {
          const c = safeInt(h.buckets[i]);
          out.buckets[i] = c;
          sumBuckets += c;
        }
      }
      out.count = Math.max(safeInt(h.count), sumBuckets);
      const rawSum = Number(h.sumMs);
      out.sumMs = Number.isFinite(rawSum) && rawSum >= 0 ? Math.round(rawSum * 100) / 100 : 0;
      return out;
    };
    const suggestions = {
      shown: 0,
      acceptedRank1: 0,
      acceptedRank2: 0,
      acceptedRank3Plus: 0,
      dismissed: 0
    };
    const sources = {};
    for (const s of BACKUP_USAGE_SOURCES) sources[s] = 0;
    const autocorrect = {};
    for (const t of BACKUP_USAGE_AC_TYPES) autocorrect[t] = { applied: 0, undone: 0, lateEdited: 0 };
    const byMessageType = {};
    for (const mt of BACKUP_USAGE_LATENCY_MSG_TYPES) {
      byMessageType[mt] = {
        ready: emptyHist(),
        engine: emptyHist(),
        client: emptyHist(),
        render: emptyHist(),
        cacheHits: 0,
        cacheMisses: 0
      };
    }
    const latency = {
      ready: emptyHist(),
      engine: emptyHist(),
      client: emptyHist(),
      render: emptyHist(),
      byMessageType
    };

    if (!isPlainObject(raw)) {
      return {
        version: BACKUP_USAGE_VERSION,
        seriesVersion: BACKUP_USAGE_VERSION,
        legacySeriesDiscarded: false,
        suggestions,
        sources,
        autocorrect,
        latency
      };
    }
    // Не объединяем несопоставимую серию v1 с v2
    const rawVer = Number(raw.version) || 1;
    if (rawVer !== BACKUP_USAGE_VERSION) {
      return {
        version: BACKUP_USAGE_VERSION,
        seriesVersion: BACKUP_USAGE_VERSION,
        legacySeriesDiscarded: true,
        suggestions,
        sources,
        autocorrect,
        latency
      };
    }
    if (isPlainObject(raw.suggestions)) {
      suggestions.shown = safeInt(raw.suggestions.shown);
      suggestions.acceptedRank1 = safeInt(raw.suggestions.acceptedRank1);
      suggestions.acceptedRank2 = safeInt(raw.suggestions.acceptedRank2);
      suggestions.acceptedRank3Plus = safeInt(raw.suggestions.acceptedRank3Plus);
      suggestions.dismissed = safeInt(raw.suggestions.dismissed);
    }
    const views = {};
    for (const name of ['inline', 'chip', 'popup']) {
      views[name] = {};
      for (const key of ['shown', 'accepted', 'closed', 'continued']) {
        views[name][key] = safeInt(raw.views?.[name]?.[key]);
      }
    }
    if (isPlainObject(raw.sources)) {
      for (const s of BACKUP_USAGE_SOURCES) sources[s] = safeInt(raw.sources[s]);
    }
    if (isPlainObject(raw.autocorrect)) {
      for (const t of BACKUP_USAGE_AC_TYPES) {
        if (isPlainObject(raw.autocorrect[t])) {
          autocorrect[t] = {
            applied: safeInt(raw.autocorrect[t].applied),
            undone: safeInt(raw.autocorrect[t].undone),
            lateEdited: safeInt(raw.autocorrect[t].lateEdited)
          };
        }
      }
    }
    if (isPlainObject(raw.latency)) {
      for (const st of BACKUP_USAGE_LATENCY_STAGES) {
        latency[st] = sanitizeHist(raw.latency[st]);
      }
      if (isPlainObject(raw.latency.byMessageType)) {
        for (const mt of BACKUP_USAGE_LATENCY_MSG_TYPES) {
          const rawMt = raw.latency.byMessageType[mt];
          if (!isPlainObject(rawMt)) continue;
          for (const st of BACKUP_USAGE_LATENCY_STAGES) {
            byMessageType[mt][st] = sanitizeHist(rawMt[st]);
          }
          byMessageType[mt].cacheHits = safeInt(rawMt.cacheHits);
          byMessageType[mt].cacheMisses = safeInt(rawMt.cacheMisses);
        }
      }
    }
    return {
      version: BACKUP_USAGE_VERSION,
      seriesVersion: BACKUP_USAGE_VERSION,
      legacySeriesDiscarded: Boolean(raw.legacySeriesDiscarded),
      views,
      suggestions,
      sources,
      autocorrect,
      latency
    };
  }

  function parseAndValidateBackup(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      return { ok: false, error: 'Некорректный JSON-файл (ошибка синтаксиса)' };
    }

    if (!isPlainObject(parsed)) {
      return { ok: false, error: 'Неверная структура файла: ожидается JSON-объект' };
    }
    if (parsed.format !== 'ru-en-t9-backup') {
      return { ok: false, error: 'Файл не является резервной копией T9 (неверный формат)' };
    }
    if (
      typeof parsed.schemaVersion !== 'number' ||
      !Number.isInteger(parsed.schemaVersion) ||
      parsed.schemaVersion < 1 ||
      parsed.schemaVersion > BACKUP_SCHEMA_VERSION
    ) {
      return {
        ok: false,
        error:
          typeof parsed.schemaVersion === 'number' && parsed.schemaVersion > BACKUP_SCHEMA_VERSION
            ? `Неподдерживаемая версия схемы резервной копии (v${parsed.schemaVersion}; поддерживается до v${BACKUP_SCHEMA_VERSION})`
            : 'Неподдерживаемая версия схемы резервной копии'
      };
    }
    if (!isPlainObject(parsed.data)) {
      return { ok: false, error: 'Отсутствует раздел data в резервной копии' };
    }

    const data = parsed.data;
    const migratedFromVersion = parsed.schemaVersion < BACKUP_SCHEMA_VERSION ? parsed.schemaVersion : null;
    const hasAnyKnownSection =
      'settings' in data ||
      'disabledSites' in data ||
      'allowedSites' in data ||
      'siteFilterMode' in data ||
      'userDict' in data ||
      'ignoredWords' in data ||
      'suppressedAutocorrects' in data ||
      'userBoosts' in data ||
      'userBoostTimestamps' in data ||
      'userBigrams' in data ||
      'userTrigrams' in data ||
      'userSnippets' in data ||
      'personalKeyMisses' in data ||
      'usageMetrics' in data;
    if (!hasAnyKnownSection) {
      return { ok: false, error: 'В резервной копии нет поддерживаемых разделов данных' };
    }

    if ('settings' in data && !isPlainObject(data.settings)) {
      return { ok: false, error: 'Повреждён раздел settings' };
    }
    if ('disabledSites' in data && !Array.isArray(data.disabledSites)) {
      return { ok: false, error: 'Повреждён раздел disabledSites' };
    }
    if ('allowedSites' in data && !Array.isArray(data.allowedSites)) {
      return { ok: false, error: 'Повреждён раздел allowedSites' };
    }
    if ('userDict' in data && !isPlainObject(data.userDict)) {
      return { ok: false, error: 'Повреждён раздел userDict' };
    }
    if ('ignoredWords' in data && !isPlainObject(data.ignoredWords)) {
      return { ok: false, error: 'Повреждён раздел ignoredWords' };
    }
    if ('suppressedAutocorrects' in data && !isPlainObject(data.suppressedAutocorrects)) {
      return { ok: false, error: 'Повреждён раздел suppressedAutocorrects' };
    }
    if ('userBoosts' in data && !isPlainObject(data.userBoosts)) {
      return { ok: false, error: 'Повреждён раздел userBoosts' };
    }
    if ('userBoostTimestamps' in data && !isPlainObject(data.userBoostTimestamps)) {
      return { ok: false, error: 'Повреждён раздел userBoostTimestamps' };
    }
    if ('userBigrams' in data && !Array.isArray(data.userBigrams)) {
      return { ok: false, error: 'Повреждён раздел userBigrams' };
    }
    if ('userTrigrams' in data && !Array.isArray(data.userTrigrams)) {
      return { ok: false, error: 'Повреждён раздел userTrigrams' };
    }
    if ('userSnippets' in data && !isPlainObject(data.userSnippets)) {
      return { ok: false, error: 'Повреждён раздел userSnippets' };
    }
    if ('personalKeyMisses' in data && !isPlainObject(data.personalKeyMisses)) {
      return { ok: false, error: 'Повреждён раздел personalKeyMisses' };
    }
    if ('usageMetrics' in data && !isPlainObject(data.usageMetrics)) {
      return { ok: false, error: 'Повреждён раздел usageMetrics' };
    }

    const patchToSave = {};
    const summaryParts = [];
    const dropped = [];

    // 1. Сначала вычисляем итоговую конфигурацию (включая миграцию устаревших полей настроек).
    let effectiveSettings = normalizeSettings(currentSettings);
    if ('settings' in data) {
      const migratedImported = normalizeSettings(data.settings);
      const rawSettingsOverlay = { ...data.settings };
      // A backup cannot silently enable or disable this separately verified privacy preference.
      delete rawSettingsOverlay.storeOriginalWords;
      delete rawSettingsOverlay.privacyDisclosureDecision;
      delete rawSettingsOverlay.privacyDisclosureCommit;
      if (rawSettingsOverlay.yoMode === undefined && typeof rawSettingsOverlay.autoYo === 'boolean') {
        rawSettingsOverlay.yoMode = migratedImported.yoMode;
      }
      if (
        rawSettingsOverlay.acceptKey === undefined &&
        (rawSettingsOverlay.acceptWithTab !== undefined || rawSettingsOverlay.acceptWithEnter !== undefined)
      ) {
        rawSettingsOverlay.acceptKey = migratedImported.acceptKey;
      }
      if (
        rawSettingsOverlay.digitSelectionMode === undefined &&
        typeof rawSettingsOverlay.acceptWithDigits === 'boolean'
      ) {
        rawSettingsOverlay.digitSelectionMode = migratedImported.digitSelectionMode;
      }
      const merged = normalizeSettings({ ...currentSettings, ...rawSettingsOverlay });
      // Если сайты не включены в выборочный экспорт, не затираем их случайными значениями из settings.
      if (!('disabledSites' in data) && !('disabledSites' in data.settings)) {
        merged.disabledSites = currentSettings.disabledSites;
      }
      if (!('allowedSites' in data) && !('allowedSites' in data.settings)) {
        merged.allowedSites = currentSettings.allowedSites;
      }
      if (!('siteFilterMode' in data) && !('siteFilterMode' in data.settings)) {
        merged.siteFilterMode = currentSettings.siteFilterMode;
      }
      delete merged.storeOriginalWords;
      Object.assign(patchToSave, merged);
      effectiveSettings = merged;
      summaryParts.push('настройки');
    }

    if ('siteFilterMode' in data) {
      patchToSave.siteFilterMode = data.siteFilterMode === 'whitelist' ? 'whitelist' : 'blacklist';
      effectiveSettings = { ...effectiveSettings, siteFilterMode: patchToSave.siteFilterMode };
    }
    if ('disabledSites' in data) {
      patchToSave.disabledSites = SETTINGS_MOD
        ? SETTINGS_MOD.sanitizeSiteList(data.disabledSites)
        : data.disabledSites;
      effectiveSettings = { ...effectiveSettings, disabledSites: patchToSave.disabledSites };
    }
    if ('allowedSites' in data) {
      patchToSave.allowedSites = SETTINGS_MOD
        ? SETTINGS_MOD.sanitizeSiteList(data.allowedSites)
        : data.allowedSites;
      effectiveSettings = { ...effectiveSettings, allowedSites: patchToSave.allowedSites };
    }
    if ('disabledSites' in data || 'allowedSites' in data || 'siteFilterMode' in data) {
      summaryParts.push('сайты');
    }

    // 2. Восстанавливаем все разделы данных строго по effectiveSettings.
    if ('userDict' in data) {
      patchToSave.userDict = sanitizeUserDict(data.userDict, effectiveSettings, dropped);
      patchToSave.unknownCounts = {};
      summaryParts.push(`слов: ${Object.keys(patchToSave.userDict).length}`);
    }
    if ('ignoredWords' in data) {
      patchToSave.ignoredWords = sanitizeIgnoredWords(data.ignoredWords, dropped);
      summaryParts.push(`исключений: ${Object.keys(patchToSave.ignoredWords).length}`);
    }
    if ('suppressedAutocorrects' in data) {
      patchToSave.suppressedAutocorrects = sanitizeSuppressedAutocorrects(data.suppressedAutocorrects, dropped);
      summaryParts.push(`правил: ${Object.keys(patchToSave.suppressedAutocorrects).length}`);
    }
    if ('userBoosts' in data) {
      patchToSave.userBoosts = sanitizeUserBoosts(data.userBoosts, dropped);
      if ('userBoostTimestamps' in data) {
        patchToSave.userBoostTimestamps = sanitizeUserBoostTimestamps(
          data.userBoostTimestamps,
          patchToSave.userBoosts,
          dropped
        );
      } else {
        // Миграция схемы v1 -> v2: в v1 метки времени boost не сохранялись, сбрасываем устаревшие метки приёмника.
        patchToSave.userBoostTimestamps = {};
      }
    } else if ('userBoostTimestamps' in data) {
      patchToSave.userBoostTimestamps = sanitizeUserBoostTimestamps(data.userBoostTimestamps, null, dropped);
    }
    if ('userBigrams' in data) {
      patchToSave.userBigrams = sanitizeUserBigrams(data.userBigrams, effectiveSettings, dropped);
      summaryParts.push(`биграмм: ${patchToSave.userBigrams.length}`);
    }
    if ('userTrigrams' in data) {
      patchToSave.userTrigrams = sanitizeUserTrigrams(data.userTrigrams, effectiveSettings, dropped);
      summaryParts.push(`триграмм: ${patchToSave.userTrigrams.length}`);
    }
    if ('userSnippets' in data) {
      patchToSave.userSnippets = sanitizeUserSnippets(data.userSnippets, dropped);
      summaryParts.push(`сниппетов: ${Object.keys(patchToSave.userSnippets).length}`);
    }
    let importedKeyMisses;
    if ('personalKeyMisses' in data) {
      importedKeyMisses = sanitizeKeyMisses(data.personalKeyMisses, dropped);
      summaryParts.push(`модель клавиш: ${Object.keys(importedKeyMisses).length}`);
    }
    if ('usageMetrics' in data) {
      patchToSave.usageMetrics = sanitizeUsageMetrics(data.usageMetrics);
      summaryParts.push('метрики полезности');
    }

    return {
      ok: true,
      payload: patchToSave,
      importedKeyMisses,
      summaryText: summaryParts.join(', '),
      dropped,
      schemaVersion: parsed.schemaVersion,
      migratedFromVersion
    };
  }

  function loadInitial() {
    updateWordStoragePolicy();
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        {
          ...DEFAULT_SETTINGS,
          userDict: {},
          ignoredWords: {},
          suppressedAutocorrects: {},
          userBigrams: [],
          userTrigrams: [],
          userSnippets: {},
          autocorrectLog: []
        },
        (items) => {
          currentSettings = normalizeSettings(items);
          currentUserDict = isPlainObject(items && items.userDict) ? items.userDict : {};
          currentIgnoredWords = isPlainObject(items && items.ignoredWords) ? items.ignoredWords : {};
          currentSuppressedAutocorrects = isPlainObject(items && items.suppressedAutocorrects)
            ? items.suppressedAutocorrects
            : {};
          currentUserBigrams = Array.isArray(items && items.userBigrams) ? items.userBigrams : [];
          currentUserTrigrams = Array.isArray(items && items.userTrigrams) ? items.userTrigrams : [];
          currentSnippets = isPlainObject(items && items.userSnippets) ? items.userSnippets : {};
          currentAutocorrectLog = Array.isArray(items && items.autocorrectLog) ? items.autocorrectLog : [];
          renderAll();
          renderAutocorrectLog();
          renderTypingStats(currentTypingStats);
          fetchStats(currentSettings.enabledLanguages);
          updateStorageUsage();
        }
      );
    } else {
      fetchStats();
    }
  }

  // Navigation
  for (let i = 0; i < tabBtns.length; i += 1) {
    tabBtns[i].addEventListener('click', () => {
      switchTab(tabBtns[i].dataset.tab);
    });
  }

  // Quick Presets
  for (let i = 0; i < presetBtns.length; i += 1) {
    presetBtns[i].addEventListener('click', () => {
      const presetKey = presetBtns[i].dataset.preset;
      const preset = SETTING_PRESETS[presetKey];
      if (!preset) return;
      savePatch(preset.patch);
      if (presetFeedbackEl) {
        presetFeedbackEl.textContent = `Применён пресет «${preset.label}»`;
      }
    });
  }
  // Hotkey Recorder
  function startShortcutRecording(settingKey, btnEl) {
    if (!btnEl) return;
    if (recordingTarget && recordingTarget !== settingKey) {
      renderAll();
    }
    recordingTarget = settingKey;
    btnEl.classList.add('is-recording');
    btnEl.textContent = 'Нажмите клавиши…';
  }

  document.addEventListener('keydown', (event) => {
    if (!recordingTarget) return;
    event.preventDefault();
    event.stopPropagation();

    if (event.key === 'Escape') {
      recordingTarget = null;
      if (btnRecordLayoutHotkeyEl) btnRecordLayoutHotkeyEl.classList.remove('is-recording');
      if (btnRecordPauseHotkeyEl) btnRecordPauseHotkeyEl.classList.remove('is-recording');
      renderAll();
      return;
    }

    const combo = SETTINGS_MOD ? SETTINGS_MOD.formatShortcutFromEvent(event) : '';
    if (!combo) return;

    const targetKey = recordingTarget;
    recordingTarget = null;
    if (btnRecordLayoutHotkeyEl) btnRecordLayoutHotkeyEl.classList.remove('is-recording');
    if (btnRecordPauseHotkeyEl) btnRecordPauseHotkeyEl.classList.remove('is-recording');
    savePatch({ [targetKey]: combo });
  }, true);

  if (btnRecordLayoutHotkeyEl) {
    btnRecordLayoutHotkeyEl.addEventListener('click', () =>
      startShortcutRecording('layoutHotkey', btnRecordLayoutHotkeyEl)
    );
  }
  if (btnClearLayoutHotkeyEl) {
    btnClearLayoutHotkeyEl.addEventListener('click', () => {
      recordingTarget = null;
      savePatch({ layoutHotkey: '' });
    });
  }
  if (btnRecordPauseHotkeyEl) {
    btnRecordPauseHotkeyEl.addEventListener('click', () =>
      startShortcutRecording('pauseTabHotkey', btnRecordPauseHotkeyEl)
    );
  }
  if (btnClearPauseHotkeyEl) {
    btnClearPauseHotkeyEl.addEventListener('click', () => {
      recordingTarget = null;
      savePatch({ pauseTabHotkey: '' });
    });
  }

  // Tab 1 bindings
  optEnabledEl.addEventListener('change', () => savePatch({ enabled: optEnabledEl.checked }));
  optTyposEl.addEventListener('change', () => savePatch({ autocorrectTypos: optTyposEl.checked }));
  optAggressivenessEl.addEventListener('change', () =>
    savePatch({ autocorrectAggressiveness: optAggressivenessEl.value })
  );
  optMinPrefixEl.addEventListener('input', () =>
    savePatch({ minPrefixLength: Number(optMinPrefixEl.value) })
  );
  optMinAutocorrectEl.addEventListener('input', () =>
    savePatch({ minAutocorrectLength: Number(optMinAutocorrectEl.value) })
  );
  optBackspaceUndoEl.addEventListener('change', () =>
    savePatch({ backspaceUndoEnabled: optBackspaceUndoEl.checked })
  );
  optLearnOnUndoEl.addEventListener('change', () =>
    savePatch({ learnOnUndo: optLearnOnUndoEl.checked })
  );
  if (optAdaptiveAutocorrectEl) {
    optAdaptiveAutocorrectEl.addEventListener('change', () =>
      savePatch({ adaptiveAutocorrect: optAdaptiveAutocorrectEl.checked })
    );
  }
  optKeyboardProximityEl.addEventListener('change', () =>
    savePatch({ keyboardProximity: optKeyboardProximityEl.checked })
  );
  optYoModeEl.addEventListener('change', () => savePatch({ yoMode: optYoModeEl.value }));
  optHyphenSupportEl.addEventListener('change', () =>
    savePatch({ hyphenSupport: optHyphenSupportEl.checked })
  );
  optDoubleSpaceEl.addEventListener('change', () =>
    savePatch({ doubleSpaceDot: optDoubleSpaceEl.checked })
  );
  optAutoCapEl.addEventListener('change', () =>
    savePatch({ autoCapitalize: optAutoCapEl.checked })
  );
  document.getElementById('btn-reset-punctuation').addEventListener('click', () => {
    chrome.storage.local.set({ punctuationUndoCounts: {} }, () => {
      document.getElementById('punctuation-reset-status').textContent = chrome.runtime.lastError
        ? 'Не удалось сбросить отмены' : 'Все группы правил снова доступны';
    });
  });
  document.getElementById('opt-typing-speed').addEventListener('change', event =>
    savePatch({typingSpeedEnabled: event.target.checked})
  );
  optSmartRuCommasEl.addEventListener('change', () =>
    savePatch({ smartRussianCommas: optSmartRuCommasEl.value !== 'off', punctuationMode: optSmartRuCommasEl.value })
  );
  optTypographySpacesEl.addEventListener('change', () =>
    savePatch({ typographySpaces: optTypographySpacesEl.checked })
  );
  optTypographyQuotesEl.addEventListener('change', () =>
    savePatch({ typographyQuotes: optTypographyQuotesEl.checked })
  );
  optTypographyEllipsisEl.addEventListener('change', () =>
    savePatch({ typographyEllipsis: optTypographyEllipsisEl.checked })
  );
  optTypographyDashEl.addEventListener('change', () =>
    savePatch({ typographyDash: optTypographyDashEl.checked })
  );
  optTypographyRangesEl.addEventListener('change', () =>
    savePatch({ typographyRanges: optTypographyRangesEl.checked })
  );
  optIgnoreUppercaseEl.addEventListener('change', () =>
    savePatch({ ignoreUppercase: optIgnoreUppercaseEl.checked })
  );
  optIgnoreDigitsEl.addEventListener('change', () =>
    savePatch({ ignoreWordsWithDigits: optIgnoreDigitsEl.checked })
  );
  optIgnoreUrlsEl.addEventListener('change', () =>
    savePatch({ ignoreUrlsAndTags: optIgnoreUrlsEl.checked })
  );
  if (optProtectSlangEl) {
    optProtectSlangEl.addEventListener('change', () =>
      savePatch({ protectSlang: optProtectSlangEl.checked })
    );
  }

  // Tab 2 bindings
  optSuggestionsEl.addEventListener('change', () =>
    savePatch({ showSuggestions: optSuggestionsEl.checked })
  );
  optMaxSuggestionsEl.addEventListener('input', () =>
    savePatch({ maxSuggestions: Number(optMaxSuggestionsEl.value) })
  );
  optPopupDelayEl.addEventListener('input', () =>
    savePatch({ popupDelayMs: Number(optPopupDelayEl.value) })
  );
  optBigramSuggestionsEl.addEventListener('change', () =>
    savePatch({ bigramSuggestions: optBigramSuggestionsEl.checked })
  );
  if (optSemanticRerankEl) {
    optSemanticRerankEl.addEventListener('change', () =>
      savePatch({ semanticRerank: optSemanticRerankEl.checked })
    );
  }
  if (optNeuralRerankEl) {
    optNeuralRerankEl.addEventListener('change', () =>
      savePatch({ neuralRerank: optNeuralRerankEl.checked })
    );
  }
  if (optGhostComposeEl) {
    optGhostComposeEl.addEventListener('change', () =>
      savePatch({ ghostCompose: optGhostComposeEl.checked })
    );
  }
  if (optSiteStyleAdaptationEl) {
    optSiteStyleAdaptationEl.addEventListener('change', () =>
      savePatch({ siteStyleAdaptation: optSiteStyleAdaptationEl.checked })
    );
  }
  if (optSessionVocabularyEl) {
    optSessionVocabularyEl.addEventListener('change', () =>
      savePatch({ sessionVocabulary: optSessionVocabularyEl.checked })
    );
  }
  optEmojiEl.addEventListener('change', () =>
    savePatch({ emojiSuggestions: optEmojiEl.checked })
  );
  if (optSelectionToolbarEl) {
    optSelectionToolbarEl.addEventListener('change', () =>
      savePatch({ selectionToolbarEnabled: optSelectionToolbarEl.checked })
    );
  }
  if (optInlineCalculatorEl) {
    optInlineCalculatorEl.addEventListener('change', () =>
      savePatch({ inlineCalculatorEnabled: optInlineCalculatorEl.checked })
    );
  }
  optAcceptKeyEl.addEventListener('change', () => savePatch({ acceptKey: optAcceptKeyEl.value }));
  optDigitModeEl.addEventListener('change', () =>
    savePatch({ digitSelectionMode: optDigitModeEl.value })
  );
  optInsertSpaceEl.addEventListener('change', () =>
    savePatch({ insertSpaceAfterAccept: optInsertSpaceEl.checked })
  );

  // Tab 3 bindings
  if (languagesListEl) {
    languagesListEl.addEventListener('change', (event) => {
      const target = event.target;
      if (!target || !target.dataset || !target.dataset.langId) return;
      const checkboxes = Array.from(languagesListEl.querySelectorAll('input[data-lang-id]'));
      const nextIds = checkboxes
        .filter((cb) => cb.checked && cb.dataset.langId)
        .map((cb) => cb.dataset.langId);

      if (nextIds.length === 0) {
        target.checked = true;
        setFeedback(langFeedbackEl, 'Должен оставаться включённым хотя бы один язык', 'error');
        return;
      }

      setFeedback(langFeedbackEl, 'Пересборка словаря…', 'ok');
      savePatch({ enabledLanguages: nextIds });
      fetchStats(nextIds);
    });
  }
  optPriorityLanguageEl.addEventListener('change', () =>
    savePatch({ priorityLanguage: optPriorityLanguageEl.value })
  );
  optLayoutEl.addEventListener('change', () =>
    savePatch({ autocorrectLayout: optLayoutEl.checked })
  );
  optLayoutDirectionEl.addEventListener('change', () =>
    savePatch({ layoutDirection: optLayoutDirectionEl.value })
  );
  if (optTranslitSuggestionsEl) {
    optTranslitSuggestionsEl.addEventListener('change', () =>
      savePatch({ translitSuggestions: optTranslitSuggestionsEl.checked })
    );
  }

  // Tab 4 bindings
  for (let i = 0; i < themeRadios.length; i += 1) {
    themeRadios[i].addEventListener('change', (ev) => {
      if (ev.target.checked) savePatch({ theme: ev.target.value });
    });
  }
  optPopupLayoutEl.addEventListener('change', () =>
    savePatch({ popupLayout: optPopupLayoutEl.value })
  );
  optGhostDisplayEl.addEventListener('change', () =>
    savePatch({ ghostDisplay: optGhostDisplayEl.value })
  );
  optPopupPlacementEl.addEventListener('change', () =>
    savePatch({ popupPlacement: optPopupPlacementEl.value })
  );
  optPopupFontSizeEl.addEventListener('input', () =>
    savePatch({ popupFontSize: Number(optPopupFontSizeEl.value) })
  );
  optPopupDensityEl.addEventListener('change', () =>
    savePatch({ popupDensity: optPopupDensityEl.value })
  );
  optPopupRadiusEl.addEventListener('input', () =>
    savePatch({ popupRadius: Number(optPopupRadiusEl.value) })
  );
  optPopupOpacityEl.addEventListener('input', () =>
    savePatch({ popupOpacity: Number(optPopupOpacityEl.value) })
  );
  optPopupBlurEl.addEventListener('change', () =>
    savePatch({ popupBlur: optPopupBlurEl.checked })
  );
  for (let i = 0; i < colorSwatches.length; i += 1) {
    colorSwatches[i].addEventListener('click', () => {
      const hex = colorSwatches[i].dataset.color;
      if (hex) savePatch({ accentColor: hex });
    });
  }
  optAccentColorEl.addEventListener('input', () =>
    savePatch({ accentColor: optAccentColorEl.value })
  );
  optShowKeyHintsEl.addEventListener('change', () =>
    savePatch({ showKeyHints: optShowKeyHintsEl.checked })
  );
  optShowToastEl.addEventListener('change', () =>
    savePatch({ showAutocorrectToast: optShowToastEl.checked })
  );
  optToastDurationEl.addEventListener('input', () =>
    savePatch({ toastDurationMs: Number(optToastDurationEl.value) })
  );

  // Tab 5 bindings
  optLearningEnabledEl.addEventListener('change', () =>
    savePatch({ learningEnabled: optLearningEnabledEl.checked })
  );
  optLearnThresholdEl.addEventListener('input', () =>
    savePatch({ autoLearnThreshold: Number(optLearnThresholdEl.value) })
  );
  btnClearStatsEl.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(statsClearFeedbackEl, 'Не удалось очистить статистику', 'error');
        return;
      }
      currentUserBigrams = [];
      currentUserTrigrams = [];
      currentTypingStats = null;
      renderNgrams();
      renderTypingStats(null);
      setFeedback(statsClearFeedbackEl, 'Биграммы и статистика частот очищены', 'ok');
      fetchStats(currentSettings.enabledLanguages);
      updateStorageUsage();
    });
  });

  inputSearchDictEl.addEventListener('input', renderDict);

  addWordFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const word = String(inputAddWordEl.value || '').trim().toLowerCase();
    const allowDigits = !currentSettings.ignoreWordsWithDigits;
    const re = allowDigits ? ALNUM_LEARNABLE_RE : PURE_LEARNABLE_RE;
    if (!re.test(word)) {
      setFeedback(dictFeedbackEl, 'Введите корректное слово без пробелов и спецсимволов', 'error');
      return;
    }

    chrome.runtime.sendMessage({ type: 'T9_USER_DICT_ADD', word, allowDigits }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(
          dictFeedbackEl,
          res && res.reason === 'ignored' ? 'Это слово находится в исключениях' : 'Не удалось сохранить слово',
          'error'
        );
        return;
      }
      currentUserDict = res.userDict || currentUserDict;
      inputAddWordEl.value = '';
      setFeedback(dictFeedbackEl, res.alreadyExisted ? `Слово «${word}» обновлено` : `Слово «${word}» добавлено`, 'ok');
      renderDict();
      flashSaved();
      updateStorageUsage();
    });
  });

  btnBulkImportWordsEl.addEventListener('click', () => {
    const raw = String((inputBulkWordsEl && inputBulkWordsEl.value) || '').trim();
    if (!raw) {
      setFeedback(dictFeedbackEl, 'Введите список слов через запятую или с новой строки', 'error');
      return;
    }
    const words = raw.split(/[\s,;]+/).filter(Boolean);
    chrome.runtime.sendMessage(
      { type: 'T9_USER_DICT_BULK_ADD', words, allowDigits: !currentSettings.ignoreWordsWithDigits },
      (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(dictFeedbackEl, 'Не удалось импортировать список слов', 'error');
          return;
        }
        currentUserDict = res.userDict || currentUserDict;
        inputBulkWordsEl.value = '';
        setFeedback(
          dictFeedbackEl,
          `Добавлено: ${res.addedCount}, обновлено: ${res.updatedCount}, пропущено: ${res.skippedCount}`,
          'ok'
        );
        renderDict();
        flashSaved();
        updateStorageUsage();
      }
    );
  });

  dictListEl.addEventListener('click', (event) => {
    const btn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!btn || !btn.dataset.word) return;
    const word = btn.dataset.word;
    chrome.runtime.sendMessage({ type: 'T9_USER_DICT_REMOVE', word }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) return;
      currentUserDict = res.userDict || currentUserDict;
      setFeedback(dictFeedbackEl, `Удалено: «${word}»`, 'ok');
      renderDict();
      flashSaved();
      updateStorageUsage();
    });
  });

  btnClearDictEl.addEventListener('click', () => {
    if (!confirmClearDictArmed) {
      confirmClearDictArmed = true;
      btnClearDictEl.textContent = 'Нажмите ещё раз для очистки';
      return;
    }
    confirmClearDictArmed = false;
    chrome.runtime.sendMessage({ type: 'T9_USER_DICT_CLEAR' }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(dictFeedbackEl, 'Не удалось очистить личный словарь: ' + profileOperationError(res), 'error');
        return;
      }
      currentUserDict = res.userDict || {};
      setFeedback(dictFeedbackEl, 'Личный словарь очищен', 'ok');
      renderDict();
      flashSaved();
      updateStorageUsage();
    });
  });

  // Ignored Words CRUD
  addIgnoredFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const word = String(inputAddIgnoredEl.value || '').trim().toLowerCase();
    if (!word || /\s/.test(word)) {
      setFeedback(ignoredFeedbackEl, 'Введите одно слово без пробелов', 'error');
      return;
    }
    chrome.runtime.sendMessage({ type: 'T9_IGNORED_ADD', word }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(ignoredFeedbackEl, 'Не удалось добавить исключение', 'error');
        return;
      }
      currentIgnoredWords = res.ignoredWords || currentIgnoredWords;
      inputAddIgnoredEl.value = '';
      setFeedback(ignoredFeedbackEl, `Слово «${word}» добавлено в исключения`, 'ok');
      renderIgnoredWords();
      flashSaved();
      updateStorageUsage();
    });
  });

  ignoredListEl.addEventListener('click', (event) => {
    const btn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!btn || !btn.dataset.ignoredWord) return;
    const word = btn.dataset.ignoredWord;
    chrome.runtime.sendMessage({ type: 'T9_IGNORED_REMOVE', word }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) return;
      currentIgnoredWords = res.ignoredWords || currentIgnoredWords;
      setFeedback(ignoredFeedbackEl, `Удалено из исключений: «${word}»`, 'ok');
      renderIgnoredWords();
      flashSaved();
      updateStorageUsage();
    });
  });

  btnClearIgnoredEl.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'T9_IGNORED_CLEAR' }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(ignoredFeedbackEl, 'Не удалось очистить список исключений: ' + profileOperationError(res), 'error');
        return;
      }
      currentIgnoredWords = {};
      setFeedback(ignoredFeedbackEl, 'Список исключений очищен', 'ok');
      renderIgnoredWords();
      flashSaved();
      updateStorageUsage();
    });
  });

  // Personal N-grams Manager
  if (inputSearchNgramsEl) {
    inputSearchNgramsEl.addEventListener('input', renderNgrams);
  }

  if (ngramsListEl) {
    ngramsListEl.addEventListener('click', (event) => {
      const btn =
        event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
      if (!btn || !btn.dataset.ngramKind) return;
      chrome.runtime.sendMessage(
        {
          type: 'T9_NGRAM_REMOVE',
          kind: btn.dataset.ngramKind,
          prev2: btn.dataset.prev2 || '',
          prev: btn.dataset.prev || '',
          next: btn.dataset.next || ''
        },
        (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) return;
          currentUserBigrams = Array.isArray(res.userBigrams) ? res.userBigrams : currentUserBigrams;
          currentUserTrigrams = Array.isArray(res.userTrigrams) ? res.userTrigrams : currentUserTrigrams;
          setFeedback(ngramsFeedbackEl, 'Связка удалена', 'ok');
          renderNgrams();
          fetchStats(currentSettings.enabledLanguages);
          flashSaved();
          updateStorageUsage();
        }
      );
    });
  }

  if (btnClearNgramsEl) {
    btnClearNgramsEl.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'T9_NGRAMS_CLEAR' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(ngramsFeedbackEl, 'Не удалось очистить контекстные связки: ' + profileOperationError(res), 'error');
          return;
        }
        currentUserBigrams = [];
        currentUserTrigrams = [];
        setFeedback(ngramsFeedbackEl, 'Контекстные связки очищены', 'ok');
        renderNgrams();
        fetchStats(currentSettings.enabledLanguages);
        flashSaved();
        updateStorageUsage();
      });
    });
  }

  // Snippets CRUD
  optSnippetsEnabledEl.addEventListener('change', () =>
    savePatch({ snippetsEnabled: optSnippetsEnabledEl.checked })
  );
  optSnippetTriggerEl.addEventListener('change', () =>
    savePatch({ snippetTriggerMode: optSnippetTriggerEl.value })
  );

  snippetFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const trigger = String(inputSnippetTriggerEl.value || '').trim();
    const expansion = String(inputSnippetExpansionEl.value || '').trim();
    const caseSensitive = Boolean(inputSnippetCaseSensitiveEl && inputSnippetCaseSensitiveEl.checked);

    if (!trigger || /\s/.test(trigger)) {
      setFeedback(snippetFeedbackEl, 'Триггер должен быть без пробелов (например: ;mail или тк)', 'error');
      return;
    }
    if (!expansion) {
      setFeedback(snippetFeedbackEl, 'Укажите текст замены', 'error');
      return;
    }

    const nextKey = caseSensitive ? trigger : trigger.toLowerCase();
    const nextMap = { ...currentSnippets };
    if (editingSnippetKey && editingSnippetKey !== nextKey) {
      delete nextMap[editingSnippetKey];
    }
    nextMap[nextKey] = {
      trigger,
      expansion,
      caseSensitive,
      updatedAt: Date.now()
    };

    currentSnippets = nextMap;
    chrome.storage.local.set({ userSnippets: nextMap }, () => {
      flashSaved();
      updateStorageUsage();
    });
    setFeedback(
      snippetFeedbackEl,
      editingSnippetKey ? `Сниппет «${trigger}» обновлён` : `Сниппет «${trigger}» добавлен`,
      'ok'
    );
    resetSnippetEditForm();
    renderSnippets();
  });

  btnCancelSnippetEl.addEventListener('click', () => {
    resetSnippetEditForm();
    setFeedback(snippetFeedbackEl, '', '');
  });

  inputSearchSnippetsEl.addEventListener('input', renderSnippets);

  snippetsTableBodyEl.addEventListener('click', (event) => {
    const editBtn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-edit') : null;
    if (editBtn && editBtn.dataset.key) {
      const entry = currentSnippets[editBtn.dataset.key];
      if (!entry) return;
      editingSnippetKey = editBtn.dataset.key;
      snippetFormTitleEl.textContent = `Редактировать «${entry.trigger}»`;
      btnSaveSnippetEl.textContent = 'Сохранить изменения';
      btnCancelSnippetEl.hidden = false;
      inputSnippetTriggerEl.value = entry.trigger;
      inputSnippetExpansionEl.value = entry.expansion;
      if (inputSnippetCaseSensitiveEl) {
        inputSnippetCaseSensitiveEl.checked = entry.caseSensitive === true;
      }
      inputSnippetTriggerEl.focus();
      return;
    }

    const delBtn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!delBtn || !delBtn.dataset.key) return;
    const key = delBtn.dataset.key;
    const removedTrigger = currentSnippets[key] ? currentSnippets[key].trigger : key;
    const nextMap = { ...currentSnippets };
    delete nextMap[key];
    currentSnippets = nextMap;
    if (editingSnippetKey === key) resetSnippetEditForm();
    chrome.storage.local.set({ userSnippets: nextMap }, () => {
      flashSaved();
      updateStorageUsage();
    });
    setFeedback(snippetFeedbackEl, `Сниппет «${removedTrigger}» удалён`, 'ok');
    renderSnippets();
  });

  btnClearSnippetsEl.addEventListener('click', () => {
    currentSnippets = {};
    resetSnippetEditForm();
    chrome.storage.local.set({ userSnippets: {} }, () => {
      flashSaved();
      updateStorageUsage();
    });
    setFeedback(snippetFeedbackEl, 'Все сниппеты удалены', 'ok');
    renderSnippets();
  });

  // Tab 6 bindings
  optSiteModeEl.addEventListener('change', () => savePatch({ siteFilterMode: optSiteModeEl.value }));

  addSiteFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const site = normalizeSiteInput(inputAddSiteEl.value);
    if (!site) {
      setFeedback(siteFeedbackEl, 'Укажите домен или маску, например: vk.com или *.example.com', 'error');
      return;
    }
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const fieldKey = isWhitelist ? 'allowedSites' : 'disabledSites';
    const list = currentSettings[fieldKey].slice();
    if (!list.includes(site)) {
      list.push(site);
      savePatch({ [fieldKey]: list });
      setFeedback(siteFeedbackEl, `Домен «${site}» добавлен`, 'ok');
    } else {
      setFeedback(siteFeedbackEl, `Домен «${site}» уже в списке`, 'ok');
    }
    inputAddSiteEl.value = '';
  });

  sitesListEl.addEventListener('click', (event) => {
    const btn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!btn || !btn.dataset.site) return;
    const site = btn.dataset.site;
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const fieldKey = isWhitelist ? 'allowedSites' : 'disabledSites';
    const next = currentSettings[fieldKey].filter((s) => s !== site);
    savePatch({ [fieldKey]: next });
    setFeedback(siteFeedbackEl, `Домен «${site}» удалён`, 'ok');
  });

  btnClearSitesEl.addEventListener('click', () => {
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const fieldKey = isWhitelist ? 'allowedSites' : 'disabledSites';
    savePatch({ [fieldKey]: [] });
    setFeedback(siteFeedbackEl, 'Список доменов очищен', 'ok');
  });

  optDisableCodeEditorsEl.addEventListener('change', () =>
    savePatch({ disableInCodeEditors: optDisableCodeEditorsEl.checked })
  );
  optDisableContentEditableEl.addEventListener('change', () =>
    savePatch({ disableInContentEditable: optDisableContentEditableEl.checked })
  );

  // Tab 7 bindings: selective Export / Import / Resets / Debug
  function hidePendingImportConfirm() {
    pendingImportResult = null;
    if (importConfirmBoxEl) importConfirmBoxEl.hidden = true;
    if (importConfirmSummaryEl) importConfirmSummaryEl.textContent = '';
    if (importDroppedListEl) importDroppedListEl.textContent = '';
  }

  function showPendingImportConfirm(result) {
    pendingImportResult = result;
    const dropped = Array.isArray(result.dropped) ? result.dropped : [];
    if (importConfirmSummaryEl) {
      importConfirmSummaryEl.textContent = `Будут исключены записи (${dropped.length}) при импорте (${result.summaryText || 'данные'}):`;
    }
    if (importDroppedListEl) {
      importDroppedListEl.textContent = '';
      const maxVisible = Math.min(dropped.length, 25);
      for (let i = 0; i < maxVisible; i += 1) {
        const d = dropped[i];
        const li = document.createElement('li');
        li.className = 'list-row';
        const main = document.createElement('span');
        main.className = 'row-main';
        main.textContent = `${d.section}: «${d.item}»`;
        const meta = document.createElement('span');
        meta.className = 'row-meta';
        meta.textContent = d.reason;
        li.appendChild(main);
        li.appendChild(meta);
        importDroppedListEl.appendChild(li);
      }
      if (dropped.length > maxVisible) {
        const li = document.createElement('li');
        li.className = 'empty-row';
        li.textContent = `…и ещё ${dropped.length - maxVisible}`;
        importDroppedListEl.appendChild(li);
      }
    }
    if (importConfirmBoxEl) {
      importConfirmBoxEl.hidden = false;
    }
    setFeedback(
      backupFeedbackEl,
      `Исключено записей: ${dropped.length}. Проверьте причины ниже и подтвердите или отмените импорт.`,
      'error'
    );
  }

  function commitValidatedImport(result) {
    if (!chrome.storage || !chrome.storage.local) {
      setFeedback(backupFeedbackEl, 'Хранилище браузера недоступно', 'error');
      return;
    }

    const writeAndVerify = (payloadToSave) => {
      const keysToVerify = Object.keys(payloadToSave);
      storageSetChecked(payloadToSave)
        .then(() => storageGetChecked(keysToVerify))
        .then((readBack) => {
          if (!isPlainObject(readBack)) {
            throw new Error('Повторное чтение хранилища вернуло пустой ответ');
          }
          for (let i = 0; i < keysToVerify.length; i += 1) {
            const k = keysToVerify[i];
            if (!valuesEqualForReadback(payloadToSave[k], readBack[k])) {
              throw new Error(`Не удалось подтвердить запись ключа «${k}»`);
            }
          }
          if ('userDict' in payloadToSave) currentUserDict = payloadToSave.userDict;
          if ('ignoredWords' in payloadToSave) currentIgnoredWords = payloadToSave.ignoredWords;
          if ('suppressedAutocorrects' in payloadToSave) {
            currentSuppressedAutocorrects = payloadToSave.suppressedAutocorrects;
          }
          if ('userBigrams' in payloadToSave) currentUserBigrams = payloadToSave.userBigrams;
          if ('userTrigrams' in payloadToSave) currentUserTrigrams = payloadToSave.userTrigrams;
          if ('userSnippets' in payloadToSave) currentSnippets = payloadToSave.userSnippets;
          if ('typingStats' in payloadToSave && isPlainObject(payloadToSave.typingStats)) {
            currentTypingStats = {
              ...(isPlainObject(currentTypingStats) ? currentTypingStats : {}),
              ...payloadToSave.typingStats
            };
          }
          currentSettings = normalizeSettings({ ...currentSettings, ...payloadToSave });
          resetSnippetEditForm();
          renderAll();
          renderAutocorrectLog();
          fetchStats(currentSettings.enabledLanguages);
          flashSaved();
          updateStorageUsage();
          const notes = [];
          if (result.migratedFromVersion) {
            notes.push(`миграция v${result.migratedFromVersion} → v${BACKUP_SCHEMA_VERSION}`);
          }
          if (Array.isArray(result.dropped) && result.dropped.length > 0) {
            notes.push(`исключено: ${result.dropped.length}`);
          }
          const suffix = notes.length > 0 ? ` · ${notes.join(', ')}` : '';
          setFeedback(backupFeedbackEl, `Импорт успешен (${result.summaryText}${suffix})`, 'ok');
        })
        .catch((err) => {
          setFeedback(
            backupFeedbackEl,
            `Ошибка записи при импорте: ${err && err.message ? err.message : String(err)}`,
            'error'
          );
        });
    };

    if (result.importedKeyMisses !== undefined) {
      storageGetChecked({ typingStats: null })
        .then((items) => {
          const prevStats = items && isPlainObject(items.typingStats) ? items.typingStats : {};
          const mergedTypingStats = {
            version: 1,
            totalCorrections: Math.max(0, Number(prevStats.totalCorrections) || 0),
            totalSuggestionsAccepted: Math.max(0, Number(prevStats.totalSuggestionsAccepted) || 0),
            totalCharsSaved: Math.max(0, Number(prevStats.totalCharsSaved) || 0),
            totalUndos: Math.max(0, Number(prevStats.totalUndos) || 0),
            daily: isPlainObject(prevStats.daily) ? prevStats.daily : {},
            typoPairs: isPlainObject(prevStats.typoPairs) ? prevStats.typoPairs : {},
            speedWindow: Array.isArray(prevStats.speedWindow) ? prevStats.speedWindow : [],
            keyMisses: result.importedKeyMisses
          };
          writeAndVerify({ ...result.payload, typingStats: mergedTypingStats });
        })
        .catch((err) => {
          setFeedback(
            backupFeedbackEl,
            `Ошибка чтения хранилища при импорте: ${err && err.message ? err.message : String(err)}`,
            'error'
          );
        });
      return;
    }

    writeAndVerify(result.payload);
  }

  if (btnImportConfirmEl) {
    btnImportConfirmEl.addEventListener('click', () => {
      const pending = pendingImportResult;
      hidePendingImportConfirm();
      if (!pending) return;
      commitValidatedImport(pending);
    });
  }

  if (btnImportCancelEl) {
    btnImportCancelEl.addEventListener('click', () => {
      hidePendingImportConfirm();
      if (inputImportJsonEl) inputImportJsonEl.value = '';
      setFeedback(backupFeedbackEl, 'Импорт отменён', 'ok');
    });
  }

  for (const control of [expSettingsEl,expDictsEl,expSnippetsEl,expSitesEl,expKeyModelEl,expUsageMetricsEl]) {
    if (control) control.addEventListener('change', () => {
      exportPrivacyConfirmation = null;
      btnExportJsonEl.textContent = 'Экспортировать в JSON';
    });
  }

  btnExportJsonEl.addEventListener('click', () => {
    if (!chrome.storage || !chrome.storage.local) return;
    const wantSettings = !expSettingsEl || expSettingsEl.checked;
    const wantDicts = !expDictsEl || expDictsEl.checked;
    const wantSnippets = !expSnippetsEl || expSnippetsEl.checked;
    const wantSites = !expSitesEl || expSitesEl.checked;
    const wantKeyModel = !expKeyModelEl || expKeyModelEl.checked;
    const wantUsageMetrics = !expUsageMetricsEl || expUsageMetricsEl.checked;

    if (!wantSettings && !wantDicts && !wantSnippets && !wantSites && !wantKeyModel && !wantUsageMetrics) {
      setFeedback(backupFeedbackEl, 'Выберите хотя бы один раздел для экспорта', 'error');
      return;
    }

    const signature = [wantSettings,wantDicts,wantSnippets,wantSites,wantKeyModel,wantUsageMetrics].join(',');
    if (wantDicts || wantSnippets || wantSites || wantKeyModel) {
      if (!exportPrivacyConfirmation || exportPrivacyConfirmation.signature !== signature ||
          Date.now() > exportPrivacyConfirmation.until) {
        exportPrivacyConfirmation = { signature, until: Date.now() + 20000 };
        btnExportJsonEl.textContent = 'Подтвердить экспорт в JSON';
        setFeedback(backupFeedbackEl, 'В файле могут быть личные слова, сниппеты, домены и ошибки клавиатуры. JSON не зашифрован. Нажмите ещё раз для подтверждения.', 'error');
        return;
      }
    }
    exportPrivacyConfirmation = null;
    btnExportJsonEl.textContent = 'Экспортировать в JSON';

    storageGetChecked({
      ...DEFAULT_SETTINGS,
      userDict: {},
      ignoredWords: {},
      suppressedAutocorrects: {},
      userBoosts: {},
      userBoostTimestamps: {},
      userBigrams: [],
      userTrigrams: [],
      userSnippets: {},
      typingStats: null,
      usageMetrics: null
    })
      .then((items) => {
        const cleanSettings = normalizeSettings(items);
        const exportData = {};

        if (wantSettings) {
          const settingsCopy = { ...cleanSettings };
          delete settingsCopy.storeOriginalWords;
          delete settingsCopy.privacyDisclosureDecision;
          delete settingsCopy.privacyDisclosureCommit;
          if (!wantSites) {
            delete settingsCopy.disabledSites;
            delete settingsCopy.allowedSites;
            delete settingsCopy.siteFilterMode;
          }
          exportData.settings = settingsCopy;
        }
        if (wantSites) {
          exportData.siteFilterMode = cleanSettings.siteFilterMode;
          exportData.disabledSites = cleanSettings.disabledSites.slice();
          exportData.allowedSites = cleanSettings.allowedSites.slice();
        }
        if (wantDicts) {
          exportData.userDict = sanitizeUserDict(items ? items.userDict : {}, cleanSettings);
          exportData.ignoredWords = sanitizeIgnoredWords(items ? items.ignoredWords : {});
          exportData.suppressedAutocorrects = sanitizeSuppressedAutocorrects(
            items ? items.suppressedAutocorrects : {}
          );
          exportData.userBoosts = sanitizeUserBoosts(items ? items.userBoosts : {});
          exportData.userBoostTimestamps = sanitizeUserBoostTimestamps(
            items ? items.userBoostTimestamps : {},
            exportData.userBoosts
          );
          exportData.userBigrams = sanitizeUserBigrams(items ? items.userBigrams : [], cleanSettings);
          exportData.userTrigrams = sanitizeUserTrigrams(items ? items.userTrigrams : [], cleanSettings);
        }
        if (wantSnippets) {
          exportData.userSnippets = sanitizeUserSnippets(items ? items.userSnippets : {});
        }
        if (wantKeyModel) {
          const rawKeyMisses = items && isPlainObject(items.typingStats) ? items.typingStats.keyMisses : {};
          exportData.personalKeyMisses = sanitizeKeyMisses(rawKeyMisses);
        }
        if (wantUsageMetrics) {
          exportData.usageMetrics = sanitizeUsageMetrics(items ? items.usageMetrics : null);
        }

        const payload = {
          format: 'ru-en-t9-backup',
          schemaVersion: BACKUP_SCHEMA_VERSION,
          appVersion: '0.9.9',
          exportedAt: new Date().toISOString(),
          data: exportData
        };

        const jsonText = JSON.stringify(payload, null, 2);
        const dateTag = new Date().toISOString().slice(0, 10);
        const fileName = `t9-backup-${dateTag}.json`;
        const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        if (document.body) document.body.appendChild(a);
        if (typeof a.click === 'function') a.click();
        if (a.parentNode) a.parentNode.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setFeedback(backupFeedbackEl, `Запрошено скачивание резервной копии ${fileName}. Проверьте файл в загрузках.`, 'ok');
      })
      .catch((err) => {
        setFeedback(
          backupFeedbackEl,
          `Ошибка чтения хранилища при экспорте: ${err && err.message ? err.message : String(err)}`,
          'error'
        );
      });
  });

  btnImportJsonEl.addEventListener('click', () => {
    inputImportJsonEl.value = '';
    if (typeof inputImportJsonEl.click === 'function') {
      inputImportJsonEl.click();
    }
  });

  inputImportJsonEl.addEventListener('change', () => {
    const files = inputImportJsonEl.files;
    const file = files && files[0];
    if (!file) return;

    if (typeof file.size === 'number' && file.size > MAX_BACKUP_FILE_BYTES) {
      hidePendingImportConfirm();
      setFeedback(backupFeedbackEl, 'Файл слишком большой (лимит 10 МБ)', 'error');
      return;
    }

    const handleRawText = (rawText) => {
      if (inputImportJsonEl) inputImportJsonEl.value = '';
      const result = parseAndValidateBackup(rawText);
      if (!result.ok) {
        hidePendingImportConfirm();
        setFeedback(backupFeedbackEl, result.error, 'error');
        return;
      }
      if (!chrome.storage || !chrome.storage.local) return;

      if (Array.isArray(result.dropped) && result.dropped.length > 0 && importConfirmBoxEl) {
        showPendingImportConfirm(result);
        return;
      }

      hidePendingImportConfirm();
      commitValidatedImport(result);
    };

    if (typeof file.text === 'function') {
      file.text().then(handleRawText).catch(() => setFeedback(backupFeedbackEl, 'Не удалось прочитать файл', 'error'));
      return;
    }
    if (typeof FileReader !== 'undefined') {
      const reader = new FileReader();
      reader.onload = () => handleRawText(String(reader.result || ''));
      reader.onerror = () => setFeedback(backupFeedbackEl, 'Не удалось прочитать файл', 'error');
      reader.readAsText(file);
    }
  });

  btnResetSettingsEl.addEventListener('click', () => {
    const preserved = {
      disabledSites: currentSettings.disabledSites,
      allowedSites: currentSettings.allowedSites,
      siteFilterMode: currentSettings.siteFilterMode
    };
    const next = normalizeSettings({ ...DEFAULT_SETTINGS, ...preserved });
    savePatch(next, {
      onSuccess: () => {
        fetchStats(next.enabledLanguages);
        setFeedback(resetFeedbackEl, 'Настройки сброшены до значений по умолчанию (словари и сниппеты сохранены)', 'ok');
      },
      onError: (err) => {
        setFeedback(
          resetFeedbackEl,
          `Не удалось сбросить настройки: ${err && err.message ? err.message : String(err)}`,
          'error'
        );
      }
    });
  });

  if (optStoreOriginalWordsEl) optStoreOriginalWordsEl.addEventListener('change', () => {
    const requested = optStoreOriginalWordsEl.checked;
    if (currentStoreOriginalWords === null || wordStorageBusy) { renderWordStoragePolicy(); return; }
    if (requested) {
      renderWordStoragePolicy();
      document.getElementById('disclosure-personal')?.focus();
      return;
    }
    updateWordStoragePolicy(false);
  });
  if (btnRefreshWordStorageEl) btnRefreshWordStorageEl.addEventListener('click', () => updateWordStoragePolicy());

  btnResetAllEl.addEventListener('click', () => {
    if (!confirmResetAllArmed) {
      confirmResetAllArmed = true;
      btnResetAllEl.textContent = 'Нажмите ещё раз для полного сброса';
      setFeedback(resetFeedbackEl, 'Удалятся настройки, словари, связки, сниппеты, журналы и списки сайтов. T9 будет ждать нового согласия. Внешние файлы и буфер обмена останутся.', 'error');
      return;
    }
    confirmResetAllArmed = false;
    btnResetAllEl.textContent = 'Полный сброс всех данных';

    if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
      setFeedback(resetFeedbackEl, 'Не удалось связаться с фоновой службой для сброса', 'error');
      return;
    }

    btnResetAllEl.disabled = true;
    chrome.runtime.sendMessage({ type: 'T9_FULL_RESET' }, (res) => {
      btnResetAllEl.disabled = false;
      const runtimeErr = chrome.runtime && chrome.runtime.lastError;
      if (runtimeErr || !res || !res.ok) {
        const msg =
          (runtimeErr && runtimeErr.message) ||
          (res && res.error) ||
          'ошибка записи в хранилище';
        setFeedback(resetFeedbackEl, `Не удалось выполнить полный сброс: ${msg}. Проверьте текущее состояние данных.`, 'error');
        updateWordStoragePolicy(undefined, true);
        return;
      }

      const freshSettings = normalizeSettings(res.settings || {});
      currentSettings = freshSettings;
      currentUserDict = {};
      currentIgnoredWords = {};
      currentSuppressedAutocorrects = {};
      currentUserBigrams = [];
      currentUserTrigrams = [];
      currentSnippets = {};
      currentAutocorrectLog = [];
      currentTypingStats = null;
      currentUsageMetrics = null;
      hidePendingImportConfirm();
      resetSnippetEditForm();
      renderAll();
      renderAutocorrectLog();
      renderTypingStats(null);
      renderUsageMetricsDiag(null);
      fetchStats(freshSettings.enabledLanguages);
      updateStorageUsage();
      updateWordStoragePolicy();
      setFeedback(resetFeedbackEl, 'Выполнен полный сброс всех данных. T9 ждёт нового согласия', 'ok');
    });
  });

  if (btnRefreshDiagEl) {
    btnRefreshDiagEl.addEventListener('click', () => {
      fetchStats(currentSettings.enabledLanguages);
      setFeedback(diagFeedbackEl, 'Метрики обновлены', 'ok');
    });
  }

  if (filterUndoneOnlyEl) {
    filterUndoneOnlyEl.addEventListener('change', renderAutocorrectLog);
  }

  if (btnCopyUndoneJsonEl) {
    btnCopyUndoneJsonEl.addEventListener('click', () => {
      if (Date.now() > clipboardPrivacyConfirmation) {
        clipboardPrivacyConfirmation = Date.now() + 20000;
        btnCopyUndoneJsonEl.textContent = 'Подтвердить копирование в JSON';
        setFeedback(diagFeedbackEl, 'В буфер обмена попадут исходные слова, замены и контекст. Нажмите ещё раз для подтверждения.', 'error');
        return;
      }
      clipboardPrivacyConfirmation = 0;
      btnCopyUndoneJsonEl.textContent = 'Скопировать отмены из последних 50 в JSON';
      const undone = currentAutocorrectLog
        .filter((item) => item && item.undoneByBackspace)
        .reverse()
        .map((item) => ({
          original: item.original,
          replaced: item.replaced,
          prevWord: item.prevWord || '',
          undoneByBackspace: true,
          timestamp: item.timestamp || 0,
          isoTime: item.timestamp ? new Date(item.timestamp).toISOString() : ''
        }));
      const jsonText = JSON.stringify({
        scope: 'recentAutocorrectLog', limit: 50, sampled: currentAutocorrectLog.length, undone
      }, null, 2);

      const finishOk = () => {
        setFeedback(
          diagFeedbackEl,
          `Скопировано отмен: ${undone.length} из последних ${currentAutocorrectLog.length} записей журнала`,
          'ok'
        );
      };

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(jsonText).then(finishOk).catch(() => {
          setFeedback(diagFeedbackEl, 'Не удалось получить доступ к буферу обмена', 'error');
        });
        return;
      }

      if (document.body && typeof document.execCommand === 'function') {
        const ta = document.createElement('textarea');
        ta.value = jsonText;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try {
          if (!document.execCommand('copy')) throw new Error('Буфер обмена недоступен');
          finishOk();
        } catch (_) {
          setFeedback(diagFeedbackEl, 'Буфер обмена недоступен в этом окружении', 'error');
        } finally {
          ta.remove();
        }
      } else {
        setFeedback(diagFeedbackEl, 'Буфер обмена недоступен в этом окружении', 'error');
      }
    });
  }

  if (btnClearAutocorrectLogEl) {
    btnClearAutocorrectLogEl.addEventListener('click', () => {
      if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      chrome.runtime.sendMessage({ type: 'T9_CLEAR_AUTOCORRECT_LOG' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(diagFeedbackEl, 'Не удалось очистить журнал автозамен: ' + profileOperationError(res), 'error');
          return;
        }
        currentAutocorrectLog = [];
        renderAutocorrectLog();
        updateStorageUsage();
        setFeedback(diagFeedbackEl, 'Журнал автозамен очищен', 'ok');
      });
    });
  }

  if (btnClearSuppressedRulesEl) {
    btnClearSuppressedRulesEl.addEventListener('click', () => {
      if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      chrome.runtime.sendMessage({ type: 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(diagFeedbackEl, 'Не удалось очистить правила подавления: ' + profileOperationError(res), 'error');
          return;
        }
        currentSuppressedAutocorrects = {};
        renderAutocorrectLog();
        updateStorageUsage();
        setFeedback(diagFeedbackEl, 'Адаптивные правила подавления очищены', 'ok');
      });
    });
  }

  if (autocorrectLogBodyEl) {
    autocorrectLogBodyEl.addEventListener('click', (event) => {
      const btn = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('.diag-action-btn')
        : null;
      if (!btn || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      const original = btn.dataset.original || '';
      const replaced = btn.dataset.replaced || '';
      const suppressedKey = btn.dataset.suppressedKey || '';
      if (!original) return;

      const msg = suppressedKey
        ? { type: 'T9_UNSUPPRESS_AUTOCORRECT', key: suppressedKey, original }
        : { type: 'T9_SUPPRESS_AUTOCORRECT', original, replaced, mode: 'word', source: 'manual' };

      chrome.runtime.sendMessage(msg, (res) => {
        if (res && res.ok && isPlainObject(res.suppressedAutocorrects)) {
          currentSuppressedAutocorrects = res.suppressedAutocorrects;
          renderAutocorrectLog();
          updateStorageUsage();
          setFeedback(
            diagFeedbackEl,
            suppressedKey
              ? `Автозамена для «${original}» снова разрешена`
              : `Слово «${original}» защищено от автозамены`,
            'ok'
          );
        }
      });
    });
  }

  if (suppressedRulesListEl) {
    suppressedRulesListEl.addEventListener('click', (event) => {
      const delBtn = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('.row-del')
        : null;
      if (!delBtn || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      const key = delBtn.dataset.suppressedKey || '';
      if (!key) return;
      chrome.runtime.sendMessage({ type: 'T9_UNSUPPRESS_AUTOCORRECT', key }, (res) => {
        if (res && res.ok && isPlainObject(res.suppressedAutocorrects)) {
          currentSuppressedAutocorrects = res.suppressedAutocorrects;
          renderAutocorrectLog();
          updateStorageUsage();
          setFeedback(diagFeedbackEl, 'Правило подавления удалено', 'ok');
        }
      });
    });
  }

  if (btnHeatmapRuEl) {
    btnHeatmapRuEl.addEventListener('click', () => {
      activeHeatmapLayout = 'ru';
      renderKeyboardHeatmap(currentTypingStats);
    });
  }

  if (btnHeatmapEnEl) {
    btnHeatmapEnEl.addEventListener('click', () => {
      activeHeatmapLayout = 'en';
      renderKeyboardHeatmap(currentTypingStats);
    });
  }

  if (btnResetTypingStatsEl) {
    btnResetTypingStatsEl.addEventListener('click', () => {
      if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      chrome.runtime.sendMessage({ type: 'T9_CLEAR_TYPING_STATS' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(typingStatsFeedbackEl, 'Не удалось сбросить статистику', 'error');
          return;
        }
        currentTypingStats = res.typingStats || null;
        currentUsageMetrics = res.usageMetrics || null;
        renderTypingStats(currentTypingStats);
        renderUsageMetricsDiag(currentUsageMetrics);
        updateStorageUsage();
        setFeedback(typingStatsFeedbackEl, 'Статистика печати и карта опечаток очищены', 'ok');
      });
    });
  }

  if (heatmapPairsListEl) {
    heatmapPairsListEl.addEventListener('click', (event) => {
      const btn =
        event.target && typeof event.target.closest === 'function'
          ? event.target.closest('.heatmap-pair-del')
          : null;
      if (!btn || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      const typed = btn.dataset.typed || '';
      const expected = btn.dataset.expected || '';
      if (!typed || !expected) return;

      chrome.runtime.sendMessage({ type: 'T9_REMOVE_PERSONAL_KEY_PAIR', typed, expected }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(typingStatsFeedbackEl, 'Не удалось сбросить пару клавиш', 'error');
          return;
        }
        currentTypingStats = res.typingStats || currentTypingStats;
        renderTypingStats(currentTypingStats);
        updateStorageUsage();
        setFeedback(
          typingStatsFeedbackEl,
          typed === '_omit'
            ? `Сброшен пропуск клавиши «${expected.toUpperCase()}»`
            : `Сброшена пара «${typed.toUpperCase()} → ${expected.toUpperCase()}»`,
          'ok'
        );
      });
    });
  }

  optDebugEl.addEventListener('change', () => savePatch({ debug: optDebugEl.checked }));

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || initialHash === 'disclosure') return;
      const patch = {};
      let languagesChanged = false;
      let logChanged = false;
      let typingStatsChanged = false;
      for (const key of Object.keys(changes)) {
        if (key === 'storeOriginalWords' || key === 'privacyDisclosureCommit') {
          if (!btnResetAllEl.disabled) updateWordStoragePolicy(undefined, true);
        } else if (key === 'userDict') {
          currentUserDict = isPlainObject(changes.userDict.newValue) ? changes.userDict.newValue : {};
        } else if (key === 'ignoredWords') {
          currentIgnoredWords = isPlainObject(changes.ignoredWords.newValue) ? changes.ignoredWords.newValue : {};
        } else if (key === 'userBigrams') {
          currentUserBigrams = Array.isArray(changes.userBigrams.newValue) ? changes.userBigrams.newValue : [];
        } else if (key === 'userTrigrams') {
          currentUserTrigrams = Array.isArray(changes.userTrigrams.newValue) ? changes.userTrigrams.newValue : [];
        } else if (key === 'userSnippets') {
          currentSnippets = isPlainObject(changes.userSnippets.newValue) ? changes.userSnippets.newValue : {};
        } else if (key === 'autocorrectLog') {
          currentAutocorrectLog = Array.isArray(changes.autocorrectLog.newValue)
            ? changes.autocorrectLog.newValue
            : [];
          logChanged = true;
        } else if (key === 'suppressedAutocorrects') {
          currentSuppressedAutocorrects = isPlainObject(changes.suppressedAutocorrects.newValue)
            ? changes.suppressedAutocorrects.newValue
            : {};
          logChanged = true;
        } else if (key === 'typingStats' || key === 'usageMetrics') {
          typingStatsChanged = true;
        } else if (SETTING_KEYS.includes(key)) {
          if (key === 'enabledLanguages') languagesChanged = true;
          patch[key] = changes[key].newValue;
        }
      }
      currentSettings = normalizeSettings({ ...currentSettings, ...patch });
      renderAll();
      if (logChanged) {
        renderAutocorrectLog();
      }
      updateStorageUsage();
      if (languagesChanged || typingStatsChanged) {
        fetchStats(currentSettings.enabledLanguages);
      }
    });
  }

  function applyUiMode(mode) {
    const cleanMode = mode === 'expert' ? 'expert' : 'simple';
    if (document.documentElement) {
      document.documentElement.setAttribute('data-ui-mode', cleanMode);
    }
    if (btnUiModeEl) {
      btnUiModeEl.textContent = cleanMode === 'simple' ? 'Экспертный режим' : 'Простой режим';
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('t9_options_ui_mode', cleanMode);
      }
    } catch (_) {}
  }

  let initialUiMode = 'simple';
  try {
    if (typeof localStorage !== 'undefined') {
      const savedMode = localStorage.getItem('t9_options_ui_mode');
      if (savedMode === 'expert' || savedMode === 'simple') {
        initialUiMode = savedMode;
      }
    }
  } catch (_) {}
  applyUiMode(initialUiMode);
  initDisclosure();

  if (btnUiModeEl) {
    btnUiModeEl.addEventListener('click', () => {
      const cur =
        document.documentElement && document.documentElement.getAttribute('data-ui-mode') === 'expert'
          ? 'expert'
          : 'simple';
      applyUiMode(cur === 'simple' ? 'expert' : 'simple');
    });
  }

  const initialHash =
    typeof window !== 'undefined' && window.location && window.location.hash
      ? String(window.location.hash).replace(/^#/, '')
      : '';
  if (initialHash && panelsByTab[initialHash]) {
    switchTab(initialHash);
  }

  if (initialHash === 'disclosure') {
    window.addEventListener('hashchange', () => window.location.reload(), { once: true });
  } else loadInitial();
})();
