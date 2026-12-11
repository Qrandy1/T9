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

  function isSensitiveField(el) {
    if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return false;

    const attrType = (el.getAttribute('type') || '').trim().toLowerCase();
    const propType = (el.type || '').toLowerCase();
    if (attrType === 'password' || propType === 'password') {
      return true;
    }

    const inputMode = (el.getAttribute('inputmode') || '').trim().toLowerCase();
    if (inputMode === 'numeric' || inputMode === 'tel' || inputMode === 'decimal') {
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

    const nameAttr = el.getAttribute('name') || '';
    const idAttr = el.getAttribute('id') || '';
    if (SENSITIVE_NAME_ID_RE.test(nameAttr) || SENSITIVE_NAME_ID_RE.test(idAttr)) {
      return true;
    }

    return false;
  }

  function isEligibleInputEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    if (el.closest && el.closest('[data-t9-ignore="true"]')) return false;
    if (settings.disableInCodeEditors && isInsideCodeEditor(el)) return false;
    if (isSensitiveField(el)) return false;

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
    if (el.closest && el.closest('[data-t9-ignore="true"]')) return null;

    if (isEligibleInputEl(el)) {
      return { kind: 'input', el };
    }

    if (isContentEditableEl(el)) {
      if (settings.disableInContentEditable) return null;
      let root = el;
      while (root.parentElement && isContentEditableEl(root.parentElement)) {
        root = root.parentElement;
      }
      if (
        (settings.disableInCodeEditors && (isInsideCodeEditor(root) || isInsideCodeEditor(el))) ||
        isSensitiveField(root) ||
        isSensitiveField(el)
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

  function isTargetFocused(target) {
    if (!target || !target.el || !target.el.isConnected) return false;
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

  function extractPrevTwoWords(beforeCurrent) {
    if (!beforeCurrent) return { prevWord: null, prev2Word: null };
    const prevMatch = beforeCurrent.match(PREV_WORD_RE);
    if (!prevMatch) return { prevWord: null, prev2Word: null };

    const prevEnd = prevMatch.index + prevMatch[1].length;
    const rawPrevChunk = beforeCurrent.slice(0, prevEnd).match(/([^\s]+)$/);
    const parsedPrev = rawPrevChunk ? parseChunkToToken(rawPrevChunk[1], prevEnd) : null;
    if (!parsedPrev || !parsedPrev.prefix) {
      return { prevWord: null, prev2Word: null };
    }

    const prevWord = parsedPrev.prefix;
    let prev2Word = null;
    const beforePrev = beforeCurrent.slice(0, Math.max(0, parsedPrev.start));
    const prev2Match = beforePrev.match(PREV_WORD_RE);
    if (prev2Match) {
      const prev2End = prev2Match.index + prev2Match[1].length;
      const gap = beforePrev.slice(prev2End);
      if (!/[.!?;:,\n\r]/.test(gap)) {
        const rawPrev2Chunk = beforePrev.slice(0, prev2End).match(/([^\s]+)$/);
        const parsedPrev2 = rawPrev2Chunk ? parseChunkToToken(rawPrev2Chunk[1], prev2End) : null;
        if (parsedPrev2 && parsedPrev2.prefix) {
          prev2Word = parsedPrev2.prefix;
        }
      }
    }

    return { prevWord, prev2Word };
  }

  function recordSessionTopicWord(rawWord) {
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
    if (!target || !target.el || isSensitiveField(target.el)) return [];

    let fullText = '';
    let caret = 0;
    if (target.kind === 'input') {
      fullText = target.el.value || '';
      caret = typeof target.el.selectionStart === 'number' ? target.el.selectionStart : fullText.length;
    } else {
      fullText = target.el.textContent || '';
      caret = fullText.length;
    }

    const len = fullText.length;
    const ctxKey = contextKey !== undefined ? String(contextKey) : String(Math.floor(caret / 32));
    const now = performance.now();

    let baseList;
    if (
      topicCacheState.el === target.el &&
      topicCacheState.contextKey === ctxKey &&
      Math.abs(topicCacheState.len - len) < 40 &&
      now - topicCacheState.at < 1500
    ) {
      baseList = topicCacheState.words;
    } else {
      const winStart = Math.max(0, caret - 2500);
      const winEnd = Math.min(len, caret + 2500);
      const windowText = fullText.slice(winStart, winEnd);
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

      topicCacheState = { el: target.el, len, contextKey: ctxKey, at: now, words: combined };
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

