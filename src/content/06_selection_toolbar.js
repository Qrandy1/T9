  function hidePunctuationPreview() {
    selPunctuationPreview = null;
    if (!punctPreviewEl) return;
    clearProtectedLabelsWithin(punctPreviewEl);
    if (punctPreviewListEl) punctPreviewListEl.textContent = '';
    hideProtectedDisplayImmediately();
    punctPreviewEl.classList.remove('is-open');
    punctPreviewEl.setAttribute('aria-hidden', 'true');
    paintProtectedDisplay();
  }

  function hideSelectionToolbar(immediate) {
    selToolbarOpen = false;
    selToolbarTarget = null;
    selToolbarInfo = null;
    selToolbarRequestId += 1;
    hidePunctuationPreview();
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

  function collectContentEditableTextSegments(root) {
    const segments = [];
    let position = 0;
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const text = String(node.data || '');
        segments.push({ node, start: position, end: position + text.length });
        position += text.length;
        return;
      }
      if (node.nodeType === 1) {
        const children = node.childNodes || [];
        for (let i = 0; i < children.length; i += 1) walk(children[i]);
      }
    };
    walk(root);
    return { segments, length: position };
  }

  function textLengthOfNode(node) {
    if (!node) return 0;
    if (node.nodeType === 3) return String(node.data || '').length;
    let total = 0;
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i += 1) total += textLengthOfNode(children[i]);
    return total;
  }

  function contentEditableBoundaryOffset(root, targetNode, targetOffset) {
    if (!root || !targetNode) return -1;
    let position = 0;
    let found = -1;
    const walk = (node) => {
      if (found >= 0 || !node) return;
      if (node.nodeType === 3) {
        const length = String(node.data || '').length;
        if (node === targetNode) {
          found = position + Math.max(0, Math.min(Number(targetOffset) || 0, length));
          return;
        }
        position += length;
        return;
      }
      if (node.nodeType !== 1) return;
      if (node === targetNode) {
        const children = node.childNodes || [];
        const limit = Math.max(0, Math.min(Number(targetOffset) || 0, children.length));
        let extra = 0;
        for (let i = 0; i < limit; i += 1) extra += textLengthOfNode(children[i]);
        found = position + extra;
        return;
      }
      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i += 1) {
        walk(children[i]);
        if (found >= 0) return;
      }
    };
    walk(root);
    return found;
  }

  function resolveTextSegmentPoint(segments, offset, preferPrevious) {
    if (!Array.isArray(segments) || segments.length === 0) return null;
    if (preferPrevious) {
      for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i];
        if (offset >= seg.start && offset <= seg.end) {
          return { node: seg.node, offset: offset - seg.start };
        }
      }
    } else {
      for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i];
        if (offset >= seg.start && offset < seg.end) {
          return { node: seg.node, offset: offset - seg.start };
        }
      }
      const last = segments[segments.length - 1];
      if (offset === last.end) return { node: last.node, offset: last.end - last.start };
    }
    return null;
  }

  function isRichTextEditorRoot(root) {
    if (!root) return false;
    try {
      const selector = '.ProseMirror, .ql-editor, .DraftEditor-root, [data-slate-editor="true"], [data-lexical-editor="true"], rich-textarea';
      if (typeof root.matches === 'function' && root.matches(selector)) return true;
      return typeof root.closest === 'function' && Boolean(root.closest(selector));
    } catch (_) {
      return false;
    }
  }

  function findContentEditableBlock(node, root) {
    let current = node && node.nodeType === 3 ? node.parentNode : node;
    while (current && current !== root) {
      if (
        current.nodeType === 1 &&
        typeof BLOCK_TAGS !== 'undefined' &&
        BLOCK_TAGS.has(String(current.tagName || '').toUpperCase())
      ) {
        return current;
      }
      current = current.parentNode;
    }
    return root;
  }

  function buildContentEditableSelectionModel(root, range) {
    if (!root || !range) return null;
    const absStart = contentEditableBoundaryOffset(root, range.startContainer, range.startOffset);
    const absEnd = contentEditableBoundaryOffset(root, range.endContainer, range.endOffset);
    if (absStart < 0 || absEnd < absStart) return null;
    const items = [];
    let text = '';
    let position = 0;
    let included = false;
    let lastBlock = null;
    const appendSeparator = () => {
      const last = items[items.length - 1];
      if (!last || last.type === 'sep') return;
      items.push({
        type: 'sep',
        analysisStart: text.length,
        analysisEnd: text.length + 1
      });
      text += '\n';
    };
    const walk = (node, block) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const data = String(node.data || '');
        const nodeStart = position;
        const nodeEnd = position + data.length;
        position = nodeEnd;
        const from = Math.max(0, absStart - nodeStart);
        const to = Math.min(data.length, absEnd - nodeStart);
        if (to <= from) return;
        if (included && block !== lastBlock) appendSeparator();
        const analysisStart = text.length;
        const slice = data.slice(from, to);
        items.push({
          type: 'text',
          node,
          localStart: from,
          localEnd: to,
          analysisStart,
          analysisEnd: analysisStart + slice.length
        });
        text += slice;
        included = true;
        lastBlock = block;
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.tagName === 'BR') {
        if (included && position >= absStart && position <= absEnd) appendSeparator();
        return;
      }
      let nextBlock = block;
      if (
        node !== root &&
        typeof BLOCK_TAGS !== 'undefined' &&
        BLOCK_TAGS.has(String(node.tagName || '').toUpperCase())
      ) {
        nextBlock = node;
      }
      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i += 1) walk(children[i], nextBlock);
    };
    walk(root, root);
    return { text, items, absStart, absEnd };
  }

  function mapContentEditableModelEdit(model, start, end) {
    if (!model || !Array.isArray(model.items) || end < start) return null;
    const items = model.items;
    if (start === end) {
      for (let i = items.length - 1; i >= 0; i -= 1) {
        const item = items[i];
        if (item.type !== 'text') continue;
        if (start >= item.analysisStart && start <= item.analysisEnd) {
          const local = item.localStart + (start - item.analysisStart);
          return { node: item.node, localStart: local, localEnd: local };
        }
      }
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.type !== 'text') continue;
        if (start >= item.analysisStart && start < item.analysisEnd) {
          const local = item.localStart + (start - item.analysisStart);
          return { node: item.node, localStart: local, localEnd: local };
        }
      }
      return null;
    }
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type !== 'text') continue;
      if (start >= item.analysisStart && end <= item.analysisEnd) {
        return {
          node: item.node,
          localStart: item.localStart + (start - item.analysisStart),
          localEnd: item.localStart + (end - item.analysisStart)
        };
      }
    }
    return null;
  }

  function setContentEditableSelectionByRootOffsets(root, absStart, absEnd) {
    const data = collectContentEditableTextSegments(root);
    if (!data.segments.length) return;
    const start = Math.max(0, Math.min(absStart, data.length));
    const end = Math.max(start, Math.min(absEnd, data.length));
    const startPoint = resolveTextSegmentPoint(data.segments, start, false) ||
      resolveTextSegmentPoint(data.segments, start, true);
    const endPoint = resolveTextSegmentPoint(data.segments, end, true) ||
      resolveTextSegmentPoint(data.segments, end, false);
    if (!startPoint || !endPoint || typeof document.createRange !== 'function') return;
    try {
      const finalRange = document.createRange();
      finalRange.setStart(startPoint.node, startPoint.offset);
      finalRange.setEnd(endPoint.node, endPoint.offset);
      const sel = getSelectionForNode(root);
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(finalRange);
      }
    } catch (_) {}
  }

  function applyContentEditablePunctuation(target, info, state) {
    const root = target.el;
    const range = info.range;
    if (!root || !range) return false;
    const model = buildContentEditableSelectionModel(root, range);
    if (!model || model.text !== state.expectedText) return false;
    const edits = Array.isArray(state.edits) ? state.edits : [];
    if (edits.length === 0) return false;

    const byNode = new Map();
    const order = [];
    let totalDelta = 0;
    for (const edit of edits) {
      const start = Number(edit.start);
      const end = Number(edit.end);
      const replacement = String(edit.replacement === undefined ? '' : edit.replacement);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || end > model.text.length) {
        return false;
      }
      const mapped = mapContentEditableModelEdit(model, start, end);
      if (!mapped) return false;
      let list = byNode.get(mapped.node);
      if (!list) {
        list = [];
        byNode.set(mapped.node, list);
        order.push(mapped.node);
      }
      list.push({
        localStart: mapped.localStart,
        localEnd: mapped.localEnd,
        replacement
      });
      totalDelta += replacement.length - (end - start);
    }
    if (byNode.size === 0) return false;

    const rich = isRichTextEditorRoot(root);
    const richPlans = [];
    for (const node of order) {
      const list = byNode.get(node);
      const original = String(node.data || '');
      let newData = original;
      let minStart = Infinity;
      let maxEnd = -Infinity;
      list.sort((a, b) => b.localStart - a.localStart || b.localEnd - a.localEnd);
      for (const item of list) {
        if (item.localStart < 0 || item.localEnd < item.localStart || item.localEnd > original.length) return false;
        newData = newData.slice(0, item.localStart) + item.replacement + newData.slice(item.localEnd);
        minStart = Math.min(minStart, item.localStart);
        maxEnd = Math.max(maxEnd, item.localEnd);
      }
      if (rich) {
        const delta = newData.length - original.length;
        richPlans.push({
          node,
          minStart,
          maxEnd,
          newSlice: newData.slice(minStart, maxEnd + delta)
        });
      } else {
        node.data = newData;
      }
    }

    isProgrammaticEdit = true;
    try {
      if (rich) {
        for (let i = richPlans.length - 1; i >= 0; i -= 1) {
          const plan = richPlans[i];
          if (!plan.node || !root.contains(plan.node)) return false;
          const domRange = document.createRange();
          domRange.setStart(plan.node, plan.minStart);
          domRange.setEnd(plan.node, plan.maxEnd);
          if (!replaceContentEditableText(root, domRange, plan.newSlice)) return false;
        }
      } else {
        for (const node of order) {
          const newData = String(node.data || '');
          dispatchInputEvent(root, newData, 'insertReplacementText');
        }
      }
    } finally {
      isProgrammaticEdit = false;
    }

    const selectionEnd = model.absEnd + totalDelta;
    setContentEditableSelectionByRootOffsets(root, model.absStart, selectionEnd);
    return true;
  }

  function applyPunctuationPreviewState(state, info) {
    const target = state && state.target;
    if (!target || !target.el) return false;
    if (target.kind === 'input') {
      return replaceSelectionAndKeepSelected(target, info, state.fixedText);
    }
    if (target.kind === 'contenteditable') {
      return applyContentEditablePunctuation(target, info, state);
    }
    return false;
  }

  function positionPunctuationPreview(anchor) {
    if (!punctPreviewEl) return;
    const vv = window.visualViewport;
    const viewportW = vv && vv.width > 0 ? Math.min(window.innerWidth, vv.width) : window.innerWidth;
    const viewportH = vv && vv.height > 0 ? Math.min(window.innerHeight, vv.height) : window.innerHeight;
    const margin = 8;
    const gap = 8;
    const rect = typeof punctPreviewEl.getBoundingClientRect === 'function'
      ? punctPreviewEl.getBoundingClientRect()
      : null;
    const panelW = (rect && rect.width) || 340;
    const panelH = (rect && rect.height) || 180;
    let top = anchor.bottom + gap;
    if (top + panelH > viewportH - margin) {
      top = Math.max(margin, anchor.top - gap - panelH);
    }
    if (top < margin) top = margin;
    const maxLeft = Math.max(margin, viewportW - panelW - margin);
    const desiredLeft = anchor.left + ((anchor.width || 0) - panelW) / 2;
    const left = Math.min(Math.max(desiredLeft, margin), maxLeft);
    punctPreviewEl.style.top = `${Math.round(top)}px`;
    punctPreviewEl.style.left = `${Math.round(left)}px`;
  }

  function showPunctuationPreview(target, info, data, expectedText) {
    if (!punctPreviewEl) return;
    applyThemeAttributes();
    const fixedText = String(data.fixedText || '');
    const edits = Array.isArray(data.edits) ? data.edits : [];
    selPunctuationPreview = {
      target,
      expectedText: expectedText !== undefined ? expectedText : info.text,
      fixedText,
      edits,
      selectionCheck: captureEditContext(target)
    };
    if (punctPreviewTitleEl) {
      punctPreviewTitleEl.textContent = `Пунктуация · изменений: ${edits.length || Number(data.changedCount) || 1}`;
    }
    if (punctPreviewTextEl) setProtectedText(punctPreviewTextEl, fixedText, true);
    if (punctPreviewListEl) {
      clearProtectedLabelsWithin(punctPreviewListEl);
      punctPreviewListEl.textContent = '';
      for (const edit of edits.slice(0, 8)) {
        const item = document.createElement('div');
        item.className = 't9-punct-item';
        const from = edit.original === '' ? '∅' : String(edit.original);
        const to = edit.replacement === '' ? '∅' : String(edit.replacement);
        setProtectedText(item, `${from} → ${to}${edit.reason ? ` · ${edit.reason}` : ''}`);
        punctPreviewListEl.appendChild(item);
      }
    }
    punctPreviewEl.setAttribute('aria-hidden', 'false');
    const anchor = info.rect || target.el.getBoundingClientRect();
    measureProtectedLabels();
    positionPunctuationPreview(anchor);
    punctPreviewEl.classList.add('is-open');
    paintProtectedDisplay();
  }

  function runPunctuationPreviewAction(action) {
    const state = selPunctuationPreview;
    if (!state) return;
    const target = state.target;
    if (action !== 'accept') {
      hidePunctuationPreview();
      if (target && target.el) {
        const info = getEditableSelectionInfo(target);
        if (info) showSelectionToolbar(target, info);
        else hideSelectionToolbar();
      } else {
        hideSelectionToolbar();
      }
      return;
    }
    if (!protectedViewReady(punctPreviewEl) || !target || !target.el || !state.selectionCheck || !state.selectionCheck()) {
      hidePunctuationPreview();
      hideSelectionToolbar();
      return;
    }
    const liveInfo = getEditableSelectionInfo(target);
    if (!liveInfo) {
      hidePunctuationPreview();
      hideSelectionToolbar();
      return;
    }
    let analysisText = liveInfo.text;
    if (target.kind === 'contenteditable' && liveInfo.range) {
      const model = buildContentEditableSelectionModel(target.el, liveInfo.range);
      if (model) analysisText = model.text;
    }
    if (analysisText !== state.expectedText) {
      hidePunctuationPreview();
      hideSelectionToolbar();
      return;
    }
    const applied = applyPunctuationPreviewState(state, liveInfo);
    hidePunctuationPreview();
    if (applied) {
      if (settings.showAutocorrectToast) showStatusToast('Пунктуация применена', 1200);
      const nextInfo = getEditableSelectionInfo(target);
      if (nextInfo) showSelectionToolbar(target, nextInfo);
      else hideSelectionToolbar();
    } else {
      if (settings.showAutocorrectToast) showStatusToast('Не удалось применить пунктуацию к выделению', 1600);
      hideSelectionToolbar();
    }
  }

  function getEditableSelectionInfo(target) {
    if (!settings.selectionToolbarEnabled || !target || !target.el) return null;
    if (!isContextTargetAllowed(target)) return null;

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
    hidePunctuationPreview();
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
    if (!liveInfo || !liveInfo.text) {
      hideSelectionToolbar(true);
      return;
    }
    const structuralUnsupported = Boolean(liveInfo.range && !canReplaceRange(target.el, liveInfo.range));
    if (action !== 'punctuation') hidePunctuationPreview();

    if (action === 'punctuation') {
      hidePunctuationPreview();
      const reqId = ++selToolbarRequestId;
      let expectedText = liveInfo.text;
      if (target.kind === 'contenteditable' && liveInfo.range) {
        const model = buildContentEditableSelectionModel(target.el, liveInfo.range);
        if (model && model.text) expectedText = model.text;
      }
      const selection = captureEditContext(target);
      sendBackgroundMessage(
        {
          type: 'T9_FIX_SELECTION',
          punctuationOnly: true,
          text: expectedText,
          smartRussianCommas: settings.smartRussianCommas,
          typographySpaces: settings.typographySpaces !== false,
          typographyQuotes: settings.typographyQuotes !== false,
          typographyEllipsis: settings.typographyEllipsis !== false,
          typographyDash: settings.typographyDash !== false,
          typographyRanges: settings.typographyRanges !== false,
          enabledLanguages: settings.enabledLanguages
        },
        (res) => {
          if (reqId !== selToolbarRequestId) return;
          if (!isTargetFocused(target) || !isExtensionActiveOnSite(target.el)) {
            hidePunctuationPreview();
            hideSelectionToolbar();
            return;
          }
          const currentInfo = getEditableSelectionInfo(target);
          let currentAnalysisText = currentInfo ? currentInfo.text : '';
          if (currentInfo && target.kind === 'contenteditable' && currentInfo.range) {
            const currentModel = buildContentEditableSelectionModel(target.el, currentInfo.range);
            if (currentModel) currentAnalysisText = currentModel.text;
          }
          if (!currentInfo || currentAnalysisText !== expectedText || !selection()) {
            hidePunctuationPreview();
            hideSelectionToolbar();
            return;
          }
          if (!res || !res.ok) {
            hidePunctuationPreview();
            if (settings.showAutocorrectToast) showStatusToast('Не удалось проверить пунктуацию', 1400);
            return;
          }
          if (res.changedCount > 0 && res.fixedText && res.fixedText !== currentAnalysisText) {
            showPunctuationPreview(target, currentInfo, res, expectedText);
          } else {
            hidePunctuationPreview();
            if (settings.showAutocorrectToast) showStatusToast('Пунктуация уже верна', 1200);
          }
        }
      );
      return;
    }

    if (structuralUnsupported) {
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
          typographySpaces: settings.typographySpaces !== false,
          typographyQuotes: settings.typographyQuotes !== false,
          typographyEllipsis: settings.typographyEllipsis !== false,
          typographyDash: settings.typographyDash !== false,
          typographyRanges: settings.typographyRanges !== false,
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

