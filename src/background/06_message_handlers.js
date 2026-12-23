function isIncognitoSender(sender) {
  return Boolean(sender && sender.tab && sender.tab.incognito === true);
}

function isExtensionOwnUrlBg(rawUrl) {
  if (!rawUrl) return false;
  if (/^(?:chrome-extension|moz-extension):\/\//i.test(String(rawUrl))) return true;
  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
    try {
      const base = chrome.runtime.getURL('');
      return Boolean(base && String(rawUrl).startsWith(base));
    } catch (_) {}
  }
  return false;
}

function isIncognitoWebSender(sender) {
  return isIncognitoSender(sender) && !isExtensionOwnUrlBg(sender && sender.url);
}

function getSiteKeyFromUrlBg(rawUrl) {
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

function matchesAnySitePatternBg(siteKey, patterns) {
  if (!siteKey || !Array.isArray(patterns)) return false;
  for (let i = 0; i < patterns.length; i += 1) {
    if (SETTINGS_MOD.matchSitePattern(siteKey, patterns[i])) return true;
  }
  return false;
}

function isSiteKeyAllowedByBgSettings(siteKey) {
  if (!bgSettings.enabled) return false;
  if (bgSettings.siteFilterMode === 'whitelist') {
    if (!siteKey) return false;
    return matchesAnySitePatternBg(siteKey, bgSettings.allowedSites);
  }
  if (siteKey && matchesAnySitePatternBg(siteKey, bgSettings.disabledSites)) {
    return false;
  }
  return true;
}

function evaluateSenderSitePolicy(sender) {
  const tabUrl = sender && sender.tab && typeof sender.tab.url === 'string' ? sender.tab.url : '';
  const frameUrl = sender && typeof sender.url === 'string' ? sender.url : '';
  const isSubframe = Boolean(sender && typeof sender.frameId === 'number' && sender.frameId > 0);
  if (isExtensionOwnUrlBg(tabUrl) || (!tabUrl && isExtensionOwnUrlBg(frameUrl))) {
    return { allowed: true, topAllowed: true, frameAllowed: true, isSubframe };
  }
  const topKey = getSiteKeyFromUrlBg(tabUrl);
  const frameKey = getSiteKeyFromUrlBg(frameUrl);
  if (!topKey && !frameKey) {
    return { allowed: true, topAllowed: true, frameAllowed: true, isSubframe };
  }
  const topAllowed = topKey ? isSiteKeyAllowedByBgSettings(topKey) : true;
  const frameAllowed = frameKey ? isSiteKeyAllowedByBgSettings(frameKey) : topAllowed;
  return {
    allowed: topAllowed && frameAllowed,
    topAllowed,
    frameAllowed,
    isSubframe
  };
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onRemoved && typeof chrome.tabs.onRemoved.addListener === 'function') {
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (typeof tabId === 'number') {
      clearIncognitoScope(`tab:${tabId}`);
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    return false;
  }
  const incognito = isIncognitoSender(sender);
  const incognitoWeb = isIncognitoWebSender(sender);
  const incognitoOverrides = incognito ? getIncognitoOverrides(sender) : null;

  if (message.type === 'T9_GET_SITE_POLICY') {
    loadUserData()
      .then(() => {
        const policy = evaluateSenderSitePolicy(sender);
        sendResponse({
          ok: true,
          allowed: policy.allowed,
          topAllowed: policy.topAllowed,
          frameAllowed: policy.frameAllowed,
          isSubframe: policy.isSubframe,
          incognito
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, allowed: false, topAllowed: false, frameAllowed: false, incognito, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_QUERY') {
    const readyStartedAt = performance.now();
    ensureReady()
      .then(async (index) => {
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', suggestions: [], autocorrect: null, tookMs: 0 });
          return;
        }
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const res = runWithIncognitoOverrides(incognitoOverrides, () =>
          querySuggestions(index, message.prefix, message.limit, {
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
          })
        );
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatencyStage('ready', readyWaitMs, 'T9_QUERY');
          recordUsageLatencyStage('engine', res && res.tookMs, 'T9_QUERY', Boolean(res && res.cached));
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
    const readyStartedAt = performance.now();
    ensureReady()
      .then(async (index) => {
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', autocorrect: null, tookMs: 0 });
          return;
        }
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const res = runWithIncognitoOverrides(incognitoOverrides, () =>
          queryAutocorrectOnly(index, message.word, {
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
          })
        );
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatencyStage('ready', readyWaitMs, 'T9_AUTOCORRECT');
          recordUsageLatencyStage('engine', res && res.tookMs, 'T9_AUTOCORRECT', Boolean(res && res.cached));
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', fixedText: String(message.text || ''), changedCount: 0 });
          return;
        }
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const startedAt = performance.now();
        const result = runWithIncognitoOverrides(incognitoOverrides, () =>
          fixSelectedText(index, message.text, {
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
            typographySpaces: message.typographySpaces,
            typographyQuotes: message.typographyQuotes,
            typographyEllipsis: message.typographyEllipsis,
            typographyDash: message.typographyDash,
            typographyRanges: message.typographyRanges,
            punctuationOnly: Boolean(message.punctuationOnly),
            enabledLanguages: message.enabledLanguages,
            sessionWords: message.sessionWords
          })
        );
        sendResponse({
          ok: true,
          fixedText: result.fixedText,
          changedCount: result.changedCount,
          edits: Array.isArray(result.edits) ? result.edits : [],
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', transliteratedText: String(message.text || ''), changedCount: 0 });
          return;
        }
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
        }
        const startedAt = performance.now();
        const result = runWithIncognitoOverrides(incognitoOverrides, () =>
          ENGINE.transliterateTextToRu(
            index,
            message.text,
            {
              yoMode: message.yoMode,
              hyphenSupport: message.hyphenSupport,
              protectSlang: message.protectSlang
            },
            getEngineContext()
          )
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', startIdx: -1 });
          return;
        }
        const startIdx = runWithIncognitoOverrides(incognitoOverrides, () =>
          findLayoutSwitchStart(
            index,
            String(message.lineText || ''),
            message.layoutDirection
          )
        );
        sendResponse({ ok: true, startIdx });
      })
      .catch((err) => {
        sendResponse({ ok: false, startIdx: -1, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NEXT_WORD') {
    const readyStartedAt = performance.now();
    ensureReady()
      .then(() => {
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', suggestions: [], tookMs: 0 });
          return;
        }
        const res = runWithIncognitoOverrides(incognitoOverrides, () =>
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
        if (!incognito) {
          recordEngineLatency(res && res.tookMs);
          recordUsageLatencyStage('ready', readyWaitMs, 'T9_NEXT_WORD');
          recordUsageLatencyStage('engine', res && res.tookMs, 'T9_NEXT_WORD', Boolean(res && res.cached));
        }
        sendResponse(res);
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, added: false, reason: 'site_disabled' });
          return;
        }
        if (message.source === 'undo' && !bgSettings.learnOnUndo) {
          sendResponse({ ok: false, added: false, reason: 'learn_on_undo_disabled' });
          return;
        }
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, skipped: 'site_disabled' });
          return;
        }
        const actionId = message.actionId ? String(message.actionId) : '';
        if (actionId && (learningActionLedger.has(actionId) || cancelledActionIds.has(actionId))) {
          sendResponse({ ok: true, duplicate: true });
          return;
        }
        const mutations = actionId ? [] : null;
        if (bgSettings.learningEnabled) {
          const tokens = String(message.word || '').trim().split(/\s+/).filter(Boolean);
          let p2 = message.prev2Word || '';
          let p1 = message.prevWord || '';
          for (let i = 0; i < tokens.length; i += 1) {
            const tok = tokens[i];
            recordSelectionBoost(tok, mutations);
            clearDismissalsForWord(tok);
            if (p1) {
              recordBigramPair(p1, tok, mutations);
              if (p2) {
                recordTrigramTriple(p2, p1, tok, mutations);
              }
            }
            p2 = p1;
            p1 = tok;
          }
        }
        if (actionId) {
          storeLearningAction(actionId, mutations);
        }
        if (message.acceptedSuggestion !== false) {
          recordSuggestionAcceptedToStats(message.charsSaved || 0, Date.now());
          recordUsageSuggestionAccepted(message.rank, message.source);
        }
        sendResponse({ ok: true, recordedMutations: mutations ? mutations.length : undefined });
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, recorded: false, reason: 'site_disabled' });
          return;
        }
        if (!message.afterUndo) recordUsageSuggestionDismissed(1);
        if (!bgSettings.learningEnabled) {
          sendResponse({ ok: true, recorded: false, count: 0, key: '', reason: 'learning_disabled' });
          return;
        }
        const res = recordSuggestionDismissal(message.prefix, message.word);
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
        const actionId = message.actionId ? String(message.actionId) : '';
        if (actionId) {
          const rb = rollbackLearningAction(actionId);
          sendResponse({ ok: true, ...rb });
          return;
        }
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, learned: false, skipped: 'site_disabled' });
          return;
        }
        const res = handleCommittedWord(
          index,
          message.word,
          message.prevWord,
          Boolean(message.skipBoostAndBigram),
          {
            prev2Word: message.prev2Word,
            learningEnabled: message.learningEnabled,
            autoLearnThreshold: message.autoLearnThreshold,
            actionId: message.actionId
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
    if (incognitoWeb) {
      sendResponse({ ok: false, added: false, reason: 'incognito' });
      return false;
    }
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        userDict = Object.create(null);
        unknownCounts = Object.create(null);
        rebuildUserDictCache();
        invalidateQueryCache();
        persistUserDictImmediate();
        if (chrome.storage && chrome.storage.local) {
          storageLocalSetAsync({ unknownCounts: {} }, storageResetEpoch).catch(() => {});
        }
        sendResponse({ ok: true, userDict });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_ADD') {
    if (incognitoWeb) {
      const tempRes = addIncognitoIgnoredWord(sender, message.word);
      sendResponse({ ok: tempRes.added, ...tempRes });
      return false;
    }
    ensureReady()
      .then(() => {
        const res = addIgnoredWord(message.word);
        sendResponse({ ok: res.added, ...res, temporary: false, persisted: Boolean(res.added), ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_REMOVE') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        const word = String(message.word || '').trim().toLowerCase();
        delete ignoredWords[word];
        rebuildIgnoredWordsCache();
        invalidateQueryCache();
        if (chrome.storage && chrome.storage.local) {
          storageLocalSetAsync({ ignoredWords: { ...ignoredWords } }, storageResetEpoch).catch(() => {});
        }
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_IGNORED_CLEAR') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        ignoredWords = Object.create(null);
        rebuildIgnoredWordsCache();
        invalidateQueryCache();
        if (chrome.storage && chrome.storage.local) {
          storageLocalSetAsync({ ignoredWords: {} }, storageResetEpoch).catch(() => {});
        }
        sendResponse({ ok: true, ignoredWords });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_NGRAM_REMOVE') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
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
              storageLocalSetAsync({ userTrigrams: nextTris }, storageResetEpoch).catch(() => {});
            }
          }
        } else if (prev && next) {
          flatBigrams.delete(`${prev}\t${next}`);
          const nextBis = serializeBigrams();
          rebuildBigramCache(nextBis);
          invalidateQueryCache();
          if (chrome.storage && chrome.storage.local) {
            storageLocalSetAsync({ userBigrams: nextBis }, storageResetEpoch).catch(() => {});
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(() => {
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        flatTrigrams = new Map();
        trigramsByPair = new Map();
        invalidateQueryCache();
        if (chrome.storage && chrome.storage.local) {
          storageLocalSetAsync({ userBigrams: [], userTrigrams: [] }, storageResetEpoch).catch(() => {});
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, entry: null, skipped: 'site_disabled' });
          return;
        }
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
    ensureReady()
      .then(() => {
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({
            ok: false,
            adaptive: { suppressedNow: false, undoCount: 0, key: '' },
            skipped: 'site_disabled'
          });
          return;
        }
        const targetId = message.id ? String(message.id) : '';
        const actionId = message.actionId ? String(message.actionId) : targetId;
        if ((targetId && isAutocorrectUndoDuplicate(targetId)) || (actionId && isAutocorrectUndoDuplicate(actionId))) {
          sendResponse({
            ok: false,
            duplicate: true,
            rolledBack: false,
            adaptive: getCurrentAdaptiveState(message.original, message.replaced)
          });
          return;
        }
        if (targetId) markUndoIdProcessed(targetId);
        if (actionId && actionId !== targetId) markUndoIdProcessed(actionId);

        const updated = markAutocorrectLogUndone(
          targetId,
          message.original,
          message.replaced,
          message.reason
        );
        const rollbackRes = actionId ? rollbackLearningAction(actionId) : { rolledBack: false, revertedCount: 0 };
        const adaptive =
          bgSettings.adaptiveAutocorrect !== false
            ? recordAutocorrectUndoAdaptive(message.original, message.replaced)
            : { suppressedNow: false, undoCount: 0, key: '' };
        sendResponse({
          ok: updated || Boolean(rollbackRes.rolledBack),
          rolledBack: Boolean(rollbackRes.rolledBack),
          revertedCount: rollbackRes.revertedCount || 0,
          adaptive
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_SUPPRESS_AUTOCORRECT') {
    if (incognitoWeb) {
      const tempSup = addIncognitoSuppressedAutocorrect(
        sender,
        message.original,
        message.replaced,
        message.mode
      );
      sendResponse({
        ok: Boolean(tempSup),
        key: tempSup ? tempSup.key : '',
        temporary: true,
        persisted: false,
        scope: 'incognito'
      });
      return false;
    }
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
          temporary: false,
          persisted: Boolean(res),
          suppressedAutocorrects: { ...suppressedAutocorrects }
        });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_UNSUPPRESS_AUTOCORRECT') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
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
    if (!incognito && evaluateSenderSitePolicy(sender).allowed) {
      if (Array.isArray(message.entries)) {
        for (let i = 0; i < message.entries.length; i += 1) {
          const item = message.entries[i];
          if (!item || typeof item !== 'object') continue;
          const stage = item.stage === 'render' ? 'render' : 'client';
          const ms = Number(item.ms);
          if (!Number.isFinite(ms) || ms < 0 || ms >= 60000) continue;
          if (stage === 'client') recordE2ELatency(ms);
          recordUsageLatencyStage(stage, ms, item.msgType);
        }
      } else if (Array.isArray(message.samples)) {
        for (let i = 0; i < message.samples.length; i += 1) {
          recordE2ELatency(message.samples[i]);
          recordUsageLatencyStage('client', message.samples[i], message.msgType);
        }
      } else if (typeof message.sumMs === 'number' && typeof message.count === 'number' && message.count > 0) {
        // Агрегат среднего НЕ помещается в перцентильную гистограмму (D3: исключить искажение p50/p95).
        if (Number.isFinite(message.sumMs) && message.sumMs >= 0) {
          e2eLatencySumMs += message.sumMs;
          e2eLatencyCount += message.count;
        }
      } else if (typeof message.ms === 'number') {
        const stage = message.stage === 'render' ? 'render' : 'client';
        if (stage === 'client') recordE2ELatency(message.ms);
        recordUsageLatencyStage(stage, message.ms, message.msgType);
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
      .then(async () => {
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, skipped: 'site_disabled' });
          return;
        }
        const kind = String(message.kind || '');
        if (kind === 'suggestion_view') {
          recordSuggestionView(message.surface, message.event);
        } else if (kind === 'suggestion_shown') {
          recordUsageSuggestionShown(message.count || 1);
        } else if (kind === 'suggestion_accepted') {
          recordUsageSuggestionAccepted(message.rank, message.source);
        } else if (kind === 'suggestion_dismissed') {
          recordUsageSuggestionDismissed(message.count || 1);
        } else if (kind === 'snippet_applied') {
          recordUsageAutocorrectApplied(message.id || '', 'snippet', true);
        } else if (kind === 'snippet_undone') {
          recordUsageAutocorrectUndone(message.id || '', 'snippet', true);
        } else if (kind === 'punctuation_applied') {
          recordUsageAutocorrectApplied(message.id || '', 'punctuation', false);
        } else if (kind === 'punctuation_undone') {
          const rec = recentAutocorrectMetricMap.get(message.id);
          if (recordUsageAutocorrectUndone(message.id || '', 'punctuation', false) &&
              rec && rec.type === 'punctuation') await countPunctuationUndo(message.rule);
        } else if (kind === 'punctuation_late_edit') {
          recordUsageAutocorrectLateEdit(message.id || '', 'punctuation', '', '');
        } else if (kind === 'autocorrect_late_edit') {
          const row = message.id && autocorrectLog.find(item => item.id === message.id);
          if ((!row || (!row.undoneByBackspace && !row.lateEdited)) &&
              recordUsageAutocorrectLateEdit(message.id || '', message.reason, '', '') && row) {
            row.lateEdited = true;
            await persistAutocorrectLog();
          }
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_CLEAR_USAGE_METRICS') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        resetUsageMetricsState();
        await persistUsageMetricsImmediate();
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
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, skipped: 'site_disabled' });
          return;
        }
        if (message.speed) recordTypingSpeed(message.speed);
        if (bgSettings.typingSpeedEnabled && Array.isArray(message.speedBursts)) {
          for (let i = 0; i < message.speedBursts.length; i += 1) {
            const b = message.speedBursts[i];
            if (b && typeof b === 'object') {
              recordSpeedBurstToStats(b.chars, b.durationMs, b.at);
            }
          }
        }
        if (bgSettings.typingSpeedEnabled && typeof message.chars === 'number' && typeof message.durationMs === 'number') {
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    loadUserData()
      .then(async () => {
        typingStats = createEmptyTypingStats();
        resetUsageMetricsState();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        await persistTypingStatsImmediate();
        await persistUsageMetricsImmediate();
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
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
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        cancelAllPendingPersistTimers();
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
        autocorrectLog = [];
        typingStats = createEmptyTypingStats();
        resetUsageMetricsState();
        learningActionLedger.clear();
        undoneActionIds.clear();
        cancelledActionIds.clear();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        engineLatencySumMs = 0;
        engineLatencyCount = 0;
        e2eLatencySumMs = 0;
        e2eLatencyCount = 0;
        invalidateQueryCache();
        pendingSelfTypingStatsWrites += 1;
        pendingSelfUsageMetricsWrites += 1;
        try {
          await storageLocalSetAsync(
            {
              userBoosts: {},
              userBoostTimestamps: {},
              unknownCounts: {},
              userBigrams: [],
              userTrigrams: [],
              suggestionDismissals: {},
              autocorrectLog: [],
              punctuationUndoCounts: {},
              typingStats: serializeTypingStats(),
              usageMetrics: serializeUsageMetrics()
            },
            storageResetEpoch
          );
        } finally {
          pendingSelfTypingStatsWrites = Math.max(0, pendingSelfTypingStatsWrites - 1);
          pendingSelfUsageMetricsWrites = Math.max(0, pendingSelfUsageMetricsWrites - 1);
        }
        sendResponse({ ok: true });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_FULL_RESET') {
    if (incognitoWeb) {
      sendResponse({ ok: false, reason: 'incognito' });
      return false;
    }
    ensureReady()
      .then(async () => {
        const res = await performFullReset();
        sendResponse(res);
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
