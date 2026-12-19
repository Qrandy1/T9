function isIncognitoSender(sender) {
  return Boolean(sender && sender.tab && sender.tab.incognito === true);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    return false;
  }
  const incognito = isIncognitoSender(sender);

  if (message.type === 'T9_QUERY') {
    ensureReady()
      .then(async (index) => {
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const res = querySuggestions(index, message.prefix, message.limit, {
          prevWord: message.prevWord,
          prev2Word: message.prev2Word,
          prev3Word: message.prev3Word,
          prev4Word: message.prev4Word,
          leftContext: message.leftContext,
          prevPunct: message.prevPunct,
          prevClauseWord: message.prevClauseWord,
          isBOS: message.isBOS,
          sessionWords: message.sessionWords,
          fullWord: message.fullWord,
          topicWords: message.topicWords,
          allowAutocorrect: message.allowAutocorrect,
          allowTypos: message.allowTypos,
          allowLayout: message.allowLayout,
          autoYo: message.autoYo,
          yoMode: message.yoMode,
          minAutocorrectLength: message.minAutocorrectLength,
          aggressiveness: message.aggressiveness,
          keyboardProximity: message.keyboardProximity,
          adaptiveAutocorrect: message.adaptiveAutocorrect,
          hyphenSupport: message.hyphenSupport,
          ignoreUppercase: message.ignoreUppercase,
          protectSlang: message.protectSlang,
          translitSuggestions: message.translitSuggestions,
          semanticRerank: message.semanticRerank,
          neuralRerank: message.neuralRerank,
          siteHost: message.siteHost,
          siteStyleAdaptation: message.siteStyleAdaptation,
          ghostCompose: message.ghostCompose,
          priorityLanguage: message.priorityLanguage,
          layoutDirection: message.layoutDirection,
          nowMs: message.nowMs,
          disabledScorers: message.disabledScorers
        });
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatency(res && res.tookMs);
        }
        debugLog('T9_QUERY', message.prefix, '-> suggestions:', res.suggestions, 'autocorrect:', res.autocorrect);
        sendResponse(res);
      })
      .catch((err) => {
        debugError('Ошибка поиска:', err);
        sendResponse({ ok: false, suggestions: [], autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_AUTOCORRECT') {
    ensureReady()
      .then(async (index) => {
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const res = queryAutocorrectOnly(index, message.word, {
          prevWord: message.prevWord,
          prev2Word: message.prev2Word,
          prev3Word: message.prev3Word,
          prev4Word: message.prev4Word,
          leftContext: message.leftContext,
          prevPunct: message.prevPunct,
          prevClauseWord: message.prevClauseWord,
          isBOS: message.isBOS,
          sessionWords: message.sessionWords,
          topicWords: message.topicWords,
          allowTypos: message.allowTypos,
          allowLayout: message.allowLayout,
          autoYo: message.autoYo,
          yoMode: message.yoMode,
          minAutocorrectLength: message.minAutocorrectLength,
          aggressiveness: message.aggressiveness,
          keyboardProximity: message.keyboardProximity,
          adaptiveAutocorrect: message.adaptiveAutocorrect,
          hyphenSupport: message.hyphenSupport,
          ignoreUppercase: message.ignoreUppercase,
          protectSlang: message.protectSlang,
          translitSuggestions: message.translitSuggestions,
          semanticRerank: message.semanticRerank,
          neuralRerank: message.neuralRerank,
          siteHost: message.siteHost,
          siteStyleAdaptation: message.siteStyleAdaptation,
          ghostCompose: message.ghostCompose,
          priorityLanguage: message.priorityLanguage,
          layoutDirection: message.layoutDirection,
          nowMs: message.nowMs,
          disabledScorers: message.disabledScorers
        });
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatency(res && res.tookMs);
        }
        debugLog('T9_AUTOCORRECT', message.word, '->', res.autocorrect, res.autocorrectReason);
        sendResponse(res);
      })
      .catch((err) => {
        sendResponse({ ok: false, autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_FIX_SELECTION') {
    ensureReady()
      .then(async (index) => {
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const startedAt = performance.now();
        const result = fixSelectedText(index, message.text, {
          allowTypos: message.allowTypos,
          allowLayout: message.allowLayout,
          autoYo: message.autoYo,
          yoMode: message.yoMode,
          minAutocorrectLength: message.minAutocorrectLength,
          aggressiveness: message.aggressiveness,
          keyboardProximity: message.keyboardProximity,
          adaptiveAutocorrect: message.adaptiveAutocorrect,
          hyphenSupport: message.hyphenSupport,
          ignoreUppercase: message.ignoreUppercase,
          ignoreWordsWithDigits: message.ignoreWordsWithDigits,
          protectSlang: message.protectSlang,
          translitSuggestions: message.translitSuggestions,
          semanticRerank: message.semanticRerank,
          neuralRerank: message.neuralRerank,
          siteHost: message.siteHost,
          siteStyleAdaptation: message.siteStyleAdaptation,
          ghostCompose: message.ghostCompose,
          priorityLanguage: message.priorityLanguage,
          layoutDirection: message.layoutDirection,
          smartRussianCommas: message.smartRussianCommas,
          sessionWords: message.sessionWords
        });
        sendResponse({
          ok: true,
          fixedText: result.fixedText,
          changedCount: result.changedCount,
          tookMs: performance.now() - startedAt
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, fixedText: String(message.text || ''), changedCount: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_TRANSLIT_SELECTION') {
    ensureReady()
      .then(async (index) => {
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const startedAt = performance.now();
        const result = ENGINE.transliterateTextToRu(
          index,
          message.text,
          {
            yoMode: message.yoMode,
            hyphenSupport: message.hyphenSupport,
            protectSlang: message.protectSlang
          },
          getEngineContext()
        );
        sendResponse({
          ok: true,
          transliteratedText: result.transliteratedText,
          changedCount: result.changedCount,
          tookMs: performance.now() - startedAt
        });
      })
      .catch((err) => {
        sendResponse({
          ok: false,
          transliteratedText: String(message.text || ''),
          changedCount: 0,
          error: String(err)
        });
      });
    return true;
  }

  if (message.type === 'T9_FIND_LAYOUT_SPAN') {
    ensureReady()
      .then((index) => {
        const startIdx = findLayoutSwitchStart(
          index,
          String(message.lineText || ''),
          message.layoutDirection
        );
        sendResponse({ ok: true, startIdx });
      })
      .catch((err) => {
        sendResponse({ ok: false, startIdx: -1, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NEXT_WORD') {
    ensureReady()
      .then(() => {
        sendResponse(
          queryNextWordSuggestions(
            message.prevWord,
            message.limit,
            message.prev2Word,
            message.topicWords,
            message.semanticRerank,
            {
              prev3Word: message.prev3Word,
              prev4Word: message.prev4Word,
              leftContext: message.leftContext,
              prevPunct: message.prevPunct,
              prevClauseWord: message.prevClauseWord,
              isBOS: message.isBOS,
              sessionWords: message.sessionWords,
              neuralRerank: message.neuralRerank,
              siteHost: message.siteHost,
              siteStyleAdaptation: message.siteStyleAdaptation,
              ghostCompose: message.ghostCompose,
              nowMs: message.nowMs,
              disabledScorers: message.disabledScorers
            }
          )
        );
      })
      .catch((err) => {
        sendResponse({ ok: false, suggestions: [], tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_LEARN_WORD') {
    if (incognito) {
      sendResponse({ ok: false, added: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        const res = addWordToUserDict(message.word, message.source || 'undo', !bgSettings.ignoreWordsWithDigits);
        sendResponse({ ok: res.added, ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_RECORD_SELECTION') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        const tokens = String(message.word || '').trim().split(/\s+/).filter(Boolean);
        let p2 = message.prev2Word || '';
        let p1 = message.prevWord || '';
        for (let i = 0; i < tokens.length; i += 1) {
          const tok = tokens[i];
          recordSelectionBoost(tok);
          clearDismissalsForWord(tok);
          if (p1) {
            recordBigramPair(p1, tok);
            if (p2) {
              recordTrigramTriple(p2, p1, tok);
            }
          }
          p2 = p1;
          p1 = tok;
        }
        if (message.acceptedSuggestion !== false) {
          recordSuggestionAcceptedToStats(message.charsSaved || 0, Date.now());
          recordUsageSuggestionAccepted(message.rank, message.source);
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_RECORD_DISMISSAL') {
    if (incognito) {
      sendResponse({ ok: false, recorded: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(() => {
        const res = recordSuggestionDismissal(message.prefix, message.word);
        recordUsageSuggestionDismissed(1);
        sendResponse({ ok: Boolean(res && res.recorded), ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_ROLLBACK_SELECTION') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        rollbackSelectionLearning(message.word, message.prevWord, message.prev2Word);
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_COMMIT_WORD') {
    if (incognito) {
      sendResponse({ ok: true, learned: false, skipped: 'incognito' });
      return false;
    }
    ensureReady()
      .then((index) => {
        const res = handleCommittedWord(
          index,
          message.word,
          message.prevWord,
          Boolean(message.skipBoostAndBigram),
          {
            prev2Word: message.prev2Word,
            learningEnabled: message.learningEnabled,
            autoLearnThreshold: message.autoLearnThreshold
          }
        );
        sendResponse({ ok: true, ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_ADD') {
    ensureReady()
      .then(() => {
        const res = addWordToUserDict(message.word, 'manual', !bgSettings.ignoreWordsWithDigits || Boolean(message.allowDigits));
        sendResponse({ ok: res.added, ...res, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_BULK_ADD') {
    ensureReady()
      .then(() => {
        const rawList = Array.isArray(message.words) ? message.words : [];
        let addedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const allowDigits = !bgSettings.ignoreWordsWithDigits || Boolean(message.allowDigits);
        for (let i = 0; i < rawList.length; i += 1) {
          const w = String(rawList[i] || '').trim().toLowerCase();
          if (!w) continue;
          if (!isLearnableWord(w, allowDigits) || isIgnoredWord(w)) {
            skippedCount += 1;
            continue;
          }
          const existing = userDict[w];
          if (existing) {
            existing.count = (Number(existing.count) || 1) + 1;
            existing.addedAt = Date.now();
            updatedCount += 1;
          } else {
            userDict[w] = { word: w, count: 1, source: 'bulk', addedAt: Date.now() };
            addedCount += 1;
          }
        }
        rebuildUserDictCache();
        invalidateQueryCache();
        persistUserDictImmediate();
        sendResponse({ ok: true, addedCount, updatedCount, skippedCount, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_REMOVE') {
    ensureReady()
      .then(() => {
        const word = String(message.word || '').trim().toLowerCase();
        delete userDict[word];
        rebuildUserDictCache();
        invalidateQueryCache();
        persistUserDictImmediate();
        sendResponse({ ok: true, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_USER_DICT_CLEAR') {
    ensureReady()
      .then(() => {
        userDict = Object.create(null);
        unknownCounts = Object.create(null);
        rebuildUserDictCache();
        invalidateQueryCache();
        persistUserDictImmediate();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ unknownCounts: {} });
        }
        sendResponse({ ok: true, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_ADD') {
    ensureReady()
      .then(() => {
        const res = addIgnoredWord(message.word);
        sendResponse({ ok: res.added, ...res, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_REMOVE') {
    ensureReady()
      .then(() => {
        const word = String(message.word || '').trim().toLowerCase();
        delete ignoredWords[word];
        rebuildIgnoredWordsCache();
        invalidateQueryCache();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ ignoredWords: { ...ignoredWords } });
        }
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_CLEAR') {
    ensureReady()
      .then(() => {
        ignoredWords = Object.create(null);
        rebuildIgnoredWordsCache();
        invalidateQueryCache();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ ignoredWords: {} });
        }
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NGRAM_REMOVE') {
    ensureReady()
      .then(() => {
        const kind = message.kind === 'trigram' ? 'trigram' : 'bigram';
        const prev = String(message.prev || '').trim().toLowerCase();
        const prev2 = String(message.prev2 || '').trim().toLowerCase();
        const next = String(message.next || '').trim().toLowerCase();

        if (kind === 'trigram') {
          if (prev2 && prev && next) {
            flatTrigrams.delete(`${prev2}\t${prev}\t${next}`);
            const nextTris = serializeTrigrams();
            rebuildTrigramCache(nextTris);
            invalidateQueryCache();
            if (chrome.storage && chrome.storage.local) {
              chrome.storage.local.set({ userTrigrams: nextTris });
            }
          }
        } else if (prev && next) {
          flatBigrams.delete(`${prev}\t${next}`);
          const nextBis = serializeBigrams();
          rebuildBigramCache(nextBis);
          invalidateQueryCache();
          if (chrome.storage && chrome.storage.local) {
            chrome.storage.local.set({ userBigrams: nextBis });
          }
        }
        sendResponse({ ok: true, userBigrams: serializeBigrams(), userTrigrams: serializeTrigrams() });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NGRAMS_CLEAR') {
    ensureReady()
      .then(() => {
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        flatTrigrams = new Map();
        trigramsByPair = new Map();
        invalidateQueryCache();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ userBigrams: [], userTrigrams: [] });
        }
        sendResponse({ ok: true, userBigrams: [], userTrigrams: [] });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_LOG_AUTOCORRECT') {
    if (incognito) {
      sendResponse({ ok: false, entry: null, skipped: 'incognito' });
      return false;
    }
    loadUserData()
      .then(() => {
        const record = appendAutocorrectLog(message);
        sendResponse({ ok: Boolean(record), entry: record });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_MARK_AUTOCORRECT_UNDO') {
    if (incognito) {
      sendResponse({
        ok: false,
        adaptive: { suppressedNow: false, undoCount: 0, key: '' },
        skipped: 'incognito'
      });
      return false;
    }
    loadUserData()
      .then(() => {
        const updated = markAutocorrectLogUndone(
          message.id,
          message.original,
          message.replaced,
          message.reason
        );
        const adaptive =
          bgSettings.adaptiveAutocorrect !== false
            ? recordAutocorrectUndoAdaptive(message.original, message.replaced)
            : { suppressedNow: false, undoCount: 0, key: '' };
        sendResponse({ ok: updated, adaptive });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_SUPPRESS_AUTOCORRECT') {
    loadUserData()
      .then(() => {
        const res = addSuppressedAutocorrect(
          message.original,
          message.replaced,
          message.mode,
          message.source
        );
        sendResponse({
          ok: Boolean(res),
          key: res ? res.key : '',
          suppressedAutocorrects: { ...suppressedAutocorrects }
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_UNSUPPRESS_AUTOCORRECT') {
    loadUserData()
      .then(() => {
        const removed = removeSuppressedAutocorrect(message.key, message.original);
        sendResponse({
          ok: true,
          removed,
          suppressedAutocorrects: { ...suppressedAutocorrects }
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS') {
    loadUserData()
      .then(() => {
        suppressedAutocorrects = Object.create(null);
        rebuildSuppressedAutocorrectsCache();
        invalidateQueryCache();
        persistSuppressedAutocorrects();
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_AUTOCORRECT_LOG') {
    loadUserData()
      .then(() => {
        autocorrectLog = [];
        persistAutocorrectLog();
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_REPORT_LATENCY') {
    if (!incognito) {
      if (Array.isArray(message.samples)) {
        for (let i = 0; i < message.samples.length; i += 1) {
          recordE2ELatency(message.samples[i]);
          recordUsageLatency(message.samples[i]);
        }
      } else if (typeof message.sumMs === 'number' && typeof message.count === 'number' && message.count > 0) {
        if (Number.isFinite(message.sumMs) && message.sumMs >= 0) {
          e2eLatencySumMs += message.sumMs;
          e2eLatencyCount += message.count;
          recordUsageLatency(message.sumMs / message.count);
        }
      } else if (typeof message.ms === 'number') {
        recordE2ELatency(message.ms);
        recordUsageLatency(message.ms);
      }
    }
    sendResponse({
      ok: true,
      skipped: incognito ? 'incognito' : undefined,
      avgPingMs: e2eLatencyCount > 0 ? e2eLatencySumMs / e2eLatencyCount : 0,
      pingSampleCount: e2eLatencyCount
    });
    return false;
  }

  if (message.type === 'T9_RECORD_USAGE_EVENT') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    loadUserData()
      .then(() => {
        const kind = String(message.kind || '');
        if (kind === 'suggestion_shown') {
          recordUsageSuggestionShown(message.count || 1);
        } else if (kind === 'suggestion_accepted') {
          recordUsageSuggestionAccepted(message.rank, message.source);
        } else if (kind === 'suggestion_dismissed') {
          recordUsageSuggestionDismissed(message.count || 1);
        } else if (kind === 'snippet_applied') {
          recordUsageAutocorrectApplied(message.id || '', 'snippet', true);
        } else if (kind === 'snippet_undone') {
          recordUsageAutocorrectUndone(message.id || '', 'snippet', true);
        } else if (kind === 'autocorrect_late_edit') {
          recordUsageAutocorrectLateEdit(message.id || '', message.reason, '', '');
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_USAGE_METRICS') {
    loadUserData()
      .then(() => {
        resetUsageMetricsState();
        persistUsageMetricsImmediate();
        sendResponse({ ok: true, usageMetrics: computeUsageMetricsSummary() });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_REPORT_TYPING_STATS') {
    if (incognito) {
      sendResponse({ ok: true, skipped: 'incognito' });
      return false;
    }
    loadUserData()
      .then(() => {
        if (Array.isArray(message.speedBursts)) {
          for (let i = 0; i < message.speedBursts.length; i += 1) {
            const b = message.speedBursts[i];
            if (b && typeof b === 'object') {
              recordSpeedBurstToStats(b.chars, b.durationMs, b.at);
            }
          }
        }
        if (typeof message.chars === 'number' && typeof message.durationMs === 'number') {
          recordSpeedBurstToStats(message.chars, message.durationMs, message.at);
        }
        const sugCount = Math.max(0, Math.min(20, Number(message.suggestionsAccepted) || 0));
        if (sugCount > 0) {
          const perSaved = Math.round((Number(message.charsSaved) || 0) / sugCount);
          for (let i = 0; i < sugCount; i += 1) {
            recordSuggestionAcceptedToStats(perSaved, Date.now());
          }
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_TYPING_STATS') {
    loadUserData()
      .then(() => {
        typingStats = createEmptyTypingStats();
        resetUsageMetricsState();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        persistTypingStatsImmediate();
        persistUsageMetricsImmediate();
        sendResponse({
          ok: true,
          typingStats: computeTypingStatsSummary(),
          usageMetrics: computeUsageMetricsSummary()
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_REMOVE_PERSONAL_KEY_PAIR') {
    loadUserData()
      .then(() => {
        const removed = removePersonalKeyPair(message.typed, message.expected);
        sendResponse({
          ok: true,
          removed,
          personalKeyVersion,
          personalKeyActivePairs: personalKeyPairsCount,
          typingStats: computeTypingStatsSummary(),
          usageMetrics: computeUsageMetricsSummary()
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_STATS') {
    ensureReady()
      .then(() => {
        userBoosts = Object.create(null);
        userBoostTimestamps = Object.create(null);
        rebuildUserBoostsCache();
        unknownCounts = Object.create(null);
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        flatTrigrams = new Map();
        trigramsByPair = new Map();
        suggestionDismissals = Object.create(null);
        dismissalsByPrefix = new Map();
        if (saveDismissalsTimer) {
          clearTimeout(saveDismissalsTimer);
          saveDismissalsTimer = null;
        }
        autocorrectLog = [];
        typingStats = createEmptyTypingStats();
        resetUsageMetricsState();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        if (saveTypingStatsTimer) {
          clearTimeout(saveTypingStatsTimer);
          saveTypingStatsTimer = null;
        }
        engineLatencySumMs = 0;
        engineLatencyCount = 0;
        e2eLatencySumMs = 0;
        e2eLatencyCount = 0;
        invalidateQueryCache();
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({
            userBoosts: {},
            userBoostTimestamps: {},
            unknownCounts: {},
            userBigrams: [],
            userTrigrams: [],
            suggestionDismissals: {},
            autocorrectLog: [],
            typingStats: serializeTypingStats(),
            usageMetrics: serializeUsageMetrics()
          });
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_FULL_RESET') {
    ensureReady()
      .then(() => {
        userDict = Object.create(null);
        ignoredWords = Object.create(null);
        suppressedAutocorrects = Object.create(null);
        userBoosts = Object.create(null);
        userBoostTimestamps = Object.create(null);
        rebuildUserBoostsCache();
        unknownCounts = Object.create(null);
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        flatTrigrams = new Map();
        trigramsByPair = new Map();
        suggestionDismissals = Object.create(null);
        dismissalsByPrefix = new Map();
        if (saveDismissalsTimer) {
          clearTimeout(saveDismissalsTimer);
          saveDismissalsTimer = null;
        }
        autocorrectLog = [];
        typingStats = createEmptyTypingStats();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        if (saveTypingStatsTimer) {
          clearTimeout(saveTypingStatsTimer);
          saveTypingStatsTimer = null;
        }
        engineLatencySumMs = 0;
        engineLatencyCount = 0;
        e2eLatencySumMs = 0;
        e2eLatencyCount = 0;
        resetUsageMetricsState();
        rebuildUserDictCache();
        rebuildIgnoredWordsCache();
        rebuildSuppressedAutocorrectsCache();
        invalidateQueryCache();
        clearIndexSnapshotsIDB().catch(() => {});
        bgSettings = SETTINGS_MOD.mergeSettings({});
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_STATS') {
    const syncAndRespond = async () => {
      await loadUserData();
      if (Array.isArray(message.enabledLanguages)) {
        const requestedIds = REGISTRY.normalizeEnabledLanguages(message.enabledLanguages);
        if (requestedIds.join(',') !== activeLanguageIds.join(',')) {
          await rebuildActiveIndex(requestedIds);
        }
      }
      const idx = await ensureReady();
      if (message.waitSymSpell && idx && idx.symSpellPromise && !idx.symSpellReady) {
        await idx.symSpellPromise;
      }
      return idx;
    };
    syncAndRespond()
      .then((index) => {
        sendResponse({
          ok: true,
          totalWords: index.totalWords,
          ruWords: index.ruWords,
          enWords: index.enWords,
          langCounts: index.langCounts || {},
          enabledLanguages: index.activeLangIds || activeLanguageIds,
          userDictCount: userDictEntries.length,
          ignoredCount: ignoredWordsSet.size,
          boostCount: Object.keys(userBoosts).length,
          bigramCount: flatBigrams.size,
          userTrigramCount: flatTrigrams.size,
          starterBigramKeys: starterBigramsByPrev.size,
          starterTrigramKeys: starterTrigramsByPair.size,
          corpusBigramKeys: corpusNgrams ? corpusNgrams.biKeyCount : 0,
          corpusTrigramKeys: corpusNgrams ? corpusNgrams.triKeyCount : 0,
          corpusBigramPairs: corpusNgrams ? corpusNgrams.biEntryCount : 0,
          corpusTrigramPairs: corpusNgrams ? corpusNgrams.triEntryCount : 0,
          corpusVerbObjKeys: corpusNgrams ? corpusNgrams.voKeyCount : 0,
          corpusVerbObjPairs: corpusNgrams ? corpusNgrams.voEntryCount : 0,
          ngramsBytes: corpusNgramsBytes,
          ngramsLoadedFromCache: corpusNgramsFromCache,
          ngramsLoadMs: corpusNgramsLoadMs,
          ngramsFormatVersion: corpusNgrams ? corpusNgrams.version : 0,
          semanticVectorsCount: semanticEmbeddings ? semanticEmbeddings.totalCount : 0,
          semanticRuVectors: semanticEmbeddings ? semanticEmbeddings.ruCount : 0,
          semanticEnVectors: semanticEmbeddings ? semanticEmbeddings.enCount : 0,
          semanticDim: semanticEmbeddings ? semanticEmbeddings.dim : 0,
          semanticBytes: 0,
          semanticLoadedFromCache: Boolean(semanticEmbeddings && neuralLmFromCache),
          semanticSource: semanticEmbeddings ? (semanticEmbeddings.source || 'neural_lm') : '',
          ruMorphNounCount: ruMorph ? ruMorph.nounLemmaCount : 0,
          ruMorphAdjCount: ruMorph ? ruMorph.adjLemmaCount : 0,
          ruMorphVerbStemCount: ruMorph ? ruMorph.verbStemCount : 0,
          ruMorphExactVerbCount: ruMorph ? ruMorph.exactVerbCount : 0,
          ruMorphParadigmCount: ruMorph ? ruMorph.nounParadigmCount : 0,
          ruMorphBytes,
          ruMorphLoadedFromCache: ruMorphFromCache,
          neuralVocabSize: neuralLm ? neuralLm.vocabSize : 0,
          neuralRuCount: neuralLm ? neuralLm.ruCount : 0,
          neuralEnCount: neuralLm ? neuralLm.enCount : 0,
          neuralDim: neuralLm ? neuralLm.dim : 0,
          neuralLayers: neuralLm ? neuralLm.numLayers : 0,
          neuralBytes: neuralLmBytes,
          neuralLoadedFromCache: neuralLmFromCache,
          neuralLoadMs: neuralLmLoadMs,
          del1Keys: index.delMap.size,
          decompressMs: index.decompressMs,
          loadTimeMs: index.loadTimeMs,
          dictBytes: index.dictBytes || 0,
          dictBytesByLang: index.dictBytesByLang || {},
          loadedFromCache: Boolean(index.loadedFromCache),
          symSpellHotReady: Boolean(index.symSpellHotReady),
          symSpellReady: Boolean(index.symSpellReady),
          symSpellProgress: Number(index.symSpellProgress) || 0,
          symSpellTimeMs: Number(index.symSpellTimeMs) || 0,
          symSpellCpuMs: Number(index.symSpellCpuMs) || 0,
          symSpellWallMs: Number(index.symSpellWallMs) || 0,
          avgEngineMs: engineLatencyCount > 0 ? engineLatencySumMs / engineLatencyCount : 0,
          avgPingMs:
            e2eLatencyCount > 0
              ? e2eLatencySumMs / e2eLatencyCount
              : engineLatencyCount > 0
                ? engineLatencySumMs / engineLatencyCount
                : 0,
          pingSampleCount: e2eLatencyCount,
          engineSampleCount: engineLatencyCount,
          cacheStats: queryCache.getStats(),
          autocorrectLog: autocorrectLog.slice(),
          suppressedAutocorrects: { ...suppressedAutocorrects },
          suppressedCount: suppressedAutocorrectWords.size + suppressedAutocorrectPairs.size,
          dismissalCount: Object.keys(suggestionDismissals).length,
          personalKeyVersion,
          personalKeyActivePairs: personalKeyPairsCount,
          typingStats: computeTypingStatsSummary(),
          usageMetrics: computeUsageMetricsSummary()
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  return false;
});
// Словари загружаются лениво при первом обращении через ensureReady(),
// чтобы корректно переживать сон service worker в Chrome/Edge/Яндекс Браузере.
