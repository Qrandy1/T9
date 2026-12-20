  function sendBackgroundMessage(payload, callback) {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
      callback(null);
      return;
    }

    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          callback(null);
          return;
        }
        callback(response || null);
      });
    } catch (_) {
      callback(null);
    }
  }

  function flushClientLatency() {
    if (latencyFlushTimer) {
      clearTimeout(latencyFlushTimer);
      latencyFlushTimer = null;
    }
    if (pendingLatencySamples.length === 0) {
      pendingLatencySumMs = 0;
      pendingLatencyCount = 0;
      return;
    }
    const entries = pendingLatencySamples.slice();
    pendingLatencySamples = [];
    pendingLatencySumMs = 0;
    pendingLatencyCount = 0;
    sendBackgroundMessage({ type: 'T9_REPORT_LATENCY', entries }, () => {});
  }

  function reportClientLatency(ms, msgType, stage = 'client') {
    if (!Number.isFinite(ms) || ms < 0 || ms > 60000) return;
    if (stage === 'client') {
      pendingLatencySumMs += ms;
      pendingLatencyCount += 1;
    }
    pendingLatencySamples.push({
      stage: stage === 'render' ? 'render' : 'client',
      ms,
      msgType: msgType || ''
    });
    if (pendingLatencySamples.length >= 8) {
      flushClientLatency();
      return;
    }
    if (!latencyFlushTimer) {
      latencyFlushTimer = setTimeout(() => {
        latencyFlushTimer = null;
        flushClientLatency();
      }, 1500);
    }
  }

  function reportRenderLatency(renderStartMs, msgType) {
    if (!Number.isFinite(renderStartMs)) return;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const dt = performance.now() - renderStartMs;
        if (Number.isFinite(dt) && dt >= 0 && dt < 60000) {
          reportClientLatency(dt, msgType, 'render');
        }
      });
    } else {
      const dt = performance.now() - renderStartMs;
      if (Number.isFinite(dt) && dt >= 0 && dt < 60000) {
        reportClientLatency(dt, msgType, 'render');
      }
    }
  }

  function markUsagePopupShown(target, wordInfo, mode) {
    if (!target || !target.el || !wordInfo || isSensitiveField(target.el)) return;
    const sig =
      mode === 'next'
        ? `${target.kind}:${wordInfo.start}:n:${wordInfo.prevWord || wordInfo.prevPunct || ''}`
        : `${target.kind}:${wordInfo.start}:p`;
    if (activeUsagePopup && activeUsagePopup.el === target.el && activeUsagePopup.sig === sig) {
      return;
    }
    if (activeUsagePopup && !activeUsagePopup.accepted && !activeUsagePopup.dismissed) {
      activeUsagePopup.dismissed = true;
      sendBackgroundMessage({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_dismissed' }, () => {});
    }
    activeUsagePopup = { sig, el: target.el, accepted: false, dismissed: false };
    sendBackgroundMessage({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_shown' }, () => {});
  }

  function markUsagePopupClosed() {
    if (!activeUsagePopup) return;
    const cur = activeUsagePopup;
    activeUsagePopup = null;
    if (!cur.accepted && !cur.dismissed) {
      cur.dismissed = true;
      sendBackgroundMessage({ type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_dismissed' }, () => {});
    }
  }

  function flushTypingStats(finalizeActive = false) {
    if (typingStatsFlushTimer) {
      clearTimeout(typingStatsFlushTimer);
      typingStatsFlushTimer = null;
    }
    if (finalizeActive && typingBurstChars >= 5) {
      const durationMs = typingBurstLastMs - typingBurstStartMs;
      if (durationMs >= 500 && durationMs <= 120000) {
        pendingSpeedBursts.push({
          chars: typingBurstChars,
          durationMs,
          at: typingBurstLastMs || Date.now()
        });
      }
      typingBurstChars = 0;
      typingBurstStartMs = 0;
      typingBurstLastMs = 0;
    }
    if (pendingSpeedBursts.length === 0) return;
    const bursts = pendingSpeedBursts.slice(0, 16);
    pendingSpeedBursts = pendingSpeedBursts.slice(16);
    sendBackgroundMessage({ type: 'T9_REPORT_TYPING_STATS', speedBursts: bursts }, () => {});
  }

  function recordTypingBurstActivity(target, event) {
    if (!target || !target.el || isSensitiveField(target.el)) return;
    const inputType = (event && event.inputType) || '';
    if (inputType && inputType.startsWith('delete')) return;
    const addedLen =
      event && typeof event.data === 'string' && event.data.length > 0 && event.data.length <= 4
        ? event.data.length
        : 1;
    const now = Date.now();
    if (typingBurstStartMs > 0 && now - typingBurstLastMs > 2500) {
      const durationMs = typingBurstLastMs - typingBurstStartMs;
      if (typingBurstChars >= 5 && durationMs >= 500 && durationMs <= 120000) {
        pendingSpeedBursts.push({ chars: typingBurstChars, durationMs, at: typingBurstLastMs });
      }
      typingBurstChars = 0;
      typingBurstStartMs = 0;
    }
    if (typingBurstStartMs === 0) {
      typingBurstStartMs = now;
    }
    typingBurstChars += addedLen;
    typingBurstLastMs = now;

    if (pendingSpeedBursts.length >= 4) {
      flushTypingStats(false);
      return;
    }
    if (!typingStatsFlushTimer) {
      typingStatsFlushTimer = setTimeout(() => {
        typingStatsFlushTimer = null;
        flushTypingStats(true);
      }, 2800);
    }
  }

  function getCursorContextSnapshot(target) {
    if (!target || !target.el) return null;
    if (target.kind === 'input') {
      const el = target.el;
      if (el.selectionStart !== el.selectionEnd) return null;
      const pos = typeof el.selectionStart === 'number' ? el.selectionStart : 0;
      const val = el.value || '';
      return `in:${pos}:${val.slice(Math.max(0, pos - 64), pos)}`;
    }
    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
    const caretRange = sel.getRangeAt(0);
    if (!target.el.contains(caretRange.startContainer)) return null;
    const segments = collectBackwardSegments(target.el, caretRange, 64);
    return `ce:${segments.map((s) => s.text).join('')}`;
  }

  // Store primitive endpoints, never a live Range that follows DOM mutations.
  function captureEditContext(target) {
    const el = target.el;
    if (target.kind === 'input') {
      const {value, selectionStart, selectionEnd} = el;
      return () => isTargetFocused(target) && el.value === value &&
        el.selectionStart === selectionStart && el.selectionEnd === selectionEnd;
    }
    const sel = getSelectionForNode(el);
    if (!sel || !sel.rangeCount) return () => false;
    const {startContainer, startOffset, endContainer, endOffset} = sel.getRangeAt(0);
    const text = el.textContent;
    return () => {
      const current = getSelectionForNode(el);
      if (!isTargetFocused(target) || !current || !current.rangeCount || el.textContent !== text) return false;
      const range = current.getRangeAt(0);
      return range.startContainer === startContainer && range.startOffset === startOffset &&
        range.endContainer === endContainer && range.endOffset === endOffset;
    };
  }

  let suggestionContext = null;
  function canAcceptSuggestion(target) {
    return target && activeTarget && activeTarget.el === target.el && !previewOnly(target.el) &&
      suggestionContext && suggestionContext();
  }

  function updateForTarget(target, { ignoreDismissed = false } = {}) {
    if (popupDelayTimer) {
      clearTimeout(popupDelayTimer);
      popupDelayTimer = null;
    }
    if (!isExtensionActiveOnSite(target && target.el)) {
      debugLog('Пропуск updateForTarget: расширение неактивно на сайте/поле');
      resetRuntimeState();
      return;
    }

    if (suggestionContext && (!suggestionContext() || !activeTarget || activeTarget.el !== target.el)) {
      hidePopup(true);
    }
    const reqId = ++latestRequestId;
    const wantSuggestions = settings.showSuggestions;
    const wantTypos = settings.autocorrectTypos;
    const wantLayout = settings.autocorrectLayout;
    const wantYo = settings.yoMode === 'force';
    const wantEmoji = settings.emojiSuggestions;
    const limit = Math.min(Math.max(Number(settings.maxSuggestions) || 5, 3), MAX_LIMIT);

    if (!wantSuggestions && !wantTypos && !wantLayout && !wantYo && !wantEmoji) {
      debugLog('Скрытие плашки: все функции подсказок и автозамены отключены');
      hidePopup();
      return;
    }

    const wordInfo = getTokenBeforeCursor(target);
    if (!wordInfo) {
      latestRequestId += 1;
      dismissedSignature = null;
      hidePopup();
      return;
    }

    const matchesField = captureEditContext(target);
    const signature = getFieldSignature(target, wordInfo);
    const span = wordInfo.wordRange;
    const startNode = span && span.startContainer;
    const endNode = span && span.endContainer;
    const startOffset = span && span.startOffset;
    const endOffset = span && span.endOffset;
    suggestionContext = () => {
      if (reqId !== latestRequestId || !matchesField()) return false;
      const current = getTokenBeforeCursor(target);
      if (span && (!current || !current.wordRange || current.wordRange.startContainer !== startNode ||
          current.wordRange.endContainer !== endNode || current.wordRange.startOffset !== startOffset ||
          current.wordRange.endOffset !== endOffset)) return false;
      return current && current.mode === wordInfo.mode && current.start === wordInfo.start &&
        current.end === wordInfo.end && getFieldSignature(target, current) === signature;
    };

    if (wordInfo.prefix && ignoredWordsSet.has(wordInfo.prefix.toLowerCase())) {
      debugLog('Слово в словаре исключений (игнор-лист):', wordInfo.prefix);
      latestRequestId += 1;
      currentAutocorrect = null;
      currentAutocorrectReason = null;
      hidePopup();
      return;
    }

    // Встроенный калькулятор и конвертер величин ("=2450*1.2", "=120 км в мили").
    if (wordInfo.mode === 'calc' && wordInfo.calcResult) {
      if (!wantSuggestions) {
        hidePopup();
        return;
      }
      const expectedSignature = getFieldSignature(target, wordInfo);
      if (!ignoreDismissed && dismissedSignature === expectedSignature) {
        return;
      }
      if (ignoreDismissed) {
        dismissedSignature = null;
      }
      const resList = [wordInfo.calcResult.valueText];
      if (wordInfo.calcResult.withExprText && wordInfo.calcResult.withExprText !== wordInfo.calcResult.valueText) {
        resList.push(wordInfo.calcResult.withExprText);
      }
      activeTarget = target;
      currentMode = 'calc';
      currentEmoji = null;
      currentAutocorrect = null;
      currentAutocorrectReason = null;
      currentTranslitWord = null;
      currentMidWordFix = null;
      currentIsMidWord = false;
      suggestions = resList.slice(0, limit);
      suggestionSources = [];
      selectedIndex = 0;
      isOpen = true;

      renderSuggestions(
        wordInfo.prefix,
        wordInfo.calcResult.kind === 'convert' ? 'конвертер' : 'калькулятор'
      );
      positionPopup(target, wordInfo.wordRange || null);
      return;
    }

    // Режим подсказки следующего слова по биграммам сразу после пробела или запятой+пробела.
    if (wordInfo.mode === 'next') {
      if (!wantSuggestions || !settings.bigramSuggestions || (!wordInfo.prevWord && wordInfo.prevPunct !== ',')) {
        hidePopup();
        return;
      }

      const expectedSignature = getFieldSignature(target, wordInfo);
      if (!ignoreDismissed && dismissedSignature === expectedSignature) {
        return;
      }
      if (ignoreDismissed) {
        dismissedSignature = null;
      }

      const dispatchNextQuery = () => {
        const expectedCursorSnap = getCursorContextSnapshot(target);
        const queryStartedAt = performance.now();
        const topicWords = collectTopicWords(
          target,
          null,
          `${wordInfo.prev2Word || ''}\t${wordInfo.prevWord || ''}\t${wordInfo.prevPunct || ''}`
        );
        const sessionWords = getRelevantSessionWords(target, '', 'next');

        sendBackgroundMessage(
          {
            type: 'T9_NEXT_WORD',
            prevWord: wordInfo.prevWord || '',
            prev2Word: wordInfo.prev2Word || '',
            prev3Word: wordInfo.prev3Word || '',
            prev4Word: wordInfo.prev4Word || '',
            leftContext: wordInfo.leftContext || [],
            prevPunct: wordInfo.prevPunct || '',
            prevClauseWord: wordInfo.prevClauseWord || '',
            isBOS: Boolean(wordInfo.isBOS),
            sessionWords,
            topicWords,
            semanticRerank: settings.semanticRerank,
            neuralRerank: settings.neuralRerank,
            siteHost: getCurrentSiteKey(),
            siteStyleAdaptation: settings.siteStyleAdaptation,
            ghostCompose: Boolean(settings.ghostCompose && settings.popupLayout === 'ghost'),
            limit
          },
          (response) => {
            if (reqId !== latestRequestId || !suggestionContext || !suggestionContext()) return;
            if (!isExtensionActiveOnSite(target.el) || !settings.showSuggestions || !settings.bigramSuggestions) {
              hidePopup();
              return;
            }
            if (!isTargetFocused(target)) return;
            if (dismissedSignature === expectedSignature) return;
            if (expectedCursorSnap && getCursorContextSnapshot(target) !== expectedCursorSnap) return;

            const currentWordInfo = getTokenBeforeCursor(target);
            if (
              !currentWordInfo ||
              currentWordInfo.mode !== 'next' ||
              getFieldSignature(target, currentWordInfo) !== expectedSignature
            ) {
              return;
            }

            if (!response || !response.ok || !Array.isArray(response.suggestions) || response.suggestions.length === 0) {
              hidePopup();
              return;
            }

            const roundTripMs = performance.now() - queryStartedAt;
            const renderStartMs = performance.now();
            reportClientLatency(roundTripMs, 'T9_NEXT_WORD', 'client');
            const searchMs = typeof response.tookMs === 'number' ? response.tookMs : roundTripMs;

            activeTarget = target;
            currentMode = 'next';
            currentEmoji = null;
            currentAutocorrect = null;
            currentAutocorrectReason = null;
            currentTranslitWord = null;
            suggestions = response.suggestions.slice(0, limit);
            if (
              settings.popupLayout === 'ghost' &&
              settings.ghostCompose &&
              response.composePhrase &&
              suggestions.length > 0 &&
              String(suggestions[0]).indexOf(' ') === -1
            ) {
              suggestions[0] = String(response.composePhrase);
            }
            suggestionSources = Array.isArray(response.suggestionSources)
              ? response.suggestionSources.slice(0, limit)
              : [];
            selectedIndex = 0;
            isOpen = true;

            markUsagePopupShown(target, currentWordInfo, 'next');
            renderSuggestions('', `${searchMs.toFixed(2)} мс`);
            positionPopup(target, currentWordInfo.wordRange || null);
            reportRenderLatency(renderStartMs, 'T9_NEXT_WORD');
          }
        );
      };

      const delayMs = !isOpen && settings.popupDelayMs > 0 ? settings.popupDelayMs : 0;
      if (delayMs > 0) {
        popupDelayTimer = setTimeout(() => {
          popupDelayTimer = null;
          if (isTargetFocused(target)) dispatchNextQuery();
        }, delayMs);
      } else {
        dispatchNextQuery();
      }
      return;
    }

    // Режим сниппета (триггер без словарных совпадений, например ";mail").
    if (wordInfo.mode === 'snippet' && wordInfo.snippet) {
      if (!wantSuggestions) {
        hidePopup();
        return;
      }
      const formatted = formatSnippetExpansion(
        wordInfo.snippet.expansion,
        wordInfo.prefix,
        wordInfo.snippet.caseSensitive
      );
      activeTarget = target;
      currentMode = 'prefix';
      currentEmoji = null;
      currentTranslitWord = null;
      currentAutocorrect = {
        signature: getFieldSignature(target, wordInfo),
        word: formatted,
        reason: 'snippet'
      };
      currentAutocorrectReason = 'snippet';
      suggestions = [formatted];
      selectedIndex = 0;
      isOpen = true;

      renderSuggestions(wordInfo.prefix, 'сниппет');
      positionPopup(target, wordInfo.wordRange || null);
      return;
    }

    const expectedSignature = getFieldSignature(target, wordInfo);
    if (!ignoreDismissed && dismissedSignature === expectedSignature) {
      debugLog('Плашка скрыта пользователем (Esc) для токена:', wordInfo.prefix);
      return;
    }
    if (ignoreDismissed) {
      dismissedSignature = null;
    }

    const allowAutocorrect =
      wordInfo.canAutocorrect &&
      !wordInfo.isMidWord &&
      (wantTypos || wantLayout || wantYo) &&
      undoneSignature !== expectedSignature;

    const matchedEmoji = !wordInfo.isMidWord ? getEmojiForWord(wordInfo.prefix) : null;
    if (!wantSuggestions && !allowAutocorrect && !matchedEmoji) {
      currentAutocorrect = null;
      currentAutocorrectReason = null;
      hidePopup();
      return;
    }

    const executeQuery = () => {
      const expectedCursorSnap = getCursorContextSnapshot(target);
      const queryStartedAt = performance.now();
      const topicWords = collectTopicWords(
        target,
        wordInfo.prefix.toLowerCase(),
        `${wordInfo.prev2Word || ''}\t${wordInfo.prevWord || ''}\t${wordInfo.prevPunct || ''}`
      );
      const sessionWords = getRelevantSessionWords(
        target,
        wordInfo.prefix,
        wantSuggestions ? 'prefix' : 'autocorrect'
      );

      const messagePayload = wantSuggestions
        ? {
            type: 'T9_QUERY',
            prefix: wordInfo.prefix,
            fullWord: wordInfo.isMidWord ? wordInfo.fullWord : '',
            prevWord: wordInfo.prevWord || '',
            prev2Word: wordInfo.prev2Word || '',
            prev3Word: wordInfo.prev3Word || '',
            prev4Word: wordInfo.prev4Word || '',
            leftContext: wordInfo.leftContext || [],
            prevPunct: wordInfo.prevPunct || '',
            prevClauseWord: wordInfo.prevClauseWord || '',
            isBOS: Boolean(wordInfo.isBOS),
            sessionWords,
            topicWords,
            limit,
            allowAutocorrect,
            allowTypos: wantTypos,
            allowLayout: wantLayout,
            autoYo: wantYo,
            yoMode: settings.yoMode,
            minAutocorrectLength: settings.minAutocorrectLength,
            aggressiveness: settings.autocorrectAggressiveness,
            keyboardProximity: settings.keyboardProximity,
            hyphenSupport: settings.hyphenSupport,
            ignoreUppercase: settings.ignoreUppercase,
            protectSlang: settings.protectSlang,
            translitSuggestions: settings.translitSuggestions,
            semanticRerank: settings.semanticRerank,
            neuralRerank: settings.neuralRerank,
            siteHost: getCurrentSiteKey(),
            siteStyleAdaptation: settings.siteStyleAdaptation,
            ghostCompose: Boolean(settings.ghostCompose && settings.popupLayout === 'ghost'),
            priorityLanguage: settings.priorityLanguage,
            layoutDirection: settings.layoutDirection
          }
        : {
            type: 'T9_AUTOCORRECT',
            word: wordInfo.prefix,
            prevWord: wordInfo.prevWord || '',
            prev2Word: wordInfo.prev2Word || '',
            prev3Word: wordInfo.prev3Word || '',
            prev4Word: wordInfo.prev4Word || '',
            leftContext: wordInfo.leftContext || [],
            prevPunct: wordInfo.prevPunct || '',
            prevClauseWord: wordInfo.prevClauseWord || '',
            isBOS: Boolean(wordInfo.isBOS),
            sessionWords,
            topicWords,
            allowTypos: wantTypos,
            allowLayout: wantLayout,
            autoYo: wantYo,
            yoMode: settings.yoMode,
            minAutocorrectLength: settings.minAutocorrectLength,
            aggressiveness: settings.autocorrectAggressiveness,
            keyboardProximity: settings.keyboardProximity,
            hyphenSupport: settings.hyphenSupport,
            ignoreUppercase: settings.ignoreUppercase,
            protectSlang: settings.protectSlang,
            priorityLanguage: settings.priorityLanguage,
            layoutDirection: settings.layoutDirection
          };

      sendBackgroundMessage(messagePayload, (response) => {
        if (reqId !== latestRequestId || !suggestionContext || !suggestionContext()) return;
        if (!isExtensionActiveOnSite(target.el)) {
          resetRuntimeState();
          return;
        }
        if (!isTargetFocused(target)) return;
        if (dismissedSignature === expectedSignature) return;
        if (expectedCursorSnap && getCursorContextSnapshot(target) !== expectedCursorSnap) return;

        const currentWordInfo = getTokenBeforeCursor(target);
        if (
          !currentWordInfo ||
          currentWordInfo.mode !== 'prefix' ||
          getFieldSignature(target, currentWordInfo) !== expectedSignature
        ) {
          return;
        }

        if (!response || !response.ok) {
          if (response && response.blocked) {
            if (isSubframeWindow()) {
              topSitePolicy.resolved = true;
              topSitePolicy.allowed = false;
            }
            resetRuntimeState();
          } else {
            hidePopup();
          }
          return;
        }

        const autocorrectWord = response.autocorrect
          ? applyCase(response.autocorrect, currentWordInfo.prefix)
          : null;

        currentAutocorrect =
          allowAutocorrect &&
          autocorrectWord &&
          autocorrectWord !== currentWordInfo.prefix &&
          !ignoredWordsSet.has(autocorrectWord.toLowerCase())
            ? {
                signature: expectedSignature,
                word: autocorrectWord,
                reason: response.autocorrectReason || 'typo'
              }
            : null;
        currentAutocorrectReason = currentAutocorrect ? currentAutocorrect.reason : null;

        const liveEmoji = !currentWordInfo.isMidWord ? getEmojiForWord(currentWordInfo.prefix) : null;

        if (!settings.showSuggestions && !liveEmoji) {
          currentMidWordFix = null;
          isOpen = false;
          if (popupEl) popupEl.classList.remove('is-open');
          return;
        }

        const rawSugList = Array.isArray(response.suggestions) ? response.suggestions : [];
        const rawSrcList = Array.isArray(response.suggestionSources) ? response.suggestionSources : [];
        const sourceByLower = new Map();
        for (let si = 0; si < rawSugList.length; si += 1) {
          if (rawSrcList[si]) {
            sourceByLower.set(String(rawSugList[si]).toLowerCase(), rawSrcList[si]);
          }
        }

        let nextSuggestions =
          settings.showSuggestions && Array.isArray(response.suggestions)
            ? response.suggestions
                .filter((w) => !ignoredWordsSet.has(String(w).toLowerCase()))
                .map((word) => applyCase(word, currentWordInfo.prefix))
            : [];

        currentIsMidWord = Boolean(currentWordInfo.isMidWord);
        let nextMidWordFix = null;
        if (currentWordInfo.isMidWord && currentWordInfo.fullWord) {
          const fullLower = currentWordInfo.fullWord.toLowerCase();
          nextSuggestions = nextSuggestions.filter((w) => w.toLowerCase() !== fullLower);
          if (response.fullWordFix && settings.showSuggestions) {
            const midFix = applyCase(response.fullWordFix, currentWordInfo.fullWord);
            if (
              midFix &&
              midFix.toLowerCase() !== fullLower &&
              !ignoredWordsSet.has(midFix.toLowerCase())
            ) {
              nextSuggestions = [
                midFix,
                ...nextSuggestions.filter((w) => w.toLowerCase() !== midFix.toLowerCase())
              ];
              nextMidWordFix = {
                word: midFix,
                reason: response.fullWordFixReason || 'typo'
              };
            }
          }
        }
        currentMidWordFix = nextMidWordFix;

        nextSuggestions = nextSuggestions.slice(0, limit);

        if (
          settings.popupLayout === 'ghost' &&
          settings.ghostCompose &&
          response.composePhrase &&
          !currentAutocorrect &&
          !currentMidWordFix &&
          !currentIsMidWord &&
          nextSuggestions.length > 0 &&
          String(nextSuggestions[0]).indexOf(' ') === -1
        ) {
          const composed = applyCase(String(response.composePhrase), currentWordInfo.prefix);
          if (composed.toLowerCase().startsWith(currentWordInfo.prefix.toLowerCase())) {
            nextSuggestions[0] = composed;
          }
        }

        if (nextSuggestions.length === 0 && !liveEmoji) {
          hidePopup();
          return;
        }

        const nextSources = nextSuggestions.map((w) => {
          return sourceByLower.get(String(w).toLowerCase()) || '';
        });

        const roundTripMs = performance.now() - queryStartedAt;
        const renderStartMs = performance.now();
        reportClientLatency(roundTripMs, 'T9_QUERY', 'client');
        const searchMs = typeof response.tookMs === 'number' ? response.tookMs : roundTripMs;
        const timingText = `${searchMs.toFixed(2)} мс`;

        activeTarget = target;
        currentMode = 'prefix';
        currentEmoji = liveEmoji;
        currentTranslitWord =
          settings.translitSuggestions && response.translitWord
            ? applyCase(response.translitWord, currentWordInfo.prefix)
            : null;
        suggestions = nextSuggestions;
        suggestionSources = nextSources;
        selectedIndex = 0;
        isOpen = true;

        if (nextSuggestions.length > 0) {
          markUsagePopupShown(target, currentWordInfo, 'prefix');
        }
        renderSuggestions(currentWordInfo.prefix, timingText);
        positionPopup(target, currentWordInfo.wordRange || null);
        reportRenderLatency(renderStartMs, 'T9_QUERY');
      });
    };

    const delayMs = !isOpen && settings.popupDelayMs > 0 ? settings.popupDelayMs : 0;
    if (delayMs > 0) {
      debugLog(`Отложенный показ (${delayMs} мс) для:`, wordInfo.prefix);
      popupDelayTimer = setTimeout(() => {
        popupDelayTimer = null;
        if (isTargetFocused(target)) executeQuery();
      }, delayMs);
    } else {
      executeQuery();
    }
  }

  function applyEmojiSuggestion() {
    if (!canAcceptSuggestion(activeTarget) || !currentEmoji) {
      hidePopup();
      return;
    }

    const emojiText = ` ${currentEmoji}`;
    const wordInfo = getTokenBeforeCursor(activeTarget);
    if (!wordInfo || wordInfo.mode !== 'prefix') {
      hidePopup();
      return;
    }

    latestRequestId += 1;
    lastAutocorrect = null;

    if (activeTarget.kind === 'input') {
      activeTarget.el.focus({ preventScroll: true });
      if (!replaceInputFieldText(activeTarget.el, emojiText, wordInfo.end, wordInfo.end)) return false;
    } else {
      const endRange = wordInfo.wordRange.cloneRange();
      endRange.collapse(false);
      if (!replaceContentEditableText(activeTarget.el, endRange, emojiText)) return false;
    }

    dismissedSignature = null;
    hidePopup();
  }

  function isLayoutDirAllowedClient(fromId, toId) {
    const dir = settings.layoutDirection || 'both';
    if (dir === 'en_to_ru') return fromId === 'en' && toId === 'ru';
    if (dir === 'ru_to_en') return fromId === 'ru' && toId === 'en';
    return true;
  }

  function toggleLayoutString(text) {
    if (REGISTRY) {
      const activeLangs = REGISTRY.getActiveLanguages(settings.enabledLanguages);
      const activeSet = new Set(activeLangs.map((l) => l.id));
      const switchableLangs = REGISTRY.languages.filter(
        (lang) =>
          lang.layoutFullMap &&
          lang.layoutSwitchTarget &&
          activeSet.has(lang.layoutSwitchTarget) &&
          isLayoutDirAllowedClient(lang.id, lang.layoutSwitchTarget)
      );
      if (switchableLangs.length > 0) {
        let dominantLang = switchableLangs[0];
        let bestCount = -1;
        for (let l = 0; l < switchableLangs.length; l += 1) {
          const matches = text.match(switchableLangs[l].singleLangLayoutTokensRe);
          const cnt = matches ? matches.length : 0;
          if (cnt > bestCount) {
            bestCount = cnt;
            dominantLang = switchableLangs[l];
          }
        }
        const map = dominantLang.layoutFullMap;
        let result = '';
        for (let i = 0; i < text.length; i += 1) {
          const ch = text[i];
          result += map[ch] || ch;
        }
        return result;
      }
      return text;
    }

    let ruCount = 0;
    let enCount = 0;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (/[а-яА-ЯёЁ]/.test(ch)) {
        ruCount += 1;
      } else if (/[a-zA-Z]/.test(ch)) {
        enCount += 1;
      }
    }
    const map = ruCount > enCount ? FALLBACK_RU_TO_EN : FALLBACK_EN_TO_RU;
    let result = '';
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      result += map[ch] || ch;
    }
    return result;
  }

  function convertLayoutByHotkey(target) {
    latestRequestId += 1;
    lastAutocorrect = null;
    lastAcceptedSuggestion = null;
    hidePopup();

    if (target.kind === 'input') {
      const el = target.el;
      const start = typeof el.selectionStart === 'number' ? el.selectionStart : 0;
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : 0;
      const value = el.value || '';

      if (start !== end) {
        const selected = value.slice(start, end);
        const converted = toggleLayoutString(selected);
        if (!replaceInputFieldText(el, converted, start, end)) return false;
        if (typeof el.setSelectionRange === 'function') {
          try {
            el.setSelectionRange(start, start + converted.length);
          } catch (_) {}
        }
        if (converted !== selected && settings.showAutocorrectToast) {
          showStatusToast('Раскладка переключена', 1200);
        }
        return;
      }

      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const lineBeforeCaret = value.slice(lineStart, start);
      const trailingSpacesMatch = lineBeforeCaret.match(/[ \t]+$/);
      const trailingLen = trailingSpacesMatch ? trailingSpacesMatch[0].length : 0;
      const trimmedLine = lineBeforeCaret.slice(0, lineBeforeCaret.length - trailingLen);
      if (!trimmedLine) return;

      sendBackgroundMessage(
        { type: 'T9_FIND_LAYOUT_SPAN', lineText: trimmedLine, layoutDirection: settings.layoutDirection },
        (res) => {
          if (!res || !res.ok || res.startIdx < 0) return;
          if (!isTargetFocused(target)) return;
          if ((el.value || '') !== value || el.selectionStart !== start || el.selectionEnd !== end) return;

          const spanStart = lineStart + res.startIdx;
          const spanEnd = start - trailingLen;
          if (spanEnd <= spanStart) return;

          const rawSpan = value.slice(spanStart, spanEnd);
          const converted = toggleLayoutString(rawSpan);
          if (!replaceInputFieldText(el, converted, spanStart, spanEnd)) return false;
          if (typeof el.setSelectionRange === 'function') {
            try {
              el.setSelectionRange(spanStart + converted.length + trailingLen, spanStart + converted.length + trailingLen);
            } catch (_) {}
          }
          if (converted !== rawSpan && settings.showAutocorrectToast) {
            showStatusToast('Раскладка переключена', 1200);
          }
        }
      );
      return;
    }

    // Contenteditable: выделенный фрагмент или фрагмент в текущем блоке.
    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!target.el.contains(range.startContainer)) return;

    if (!sel.isCollapsed) {
      const selected = range.toString();
      if (!selected) return;
      const converted = toggleLayoutString(selected);
      if (!replaceContentEditableText(target.el, range, converted)) return false;
      if (converted !== selected && settings.showAutocorrectToast) {
        showStatusToast('Раскладка переключена', 1200);
      }
      return;
    }

    const segments = collectBackwardSegments(target.el, range, 256, 32);
    if (segments.length === 0) return;
    const fullText = segments.map((s) => s.text).join('').replace(/\u00A0/g, ' ');
    const trailingMatch = fullText.match(/[ \t]+$/);
    const trailingLen = trailingMatch ? trailingMatch[0].length : 0;
    const trimmed = fullText.slice(0, fullText.length - trailingLen);
    if (!trimmed) return;

    const stillCurrent = captureEditContext(target);
    sendBackgroundMessage(
      { type: 'T9_FIND_LAYOUT_SPAN', lineText: trimmed, layoutDirection: settings.layoutDirection },
      (res) => {
        if (!res || !res.ok || res.startIdx < 0) return;
        if (!stillCurrent()) return;
        const charCount = fullText.length - res.startIdx;
        const replaceRange = buildRangeForSuffix(segments, range, charCount);
        if (!replaceRange) return;
        const rawText = replaceRange.toString().replace(/\u00A0/g, ' ');
        const body = rawText.slice(0, rawText.length - trailingLen);
        const tail = rawText.slice(rawText.length - trailingLen);
        const convertedBody = toggleLayoutString(body);
        if (!replaceContentEditableText(target.el, replaceRange, convertedBody + tail)) return false;
        if (convertedBody !== body && settings.showAutocorrectToast) {
          showStatusToast('Раскладка переключена', 1200);
        }
      }
    );
  }

  function tryDoubleSpaceToDot(target) {
    if (!settings.doubleSpaceDot) return false;

    if (target.kind === 'input') {
      const el = target.el;
      if (typeof el.selectionStart !== 'number' || el.selectionStart !== el.selectionEnd) {
        return false;
      }
      const caret = el.selectionStart;
      const before = (el.value || '').slice(0, caret);
      if (!/[^\s.,!?;:…\-—–] $/.test(before)) {
        return false;
      }
      if (!replaceInputFieldText(el, '. ', caret - 1, caret)) return false;
      return true;
    }

    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    const caretRange = sel.getRangeAt(0);
    if (!target.el.contains(caretRange.startContainer)) return false;

    const segments = collectBackwardSegments(target.el, caretRange, 8);
    if (segments.length === 0) return false;
    const rawText = segments.map((s) => s.text).join('').replace(/\u00A0/g, ' ');
    if (!/[^\s.,!?;:…\-—–] $/.test(rawText)) {
      return false;
    }

    const spaceRange = buildRangeForSuffix(segments, caretRange, 1);
    if (!spaceRange) return false;
    if (!replaceContentEditableText(target.el, spaceRange, '. ')) return false;
    return true;
  }

  function shouldAutoCapitalize(target) {
    if (!settings.autoCapitalize) return false;

    if (target.kind === 'input') {
      const el = target.el;
      if (typeof el.selectionStart !== 'number' || el.selectionStart !== el.selectionEnd) {
        return false;
      }
      const caret = el.selectionStart;
      const val = el.value || '';
      const before = val.slice(0, caret);
      const after = val.slice(caret);
      if (WORD_CHAR_RE.test(after)) return false;
      if (before.trim() === '' && val.trim() === '') return true;
      return /[.!?][ \t\r\n]+$/.test(before);
    }

    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    const caretRange = sel.getRangeAt(0);
    if (!target.el.contains(caretRange.startContainer)) return false;

    const nextChar = getCharAfterCaret(target.el, caretRange);
    if (nextChar && WORD_CHAR_RE.test(nextChar)) return false;

    const segments = collectBackwardSegments(target.el, caretRange, 24);
    const cleanText = segments
      .map((s) => s.text)
      .join('')
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ');
    if (/[.!?][ \t\r\n]+$/.test(cleanText)) {
      return true;
    }
    const wholeClean = (target.el.textContent || '').replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '');
    return cleanText.trim() === '' && wholeClean.trim() === '';
  }

  function applySuggestion(index, options = {}) {
    if (!canAcceptSuggestion(activeTarget) || index < 0 || index >= suggestions.length) {
      hidePopup();
      return false;
    }

    const acceptedTarget = activeTarget;
    const rawCandidate = suggestions[index];
    const acceptedRank = index + 1;
    const acceptedSource = suggestionSources[index] || '';
    const wordInfo = getTokenBeforeCursor(acceptedTarget);
    if (!wordInfo) {
      hidePopup();
      return false;
    }
    const isCalc = wordInfo.mode === 'calc' || currentMode === 'calc';
    if (wordInfo.mode === 'snippet') {
      return applyAutocorrectNow(acceptedTarget, wordInfo, rawCandidate, settings.insertSpaceAfterAccept ? ' ' : '', true);
    }
    const firstWordOnly = Boolean(options && options.firstWordOnly) && !isCalc;
    const firstSpaceIdx = firstWordOnly ? String(rawCandidate || '').indexOf(' ') : -1;
    const word = firstSpaceIdx > 0 ? String(rawCandidate).slice(0, firstSpaceIdx) : rawCandidate;
    const isMidWord = Boolean(wordInfo.isMidWord);
    const originalPrefix = wordInfo.prefix || '';
    const canBackspaceUndo =
      wordInfo.mode === 'prefix' &&
      !isCalc &&
      !isMidWord &&
      Boolean(originalPrefix) &&
      word.length > originalPrefix.length;
    const isSensitive = isSensitiveField(acceptedTarget.el);

    let appendSpace = '';
    if (!isCalc && !isMidWord && (settings.insertSpaceAfterAccept || firstWordOnly)) {
      if (acceptedTarget.kind === 'input') {
        const nextChar = (acceptedTarget.el.value || '').slice(wordInfo.end, wordInfo.end + 1);
        if (!nextChar || !/^\s/.test(nextChar)) {
          appendSpace = ' ';
        }
      } else if (wordInfo.wordRange) {
        const endProbe = wordInfo.wordRange.cloneRange();
        endProbe.collapse(false);
        const nextChar = getCharAfterCaret(acceptedTarget.el, endProbe);
        if (!nextChar || !/^\s/.test(nextChar)) {
          appendSpace = ' ';
        }
      }
    }

    const insertText = word + appendSpace;
    debugLog(isCalc ? 'Принят расчёт:' : 'Принята подсказка:', word, appendSpace ? '(+пробел)' : '');

    if (!canAcceptSuggestion(acceptedTarget)) return false;
    const applied = acceptedTarget.kind === 'input'
      ? replaceInputFieldText(acceptedTarget.el, insertText, wordInfo.start, wordInfo.end)
      : replaceContentEditableText(acceptedTarget.el, wordInfo.wordRange, insertText);
    if (!applied) return false;

    latestRequestId += 1;
    lastAutocorrect = null;
    lastAcceptedSuggestion = null;
    lastAutoInsertedSpace = null;
    undoneSignature = null;

    if (appendSpace === ' ') {
      lastAutoInsertedSpace = {
        kind: acceptedTarget.kind,
        el: acceptedTarget.el,
        caretAfterSpace: acceptedTarget.kind === 'input' ? wordInfo.start + insertText.length : -1
      };
    } else {
      lastAutoInsertedSpace = null;
    }

    if (isCalc) {
      if (!isSensitive) {
        sendBackgroundMessage(
          { type: 'T9_REPORT_TYPING_STATS', suggestionsAccepted: 1, charsSaved: word.length },
          () => {}
        );
      }
      lastAcceptedSuggestion = null;
      lastCompletedByT9Sig = null;
      dismissedSignature = null;
      hidePopup();
      return true;
    }

    if (!isSensitive) {
      const topicTokens = String(word || '').trim().split(/\s+/).filter(Boolean);
      for (let i = 0; i < topicTokens.length; i += 1) {
        recordSessionTopicWord(topicTokens[i]);
      }
    }

    const charsSaved =
      wordInfo.mode === 'next'
        ? word.length
        : Math.max(0, word.length - originalPrefix.length);

    const selectionActionId = settings.learningEnabled
      ? `sel-${Date.now()}-${++selectionActionSeq}`
      : null;

    if (settings.learningEnabled) {
      sendBackgroundMessage(
        {
          type: 'T9_RECORD_SELECTION',
          actionId: selectionActionId,
          word,
          prevWord: wordInfo.prevWord || null,
          prev2Word: wordInfo.prev2Word || null,
          acceptedSuggestion: !isSensitive,
          charsSaved: isSensitive ? 0 : charsSaved,
          rank: acceptedRank,
          source: acceptedSource
        },
        () => {}
      );
    } else if (!isSensitive) {
      sendBackgroundMessage(
        { type: 'T9_REPORT_TYPING_STATS', suggestionsAccepted: 1, charsSaved },
        () => {}
      );
      sendBackgroundMessage(
        { type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_accepted', rank: acceptedRank, source: acceptedSource },
        () => {}
      );
    }

    lastAcceptedSuggestion = {
      actionId: selectionActionId,
      kind: acceptedTarget.kind,
      el: acceptedTarget.el,
      mode: wordInfo.mode,
      originalPrefix,
      word,
      appendSpace,
      insertedText: insertText,
      canBackspaceUndo,
      prevWord: wordInfo.prevWord || null,
      prev2Word: wordInfo.prev2Word || null,
      start: wordInfo.start,
      endWithSpace: acceptedTarget.kind === 'input' ? wordInfo.start + insertText.length : -1,
      learned: Boolean(settings.learningEnabled),
      timestamp: Date.now()
    };

    lastCompletedByT9Sig = `${wordInfo.start}:${wordInfo.start + word.length}:${word}`;
    dismissedSignature = null;
    if (activeUsagePopup) {
      activeUsagePopup.accepted = true;
    }
    hidePopup();

    // Поточное дописывание (Chained Next-Word) после принятия обычной подсказки с автопробелом.
    if (
      !isCalc &&
      !isMidWord &&
      appendSpace === ' ' &&
      settings.showSuggestions &&
      settings.bigramSuggestions
    ) {
      updateForTarget(acceptedTarget, { ignoreDismissed: true });
    }
    return true;
  }

  function ignoreSuggestionAtIndex(index) {
    if (currentMode === 'calc') return;
    if (index < 0 || index >= suggestions.length) return;
    const rawWord = String(suggestions[index] || '').trim();
    if (!rawWord) return;
    if (index === 0 && currentAutocorrect && currentAutocorrectReason === 'snippet') {
      return;
    }

    const lower = rawWord.toLowerCase();
    sessionIgnoredWordsSet.add(lower);
    ignoredWordsSet.add(lower);
    sendBackgroundMessage({ type: 'T9_IGNORED_ADD', word: lower }, (res) => {
      if (res && res.temporary) {
        showStatusToast(`«${rawWord}» скрыто только в этом приватном окне`, 1400);
      }
    });

    if (currentAutocorrect && currentAutocorrect.word && currentAutocorrect.word.toLowerCase() === lower) {
      currentAutocorrect = null;
      currentAutocorrectReason = null;
    }

    suggestions = suggestions.filter((_, idx) => idx !== index);
    lastRenderedKey = '';
    if (suggestions.length === 0 && !currentEmoji) {
      hidePopup();
    } else {
      selectedIndex = Math.min(selectedIndex, Math.max(0, suggestions.length - 1));
      renderSuggestions(lastRenderedPrefix, '');
    }
    showStatusToast(`«${rawWord}» скрыто (в исключениях)`, 1400);
    debugLog('Слово добавлено в исключения из плашки:', lower);
  }

  function trySmartPunctuation(target, key) {
    if (!lastAutoInsertedSpace || !target || !target.el) return false;
    if (lastAutoInsertedSpace.el !== target.el || lastAutoInsertedSpace.kind !== target.kind) {
      return false;
    }
    const appendTrailingSpace = SMART_PUNCT_WITH_SPACE.has(key);
    const keepTight = SMART_PUNCT_NO_SPACE.has(key);
    if (!appendTrailingSpace && !keepTight) return false;

    const replacement = appendTrailingSpace ? `${key} ` : key;

    if (target.kind === 'input') {
      const el = target.el;
      if (typeof el.selectionStart !== 'number' || el.selectionStart !== el.selectionEnd) {
        return false;
      }
      const caret = el.selectionStart;
      if (lastAutoInsertedSpace.caretAfterSpace >= 0 && caret !== lastAutoInsertedSpace.caretAfterSpace) {
        return false;
      }
      const before = (el.value || '').slice(0, caret);
      if (!/[^\s.,!?;:…\-—–(\[«] $/.test(before)) {
        return false;
      }
      if (!replaceInputFieldText(el, replacement, caret - 1, caret)) return false;
      lastAutoInsertedSpace = null;
      debugLog('Умная пунктуация (input): съеден автопробел перед', key);
      return true;
    }

    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    const caretRange = sel.getRangeAt(0);
    if (!target.el.contains(caretRange.startContainer)) return false;

    const segments = collectBackwardSegments(target.el, caretRange, 6);
    if (segments.length === 0) return false;
    const rawText = segments.map((s) => s.text).join('').replace(/\u00A0/g, ' ');
    if (!/[^\s.,!?;:…\-—–(\[«] $/.test(rawText)) {
      return false;
    }

    const spaceRange = buildRangeForSuffix(segments, caretRange, 1);
    if (!spaceRange) return false;
    if (!replaceContentEditableText(target.el, spaceRange, replacement)) return false;
    lastAutoInsertedSpace = null;
    debugLog('Умная пунктуация (CE): съеден автопробел перед', key);
    return true;
  }

  const RU_NO_COMMA_PREV_WORDS = new Set([
    'и', 'или', 'но', 'а', 'да', 'ну', 'ни', 'не', 'же', 'бы', 'ли',
    'что', 'чтобы', 'чтоб', 'если', 'хотя', 'хоть', 'когда', 'пока',
    'ведь', 'зато', 'однако', 'либо', 'то', 'вот', 'только', 'лишь',
    'просто', 'именно', 'даже', 'разве', 'неужели',
    'в', 'во', 'на', 'с', 'со', 'к', 'ко', 'о', 'об', 'обо', 'у',
    'от', 'ото', 'до', 'из', 'изо', 'за', 'по', 'при', 'без', 'для',
    'над', 'надо', 'под', 'подо', 'про', 'через', 'перед', 'передо',
    'между', 'после', 'кроме', 'вместо', 'около', 'вокруг', 'против',
    'среди', 'ради', 'мимо'
  ]);

  const RU_NO_COMMA_BEFORE_KOTORY_EXTRA = new Set(['уже', 'это', 'вот', 'тут', 'там']);

  const RU_INTRO_BOTH_PHRASES = [
    'собственно говоря', 'другими словами', 'короче говоря', 'честно говоря',
    'мягко говоря', 'строго говоря', 'грубо говоря', 'проще говоря',
    'иначе говоря', 'между прочим', 'в частности', 'к сожалению',
    'кроме того', 'более того', 'в-четвёртых', 'в-четвертых', 'пожалуйста',
    'к счастью', 'к примеру', 'во-первых', 'во-вторых', 'в-третьих',
    'в-пятых', 'к слову'
  ];

  const RU_INTRO_START_ONLY = [
    'таким образом', 'по-видимому', 'несомненно', 'следовательно',
    'безусловно', 'вообще-то', 'по-твоему', 'по-моему', 'очевидно',
    'вероятно', 'наверное', 'впрочем', 'наверно', 'кажется',
    'конечно', 'в общем', 'кстати', 'значит'
  ];

  const RU_COMMA_BEFORE_PAIR = [
    'потому что', 'несмотря на', 'как будто', 'так как', 'то есть'
  ];

  const RU_COMMA_BEFORE_SINGLE = new Set([
    'а', 'но', 'однако', 'зато', 'чтобы', 'чтоб', 'хотя', 'поскольку', 'ибо', 'причём', 'причем'
  ]);

  const RU_KOTORY_FORMS = new Set([
    'который', 'которая', 'которое', 'которые',
    'которого', 'которой', 'которому', 'которую',
    'которым', 'котором', 'которых', 'которыми'
  ]);

  const RU_CLAUSE_START_RE = /(?:^|[.!?…;:—–(\[«,"][ \t]*)$/;
  const RU_PREV_WORD_RE = /([а-яёА-ЯЁ]+(?:-[а-яёА-ЯЁ]+)*)([ \t]+)$/;
  const RU_TRAIL_WORD_RE = /([а-яёА-ЯЁ]+(?:-[а-яёА-ЯЁ]+)*)$/;

  function matchLineTailPhrase(line, phrase) {
    if (line.length < phrase.length) return null;
    const startIdx = line.length - phrase.length;
    if (startIdx > 0 && !/[ \t.!?…;:—–(\[«,"]/.test(line[startIdx - 1])) {
      return null;
    }
    const slice = line.slice(startIdx);
    const normSlice = slice.toLowerCase().replace(/ё/g, 'е');
    const normPhrase = phrase.replace(/ё/g, 'е');
    if (normSlice !== normPhrase) return null;
    return { startIdx, rawSlice: slice, before: line.slice(0, startIdx) };
  }

  function extractValidPrevWordBeforeComma(beforePhrase) {
    const m = beforePhrase.match(RU_PREV_WORD_RE);
    if (!m) return null;
    const prevLower = m[1].toLowerCase();
    if (RU_NO_COMMA_PREV_WORDS.has(prevLower)) return null;
    return { prevLower, sep: m[2] };
  }

  function computeSmartRussianCommaEdit(rawBeforeCaret) {
    if (!rawBeforeCaret) return null;
    const normalized = rawBeforeCaret.replace(/\u00A0/g, ' ');
    const nlIdx = normalized.lastIndexOf('\n');
    const line = nlIdx !== -1 ? normalized.slice(nlIdx + 1) : normalized;
    if (!line || !/[а-яёА-ЯЁ]$/.test(line)) return null;

    // 1. Вводные обороты, которые выделяются запятыми в начале и в середине фразы.
    for (let i = 0; i < RU_INTRO_BOTH_PHRASES.length; i += 1) {
      const m = matchLineTailPhrase(line, RU_INTRO_BOTH_PHRASES[i]);
      if (!m) continue;
      if (m.before.trim() === '' || RU_CLAUSE_START_RE.test(m.before)) {
        return {
          replaceLen: m.rawSlice.length,
          replacement: `${m.rawSlice},`,
          originalSlice: m.rawSlice,
          displayFrom: m.rawSlice,
          displayTo: `${m.rawSlice},`
        };
      }
      const prevInfo = extractValidPrevWordBeforeComma(m.before);
      if (prevInfo) {
        return {
          replaceLen: prevInfo.sep.length + m.rawSlice.length,
          replacement: `, ${m.rawSlice},`,
          originalSlice: `${prevInfo.sep}${m.rawSlice}`,
          displayFrom: m.rawSlice,
          displayTo: `, ${m.rawSlice},`
        };
      }
      return null;
    }

    // 2. Вводные слова, ставим запятую только в начале предложения/фразы.
    for (let i = 0; i < RU_INTRO_START_ONLY.length; i += 1) {
      const m = matchLineTailPhrase(line, RU_INTRO_START_ONLY[i]);
      if (!m) continue;
      if (m.before.trim() === '' || RU_CLAUSE_START_RE.test(m.before)) {
        return {
          replaceLen: m.rawSlice.length,
          replacement: `${m.rawSlice},`,
          originalSlice: m.rawSlice,
          displayFrom: m.rawSlice,
          displayTo: `${m.rawSlice},`
        };
      }
      return null;
    }

    // 3. Составные союзы ("потому что", "так как", "несмотря на", "как будто", "то есть").
    for (let i = 0; i < RU_COMMA_BEFORE_PAIR.length; i += 1) {
      const pair = RU_COMMA_BEFORE_PAIR[i];
      const m = matchLineTailPhrase(line, pair);
      if (!m) continue;
      const prevInfo = extractValidPrevWordBeforeComma(m.before);
      if (!prevInfo) return null;
      if (pair === 'как будто' && /^(?:вс[её]|прямо|совсем)$/.test(prevInfo.prevLower)) return null;
      if (pair === 'то есть' && prevInfo.prevLower === 'это') return null;
      return {
        replaceLen: prevInfo.sep.length + m.rawSlice.length,
        replacement: `, ${m.rawSlice}`,
        originalSlice: `${prevInfo.sep}${m.rawSlice}`,
        displayFrom: m.rawSlice,
        displayTo: `, ${m.rawSlice}`
      };
    }

    // 4. Одиночные союзы и формы "который" после обычного слова.
    const trailMatch = line.match(RU_TRAIL_WORD_RE);
    if (!trailMatch) return null;
    const rawWord = trailMatch[1];
    const wordLower = rawWord.toLowerCase();
    const isKotory = RU_KOTORY_FORMS.has(wordLower);
    if (!isKotory && !RU_COMMA_BEFORE_SINGLE.has(wordLower)) {
      return null;
    }

    const beforeWord = line.slice(0, line.length - rawWord.length);
    const prevInfo = extractValidPrevWordBeforeComma(beforeWord);
    if (!prevInfo) return null;
    if (isKotory && RU_NO_COMMA_BEFORE_KOTORY_EXTRA.has(prevInfo.prevLower)) {
      return null;
    }

    return {
      replaceLen: prevInfo.sep.length + rawWord.length,
      replacement: `, ${rawWord}`,
      originalSlice: `${prevInfo.sep}${rawWord}`,
      displayFrom: rawWord,
      displayTo: `, ${rawWord}`
    };
  }

  function tryApplySmartRussianComma(target) {
    if (!settings.smartRussianCommas || !target || !target.el) return false;
    if (Array.isArray(settings.enabledLanguages) && !settings.enabledLanguages.includes('ru')) {
      return false;
    }
    if (isSensitiveField(target.el)) return false;

    if (target.kind === 'input') {
      const el = target.el;
      if (typeof el.selectionStart !== 'number' || el.selectionStart !== el.selectionEnd) return false;
      const caret = el.selectionStart;
      const val = el.value || '';
      const windowStart = Math.max(0, caret - 140);
      const before = val.slice(windowStart, caret);
      const edit = computeSmartRussianCommaEdit(before);
      if (!edit) return false;

      const editStart = caret - edit.replaceLen;
      const commaSig = `in:${editStart}:comma:${edit.originalSlice}`;
      if (undoneSignature === commaSig) return false;

      if (!replaceInputFieldText(el, `${edit.replacement} `, editStart, caret)) return false;
      const punctId = `punct-${Date.now()}-${++autocorrectLogSeq}`;
      sendBackgroundMessage(
        { type: 'T9_RECORD_USAGE_EVENT', kind: 'punctuation_applied', id: punctId },
        () => {}
      );
      recordPendingLateEdit(target, punctId, edit.replacement, 'punctuation', editStart);
      lastAutocorrect = {
        logId: punctId,
        punctuationMetricId: punctId,
        reason: 'punctuation',
        kind: 'input',
        el,
        originalWord: edit.originalSlice,
        replacedWord: edit.replacement,
        prevWord: null,
        triggerChar: ' ',
        isSnippet: false,
        isComma: true,
        undoSigOverride: commaSig,
        start: editStart,
        endWithTrigger: editStart + edit.replacement.length + 1
      };
      dismissedSignature = null;
      undoneSignature = null;
      debugLog('Умная запятая:', edit.displayFrom, '→', edit.displayTo);
      showAutocorrectToast(target, edit.displayFrom, edit.displayTo, false, 'запятая');
      return true;
    }

    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    const caretRange = sel.getRangeAt(0);
    if (!target.el.contains(caretRange.startContainer)) return false;

    const segments = collectBackwardSegments(target.el, caretRange, 140);
    if (segments.length === 0) return false;
    const before = segments.map((s) => s.text).join('');
    const edit = computeSmartRussianCommaEdit(before);
    if (!edit) return false;

    const commaSig = `ce:comma:${edit.originalSlice}`;
    if (undoneSignature === commaSig) return false;

    const targetRange = buildRangeForSuffix(segments, caretRange, edit.replaceLen);
    if (!targetRange) return false;
    if (!replaceContentEditableText(target.el, targetRange, `${edit.replacement} `)) return false;
    const punctId = `punct-${Date.now()}-${++autocorrectLogSeq}`;
    sendBackgroundMessage(
      { type: 'T9_RECORD_USAGE_EVENT', kind: 'punctuation_applied', id: punctId },
      () => {}
    );
    recordPendingLateEdit(target, punctId, edit.replacement, 'punctuation', -1);
    lastAutocorrect = {
      logId: punctId,
      punctuationMetricId: punctId,
      reason: 'punctuation',
      kind: 'contenteditable',
      el: target.el,
      originalWord: edit.originalSlice,
      replacedWord: edit.replacement,
      prevWord: null,
      triggerChar: ' ',
      isSnippet: false,
      isComma: true,
      undoSigOverride: commaSig
    };
    dismissedSignature = null;
    undoneSignature = null;
    debugLog('Умная запятая (CE):', edit.displayFrom, '→', edit.displayTo);
    showAutocorrectToast(target, edit.displayFrom, edit.displayTo, false, 'запятая');
    return true;
  }

