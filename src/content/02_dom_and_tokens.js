  function getDeepActiveElement() {
    let current = document.activeElement;
    while (current && current.shadowRoot && current.shadowRoot.activeElement) {
      current = current.shadowRoot.activeElement;
    }
    return current;
  }

  function isFromOwnHost(event) {
    if (!hostEl) return false;
    if (event.target === hostEl) return true;
    if (typeof event.composedPath === 'function') {
      return event.composedPath().includes(hostEl);
    }
    return false;
  }

  function getEventTarget(event) {
    if (typeof event.composedPath === 'function') {
      const path = event.composedPath();
      if (path.length > 0 && path[0] && path[0].nodeType === 1) {
        return path[0];
      }
    }
    return event.target;
  }

  function getSelectionForNode(node) {
    if (node && typeof node.getRootNode === 'function') {
      try {
        const rootNode = node.getRootNode();
        if (rootNode && typeof rootNode.getSelection === 'function') {
          return rootNode.getSelection();
        }
      } catch (_) {}
    }
    return typeof window.getSelection === 'function' ? window.getSelection() : null;
  }

  function isInsideCodeEditor(el) {
    if (!el || typeof el.closest !== 'function') return false;
    if (el.closest(CODE_EDITOR_SELECTOR)) return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    return /\b(inputarea|ace_text-input|cm-content)\b/.test(cls);
  }

  function isRichTextEditableEl(el) {
    if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return false;
    if (!isContentEditableEl(el)) return false;
    const role = (el.getAttribute('role') || '').trim().toLowerCase();
    if (role === 'textbox') return true;
    if ((el.getAttribute('aria-multiline') || '').trim().toLowerCase() === 'true') return true;
    if (typeof el.closest === 'function' && el.closest(RICH_TEXT_EDITOR_SELECTOR)) return true;
    return false;
  }

  const FIELD_HINT_ATTRIBUTES = ['placeholder', 'aria-label', 'aria-placeholder', 'title', 'data-testid'];

  function hasSensitiveHint(value) {
    if (!value) return false;
    const hint = String(value).replace(/([a-zа-яё0-9])([A-ZА-ЯЁ])/g, '$1 $2')
      .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/[\s_.:-]+/g, ' ');
    return SENSITIVE_HINT_RE.test(hint);
  }

  function fieldLabels(el) {
    const ids = el.getAttribute('aria-labelledby');
    if (!ids) return [];
    const root = el.getRootNode?.();
    return ids.trim().split(/\s+/, 8).map(id => root?.getElementById?.(id))
      .filter(label => label && !label.contains(el) && !isContentEditableEl(label));
  }

  // Bound label inspection independently of the size of the document. Do
  // not follow further references or read another editor as label text.
  function hasSensitiveLabel(label) {
    let text = '', remaining = 16;
    function read(node) {
      if (node.nodeType === 3) {
        text += node.data.slice(0, 256 - text.length);
      } else if (node.nodeType === 1 && !isContentEditableEl(node) &&
          !SESSION_VOCAB_SKIP_TAGS.has(node.tagName)) {
        for (const child of node.childNodes) {
          if (--remaining < 0 || text.length >= 256) break;
          read(child);
        }
      }
    }
    read(label);
    return hasSensitiveHint(text);
  }

  function isSensitiveField(el) {
    if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return false;

    const attrType = (el.getAttribute('type') || '').trim().toLowerCase();
    const propType = String(el.type || '').toLowerCase();
    if (attrType === 'password' || propType === 'password') {
      return true;
    }

    const inputMode = (el.getAttribute('inputmode') || '').trim().toLowerCase();
    if (inputMode === 'numeric' || inputMode === 'tel' || inputMode === 'decimal' || inputMode === 'email') {
      return true;
    }

    const tag = (el.tagName || '').toUpperCase();
    const richTextEditable = isRichTextEditableEl(el);
    const editableField = tag === 'INPUT' || tag === 'TEXTAREA' || isContentEditableEl(el) || el.getAttribute('role') === 'textbox';

    const autocorrectAttr = (el.getAttribute('autocorrect') || '').trim().toLowerCase();
    if (autocorrectAttr === 'off' && editableField && !richTextEditable) {
      return true;
    }

    const spellcheckAttr = (el.getAttribute('spellcheck') || '').trim().toLowerCase();
    if (spellcheckAttr === 'false' && editableField && !richTextEditable) {
      return true;
    }

    const grammAttr = (el.getAttribute('data-gramm') || '').trim().toLowerCase();
    if (grammAttr === 'false' && editableField && !richTextEditable && tag !== 'TEXTAREA') {
      return true;
    }

    const autocomplete = (el.getAttribute('autocomplete') || '').trim().toLowerCase();
    if (autocomplete) {
      const tokens = autocomplete.split(/\s+/);
      for (let i = 0; i < tokens.length; i += 1) {
        if (SENSITIVE_AUTOCOMPLETE_RE.test(tokens[i])) {
          return true;
        }
      }
    }

    const nameAttr = (el.getAttribute('name') || el.name || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2');
    const idAttr = (el.getAttribute('id') || el.id || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2');
    if (SENSITIVE_NAME_ID_RE.test(nameAttr) || SENSITIVE_NAME_ID_RE.test(idAttr)) {
      return true;
    }

    if (hasSensitiveHint(nameAttr) || hasSensitiveHint(idAttr)) return true;
    for (const attr of ['data-private', 'data-sensitive']) {
      if (el.getAttribute(attr)?.trim().toLowerCase() === 'true') return true;
    }
    for (const attr of FIELD_HINT_ATTRIBUTES) {
      if (hasSensitiveHint(el.getAttribute(attr))) return true;
    }
    // Only explicit label references in this tree. Never use a field value,
    // a description or a surrounding form's prose as a credential hint.
    return Boolean(el.getAttribute('aria-labelledby')) && fieldLabels(el).some(hasSensitiveLabel);
  }

  function contextParent(el) {
    if (el.parentElement) return el.parentElement;
    const root = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
    return root && root.host && root.host !== el ? root.host : null;
  }

  function isHiddenContextElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const attr = name => String(el.getAttribute?.(name) || '').trim().toLowerCase();
    if (el.hidden || el.getAttribute?.('hidden') != null || el.getAttribute?.('inert') != null ||
        attr('aria-hidden') === 'true' || attr('data-t9-ignore') === 'true') return true;
    const tag = (el.tagName || '').toUpperCase();
    // Closed disclosure widgets can have a computed display value even though
    // their children are not rendered. Conservatively skip the whole branch.
    if ((tag === 'DETAILS' || tag === 'DIALOG') && el.open !== true && el.getAttribute?.('open') == null) return true;
    if (el.getAttribute?.('popover') != null) {
      try { if (!el.matches?.(':popover-open')) return true; } catch (_) { return true; }
    }
    const hiddenStyle = style => {
      if (!style) return false;
      return style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' ||
        style.contentVisibility === 'hidden' || (style.opacity !== '' && style.opacity != null && Number(style.opacity) === 0) ||
        /opacity\(\s*0(?:\.0+)?%?\s*\)/i.test(style.filter || '') ||
        /^rect\(\s*0(?:px)?(?:\s*,?\s*0(?:px)?){3}\s*\)$/i.test(style.clip || '') ||
        /^inset\(50%(?:\s+50%){0,3}\)$/i.test(style.clipPath || '');
    };
    if (hiddenStyle(el.style)) return true;
    try {
      const view = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
      if (typeof view?.getComputedStyle === 'function' && hiddenStyle(view.getComputedStyle(el))) return true;
    } catch (_) {
      return true; // do not inspect a branch whose visibility cannot be established
    }
    return false;
  }

  // Verify ancestors too, including a ShadowRoot's host. A hidden or excluded
  // ancestor must not become readable simply because the child has no hint.
  function isPrivateContextBranch(node) {
    let el = node && node.nodeType === 3 ? node.parentElement : node;
    let visited = 0;
    while (el && el.nodeType === 1 && visited < 128) {
      if (isHiddenContextElement(el) || isSensitiveField(el)) return true;
      el = contextParent(el);
      visited += 1;
    }
    return Boolean(el && el.nodeType === 1); // pathological depth: fail closed
  }

  function isContextSelectionAllowed(root) {
    const selection = getSelectionForNode(root);
    if (!selection || !selection.rangeCount || typeof selection.getRangeAt !== 'function') return true;
    const range = selection.getRangeAt(0);
    for (const node of [range.startContainer, range.endContainer]) {
      if (!node || (node !== root && !root.contains?.(node))) continue;
      let el = node.nodeType === 3 ? node.parentElement : node;
      while (el && el !== root) {
        if (isHiddenContextElement(el) || isSensitiveField(el) ||
            String(el.getAttribute?.('contenteditable') || '').toLowerCase() === 'false') return false;
        el = contextParent(el);
      }
    }
    if (selection.isCollapsed || range.collapsed) return true;
    // Endpoints alone do not prove that a selection avoids a hidden or private
    // subtree in the middle. If an engine/mock cannot test intersection, reject
    // conservatively when any protected branch occurs within the bounded root.
    let visited = 0;
    const stack = [{ node: root, child: 0 }];
    while (stack.length && visited < 400) {
      const frame = stack[stack.length - 1];
      const children = frame.node.childNodes;
      if (!children || frame.child >= children.length) { stack.pop(); continue; }
      const child = children[frame.child++];
      visited += 1;
      if (!child || child.nodeType !== 1) continue;
      try { if (typeof range.intersectsNode === 'function' && !range.intersectsNode(child)) continue; }
      catch (_) { return false; }
      if (isHiddenContextElement(child) || isSensitiveField(child) ||
          String(child.getAttribute?.('contenteditable') || '').toLowerCase() === 'false') return false;
      stack.push({ node: child, child: 0 });
    }
    return stack.length === 0;
  }

  function isContextTargetAllowed(target) {
    if (!target || !target.el || !target.el.isConnected || !isExtensionActiveOnSite(target.el)) return false;
    const current = resolveEditableTarget(target.el);
    return Boolean(current && current.kind === target.kind && current.el === target.el);
  }

  function isEligibleInputEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    if (el.closest && el.closest('[data-t9-ignore="true"]')) return false;
    if (settings.disableInCodeEditors && isInsideCodeEditor(el)) return false;
    if (isPrivateContextBranch(el)) return false;

    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA') {
      return true;
    }

    if (tag === 'INPUT') {
      const propType = (el.type || '').toLowerCase();
      return propType === 'text' || propType === 'search';
    }

    return false;
  }

  function isContentEditableEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const ceAttr = el.getAttribute('contenteditable');
    if (ceAttr !== null && ceAttr.toLowerCase() !== 'false') {
      return true;
    }
    return false;
  }

  function resolveEditableTarget(node) {
    if (!node) return null;
    let el = node.nodeType === 3 ? node.parentElement : node;
    if (!el || el.nodeType !== 1) return null;
    if (isPrivateContextBranch(el)) return null;

    // A native control inside a rich editor must pass its own input gate.
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      return isEligibleInputEl(el) ? { kind: 'input', el } : null;
    }

    if (isContentEditableEl(el)) {
      if (settings.disableInContentEditable) return null;
      let root = el;
      while (root.parentElement && isContentEditableEl(root.parentElement)) {
        root = root.parentElement;
      }
      if (
        (settings.disableInCodeEditors && (isInsideCodeEditor(root) || isInsideCodeEditor(el))) ||
        isPrivateContextBranch(root) ||
        !isContextSelectionAllowed(root)
      ) {
        return null;
      }
      if (
        root.getAttribute('aria-disabled') === 'true' ||
        root.getAttribute('aria-readonly') === 'true'
      ) {
        return null;
      }
      return { kind: 'contenteditable', el: root };
    }

    // Поддержка role="textbox" только если элемент действительно редактируемый.
    if (
      el.getAttribute('role') === 'textbox' &&
      !(settings.disableInCodeEditors && isInsideCodeEditor(el)) &&
      !isSensitiveField(el)
    ) {
      if (isContentEditableEl(el) && !settings.disableInContentEditable) {
        return { kind: 'contenteditable', el };
      }
    }

    return null;
  }

  function resolveEventEditableTarget(node) {
    if (node && isPrivateContextBranch(node)) return null;
    return resolveEditableTarget(node) || resolveEditableTarget(getDeepActiveElement());
  }

  function isTargetFocused(target) {
    if (!isContextTargetAllowed(target)) return false;
    const active = getDeepActiveElement();
    if (!active) return false;
    if (target.kind === 'input') {
      return active === target.el;
    }
    return active === target.el || (typeof target.el.contains === 'function' && target.el.contains(active));
  }

  function isAllUppercaseToken(token) {
    if (!token || token.length < 2) return false;
    return token === token.toUpperCase() && token !== token.toLowerCase();
  }

  function tryParseLayoutPunctToken(rawChunk, caretEnd) {
    if (!settings.autocorrectLayout || settings.layoutDirection === 'ru_to_en') return null;
    if (
      Array.isArray(settings.enabledLanguages) &&
      settings.enabledLanguages.length > 0 &&
      !settings.enabledLanguages.includes('ru')
    ) {
      return null;
    }

    const token = rawChunk.replace(/^[(\s«!?]+/, '');
    if (token.length < Math.max(settings.minPrefixLength, 3)) return null;
    if (!EN_TO_RU_LAYOUT_CHARS_RE.test(token)) return null;
    if (!/[a-zA-Z]/.test(token) || !EN_TO_RU_LAYOUT_PUNCT_RE.test(token)) return null;
    if (PURE_WORD_RE.test(token)) return null;
    // A period after a mapped -иш/-еш is a delimiter, not the letter ю.
    if (/[bt]i[.,]$/i.test(token)) return null;

    if (
      settings.ignoreUrlsAndTags &&
      (/^https?:/i.test(token) ||
        /^www\./i.test(token) ||
        EN_TO_RU_DOMAIN_EXT_RE.test(token) ||
        SLASH_COMMAND_RE.test(token) ||
        EMOJI_SHORTCODE_RE.test(token))
    ) {
      return null;
    }

    if (/^[\[{"']/.test(token) && !EN_TO_RU_LAYOUT_PUNCT_RE.test(token.slice(1))) {
      const tail = token.slice(1);
      const nonEnglishLooking =
        !/[aeiouy]/i.test(tail) ||
        /^j[^aeiouy]/i.test(tail) ||
        (/^[^aeiouy]{2}/i.test(tail) && !EN_COMMON_ONSET_RE.test(tail)) ||
        /[bcdfghjklmnpqrstvwxz]{4,}/i.test(tail);
      if (!nonEnglishLooking) {
        return null;
      }
    }

    let mappedRu = '';
    for (let i = 0; i < token.length; i += 1) {
      const ch = token[i];
      const ru = FALLBACK_EN_TO_RU[ch];
      if (!ru) return null;
      mappedRu += ru;
    }

    if (/^[ъь]/i.test(mappedRu) || /[ъьщ]{2,}/i.test(mappedRu)) {
      return null;
    }

    const ruVowels = (mappedRu.match(/[аеёиоуыэюя]/gi) || []).length;
    if (ruVowels < 1 || (mappedRu.length > 4 && ruVowels / mappedRu.length < 0.16)) {
      return null;
    }

    const blockedCaps = settings.ignoreUppercase && isAllUppercaseToken(token);
    return {
      prefix: token,
      start: caretEnd - token.length,
      end: caretEnd,
      canAutocorrect: token.length >= settings.minAutocorrectLength && !blockedCaps,
      isLayoutPunct: true
    };
  }

  function parseChunkToToken(rawChunk, caretEnd, allowLayoutPunct = false) {
    if (!rawChunk) return null;

    if (
      settings.ignoreUrlsAndTags &&
      (SLASH_COMMAND_RE.test(rawChunk) || EMOJI_SHORTCODE_RE.test(rawChunk))
    ) {
      return null;
    }

    if (allowLayoutPunct) {
      const layoutToken = tryParseLayoutPunctToken(rawChunk, caretEnd);
      if (layoutToken) return layoutToken;
    }

    let token = rawChunk;
    const sepRe = settings.hyphenSupport
      ? (HAS_APOSTROPHE
          ? /(?:^|.*[,;!?(\["«{])([^,;!?(\["«{]+)$/
          : /(?:^|.*[,;!?(\["'«{])([^,;!?(\["'«{]+)$/)
      : (HAS_APOSTROPHE
          ? /(?:^|.*[,;!?(\["«{\-])([^,;!?(\["«{\-]+)$/
          : /(?:^|.*[,;!?(\["'«{\-])([^,;!?(\["'«{\-]+)$/);
    const sepMatch = token.match(sepRe);
    if (sepMatch) {
      token = sepMatch[1];
    }
    if (HAS_APOSTROPHE && token) {
      token = token.replace(/^'+/, '');
    }

    if (!token) return null;

    if (settings.ignoreUrlsAndTags && (/^(@|#|http)/i.test(token) || /[./\\:@#]/.test(token))) {
      return null;
    }
    if (settings.ignoreWordsWithDigits && /\d/.test(token)) {
      return null;
    }

    if (!PURE_WORD_RE.test(token) || token.length < settings.minPrefixLength) {
      return null;
    }

    const blockedCaps = settings.ignoreUppercase && isAllUppercaseToken(token);
    return {
      prefix: token,
      start: caretEnd - token.length,
      end: caretEnd,
      canAutocorrect: token.length >= settings.minAutocorrectLength && !blockedCaps
    };
  }

  function extractWordTailAfter(afterText) {
    if (!afterText) return '';
    const match = afterText.match(WORD_TAIL_RE);
    return match ? match[0] : '';
  }

  function matchSnippetForChunk(rawChunk) {
    if (!settings.snippetsEnabled || (snippetsMap.size === 0 && exactSnippetsMap.size === 0) || !rawChunk) {
      return null;
    }

    // 1. Сначала проверяем точный непробельный фрагмент (например, ";mail").
    const strippedOpen = rawChunk.replace(/^[("'«\[{]+/, '');
    if (strippedOpen) {
      if (exactSnippetsMap.has(strippedOpen)) {
        const snip = exactSnippetsMap.get(strippedOpen);
        return {
          rawTrigger: strippedOpen,
          triggerStartOffsetFromEnd: strippedOpen.length,
          expansion: snip.expansion,
          caseSensitive: true
        };
      }
      const lowerExact = strippedOpen.toLowerCase();
      if (snippetsMap.has(lowerExact)) {
        const snip = snippetsMap.get(lowerExact);
        return {
          rawTrigger: strippedOpen,
          triggerStartOffsetFromEnd: strippedOpen.length,
          expansion: snip.expansion,
          caseSensitive: false
        };
      }
    }

    // 2. Затем пробуем выделить фрагмент после знака пунктуации (например, "привет,тк").
    const sepMatch = strippedOpen.match(/(?:^|.*[,;!?(\["'«{])([^,;!?(\["'«{]+)$/);
    const tail = sepMatch ? sepMatch[1] : '';
    if (tail) {
      if (exactSnippetsMap.has(tail)) {
        const snip = exactSnippetsMap.get(tail);
        return {
          rawTrigger: tail,
          triggerStartOffsetFromEnd: tail.length,
          expansion: snip.expansion,
          caseSensitive: true
        };
      }
      const lowerTail = tail.toLowerCase();
      if (snippetsMap.has(lowerTail)) {
        const snip = snippetsMap.get(lowerTail);
        return {
          rawTrigger: tail,
          triggerStartOffsetFromEnd: tail.length,
          expansion: snip.expansion,
          caseSensitive: false
        };
      }
    }

    return null;
  }

  function formatSnippetExpansion(expansion, rawTrigger, caseSensitive) {
    if (!expansion || !rawTrigger || caseSensitive) return expansion;
    const first = rawTrigger[0];
    if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
      return expansion[0].toUpperCase() + expansion.slice(1);
    }
    return expansion;
  }

  function extractPrevContext(beforeCurrent) {
    const empty = {
      prevWord: null,
      prev2Word: null,
      prev3Word: null,
      prev4Word: null,
      leftContext: [],
      prevPunct: '',
      prevClauseWord: null,
      isBOS: false
    };
    if (!beforeCurrent) {
      return { ...empty, isBOS: true };
    }
    const trimmedRight = beforeCurrent.replace(/[ \t]+$/, '');
    if (!trimmedRight || /[\r\n]$/.test(trimmedRight) || /[.!?…]$/.test(trimmedRight)) {
      return { ...empty, isBOS: true };
    }

    const punctMatch = trimmedRight.match(/([,;:]+)$/);
    if (punctMatch) {
      const prevPunct = punctMatch[1].slice(-1);
      const beforePunct = trimmedRight.slice(0, trimmedRight.length - punctMatch[1].length);
      let prevClauseWord = null;
      const clauseWords = [];
      let clauseCursor = beforePunct;
      for (let step = 0; step < 6; step += 1) {
        const m = clauseCursor.match(PREV_WORD_RE);
        if (!m) break;
        const wEnd = m.index + m[1].length;
        if (step > 0) {
          const gap = clauseCursor.slice(wEnd);
          if (/[.!?;:\n\r]/.test(gap)) break;
        }
        const rawChunk = clauseCursor.slice(0, wEnd).match(/([^\s]+)$/);
        const parsed = rawChunk ? parseChunkToToken(rawChunk[1], wEnd) : null;
        if (!parsed || !parsed.prefix) break;
        clauseWords.push(parsed.prefix);
        clauseCursor = clauseCursor.slice(0, Math.max(0, parsed.start));
      }
      if (clauseWords.length > 0) {
        prevClauseWord = clauseWords[0];
      }
      return {
        ...empty,
        leftContext: clauseWords.reverse(),
        prevPunct,
        prevClauseWord,
        isBOS: false
      };
    }

    const words = [];
    let cursorText = beforeCurrent;
    for (let step = 0; step < 8; step += 1) {
      const m = cursorText.match(PREV_WORD_RE);
      if (!m) break;
      const wEnd = m.index + m[1].length;
      if (step > 0) {
        const gap = cursorText.slice(wEnd);
        if (/[.!?;:\n\r]/.test(gap)) break;
        if (/,/.test(gap)) {
          // Сохраняем запятую в leftContext для нейросети, но останавливаем локальное 4-словное окно
          if (words.length <= 4) {
            break;
          }
          break;
        }
      }
      const rawChunk = cursorText.slice(0, wEnd).match(/([^\s]+)$/);
      const parsed = rawChunk ? parseChunkToToken(rawChunk[1], wEnd) : null;
      if (!parsed || !parsed.prefix) break;
      words.push(parsed.prefix);
      cursorText = cursorText.slice(0, Math.max(0, parsed.start));
    }

    return {
      prevWord: words[0] || null,
      prev2Word: words[1] || null,
      prev3Word: words[2] || null,
      prev4Word: words[3] || null,
      leftContext: words.slice().reverse(),
      prevPunct: '',
      prevClauseWord: null,
      isBOS: words.length === 0
    };
  }

  function extractPrevTwoWords(beforeCurrent) {
    return extractPrevContext(beforeCurrent);
  }

  function resetContextPrivacyState(nextScope = null) {
    contextScopeEl = nextScope;
    sessionTopicWords = [];
    topicCacheState = { el: null, len: -1, contextKey: '', at: 0, words: [] };
    if (sessionVocabMap) sessionVocabMap.clear();
    sessionVocabScanState = { at: 0, el: null, fieldLen: -1 };
  }

  function ensureContextScope(target) {
    if (!isContextTargetAllowed(target)) {
      resetContextPrivacyState();
      return false;
    }
    if (contextScopeEl !== target.el) resetContextPrivacyState(target.el);
    return true;
  }

  function recordSessionTopicWord(rawWord, target = resolveEditableTarget(getDeepActiveElement())) {
    if (!ensureContextScope(target)) return;
    const w = String(rawWord || '').trim().toLowerCase();
    if (!w || w.length < 4 || /\d/.test(w) || !PURE_WORD_RE.test(w)) return;
    if (ignoredWordsSet.has(w) || TOPIC_STOP_WORDS.has(w)) return;
    const next = [w];
    for (let i = 0; i < sessionTopicWords.length && next.length < 24; i += 1) {
      if (sessionTopicWords[i] !== w) next.push(sessionTopicWords[i]);
    }
    sessionTopicWords = next;
    topicCacheState.at = 0;
  }

  function collectTopicWords(target, excludeLower, contextKey) {
    if (!ensureContextScope(target)) return [];

    let fullText = '';
    let caret = 0;
    if (target.kind === 'input') {
      fullText = target.el.value || '';
      caret = typeof target.el.selectionStart === 'number' ? target.el.selectionStart : fullText.length;
    } else {
      fullText = boundedVisibleEditableText(target.el, 2500);
      caret = fullText.length;
    }

    const len = fullText.length;
    const ctxKey = contextKey !== undefined ? String(contextKey) : String(Math.floor(caret / 32));
    const now = performance.now();

    const winStart = Math.max(0, caret - 2500);
    const winEnd = Math.min(len, caret + 2500);
    const windowText = fullText.slice(winStart, winEnd);
    // Plain input has no child DOM. Cache only the same field/caret/context and
    // bounded content fingerprint; do not retain the actual field string.
    // Contenteditable and page scans always re-evaluate CSS visibility.
    let contentTag = 2166136261;
    for (let i = 0; i < windowText.length; i += 1) contentTag = Math.imul(contentTag ^ windowText.charCodeAt(i), 16777619);
    let baseList;
    if (target.kind === 'input' && topicCacheState.el === target.el && topicCacheState.contextKey === ctxKey &&
        topicCacheState.len === len && topicCacheState.caret === caret && topicCacheState.contentTag === contentTag &&
        now - topicCacheState.at < 1500) {
      baseList = topicCacheState.words;
    } else {
      const counts = new Map();
      const lastPos = new Map();
      const beforeSeq = [];

      if (windowText) {
        TOPIC_WORD_EXTRACT_RE.lastIndex = 0;
        let m;
        while ((m = TOPIC_WORD_EXTRACT_RE.exec(windowText)) !== null) {
          const w = m[0].toLowerCase();
          if (w.length < 4 || ignoredWordsSet.has(w) || TOPIC_STOP_WORDS.has(w)) continue;
          const absStart = winStart + m.index;
          const absEnd = absStart + w.length;
          // Исключаем незаконченное слово прямо под курсором в input
          if (target.kind === 'input' && caret >= absStart && caret <= absEnd) {
            continue;
          }
          counts.set(w, (counts.get(w) || 0) + 1);
          lastPos.set(w, m.index);
          if (absEnd <= caret) {
            beforeSeq.push(w);
          }
        }
      }

      const combined = [];
      const seen = new Set();
      // Сначала сохраняем последние ~20 значимых слов строго в порядке убывания близости к курсору
      for (let i = beforeSeq.length - 1; i >= 0 && combined.length < 20; i -= 1) {
        const w = beforeSeq[i];
        if (!seen.has(w)) {
          seen.add(w);
          combined.push(w);
        }
      }

      const scored = [];
      for (const [w, cnt] of counts.entries()) {
        if (seen.has(w)) continue;
        const dist = Math.abs((caret - winStart) - (lastPos.get(w) || 0));
        const recency = Math.max(0, 1 - dist / 2500);
        scored.push({ word: w, score: cnt * 2 + recency });
      }
      scored.sort((a, b) => b.score - a.score);

      for (let i = 0; i < scored.length && combined.length < 24; i += 1) {
        const w = scored[i].word;
        if (!seen.has(w)) {
          seen.add(w);
          combined.push(w);
        }
      }
      for (let i = 0; i < sessionTopicWords.length && combined.length < 32; i += 1) {
        const w = sessionTopicWords[i];
        if (!seen.has(w) && !ignoredWordsSet.has(w) && !TOPIC_STOP_WORDS.has(w)) {
          seen.add(w);
          combined.push(w);
        }
      }

      topicCacheState = target.kind === 'input'
        ? { el: target.el, len, caret, contextKey: ctxKey, contentTag, at: now, words: combined }
        : { el: null, len: -1, contextKey: '', at: 0, words: [] };
      baseList = combined;
    }

    if (!excludeLower) return baseList.slice();
    const out = [];
    for (let i = 0; i < baseList.length; i += 1) {
      if (baseList[i] !== excludeLower) {
        out.push(baseList[i]);
      }
    }
    return out;
  }

  function isSessionVocabSkippedElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el === hostEl || el.id === HOST_ID) return true;
    const tag = (el.tagName || '').toUpperCase();
    if (SESSION_VOCAB_SKIP_TAGS.has(tag)) return true;
    if (isHiddenContextElement(el) || isSensitiveField(el)) return true;
    if (typeof el.getAttribute === 'function') {
      const ce = el.getAttribute('contenteditable');
      if (ce !== null) return true; // do not read other editors or noneditable islands
    }
    return Boolean(el.isContentEditable);
  }

  // Bounded lazy DFS: only one child is pushed per iteration, so a page with
  // a huge child list cannot allocate an unbounded traversal stack. Count all
  // visited nodes and charge even whitespace against the character budget.
  function walkVisibleContextText(root, maxChars, maxNodes, perNodeCap, reverse, skipElement, visitText) {
    if (!root || isPrivateContextBranch(root)) return;
    let scannedChars = 0;
    let visitedNodes = 0;
    const stack = [{ node: root, entered: false, child: 0 }];
    while (stack.length && scannedChars < maxChars && visitedNodes < maxNodes) {
      const frame = stack[stack.length - 1];
      const node = frame.node;
      if (!frame.entered) {
        visitedNodes += 1;
        frame.entered = true;
        if (node.nodeType === 3) {
          const txt = node.data || '';
          const take = Math.min(txt.length, perNodeCap, maxChars - scannedChars);
          if (take) {
            scannedChars += take;
            const slice = reverse ? txt.slice(-take) : txt.slice(0, take);
            visitText(slice);
          }
          stack.pop();
          continue;
        }
        if (node.nodeType !== 1 || skipElement(node, node === root)) {
          stack.pop();
          continue;
        }
        frame.child = reverse ? (node.childNodes?.length || 0) - 1 : 0;
      }
      const children = node.childNodes;
      if (!children || frame.child < 0 || frame.child >= children.length) {
        stack.pop();
        continue;
      }
      const child = children[frame.child];
      frame.child += reverse ? -1 : 1;
      if (child) stack.push({ node: child, entered: false, child: 0 });
    }
  }

  function boundedVisibleEditableText(root, maxChars) {
    const pieces = [];
    walkVisibleContextText(root, maxChars, 400, maxChars, true, (el, isRoot) => {
      if (isRoot) return false;
      const tag = (el.tagName || '').toUpperCase();
      return SESSION_VOCAB_SKIP_TAGS.has(tag) || isHiddenContextElement(el) || isSensitiveField(el) ||
        String(el.getAttribute?.('contenteditable') || '').toLowerCase() === 'false';
    }, txt => pieces.push(txt));
    // Never concatenate tokens across a skipped branch or an element boundary.
    return pieces.reverse().join(' ').slice(-maxChars);
  }

  function addRawTextToSessionVocab(rawText, tempCounts, nowMs, skipCaretWordRange) {
    if (!rawText) return;
    const tokenRe = /[a-zA-Zа-яА-ЯёЁ0-9@._:/-]+/g;
    let m;
    while ((m = tokenRe.exec(rawText)) !== null) {
      const chunk = m[0];
      if (skipCaretWordRange && m.index <= skipCaretWordRange.caret && m.index + chunk.length >= skipCaretWordRange.caret) {
        continue;
      }
      if (chunk.length < 3 || chunk.length > 28) continue;
      if (/@|:\/\/|\.[a-z]{2,4}$/i.test(chunk)) continue;
      if (/\d/.test(chunk)) continue;
      const clean = chunk.replace(/^[^a-zA-Zа-яА-ЯёЁ]+|[^a-zA-Zа-яА-ЯёЁ]+$/g, '');
      if (clean.length < 3 || clean.length > 28) continue;
      if (!PURE_WORD_RE.test(clean)) continue;
      const lower = clean.toLowerCase();
      if (ignoredWordsSet.has(lower) || TOPIC_STOP_WORDS.has(lower)) continue;
      // Пропускаем все-заглавные короткие аббревиатуры кроме известных смешанных терминов (PostgreSQL, GitHub)
      const isAllUpper = clean.length >= 2 && clean === clean.toUpperCase() && clean !== lower;
      if (isAllUpper) continue;

      const norm = lower.indexOf('ё') !== -1 ? lower.replace(/ё/g, 'е') : lower;
      const hasInnerUpper = /[a-zа-яё][A-ZА-ЯЁ]/.test(clean);
      const isTitleCase = /^[A-ZА-ЯЁ][a-zа-яё]{2,}$/.test(clean);
      const prevChar = m.index > 0 ? rawText.slice(Math.max(0, m.index - 3), m.index) : '';
      const isAfterSentenceEnd = m.index === 0 || /[.!?…\r\n]\s*$/.test(prevChar);
      const isMidSentenceProper = hasInnerUpper || (isTitleCase && !isAfterSentenceEnd);

      const prev = tempCounts.get(norm);
      if (prev) {
        prev.count += 1;
        prev.lastSeenAt = nowMs;
        if (hasInnerUpper || (isMidSentenceProper && !prev.isProper)) {
          prev.word = clean;
          prev.isProper = true;
        }
      } else {
        tempCounts.set(norm, {
          word: isMidSentenceProper ? clean : lower,
          norm,
          count: 1,
          isProper: isMidSentenceProper,
          isCamel: hasInnerUpper,
          lastSeenAt: nowMs
        });
      }
    }
  }

  function scanPageSessionVocabulary(target) {
    if (!allowPageContext || settings.sessionVocabulary === false) {
      if (sessionVocabMap && sessionVocabMap.size > 0) sessionVocabMap.clear();
      return;
    }
    if (!ensureContextScope(target)) return;

    const now = performance.now();
    const fieldText = target.kind === 'input' ? (target.el.value || '') : boundedVisibleEditableText(target.el, 2000);
    const fieldLen = fieldText.length;
    // Page visibility can change synchronously (including CSSOM changes without
    // a DOM mutation event). Re-scan on use instead of serving stale 4s words.

    const tempCounts = new Map();
    const nowMs = Date.now();

    // 1. Видимый текст страницы (ограниченный бюджет <= 12 000 символов и <= 400 узлов)
    if (typeof document !== 'undefined' && document.body) {
      walkVisibleContextText(document.body, 12000, 400, 1500, false,
        el => isSessionVocabSkippedElement(el),
        slice => addRawTextToSessionVocab(slice, tempCounts, nowMs, null));
    }

    // 2. Текст текущего (нечувствительного) поля до/вокруг курсора
    if (fieldText) {
      const caret =
        target.kind === 'input' && typeof target.el.selectionStart === 'number'
          ? target.el.selectionStart
          : fieldText.length;
      const winStart = Math.max(0, caret - 2000);
      const winEnd = Math.min(fieldText.length, caret + 1000);
      const slice = fieldText.slice(winStart, winEnd);
      addRawTextToSessionVocab(slice, tempCounts, nowMs, { caret: caret - winStart });
    }

    // 3. Отбираем только значимые термины: имена собственные / CamelCase / повторяющиеся (>= 2) или длинные (>= 5)
    const ranked = [];
    for (const rec of tempCounts.values()) {
      if (!rec.isProper && !rec.isCamel && rec.count < 2) continue;
      if (rec.norm.length < 4 && !rec.isProper && !rec.isCamel) continue;
      const weight = rec.count * 2 + (rec.isCamel ? 8 : 0) + (rec.isProper ? 5 : 0);
      ranked.push({ rec, weight });
    }
    ranked.sort((a, b) => b.weight - a.weight);

    const nextMap = new Map();
    for (let i = 0; i < ranked.length && nextMap.size < 160; i += 1) {
      const r = ranked[i].rec;
      nextMap.set(r.norm, r);
    }
    sessionVocabMap = nextMap;
    sessionVocabScanState = { at: now, el: target.el, fieldLen };
  }

  function getRelevantSessionWords(target, queryToken, mode) {
    if (!allowPageContext || settings.sessionVocabulary === false) return [];
    if (!ensureContextScope(target)) return [];
    scanPageSessionVocabulary(target);
    if (!sessionVocabMap || sessionVocabMap.size === 0) return [];

    const out = [];
    const qLower = queryToken ? String(queryToken).trim().toLowerCase() : '';
    const qNorm = qLower.indexOf('ё') !== -1 ? qLower.replace(/ё/g, 'е') : qLower;

    if (mode === 'prefix' && qNorm) {
      const ch0 = qNorm[0];
      for (const rec of sessionVocabMap.values()) {
        if (rec.norm[0] === ch0 && rec.norm.startsWith(qNorm)) {
          out.push({ word: rec.word, count: rec.count, isProper: rec.isProper });
          if (out.length >= 16) break;
        }
      }
      return out;
    }

    if (mode === 'autocorrect' && qNorm) {
      const qLen = qNorm.length;
      for (const rec of sessionVocabMap.values()) {
        if (Math.abs(rec.norm.length - qLen) <= 1 && (rec.norm === qNorm || rec.norm[0] === qNorm[0])) {
          out.push({ word: rec.word, count: rec.count, isProper: rec.isProper });
          if (out.length >= 16) break;
        }
      }
      return out;
    }

    if (mode === 'next') {
      for (const rec of sessionVocabMap.values()) {
        out.push({ word: rec.word, count: rec.count, isProper: rec.isProper });
        if (out.length >= 8) break;
      }
      return out;
    }

    return out;
  }

