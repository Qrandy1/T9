function isIncognitoSender(sender) {
  // Browser-provided sender metadata, not client-supplied message fields.
  return Boolean(
    (sender && (sender.incognito === true || (sender.tab && sender.tab.incognito === true))) ||
    (typeof chrome !== 'undefined' && chrome.extension && chrome.extension.inIncognitoContext === true)
  );
}

function isExtensionOwnUrlBg(rawUrl) {
  if (!rawUrl || typeof chrome === 'undefined' || !chrome.runtime ||
      typeof chrome.runtime.getURL !== 'function') return false;
  try {
    const base = chrome.runtime.getURL('');
    // URL.origin may be "null" for extension schemes; compare the browser-issued
    // extension scheme and authority, including its terminating slash.
    return /^(?:chrome-extension|moz-extension):\/\/[^/]+\/$/i.test(base) &&
      String(rawUrl).startsWith(base);
  } catch (_) {
    return false;
  }
}

function isTrustedAdminSender(sender) {
  return Boolean(sender && isExtensionOwnUrlBg(sender.url) &&
    (!sender.id || !chrome.runtime.id || sender.id === chrome.runtime.id));
}

const PROFILE_ADMIN_TYPES = new Set([
  'T9_STATS', 'T9_USER_DICT_ADD', 'T9_USER_DICT_BULK_ADD',
  'T9_USER_DICT_REMOVE', 'T9_USER_DICT_CLEAR', 'T9_IGNORED_REMOVE',
  'T9_IGNORED_CLEAR', 'T9_NGRAM_REMOVE', 'T9_NGRAMS_CLEAR',
  'T9_UNSUPPRESS_AUTOCORRECT', 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS',
  'T9_CLEAR_AUTOCORRECT_LOG', 'T9_CLEAR_USAGE_METRICS', 'T9_CLEAR_TYPING_STATS',
  'T9_REMOVE_PERSONAL_KEY_PAIR', 'T9_CLEAR_STATS', 'T9_FULL_RESET', 'T9_WORD_STORAGE_POLICY'
]);

const EDITOR_TYPES = new Set([
  'T9_GET_SITE_POLICY', 'T9_QUERY', 'T9_AUTOCORRECT',
  'T9_FIX_SELECTION', 'T9_TRANSLIT_SELECTION', 'T9_FIND_LAYOUT_SPAN',
  'T9_NEXT_WORD', 'T9_LEARN_WORD', 'T9_RECORD_SELECTION',
  'T9_RECORD_DISMISSAL', 'T9_ROLLBACK_SELECTION', 'T9_COMMIT_WORD',
  'T9_IGNORED_ADD', 'T9_LOG_AUTOCORRECT', 'T9_MARK_AUTOCORRECT_UNDO',
  'T9_SUPPRESS_AUTOCORRECT', 'T9_REPORT_LATENCY', 'T9_RECORD_USAGE_EVENT',
  'T9_REPORT_TYPING_STATS'
]);

let profileMaintenanceQueue = Promise.resolve();
let pendingProfileMaintenance = 0;
const inFlightBackgroundMessages = new Set();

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
if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onReplaced && typeof chrome.tabs.onReplaced.addListener === 'function') {
  chrome.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
    if (typeof removedTabId === 'number') clearIncognitoScope(`tab:${removedTabId}`);
  });
}

// Only extension-owned pages can read or administer the full profile. Content
// scripts keep their existing editor operations. Serialize explicit profile edits
// after already-dispatched requests; reject new editor operations while an edit
// is in progress rather than allowing a stale undo/write to resurrect data.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  const admin = PROFILE_ADMIN_TYPES.has(message.type);
  const trusted = isTrustedAdminSender(sender);
  const preference = message.type === 'T9_WORD_STORAGE_POLICY';
  const decisionWrite = message.type === 'T9_DISCLOSURE_CHOOSE' ||
    (preference && Object.hasOwn(message, 'storeOriginalWords'));
  const reset = message.type === 'T9_FULL_RESET';
  if ((admin && !trusted) || (decisionWrite && !isDisclosureWriter(sender)) ||
      (reset && isIncognitoSender(sender))) {
    sendResponse({ ok: false, reason: 'forbidden_sender' });
    return false;
  }
  if (message.type === 'T9_DISCLOSURE_STATE' || (preference && !decisionWrite)) {
    // A storage event can arrive before the writer has finished verification.
    profileMaintenanceQueue.then(readDisclosure)
      .then(d => sendResponse(disclosureState(d, sender)))
      .catch(() => sendResponse({ ok: false, reason: 'disclosure_unavailable' }));
    return true;
  }
  if (!admin && !decisionWrite && !EDITOR_TYPES.has(message.type)) return false;
  const manual = message.type === 'T9_IGNORED_ADD' || message.type === 'T9_SUPPRESS_AUTOCORRECT';
  const editor = !admin && !decisionWrite && !(manual && trusted);
  const maintenance = decisionWrite || (admin && message.type !== 'T9_STATS') ||
    (!isIncognitoWebSender(sender) && manual);
  const blocked = { ok: false, blocked: true, reason: 'disclosure_required', allowed: false };
  const epoch = disclosureEpoch;
  const current = () => !editor || (!disclosureBusy && !disclosureFailed && epoch === disclosureEpoch);

  async function dispatch() {
    if (editor) {
      const d = disclosureSnapshot || await readDisclosure();
      if (!current() || !d || d.mode === 'later' || message.disclosureToken !== d.token ||
          (isIncognitoSender(sender) && !d.privateWindows)) return blocked;
    }
    return new Promise(resolve => {
      if (handleBackgroundMessage(message, sender, result => resolve(current() ? result : blocked), current) === false) {
        resolve({ ok: false, reason: 'unhandled' });
      }
    });
  }

  if (decisionWrite || reset) {
    if (disclosureBusy) {
      sendResponse({ ok: false, reason: 'profile_maintenance' });
      return false;
    }
    disclosureBusy++;
  }
  if (maintenance) {
    pendingProfileMaintenance++;
    profileMaintenanceQueue = profileMaintenanceQueue.then(async () => {
      try {
        if (decisionWrite) return await changeDisclosure(message, sender);
        await Promise.allSettled([...inFlightBackgroundMessages]);
        await waitForProfileStorageWrites();
        return await dispatch();
      } catch (_) {
        return { ok: false, error: 'Profile operation failed' };
      } finally {
        if (decisionWrite || reset) disclosureBusy--;
        pendingProfileMaintenance--;
      }
    });
    profileMaintenanceQueue.then(sendResponse).catch(() => {});
    return true;
  }
  if (pendingProfileMaintenance) {
    sendResponse({ ok: false, reason: 'profile_maintenance' });
    return false;
  }
  const pending = dispatch().catch(() => blocked);
  inFlightBackgroundMessages.add(pending);
  pending.then(result => {
    inFlightBackgroundMessages.delete(pending);
    sendResponse(result);
  }).catch(() => {});
  return true;
});

function handleBackgroundMessage(message, sender, sendResponse, current) {
  const incognito = isIncognitoSender(sender);
  const incognitoWeb = isIncognitoWebSender(sender);

  if (message.type === 'T9_GET_SITE_POLICY') {
    loadUserData()
      .then(() => {
        if (!current()) return sendResponse({ ok: false });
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
        if (!current()) return sendResponse({ ok: false });
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', suggestions: [], autocorrect: null, tookMs: 0 });
          return;
        }
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const res = runWithIncognitoOverrides(sender, index, () =>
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
        if (!incognito) debugLog('T9_QUERY', 'suggestionCount:', Array.isArray(res.suggestions) ? res.suggestions.length : 0, 'hasAutocorrect:', Boolean(res.autocorrect));
        sendResponse(res);
      })
      .catch((err) => {
        if (!incognito) debugError('Ошибка поиска T9_QUERY');
        sendResponse({ ok: false, suggestions: [], autocorrect: null, tookMs: 0, error: String(err) });
      });
    return true;
  }

  if (message.type === 'T9_AUTOCORRECT') {
    const readyStartedAt = performance.now();
    ensureReady()
      .then(async (index) => {
        if (!current()) return sendResponse({ ok: false });
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', autocorrect: null, tookMs: 0 });
          return;
        }
        if (message.waitSymSpell && index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const res = runWithIncognitoOverrides(sender, index, () =>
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
        if (!incognito) debugLog('T9_AUTOCORRECT', 'hasAutocorrect:', Boolean(res.autocorrect));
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
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', fixedText: String(message.text || ''), changedCount: 0 });
          return;
        }
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const startedAt = performance.now();
        const result = runWithIncognitoOverrides(sender, index, () =>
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
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', transliteratedText: String(message.text || ''), changedCount: 0 });
          return;
        }
        if (index && index.symSpellPromise && !index.symSpellReady) {
          await index.symSpellPromise;
          if (!current()) return sendResponse({ ok: false });
        }
        const startedAt = performance.now();
        const result = runWithIncognitoOverrides(sender, index, () =>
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
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', startIdx: -1 });
          return;
        }
        const startIdx = runWithIncognitoOverrides(sender, index, () =>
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
        if (!current()) return sendResponse({ ok: false });
        const readyWaitMs = performance.now() - readyStartedAt;
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, blocked: true, reason: 'site_disabled', suggestions: [], tookMs: 0 });
          return;
        }
        const res = runWithIncognitoOverrides(sender, searchIndex, () =>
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
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, added: false, reason: 'site_disabled' });
          return;
        }
        if (!bgStoreOriginalWords) {
          sendResponse({ ok: false, added: false, reason: 'word_storage_disabled' });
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
        if (!current()) return sendResponse({ ok: false });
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
        if (bgSettings.learningEnabled && bgStoreOriginalWords) {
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
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, recorded: false, reason: 'site_disabled' });
          return;
        }
        if (!message.afterUndo) recordUsageSuggestionDismissed(1);
        if (!bgSettings.learningEnabled || !bgStoreOriginalWords) {
          sendResponse({ ok: true, recorded: false, count: 0, key: '', reason: bgStoreOriginalWords ? 'learning_disabled' : 'word_storage_disabled' });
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
        if (!current()) return sendResponse({ ok: false });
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
        if (!current()) return sendResponse({ ok: false });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        const res = addWordToUserDict(message.word, 'manual', !bgSettings.ignoreWordsWithDigits || Boolean(message.allowDigits), null, true);
        if (res.added) await persistVerifiedProfilePatch({ userDict: { ...userDict }, unknownCounts: { ...unknownCounts } });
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
      .then(async () => {
        await waitForProfileStorageWrites();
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
        await persistVerifiedProfilePatch({ userDict: { ...userDict } });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        const word = String(message.word || '').trim().toLowerCase();
        delete userDict[word];
        delete unknownCounts[word];
        forgetLearningMutations((m) => isDictionaryLearningMutation(m) && m.word === word);
        rebuildUserDictCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ userDict: { ...userDict }, unknownCounts: { ...unknownCounts } });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        userDict = Object.create(null);
        unknownCounts = Object.create(null);
        if (saveUnknownTimer) { clearTimeout(saveUnknownTimer); saveUnknownTimer = null; }
        forgetLearningMutations(isDictionaryLearningMutation);
        rebuildUserDictCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ userDict: {}, unknownCounts: {} });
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
      .then(async () => {
        if (!current()) return sendResponse({ ok: false });
        await waitForProfileStorageWrites();
        if (!current()) return sendResponse({ ok: false });
        const trusted = isTrustedAdminSender(sender);
        if (!bgStoreOriginalWords && !trusted) {
          sendResponse({ ok: false, added: false, reason: 'word_storage_disabled', persisted: false });
          return;
        }
        const { storagePatch, ...res } = addIgnoredWord(message.word, true);
        if (res.added) {
          forgetLearningMutations((m) => m && [m.word, m.prev, m.prev2, m.prev1, m.next].includes(res.word));
          clearAllQueryContextCaches();
          await persistVerifiedProfilePatch(storagePatch);
        }
        sendResponse({ ok: res.added, ...res, temporary: false, persisted: Boolean(res.added),
          ...(trusted ? { ignoredWords } : {}) });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        const word = String(message.word || '').trim().toLowerCase();
        delete ignoredWords[word];
        rebuildIgnoredWordsCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ ignoredWords: { ...ignoredWords } });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        ignoredWords = Object.create(null);
        rebuildIgnoredWordsCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ ignoredWords: {} });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        const kind = message.kind === 'trigram' ? 'trigram' : 'bigram';
        const prev = String(message.prev || '').trim().toLowerCase();
        const prev2 = String(message.prev2 || '').trim().toLowerCase();
        const next = String(message.next || '').trim().toLowerCase();

        if (kind === 'trigram') {
          if (prev2 && prev && next) {
            flatTrigrams.delete(`${prev2}\t${prev}\t${next}`);
            const nextTris = serializeTrigrams();
            rebuildTrigramCache(nextTris);
            forgetLearningMutations((m) => m && m.kind === 'trigram' &&
              m.prev2 === prev2 && m.prev1 === prev && m.next === next);
            clearAllQueryContextCaches();
            await persistVerifiedProfilePatch({ userTrigrams: nextTris });
          }
        } else if (prev && next) {
          flatBigrams.delete(`${prev}\t${next}`);
          const nextBis = serializeBigrams();
          rebuildBigramCache(nextBis);
          forgetLearningMutations((m) => m && m.kind === 'bigram' &&
            m.prev === prev && m.next === next);
          clearAllQueryContextCaches();
          await persistVerifiedProfilePatch({ userBigrams: nextBis });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        flatBigrams = new Map();
        bigramsByPrev = new Map();
        flatTrigrams = new Map();
        trigramsByPair = new Map();
        if (saveBigramsTimer) { clearTimeout(saveBigramsTimer); saveBigramsTimer = null; }
        if (saveTrigramsTimer) { clearTimeout(saveTrigramsTimer); saveTrigramsTimer = null; }
        forgetLearningMutations(isNgramLearningMutation);
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ userBigrams: [], userTrigrams: [] });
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
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({ ok: false, entry: null, skipped: 'site_disabled' });
          return;
        }
        if (!bgStoreOriginalWords) {
          // Original/replacement are used only synchronously to compute permitted
          // aggregate counters. No autocorrect history entry or derived typo pair.
          const original = String(message.original || '').trim();
          const replaced = String(message.replaced || '').trim();
          if (!original || !replaced || original === replaced || message.undoneByBackspace) {
            sendResponse({ ok: false, entry: null, skipped: 'word_storage_disabled' });
            return;
          }
          const metricId = metricTrackingId(message.id);
          if (metricId && recentAutocorrectMetricMap.has(metricId)) {
            sendResponse({ ok: true, entry: null, duplicate: true });
            return;
          }
          const timestamp = Number(message.timestamp) || Date.now();
          recordAutocorrectToStats(original, replaced, timestamp);
          recordUsageAutocorrectApplied(metricId, message.reason, false, original, replaced, timestamp);
          sendResponse({ ok: true, entry: null, skipped: 'word_storage_disabled' });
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
        if (!current()) return sendResponse({ ok: false });
        if (!evaluateSenderSitePolicy(sender).allowed) {
          sendResponse({
            ok: false,
            adaptive: { suppressedNow: false, undoCount: 0, key: '' },
            skipped: 'site_disabled'
          });
          return;
        }
        if (!bgStoreOriginalWords) {
          const metricId = metricTrackingId(message.id);
          const rec = metricId && recentAutocorrectMetricMap.get(metricId);
          // Do not infer/change old lexical rows from an untracked undo while
          // opted out. Content undo is independent of this aggregate accounting.
          const counted = Boolean(rec && recordUsageAutocorrectUndone(metricId, rec.type, false));
          if (counted) recordAutocorrectUndoToStats('', '', rec.timestamp);
          sendResponse({ ok: counted, rolledBack: false, revertedCount: 0,
            adaptive: { suppressedNow: false, undoCount: 0, key: '' }, skipped: 'word_storage_disabled' });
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
      .then(async () => {
        if (!current()) return sendResponse({ ok: false });
        await waitForProfileStorageWrites();
        if (!current()) return sendResponse({ ok: false });
        const trusted = isTrustedAdminSender(sender);
        if (!bgStoreOriginalWords && !trusted) {
          sendResponse({ ok: false, reason: 'word_storage_disabled', persisted: false });
          return;
        }
        const res = addSuppressedAutocorrect(
          message.original,
          message.replaced,
          message.mode,
          message.source,
          true
        );
        if (res) await persistVerifiedProfilePatch({ suppressedAutocorrects: { ...suppressedAutocorrects } });
        sendResponse({
          ok: Boolean(res),
          key: res ? res.key : '',
          temporary: false,
          persisted: Boolean(res),
          ...(trusted ? { suppressedAutocorrects: { ...suppressedAutocorrects } } : {})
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
      .then(async () => {
        await waitForProfileStorageWrites();
        const removed = removeSuppressedAutocorrect(message.key, message.original, true);
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ suppressedAutocorrects: { ...suppressedAutocorrects } });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        suppressedAutocorrects = Object.create(null);
        rebuildSuppressedAutocorrectsCache();
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ suppressedAutocorrects: {} });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        autocorrectLog = [];
        // Numeric aggregate metrics are a separate category; do not reset
        // their deduplication state merely because raw history was cleared.
        clearAllQueryContextCaches();
        await persistVerifiedProfilePatch({ autocorrectLog: [] });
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
        if (!current()) return sendResponse({ ok: false });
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
          const rec = recentAutocorrectMetricMap.get(metricTrackingId(message.id));
          if (recordUsageAutocorrectUndone(message.id || '', 'punctuation', false) &&
              rec && rec.type === 'punctuation') await countPunctuationUndo(message.rule);
        } else if (kind === 'punctuation_late_edit') {
          recordUsageAutocorrectLateEdit(message.id || '', 'punctuation', '', '');
        } else if (kind === 'autocorrect_late_edit') {
          const row = bgStoreOriginalWords && message.id && autocorrectLog.find(item => item.id === message.id);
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
        await waitForProfileStorageWrites();
        resetUsageMetricsState();
        engineLatencySumMs = 0;
        engineLatencyCount = 0;
        e2eLatencySumMs = 0;
        e2eLatencyCount = 0;
        await persistUsageMetricsImmediate();
        await verifyProfileStoragePatch({ usageMetrics: serializeUsageMetrics() });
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
        if (!current()) return sendResponse({ ok: false });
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
        await waitForProfileStorageWrites();
        typingStats = createEmptyTypingStats();
        resetUsageMetricsState();
        rebuildPersonalKeyDiscounts({ resetVersion: true });
        await persistTypingStatsImmediate();
        await persistUsageMetricsImmediate();
        clearAllQueryContextCaches();
        await verifyProfileStoragePatch({ typingStats: serializeTypingStats(), usageMetrics: serializeUsageMetrics() });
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
      .then(async () => {
        await waitForProfileStorageWrites();
        const removed = removePersonalKeyPair(message.typed, message.expected, true);
        // A retry after a failed first write must persist the already-removed
        // in-memory pair too, even if it is now absent from the RAM map.
        await persistTypingStatsImmediate();
        await verifyProfileStoragePatch({ typingStats: serializeTypingStats() });
        clearAllQueryContextCaches();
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
        await waitForProfileStorageWrites();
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
        clearAllQueryContextCaches();
        queryCache.resetStats();
        pendingSelfTypingStatsWrites += 1;
        pendingSelfUsageMetricsWrites += 1;
        try {
          await persistVerifiedProfilePatch(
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
          resourceFingerprint: resourceFingerprint ? resourceFingerprint.digest : null,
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
}
// Словари загружаются лениво при первом обращении через ensureReady(),
// чтобы корректно переживать сон service worker в Chrome/Edge/Яндекс Браузере.
