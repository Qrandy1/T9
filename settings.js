(function (root) {
  'use strict';

  const REGISTRY =
    root.T9_LANGUAGE_REGISTRY && typeof root.T9_LANGUAGE_REGISTRY === 'object'
      ? root.T9_LANGUAGE_REGISTRY
      : null;

  const DEFAULT_ENABLED_LANGUAGES = REGISTRY
    ? REGISTRY.defaultEnabledLanguages.slice()
    : ['ru', 'en'];

  const DEFAULT_SETTINGS = Object.freeze({
    // 1. Ввод и автокоррекция
    enabled: true,
    autocorrectTypos: true,
    autocorrectAggressiveness: 'normal', // 'soft' | 'normal' | 'strict'
    minPrefixLength: 1, // 1..4
    minAutocorrectLength: 3, // 2..5
    backspaceUndoEnabled: true,
    learnOnUndo: true,
    adaptiveAutocorrect: true,
    keyboardProximity: true,
    yoMode: 'force', // 'smart' | 'force' | 'off'
    hyphenSupport: true,
    doubleSpaceDot: true,
    autoCapitalize: true,
    smartRussianCommas: true,
    punctuationMode: 'extended',
    typographySpaces: true,
    typographyQuotes: true,
    typographyEllipsis: true,
    typographyDash: true,
    typographyRanges: true,
    ignoreUppercase: true,
    ignoreWordsWithDigits: true,
    ignoreUrlsAndTags: true,
    protectSlang: true,

    // 2. Подсказки и клавиши
    showSuggestions: true,
    maxSuggestions: 5, // 3..8
    popupDelayMs: 0, // 0..300
    bigramSuggestions: true,
    semanticRerank: true,
    neuralRerank: true,
    ghostCompose: true,
    siteStyleAdaptation: true,
    sessionVocabulary: true,
    emojiSuggestions: true,
    selectionToolbarEnabled: true,
    inlineCalculatorEnabled: true,
    acceptKey: 'tab', // 'tab' | 'enter' | 'both'
    digitSelectionMode: 'alt_digits', // 'off' | 'digits' | 'alt_digits'
    insertSpaceAfterAccept: true,
    layoutHotkey: 'Alt+R',
    pauseTabHotkey: 'Alt+Shift+T',

    // 3. Языки и раскладка
    enabledLanguages: DEFAULT_ENABLED_LANGUAGES,
    priorityLanguage: 'auto', // 'auto' | 'ru' | 'en' | ...
    autocorrectLayout: true,
    layoutDirection: 'both',
    translitSuggestions: true,

    // 4. Внешний вид
    theme: 'auto', // 'auto' | 'light' | 'dark'
    ghostDisplay: 'auto', // auto | inline | long
    popupLayout: 'ghost', // 'ghost' | 'horizontal' | 'vertical'
    popupPlacement: 'below', // 'below' | 'above'
    popupFontSize: 13, // 12..18
    popupDensity: 'normal', // 'compact' | 'normal' | 'large'
    popupRadius: 12, // 0..16
    popupOpacity: 90, // 50..100
    popupBlur: true,
    accentColor: '#2563eb',
    showKeyHints: true,
    showAutocorrectToast: true,
    toastDurationMs: 1200, // 500..3000

    // 5. Словари и сниппеты
    typingSpeedEnabled: true,
    learningEnabled: true,
    autoLearnThreshold: 2, // 1..5
    snippetsEnabled: true,
    snippetTriggerMode: 'space', // 'space' | 'tab' | 'both'

    // 6. Сайты и приватность
    siteFilterMode: 'blacklist', // 'blacklist' | 'whitelist'
    disabledSites: [],
    allowedSites: [],
    disableInCodeEditors: true,
    disableInContentEditable: false,

    // 7. Данные и отладка
    debug: false
  });

  const SETTING_KEYS = Object.freeze(Object.keys(DEFAULT_SETTINGS));

  const SETTING_PRESETS = Object.freeze({
    ghost: {
      label: 'Призрачный (Ghost)',
      description: 'Прозрачное дописывание прямо в строке у курсора (как в Gmail / macOS), без тяжёлых рамок.',
      patch: {
        enabled: true,
        autocorrectTypos: true,
        autocorrectAggressiveness: 'normal',
        minPrefixLength: 1,
        minAutocorrectLength: 3,
        backspaceUndoEnabled: true,
        learnOnUndo: true,
        adaptiveAutocorrect: true,
        keyboardProximity: true,
        yoMode: 'force',
        hyphenSupport: true,
        doubleSpaceDot: true,
        autoCapitalize: true,
        smartRussianCommas: true,
        punctuationMode: 'extended',
        typographySpaces: true,
        typographyQuotes: true,
        typographyEllipsis: true,
        typographyDash: true,
        typographyRanges: true,
        ignoreUppercase: true,
        ignoreWordsWithDigits: true,
        ignoreUrlsAndTags: true,
        protectSlang: true,
        showSuggestions: true,
        maxSuggestions: 5,
        popupDelayMs: 0,
        bigramSuggestions: true,
        semanticRerank: true,
        neuralRerank: true,
        ghostCompose: true,
        siteStyleAdaptation: true,
        sessionVocabulary: true,
        emojiSuggestions: true,
        selectionToolbarEnabled: true,
        inlineCalculatorEnabled: true,
        acceptKey: 'tab',
        digitSelectionMode: 'alt_digits',
        insertSpaceAfterAccept: true,
        autocorrectLayout: true,
        layoutDirection: 'both',
        translitSuggestions: true,
        popupLayout: 'ghost',
        popupPlacement: 'below',
        popupFontSize: 13,
        popupDensity: 'compact',
        popupRadius: 12,
        popupOpacity: 74,
        popupBlur: true,
        accentColor: '#2563eb',
        showKeyHints: true,
        showAutocorrectToast: true,
        toastDurationMs: 1200,
        snippetsEnabled: true,
        snippetTriggerMode: 'space'
      }
    },
    iphone: {
      label: 'Как на iPhone',
      description: 'Горизонтальная лента, автозамена по пробелу, авто-ё и двойной пробел → точка.',
      patch: {
        enabled: true,
        autocorrectTypos: true,
        autocorrectAggressiveness: 'normal',
        minPrefixLength: 1,
        minAutocorrectLength: 3,
        backspaceUndoEnabled: true,
        learnOnUndo: true,
        adaptiveAutocorrect: true,
        keyboardProximity: true,
        yoMode: 'force',
        hyphenSupport: true,
        doubleSpaceDot: true,
        autoCapitalize: true,
        smartRussianCommas: true,
        punctuationMode: 'extended',
        typographySpaces: true,
        typographyQuotes: true,
        typographyEllipsis: true,
        typographyDash: true,
        typographyRanges: true,
        ignoreUppercase: true,
        ignoreWordsWithDigits: true,
        ignoreUrlsAndTags: true,
        protectSlang: true,
        showSuggestions: true,
        maxSuggestions: 3,
        popupDelayMs: 0,
        bigramSuggestions: true,
        semanticRerank: true,
        neuralRerank: true,
        ghostCompose: false,
        siteStyleAdaptation: true,
        sessionVocabulary: true,
        emojiSuggestions: true,
        selectionToolbarEnabled: true,
        inlineCalculatorEnabled: true,
        acceptKey: 'tab',
        digitSelectionMode: 'off',
        insertSpaceAfterAccept: true,
        autocorrectLayout: true,
        layoutDirection: 'both',
        translitSuggestions: true,
        popupLayout: 'horizontal',
        popupPlacement: 'above',
        popupFontSize: 14,
        popupDensity: 'normal',
        popupRadius: 14,
        popupOpacity: 92,
        popupBlur: true,
        accentColor: '#007aff',
        showKeyHints: false,
        showAutocorrectToast: true,
        toastDurationMs: 1200,
        snippetsEnabled: true,
        snippetTriggerMode: 'space'
      }
    },
    quiet: {
      label: 'Тихий помощник',
      description: 'Без автозамены по пробелу; подсказки только от 2 букв и с мягкой задержкой 150 мс.',
      patch: {
        enabled: true,
        autocorrectTypos: false,
        autocorrectLayout: false,
        translitSuggestions: false,
        protectSlang: true,
        showSuggestions: true,
        minPrefixLength: 2,
        maxSuggestions: 4,
        popupDelayMs: 150,
        bigramSuggestions: true,
        semanticRerank: true,
        neuralRerank: true,
        ghostCompose: false,
        siteStyleAdaptation: true,
        sessionVocabulary: true,
        emojiSuggestions: false,
        selectionToolbarEnabled: false,
        inlineCalculatorEnabled: false,
        acceptKey: 'tab',
        digitSelectionMode: 'alt_digits',
        insertSpaceAfterAccept: false,
        yoMode: 'smart',
        doubleSpaceDot: false,
        autoCapitalize: false,
        smartRussianCommas: false,
        punctuationMode: 'off',
        typographySpaces: false,
        typographyQuotes: false,
        typographyEllipsis: false,
        typographyDash: false,
        typographyRanges: false,
        popupLayout: 'vertical',
        popupPlacement: 'below',
        popupFontSize: 13,
        popupDensity: 'compact',
        popupRadius: 10,
        popupOpacity: 94,
        popupBlur: true,
        accentColor: '#0d9488',
        showKeyHints: true,
        showAutocorrectToast: false,
        snippetsEnabled: true,
        snippetTriggerMode: 'tab'
      }
    },
    maximum: {
      label: 'Максимум',
      description: 'Все умные функции, строгая автокоррекция, до 8 подсказок, эмодзи, биграммы и быстрые клавиши.',
      patch: {
        enabled: true,
        autocorrectTypos: true,
        autocorrectAggressiveness: 'strict',
        minPrefixLength: 1,
        minAutocorrectLength: 2,
        backspaceUndoEnabled: true,
        learnOnUndo: true,
        adaptiveAutocorrect: true,
        keyboardProximity: true,
        yoMode: 'force',
        hyphenSupport: true,
        doubleSpaceDot: true,
        autoCapitalize: true,
        smartRussianCommas: true,
        punctuationMode: 'extended',
        typographySpaces: true,
        typographyQuotes: true,
        typographyEllipsis: true,
        typographyDash: true,
        typographyRanges: true,
        ignoreUppercase: true,
        ignoreWordsWithDigits: true,
        ignoreUrlsAndTags: true,
        protectSlang: true,
        showSuggestions: true,
        maxSuggestions: 8,
        popupDelayMs: 0,
        bigramSuggestions: true,
        semanticRerank: true,
        neuralRerank: true,
        ghostCompose: true,
        siteStyleAdaptation: true,
        sessionVocabulary: true,
        emojiSuggestions: true,
        selectionToolbarEnabled: true,
        inlineCalculatorEnabled: true,
        acceptKey: 'both',
        digitSelectionMode: 'alt_digits',
        insertSpaceAfterAccept: false,
        autocorrectLayout: true,
        layoutDirection: 'both',
        translitSuggestions: true,
        popupLayout: 'vertical',
        popupPlacement: 'below',
        popupFontSize: 13,
        popupDensity: 'normal',
        popupRadius: 12,
        popupOpacity: 88,
        popupBlur: true,
        accentColor: '#7c3aed',
        showKeyHints: true,
        showAutocorrectToast: true,
        toastDurationMs: 1500,
        learningEnabled: true,
        autoLearnThreshold: 1,
        snippetsEnabled: true,
        snippetTriggerMode: 'both'
      }
    }
  });

  function clampInt(val, min, max, fallback) {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  function sanitizeHexColor(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const trimmed = val.trim();
    return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
  }

  function normalizeSitePattern(raw) {
    const trimmed = String(raw || '').trim().toLowerCase();
    if (!trimmed) return '';
    if (trimmed === 'local-file') return 'local-file';
    if (trimmed.startsWith('*.')) {
      const rest = trimmed.slice(2).replace(/\/.*$/, '');
      if (rest && !/\s/.test(rest) && (rest.includes('.') || rest === 'localhost')) {
        return `*.${rest}`;
      }
      return '';
    }
    try {
      const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
      const url = new URL(candidate);
      if (url.protocol === 'file:') return 'local-file';
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        return host.includes('.') || host === 'localhost' ? host : '';
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  function sanitizeSiteList(rawList) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < rawList.length; i += 1) {
      if (typeof rawList[i] !== 'string') continue;
      const clean = normalizeSitePattern(rawList[i]);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
    return out;
  }

  function matchSitePattern(siteKey, pattern) {
    if (!siteKey || !pattern) return false;
    const host = String(siteKey).toLowerCase();
    const pat = String(pattern).toLowerCase();
    if (host === pat) return true;
    if (pat.startsWith('*.')) {
      const base = pat.slice(2);
      return host === base || host.endsWith(`.${base}`);
    }
    return false;
  }

  function normalizeShortcutString(raw, fallback) {
    if (raw === true) return fallback;
    if (raw === false) return '';
    if (typeof raw !== 'string') return fallback;
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const parts = trimmed.split('+').map((p) => p.trim()).filter(Boolean);
    const mods = [];
    let mainKey = '';
    for (let i = 0; i < parts.length; i += 1) {
      const lower = parts[i].toLowerCase();
      if (lower === 'ctrl' || lower === 'control') {
        if (!mods.includes('Ctrl')) mods.push('Ctrl');
      } else if (lower === 'alt' || lower === 'option') {
        if (!mods.includes('Alt')) mods.push('Alt');
      } else if (lower === 'shift') {
        if (!mods.includes('Shift')) mods.push('Shift');
      } else if (lower === 'meta' || lower === 'cmd' || lower === 'command' || lower === 'win') {
        if (!mods.includes('Meta')) mods.push('Meta');
      } else {
        mainKey = parts[i].length === 1 ? parts[i].toUpperCase() : parts[i];
      }
    }
    if (!mainKey) return '';
    const ordered = ['Ctrl', 'Alt', 'Shift', 'Meta'].filter((m) => mods.includes(m));
    return ordered.length > 0 ? `${ordered.join('+')}+${mainKey}` : mainKey;
  }

  function formatShortcutFromEvent(event) {
    if (!event) return '';
    const key = event.key || '';
    if (
      key === 'Control' ||
      key === 'Shift' ||
      key === 'Alt' ||
      key === 'Meta' ||
      key === 'AltGraph'
    ) {
      return '';
    }

    let mainKey = '';
    if (event.code && /^Key([A-Z])$/.test(event.code)) {
      mainKey = event.code.slice(3);
    } else if (event.code && /^Digit([0-9])$/.test(event.code)) {
      mainKey = event.code.slice(5);
    } else if (key === ' ') {
      mainKey = 'Space';
    } else if (key.length === 1) {
      mainKey = key.toUpperCase();
    } else {
      mainKey = key;
    }

    if (!mainKey) return '';
    const mods = [];
    if (event.ctrlKey) mods.push('Ctrl');
    if (event.altKey) mods.push('Alt');
    if (event.shiftKey) mods.push('Shift');
    if (event.metaKey) mods.push('Meta');

    if (mods.length === 0 && mainKey !== 'Pause' && !/^F\d{1,2}$/.test(mainKey)) {
      return '';
    }
    return mods.length > 0 ? `${mods.join('+')}+${mainKey}` : mainKey;
  }

  function eventMatchesShortcut(event, shortcutStr) {
    if (!event || !shortcutStr || typeof shortcutStr !== 'string') return false;
    const parts = shortcutStr.split('+');
    const targetKey = parts[parts.length - 1];
    const mods = new Set(parts.slice(0, -1));

    if (Boolean(event.ctrlKey) !== mods.has('Ctrl')) return false;
    if (Boolean(event.altKey) !== mods.has('Alt')) return false;
    if (Boolean(event.shiftKey) !== mods.has('Shift')) return false;
    if (Boolean(event.metaKey) !== mods.has('Meta')) return false;

    const tkUpper = targetKey.toUpperCase();
    if (/^[A-Z]$/.test(tkUpper)) {
      if (event.code === `Key${tkUpper}`) return true;
      return (event.key || '').toUpperCase() === tkUpper;
    }
    if (/^[0-9]$/.test(tkUpper)) {
      if (event.code === `Digit${tkUpper}`) return true;
      return event.key === tkUpper;
    }
    if (tkUpper === 'SPACE') {
      return event.key === ' ' || event.code === 'Space';
    }
    return (event.key || '').toLowerCase() === targetKey.toLowerCase();
  }

  function hexToRgba(hex, alpha) {
    const clean = sanitizeHexColor(hex, DEFAULT_SETTINGS.accentColor).slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function mergeSettings(saved) {
    const raw = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    const merged = { ...DEFAULT_SETTINGS, ...raw };

    // Миграция устаревших ключей из версий 0.5–0.95
    let yoMode = merged.yoMode;
    if (raw.yoMode === undefined && typeof raw.autoYo === 'boolean') {
      yoMode = raw.autoYo ? 'force' : 'smart';
    }
    if (yoMode !== 'smart' && yoMode !== 'force' && yoMode !== 'off') {
      yoMode = DEFAULT_SETTINGS.yoMode;
    }

    let acceptKey = merged.acceptKey;
    if (raw.acceptKey === undefined && (raw.acceptWithTab !== undefined || raw.acceptWithEnter !== undefined)) {
      const useTab = raw.acceptWithTab !== false;
      const useEnter = raw.acceptWithEnter === true;
      if (useTab && useEnter) acceptKey = 'both';
      else if (useEnter) acceptKey = 'enter';
      else if (useTab) acceptKey = 'tab';
      else acceptKey = 'tab';
    }
    if (acceptKey !== 'tab' && acceptKey !== 'enter' && acceptKey !== 'both') {
      acceptKey = DEFAULT_SETTINGS.acceptKey;
    }

    let digitSelectionMode = merged.digitSelectionMode;
    if (raw.digitSelectionMode === undefined && typeof raw.acceptWithDigits === 'boolean') {
      digitSelectionMode = raw.acceptWithDigits ? 'digits' : 'off';
    }
    if (digitSelectionMode !== 'off' && digitSelectionMode !== 'digits' && digitSelectionMode !== 'alt_digits') {
      digitSelectionMode = DEFAULT_SETTINGS.digitSelectionMode;
    }

    const enabledLanguages = REGISTRY
      ? REGISTRY.normalizeEnabledLanguages(merged.enabledLanguages)
      : Array.isArray(merged.enabledLanguages) && merged.enabledLanguages.length > 0
        ? merged.enabledLanguages.filter((s) => typeof s === 'string' && s.trim())
        : DEFAULT_ENABLED_LANGUAGES.slice();

    const validLangSet = new Set(REGISTRY ? REGISTRY.languages.map((l) => l.id) : ['ru', 'en']);
    const priorityLanguage =
      merged.priorityLanguage === 'auto' || validLangSet.has(merged.priorityLanguage)
        ? merged.priorityLanguage
        : 'auto';

    const aggressiveness =
      merged.autocorrectAggressiveness === 'soft' ||
      merged.autocorrectAggressiveness === 'strict' ||
      merged.autocorrectAggressiveness === 'normal'
        ? merged.autocorrectAggressiveness
        : DEFAULT_SETTINGS.autocorrectAggressiveness;

    const layoutDirection =
      merged.layoutDirection === 'en_to_ru' ||
      merged.layoutDirection === 'ru_to_en' ||
      merged.layoutDirection === 'both'
        ? merged.layoutDirection
        : 'both';

    const theme = merged.theme === 'light' || merged.theme === 'dark' ? merged.theme : 'auto';
    const popupLayout =
      merged.popupLayout === 'horizontal'
        ? 'horizontal'
        : merged.popupLayout === 'vertical'
          ? 'vertical'
          : 'ghost';
    const popupPlacement = merged.popupPlacement === 'above' ? 'above' : 'below';
    const popupDensity =
      merged.popupDensity === 'compact' || merged.popupDensity === 'large'
        ? merged.popupDensity
        : 'normal';
    const snippetTriggerMode =
      merged.snippetTriggerMode === 'tab' || merged.snippetTriggerMode === 'both'
        ? merged.snippetTriggerMode
        : 'space';
    const siteFilterMode = merged.siteFilterMode === 'whitelist' ? 'whitelist' : 'blacklist';

    return {
      // 1. Ввод и автокоррекция
      enabled: merged.enabled !== false,
      autocorrectTypos: merged.autocorrectTypos !== false,
      autocorrectAggressiveness: aggressiveness,
      minPrefixLength: clampInt(merged.minPrefixLength, 1, 4, DEFAULT_SETTINGS.minPrefixLength),
      minAutocorrectLength: clampInt(merged.minAutocorrectLength, 2, 5, DEFAULT_SETTINGS.minAutocorrectLength),
      backspaceUndoEnabled: merged.backspaceUndoEnabled !== false,
      learnOnUndo: merged.learnOnUndo !== false,
      adaptiveAutocorrect: merged.adaptiveAutocorrect !== false,
      keyboardProximity: merged.keyboardProximity !== false,
      yoMode,
      hyphenSupport: merged.hyphenSupport !== false,
      doubleSpaceDot: merged.doubleSpaceDot !== false,
      autoCapitalize: merged.autoCapitalize !== false,
      smartRussianCommas: merged.smartRussianCommas !== false && merged.punctuationMode !== 'off',
      punctuationMode: merged.smartRussianCommas === false ? 'off'
        : ['off', 'careful', 'smart', 'extended'].includes(merged.punctuationMode)
          ? merged.punctuationMode : 'extended',
      typographySpaces: merged.typographySpaces !== false,
      typographyQuotes: merged.typographyQuotes !== false,
      typographyEllipsis: merged.typographyEllipsis !== false,
      typographyDash: merged.typographyDash !== false,
      typographyRanges: merged.typographyRanges !== false,
      ignoreUppercase: merged.ignoreUppercase !== false,
      ignoreWordsWithDigits: merged.ignoreWordsWithDigits !== false,
      ignoreUrlsAndTags: merged.ignoreUrlsAndTags !== false,
      protectSlang: merged.protectSlang !== false,

      // 2. Подсказки и клавиши
      showSuggestions: merged.showSuggestions !== false,
      maxSuggestions: clampInt(merged.maxSuggestions, 3, 8, DEFAULT_SETTINGS.maxSuggestions),
      popupDelayMs: clampInt(merged.popupDelayMs, 0, 300, DEFAULT_SETTINGS.popupDelayMs),
      bigramSuggestions: merged.bigramSuggestions !== false,
      semanticRerank: merged.semanticRerank !== false,
      neuralRerank: merged.neuralRerank !== false,
      ghostCompose: merged.ghostCompose !== false,
      siteStyleAdaptation: merged.siteStyleAdaptation !== false,
      sessionVocabulary: merged.sessionVocabulary !== false,
      emojiSuggestions: merged.emojiSuggestions !== false,
      selectionToolbarEnabled: merged.selectionToolbarEnabled !== false,
      inlineCalculatorEnabled: merged.inlineCalculatorEnabled !== false,
      acceptKey,
      digitSelectionMode,
      insertSpaceAfterAccept: merged.insertSpaceAfterAccept === true,
      layoutHotkey: normalizeShortcutString(merged.layoutHotkey, DEFAULT_SETTINGS.layoutHotkey),
      pauseTabHotkey: normalizeShortcutString(merged.pauseTabHotkey, DEFAULT_SETTINGS.pauseTabHotkey),

      // 3. Языки и раскладка
      enabledLanguages,
      priorityLanguage,
      autocorrectLayout: merged.autocorrectLayout !== false,
      layoutDirection,
      translitSuggestions: merged.translitSuggestions !== false,

      // 4. Внешний вид
      theme,
      popupLayout,
      ghostDisplay: ['inline', 'long'].includes(merged.ghostDisplay) ? merged.ghostDisplay : 'auto',
      popupPlacement,
      popupFontSize: clampInt(merged.popupFontSize, 12, 18, DEFAULT_SETTINGS.popupFontSize),
      popupDensity,
      popupRadius: clampInt(merged.popupRadius, 0, 16, DEFAULT_SETTINGS.popupRadius),
      popupOpacity: clampInt(merged.popupOpacity, 50, 100, DEFAULT_SETTINGS.popupOpacity),
      popupBlur: merged.popupBlur !== false,
      accentColor: sanitizeHexColor(merged.accentColor, DEFAULT_SETTINGS.accentColor),
      showKeyHints: merged.showKeyHints !== false,
      showAutocorrectToast: merged.showAutocorrectToast !== false,
      toastDurationMs: clampInt(merged.toastDurationMs, 500, 3000, DEFAULT_SETTINGS.toastDurationMs),

      // 5. Словари и сниппеты
      typingSpeedEnabled: merged.typingSpeedEnabled !== false,
      learningEnabled: merged.learningEnabled !== false,
      autoLearnThreshold: clampInt(merged.autoLearnThreshold, 1, 5, DEFAULT_SETTINGS.autoLearnThreshold),
      snippetsEnabled: merged.snippetsEnabled !== false,
      snippetTriggerMode,

      // 6. Сайты и приватность
      siteFilterMode,
      disabledSites: sanitizeSiteList(merged.disabledSites),
      allowedSites: sanitizeSiteList(merged.allowedSites),
      disableInCodeEditors: merged.disableInCodeEditors !== false,
      disableInContentEditable: merged.disableInContentEditable === true,

      // 7. Данные и отладка
      debug: merged.debug === true
    };
  }

  root.T9_SETTINGS = {
    DEFAULT_SETTINGS,
    SETTING_KEYS,
    SETTING_PRESETS,
    mergeSettings,
    normalizeSitePattern,
    sanitizeSiteList,
    matchSitePattern,
    normalizeShortcutString,
    formatShortcutFromEvent,
    eventMatchesShortcut,
    hexToRgba
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
