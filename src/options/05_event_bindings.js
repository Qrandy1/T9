  // Hotkey Recorder
  function startShortcutRecording(settingKey, btnEl) {
    if (!btnEl) return;
    if (recordingTarget && recordingTarget !== settingKey) {
      renderAll();
    }
    recordingTarget = settingKey;
    btnEl.classList.add('is-recording');
    btnEl.textContent = 'Нажмите клавиши…';
  }

  document.addEventListener('keydown', (event) => {
    if (!recordingTarget) return;
    event.preventDefault();
    event.stopPropagation();

    if (event.key === 'Escape') {
      recordingTarget = null;
      if (btnRecordLayoutHotkeyEl) btnRecordLayoutHotkeyEl.classList.remove('is-recording');
      if (btnRecordPauseHotkeyEl) btnRecordPauseHotkeyEl.classList.remove('is-recording');
      renderAll();
      return;
    }

    const combo = SETTINGS_MOD ? SETTINGS_MOD.formatShortcutFromEvent(event) : '';
    if (!combo) return;

    const targetKey = recordingTarget;
    recordingTarget = null;
    if (btnRecordLayoutHotkeyEl) btnRecordLayoutHotkeyEl.classList.remove('is-recording');
    if (btnRecordPauseHotkeyEl) btnRecordPauseHotkeyEl.classList.remove('is-recording');
    savePatch({ [targetKey]: combo });
  }, true);

  if (btnRecordLayoutHotkeyEl) {
    btnRecordLayoutHotkeyEl.addEventListener('click', () =>
      startShortcutRecording('layoutHotkey', btnRecordLayoutHotkeyEl)
    );
  }
  if (btnClearLayoutHotkeyEl) {
    btnClearLayoutHotkeyEl.addEventListener('click', () => {
      recordingTarget = null;
      savePatch({ layoutHotkey: '' });
    });
  }
  if (btnRecordPauseHotkeyEl) {
    btnRecordPauseHotkeyEl.addEventListener('click', () =>
      startShortcutRecording('pauseTabHotkey', btnRecordPauseHotkeyEl)
    );
  }
  if (btnClearPauseHotkeyEl) {
    btnClearPauseHotkeyEl.addEventListener('click', () => {
      recordingTarget = null;
      savePatch({ pauseTabHotkey: '' });
    });
  }

  // Tab 1 bindings
  optEnabledEl.addEventListener('change', () => savePatch({ enabled: optEnabledEl.checked }));
  optTyposEl.addEventListener('change', () => savePatch({ autocorrectTypos: optTyposEl.checked }));
  optAggressivenessEl.addEventListener('change', () =>
    savePatch({ autocorrectAggressiveness: optAggressivenessEl.value })
  );
  optMinPrefixEl.addEventListener('input', () =>
    savePatch({ minPrefixLength: Number(optMinPrefixEl.value) })
  );
  optMinAutocorrectEl.addEventListener('input', () =>
    savePatch({ minAutocorrectLength: Number(optMinAutocorrectEl.value) })
  );
  optBackspaceUndoEl.addEventListener('change', () =>
    savePatch({ backspaceUndoEnabled: optBackspaceUndoEl.checked })
  );
  optLearnOnUndoEl.addEventListener('change', () =>
    savePatch({ learnOnUndo: optLearnOnUndoEl.checked })
  );
  if (optAdaptiveAutocorrectEl) {
    optAdaptiveAutocorrectEl.addEventListener('change', () =>
      savePatch({ adaptiveAutocorrect: optAdaptiveAutocorrectEl.checked })
    );
  }
  optKeyboardProximityEl.addEventListener('change', () =>
    savePatch({ keyboardProximity: optKeyboardProximityEl.checked })
  );
  optYoModeEl.addEventListener('change', () => savePatch({ yoMode: optYoModeEl.value }));
  optHyphenSupportEl.addEventListener('change', () =>
    savePatch({ hyphenSupport: optHyphenSupportEl.checked })
  );
  optDoubleSpaceEl.addEventListener('change', () =>
    savePatch({ doubleSpaceDot: optDoubleSpaceEl.checked })
  );
  optAutoCapEl.addEventListener('change', () =>
    savePatch({ autoCapitalize: optAutoCapEl.checked })
  );
  document.getElementById('btn-reset-punctuation').addEventListener('click', () => {
    chrome.storage.local.set({ punctuationUndoCounts: {} }, () => {
      document.getElementById('punctuation-reset-status').textContent = chrome.runtime.lastError
        ? 'Не удалось сбросить отмены' : 'Все группы правил снова доступны';
    });
  });
  document.getElementById('opt-typing-speed').addEventListener('change', event =>
    savePatch({typingSpeedEnabled: event.target.checked})
  );
  optSmartRuCommasEl.addEventListener('change', () =>
    savePatch({ smartRussianCommas: optSmartRuCommasEl.value !== 'off', punctuationMode: optSmartRuCommasEl.value })
  );
  optTypographySpacesEl.addEventListener('change', () =>
    savePatch({ typographySpaces: optTypographySpacesEl.checked })
  );
  optTypographyQuotesEl.addEventListener('change', () =>
    savePatch({ typographyQuotes: optTypographyQuotesEl.checked })
  );
  optTypographyEllipsisEl.addEventListener('change', () =>
    savePatch({ typographyEllipsis: optTypographyEllipsisEl.checked })
  );
  optTypographyDashEl.addEventListener('change', () =>
    savePatch({ typographyDash: optTypographyDashEl.checked })
  );
  optTypographyRangesEl.addEventListener('change', () =>
    savePatch({ typographyRanges: optTypographyRangesEl.checked })
  );
  optIgnoreUppercaseEl.addEventListener('change', () =>
    savePatch({ ignoreUppercase: optIgnoreUppercaseEl.checked })
  );
  optIgnoreDigitsEl.addEventListener('change', () =>
    savePatch({ ignoreWordsWithDigits: optIgnoreDigitsEl.checked })
  );
  optIgnoreUrlsEl.addEventListener('change', () =>
    savePatch({ ignoreUrlsAndTags: optIgnoreUrlsEl.checked })
  );
  if (optProtectSlangEl) {
    optProtectSlangEl.addEventListener('change', () =>
      savePatch({ protectSlang: optProtectSlangEl.checked })
    );
  }

  // Tab 2 bindings
  optSuggestionsEl.addEventListener('change', () =>
    savePatch({ showSuggestions: optSuggestionsEl.checked })
  );
  optMaxSuggestionsEl.addEventListener('input', () =>
    savePatch({ maxSuggestions: Number(optMaxSuggestionsEl.value) })
  );
  optPopupDelayEl.addEventListener('input', () =>
    savePatch({ popupDelayMs: Number(optPopupDelayEl.value) })
  );
  optBigramSuggestionsEl.addEventListener('change', () =>
    savePatch({ bigramSuggestions: optBigramSuggestionsEl.checked })
  );
  if (optSemanticRerankEl) {
    optSemanticRerankEl.addEventListener('change', () =>
      savePatch({ semanticRerank: optSemanticRerankEl.checked })
    );
  }
  if (optNeuralRerankEl) {
    optNeuralRerankEl.addEventListener('change', () =>
      savePatch({ neuralRerank: optNeuralRerankEl.checked })
    );
  }
  if (optGhostComposeEl) {
    optGhostComposeEl.addEventListener('change', () =>
      savePatch({ ghostCompose: optGhostComposeEl.checked })
    );
  }
  if (optSiteStyleAdaptationEl) {
    optSiteStyleAdaptationEl.addEventListener('change', () =>
      savePatch({ siteStyleAdaptation: optSiteStyleAdaptationEl.checked })
    );
  }
  if (optSessionVocabularyEl) {
    optSessionVocabularyEl.addEventListener('change', () =>
      savePatch({ sessionVocabulary: optSessionVocabularyEl.checked })
    );
  }
  optEmojiEl.addEventListener('change', () =>
    savePatch({ emojiSuggestions: optEmojiEl.checked })
  );
  if (optSelectionToolbarEl) {
    optSelectionToolbarEl.addEventListener('change', () =>
      savePatch({ selectionToolbarEnabled: optSelectionToolbarEl.checked })
    );
  }
  if (optInlineCalculatorEl) {
    optInlineCalculatorEl.addEventListener('change', () =>
      savePatch({ inlineCalculatorEnabled: optInlineCalculatorEl.checked })
    );
  }
  optAcceptKeyEl.addEventListener('change', () => savePatch({ acceptKey: optAcceptKeyEl.value }));
  optDigitModeEl.addEventListener('change', () =>
    savePatch({ digitSelectionMode: optDigitModeEl.value })
  );
  optInsertSpaceEl.addEventListener('change', () =>
    savePatch({ insertSpaceAfterAccept: optInsertSpaceEl.checked })
  );

  // Tab 3 bindings
  if (languagesListEl) {
    languagesListEl.addEventListener('change', (event) => {
      const target = event.target;
      if (!target || !target.dataset || !target.dataset.langId) return;
      const checkboxes = Array.from(languagesListEl.querySelectorAll('input[data-lang-id]'));
      const nextIds = checkboxes
        .filter((cb) => cb.checked && cb.dataset.langId)
        .map((cb) => cb.dataset.langId);

      if (nextIds.length === 0) {
        target.checked = true;
        setFeedback(langFeedbackEl, 'Должен оставаться включённым хотя бы один язык', 'error');
        return;
      }

      setFeedback(langFeedbackEl, 'Пересборка словаря…', 'ok');
      savePatch({ enabledLanguages: nextIds });
      fetchStats(nextIds);
    });
  }
  optPriorityLanguageEl.addEventListener('change', () =>
    savePatch({ priorityLanguage: optPriorityLanguageEl.value })
  );
  optLayoutEl.addEventListener('change', () =>
    savePatch({ autocorrectLayout: optLayoutEl.checked })
  );
  optLayoutDirectionEl.addEventListener('change', () =>
    savePatch({ layoutDirection: optLayoutDirectionEl.value })
  );
  if (optTranslitSuggestionsEl) {
    optTranslitSuggestionsEl.addEventListener('change', () =>
      savePatch({ translitSuggestions: optTranslitSuggestionsEl.checked })
    );
  }

  // Tab 4 bindings
  for (let i = 0; i < themeRadios.length; i += 1) {
    themeRadios[i].addEventListener('change', (ev) => {
      if (ev.target.checked) savePatch({ theme: ev.target.value });
    });
  }
  optPopupLayoutEl.addEventListener('change', () =>
    savePatch({ popupLayout: optPopupLayoutEl.value })
  );
  optGhostDisplayEl.addEventListener('change', () =>
    savePatch({ ghostDisplay: optGhostDisplayEl.value })
  );
  optPopupPlacementEl.addEventListener('change', () =>
    savePatch({ popupPlacement: optPopupPlacementEl.value })
  );
  optPopupFontSizeEl.addEventListener('input', () =>
    savePatch({ popupFontSize: Number(optPopupFontSizeEl.value) })
  );
  optPopupDensityEl.addEventListener('change', () =>
    savePatch({ popupDensity: optPopupDensityEl.value })
  );
  optPopupRadiusEl.addEventListener('input', () =>
    savePatch({ popupRadius: Number(optPopupRadiusEl.value) })
  );
  optPopupOpacityEl.addEventListener('input', () =>
    savePatch({ popupOpacity: Number(optPopupOpacityEl.value) })
  );
  optPopupBlurEl.addEventListener('change', () =>
    savePatch({ popupBlur: optPopupBlurEl.checked })
  );
  for (let i = 0; i < colorSwatches.length; i += 1) {
    colorSwatches[i].addEventListener('click', () => {
      const hex = colorSwatches[i].dataset.color;
      if (hex) savePatch({ accentColor: hex });
    });
  }
  optAccentColorEl.addEventListener('input', () =>
    savePatch({ accentColor: optAccentColorEl.value })
  );
  optShowKeyHintsEl.addEventListener('change', () =>
    savePatch({ showKeyHints: optShowKeyHintsEl.checked })
  );
  optShowToastEl.addEventListener('change', () =>
    savePatch({ showAutocorrectToast: optShowToastEl.checked })
  );
  optToastDurationEl.addEventListener('input', () =>
    savePatch({ toastDurationMs: Number(optToastDurationEl.value) })
  );

  // Tab 5 bindings
  optLearningEnabledEl.addEventListener('change', () =>
    savePatch({ learningEnabled: optLearningEnabledEl.checked })
  );
  optLearnThresholdEl.addEventListener('input', () =>
    savePatch({ autoLearnThreshold: Number(optLearnThresholdEl.value) })
  );
  btnClearStatsEl.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'T9_CLEAR_STATS' }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(statsClearFeedbackEl, 'Не удалось очистить статистику', 'error');
        return;
      }
      currentUserBigrams = [];
      currentUserTrigrams = [];
      currentTypingStats = null;
      renderNgrams();
      renderTypingStats(null);
      setFeedback(statsClearFeedbackEl, 'Биграммы и статистика частот очищены', 'ok');
      fetchStats(currentSettings.enabledLanguages);
      updateStorageUsage();
    });
  });

  inputSearchDictEl.addEventListener('input', renderDict);

  addWordFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const word = String(inputAddWordEl.value || '').trim().toLowerCase();
    const allowDigits = !currentSettings.ignoreWordsWithDigits;
    const re = allowDigits ? ALNUM_LEARNABLE_RE : PURE_LEARNABLE_RE;
    if (!re.test(word)) {
      setFeedback(dictFeedbackEl, 'Введите корректное слово без пробелов и спецсимволов', 'error');
      return;
    }

    chrome.runtime.sendMessage({ type: 'T9_USER_DICT_ADD', word, allowDigits }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(
          dictFeedbackEl,
          res && res.reason === 'ignored' ? 'Это слово находится в исключениях' : 'Не удалось сохранить слово',
          'error'
        );
        return;
      }
      currentUserDict = res.userDict || currentUserDict;
      inputAddWordEl.value = '';
      setFeedback(dictFeedbackEl, res.alreadyExisted ? `Слово «${word}» обновлено` : `Слово «${word}» добавлено`, 'ok');
      renderDict();
      flashSaved();
      updateStorageUsage();
    });
  });

  btnBulkImportWordsEl.addEventListener('click', () => {
    const raw = String((inputBulkWordsEl && inputBulkWordsEl.value) || '').trim();
    if (!raw) {
      setFeedback(dictFeedbackEl, 'Введите список слов через запятую или с новой строки', 'error');
      return;
    }
    const words = raw.split(/[\s,;]+/).filter(Boolean);
    chrome.runtime.sendMessage(
      { type: 'T9_USER_DICT_BULK_ADD', words, allowDigits: !currentSettings.ignoreWordsWithDigits },
      (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(dictFeedbackEl, 'Не удалось импортировать список слов', 'error');
          return;
        }
        currentUserDict = res.userDict || currentUserDict;
        inputBulkWordsEl.value = '';
        setFeedback(
          dictFeedbackEl,
          `Добавлено: ${res.addedCount}, обновлено: ${res.updatedCount}, пропущено: ${res.skippedCount}`,
          'ok'
        );
        renderDict();
        flashSaved();
        updateStorageUsage();
      }
    );
  });

  dictListEl.addEventListener('click', (event) => {
    const btn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!btn || !btn.dataset.word) return;
    const word = btn.dataset.word;
    chrome.runtime.sendMessage({ type: 'T9_USER_DICT_REMOVE', word }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) return;
      currentUserDict = res.userDict || currentUserDict;
      setFeedback(dictFeedbackEl, `Удалено: «${word}»`, 'ok');
      renderDict();
      flashSaved();
      updateStorageUsage();
    });
  });

  btnClearDictEl.addEventListener('click', () => {
    if (!confirmClearDictArmed) {
      confirmClearDictArmed = true;
      btnClearDictEl.textContent = 'Нажмите ещё раз для очистки';
      return;
    }
    confirmClearDictArmed = false;
    chrome.runtime.sendMessage({ type: 'T9_USER_DICT_CLEAR' }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(dictFeedbackEl, 'Не удалось очистить личный словарь: ' + profileOperationError(res), 'error');
        return;
      }
      currentUserDict = res.userDict || {};
      setFeedback(dictFeedbackEl, 'Личный словарь очищен', 'ok');
      renderDict();
      flashSaved();
      updateStorageUsage();
    });
  });

  // Ignored Words CRUD
  addIgnoredFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const word = String(inputAddIgnoredEl.value || '').trim().toLowerCase();
    if (!word || /\s/.test(word)) {
      setFeedback(ignoredFeedbackEl, 'Введите одно слово без пробелов', 'error');
      return;
    }
    chrome.runtime.sendMessage({ type: 'T9_IGNORED_ADD', word }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(ignoredFeedbackEl, 'Не удалось добавить исключение', 'error');
        return;
      }
      currentIgnoredWords = res.ignoredWords || currentIgnoredWords;
      inputAddIgnoredEl.value = '';
      setFeedback(ignoredFeedbackEl, `Слово «${word}» добавлено в исключения`, 'ok');
      renderIgnoredWords();
      flashSaved();
      updateStorageUsage();
    });
  });

  ignoredListEl.addEventListener('click', (event) => {
    const btn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!btn || !btn.dataset.ignoredWord) return;
    const word = btn.dataset.ignoredWord;
    chrome.runtime.sendMessage({ type: 'T9_IGNORED_REMOVE', word }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) return;
      currentIgnoredWords = res.ignoredWords || currentIgnoredWords;
      setFeedback(ignoredFeedbackEl, `Удалено из исключений: «${word}»`, 'ok');
      renderIgnoredWords();
      flashSaved();
      updateStorageUsage();
    });
  });

  btnClearIgnoredEl.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'T9_IGNORED_CLEAR' }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setFeedback(ignoredFeedbackEl, 'Не удалось очистить список исключений: ' + profileOperationError(res), 'error');
        return;
      }
      currentIgnoredWords = {};
      setFeedback(ignoredFeedbackEl, 'Список исключений очищен', 'ok');
      renderIgnoredWords();
      flashSaved();
      updateStorageUsage();
    });
  });

  // Personal N-grams Manager
  if (inputSearchNgramsEl) {
    inputSearchNgramsEl.addEventListener('input', renderNgrams);
  }

  if (ngramsListEl) {
    ngramsListEl.addEventListener('click', (event) => {
      const btn =
        event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
      if (!btn || !btn.dataset.ngramKind) return;
      chrome.runtime.sendMessage(
        {
          type: 'T9_NGRAM_REMOVE',
          kind: btn.dataset.ngramKind,
          prev2: btn.dataset.prev2 || '',
          prev: btn.dataset.prev || '',
          next: btn.dataset.next || ''
        },
        (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) return;
          currentUserBigrams = Array.isArray(res.userBigrams) ? res.userBigrams : currentUserBigrams;
          currentUserTrigrams = Array.isArray(res.userTrigrams) ? res.userTrigrams : currentUserTrigrams;
          setFeedback(ngramsFeedbackEl, 'Связка удалена', 'ok');
          renderNgrams();
          fetchStats(currentSettings.enabledLanguages);
          flashSaved();
          updateStorageUsage();
        }
      );
    });
  }

  if (btnClearNgramsEl) {
    btnClearNgramsEl.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'T9_NGRAMS_CLEAR' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(ngramsFeedbackEl, 'Не удалось очистить контекстные связки: ' + profileOperationError(res), 'error');
          return;
        }
        currentUserBigrams = [];
        currentUserTrigrams = [];
        setFeedback(ngramsFeedbackEl, 'Контекстные связки очищены', 'ok');
        renderNgrams();
        fetchStats(currentSettings.enabledLanguages);
        flashSaved();
        updateStorageUsage();
      });
    });
  }

  // Snippets CRUD
  optSnippetsEnabledEl.addEventListener('change', () =>
    savePatch({ snippetsEnabled: optSnippetsEnabledEl.checked })
  );
  optSnippetTriggerEl.addEventListener('change', () =>
    savePatch({ snippetTriggerMode: optSnippetTriggerEl.value })
  );

  snippetFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const trigger = String(inputSnippetTriggerEl.value || '').trim();
    const expansion = String(inputSnippetExpansionEl.value || '').trim();
    const caseSensitive = Boolean(inputSnippetCaseSensitiveEl && inputSnippetCaseSensitiveEl.checked);

    if (!trigger || /\s/.test(trigger)) {
      setFeedback(snippetFeedbackEl, 'Триггер должен быть без пробелов (например: ;mail или тк)', 'error');
      return;
    }
    if (!expansion) {
      setFeedback(snippetFeedbackEl, 'Укажите текст замены', 'error');
      return;
    }

    const nextKey = caseSensitive ? trigger : trigger.toLowerCase();
    const nextMap = { ...currentSnippets };
    if (editingSnippetKey && editingSnippetKey !== nextKey) {
      delete nextMap[editingSnippetKey];
    }
    nextMap[nextKey] = {
      trigger,
      expansion,
      caseSensitive,
      updatedAt: Date.now()
    };

    currentSnippets = nextMap;
    chrome.storage.local.set({ userSnippets: nextMap }, () => {
      flashSaved();
      updateStorageUsage();
    });
    setFeedback(
      snippetFeedbackEl,
      editingSnippetKey ? `Сниппет «${trigger}» обновлён` : `Сниппет «${trigger}» добавлен`,
      'ok'
    );
    resetSnippetEditForm();
    renderSnippets();
  });

  btnCancelSnippetEl.addEventListener('click', () => {
    resetSnippetEditForm();
    setFeedback(snippetFeedbackEl, '', '');
  });

  inputSearchSnippetsEl.addEventListener('input', renderSnippets);

  snippetsTableBodyEl.addEventListener('click', (event) => {
    const editBtn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-edit') : null;
    if (editBtn && editBtn.dataset.key) {
      const entry = currentSnippets[editBtn.dataset.key];
      if (!entry) return;
      editingSnippetKey = editBtn.dataset.key;
      snippetFormTitleEl.textContent = `Редактировать «${entry.trigger}»`;
      btnSaveSnippetEl.textContent = 'Сохранить изменения';
      btnCancelSnippetEl.hidden = false;
      inputSnippetTriggerEl.value = entry.trigger;
      inputSnippetExpansionEl.value = entry.expansion;
      if (inputSnippetCaseSensitiveEl) {
        inputSnippetCaseSensitiveEl.checked = entry.caseSensitive === true;
      }
      inputSnippetTriggerEl.focus();
      return;
    }

    const delBtn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!delBtn || !delBtn.dataset.key) return;
    const key = delBtn.dataset.key;
    const removedTrigger = currentSnippets[key] ? currentSnippets[key].trigger : key;
    const nextMap = { ...currentSnippets };
    delete nextMap[key];
    currentSnippets = nextMap;
    if (editingSnippetKey === key) resetSnippetEditForm();
    chrome.storage.local.set({ userSnippets: nextMap }, () => {
      flashSaved();
      updateStorageUsage();
    });
    setFeedback(snippetFeedbackEl, `Сниппет «${removedTrigger}» удалён`, 'ok');
    renderSnippets();
  });

  btnClearSnippetsEl.addEventListener('click', () => {
    currentSnippets = {};
    resetSnippetEditForm();
    chrome.storage.local.set({ userSnippets: {} }, () => {
      flashSaved();
      updateStorageUsage();
    });
    setFeedback(snippetFeedbackEl, 'Все сниппеты удалены', 'ok');
    renderSnippets();
  });

  // Tab 6 bindings
  optSiteModeEl.addEventListener('change', () => savePatch({ siteFilterMode: optSiteModeEl.value }));

  addSiteFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const site = normalizeSiteInput(inputAddSiteEl.value);
    if (!site) {
      setFeedback(siteFeedbackEl, 'Укажите домен или маску, например: vk.com или *.example.com', 'error');
      return;
    }
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const fieldKey = isWhitelist ? 'allowedSites' : 'disabledSites';
    const list = currentSettings[fieldKey].slice();
    if (!list.includes(site)) {
      list.push(site);
      savePatch({ [fieldKey]: list });
      setFeedback(siteFeedbackEl, `Домен «${site}» добавлен`, 'ok');
    } else {
      setFeedback(siteFeedbackEl, `Домен «${site}» уже в списке`, 'ok');
    }
    inputAddSiteEl.value = '';
  });

  sitesListEl.addEventListener('click', (event) => {
    const btn = event.target && typeof event.target.closest === 'function' ? event.target.closest('.row-del') : null;
    if (!btn || !btn.dataset.site) return;
    const site = btn.dataset.site;
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const fieldKey = isWhitelist ? 'allowedSites' : 'disabledSites';
    const next = currentSettings[fieldKey].filter((s) => s !== site);
    savePatch({ [fieldKey]: next });
    setFeedback(siteFeedbackEl, `Домен «${site}» удалён`, 'ok');
  });

  btnClearSitesEl.addEventListener('click', () => {
    const isWhitelist = currentSettings.siteFilterMode === 'whitelist';
    const fieldKey = isWhitelist ? 'allowedSites' : 'disabledSites';
    savePatch({ [fieldKey]: [] });
    setFeedback(siteFeedbackEl, 'Список доменов очищен', 'ok');
  });

  optDisableCodeEditorsEl.addEventListener('change', () =>
    savePatch({ disableInCodeEditors: optDisableCodeEditorsEl.checked })
  );
  optDisableContentEditableEl.addEventListener('change', () =>
    savePatch({ disableInContentEditable: optDisableContentEditableEl.checked })
  );

  // Tab 7 bindings: selective Export / Import / Resets / Debug
  function hidePendingImportConfirm() {
    pendingImportResult = null;
    if (importConfirmBoxEl) importConfirmBoxEl.hidden = true;
    if (importConfirmSummaryEl) importConfirmSummaryEl.textContent = '';
    if (importDroppedListEl) importDroppedListEl.textContent = '';
  }

  function showPendingImportConfirm(result) {
    pendingImportResult = result;
    const dropped = Array.isArray(result.dropped) ? result.dropped : [];
    if (importConfirmSummaryEl) {
      importConfirmSummaryEl.textContent = `Будут исключены записи (${dropped.length}) при импорте (${result.summaryText || 'данные'}):`;
    }
    if (importDroppedListEl) {
      importDroppedListEl.textContent = '';
      const maxVisible = Math.min(dropped.length, 25);
      for (let i = 0; i < maxVisible; i += 1) {
        const d = dropped[i];
        const li = document.createElement('li');
        li.className = 'list-row';
        const main = document.createElement('span');
        main.className = 'row-main';
        main.textContent = `${d.section}: «${d.item}»`;
        const meta = document.createElement('span');
        meta.className = 'row-meta';
        meta.textContent = d.reason;
        li.appendChild(main);
        li.appendChild(meta);
        importDroppedListEl.appendChild(li);
      }
      if (dropped.length > maxVisible) {
        const li = document.createElement('li');
        li.className = 'empty-row';
        li.textContent = `…и ещё ${dropped.length - maxVisible}`;
        importDroppedListEl.appendChild(li);
      }
    }
    if (importConfirmBoxEl) {
      importConfirmBoxEl.hidden = false;
    }
    setFeedback(
      backupFeedbackEl,
      `Исключено записей: ${dropped.length}. Проверьте причины ниже и подтвердите или отмените импорт.`,
      'error'
    );
  }

  function commitValidatedImport(result) {
    if (!chrome.storage || !chrome.storage.local) {
      setFeedback(backupFeedbackEl, 'Хранилище браузера недоступно', 'error');
      return;
    }

    const writeAndVerify = (payloadToSave) => {
      const keysToVerify = Object.keys(payloadToSave);
      storageSetChecked(payloadToSave)
        .then(() => storageGetChecked(keysToVerify))
        .then((readBack) => {
          if (!isPlainObject(readBack)) {
            throw new Error('Повторное чтение хранилища вернуло пустой ответ');
          }
          for (let i = 0; i < keysToVerify.length; i += 1) {
            const k = keysToVerify[i];
            if (!valuesEqualForReadback(payloadToSave[k], readBack[k])) {
              throw new Error(`Не удалось подтвердить запись ключа «${k}»`);
            }
          }
          if ('userDict' in payloadToSave) currentUserDict = payloadToSave.userDict;
          if ('ignoredWords' in payloadToSave) currentIgnoredWords = payloadToSave.ignoredWords;
          if ('suppressedAutocorrects' in payloadToSave) {
            currentSuppressedAutocorrects = payloadToSave.suppressedAutocorrects;
          }
          if ('userBigrams' in payloadToSave) currentUserBigrams = payloadToSave.userBigrams;
          if ('userTrigrams' in payloadToSave) currentUserTrigrams = payloadToSave.userTrigrams;
          if ('userSnippets' in payloadToSave) currentSnippets = payloadToSave.userSnippets;
          if ('typingStats' in payloadToSave && isPlainObject(payloadToSave.typingStats)) {
            currentTypingStats = {
              ...(isPlainObject(currentTypingStats) ? currentTypingStats : {}),
              ...payloadToSave.typingStats
            };
          }
          currentSettings = normalizeSettings({ ...currentSettings, ...payloadToSave });
          resetSnippetEditForm();
          renderAll();
          renderAutocorrectLog();
          fetchStats(currentSettings.enabledLanguages);
          flashSaved();
          updateStorageUsage();
          const notes = [];
          if (result.migratedFromVersion) {
            notes.push(`миграция v${result.migratedFromVersion} → v${BACKUP_SCHEMA_VERSION}`);
          }
          if (Array.isArray(result.dropped) && result.dropped.length > 0) {
            notes.push(`исключено: ${result.dropped.length}`);
          }
          const suffix = notes.length > 0 ? ` · ${notes.join(', ')}` : '';
          setFeedback(backupFeedbackEl, `Импорт успешен (${result.summaryText}${suffix})`, 'ok');
        })
        .catch((err) => {
          setFeedback(
            backupFeedbackEl,
            `Ошибка записи при импорте: ${err && err.message ? err.message : String(err)}`,
            'error'
          );
        });
    };

    if (result.importedKeyMisses !== undefined) {
      storageGetChecked({ typingStats: null })
        .then((items) => {
          const prevStats = items && isPlainObject(items.typingStats) ? items.typingStats : {};
          const mergedTypingStats = {
            version: 1,
            totalCorrections: Math.max(0, Number(prevStats.totalCorrections) || 0),
            totalSuggestionsAccepted: Math.max(0, Number(prevStats.totalSuggestionsAccepted) || 0),
            totalCharsSaved: Math.max(0, Number(prevStats.totalCharsSaved) || 0),
            totalUndos: Math.max(0, Number(prevStats.totalUndos) || 0),
            daily: isPlainObject(prevStats.daily) ? prevStats.daily : {},
            typoPairs: isPlainObject(prevStats.typoPairs) ? prevStats.typoPairs : {},
            speedWindow: Array.isArray(prevStats.speedWindow) ? prevStats.speedWindow : [],
            keyMisses: result.importedKeyMisses
          };
          writeAndVerify({ ...result.payload, typingStats: mergedTypingStats });
        })
        .catch((err) => {
          setFeedback(
            backupFeedbackEl,
            `Ошибка чтения хранилища при импорте: ${err && err.message ? err.message : String(err)}`,
            'error'
          );
        });
      return;
    }

    writeAndVerify(result.payload);
  }

  if (btnImportConfirmEl) {
    btnImportConfirmEl.addEventListener('click', () => {
      const pending = pendingImportResult;
      hidePendingImportConfirm();
      if (!pending) return;
      commitValidatedImport(pending);
    });
  }

  if (btnImportCancelEl) {
    btnImportCancelEl.addEventListener('click', () => {
      hidePendingImportConfirm();
      if (inputImportJsonEl) inputImportJsonEl.value = '';
      setFeedback(backupFeedbackEl, 'Импорт отменён', 'ok');
    });
  }

  for (const control of [expSettingsEl,expDictsEl,expSnippetsEl,expSitesEl,expKeyModelEl,expUsageMetricsEl]) {
    if (control) control.addEventListener('change', () => {
      exportPrivacyConfirmation = null;
      btnExportJsonEl.textContent = 'Экспортировать в JSON';
    });
  }

  btnExportJsonEl.addEventListener('click', () => {
    if (!chrome.storage || !chrome.storage.local) return;
    const wantSettings = !expSettingsEl || expSettingsEl.checked;
    const wantDicts = !expDictsEl || expDictsEl.checked;
    const wantSnippets = !expSnippetsEl || expSnippetsEl.checked;
    const wantSites = !expSitesEl || expSitesEl.checked;
    const wantKeyModel = !expKeyModelEl || expKeyModelEl.checked;
    const wantUsageMetrics = !expUsageMetricsEl || expUsageMetricsEl.checked;

    if (!wantSettings && !wantDicts && !wantSnippets && !wantSites && !wantKeyModel && !wantUsageMetrics) {
      setFeedback(backupFeedbackEl, 'Выберите хотя бы один раздел для экспорта', 'error');
      return;
    }

    const signature = [wantSettings,wantDicts,wantSnippets,wantSites,wantKeyModel,wantUsageMetrics].join(',');
    if (wantDicts || wantSnippets || wantSites || wantKeyModel) {
      if (!exportPrivacyConfirmation || exportPrivacyConfirmation.signature !== signature ||
          Date.now() > exportPrivacyConfirmation.until) {
        exportPrivacyConfirmation = { signature, until: Date.now() + 20000 };
        btnExportJsonEl.textContent = 'Подтвердить экспорт в JSON';
        setFeedback(backupFeedbackEl, 'В файле могут быть личные слова, сниппеты, домены и ошибки клавиатуры. JSON не зашифрован. Нажмите ещё раз для подтверждения.', 'error');
        return;
      }
    }
    exportPrivacyConfirmation = null;
    btnExportJsonEl.textContent = 'Экспортировать в JSON';

    storageGetChecked({
      ...DEFAULT_SETTINGS,
      userDict: {},
      ignoredWords: {},
      suppressedAutocorrects: {},
      userBoosts: {},
      userBoostTimestamps: {},
      userBigrams: [],
      userTrigrams: [],
      userSnippets: {},
      typingStats: null,
      usageMetrics: null
    })
      .then((items) => {
        const cleanSettings = normalizeSettings(items);
        const exportData = {};

        if (wantSettings) {
          const settingsCopy = { ...cleanSettings };
          delete settingsCopy.storeOriginalWords;
          delete settingsCopy.privacyDisclosureDecision;
          delete settingsCopy.privacyDisclosureCommit;
          if (!wantSites) {
            delete settingsCopy.disabledSites;
            delete settingsCopy.allowedSites;
            delete settingsCopy.siteFilterMode;
          }
          exportData.settings = settingsCopy;
        }
        if (wantSites) {
          exportData.siteFilterMode = cleanSettings.siteFilterMode;
          exportData.disabledSites = cleanSettings.disabledSites.slice();
          exportData.allowedSites = cleanSettings.allowedSites.slice();
        }
        if (wantDicts) {
          exportData.userDict = sanitizeUserDict(items ? items.userDict : {}, cleanSettings);
          exportData.ignoredWords = sanitizeIgnoredWords(items ? items.ignoredWords : {});
          exportData.suppressedAutocorrects = sanitizeSuppressedAutocorrects(
            items ? items.suppressedAutocorrects : {}
          );
          exportData.userBoosts = sanitizeUserBoosts(items ? items.userBoosts : {});
          exportData.userBoostTimestamps = sanitizeUserBoostTimestamps(
            items ? items.userBoostTimestamps : {},
            exportData.userBoosts
          );
          exportData.userBigrams = sanitizeUserBigrams(items ? items.userBigrams : [], cleanSettings);
          exportData.userTrigrams = sanitizeUserTrigrams(items ? items.userTrigrams : [], cleanSettings);
        }
        if (wantSnippets) {
          exportData.userSnippets = sanitizeUserSnippets(items ? items.userSnippets : {});
        }
        if (wantKeyModel) {
          const rawKeyMisses = items && isPlainObject(items.typingStats) ? items.typingStats.keyMisses : {};
          exportData.personalKeyMisses = sanitizeKeyMisses(rawKeyMisses);
        }
        if (wantUsageMetrics) {
          exportData.usageMetrics = sanitizeUsageMetrics(items ? items.usageMetrics : null);
        }

        const payload = {
          format: 'ru-en-t9-backup',
          schemaVersion: BACKUP_SCHEMA_VERSION,
          appVersion: '1.0.0',
          exportedAt: new Date().toISOString(),
          data: exportData
        };

        const jsonText = JSON.stringify(payload, null, 2);
        const dateTag = new Date().toISOString().slice(0, 10);
        const fileName = `t9-backup-${dateTag}.json`;
        const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        if (document.body) document.body.appendChild(a);
        if (typeof a.click === 'function') a.click();
        if (a.parentNode) a.parentNode.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setFeedback(backupFeedbackEl, `Запрошено скачивание резервной копии ${fileName}. Проверьте файл в загрузках.`, 'ok');
      })
      .catch((err) => {
        setFeedback(
          backupFeedbackEl,
          `Ошибка чтения хранилища при экспорте: ${err && err.message ? err.message : String(err)}`,
          'error'
        );
      });
  });

  btnImportJsonEl.addEventListener('click', () => {
    inputImportJsonEl.value = '';
    if (typeof inputImportJsonEl.click === 'function') {
      inputImportJsonEl.click();
    }
  });

  inputImportJsonEl.addEventListener('change', () => {
    const files = inputImportJsonEl.files;
    const file = files && files[0];
    if (!file) return;

    if (typeof file.size === 'number' && file.size > MAX_BACKUP_FILE_BYTES) {
      hidePendingImportConfirm();
      setFeedback(backupFeedbackEl, 'Файл слишком большой (лимит 10 МБ)', 'error');
      return;
    }

    const handleRawText = (rawText) => {
      if (inputImportJsonEl) inputImportJsonEl.value = '';
      const result = parseAndValidateBackup(rawText);
      if (!result.ok) {
        hidePendingImportConfirm();
        setFeedback(backupFeedbackEl, result.error, 'error');
        return;
      }
      if (!chrome.storage || !chrome.storage.local) return;

      if (Array.isArray(result.dropped) && result.dropped.length > 0 && importConfirmBoxEl) {
        showPendingImportConfirm(result);
        return;
      }

      hidePendingImportConfirm();
      commitValidatedImport(result);
    };

    if (typeof file.text === 'function') {
      file.text().then(handleRawText).catch(() => setFeedback(backupFeedbackEl, 'Не удалось прочитать файл', 'error'));
      return;
    }
    if (typeof FileReader !== 'undefined') {
      const reader = new FileReader();
      reader.onload = () => handleRawText(String(reader.result || ''));
      reader.onerror = () => setFeedback(backupFeedbackEl, 'Не удалось прочитать файл', 'error');
      reader.readAsText(file);
    }
  });

  btnResetSettingsEl.addEventListener('click', () => {
    const preserved = {
      disabledSites: currentSettings.disabledSites,
      allowedSites: currentSettings.allowedSites,
      siteFilterMode: currentSettings.siteFilterMode
    };
    const next = normalizeSettings({ ...DEFAULT_SETTINGS, ...preserved });
    savePatch(next, {
      onSuccess: () => {
        fetchStats(next.enabledLanguages);
        setFeedback(resetFeedbackEl, 'Настройки сброшены до значений по умолчанию (словари и сниппеты сохранены)', 'ok');
      },
      onError: (err) => {
        setFeedback(
          resetFeedbackEl,
          `Не удалось сбросить настройки: ${err && err.message ? err.message : String(err)}`,
          'error'
        );
      }
    });
  });

  if (optStoreOriginalWordsEl) optStoreOriginalWordsEl.addEventListener('change', () => {
    const requested = optStoreOriginalWordsEl.checked;
    if (currentStoreOriginalWords === null || wordStorageBusy) { renderWordStoragePolicy(); return; }
    if (requested) {
      renderWordStoragePolicy();
      document.getElementById('disclosure-personal')?.focus();
      return;
    }
    updateWordStoragePolicy(false);
  });
  if (btnRefreshWordStorageEl) btnRefreshWordStorageEl.addEventListener('click', () => updateWordStoragePolicy());

  btnResetAllEl.addEventListener('click', () => {
    if (!confirmResetAllArmed) {
      confirmResetAllArmed = true;
      btnResetAllEl.textContent = 'Нажмите ещё раз для полного сброса';
      setFeedback(resetFeedbackEl, 'Удалятся настройки, словари, связки, сниппеты, журналы и списки сайтов. T9 будет ждать нового согласия. Внешние файлы и буфер обмена останутся.', 'error');
      return;
    }
    confirmResetAllArmed = false;
    btnResetAllEl.textContent = 'Полный сброс всех данных';

    if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
      setFeedback(resetFeedbackEl, 'Не удалось связаться с фоновой службой для сброса', 'error');
      return;
    }

    btnResetAllEl.disabled = true;
    chrome.runtime.sendMessage({ type: 'T9_FULL_RESET' }, (res) => {
      btnResetAllEl.disabled = false;
      const runtimeErr = chrome.runtime && chrome.runtime.lastError;
      if (runtimeErr || !res || !res.ok) {
        const msg =
          (runtimeErr && runtimeErr.message) ||
          (res && res.error) ||
          'ошибка записи в хранилище';
        setFeedback(resetFeedbackEl, `Не удалось выполнить полный сброс: ${msg}. Проверьте текущее состояние данных.`, 'error');
        updateWordStoragePolicy(undefined, true);
        return;
      }

      const freshSettings = normalizeSettings(res.settings || {});
      currentSettings = freshSettings;
      currentUserDict = {};
      currentIgnoredWords = {};
      currentSuppressedAutocorrects = {};
      currentUserBigrams = [];
      currentUserTrigrams = [];
      currentSnippets = {};
      currentAutocorrectLog = [];
      currentTypingStats = null;
      currentUsageMetrics = null;
      hidePendingImportConfirm();
      resetSnippetEditForm();
      renderAll();
      renderAutocorrectLog();
      renderTypingStats(null);
      renderUsageMetricsDiag(null);
      fetchStats(freshSettings.enabledLanguages);
      updateStorageUsage();
      updateWordStoragePolicy();
      setFeedback(resetFeedbackEl, 'Выполнен полный сброс всех данных. T9 ждёт нового согласия', 'ok');
    });
  });

  if (btnRefreshDiagEl) {
    btnRefreshDiagEl.addEventListener('click', () => {
      fetchStats(currentSettings.enabledLanguages);
      setFeedback(diagFeedbackEl, 'Метрики обновлены', 'ok');
    });
  }

  if (filterUndoneOnlyEl) {
    filterUndoneOnlyEl.addEventListener('change', renderAutocorrectLog);
  }

  if (btnCopyUndoneJsonEl) {
    btnCopyUndoneJsonEl.addEventListener('click', () => {
      if (Date.now() > clipboardPrivacyConfirmation) {
        clipboardPrivacyConfirmation = Date.now() + 20000;
        btnCopyUndoneJsonEl.textContent = 'Подтвердить копирование в JSON';
        setFeedback(diagFeedbackEl, 'В буфер обмена попадут исходные слова, замены и контекст. Нажмите ещё раз для подтверждения.', 'error');
        return;
      }
      clipboardPrivacyConfirmation = 0;
      btnCopyUndoneJsonEl.textContent = 'Скопировать отмены из последних 50 в JSON';
      const undone = currentAutocorrectLog
        .filter((item) => item && item.undoneByBackspace)
        .reverse()
        .map((item) => ({
          original: item.original,
          replaced: item.replaced,
          prevWord: item.prevWord || '',
          undoneByBackspace: true,
          timestamp: item.timestamp || 0,
          isoTime: item.timestamp ? new Date(item.timestamp).toISOString() : ''
        }));
      const jsonText = JSON.stringify({
        scope: 'recentAutocorrectLog', limit: 50, sampled: currentAutocorrectLog.length, undone
      }, null, 2);

      const finishOk = () => {
        setFeedback(
          diagFeedbackEl,
          `Скопировано отмен: ${undone.length} из последних ${currentAutocorrectLog.length} записей журнала`,
          'ok'
        );
      };

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(jsonText).then(finishOk).catch(() => {
          setFeedback(diagFeedbackEl, 'Не удалось получить доступ к буферу обмена', 'error');
        });
        return;
      }

      if (document.body && typeof document.execCommand === 'function') {
        const ta = document.createElement('textarea');
        ta.value = jsonText;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try {
          if (!document.execCommand('copy')) throw new Error('Буфер обмена недоступен');
          finishOk();
        } catch (_) {
          setFeedback(diagFeedbackEl, 'Буфер обмена недоступен в этом окружении', 'error');
        } finally {
          ta.remove();
        }
      } else {
        setFeedback(diagFeedbackEl, 'Буфер обмена недоступен в этом окружении', 'error');
      }
    });
  }

  if (btnClearAutocorrectLogEl) {
    btnClearAutocorrectLogEl.addEventListener('click', () => {
      if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      chrome.runtime.sendMessage({ type: 'T9_CLEAR_AUTOCORRECT_LOG' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(diagFeedbackEl, 'Не удалось очистить журнал автозамен: ' + profileOperationError(res), 'error');
          return;
        }
        currentAutocorrectLog = [];
        renderAutocorrectLog();
        updateStorageUsage();
        setFeedback(diagFeedbackEl, 'Журнал автозамен очищен', 'ok');
      });
    });
  }

  if (btnClearSuppressedRulesEl) {
    btnClearSuppressedRulesEl.addEventListener('click', () => {
      if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      chrome.runtime.sendMessage({ type: 'T9_CLEAR_SUPPRESSED_AUTOCORRECTS' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(diagFeedbackEl, 'Не удалось очистить правила подавления: ' + profileOperationError(res), 'error');
          return;
        }
        currentSuppressedAutocorrects = {};
        renderAutocorrectLog();
        updateStorageUsage();
        setFeedback(diagFeedbackEl, 'Адаптивные правила подавления очищены', 'ok');
      });
    });
  }

  if (autocorrectLogBodyEl) {
    autocorrectLogBodyEl.addEventListener('click', (event) => {
      const btn = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('.diag-action-btn')
        : null;
      if (!btn || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      const original = btn.dataset.original || '';
      const replaced = btn.dataset.replaced || '';
      const suppressedKey = btn.dataset.suppressedKey || '';
      if (!original) return;

      const msg = suppressedKey
        ? { type: 'T9_UNSUPPRESS_AUTOCORRECT', key: suppressedKey, original }
        : { type: 'T9_SUPPRESS_AUTOCORRECT', original, replaced, mode: 'word', source: 'manual' };

      chrome.runtime.sendMessage(msg, (res) => {
        if (res && res.ok && isPlainObject(res.suppressedAutocorrects)) {
          currentSuppressedAutocorrects = res.suppressedAutocorrects;
          renderAutocorrectLog();
          updateStorageUsage();
          setFeedback(
            diagFeedbackEl,
            suppressedKey
              ? `Автозамена для «${original}» снова разрешена`
              : `Слово «${original}» защищено от автозамены`,
            'ok'
          );
        }
      });
    });
  }

  if (suppressedRulesListEl) {
    suppressedRulesListEl.addEventListener('click', (event) => {
      const delBtn = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('.row-del')
        : null;
      if (!delBtn || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      const key = delBtn.dataset.suppressedKey || '';
      if (!key) return;
      chrome.runtime.sendMessage({ type: 'T9_UNSUPPRESS_AUTOCORRECT', key }, (res) => {
        if (res && res.ok && isPlainObject(res.suppressedAutocorrects)) {
          currentSuppressedAutocorrects = res.suppressedAutocorrects;
          renderAutocorrectLog();
          updateStorageUsage();
          setFeedback(diagFeedbackEl, 'Правило подавления удалено', 'ok');
        }
      });
    });
  }

  if (btnHeatmapRuEl) {
    btnHeatmapRuEl.addEventListener('click', () => {
      activeHeatmapLayout = 'ru';
      renderKeyboardHeatmap(currentTypingStats);
    });
  }

  if (btnHeatmapEnEl) {
    btnHeatmapEnEl.addEventListener('click', () => {
      activeHeatmapLayout = 'en';
      renderKeyboardHeatmap(currentTypingStats);
    });
  }

  if (btnResetTypingStatsEl) {
    btnResetTypingStatsEl.addEventListener('click', () => {
      if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      chrome.runtime.sendMessage({ type: 'T9_CLEAR_TYPING_STATS' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(typingStatsFeedbackEl, 'Не удалось сбросить статистику', 'error');
          return;
        }
        currentTypingStats = res.typingStats || null;
        currentUsageMetrics = res.usageMetrics || null;
        renderTypingStats(currentTypingStats);
        renderUsageMetricsDiag(currentUsageMetrics);
        updateStorageUsage();
        setFeedback(typingStatsFeedbackEl, 'Статистика печати и карта опечаток очищены', 'ok');
      });
    });
  }

  if (heatmapPairsListEl) {
    heatmapPairsListEl.addEventListener('click', (event) => {
      const btn =
        event.target && typeof event.target.closest === 'function'
          ? event.target.closest('.heatmap-pair-del')
          : null;
      if (!btn || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
      const typed = btn.dataset.typed || '';
      const expected = btn.dataset.expected || '';
      if (!typed || !expected) return;

      chrome.runtime.sendMessage({ type: 'T9_REMOVE_PERSONAL_KEY_PAIR', typed, expected }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          setFeedback(typingStatsFeedbackEl, 'Не удалось сбросить пару клавиш', 'error');
          return;
        }
        currentTypingStats = res.typingStats || currentTypingStats;
        renderTypingStats(currentTypingStats);
        updateStorageUsage();
        setFeedback(
          typingStatsFeedbackEl,
          typed === '_omit'
            ? `Сброшен пропуск клавиши «${expected.toUpperCase()}»`
            : `Сброшена пара «${typed.toUpperCase()} → ${expected.toUpperCase()}»`,
          'ok'
        );
      });
    });
  }

  optDebugEl.addEventListener('change', () => savePatch({ debug: optDebugEl.checked }));

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || initialHash === 'disclosure') return;
      const patch = {};
      let languagesChanged = false;
      let logChanged = false;
      let typingStatsChanged = false;
      for (const key of Object.keys(changes)) {
        if (key === 'storeOriginalWords' || key === 'privacyDisclosureCommit') {
          if (!btnResetAllEl.disabled) updateWordStoragePolicy(undefined, true);
        } else if (key === 'userDict') {
          currentUserDict = isPlainObject(changes.userDict.newValue) ? changes.userDict.newValue : {};
        } else if (key === 'ignoredWords') {
          currentIgnoredWords = isPlainObject(changes.ignoredWords.newValue) ? changes.ignoredWords.newValue : {};
        } else if (key === 'userBigrams') {
          currentUserBigrams = Array.isArray(changes.userBigrams.newValue) ? changes.userBigrams.newValue : [];
        } else if (key === 'userTrigrams') {
          currentUserTrigrams = Array.isArray(changes.userTrigrams.newValue) ? changes.userTrigrams.newValue : [];
        } else if (key === 'userSnippets') {
          currentSnippets = isPlainObject(changes.userSnippets.newValue) ? changes.userSnippets.newValue : {};
        } else if (key === 'autocorrectLog') {
          currentAutocorrectLog = Array.isArray(changes.autocorrectLog.newValue)
            ? changes.autocorrectLog.newValue
            : [];
          logChanged = true;
        } else if (key === 'suppressedAutocorrects') {
          currentSuppressedAutocorrects = isPlainObject(changes.suppressedAutocorrects.newValue)
            ? changes.suppressedAutocorrects.newValue
            : {};
          logChanged = true;
        } else if (key === 'typingStats' || key === 'usageMetrics') {
          typingStatsChanged = true;
        } else if (SETTING_KEYS.includes(key)) {
          if (key === 'enabledLanguages') languagesChanged = true;
          patch[key] = changes[key].newValue;
        }
      }
      currentSettings = normalizeSettings({ ...currentSettings, ...patch });
      renderAll();
      if (logChanged) {
        renderAutocorrectLog();
      }
      updateStorageUsage();
      if (languagesChanged || typingStatsChanged) {
        fetchStats(currentSettings.enabledLanguages);
      }
    });
  }

  function applyUiMode(mode) {
    const cleanMode = mode === 'expert' ? 'expert' : 'simple';
    if (document.documentElement) {
      document.documentElement.setAttribute('data-ui-mode', cleanMode);
    }
    if (btnUiModeEl) {
      btnUiModeEl.textContent = cleanMode === 'simple' ? 'Экспертный режим' : 'Простой режим';
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('t9_options_ui_mode', cleanMode);
      }
    } catch (_) {}
  }

  let initialUiMode = 'simple';
  try {
    if (typeof localStorage !== 'undefined') {
      const savedMode = localStorage.getItem('t9_options_ui_mode');
      if (savedMode === 'expert' || savedMode === 'simple') {
        initialUiMode = savedMode;
      }
    }
  } catch (_) {}
  applyUiMode(initialUiMode);
  initDisclosure();

  if (btnUiModeEl) {
    btnUiModeEl.addEventListener('click', () => {
      const cur =
        document.documentElement && document.documentElement.getAttribute('data-ui-mode') === 'expert'
          ? 'expert'
          : 'simple';
      applyUiMode(cur === 'simple' ? 'expert' : 'simple');
    });
  }

  const initialHash =
    typeof window !== 'undefined' && window.location && window.location.hash
      ? String(window.location.hash).replace(/^#/, '')
      : '';
  if (initialHash && panelsByTab[initialHash]) {
    switchTab(initialHash);
  }

  if (initialHash === 'disclosure') {
    window.addEventListener('hashchange', () => window.location.reload(), { once: true });
  } else loadInitial();
})();
