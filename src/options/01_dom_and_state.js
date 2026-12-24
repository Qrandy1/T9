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

