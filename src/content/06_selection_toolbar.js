  function hideSelectionToolbar(immediate) {
    selToolbarOpen = false;
    selToolbarTarget = null;
    selToolbarInfo = null;
    selToolbarRequestId += 1;
    if (!selToolbarEl) return;
    selToolbarEl.setAttribute('aria-hidden', 'true');
    if (immediate) {
      selToolbarEl.style.transition = 'none';
      selToolbarEl.classList.remove('is-open');
      void selToolbarEl.offsetWidth;
      selToolbarEl.style.transition = '';
    } else {
      selToolbarEl.classList.remove('is-open');
    }
  }

  function getEditableSelectionInfo(target) {
    if (!settings.selectionToolbarEnabled || !target || !target.el) return null;
    if (!isExtensionActiveOnSite(target.el) || isSensitiveField(target.el)) return null;

    const fieldRect = target.el.getBoundingClientRect();
    if (target.kind === 'input') {
      const el = target.el;
      const start = typeof el.selectionStart === 'number' ? el.selectionStart : -1;
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : -1;
      if (start < 0 || end <= start) return null;
      const text = (el.value || '').slice(start, end);
      if (text.trim().length < 2 || text.length > 2000) return null;
      const startRect = getInputCaretRect(el, fieldRect, start);
      const endRect = getInputCaretRect(el, fieldRect, end);
      let rect = endRect || startRect || fieldRect;
      if (startRect && endRect && Math.abs(startRect.top - endRect.top) < 4) {
        const left = Math.min(startRect.left, endRect.left);
        const right = Math.max(startRect.right, endRect.right);
        rect = {
          left,
          right,
          top: Math.min(startRect.top, endRect.top),
          bottom: Math.max(startRect.bottom, endRect.bottom),
          width: Math.abs(endRect.left - startRect.left),
          height: Math.max(startRect.height, endRect.height)
        };
      }
      return {
        target,
        text,
        start,
        end,
        range: null,
        rect
      };
    }

    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!target.el.contains(range.startContainer) || !target.el.contains(range.endContainer)) {
      return null;
    }
    const text = range.toString();
    if (text.trim().length < 2 || text.length > 2000) return null;
    const rawRect = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;
    const rect =
      rawRect && (rawRect.width > 0 || rawRect.height > 0 || rawRect.top > 0 || rawRect.left > 0)
        ? rawRect
        : fieldRect;
    return {
      target,
      text,
      start: -1,
      end: -1,
      range: range.cloneRange(),
      rect
    };
  }

  function cycleSelectionCase(text) {
    if (!text) return text;
    const letters = text.replace(/[^a-zA-Zа-яА-ЯёЁ]/g, '');
    if (!letters) return text;

    const isAllUpper =
      letters === letters.toUpperCase() && letters !== letters.toLowerCase();
    if (isAllUpper) {
      return text.toLowerCase();
    }

    const isAllLower = letters === letters.toLowerCase();
    if (isAllLower) {
      const lower = text.toLowerCase();
      return lower.replace(/[a-zа-яё]/, (ch) => ch.toUpperCase());
    }

    return text.toUpperCase();
  }

  function replaceSelectionAndKeepSelected(target, info, nextText) {
    if (!target || !target.el) return false;
    if (target.kind === 'input') {
      if (!replaceInputFieldText(target.el, nextText, info.start, info.end)) return false;
      if (typeof target.el.setSelectionRange === 'function') {
        try {
          target.el.setSelectionRange(info.start, info.start + nextText.length);
        } catch (_) {}
      }
      return true;
    }

    if (!info.range) return false;
    const ok = replaceContentEditableText(target.el, info.range, nextText);
    if (!ok) return false;

    if (nextText.indexOf('\n') === -1) {
      const sel = getSelectionForNode(target.el);
      if (sel && sel.rangeCount > 0) {
        const endRange = sel.getRangeAt(0).cloneRange();
        endRange.collapse(false);
        const segs = collectBackwardSegments(target.el, endRange, nextText.length + 4);
        const newRange = buildRangeForSuffix(segs, endRange, nextText.length);
        if (newRange) {
          sel.removeAllRanges();
          sel.addRange(newRange);
        }
      }
    }
    return true;
  }

  function showSelectionToolbar(target, info) {
    if (!info || !ensurePopup() || !selToolbarEl) return;
    applyThemeAttributes();
    hidePopup(true);

    selToolbarTarget = target;
    selToolbarInfo = info;
    selToolbarOpen = true;
    selToolbarEl.setAttribute('aria-hidden', 'false');

    const vv = window.visualViewport;
    const viewportW = vv && vv.width > 0 ? Math.min(window.innerWidth, vv.width) : window.innerWidth;
    const viewportH = vv && vv.height > 0 ? Math.min(window.innerHeight, vv.height) : window.innerHeight;
    const margin = 8;
    const gap = 8;

    const tbRect = selToolbarEl.getBoundingClientRect ? selToolbarEl.getBoundingClientRect() : null;
    const tbW = (tbRect && tbRect.width) || 240;
    const tbH = (tbRect && tbRect.height) || 30;
    const anchor = info.rect || target.el.getBoundingClientRect();

    let top = anchor.top - gap - tbH;
    if (top < margin) {
      top = Math.min(anchor.bottom + gap, Math.max(margin, viewportH - tbH - margin));
    }
    const maxLeft = Math.max(margin, viewportW - tbW - margin);
    const desiredLeft = anchor.left + ((anchor.width || 0) - tbW) / 2;
    const left = Math.min(Math.max(desiredLeft, margin), maxLeft);

    selToolbarEl.style.top = `${Math.round(top)}px`;
    selToolbarEl.style.left = `${Math.round(left)}px`;
    selToolbarEl.classList.add('is-open');
  }

  function updateSelectionToolbar(target) {
    if (!target || !isTargetFocused(target)) {
      hideSelectionToolbar();
      return false;
    }
    const info = getEditableSelectionInfo(target);
    if (!info) {
      hideSelectionToolbar();
      return false;
    }
    showSelectionToolbar(target, info);
    return true;
  }

  function runSelectionToolbarAction(action) {
    if (!selToolbarTarget || !selToolbarTarget.el) {
      hideSelectionToolbar(true);
      return;
    }
    const target = selToolbarTarget;
    const liveInfo = getEditableSelectionInfo(target);
    if (!liveInfo || !liveInfo.text || (liveInfo.range && !canReplaceRange(target.el, liveInfo.range))) {
      hideSelectionToolbar(true);
      return;
    }

    if (action === 'layout') {
      const converted = toggleLayoutString(liveInfo.text);
      if (converted !== liveInfo.text) {
        if (!replaceSelectionAndKeepSelected(target, liveInfo, converted)) return;
        if (settings.showAutocorrectToast) {
          showStatusToast('Раскладка переключена', 1200);
        }
      }
      const nextInfo = getEditableSelectionInfo(target);
      if (nextInfo) showSelectionToolbar(target, nextInfo);
      else hideSelectionToolbar();
      return;
    }

    if (action === 'case') {
      const cycled = cycleSelectionCase(liveInfo.text);
      if (cycled !== liveInfo.text) {
        if (!replaceSelectionAndKeepSelected(target, liveInfo, cycled)) return;
        if (settings.showAutocorrectToast) {
          showStatusToast('Регистр изменён', 1200);
        }
      }
      const nextInfo = getEditableSelectionInfo(target);
      if (nextInfo) showSelectionToolbar(target, nextInfo);
      else hideSelectionToolbar();
      return;
    }

    if (action === 'fix') {
      const reqId = ++selToolbarRequestId;
      const expectedText = liveInfo.text;
      const selection = captureEditContext(target);
      sendBackgroundMessage(
        {
          type: 'T9_FIX_SELECTION',
          text: expectedText,
          allowTypos: settings.autocorrectTypos,
          allowLayout: settings.autocorrectLayout,
          autoYo: settings.yoMode === 'force',
          yoMode: settings.yoMode,
          minAutocorrectLength: settings.minAutocorrectLength,
          aggressiveness: settings.autocorrectAggressiveness,
          keyboardProximity: settings.keyboardProximity,
          hyphenSupport: settings.hyphenSupport,
          ignoreUppercase: settings.ignoreUppercase,
          ignoreWordsWithDigits: settings.ignoreWordsWithDigits,
          protectSlang: settings.protectSlang,
          priorityLanguage: settings.priorityLanguage,
          layoutDirection: settings.layoutDirection,
          smartRussianCommas: settings.smartRussianCommas,
          enabledLanguages: settings.enabledLanguages,
          sessionWords: getRelevantSessionWords(target, '', 'next')
        },
        (res) => {
          if (reqId !== selToolbarRequestId) return;
          if (!isTargetFocused(target) || !isExtensionActiveOnSite(target.el)) return;
          const currentInfo = getEditableSelectionInfo(target);
          if (!currentInfo || currentInfo.text !== expectedText || !selection()) {
            hideSelectionToolbar();
            return;
          }
          if (res && res.ok && res.changedCount > 0 && res.fixedText && res.fixedText !== currentInfo.text) {
            if (!replaceSelectionAndKeepSelected(target, currentInfo, res.fixedText)) return;
            if (settings.showAutocorrectToast) {
              showStatusToast(`Исправлено слов: ${res.changedCount}`, 1400);
            }
          } else if (settings.showAutocorrectToast) {
            showStatusToast('Опечаток не найдено', 1200);
          }
          const nextInfo = getEditableSelectionInfo(target);
          if (nextInfo) showSelectionToolbar(target, nextInfo);
          else hideSelectionToolbar();
        }
      );
      return;
    }

    if (action === 'translit') {
      const reqId = ++selToolbarRequestId;
      const expectedText = liveInfo.text;
      const selection = captureEditContext(target);
      sendBackgroundMessage(
        {
          type: 'T9_TRANSLIT_SELECTION',
          text: expectedText,
          yoMode: settings.yoMode,
          hyphenSupport: settings.hyphenSupport,
          protectSlang: settings.protectSlang
        },
        (res) => {
          if (reqId !== selToolbarRequestId) return;
          if (!isTargetFocused(target) || !isExtensionActiveOnSite(target.el)) return;
          const currentInfo = getEditableSelectionInfo(target);
          if (!currentInfo || currentInfo.text !== expectedText || !selection()) {
            hideSelectionToolbar();
            return;
          }
          if (
            res &&
            res.ok &&
            res.changedCount > 0 &&
            res.transliteratedText &&
            res.transliteratedText !== currentInfo.text
          ) {
            if (!replaceSelectionAndKeepSelected(target, currentInfo, res.transliteratedText)) return;
            if (settings.showAutocorrectToast) {
              showStatusToast(`Транслит переведён (${res.changedCount})`, 1400);
            }
          } else if (settings.showAutocorrectToast) {
            showStatusToast('Латинский транслит не найден', 1200);
          }
          const nextInfo = getEditableSelectionInfo(target);
          if (nextInfo) showSelectionToolbar(target, nextInfo);
          else hideSelectionToolbar();
        }
      );
    }
  }

