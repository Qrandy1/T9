(function initializeContent() {
  'use strict';

  if (globalThis.__RU_T9_INITIALIZED__) {
    return;
  }

  // До появления видимого iframe не читаем настройки и не слушаем ввод.
  function isTinyOrHiddenSubframe() {
    if (typeof window === 'undefined') return false;
    let isSubframe = false;
    try {
      if (window.top && window.self && window.self !== window.top) {
        isSubframe = true;
      } else if (window.top && window !== window.top) {
        isSubframe = true;
      } else if (window.frameElement) {
        isSubframe = true;
      }
    } catch (_) {
      isSubframe = true;
    }
    if (!isSubframe) return false;

    const MIN_IFRAME_W = 50;
    const MIN_IFRAME_H = 20;
    const iw = Number(window.innerWidth);
    const ih = Number(window.innerHeight);
    if (Number.isFinite(iw) && Number.isFinite(ih) && (iw < MIN_IFRAME_W || ih < MIN_IFRAME_H)) {
      return true;
    }
    try {
      const fe = window.frameElement;
      if (fe) {
        if (fe.hidden || (typeof fe.getAttribute === 'function' && fe.getAttribute('aria-hidden') === 'true')) {
          return true;
        }
        // Same-origin parent frame and its ancestors can be hidden by CSS.
        for (let ancestor = fe, visited = 0; ancestor && visited < 128; ancestor = ancestor.parentElement, visited += 1) {
          const st = ancestor.ownerDocument?.defaultView?.getComputedStyle?.(ancestor) || ancestor.style;
          if (ancestor.hidden || ancestor.getAttribute?.('aria-hidden') === 'true' ||
              ancestor.getAttribute?.('data-t9-ignore') === 'true' || ancestor.getAttribute?.('inert') != null ||
              st?.display === 'none' || st?.visibility === 'hidden' || st?.visibility === 'collapse' ||
              st?.contentVisibility === 'hidden' || (st?.opacity !== '' && st?.opacity != null && Number(st.opacity) === 0)) return true;
        }
        if (typeof fe.getBoundingClientRect === 'function') {
          const rect = fe.getBoundingClientRect();
          if (rect && (rect.width < MIN_IFRAME_W || rect.height < MIN_IFRAME_H)) {
            return true;
          }
        }
      }
    } catch (_) {}
    return false;
  }

  if (isTinyOrHiddenSubframe()) {
    if (globalThis.__RU_T9_SKIPPED_SUBFRAME__) return;
    globalThis.__RU_T9_SKIPPED_SUBFRAME__ = true;
    // Embedded chat widgets often start at 1px. Re-enter the same lazy bootstrap
    // once the viewport grows, including in cross-origin frames.
    window.addEventListener('resize', function checkFrameSize() {
      if (isTinyOrHiddenSubframe()) return;
      window.removeEventListener('resize', checkFrameSize);
      delete globalThis.__RU_T9_SKIPPED_SUBFRAME__;
      initializeContent();
    });
    return;
  }

  globalThis.__RU_T9_INITIALIZED__ = true;

  const MAX_LIMIT = 8;
  const HOST_ID = 'ru-t9-extension-host';
  const REGISTRY =
    globalThis.T9_LANGUAGE_REGISTRY && typeof globalThis.T9_LANGUAGE_REGISTRY === 'object'
      ? globalThis.T9_LANGUAGE_REGISTRY
      : null;
  const SETTINGS_MOD =
    globalThis.T9_SETTINGS && typeof globalThis.T9_SETTINGS === 'object'
      ? globalThis.T9_SETTINGS
      : null;
  const EMOJI_MAP =
    globalThis.RU_T9_EMOJI_MAP && typeof globalThis.RU_T9_EMOJI_MAP === 'object'
      ? globalThis.RU_T9_EMOJI_MAP
      : {};
  const DEFAULT_ENABLED_LANGUAGES = REGISTRY
    ? REGISTRY.defaultEnabledLanguages.slice()
    : ['ru', 'en'];
  const DEFAULT_SETTINGS = SETTINGS_MOD
    ? SETTINGS_MOD.DEFAULT_SETTINGS
    : {
        enabled: true,
        disabledSites: [],
        allowedSites: [],
        siteFilterMode: 'blacklist',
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
        layoutHotkey: 'Alt+R',
        pauseTabHotkey: 'Alt+Shift+T',
        enabledLanguages: DEFAULT_ENABLED_LANGUAGES.slice(),
        priorityLanguage: 'auto',
        autocorrectLayout: true,
        layoutDirection: 'both',
        translitSuggestions: true,
        theme: 'auto',
        popupLayout: 'ghost',
        popupPlacement: 'below',
        popupFontSize: 13,
        popupDensity: 'normal',
        popupRadius: 12,
        popupOpacity: 90,
        popupBlur: true,
        accentColor: '#2563eb',
        showKeyHints: true,
        showAutocorrectToast: true,
        toastDurationMs: 1200,
        typingSpeedEnabled: true,
        learningEnabled: true,
        autoLearnThreshold: 2,
        snippetsEnabled: true,
        snippetTriggerMode: 'space',
        disableInCodeEditors: true,
        disableInContentEditable: false,
        debug: false
      };

  let WORD_CHAR_RE = /^[a-zA-Zа-яА-ЯёЁ]/;
  let PURE_WORD_RE = /^[a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*$/;
  let LOWERCASE_LETTER_RE = /^[a-zа-яё]$/;
  let WORD_TAIL_RE =
    /^(?:[a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*|[-'][a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)/;
  let AFTER_SPACE_WORD_RE = /([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)[ \t]$/;
  let AFTER_COMMA_SPACE_RE = /([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*),[ \t]$/;
  let PREV_WORD_RE = /([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)[ \t]+$/;
  let TOPIC_WORD_EXTRACT_RE = /[a-zA-Zа-яА-ЯёЁ]{4,}(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*/g;
  let HAS_APOSTROPHE = true;

  function rebuildLanguagePatterns() {
    const activeLangs = REGISTRY
      ? REGISTRY.getActiveLanguages(settings.enabledLanguages)
      : null;
    const patterns = REGISTRY ? REGISTRY.buildCombinedPatterns(activeLangs) : null;
    const lowerCls = patterns ? patterns.lowerClass : 'a-zа-яё';
    const baseCls = patterns ? patterns.bothClass : 'a-zA-Zа-яА-ЯёЁ';
    const cls = settings.ignoreWordsWithDigits ? baseCls : `${baseCls}0-9`;
    HAS_APOSTROPHE = patterns ? Boolean(patterns.hasApostrophe) : true;

    WORD_CHAR_RE = patterns ? patterns.letterStartRe : new RegExp(`^[${baseCls}]`);
    LOWERCASE_LETTER_RE = patterns
      ? patterns.singleLowerLetterRe
      : new RegExp(`^[${lowerCls}]$`);

    const joinCls = settings.hyphenSupport
      ? (HAS_APOSTROPHE ? "[-']" : '-')
      : (HAS_APOSTROPHE ? "'" : '');

    if (joinCls) {
      PURE_WORD_RE = new RegExp(`^[${cls}]+(?:${joinCls}[${cls}]+)*$`);
      WORD_TAIL_RE = new RegExp(`^(?:[${cls}]+(?:${joinCls}[${cls}]+)*|${joinCls}[${cls}]+(?:${joinCls}[${cls}]+)*)`);
      AFTER_SPACE_WORD_RE = new RegExp(`([${cls}]+(?:${joinCls}[${cls}]+)*)[ \\t]$`);
      AFTER_COMMA_SPACE_RE = new RegExp(`([${cls}]+(?:${joinCls}[${cls}]+)*),[ \\t]$`);
      PREV_WORD_RE = new RegExp(`([${cls}]+(?:${joinCls}[${cls}]+)*)[ \\t]+$`);
      TOPIC_WORD_EXTRACT_RE = new RegExp(`[${baseCls}]+(?:${joinCls}[${baseCls}]+)*`, 'g');
    } else {
      PURE_WORD_RE = new RegExp(`^[${cls}]+$`);
      WORD_TAIL_RE = new RegExp(`^[${cls}]+`);
      AFTER_SPACE_WORD_RE = new RegExp(`([${cls}]+)[ \\t]$`);
      AFTER_COMMA_SPACE_RE = new RegExp(`([${cls}]+),[ \\t]$`);
      PREV_WORD_RE = new RegExp(`([${cls}]+)[ \\t]+$`);
      TOPIC_WORD_EXTRACT_RE = new RegExp(`[${baseCls}]+`, 'g');
    }
  }

  const AUTOCORRECT_TRIGGERS = new Set([' ', '.', ',', '!', '?', ';', ':']);
  const EN_TO_RU_LAYOUT_PUNCT_TRIGGERS = new Set([',', '.', ';', ':']);
  const SLASH_COMMAND_RE = /^\/[a-zA-Zа-яА-ЯёЁ0-9_-]+$/;
  const EMOJI_SHORTCODE_RE = /^:[a-zA-Z0-9_+-]+:?$/;
  const SHIFTED_EN_TO_RU_UPPER_SET = new Set(['{', '}', ':', '"', '<', '>', '~']);
  const EN_TO_RU_LAYOUT_CHARS_RE = /^[a-zA-Z\[\]{};:'",.<>`~]+$/;
  const EN_TO_RU_LAYOUT_PUNCT_RE = /[\[\]{};:'",.<>`~]/;
  const EN_TO_RU_DOMAIN_EXT_RE =
    /\.(?:com|org|net|ru|io|dev|app|gov|edu|co|uk|de|fr|me|tv|ai|gg|js|ts|jsx|tsx|py|go|rs|rb|php|java|cpp|hpp|css|html|xml|json|yaml|yml|md|txt|csv|pdf|png|jpg|jpeg|gif|svg|webp|mp3|mp4|zip|gz|tar|exe|dll|sh|bat|ps1|log|env|ini|cfg)$/i;
  const EN_COMMON_ONSET_RE =
    /^(?:bl|br|ch|cl|cr|dr|dw|fl|fr|gh|gl|gr|kn|ph|pl|pr|ps|qu|sc|sh|sk|sl|sm|sn|sp|sq|st|sw|th|tr|tw|wh|wr)/i;
  const FAST_TYPING_ASYNC_MAX_AFTER = 24;
  const SMART_PUNCT_WITH_SPACE = new Set([',', '.', '!', '?', ':', ';']);
  const SMART_PUNCT_NO_SPACE = new Set([')', ']', '»']);
  const SENSITIVE_NAME_ID_RE =
    /(captcha|otp|cvv|cvc|one[-_]?time[-_]?code|cc[-_]?(?:num|number|exp|csc|cvv|cvc)|card[-_]?num(?:ber)?|pass(?:word|wd|code)|(?:^|[^a-z])(?:user[-_]?)?(?:login|username|user[-_]name|e[-_]?mail)(?:$|[^a-z]|address|addr|input|field|box|id|name)(?![-_]?(?:body|message|msg|subject|content|compose)(?:$|[^a-z])))/i;
  const SENSITIVE_AUTOCOMPLETE_RE =
    /^(?:cc-.+|one-time-code|current-password|new-password|username|email|webauthn|tel(?:-.+)?|street-address|address-line[1-3]|address-level[1-4]|postal-code|country(?:-name)?|bday(?:-day|-month|-year)?)$/i;
  // Match complete hints, including compounds. A bare code, token, key,
  // address or recovery is common in ordinary editors.
  const SENSITIVE_HINT_RE =
    /(?:^|[^\p{L}\p{N}])(?:password|passwd|passphrase|passcode|otp|captcha|cvv|cvc|pin|ssn|social security number|(?:one ?time|verification|security|auth(?:entication)?|access|recovery|backup|reset|confirmation|2fa|mfa) ?(?:code|pin)|(?:api|access|auth|bearer|refresh|session|security|personal access) ?token|(?:api|private|secret|recovery) ?key|(?:api|client) ?secret|(?:phone|telephone|mobile) number|street address|парол[ьяюе]|пин ?код|код (?:подтверждения|проверки|доступа|безопасности|восстановления)|(?:одноразов[а-яё]*|резервный) код|номер телефона)(?=$|[^\p{L}\p{N}])/iu;
  const INLINE_VOID_TAGS = new Set([
    'IMG', 'SVG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'HR'
  ]);
  const FALLBACK_EN_TO_RU = {
    q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
    a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
    z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '`': 'ё',
    Q: 'Й', W: 'Ц', E: 'У', R: 'К', T: 'Е', Y: 'Н', U: 'Г', I: 'Ш', O: 'Щ', P: 'З', '{': 'Х', '}': 'Ъ',
    A: 'Ф', S: 'Ы', D: 'В', F: 'А', G: 'П', H: 'Р', J: 'О', K: 'Л', L: 'Д', ':': 'Ж', '"': 'Э',
    Z: 'Я', X: 'Ч', C: 'С', V: 'М', B: 'И', N: 'Т', M: 'Ь', '<': 'Б', '>': 'Ю', '~': 'Ё'
  };
  const FALLBACK_RU_TO_EN = Object.fromEntries(
    Object.entries(FALLBACK_EN_TO_RU).map(([en, ru]) => [ru, en])
  );
  const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DIV', 'DL', 'DT',
    'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3',
    'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE',
    'SECTION', 'TABLE', 'TD', 'TH', 'TR', 'UL'
  ]);
  const CODE_EDITOR_SELECTOR =
    '.monaco-editor, .CodeMirror, .cm-editor, .ace_editor, pre, code';
  const RICH_TEXT_EDITOR_SELECTOR =
    '.ql-editor, .ProseMirror, .DraftEditor-root, [data-slate-editor="true"], [data-lexical-editor="true"], rich-textarea';
  const MIRROR_STYLE_PROPS = [
    'direction', 'width', 'paddingTop', 'paddingRight',
    'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
    'borderBottomWidth', 'borderLeftWidth', 'fontStyle', 'fontVariant',
    'fontWeight', 'fontStretch', 'fontSize', 'fontFamily', 'lineHeight',
    'letterSpacing', 'wordSpacing', 'textAlign', 'textTransform', 'textIndent',
    'tabSize'
  ];

  let hostEl = null;
  let shadowRoot = null;
  let popupEl = null;
  let listEl = null;
  let emojiBtnEl = null;
  let emojiOnlyLabelEl = null;
  let hintEl = null;
  let latencyEl = null;
  let mirrorEl = null;
  let mirrorTextNode = null;
  let mirrorMarkerEl = null;
  let mirrorStyleCache = null;
  let lastRenderedKey = '';
  let toastEl = null;
  let toastTextEl = null;
  let toastUndoBtnEl = null;
  let toastNeverBtnEl = null;
  let toastTimer = null;
  let toastHovered = false;
  let popupDelayTimer = null;
  let selToolbarEl = null;
  let selToolbarOpen = false;
  let selToolbarTarget = null;
  let selToolbarInfo = null;
  let selToolbarRequestId = 0;
  let punctPreviewEl = null;
  let punctPreviewTextEl = null;
  let punctPreviewTitleEl = null;
  let punctPreviewListEl = null;
  let selPunctuationPreview = null;

  let activeTarget = null; // { kind: 'input' | 'contenteditable', el: HTMLElement }
  let suggestions = [];
  let suggestionSources = [];
  let selectedIndex = 0;
  let lastRenderedPrefix = '';
  let isOpen = false;
  let currentMode = 'prefix'; // 'prefix' | 'next'
  let currentEmoji = null;
  let currentAutocorrect = null; // { signature, word, reason }
  let currentAutocorrectReason = null;
  let currentTranslitWord = null;
  let currentMidWordFix = null; // { word, reason }
  let currentIsMidWord = false;
  let dismissedSignature = null;
  let undoneSignature = null;
  let punctuationUndoCounts = {};
  let punctuationExceptions = new WeakMap();
  let lastAutocorrect = null;
  let lastAcceptedSuggestion = null;
  let lastAutoInsertedSpace = null; // { kind, el, caretAfterSpace }
  let lastCommittedTokenSig = null;
  let contextScopeEl = null; // Context words never cross focused editor boundaries.
  let sessionTopicWords = []; // Только в RAM: недавние слова текущей переписки (>= 4 букв)
  let topicCacheState = { el: null, len: -1, contextKey: '', at: 0, words: [] };
  let sessionVocabMap = null; // Только в RAM вкладки (создаётся лениво, cap <= 160): norm -> { word, norm, count, isProper, lastSeenAt }
  let sessionVocabScanState = { at: 0, el: null, fieldLen: -1 };
  const SESSION_VOCAB_SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'CANVAS', 'IFRAME',
    'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'BUTTON', 'HEAD', 'META', 'LINK'
  ]);
  const TOPIC_STOP_WORDS = new Set([
    // RU служебные/местоимения/частые общеупотребительные слова >= 4 букв
    'было', 'была', 'были', 'будет', 'будут', 'буду', 'будешь', 'быть', 'есть',
    'меня', 'тебя', 'тебе', 'себя', 'себе', 'него', 'неё', 'нее', 'ними', 'нами', 'вами',
    'этого', 'этот', 'этой', 'этом', 'этим', 'этих', 'того', 'тому', 'тем', 'того',
    'очень', 'просто', 'только', 'более', 'менее', 'даже', 'если', 'хотя', 'чтобы', 'чтоб',
    'когда', 'тогда', 'пока', 'после', 'перед', 'через', 'между', 'около', 'потом', 'затем',
    'здесь', 'туда', 'сюда', 'куда', 'откуда', 'везде', 'нигде', 'всегда', 'никогда',
    'можно', 'нужно', 'надо', 'нельзя', 'может', 'могут', 'хочу', 'хочет', 'хотят',
    'знаю', 'знает', 'думаю', 'скажу', 'сказал', 'говорю', 'вижу', 'будто', 'вдруг',
    'почти', 'совсем', 'вообще', 'конечно', 'наверное', 'наверно', 'кстати', 'ладно',
    'привет', 'пожалуйста', 'спасибо', 'извини', 'извините', 'хорошо', 'нормально',
    'какой', 'какая', 'какое', 'какие', 'который', 'которая', 'которое', 'которые',
    'такой', 'такая', 'такое', 'такие', 'свой', 'своя', 'своё', 'свое', 'свои',
    'весь', 'всякое', 'всего', 'всем', 'всех', 'каждый', 'любой', 'другой', 'иной',
    'почему', 'зачем', 'сколько', 'много', 'мало', 'больше', 'меньше', 'лучше', 'хуже',
    'один', 'одна', 'одно', 'одни', 'дважды', 'многое', 'немного', 'чуть',
    // EN stop-words >= 4 chars
    'this', 'that', 'with', 'from', 'have', 'been', 'will', 'would', 'could', 'should',
    'there', 'their', 'they', 'them', 'then', 'than', 'when', 'where', 'what', 'which',
    'while', 'were', 'just', 'only', 'very', 'really', 'also', 'even', 'more', 'most',
    'some', 'many', 'much', 'such', 'other', 'about', 'into', 'over', 'after', 'before',
    'because', 'though', 'although', 'since', 'until', 'here', 'your', 'yours', 'ours',
    'mine', 'does', 'didn', 'dont', "don't", "didn't", 'want', 'need', 'know', 'think',
    'good', 'well', 'fine', 'okay', 'please', 'thanks', 'thank', 'hello'
  ]);
  let lastCompletedByT9Sig = null;
  let latestRequestId = 0;
  let latestAutocorrectRequestId = 0;
  let pendingAutoTrigger = null;
  let layoutEpoch = 0;
  let autocorrectLogSeq = 0;
  let selectionActionSeq = 0;
  let pendingLatencySumMs = 0;
  let pendingLatencyCount = 0;
  let pendingLatencySamples = [];
  let latencyFlushTimer = null;
  let activeUsagePopup = null; // { sig, el, accepted, dismissed }
  let pendingLateEditChecks = []; // RAM-only <= 10 s late-edit checks
  const LATE_EDIT_WINDOW_MS = 10000;
  const MAX_PENDING_LATE_EDITS = 16;
  let runtimeActivated = false;
  let settingsSyncInitialized = false;
  let settingsReady = false;
  let pendingPolicyRefresh = false;
  let ignoreScrollUntil = 0;
  let scrollRepositionRaf = 0;
  let isProgrammaticEdit = false;
  let isTabPaused = false;
  let exactSnippetsMap = new Map(); // trigger exact -> { trigger, expansion, caseSensitive }
  let snippetsMap = new Map(); // triggerLower -> { trigger, expansion, caseSensitive }
  let ignoredWordsSet = new Set();
  let sessionIgnoredWordsSet = new Set();
  let topSitePolicy = { resolved: false, allowed: true, topAllowed: true, frameAllowed: true, fetching: false, seq: 0 };
  let lastKnownHref = typeof window !== 'undefined' && window.location ? String(window.location.href || '') : '';
  let activeAttrObserver = null;
  let observedTargetEl = null;
  let settings = SETTINGS_MOD ? SETTINGS_MOD.mergeSettings({}) : { ...DEFAULT_SETTINGS };

  function isSubframeWindow() {
    if (typeof window === 'undefined') return false;
    try {
      if (window.top && window.self && window.self !== window.top) return true;
      if (window.top && window !== window.top) return true;
      if (window.frameElement) return true;
    } catch (_) {
      return true;
    }
    return false;
  }

  function stopWatchingTargetAttributes() {
    observedTargetEl = null;
    if (activeAttrObserver) {
      try { activeAttrObserver.disconnect(); } catch (_) {}
    }
  }

  function watchTargetAttributes(el) {
    if (typeof MutationObserver !== 'function') return;
    if (!el || el.nodeType !== 1) {
      stopWatchingTargetAttributes();
      return;
    }
    if (observedTargetEl === el) return;
    stopWatchingTargetAttributes();
    if (!activeAttrObserver) {
      activeAttrObserver = new MutationObserver((records = []) => {
        if (!observedTargetEl) return;
        mirrorStyleCache = null;
        resetContextPrivacyState(observedTargetEl);
        const stillEligible = resolveEditableTarget(observedTargetEl);
        // A newly protected sibling can invalidate CE context even if the
        // caret itself is still eligible. Discard in-flight replies too.
        if (!stillEligible || stillEligible.el !== observedTargetEl || !isExtensionActiveOnSite(observedTargetEl) ||
            records.some(r => r.target !== observedTargetEl && isSensitiveField(r.target))) {
          resetRuntimeState();
          return;
        }
        if (records.some(r => r.attributeName === 'aria-labelledby')) {
          stopWatchingTargetAttributes();
          watchTargetAttributes(stillEligible.el);
        }
        if (isOpen && activeTarget?.el === observedTargetEl) {
          scheduleReposition();
        }
      });
    }
    try {
      const attributeFilter = [
        'type', 'autocomplete', 'inputmode', 'name', 'id', 'style', 'class', 'wrap',
        'readonly', 'disabled', 'contenteditable', 'data-t9-ignore', 'data-private', 'data-sensitive',
        'spellcheck', 'autocorrect', 'data-gramm', 'aria-disabled', 'aria-readonly', 'aria-hidden',
        'hidden', 'inert', 'role', 'aria-multiline', 'aria-labelledby', ...FIELD_HINT_ATTRIBUTES
      ];
      // A focused editor can remain focused while a parent or its label changes.
      let node = el;
      for (let visited = 0; node && visited < 128; node = contextParent(node), visited += 1) {
        activeAttrObserver.observe(node, { attributes: true, attributeFilter, subtree: node === el && isContentEditableEl(el) });
        for (const label of fieldLabels(node)) {
          activeAttrObserver.observe(label, { childList: true, characterData: true, subtree: true });
        }
      }
      observedTargetEl = el;
    } catch (_) {
      observedTargetEl = null;
    }
  }

  function checkSpaNavigation() {
    if (typeof window === 'undefined' || !window.location) return false;
    const curHref = String(window.location.href || '');
    if (curHref === lastKnownHref) return false;
    lastKnownHref = curHref;
    resetRuntimeState();
    if (isSubframeWindow()) {
      topSitePolicy.resolved = false;
      refreshTopSitePolicy(true);
    }
    return true;
  }

  function debugLog(message) {
    // Call sites use static event descriptions; never print raw tokens,
    // replacements, snippets, field text or caller-supplied arguments.
    if (settings.debug) console.info('[T9]', message);
  }

  function normalizeSettings(raw) {
    if (SETTINGS_MOD) {
      return SETTINGS_MOD.mergeSettings(raw);
    }
    return { ...DEFAULT_SETTINGS, ...(raw || {}) };
  }

  function rebuildIgnoredWordsSet(rawIgnored) {
    const next = new Set(sessionIgnoredWordsSet);
    if (rawIgnored && typeof rawIgnored === 'object' && !Array.isArray(rawIgnored)) {
      const keys = Object.keys(rawIgnored);
      for (let i = 0; i < keys.length; i += 1) {
        const entry = rawIgnored[keys[i]];
        const w =
          entry && typeof entry.word === 'string'
            ? entry.word.trim().toLowerCase()
            : keys[i].trim().toLowerCase();
        if (w) next.add(w);
      }
    }
    ignoredWordsSet = next;
  }

  function rebuildSnippetsMap(rawSnippets) {
    const nextExact = new Map();
    const nextLower = new Map();
    if (rawSnippets && typeof rawSnippets === 'object' && !Array.isArray(rawSnippets)) {
      const keys = Object.keys(rawSnippets);
      for (let i = 0; i < keys.length; i += 1) {
        const item = rawSnippets[keys[i]];
        if (!item || typeof item.trigger !== 'string' || typeof item.expansion !== 'string') {
          continue;
        }
        const rawTrig = item.trigger.trim();
        if (!rawTrig || !item.expansion) continue;
        const rec = {
          trigger: rawTrig,
          expansion: item.expansion,
          caseSensitive: item.caseSensitive === true
        };
        if (rec.caseSensitive) {
          nextExact.set(rawTrig, rec);
        } else {
          nextLower.set(rawTrig.toLowerCase(), rec);
        }
      }
    }
    exactSnippetsMap = nextExact;
    snippetsMap = nextLower;
  }

  function getSiteKeyFromUrl(rawUrl) {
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

  function getOwnSiteKey() {
    if (typeof window === 'undefined' || !window.location) return '';
    return getSiteKeyFromUrl(window.location.href);
  }

  function getAncestorSiteKeysInfo() {
    const keys = [];
    const seen = new Set();
    let topVerifiedSync = !isSubframeWindow();
    const pushKey = (rawUrl) => {
      const k = getSiteKeyFromUrl(rawUrl);
      if (k && !seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
      return k;
    };
    if (typeof window !== 'undefined' && window.location) {
      const ao = window.location.ancestorOrigins;
      if (ao && ao.length > 0) {
        topVerifiedSync = true;
        for (let i = ao.length - 1; i >= 0; i -= 1) {
          pushKey(ao[i]);
        }
      }
      if (!topVerifiedSync) {
        try {
          if (window.top && window.top.location && window.top.location.href) {
            const topKey = pushKey(window.top.location.href);
            if (topKey) topVerifiedSync = true;
          }
        } catch (_) {}
      }
    }
    if (typeof document !== 'undefined' && document.referrer) {
      pushKey(document.referrer);
    }
    return { keys, topVerifiedSync };
  }

  function getCurrentSiteKey() {
    const direct = getOwnSiteKey();
    if (direct) return direct;
    const anc = getAncestorSiteKeysInfo();
    return anc.keys.length > 0 ? anc.keys[0] : '';
  }

  function isSandboxTestEl(el) {
    if (!el || el.nodeType !== 1) return false;
    return Boolean(el.closest && el.closest('[data-t9-sandbox="true"]'));
  }

  function matchesAnySitePattern(siteKey, patterns) {
    if (!siteKey || !Array.isArray(patterns)) return false;
    for (let i = 0; i < patterns.length; i += 1) {
      if (SETTINGS_MOD) {
        if (SETTINGS_MOD.matchSitePattern(siteKey, patterns[i])) return true;
      } else if (siteKey === patterns[i]) {
        return true;
      }
    }
    return false;
  }

  function isSingleSiteKeyAllowed(siteKey) {
    if (settings.siteFilterMode === 'whitelist') {
      if (!siteKey) return false;
      return matchesAnySitePattern(siteKey, settings.allowedSites);
    }
    if (siteKey && matchesAnySitePattern(siteKey, settings.disabledSites)) {
      return false;
    }
    return true;
  }

  function hasActiveSiteRestrictions() {
    return (
      settings.siteFilterMode === 'whitelist' ||
      (Array.isArray(settings.disabledSites) && settings.disabledSites.length > 0)
    );
  }

  function refreshTopSitePolicy(force) {
    if (!isSubframeWindow()) return;
    if (topSitePolicy.fetching && !force) return;
    const seq = ++topSitePolicy.seq;
    topSitePolicy.fetching = true;
    sendBackgroundMessage({ type: 'T9_GET_SITE_POLICY' }, (res) => {
      if (seq !== topSitePolicy.seq) return;
      topSitePolicy.fetching = false;
      if (res && res.ok) {
        topSitePolicy.resolved = true;
        topSitePolicy.allowed = Boolean(res.allowed);
        topSitePolicy.topAllowed = Boolean(res.topAllowed);
        topSitePolicy.frameAllowed = Boolean(res.frameAllowed);
        if (!topSitePolicy.allowed) {
          pendingPolicyRefresh = false;
          resetRuntimeState();
        } else {
          refreshFocusedAfterPolicy();
        }
      }
    });
  }

  function editorFrame(callback) {
    const generation = disclosureGeneration;
    return requestAnimationFrame(time => {
      if (settingsReady && generation === disclosureGeneration) callback(time);
    });
  }

  function refreshFocusedAfterPolicy() {
    if (!settingsReady || !pendingPolicyRefresh) return;
    pendingPolicyRefresh = false;
    editorFrame(() => {
      const target = resolveEditableTarget(getDeepActiveElement());
      if (target && isTargetFocused(target) && isExtensionActiveOnSite(target.el)) {
        updateForTarget(target, { ignoreDismissed: true });
      }
    });
  }

  function isExtensionActiveOnSite(targetEl) {
    // No text-bearing message may be constructed under placeholder defaults.
    // A real first focus/input can precede async storage.get, especially in
    // lazy cross-origin frames. Re-evaluate the eligible live focus afterward.
    if (!settingsReady) {
      if (targetEl) pendingPolicyRefresh = true;
      return false;
    }
    if (!settings.enabled || isTabPaused || isTinyOrHiddenSubframe()) return false;
    if (targetEl && isPrivateContextBranch(targetEl)) return false;
    if (targetEl && targetEl.closest && targetEl.closest('[data-t9-ignore="true"]')) {
      return false;
    }
    if (
      typeof window !== 'undefined' &&
      window.location &&
      (window.location.protocol === 'moz-extension:' || window.location.protocol === 'chrome-extension:')
    ) {
      return isSandboxTestEl(targetEl);
    }

    const ownKey = getOwnSiteKey();
    if (!isSubframeWindow()) {
      return isSingleSiteKeyAllowed(ownKey);
    }

    if (ownKey && !isSingleSiteKeyAllowed(ownKey)) {
      return false;
    }

    const anc = getAncestorSiteKeysInfo();
    for (let i = 0; i < anc.keys.length; i += 1) {
      if (!isSingleSiteKeyAllowed(anc.keys[i])) {
        return false;
      }
    }

    if (topSitePolicy.resolved) {
      if (!topSitePolicy.allowed) return false;
      return true;
    }

    refreshTopSitePolicy(false);
    if (topSitePolicy.resolved) return topSitePolicy.allowed;
    if (!anc.topVerifiedSync) {
      if (targetEl) pendingPolicyRefresh = true;
      return false;
    }

    if (hasActiveSiteRestrictions()) {
      if (anc.topVerifiedSync) {
        if (!ownKey && settings.siteFilterMode === 'whitelist' && anc.keys.length === 0) {
          return false;
        }
        return true;
      }
      return false;
    }

    return true;
  }

  function resetRuntimeState() {
    pendingContinuation = null;
    latestRequestId += 1;
    layoutEpoch += 1;
    latestAutocorrectRequestId += 1;
    pendingAutoTrigger = null;
    mirrorStyleCache = null;
    stopWatchingTargetAttributes();
    if (popupDelayTimer) {
      clearTimeout(popupDelayTimer);
      popupDelayTimer = null;
    }
    if (scrollRepositionRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollRepositionRaf);
    }
    scrollRepositionRaf = 0;
    dismissedSignature = null;
    undoneSignature = null;
    lastAutocorrect = null;
    lastAcceptedSuggestion = null;
    lastAutoInsertedSpace = null;
    lastCommittedTokenSig = null;
    lastCompletedByT9Sig = null;
    pendingLateEditChecks = [];
    resetContextPrivacyState();
    hidePopup(true);
    hideAutocorrectToast(true);
    hideSelectionToolbar(true);
  }

  // Focus can precede both the worker wake-up and the settings snapshot.
  // Until both complete, never resolve the target, inspect a selection or
  // retain the triggering event. Only a boolean refresh request can wait.
  let disclosureGeneration = 0;
  let disclosureToken = '';
  let allowPageContext = false;
  let checkingDisclosure = false;

  function stopEditor() {
    disclosureGeneration++;
    checkingDisclosure = settingsReady = pendingPolicyRefresh = allowPageContext = false;
    disclosureToken = '';
    topSitePolicy.seq++;
    topSitePolicy.resolved = topSitePolicy.fetching = false;
    visibleView = activeUsagePopup = null;
    clearTimeout(viewTimer);
    clearTimeout(latencyFlushTimer);
    latencyFlushTimer = null;
    pendingLatencySamples = [];
    pendingLatencySumMs = pendingLatencyCount = 0;
    composing = false;
    inputHistory = new WeakMap();
    punctuationHistory = new WeakMap();
    punctuationExceptions = new WeakMap();
    sessionIgnoredWordsSet.clear();
    ignoredWordsSet.clear();
    exactSnippetsMap.clear();
    snippetsMap.clear();
    activeTarget = null;
    resetSpeedTracking();
    resetRuntimeState();
  }

  function checkDisclosure() {
    const generation = ++disclosureGeneration;
    checkingDisclosure = true;
    try {
      chrome.runtime.sendMessage({ type: 'T9_DISCLOSURE_STATE' }, result => {
        if (generation !== disclosureGeneration) return;
        if (chrome.runtime.lastError || !result?.ok || result.active !== true || !result.token) {
          checkingDisclosure = pendingPolicyRefresh = false;
          return;
        }
        const keys = { ...DEFAULT_SETTINGS, userSnippets: {}, ignoredWords: {}, punctuationUndoCounts: {} };
        chrome.storage.local.get(keys, items => {
          if (generation !== disclosureGeneration) return;
          checkingDisclosure = false;
          if (chrome.runtime.lastError || !items || Object.keys(keys).some(k => !Object.hasOwn(items, k))) return;
          disclosureToken = result.token;
          allowPageContext = result.page === true;
          punctuationUndoCounts = items.punctuationUndoCounts || {};
          settings = normalizeSettings(items);
          rebuildLanguagePatterns();
          rebuildSnippetsMap(items.userSnippets);
          rebuildIgnoredWordsSet(items.ignoredWords);
          settingsReady = true;
          applyThemeAttributes();
          if (isSubframeWindow()) refreshTopSitePolicy(true);
          refreshFocusedAfterPolicy();
        });
      });
    } catch (_) { checkingDisclosure = false; }
  }

  function initSettingsSync() {
    if (settingsSyncInitialized) return;
    settingsSyncInitialized = true;
    if (typeof chrome === 'undefined' || !chrome.storage?.local || !chrome.storage.onChanged?.addListener) return;
    checkDisclosure();
    if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (changes.privacyDisclosureDecision || changes.privacyDisclosureCommit || changes.storeOriginalWords) {
          stopEditor();
          checkDisclosure();
          return;
        }
        if (!settingsReady) {
          if (checkingDisclosure && Object.keys(changes).some(k => k in DEFAULT_SETTINGS)) checkDisclosure();
          return;
        }
        if (changes.typingSpeedEnabled || changes.enabled ||
            (changes.typingStats && !Object.keys(changes.typingStats.newValue?.daily || {}).length)) {
          resetSpeedTracking();
        }
        const patch = {};
        const keys = Object.keys(changes);
        let sitePolicyChanged = false;
        for (let i = 0; i < keys.length; i += 1) {
          const k = keys[i];
          if (k === 'punctuationUndoCounts') {
            punctuationUndoCounts = changes[k].newValue || {};
            if (!Object.keys(punctuationUndoCounts).length) punctuationExceptions = new WeakMap();
          } else if (k === 'userSnippets') {
            rebuildSnippetsMap(changes.userSnippets.newValue);
          } else if (k === 'ignoredWords') {
            rebuildIgnoredWordsSet(changes.ignoredWords.newValue);
          } else {
            if (k === 'disabledSites' || k === 'allowedSites' || k === 'siteFilterMode' || k === 'enabled') {
              sitePolicyChanged = true;
            }
            patch[k] = changes[k].newValue;
          }
        }
        settings = normalizeSettings({ ...settings, ...patch });
        if (changes.sessionVocabulary || sitePolicyChanged || changes.disableInCodeEditors || changes.disableInContentEditable) resetContextPrivacyState();
        rebuildLanguagePatterns();
        applyThemeAttributes();
        if (sitePolicyChanged && isSubframeWindow()) {
          topSitePolicy.resolved = false;
          refreshTopSitePolicy(true);
        }
        if (!isExtensionActiveOnSite(activeTarget ? activeTarget.el : null)) {
          resetRuntimeState();
        } else {
          if (!settings.selectionToolbarEnabled) {
            hideSelectionToolbar(true);
          }
          if (!settings.showSuggestions) {
            hidePopup(true);
          } else if (isOpen && activeTarget) {
            positionPopup(activeTarget, null);
          }
        }
      });
    }
  }

  function hexToRgbaSafe(hex, alpha) {
    if (SETTINGS_MOD && typeof SETTINGS_MOD.hexToRgba === 'function') {
      return SETTINGS_MOD.hexToRgba(hex, alpha);
    }
    return `rgba(37, 99, 235, ${alpha})`;
  }

  function isDarkVisualTheme() {
    if (settings.theme === 'dark') return true;
    if (settings.theme === 'light') return false;
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    );
  }

  function applyThemeAttributes() {
    const accent = settings.accentColor || '#2563eb';
    const alpha = Math.min(1, Math.max(0.5, (Number(settings.popupOpacity) || 90) / 100));
    const dark = isDarkVisualTheme();
    const bgColor = dark ? `rgba(24, 33, 49, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
    const toastBg = dark ? `rgba(24, 33, 49, ${Math.max(0.86, alpha)})` : `rgba(255, 255, 255, ${Math.max(0.88, alpha)})`;

    if (popupEl) {
      popupEl.setAttribute('data-theme', settings.theme);
      popupEl.setAttribute('data-layout', settings.popupLayout);
      if (settings.popupLayout !== 'ghost') {
        popupEl.removeAttribute('data-ghost-mode');
      }
      popupEl.setAttribute('data-density', settings.popupDensity);
      popupEl.style.setProperty('--t9-font-size', `${settings.popupFontSize}px`);
      popupEl.style.setProperty('--t9-radius', `${settings.popupRadius}px`);
      popupEl.style.setProperty('--t9-bg', bgColor);
      popupEl.style.setProperty(
        '--t9-ghost-chip-bg',
        dark
          ? `rgba(18, 25, 38, ${Math.min(0.84, Math.max(0.45, alpha * 0.8))})`
          : `rgba(255, 255, 255, ${Math.min(0.86, Math.max(0.45, alpha * 0.82))})`
      );
      popupEl.style.setProperty('--t9-backdrop', settings.popupBlur ? 'blur(14px) saturate(160%)' : 'none');
      popupEl.style.setProperty('--t9-active-text', accent);
      popupEl.style.setProperty('--t9-active-bg', hexToRgbaSafe(accent, dark ? 0.24 : 0.12));
      popupEl.style.setProperty('--t9-badge-bg', hexToRgbaSafe(accent, dark ? 0.2 : 0.1));
      popupEl.style.setProperty('--t9-badge-border', hexToRgbaSafe(accent, 0.34));
      popupEl.style.setProperty('--t9-badge-text', dark ? '#e2e8f0' : accent);
    }
    if (toastEl) {
      toastEl.setAttribute('data-theme', settings.theme);
      toastEl.style.setProperty('--toast-bg', toastBg);
      toastEl.style.setProperty('--toast-dot', accent);
      toastEl.style.setProperty('--toast-border', hexToRgbaSafe(accent, 0.4));
      toastEl.style.setProperty('--t9-backdrop', settings.popupBlur ? 'blur(12px) saturate(150%)' : 'none');
    }
    if (selToolbarEl) {
      selToolbarEl.setAttribute('data-theme', settings.theme);
      selToolbarEl.style.setProperty('--t9-sel-bg', toastBg);
      selToolbarEl.style.setProperty('--t9-sel-accent', accent);
      selToolbarEl.style.setProperty('--t9-sel-hover', hexToRgbaSafe(accent, dark ? 0.24 : 0.12));
      selToolbarEl.style.setProperty('--t9-backdrop', settings.popupBlur ? 'blur(14px) saturate(160%)' : 'none');
    }
    if (punctPreviewEl) {
      punctPreviewEl.setAttribute('data-theme', settings.theme);
      punctPreviewEl.style.setProperty('--t9-sel-bg', toastBg);
      punctPreviewEl.style.setProperty('--t9-sel-accent', accent);
      punctPreviewEl.style.setProperty('--t9-sel-hover', hexToRgbaSafe(accent, dark ? 0.24 : 0.12));
      punctPreviewEl.style.setProperty('--t9-sel-border', dark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(15, 23, 42, 0.14)');
      punctPreviewEl.style.setProperty('--t9-sel-text', dark ? '#f1f5f9' : '#0f172a');
      punctPreviewEl.style.setProperty('--t9-sel-divider', dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.1)');
      punctPreviewEl.style.setProperty('--t9-backdrop', settings.popupBlur ? 'blur(14px) saturate(160%)' : 'none');
    }
  }

