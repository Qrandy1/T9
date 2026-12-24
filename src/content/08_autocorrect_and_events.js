  function recordPendingLateEdit(target, logId, replacedWord, reason, startPos) {
    if (!logId || !target || !target.el || !replacedWord || isSensitiveField(target.el)) return;
    const now = Date.now();
    const rec = {
      id: logId,
      kind: target.kind,
      el: target.el,
      replacedWord,
      reason: reason || 'typo',
      start: typeof startPos === 'number' ? startPos : -1,
      beforeCtx:
        target.kind === 'input' && typeof startPos === 'number' && startPos >= 0
          ? (target.el.value || '').slice(Math.max(0, startPos - 12), startPos)
          : '',
      at: now
    };
    pendingLateEditChecks.push(rec);
    if (pendingLateEditChecks.length > MAX_PENDING_LATE_EDITS) {
      pendingLateEditChecks = pendingLateEditChecks.slice(pendingLateEditChecks.length - MAX_PENDING_LATE_EDITS);
    }
  }

  function cancelPendingLateEdit(logId) {
    if (!logId || pendingLateEditChecks.length === 0) return;
    pendingLateEditChecks = pendingLateEditChecks.filter((item) => item.id !== logId);
  }

  function checkPendingLateEdits(target) {
    if (!target || !target.el || pendingLateEditChecks.length === 0) return;
    const now = Date.now();
    const kept = [];
    for (let i = 0; i < pendingLateEditChecks.length; i += 1) {
      const rec = pendingLateEditChecks[i];
      if (!rec || now - rec.at > LATE_EDIT_WINDOW_MS || !rec.el || rec.el.isConnected === false) {
        continue;
      }
      if (rec.el !== target.el || rec.kind !== target.kind) {
        kept.push(rec);
        continue;
      }
      let edited = false;
      if (rec.kind === 'input') {
        const val = rec.el.value || '';
        const wLen = rec.replacedWord.length;
        if (rec.start >= 0 && val.slice(rec.start, rec.start + wLen) === rec.replacedWord) {
          edited = false;
        } else if (rec.beforeCtx) {
          const idx = val.indexOf(rec.beforeCtx + rec.replacedWord);
          if (idx !== -1) {
            rec.start = idx + rec.beforeCtx.length;
            edited = false;
          } else {
            edited = true;
          }
        } else {
          edited = val.indexOf(rec.replacedWord) === -1;
        }
      } else {
        const ceText = (rec.el.textContent || '').replace(/\u00A0/g, ' ');
        edited = ceText.indexOf(rec.replacedWord) === -1;
      }
      if (edited) {
        sendBackgroundMessage(
          { type: 'T9_RECORD_USAGE_EVENT', kind: 'autocorrect_late_edit', id: rec.id, reason: rec.reason },
          () => {}
        );
      } else {
        kept.push(rec);
      }
    }
    pendingLateEditChecks = kept;
  }

  function recordLastAutocorrect(target, wordInfo, replacement, triggerChar, isSnippet, reason, presetIds = null) {
    const canTrack = Boolean(target && target.el && !isSensitiveField(target.el));
    const canLog = !isSnippet && canTrack;
    const effectiveReason = isSnippet ? 'snippet' : String(reason || 'typo');
    const logId =
      presetIds && presetIds.logId !== undefined
        ? presetIds.logId
        : canLog
          ? `ac-${Date.now()}-${++autocorrectLogSeq}`
          : null;
    const actionId = presetIds && presetIds.actionId ? presetIds.actionId : logId;
    const snippetMetricId = isSnippet && canTrack ? `sn-${Date.now()}-${++autocorrectLogSeq}` : null;
    if (logId) {
      sendBackgroundMessage(
        {
          type: 'T9_LOG_AUTOCORRECT',
          id: logId,
          original: wordInfo.prefix,
          replaced: replacement,
          prevWord: wordInfo.prevWord || '',
          reason: effectiveReason,
          timestamp: Date.now()
        },
        () => {}
      );
      recordPendingLateEdit(target, logId, replacement, effectiveReason, wordInfo.start);
    } else if (snippetMetricId) {
      sendBackgroundMessage(
        { type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_applied', id: snippetMetricId },
        () => {}
      );
    }

    if (target.kind === 'input') {
      lastAutocorrect = {
        logId,
        actionId,
        snippetMetricId,
        reason: effectiveReason,
        kind: 'input',
        el: target.el,
        originalWord: wordInfo.prefix,
        replacedWord: replacement,
        prevWord: wordInfo.prevWord || null,
        triggerChar,
        isSnippet: Boolean(isSnippet),
        start: wordInfo.start,
        endWithTrigger: wordInfo.start + replacement.length + triggerChar.length
      };
      return;
    }

    lastAutocorrect = {
      logId,
      actionId,
      snippetMetricId,
      reason: effectiveReason,
      kind: 'contenteditable',
      el: target.el,
      originalWord: wordInfo.prefix,
      replacedWord: replacement,
      prevWord: wordInfo.prevWord || null,
      triggerChar,
      isSnippet: Boolean(isSnippet)
    };
  }

  function applyAutocorrectNow(target, wordInfo, replacement, triggerChar, isSnippet, reason) {
    latestRequestId += 1;
    if (reason !== 'layout') layoutEpoch += 1;
    latestAutocorrectRequestId += 1;
    pendingAutoTrigger = null;
    lastAcceptedSuggestion = null;
    ignoreScrollUntil = performance.now() + 80;
    const textWithTrigger = replacement + triggerChar;

    if (target.kind === 'input') {
      const {el} = target, {start, end} = wordInfo, v = el.value;
      if (!replaceInputFieldText(el, textWithTrigger, start, end)) {
        lastAutocorrect = null;
        hidePopup(true);
        if (el.value === v) {
          try { el.setSelectionRange(end, end); } catch {}
          return false;
        }
        // A formatter may retain the trigger without an exact correction.
        // Consume only a proven delimiter in the original edit span; do not
        // claim an exact correction in learning, undo history or metrics.
        const at = el.selectionStart;
        return !!triggerChar && at === el.selectionEnd && at > start &&
          el.value.startsWith(v.slice(0, start)) &&
          el.value.slice(at - triggerChar.length) === triggerChar + v.slice(end);
      }
    } else {
      if (!replaceContentEditableText(target.el, wordInfo.wordRange, textWithTrigger)) return false;
    }

    // The edit was consumed, even if a synchronous input handler opted out.
    if (!isTargetFocused(target)) { resetRuntimeState(); return true; }
    if (isSnippet) {
      excludeSpeedEdit(target, countChars(textWithTrigger) - countChars(wordInfo.prefix));
    } else {
      const manual = countChars(triggerChar);
      recordSpeed(target, manual, manual + countChars(replacement) - countChars(wordInfo.prefix));
    }
    if (!isSnippet && !isSensitiveField(target.el)) {
      recordSessionTopicWord(replacement, target);
    }

    const canTrack = Boolean(target && target.el && !isSensitiveField(target.el));
    const logId = !isSnippet && canTrack ? `ac-${Date.now()}-${++autocorrectLogSeq}` : null;
    const actionId = logId || (!isSnippet ? `ac-${Date.now()}-${++autocorrectLogSeq}` : null);

    if (!isSnippet && settings.learningEnabled) {
      sendBackgroundMessage(
        {
          type: 'T9_COMMIT_WORD',
          actionId,
          word: replacement,
          prevWord: wordInfo.prevWord || null,
          prev2Word: wordInfo.prev2Word || null,
          learningEnabled: settings.learningEnabled,
          autoLearnThreshold: settings.autoLearnThreshold
        },
        () => {}
      );
    }

    debugLog(isSnippet ? 'Раскрыт сниппет' : 'Автозамена');
    recordLastAutocorrect(target, wordInfo, replacement, triggerChar, isSnippet, reason, { logId, actionId });
    dismissedSignature = null;
    undoneSignature = null;
    hidePopup(true);
    showAutocorrectToast(target, wordInfo.prefix, replacement, isSnippet);

    // После пробела при автозамене сразу можно предложить следующее слово по биграммам.
    if (!isSnippet && triggerChar === ' ' && settings.showSuggestions && settings.bigramSuggestions) {
      updateForTarget(target, { ignoreDismissed: true });
    }
    return true;
  }

  function tryAsyncAutocorrectAfterTrigger(target, wordInfo, triggerChar, commitOpts = null) {
    const expectedSignature = getFieldSignature(target, wordInfo);
    const wantYo = settings.yoMode === 'force';
    const autoReqId = ++latestAutocorrectRequestId;
    const epoch = layoutEpoch;
    // Snapshot primitives, not a live Range that follows later DOM mutations.
    const ceStart = wordInfo.wordRange?.startContainer;
    const ceOffset = wordInfo.wordRange?.startOffset;
    const ceParent = ceStart?.parentNode;
    const expectedContextPrefix =
      target.kind === 'input'
        ? (target.el.value || '').slice(Math.max(0, wordInfo.start - 48), wordInfo.start)
        : null;

    function sameContext(actual, expected, layout) {
      if (actual === expected) return true;
      // A preceding layout answer may already have converted Latin letters in place.
      if (!layout || epoch !== layoutEpoch || actual.length !== expected.length) return false;
      for (let i = 0; i < actual.length; i++) {
        if (actual[i] !== expected[i] && (!/[a-z]/i.test(expected[i]) ||
            FALLBACK_EN_TO_RU[expected[i]] !== actual[i])) return false;
      }
      return true;
    }

    let committedWord = false;
    function commitFinalWord(wordToCommit, isReplacement, actionId) {
      if (committedWord || !commitOpts || !settings.learningEnabled || !wordToCommit) return;
      if (isReplacement ? !commitOpts.shouldCommit : !commitOpts.commitRawIfNoFix) return;
      committedWord = true;
      sendBackgroundMessage(
        {
          type: 'T9_COMMIT_WORD',
          actionId: actionId || undefined,
          word: wordToCommit,
          prevWord: wordInfo.prevWord || null,
          prev2Word: wordInfo.prev2Word || null,
          skipBoostAndBigram: !isReplacement && Boolean(commitOpts.skipBoostAndBigram),
          learningEnabled: settings.learningEnabled,
          autoLearnThreshold: settings.autoLearnThreshold
        },
        () => {}
      );
    }

    pendingAutoTrigger = {
      id: autoReqId,
      kind: target.kind,
      el: target.el,
      start: wordInfo.start,
      endWithTrigger: wordInfo.end + triggerChar.length,
      slice: wordInfo.prefix + triggerChar,
      triggerChar,
      expectedContextPrefix,
      createdAt: Date.now()
    };

    const autoStartedAt = performance.now();
    sendBackgroundMessage(
      {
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
        sessionWords: getRelevantSessionWords(target, wordInfo.prefix, 'autocorrect'),
        topicWords: collectTopicWords(target, wordInfo.prefix.toLowerCase()),
        allowTypos: settings.autocorrectTypos,
        allowLayout: settings.autocorrectLayout,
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
      },
      (response) => {
        if (response && response.ok === true) {
          reportClientLatency(performance.now() - autoStartedAt, 'T9_AUTOCORRECT', 'client');
        }
        if (pendingAutoTrigger && pendingAutoTrigger.id === autoReqId) {
          pendingAutoTrigger = null;
        }
        // A following word can start another request before this one completes.
        // Only a verified layout change may catch up across an append-only burst.
        const layout = response && (response.autocorrectReason === 'layout' ||
          (response.prevReplacement && /^[a-z]{1,2}$/.test(wordInfo.prevWord || '') &&
           /^[а-яё]+$/iu.test(response.prevReplacement)));
        const delayed = autoReqId !== latestAutocorrectRequestId;
        if (delayed && !layout) return;
        if (layout && (epoch !== layoutEpoch || composing ||
            !settings.autocorrectLayout || performance.now() - autoStartedAt > 1500)) return;
        if (!isContextTargetAllowed(target)) return;
        if (!settings.autocorrectTypos && !settings.autocorrectLayout && !wantYo) {
          commitFinalWord(wordInfo.prefix, false);
          return;
        }
        if (!response || !response.ok || !response.autocorrect) {
          commitFinalWord(wordInfo.prefix, false);
          return;
        }
        if (!isTargetFocused(target)) return;
        if (undoneSignature === expectedSignature) {
          commitFinalWord(wordInfo.prefix, false);
          return;
        }
        if (ignoredWordsSet.has(wordInfo.prefix.toLowerCase())) return;

        const replacePrevWord = Boolean(response.replacePrevWord && wordInfo.prevWord);
        const replacement = replacePrevWord ? null : applyCase(response.autocorrect, wordInfo.prefix);
        if (
          !replacePrevWord &&
          (replacement === wordInfo.prefix || ignoredWordsSet.has(replacement.toLowerCase()))
        ) {
          commitFinalWord(wordInfo.prefix, false);
          return;
        }

        if (target.kind === 'input') {
          const el = target.el;
          const expectedSlice = wordInfo.prefix + triggerChar;
          const expectedEnd = wordInfo.end + triggerChar.length;
          const val = el.value || '';
          const caretNow = el.selectionStart;

          if (
            typeof caretNow !== 'number' ||
            caretNow !== el.selectionEnd ||
            caretNow < expectedEnd ||
            caretNow > expectedEnd + FAST_TYPING_ASYNC_MAX_AFTER ||
            val.slice(wordInfo.start, expectedEnd) !== expectedSlice ||
            ((!replacePrevWord || layout) && expectedContextPrefix !== null &&
             !sameContext(val.slice(Math.max(0, wordInfo.start - 48), wordInfo.start), expectedContextPrefix, layout))
          ) {
            return;
          }

          const typedAfter = val.slice(expectedEnd, caretNow);
          if ((delayed && !typedAfter.length) || /[\r\n]/.test(typedAfter)) {
            return;
          }

          let replaceStart = wordInfo.start;
          let originalSpan = wordInfo.prefix;
          let finalReplacement = replacement;
          if (replacePrevWord) {
            const prevNeedLen = wordInfo.prevWord.length + 1;
            if (wordInfo.start < prevNeedLen) return;
            const rawPrevWithSpace = val.slice(wordInfo.start - prevNeedLen, wordInfo.start);
            if (
              !rawPrevWithSpace.endsWith(' ') ||
              rawPrevWithSpace.slice(0, -1).toLowerCase() !== wordInfo.prevWord.toLowerCase()
            ) {
              return;
            }
            const rawPrevWord = rawPrevWithSpace.slice(0, -1);
            replaceStart = wordInfo.start - prevNeedLen;
            originalSpan = `${rawPrevWord} ${wordInfo.prefix}`;
            if (response.prevReplacement) {
              const fixedPrev = applyCase(response.prevReplacement, rawPrevWord);
              finalReplacement = `${fixedPrev} ${wordInfo.prefix}`;
            } else {
              finalReplacement = applyCase(response.autocorrect, rawPrevWord);
            }
            if (finalReplacement === originalSpan || ignoredWordsSet.has(finalReplacement.toLowerCase())) {
              commitFinalWord(wordInfo.prefix, false);
              return;
            }
          }

          const typedAfterLen = caretNow - expectedEnd;
          const preservedCaret = caretNow + (finalReplacement.length - originalSpan.length);

          if (!replaceInputFieldText(el, finalReplacement + triggerChar, replaceStart, expectedEnd, preservedCaret)) return false;
          if (!isTargetFocused(target)) { resetRuntimeState(); return; }
          recordSpeed(target, 0, countChars(finalReplacement) - countChars(originalSpan), 0, false);
          recordSessionTopicWord(finalReplacement, target);
          const inLogId = `ac-${Date.now()}-${++autocorrectLogSeq}`;
          commitFinalWord(finalReplacement, true, inLogId);
          recordLastAutocorrect(
            target,
            replacePrevWord ? { ...wordInfo, start: replaceStart, prefix: originalSpan } : wordInfo,
            finalReplacement,
            triggerChar,
            false,
            response.autocorrectReason || (replacePrevWord ? 'lookback' : 'typo'),
            { logId: inLogId, actionId: inLogId }
          );
          showAutocorrectToast(target, originalSpan, finalReplacement);
          if (typedAfterLen === 0) {
            hidePopup(true);
            if (triggerChar === ' ' && settings.showSuggestions && settings.bigramSuggestions) {
              updateForTarget(target, { ignoreDismissed: true });
            }
          } else if (settings.showSuggestions) {
            updateForTarget(target, { ignoreDismissed: true });
          }
          return;
        }

        // Contenteditable fallback (с поддержкой быстрой печати после триггера и replacePrevWord).
        const sel = getSelectionForNode(target.el);
        if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
        const caretRange = sel.getRangeAt(0);
        if (!target.el.contains(caretRange.startContainer)) return;

        const baseSuffix = wordInfo.prefix + triggerChar;
        const prevExtraLen = replacePrevWord ? wordInfo.prevWord.length + 1 : 0;
        const segments = collectBackwardSegments(
          target.el,
          caretRange,
          prevExtraLen + baseSuffix.length + FAST_TYPING_ASYNC_MAX_AFTER + (layout ? 32 : 4),
          layout ? 12 : 3
        );
        const rawBack = segments.map((s) => s.text).join('');
        const normBack = rawBack.replace(/\u00A0/g, ' ');

        const baseIdx = normBack.endsWith(baseSuffix)
          ? normBack.length - baseSuffix.length
          : normBack.lastIndexOf(baseSuffix);
        if (baseIdx < 0) return;
        const anchor = buildRangeForSuffix(segments, caretRange, normBack.length - baseIdx);
        if (!anchor || anchor.startContainer !== ceStart || anchor.startOffset !== ceOffset ||
            ceStart.parentNode !== ceParent) return;
        if (layout && wordInfo.blockSignatureText) {
          const left = wordInfo.blockSignatureText.slice(0, -wordInfo.prefix.length);
          const actual = normBack.slice(Math.max(0, baseIdx - left.length), baseIdx)
            .replace(/[\u200B-\u200D\uFEFF]/g, ' ');
          if (!sameContext(actual, left, layout)) return;
        }

        const afterLen = normBack.length - (baseIdx + baseSuffix.length);
        if ((delayed && !afterLen) || afterLen < 0 || afterLen > FAST_TYPING_ASYNC_MAX_AFTER) return;
        if (afterLen > 0 && /[\r\n]/.test(normBack.slice(baseIdx + baseSuffix.length))) return;

        let spanStartIdx = baseIdx;
        let originalSpan = wordInfo.prefix;
        let finalReplacement = replacement;
        if (replacePrevWord) {
          if (baseIdx < prevExtraLen) return;
          const rawPrevWithSpace = normBack.slice(baseIdx - prevExtraLen, baseIdx);
          if (
            !rawPrevWithSpace.endsWith(' ') ||
            rawPrevWithSpace.slice(0, -1).toLowerCase() !== wordInfo.prevWord.toLowerCase()
          ) {
            return;
          }
          const rawPrevWord = rawPrevWithSpace.slice(0, -1);
          spanStartIdx = baseIdx - prevExtraLen;
          originalSpan = `${rawPrevWord} ${wordInfo.prefix}`;
          if (response.prevReplacement) {
            const fixedPrev = applyCase(response.prevReplacement, rawPrevWord);
            finalReplacement = `${fixedPrev} ${wordInfo.prefix}`;
          } else {
            finalReplacement = applyCase(response.autocorrect, rawPrevWord);
          }
          if (finalReplacement === originalSpan || ignoredWordsSet.has(finalReplacement.toLowerCase())) {
            commitFinalWord(wordInfo.prefix, false);
            return;
          }
        }
        if (afterLen > 0 && spanStartIdx > 0 && WORD_CHAR_RE.test(normBack[spanStartIdx - 1])) return;

        const totalSuffixLen = normBack.length - spanStartIdx;
        const expectedSpanWithAfter = normBack.slice(spanStartIdx);
        const range = buildRangeForSuffix(segments, caretRange, totalSuffixLen);
        if (!range || range.toString().replace(/\u00A0/g, ' ') !== expectedSpanWithAfter) return;

        const rawTypedAfter = afterLen > 0 ? rawBack.slice(rawBack.length - afterLen) : '';
        if (!replaceContentEditableText(target.el, range, finalReplacement + triggerChar + rawTypedAfter)) return false;
        if (!isTargetFocused(target)) { resetRuntimeState(); return; }
        recordSpeed(target, 0, countChars(finalReplacement) - countChars(originalSpan), 0, false);
        recordSessionTopicWord(finalReplacement, target);
        const ceLogId = `ac-${Date.now()}-${++autocorrectLogSeq}`;
        commitFinalWord(finalReplacement, true, ceLogId);
        if (afterLen === 0) {
          recordLastAutocorrect(
            target,
            replacePrevWord ? { ...wordInfo, prefix: originalSpan } : wordInfo,
            finalReplacement,
            triggerChar,
            false,
            response.autocorrectReason || (replacePrevWord ? 'lookback' : 'typo'),
            { logId: ceLogId, actionId: ceLogId }
          );
          hidePopup(true);
        } else if (settings.showSuggestions) {
          updateForTarget(target, { ignoreDismissed: true });
        }
        showAutocorrectToast(target, originalSpan, finalReplacement);
      }
    );
  }

  function tryUndoLastAcceptedSuggestion(target) {
    if (!settings.backspaceUndoEnabled || !target || !target.el) return false;
    const rec = lastAcceptedSuggestion;
    if (!rec || !rec.canBackspaceUndo || !rec.insertedText || !rec.originalPrefix) return false;
    if (rec.el !== target.el || rec.kind !== target.kind) return false;
    if (Date.now() - rec.timestamp > 8000) {
      lastAcceptedSuggestion = null;
      return false;
    }

    if (target.kind === 'input') {
      const el = target.el;
      if (typeof el.selectionStart !== 'number' || el.selectionStart !== el.selectionEnd) return false;
      if (el.selectionStart !== rec.endWithSpace) return false;
      if ((el.value || '').slice(rec.start, rec.endWithSpace) !== rec.insertedText) return false;
      if (!replaceInputFieldText(el, rec.originalPrefix, rec.start, rec.endWithSpace)) return false;
    } else {
      const sel = getSelectionForNode(target.el);
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const caretRange = editorRange(target.el, sel);
      if (!target.el.contains(caretRange.startContainer)) return false;

      const len = rec.insertedText.length;
      const segments = collectBackwardSegments(target.el, caretRange, len + 16, 4);
      const normBack = segments.map((s) => s.text).join('').replace(/\u00A0/g, ' ');
      if (normBack.slice(-len) !== rec.insertedText) return false;

      const undoRange = buildRangeForSuffix(segments, caretRange, len);
      if (!undoRange) return false;
      if (!replaceCompletionRange(target.el, undoRange, rec.originalPrefix)) return false;
    }

    reverseSuggestionSpeed(target, rec.speedGain);
    latestRequestId += 1;
    lastAcceptedSuggestion = null;
    lastAutoInsertedSpace = null;
    lastCompletedByT9Sig = null;

    const restoredToken = getTokenBeforeCursor(target);
    dismissedSignature = restoredToken ? getFieldSignature(target, restoredToken) : null;
    hidePopup(true);

    if (rec.learned) {
      sendBackgroundMessage(
        {
          type: 'T9_ROLLBACK_SELECTION',
          actionId: rec.actionId || undefined,
          word: rec.word,
          prevWord: rec.prevWord || null,
          prev2Word: rec.prev2Word || null
        },
        () => {}
      );
    }
    if (!isSensitiveField(target.el) && rec.originalPrefix && rec.word) {
      const undoneTokens = new Set(String(rec.word).trim().toLowerCase().split(/\s+/).filter(Boolean));
      if (undoneTokens.size > 0 && sessionTopicWords.length > 0) {
        sessionTopicWords = sessionTopicWords.filter((w) => !undoneTokens.has(w));
        topicCacheState.at = 0;
      }
      if (settings.learningEnabled) {
        sendBackgroundMessage(
          { type: 'T9_RECORD_DISMISSAL', afterUndo: true, prefix: rec.originalPrefix, word: rec.word },
          () => {}
        );
      }
    }
    debugLog('One-Backspace Undo подсказки');
    return true;
  }

  function tryRollbackAcceptedSelection(target) {
    const rec = lastAcceptedSuggestion;
    if (!rec || !rec.learned || !target || !target.el) return false;
    if (rec.el !== target.el || rec.kind !== target.kind) {
      lastAcceptedSuggestion = null;
      return false;
    }
    if (Date.now() - rec.timestamp > 8000) {
      lastAcceptedSuggestion = null;
      return false;
    }

    if (target.kind === 'input') {
      const el = target.el;
      if (el.selectionStart !== el.selectionEnd) return false;
      if (el.selectionStart <= rec.start || el.selectionStart > rec.endWithSpace) {
        return false;
      }
    } else {
      const sel = getSelectionForNode(target.el);
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const caretRange = sel.getRangeAt(0);
      if (!target.el.contains(caretRange.startContainer)) return false;
    }

    lastAcceptedSuggestion = null;
    lastCompletedByT9Sig = null;
    sendBackgroundMessage(
      {
        type: 'T9_ROLLBACK_SELECTION',
        actionId: rec.actionId || undefined,
        word: rec.word,
        prevWord: rec.prevWord || null,
        prev2Word: rec.prev2Word || null
      },
      () => {}
    );
    debugLog('Откат обучения принятой подсказки (Backspace)');
    return true;
  }

  function rememberPunctuationUndo(edit) {
    const previous = punctuationExceptions.get(edit.el) || [];
    punctuationExceptions.set(edit.el, previous.concat(edit.punctuationSignatures).slice(-32));
    cancelPendingLateEdit(edit.punctuationMetricId);
    sendBackgroundMessage({
      type: 'T9_RECORD_USAGE_EVENT', kind: 'punctuation_undone',
      id: edit.punctuationMetricId, rule: edit.punctuationRule
    }, () => {});
  }

  // Observe native history after the browser has restored the text. Do not
  // issue a replacement here: that would discard the browser's redo stack.
  let punctuationHistory = new WeakMap();
  function observePunctuationUndo(target) {
    if (!target) return;
    const edit = lastAutocorrect || punctuationHistory.get(target.el);
    if (!edit || !edit.isComma || target.el !== edit.el) return;
    if (target.kind === 'input') {
      const unit = inputHistory.get(target.el);
      if (!unit || target.el.value !== unit.before || unit.start !== edit.start + edit.originalWord.length) return;
    } else {
      const sel = getSelectionForNode(edit.el);
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      if (!edit.el.contains(range.endContainer)) return;
      const end = range.cloneRange();
      end.collapse(false);
      const restored = collectBackwardSegments(edit.el, end, 140)
        .map(s => s.text).join('').replace(/\u00A0/g, ' ');
      if (restored.slice(-140) !== edit.beforeCaret) return;
      if (!sel.isCollapsed) sel.collapseToEnd();
    }
    // A redo followed by another undo restores the same temporary selection.
    // Restore the caret each time but count this transaction only once.
    if (punctuationHistory.get(edit.el) !== edit) {
      punctuationHistory.set(edit.el, edit);
      rememberPunctuationUndo(edit);
    }
    hideAutocorrectToast(true);
  }

  function tryUndoLastAutocorrect(target, options = {}) {
    const fromToastClick = Boolean(options && options.fromToastClick);
    if (!fromToastClick && !settings.backspaceUndoEnabled) return false;
    if (!lastAutocorrect || lastAutocorrect.el !== target.el) return false;

    const expectedSlice = lastAutocorrect.replacedWord + lastAutocorrect.triggerChar;
    const restored = lastAutocorrect.originalWord + lastAutocorrect.triggerChar;

    if (lastAutocorrect.kind === 'input' && target.kind === 'input') {
      const el = target.el;
      if (el.selectionStart !== el.selectionEnd) return false;
      if (!fromToastClick && el.selectionStart !== lastAutocorrect.endWithTrigger) return false;
      if (fromToastClick && el.selectionStart < lastAutocorrect.endWithTrigger) return false;

      const currentSlice = (el.value || '').slice(
        lastAutocorrect.start,
        lastAutocorrect.endWithTrigger
      );
      if (currentSlice !== expectedSlice) return false;

      const preservedCaret = fromToastClick
        ? el.selectionStart + (restored.length - expectedSlice.length)
        : undefined;
      const restore = () => replaceInputFieldText(
        el,
        restored,
        lastAutocorrect.start,
        lastAutocorrect.endWithTrigger,
        preservedCaret
      );
      if (!(lastAutocorrect.isComma ? withPunctuationScroll(el, restore) : restore())) return false;

      const originalWord = lastAutocorrect.originalWord;
      const replacedWord = lastAutocorrect.replacedWord;
      const undoLogId = lastAutocorrect.logId;
      const undoActionId = lastAutocorrect.actionId || undoLogId;
      const undoSnippetId = lastAutocorrect.snippetMetricId;
      const undoReason = lastAutocorrect.reason || '';
      const wasSnippet = lastAutocorrect.isSnippet;
      const isComma = Boolean(lastAutocorrect.isComma);
      const commaUndoSig = lastAutocorrect.undoSigOverride || null;
      const delta = countChars(originalWord) - countChars(replacedWord);
      if (wasSnippet) excludeSpeedEdit(target, delta);
      else recordSpeed(target, 0, delta);
      if (isComma) rememberPunctuationUndo(lastAutocorrect);
      undoneSignature =
        isComma && commaUndoSig
          ? commaUndoSig
          : `in:${lastAutocorrect.start}:${lastAutocorrect.start + originalWord.length}:${originalWord}`;
      lastAutocorrect = null;
      layoutEpoch += 1;
      latestAutocorrectRequestId += 1;
      pendingAutoTrigger = null;
      cancelPendingLateEdit(undoLogId);
      hidePopup();
      hideAutocorrectToast(true);
      debugLog(isComma ? 'Отмена умной запятой (Backspace)' : 'Отмена автозамены (Backspace)');

      if (wasSnippet && undoSnippetId) {
        sendBackgroundMessage(
          { type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_undone', id: undoSnippetId },
          () => {}
        );
      } else if (!wasSnippet && !isComma) {
        sendBackgroundMessage(
          { type: 'T9_MARK_AUTOCORRECT_UNDO', id: undoLogId, actionId: undoActionId, original: originalWord, replaced: replacedWord, reason: undoReason },
          (res) => {
            if (
              !options.skipAdaptiveToast &&
              settings.adaptiveAutocorrect !== false &&
              settings.showAutocorrectToast &&
              res &&
              res.adaptive &&
              res.adaptive.suppressedNow
            ) {
              showStatusToast('Замена отключена', 1600);
            }
          }
        );
      }

      // При отмене автозамены (не сниппета и не запятой) запоминаем исходное слово, если опция включена.
      if (!wasSnippet && !isComma && settings.learnOnUndo) {
        sendBackgroundMessage(
          { type: 'T9_LEARN_WORD', word: originalWord, source: 'undo' },
          () => {}
        );
      }
      return true;
    }

    if (lastAutocorrect.kind === 'contenteditable' && target.kind === 'contenteditable') {
      const sel = getSelectionForNode(target.el);
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const caretRange = editorRange(target.el, sel);
      if (!target.el.contains(caretRange.startContainer)) return false;

      const len = expectedSlice.length;
      const maxChars = fromToastClick ? len + FAST_TYPING_ASYNC_MAX_AFTER + 16 : len + 16;
      const maxSpaces = fromToastClick ? 16 : 3;
      const segments = collectBackwardSegments(target.el, caretRange, maxChars, maxSpaces);
      const rawBack = segments.map((s) => s.text).join('');
      const normBack = rawBack.replace(/\u00A0/g, ' ');

      let replaceTotalLen = len;
      let rawTypedAfter = '';
      if (fromToastClick) {
        const idx = normBack.endsWith(expectedSlice)
          ? normBack.length - len
          : normBack.lastIndexOf(expectedSlice);
        if (idx < 0) return false;
        const afterLen = normBack.length - (idx + len);
        if (afterLen < 0 || afterLen > FAST_TYPING_ASYNC_MAX_AFTER) return false;
        if (afterLen > 0 && /[\r\n]/.test(normBack.slice(idx + len))) return false;
        if (afterLen > 0 && idx > 0 && WORD_CHAR_RE.test(normBack[idx - 1])) return false;
        replaceTotalLen = len + afterLen;
        rawTypedAfter = afterLen > 0 ? rawBack.slice(rawBack.length - afterLen) : '';
      } else {
        const normalizedTail = normBack.slice(-len);
        if (normalizedTail !== expectedSlice) return false;
      }

      const undoRange = buildRangeForSuffix(segments, caretRange, replaceTotalLen);
      if (!undoRange) return false;

      const originalWord = lastAutocorrect.originalWord;
      const replacedWord = lastAutocorrect.replacedWord;
      const undoLogId = lastAutocorrect.logId;
      const undoActionId = lastAutocorrect.actionId || undoLogId;
      const undoSnippetId = lastAutocorrect.snippetMetricId;
      const undoReason = lastAutocorrect.reason || '';
      const wasSnippet = lastAutocorrect.isSnippet;
      const isComma = Boolean(lastAutocorrect.isComma);
      const commaUndoSig = lastAutocorrect.undoSigOverride || null;
      if (isComma && undoRange.startContainer !== undoRange.endContainer) return false;
      const restore = () => replaceContentEditableText(target.el, undoRange, restored + rawTypedAfter);
      if (!(isComma ? withPunctuationScroll(target.el, restore) : restore())) return false;
      const delta = countChars(originalWord) - countChars(replacedWord);
      if (wasSnippet) excludeSpeedEdit(target, delta);
      else recordSpeed(target, 0, delta);
      if (isComma) rememberPunctuationUndo(lastAutocorrect);

      const ceToken = !isComma ? getContentEditableTokenBeforeCursor(target.el) : null;
      undoneSignature = isComma && commaUndoSig ? commaUndoSig : ceToken ? getFieldSignature(target, ceToken) : null;
      lastAutocorrect = null;
      layoutEpoch += 1;
      latestAutocorrectRequestId += 1;
      pendingAutoTrigger = null;
      cancelPendingLateEdit(undoLogId);
      hidePopup();
      hideAutocorrectToast(true);
      debugLog(isComma ? 'Отмена умной запятой CE (Backspace)' : 'Отмена автозамены CE (Backspace)');

      if (wasSnippet && undoSnippetId) {
        sendBackgroundMessage(
          { type: 'T9_RECORD_USAGE_EVENT', kind: 'snippet_undone', id: undoSnippetId },
          () => {}
        );
      } else if (!wasSnippet && !isComma) {
        sendBackgroundMessage(
          { type: 'T9_MARK_AUTOCORRECT_UNDO', id: undoLogId, actionId: undoActionId, original: originalWord, replaced: replacedWord, reason: undoReason },
          (res) => {
            if (
              !options.skipAdaptiveToast &&
              settings.adaptiveAutocorrect !== false &&
              settings.showAutocorrectToast &&
              res &&
              res.adaptive &&
              res.adaptive.suppressedNow
            ) {
              showStatusToast('Замена отключена', 1600);
            }
          }
        );
      }

      if (!wasSnippet && !isComma && settings.learnOnUndo) {
        sendBackgroundMessage(
          { type: 'T9_LEARN_WORD', word: originalWord, source: 'undo' },
          () => {}
        );
      }
      return true;
    }

    return false;
  }

  function refreshAfterRender(target) {
    const generation = ++latestRequestId;
    editorFrame(() => {
      if (generation === latestRequestId && !composing && isTargetFocused(target)) {
        pendingContinuation = null;
        updateForTarget(target, { ignoreDismissed: true });
      }
    });
  }

  // A single typed letter can consume the head of an already visible tail.
  // Keep just that candidate across the edit, never a correction or a list.
  let pendingContinuation = null;
  function captureContinuation(event) {
    if (event.isTrusted === false) return;
    if (isProgrammaticEdit || composing || event.isComposing || isFromOwnHost(event)) return;
    if (event.inputType === 'insertCompositionText' || event.inputType === 'insertFromComposition') return;
    pendingContinuation = null;
    if (!isOpen || currentMode !== 'prefix' || selectedIndex !== 0 || !lastRenderedPrefix ||
        !suggestions[0] || !activeTarget || !suggestionContext ||
        popupEl?.getAttribute('data-ghost-mode') !== 'inline' ||
        (event.type !== 'compositionstart' && event.inputType !== 'insertText')) return;
    const {el, kind} = activeTarget;
    if (previewOnly(el) || !suggestionContext()) return;
    const text = kind === 'input' ? el.value : el.textContent;
    if (!text.endsWith(lastRenderedPrefix) || (kind === 'input' && el.selectionStart !== text.length)) return;
    pendingContinuation = {el, text, prefix:lastRenderedPrefix, word:suggestions[0], source:suggestionSources[0]};
    if (event.type === 'beforeinput') {
      const pending = pendingContinuation;
      // A page can cancel beforeinput without ever dispatching input.
      editorFrame(() => {
        if (pendingContinuation === pending) pendingContinuation = null;
      });
    }
  }

  // Slate may cancel beforeinput and commit through React without a DOM input.
  function handlePreviewInput(event) {
    if (isProgrammaticEdit || composing || event.isComposing) return;
    const node = getEventTarget(event);
    if (!previewOnly(node) || !isExtensionActiveOnSite(node)) return;
    const target = resolveEditableTarget(node);
    if (!target) return;
    hidePopup(true);
    refreshAfterRender(target);
  }

  function handleInput(event) {
    if (isProgrammaticEdit) return;
    if (isFromOwnHost(event)) return;
    if (!['insertText', 'insertCompositionText', 'insertFromComposition'].includes(event.inputType)) layoutEpoch += 1;
    checkSpaNavigation();
    if (suggestionContext && event.inputType === 'insertText' && !event.isComposing) continueSuggestionView();
    if (suggestionContext) hidePopup(true);
    if (event.isComposing || composing) return;
    const continuation = pendingContinuation;
    pendingContinuation = null;
    if (selToolbarOpen) hideSelectionToolbar(true);

    const rawNode = getEventTarget(event);
    const target = resolveEventEditableTarget(rawNode);
    if (!isExtensionActiveOnSite(rawNode || (target && target.el))) {
      resetRuntimeState();
      return;
    }

    if (!target || !isContextTargetAllowed(target)) {
      resetRuntimeState();
      return;
    }
    if (event.isTrusted === false) {
      // Framework/programmatic edits may still refresh previews, but cannot
      // complete an earlier trusted autocorrect or record lexical learning.
      latestAutocorrectRequestId += 1;
      layoutEpoch += 1;
      pendingAutoTrigger = null;
      pendingContinuation = null;
      lastAutocorrect = null;
      lastAcceptedSuggestion = null;
      watchTargetAttributes(target.el);
      updateForTarget(target, { ignoreDismissed: true });
      return;
    }
    recordTypingBurstActivity(target, event);
    if (target && event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') {
      punctuationHistory.delete(target.el);
      if (punctuationExceptions.has(target.el) &&
          !(target.kind === 'input' ? target.el.value : target.el.textContent)) {
        punctuationExceptions.delete(target.el);
      }
    }
    if (target && target.kind === 'input') restoreInputSelection(target.el, event.inputType);
    if (
      event.inputType === 'historyUndo' ||
      event.inputType === 'historyRedo' ||
      event.inputType === 'insertFromPaste'
    ) {
      if (event.inputType === 'historyUndo') observePunctuationUndo(target);
      checkPendingLateEdits(target);
      latestRequestId += 1;
      layoutEpoch += 1;
      latestAutocorrectRequestId += 1;
      pendingAutoTrigger = null;
      lastAutocorrect = null;
      hidePopup();
      return;
    }

    if (!target) {
      resetRuntimeState();
      return;
    }
    watchTargetAttributes(target.el);

    if (pendingAutoTrigger) {
      let matchesExpectedTrigger = false;
      const isFresh =
        typeof pendingAutoTrigger.createdAt !== 'number' ||
        Date.now() - pendingAutoTrigger.createdAt <= 1500;
      if (isFresh && pendingAutoTrigger.el === target.el && pendingAutoTrigger.kind === target.kind) {
        if (target.kind === 'input') {
          const el = target.el;
          const val = el.value || '';
          const caret = el.selectionStart;
          const endWithTrig = pendingAutoTrigger.endWithTrigger;
          if (
            typeof caret === 'number' &&
            caret === el.selectionEnd &&
            caret >= endWithTrig &&
            caret <= endWithTrig + FAST_TYPING_ASYNC_MAX_AFTER &&
            val.slice(pendingAutoTrigger.start, endWithTrig) === pendingAutoTrigger.slice &&
            (pendingAutoTrigger.expectedContextPrefix == null ||
              val.slice(Math.max(0, pendingAutoTrigger.start - 48), pendingAutoTrigger.start) ===
                pendingAutoTrigger.expectedContextPrefix) &&
            !/[\r\n]/.test(val.slice(endWithTrig, caret))
          ) {
            matchesExpectedTrigger = true;
          }
        } else {
          const sel = getSelectionForNode(target.el);
          if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
            const caretRange = sel.getRangeAt(0);
            if (target.el.contains(caretRange.startContainer)) {
              const segs = collectBackwardSegments(
                target.el,
                caretRange,
                pendingAutoTrigger.slice.length + FAST_TYPING_ASYNC_MAX_AFTER + 4
              );
              const normBack = segs
                .map((s) => s.text)
                .join('')
                .replace(/\u00A0/g, ' ');
              const idx = normBack.lastIndexOf(pendingAutoTrigger.slice);
              if (idx >= 0) {
                const afterLen = normBack.length - (idx + pendingAutoTrigger.slice.length);
                if (
                  afterLen >= 0 &&
                  afterLen <= FAST_TYPING_ASYNC_MAX_AFTER &&
                  !/[\r\n]/.test(normBack.slice(idx + pendingAutoTrigger.slice.length)) &&
                  (idx === 0 || !WORD_CHAR_RE.test(normBack[idx - 1]))
                ) {
                  matchesExpectedTrigger = true;
                }
              }
            }
          }
        }
      }
      if (!matchesExpectedTrigger) {
        pendingAutoTrigger = null;
        latestAutocorrectRequestId += 1;
      }
    } else {
      latestAutocorrectRequestId += 1;
    }

    lastAutocorrect = null;
    lastAcceptedSuggestion = null;
    lastAutoInsertedSpace = null;
    undoneSignature = null;
    lastCommittedTokenSig = null;
    lastCompletedByT9Sig = null;
    checkPendingLateEdits(target);
    // Managed editors reconcile their text nodes after the native input event.
    if (target.kind === 'contenteditable' && target.el.closest &&
        target.el.closest('.ProseMirror, [data-slate-editor="true"]')) {
      refreshAfterRender(target);
      return;
    }
    const appended = continuation && continuation.el === target.el && event.data?.length === 1 &&
      ['insertText','insertCompositionText','insertFromComposition'].includes(event.inputType) &&
      (target.kind === 'input' ? target.el.value : target.el.textContent) === continuation.text + event.data;
    updateForTarget(target, {ignoreDismissed:true, continuation:appended ? continuation : null});
  }

  let composing = false;
  function handleKeyDown(event) {
    // Only native user keyboard input may accept a private suggestion.
    if (event.isTrusted === false || isProgrammaticEdit || !settingsReady) return;
    if (isFromOwnHost(event) || event.isComposing) return;
    checkSpaNavigation();

    const rawNode = getEventTarget(event);
    const target = resolveEventEditableTarget(rawNode);
    const targetNode = rawNode || (target && target.el);
    if (target) watchTargetAttributes(target.el);

    // Глобальная пауза на текущей вкладке (срабатывает даже когда пауза уже включена, чтобы можно было снять).
    if (
      settings.enabled &&
      settings.pauseTabHotkey &&
      !(targetNode && targetNode.closest && targetNode.closest('[data-t9-ignore="true"]')) &&
      SETTINGS_MOD &&
      SETTINGS_MOD.eventMatchesShortcut(event, settings.pauseTabHotkey)
    ) {
      event.preventDefault();
      event.stopPropagation();
      isTabPaused = !isTabPaused;
      if (isTabPaused) {
        resetRuntimeState();
        showStatusToast('Т9 на паузе на этой вкладке', 1600);
        debugLog('Пауза вкладки включена');
      } else {
        showStatusToast('Т9 снова активен на этой вкладке', 1600);
        debugLog('Пауза вкладки снята');
      }
      return;
    }

    if (!isExtensionActiveOnSite(targetNode)) return;

    // Escape also cancels a query that has not painted yet. In Slate let
    // the editor handle the native key while dropping our read-only preview.
    if (event.key === 'Escape' && !composing && (!isOpen || previewOnly(targetNode))) {
      latestRequestId += 1;
      pendingContinuation = null;
      if (isOpen || suggestionContext) hidePopup(true);
    }
    if (composing || previewOnly(targetNode) || event.key === 'AltGraph' ||
        (event.getModifierState && event.getModifierState('AltGraph'))) return;
    if (suggestionContext && !suggestionContext()) hidePopup(true);
    if (event.key === 'Alt' && !event.ctrlKey && !event.metaKey && !event.shiftKey) setProtectedAltExpanded(true);
    if (event.key === 'Control' || event.key === 'Alt' || event.key === 'Shift' || event.key === 'Meta') return;

    // Горячая клавиша перевода раскладки (по умолчанию Alt+R или Pause).
    if (settings.layoutHotkey && target) {
      const matchedCustom = SETTINGS_MOD
        ? SETTINGS_MOD.eventMatchesShortcut(event, settings.layoutHotkey)
        : false;
      const isDefaultPauseFallback =
        settings.layoutHotkey === 'Alt+R' &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key === 'Pause';

      if (matchedCustom || isDefaultPauseFallback) {
        if (target.kind === 'contenteditable') {
          const sel = getSelectionForNode(target.el);
          if (sel && sel.rangeCount && !sel.isCollapsed && !canReplaceRange(target.el, sel.getRangeAt(0))) return;
        }
        event.preventDefault();
        event.stopPropagation();
        convertLayoutByHotkey(target);
        return;
      }
    }

    // Горячая клавиша вставки эмодзи Alt+E (или Alt+У), когда открыт триггер эмодзи.
    if (
      settings.emojiSuggestions &&
      isOpen &&
      currentEmoji &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      (event.code === 'KeyE' ||
        (event.key || '').toLowerCase() === 'e' ||
        (event.key || '').toLowerCase() === 'у')
    ) {
      event.preventDefault();
      event.stopPropagation();
      applyEmojiSuggestion();
      return;
    }

    // Выбор подсказки по Alt+1..8, если включён режим alt_digits.
    if (
      settings.digitSelectionMode === 'alt_digits' &&
      isOpen &&
      suggestions.length > 0 &&
      target &&
      activeTarget &&
      target.el === activeTarget.el &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      let digitNum = 0;
      if (/^Digit[1-8]$/.test(event.code || '')) {
        digitNum = Number(event.code.slice(5));
      } else if (event.key >= '1' && event.key <= '8') {
        digitNum = Number(event.key);
      }
      const maxDigits = Math.min(settings.maxSuggestions || 5, 8);
      if (digitNum >= 1 && digitNum <= maxDigits) {
        const digitIdx = digitNum - 1;
        if (digitIdx < suggestions.length) {
          if (applySuggestion(digitIdx)) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
      }
    }

    // Пословное принятие многословной подсказки по Ctrl+ArrowRight / Alt+ArrowRight (1-е слово + пробел).
    if (
      event.key === 'ArrowRight' &&
      (Boolean(event.ctrlKey) !== Boolean(event.altKey)) &&
      !event.shiftKey &&
      !event.metaKey &&
      isOpen &&
      activeTarget &&
      target &&
      target.el === activeTarget.el &&
      currentMode !== 'calc' &&
      suggestions[selectedIndex] &&
      String(suggestions[selectedIndex]).indexOf(' ') > 0 &&
      !hasTextAfterCaretOnLine(activeTarget)
    ) {
      if (applySuggestion(selectedIndex, { firstWordOnly: true })) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    // При нажатых Ctrl, Alt или Meta никогда не перехватываем управление.
    if (event.ctrlKey || event.altKey || event.metaKey) {
      if (isOpen) hidePopup();
      return;
    }

    if (!target) {
      if (isOpen || selToolbarOpen || lastAutocorrect || lastAcceptedSuggestion || pendingAutoTrigger) {
        resetRuntimeState();
      } else {
        hideSelectionToolbar();
      }
      return;
    }

    if (selToolbarOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        hideSelectionToolbar();
        return;
      }
      if (
        event.key !== 'Shift' &&
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight' &&
        event.key !== 'ArrowUp' &&
        event.key !== 'ArrowDown' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      ) {
        hideSelectionToolbar(true);
      }
    }

    // Мгновенная отмена (Undo) по Backspace сразу после автозамены или принятой подсказки,
    // либо откат обучения при удалении только что принятой подсказки.
    if (event.key === 'Backspace' && !event.shiftKey) {
      if (tryUndoLastAutocorrect(target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (tryUndoLastAcceptedSuggestion(target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      tryRollbackAcceptedSelection(target);
    }

    // Умная пунктуация: если сразу после подсказки с автопробелом нажата запятая/точка/скобка,
    // съедаем лишний пробел перед знаком ("привет |" + "," -> "привет, |").
    if (lastAutoInsertedSpace && (SMART_PUNCT_WITH_SPACE.has(event.key) || SMART_PUNCT_NO_SPACE.has(event.key))) {
      if (trySmartPunctuation(target, event.key)) {
        recordSpeed(target, 1, SMART_PUNCT_WITH_SPACE.has(event.key) ? 1 : 0);
        event.preventDefault();
        event.stopPropagation();
        lastAutocorrect = null;
        hidePopup();
        return;
      }
    }

    // Двойной пробел после слова -> ". "
    if (event.key === ' ' && !event.shiftKey) {
      if (tryDoubleSpaceToDot(target)) {
        recordSpeed(target, 1, 1);
        event.preventDefault();
        event.stopPropagation();
        lastAutocorrect = null;
        lastAutoInsertedSpace = null;
        hidePopup();
        return;
      }
    }

    // Автозаглавная буква в начале предложения или пустого поля.
    if (!event.shiftKey && LOWERCASE_LETTER_RE.test(event.key || '')) {
      if (shouldAutoCapitalize(target)) {
        const upper = event.key.toUpperCase();
        if (target.kind === 'input') {
          const caret = target.el.selectionStart;
          if (!replaceInputFieldText(target.el, upper, caret, caret)) return;
        } else {
          const sel = getSelectionForNode(target.el);
          if (sel && sel.rangeCount > 0) {
            const caretRange = sel.getRangeAt(0).cloneRange();
            caretRange.collapse(true);
            if (!replaceContentEditableText(target.el, caretRange, upper)) return;
          } else return;
        }
        recordSpeed(target, 1, 1);
        event.preventDefault();
        event.stopPropagation();
        updateForTarget(target, { ignoreDismissed: true });
        return;
      }
    }

    // Сниппет по Tab, если включено snippetTriggerMode === 'tab' или 'both'.
    if (
      event.key === 'Tab' &&
      !event.shiftKey &&
      settings.snippetsEnabled &&
      (settings.snippetTriggerMode === 'tab' || settings.snippetTriggerMode === 'both')
    ) {
      const wordInfo = getTokenBeforeCursor(target);
      if (wordInfo && !wordInfo.isMidWord && wordInfo.snippet) {
        const snipExpanded = formatSnippetExpansion(
          wordInfo.snippet.expansion,
          wordInfo.snippet.rawTrigger,
          wordInfo.snippet.caseSensitive
        );
        const snipSig = getFieldSignature(target, wordInfo);
        if (undoneSignature !== snipSig) {
          if (applyAutocorrectNow(target, wordInfo, snipExpanded, '', true)) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
      }
    }

    const wantTabAccept = settings.acceptKey === 'tab' || settings.acceptKey === 'both';
    const wantEnterAccept = settings.acceptKey === 'enter' || settings.acceptKey === 'both';

    // Фиксируем завершение слова по пробелу / пунктуации / Enter для сниппетов, автозамены, словаря и биграмм.
    const isEnterAccept =
      event.key === 'Enter' &&
      !event.shiftKey &&
      wantEnterAccept &&
      isOpen &&
      suggestions.length > 0 &&
      activeTarget &&
      target.el === activeTarget.el;

    if (isEnterAccept) {
      if (applySuggestion(selectedIndex)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (AUTOCORRECT_TRIGGERS.has(event.key) || event.key === 'Enter') {
      lastAutocorrect = null;
      const wordInfo = getTokenBeforeCursor(target);

      if (wordInfo && wordInfo.mode === 'calc' && event.key !== 'Enter') {
        return;
      }

      const isLayoutPunctKeyContinuation =
        settings.autocorrectLayout &&
        settings.layoutDirection !== 'ru_to_en' &&
        (!Array.isArray(settings.enabledLanguages) ||
          settings.enabledLanguages.length === 0 ||
          settings.enabledLanguages.includes('ru')) &&
        EN_TO_RU_LAYOUT_PUNCT_TRIGGERS.has(event.key) &&
        !(wordInfo && /[bt]i$/i.test(wordInfo.prefix) && /[.,]/.test(event.key)) &&
        wordInfo &&
        wordInfo.mode === 'prefix' &&
        !wordInfo.isMidWord &&
        EN_TO_RU_LAYOUT_CHARS_RE.test(wordInfo.prefix) &&
        ((currentAutocorrect &&
          currentAutocorrect.signature === getFieldSignature(target, wordInfo) &&
          currentAutocorrect.reason === 'layout') ||
          EN_TO_RU_LAYOUT_PUNCT_RE.test(wordInfo.prefix) ||
          !/[aeiouy]/i.test(wordInfo.prefix));

      if (isLayoutPunctKeyContinuation) {
        return;
      }

      // 1. Разворачивание текстовых сниппетов по пробелу / знаку препинания (не в середине слова).
      if (
        event.key !== 'Enter' &&
        settings.snippetsEnabled &&
        (settings.snippetTriggerMode === 'space' || settings.snippetTriggerMode === 'both') &&
        wordInfo &&
        !wordInfo.isMidWord &&
        wordInfo.snippet
      ) {
        const snipExpanded = formatSnippetExpansion(
          wordInfo.snippet.expansion,
          wordInfo.snippet.rawTrigger,
          wordInfo.snippet.caseSensitive
        );
        const snipSig = getFieldSignature(target, wordInfo);

        if (undoneSignature !== snipSig) {
          if (applyAutocorrectNow(target, wordInfo, snipExpanded, event.key, true)) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
      }

      if (wordInfo && wordInfo.mode === 'prefix' && !wordInfo.isMidWord) {
        const signature = getFieldSignature(target, wordInfo);
        const wantYo = settings.yoMode === 'force';
        const isIgnored = ignoredWordsSet.has(wordInfo.prefix.toLowerCase());
        const canAuto =
          !isIgnored &&
          wordInfo.canAutocorrect &&
          (settings.autocorrectTypos || settings.autocorrectLayout || wantYo);

        if (
          event.key !== 'Enter' &&
          canAuto &&
          undoneSignature !== signature &&
          currentAutocorrect &&
          currentAutocorrect.signature === signature &&
          currentAutocorrect.word !== wordInfo.prefix &&
          !ignoredWordsSet.has(currentAutocorrect.word.toLowerCase())
        ) {
          if (applyAutocorrectNow(
            target,
            wordInfo,
            currentAutocorrect.word,
            event.key,
            currentAutocorrect.reason === 'snippet',
            currentAutocorrect.reason
          )) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }

        if (!isIgnored && !isSensitiveField(target.el)) {
          recordSessionTopicWord(wordInfo.prefix, target);
        }

        const isDuplicateWordTrigger =
          event.key === ' ' &&
          settings.autocorrectTypos &&
          !isIgnored &&
          !(settings.ignoreUppercase && isAllUppercaseToken(wordInfo.prefix)) &&
          Boolean(wordInfo.prevWord && wordInfo.prevWord.toLowerCase() === wordInfo.prefix.toLowerCase());
        const isPotentialBrokenJoin =
          event.key === ' ' &&
          settings.autocorrectTypos &&
          !isIgnored &&
          !(settings.ignoreUppercase && isAllUppercaseToken(wordInfo.prefix)) &&
          wordInfo.prefix.length >= 2 &&
          Boolean(
            wordInfo.prevWord &&
              wordInfo.prevWord.length >= 2 &&
              wordInfo.prevWord.length + wordInfo.prefix.length >= 5
          );
        const prevLowTrigger = wordInfo.prevWord ? wordInfo.prevWord.toLowerCase() : '';
        const currLowTrigger = wordInfo.prefix.toLowerCase();
        const isShortLayoutLookback =
          settings.autocorrectLayout &&
          settings.layoutDirection !== 'ru_to_en' &&
          settings.autocorrectAggressiveness !== 'soft' &&
          !isIgnored &&
          Boolean(
            prevLowTrigger &&
              wordInfo.prevWord === prevLowTrigger &&
              /^(?:b|d|c|r|e|j|z|yf|yt|gj|pf|yj|jn|lj|bp|bv|jy|ns|vs|ds|nj|lf|ye)$/.test(prevLowTrigger)
          );
        const isPotentialLookbackOrShortEn =
          isShortLayoutLookback ||
          (settings.autocorrectTypos &&
            settings.autocorrectAggressiveness !== 'soft' &&
            !isIgnored &&
            !(settings.ignoreUppercase && isAllUppercaseToken(wordInfo.prefix)) &&
            (currLowTrigger === 'im' ||
              Boolean(
                prevLowTrigger &&
                  (prevLowTrigger === 'a' ||
                    prevLowTrigger === 'an' ||
                    prevLowTrigger === 'i' ||
                    prevLowTrigger === 'im' ||
                    prevLowTrigger === 'ive' ||
                    prevLowTrigger === 'ill' ||
                    prevLowTrigger === 'its' ||
                    prevLowTrigger === 'were' ||
                    prevLowTrigger === 'well' ||
                    prevLowTrigger === 'все' ||
                    prevLowTrigger === 'всё' ||
                    prevLowTrigger === 'ни' ||
                    currLowTrigger === 'то' ||
                    currLowTrigger === 'таки')
              )));
        const willRunAsyncAuto =
          event.key !== 'Enter' &&
          undoneSignature !== signature &&
          (canAuto || isDuplicateWordTrigger || isPotentialBrokenJoin || isPotentialLookbackOrShortEn);
        const commitSig = `${wordInfo.start}:${wordInfo.end}:${wordInfo.prefix}`;
        const shouldCommit =
          !isIgnored &&
          !wordInfo.isLayoutPunct &&
          settings.learningEnabled &&
          lastCommittedTokenSig !== commitSig;
        const skipBoostAndBigram = lastCompletedByT9Sig === commitSig;

        const commitRawNow = () => {
          if (!shouldCommit || !isContextTargetAllowed(target)) return;
          lastCommittedTokenSig = commitSig;
          lastCompletedByT9Sig = null;
          sendBackgroundMessage(
            {
              type: 'T9_COMMIT_WORD',
              word: wordInfo.prefix,
              prevWord: wordInfo.prevWord || null,
              prev2Word: wordInfo.prev2Word || null,
              skipBoostAndBigram,
              learningEnabled: settings.learningEnabled,
              autoLearnThreshold: settings.autoLearnThreshold
            },
            () => {}
          );
        };

        if (event.key === ' ' && tryApplySmartRussianComma(target)) {
          commitRawNow();
          event.preventDefault();
          event.stopPropagation();
          hidePopup();
          return;
        }

        if (willRunAsyncAuto) {
          if (shouldCommit) {
            lastCommittedTokenSig = commitSig;
            lastCompletedByT9Sig = null;
          }
          tryAsyncAutocorrectAfterTrigger(target, wordInfo, event.key, {
            shouldCommit: !isIgnored && settings.learningEnabled,
            commitRawIfNoFix: shouldCommit,
            skipBoostAndBigram
          });
        } else {
          commitRawNow();
          if (!wordInfo.canAutocorrect) {
            debugLog('Пропуск автозамены (короткое слово или КАПС)');
          }
        }
      } else if (event.key === ' ' && tryApplySmartRussianComma(target)) {
        event.preventDefault();
        event.stopPropagation();
        hidePopup();
        return;
      }

      // Space dismisses the suggestion on keydown, before handleInput can classify it.
      if (event.key === ' ' && !event.defaultPrevented && visibleView?.el === target.el) {
        finishSuggestionView('continued');
      }
      hidePopup();
      return;
    }

    if (!isOpen || suggestions.length === 0) return;
    if (!activeTarget || target.el !== activeTarget.el) {
      return;
    }

    if (event.key === 'Tab' && !event.shiftKey && wantTabAccept) {
      if (applySuggestion(selectedIndex)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (
      event.key === 'ArrowRight' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      settings.popupLayout === 'ghost' &&
      popupEl &&
      popupEl.getAttribute('data-ghost-mode') === 'inline' &&
      !hasTextAfterCaretOnLine(activeTarget)
    ) {
      if (applySuggestion(selectedIndex)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    const maxDigits = Math.min(settings.maxSuggestions || 5, 8);
    const isDigitKey =
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      ((event.key >= '0' && event.key <= '9') || /^Numpad[0-9]$/.test(event.code || ''));
    if (isDigitKey) {
      const isNumpad = /^Numpad/.test(event.code || '');
      if (
        settings.digitSelectionMode === 'digits' &&
        currentMode !== 'next' &&
        currentMode !== 'calc' &&
        !isNumpad &&
        event.key >= '1' &&
        event.key <= String(maxDigits)
      ) {
        const digitIdx = Number(event.key) - 1;
        if (digitIdx >= 0 && digitIdx < suggestions.length) {
          if (applySuggestion(digitIdx)) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
      }
      // Цифра не перехватывается (режим после пробела, Numpad или alt_digits/off):
      // она введётся в поле как обычный символ, а input сам обновит/скроет плашку.
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      selectedIndex = (selectedIndex + 1) % suggestions.length;
      updateSelectionClasses();
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      selectedIndex = (selectedIndex - 1 + suggestions.length) % suggestions.length;
      updateSelectionClasses();
      return;
    }

    if (event.key === 'Delete' && event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      ignoreSuggestionAtIndex(selectedIndex);
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      latestRequestId += 1;
      const wordInfo = getTokenBeforeCursor(activeTarget);
      if (
        currentMode === 'prefix' &&
        suggestions.length > 0 &&
        wordInfo &&
        wordInfo.mode === 'prefix' &&
        wordInfo.prefix &&
        !(currentAutocorrect && currentAutocorrectReason === 'snippet') &&
        !isSensitiveField(activeTarget.el)
      ) {
        const dismissedWord = suggestions[selectedIndex] || suggestions[0];
        if (dismissedWord) {
          if (activeUsagePopup) activeUsagePopup.dismissed = true;
          if (settings.learningEnabled) {
            sendBackgroundMessage(
              { type: 'T9_RECORD_DISMISSAL', prefix: wordInfo.prefix, word: dismissedWord },
              () => {}
            );
          } else {
            sendBackgroundMessage(
              { type: 'T9_RECORD_USAGE_EVENT', kind: 'suggestion_dismissed', count: 1 },
              () => {}
            );
          }
        }
      }
      dismissedSignature = wordInfo ? getFieldSignature(activeTarget, wordInfo) : null;
      debugLog('Плашка закрыта по Esc');
      hidePopup();
    }
  }

  function handleKeyUp(event) {
    if (event.isTrusted !== false && event.key === 'Alt') { setProtectedAltExpanded(false); return; }
    if (isProgrammaticEdit) return;
    if (isFromOwnHost(event) || event.isComposing) return;

    const rawNode = getEventTarget(event);
    const target = resolveEventEditableTarget(rawNode);
    if (!target || !isExtensionActiveOnSite(target.el) || !isTargetFocused(target)) {
      if (selToolbarOpen) hideSelectionToolbar();
      return;
    }

    const key = event.key || '';
    const isSelectAllKey =
      (event.ctrlKey || event.metaKey) && !event.altKey && key.toLowerCase() === 'a';
    const isModifierRelease =
      key === 'Shift' || key === 'Control' || key === 'Meta';

    if (isSelectAllKey || isModifierRelease) {
      updateSelectionToolbar(target);
      return;
    }

    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (
      key !== 'ArrowLeft' &&
      key !== 'ArrowRight' &&
      key !== 'Home' &&
      key !== 'End' &&
      !(event.shiftKey && (key === 'ArrowUp' || key === 'ArrowDown'))
    ) {
      return;
    }

    lastAutocorrect = null;
    if (updateSelectionToolbar(target)) {
      return;
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End') {
      updateForTarget(target);
    }
  }

  function handleMouseUp(event) {
    if (isFromOwnHost(event)) return;
    checkSpaNavigation();
    const rawNode = getEventTarget(event);
    if (rawNode && isPrivateContextBranch(rawNode)) { resetRuntimeState(); return; }
    const directTarget = resolveEditableTarget(rawNode);
    if (!directTarget) {
      const activeFallback = resolveEditableTarget(getDeepActiveElement());
      if (activeFallback && isExtensionActiveOnSite(activeFallback.el)) {
        lastAutocorrect = null;
        lastAcceptedSuggestion = null;
        editorFrame(() => {
          if (isTargetFocused(activeFallback) && isExtensionActiveOnSite(activeFallback.el)) {
            if (!updateSelectionToolbar(activeFallback)) {
              hidePopup();
            }
          } else {
            hidePopup();
            hideSelectionToolbar();
          }
        });
        return;
      }
      hidePopup();
      hideSelectionToolbar();
      return;
    }

    const target = directTarget;
    if (!isExtensionActiveOnSite(target.el)) {
      hidePopup();
      hideSelectionToolbar();
      return;
    }

    lastAutocorrect = null;
    lastAcceptedSuggestion = null;
    editorFrame(() => {
      if (isTargetFocused(target) && isExtensionActiveOnSite(target.el)) {
        if (updateSelectionToolbar(target)) {
          return;
        }
        updateForTarget(target, { ignoreDismissed: true });
      }
    });
  }

  function handleFocusOut(event) {
    if (isFromOwnHost(event)) return;
    pendingContinuation = null;
    finishSuggestionView('closed');
    composing = false;
    if (suggestionContext) hidePopup(true);
    editorFrame(() => {
      const activeFocused = activeTarget && isTargetFocused(activeTarget);
      const selFocused = selToolbarTarget && isTargetFocused(selToolbarTarget);
      if (!selFocused) {
        hideSelectionToolbar();
      }
      if (!activeFocused) {
        if (!selFocused) resetContextPrivacyState();
        if (!selFocused) stopWatchingTargetAttributes();
        latestRequestId += 1;
        layoutEpoch += 1;
        latestAutocorrectRequestId += 1;
        pendingAutoTrigger = null;
        mirrorStyleCache = null;
        dismissedSignature = null;
        lastAutocorrect = null;
        lastAcceptedSuggestion = null;
        flushClientLatency();
        flushTypingStats(true);
        hideAutocorrectToast(true);
        hidePopup();
      }
    });
  }

  function handleImmediateDismiss() {
    if (performance.now() < ignoreScrollUntil) return;
    latestRequestId += 1;
    layoutEpoch += 1;
    latestAutocorrectRequestId += 1;
    pendingAutoTrigger = null;
    hidePopup(true);
    hideAutocorrectToast(true);
    hideSelectionToolbar(true);
  }

  function isInternalTargetScroll(scrollTarget) {
    if (!scrollTarget || scrollTarget === document || scrollTarget === window) return false;
    if (scrollTarget === document.documentElement || scrollTarget === document.body) return false;
    if (scrollTarget.nodeType !== 1) return false;
    const matchesEl = (el) =>
      Boolean(el && (el === scrollTarget || (typeof el.contains === 'function' && el.contains(scrollTarget))));
    if (matchesEl(activeTarget && activeTarget.el) ||
        matchesEl(selToolbarTarget && selToolbarTarget.el) ||
        matchesEl(pendingAutoTrigger && pendingAutoTrigger.el)) return true;
    // Typing into an overflowing editor may scroll it before the first
    // response paints (activeTarget is not assigned yet). A Ghost ancestor
    // can also scroll back into view just as a new query starts. Preserve
    // only the still-current query for the relevant editor/ancestor; popup
    // positioning still recomputes clipping from the live geometry.
    const queryEl = suggestionTarget && suggestionTarget.el;
    if (!queryEl || !suggestionContext) return false;
    let relevant = matchesEl(queryEl);
    if (!relevant && settings.popupLayout === 'ghost') {
      for (let node = ghostParent(queryEl); node; node = ghostParent(node)) {
        if (node === scrollTarget) { relevant = true; break; }
      }
    }
    return relevant && suggestionContext();
  }

  let ghostObserver = null;
  let ghostStyleObserver = null;
  let ghostField = null;
  const ghostRoots = [];

  function stopWatchingGhostGeometry() {
    ghostObserver?.disconnect();
    ghostObserver = null;
    ghostStyleObserver?.disconnect();
    ghostStyleObserver = null;
    ghostField = null;
    for (const root of ghostRoots) root.removeEventListener?.('scroll', handleScrollEvent, true);
    ghostRoots.length = 0;
  }

  function watchGhostGeometry(el) {
    if (ghostField === el) return;
    stopWatchingGhostGeometry();
    ghostField = el;
    if (typeof ResizeObserver === 'function') {
      const reposition = () => {
        if (ghostField === el && isOpen) {
          mirrorStyleCache = null;
          scheduleReposition();
        }
      };
      ghostObserver = new ResizeObserver(reposition);
      ghostObserver.observe(el);
      // An ancestor may clip the caret or change CSS zoom without resizing
      // the editor's own content box. Only observe while Ghost is open.
      ghostStyleObserver = new MutationObserver(reposition);
      for (let node = ghostParent(el); node; node = ghostParent(node)) {
        ghostObserver.observe(node);
        ghostStyleObserver.observe(node, {attributes:true, attributeFilter:['style','class']});
      }
    }
    // Element scroll events do not cross a shadow boundary.
    for (let root = el.getRootNode?.(); root?.host; root = root.host.getRootNode()) {
      root.addEventListener('scroll', handleScrollEvent, {capture:true, passive:true});
      ghostRoots.push(root);
    }
  }

  function scheduleReposition() {
    if (scrollRepositionRaf || typeof requestAnimationFrame !== 'function') return;
    let ran = false;
    const id = editorFrame(() => {
      ran = true;
      scrollRepositionRaf = 0;
      if (isOpen && activeTarget && isTargetFocused(activeTarget)) {
        positionPopup(activeTarget, null);
      }
      if (selToolbarOpen && selToolbarTarget && isTargetFocused(selToolbarTarget)) {
        updateSelectionToolbar(selToolbarTarget);
      }
    });
    if (!ran) scrollRepositionRaf = id || 0;
  }

  function handleScrollEvent(event) {
    if (!ghostField && performance.now() < ignoreScrollUntil) return;
    const scrollTarget = event ? getEventTarget(event) || event.target : null;
    if (isInternalTargetScroll(scrollTarget) || (ghostField && scrollTarget?.nodeType === 1)) {
      scheduleReposition();
      return;
    }

    latestRequestId += 1;
    if (
      !pendingAutoTrigger ||
      !isTargetFocused({ kind: pendingAutoTrigger.kind, el: pendingAutoTrigger.el })
    ) {
      layoutEpoch += 1;
      latestAutocorrectRequestId += 1;
      pendingAutoTrigger = null;
    }
    hidePopup(true);
    hideAutocorrectToast(true);
    hideSelectionToolbar(true);
  }

  function handleCompositionEnd(event) {
    composing = false;
    const session = speedComposition;
    speedComposition = null;
    if (event.isTrusted === false || isProgrammaticEdit) return;
    if (isFromOwnHost(event)) return;
    const rawNode = getEventTarget(event);
    const target = resolveEventEditableTarget(rawNode);
    if (!target || !isExtensionActiveOnSite(target.el)) return;
    if (session && session.el === target.el && event.data) {
      recordManualEdit(target, session.start, session.selected, event.data);
    }
    // Firefox may deliver the final non-composing input after compositionend.
    // Its request supersedes this fallback, so only one query enters the queue.
    refreshAfterRender(target);
  }

  function activateRuntime() {
    if (runtimeActivated) return;
    runtimeActivated = true;
    initSettingsSync();
    if (typeof document.removeEventListener === 'function') {
      document.removeEventListener('focusin', handleFocusInBootstrap, true);
      document.removeEventListener('input', handleInputBootstrap, true);
    }
    function listen(source, event, callback, options) {
      source?.addEventListener?.(event, e => {
        if (settingsReady) callback(e);
        else if (checkingDisclosure && event === 'input') pendingPolicyRefresh = true;
      }, options);
    }
    listen(document, 'focusin', (event) => {
      if (isFromOwnHost(event)) return;
      checkSpaNavigation();
      const rawNode = getEventTarget(event);
      const target = resolveEventEditableTarget(rawNode);
      if (target && isExtensionActiveOnSite(target.el)) {
        if (contextScopeEl !== target.el) resetContextPrivacyState(target.el);
        watchTargetAttributes(target.el);
      } else {
        resetRuntimeState();
      }
    }, true);
    listen(document, 'beforeinput', captureSpeedBefore, true);
    listen(document, 'beforeinput', captureContinuation, true);
    listen(document, 'beforeinput', handlePreviewInput, true);
    listen(document, 'input', handleInput, true);
    listen(document, 'compositionstart', event => {
      if (event.isTrusted === false) return;
      captureContinuation(event);
      captureSpeedBefore(event);
      speedComposition = speedBefore;
      speedBefore = null;
      composing = true;
      latestRequestId += 1;
      latestAutocorrectRequestId += 1;
      pendingAutoTrigger = null;
      hidePopup(true);
    }, true);
    listen(document, 'selectionchange', () => {
      if (isProgrammaticEdit || !suggestionContext || suggestionContext()) return;
      hidePopup(true);
      // ProseMirror may also replace the text node during reconciliation.
      // Never reuse a reply bound to the detached node. Query the new range.
      const el = getDeepActiveElement();
      if (!composing && el?.classList?.contains('ProseMirror')) {
        const sel = getSelectionForNode(el);
        if (sel?.rangeCount && sel.isCollapsed && el.contains(sel.focusNode) &&
            sel.focusNode.nodeType === 1 && editorRange(el, sel).startContainer.nodeType === 3) {
          refreshAfterRender({kind:'contenteditable', el});
        }
      }
    }, true);
    listen(document, 'compositionend', handleCompositionEnd, true);
    listen(document, 'keydown', handleKeyDown, true);
    listen(document, 'keyup', handleKeyUp, true);
    listen(document, 'mouseup', handleMouseUp, true);
    listen(document, 'focusout', handleFocusOut, true);
    listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        resetContextPrivacyState();
        lastAutocorrect = null;
        flushClientLatency();
        flushTypingStats(true);
        handleImmediateDismiss();
      }
    });
    // A frozen back/forward-cache page can miss storage notifications.
    window.addEventListener('pagehide', e => { if (e.persisted) stopEditor(); });
    window.addEventListener('pageshow', e => { if (e.persisted) checkDisclosure(); });
    listen(window, 'popstate', checkSpaNavigation);
    listen(window, 'hashchange', checkSpaNavigation);
    try {
      if (typeof navigation !== 'undefined' && navigation && typeof navigation.addEventListener === 'function') {
        listen(navigation, 'currententrychange', checkSpaNavigation);
      }
    } catch (_) {}
    listen(window, 'blur', () => {
      resetContextPrivacyState();
      lastAutocorrect = null;
      lastAcceptedSuggestion = null;
      flushClientLatency();
      flushTypingStats(true);
      handleImmediateDismiss();
    });
    listen(window, 'scroll', handleScrollEvent, { capture: true, passive: true });
    listen(window, 'resize', () => {
      mirrorStyleCache = null;
      if (ghostField) scheduleReposition();
      else handleImmediateDismiss();
    }, { passive: true });
    listen(window.visualViewport, 'resize', scheduleReposition, {passive:true});
    listen(window.visualViewport, 'scroll', scheduleReposition, {passive:true});
    debugLog('Ленивая инициализация: настройки и обработчики ввода активированы при первом фокусе');
  }

  function potentialEditor(el) {
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
      el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');
  }

  function handleFocusInBootstrap(event) {
    if (runtimeActivated || !potentialEditor(getEventTarget(event))) return;
    activateRuntime();
    if (settingsReady) {
      const target = resolveEventEditableTarget(getEventTarget(event));
      if (target && isExtensionActiveOnSite(target.el)) watchTargetAttributes(target.el);
    }
  }

  function handleInputBootstrap(event) {
    if (runtimeActivated) return;
    activateRuntime();
    if (settingsReady) handleInput(event);
    else if (checkingDisclosure) pendingPolicyRefresh = true;
  }

  document.addEventListener('focusin', handleFocusInBootstrap, true);
  document.addEventListener('input', handleInputBootstrap, true);
  if (potentialEditor(getDeepActiveElement())) activateRuntime();
})();
