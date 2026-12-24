  function getInputTokenBeforeCursor(el) {
    if (!isEligibleInputEl(el)) return null;
    if (typeof el.selectionStart !== 'number' || typeof el.selectionEnd !== 'number') {
      return null;
    }
    if (el.selectionStart !== el.selectionEnd) {
      return null;
    }

    const caret = el.selectionStart;
    const value = el.value || '';
    const before = value.slice(0, caret);
    const after = value.slice(caret);
    const afterTail = extractWordTailAfter(after);
    const isMidWord = afterTail.length > 0;

    if (!isMidWord) {
      const calc = extractInlineCalcFromLine(before, caret, el);
      if (calc) {
        return {
          mode: 'calc',
          prefix: calc.rawToken,
          fullWord: calc.rawToken,
          isMidWord: false,
          prevWord: null,
          prev2Word: null,
          start: calc.start,
          end: calc.end,
          canAutocorrect: false,
          snippet: null,
          calcResult: calc.calcResult
        };
      }
    }

    // Режим подсказки следующего слова сразу после пробела или запятой+пробела (только если не внутри слова).
    if (!isMidWord) {
      const afterSpaceMatch = before.match(AFTER_SPACE_WORD_RE);
      if (afterSpaceMatch) {
        const ctxPrev = extractPrevContext(before);
        if (ctxPrev.prevWord) {
          return {
            mode: 'next',
            prefix: '',
            fullWord: '',
            isMidWord: false,
            prevWord: ctxPrev.prevWord,
            prev2Word: ctxPrev.prev2Word,
            prev3Word: ctxPrev.prev3Word,
            prev4Word: ctxPrev.prev4Word,
            leftContext: ctxPrev.leftContext,
            prevPunct: '',
            prevClauseWord: null,
            isBOS: false,
            start: caret,
            end: caret,
            canAutocorrect: false,
            snippet: null
          };
        }
      }
      const afterCommaMatch = before.match(AFTER_COMMA_SPACE_RE);
      if (afterCommaMatch) {
        const ctxComma = extractPrevContext(before);
        if (ctxComma.prevPunct === ',') {
          return {
            mode: 'next',
            prefix: '',
            fullWord: '',
            isMidWord: false,
            prevWord: '',
            prev2Word: null,
            prev3Word: null,
            prev4Word: null,
            leftContext: ctxComma.leftContext,
            prevPunct: ',',
            prevClauseWord: ctxComma.prevClauseWord,
            isBOS: false,
            start: caret,
            end: caret,
            canAutocorrect: false,
            snippet: null
          };
        }
      }
    }

    const chunkMatch = before.match(/([^\s]+)$/);
    if (!chunkMatch) return null;

    const snippet = !isMidWord ? matchSnippetForChunk(chunkMatch[1], before) : null;
    const parsed = parseChunkToToken(chunkMatch[1], caret, true);

    if (!parsed && !snippet) return null;

    if (snippet) {
      return {
        mode: 'snippet',
        prefix: snippet.rawTrigger,
        fullWord: snippet.rawTrigger,
        isMidWord: false,
        prevWord: null,
        prev2Word: null,
        start: caret - snippet.triggerStartOffsetFromEnd,
        end: caret,
        canAutocorrect: false,
        snippet
      };
    }

    const prefixStart = parsed.start;
    const beforeCurrent = before.slice(0, prefixStart);
    const prevCtx = extractPrevContext(beforeCurrent);

    const wordEnd = isMidWord ? caret + afterTail.length : parsed.end;
    const fullWord = isMidWord ? parsed.prefix + afterTail : parsed.prefix;

    return {
      mode: 'prefix',
      prefix: parsed.prefix,
      fullWord,
      isMidWord,
      prevWord: prevCtx.prevWord,
      prev2Word: prevCtx.prev2Word,
      prev3Word: prevCtx.prev3Word,
      prev4Word: prevCtx.prev4Word,
      leftContext: prevCtx.leftContext,
      prevPunct: prevCtx.prevPunct,
      prevClauseWord: prevCtx.prevClauseWord,
      isBOS: prevCtx.isBOS,
      start: parsed.start,
      end: wordEnd,
      canAutocorrect: !isMidWord && parsed.canAutocorrect,
      isLayoutPunct: Boolean(parsed.isLayoutPunct),
      snippet
    };
  }

  function isBlockBoundary(node, root) {
    if (!node || node === root || node.nodeType !== 1) return false;
    const tag = (node.tagName || '').toUpperCase();
    // Never build a text range spanning a protected/private inline subtree.
    return BLOCK_TAGS.has(tag) || INLINE_VOID_TAGS.has(tag) || isHiddenContextElement(node) ||
      isSensitiveField(node) || String(node.getAttribute?.('contenteditable') || '').toLowerCase() === 'false';
  }

  function findPreviousTextNodeInBlock(node, root) {
    let cur = node;
    while (cur && cur !== root) {
      let sib = cur.previousSibling;
      while (sib) {
        if (sib.nodeType === 3) {
          if (sib.data && sib.data.length > 0) return sib;
          sib = sib.previousSibling;
          continue;
        }
        if (isBlockBoundary(sib, root)) {
          return null;
        }
        if (sib.nodeType === 1) {
          const deepest = findLastTextDescendant(sib, root);
          if (deepest === false) return null; // Внутри встретился BR или блок.
          if (deepest) return deepest;
        }
        sib = sib.previousSibling;
      }
      cur = cur.parentNode;
      if (isBlockBoundary(cur, root)) {
        return null;
      }
    }
    return null;
  }

  function findLastTextDescendant(node, root) {
    if (node.nodeType === 3) {
      return node.data && node.data.length > 0 ? node : null;
    }
    if (isBlockBoundary(node, root)) {
      return false;
    }
    const children = node.childNodes;
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const res = findLastTextDescendant(children[i], root);
      if (res === false) return false;
      if (res) return res;
    }
    return null;
  }

  function findNextTextNodeInBlock(node, root) {
    let cur = node;
    while (cur && cur !== root) {
      let sib = cur.nextSibling;
      while (sib) {
        if (sib.nodeType === 3) {
          if (sib.data && sib.data.length > 0) return sib;
          sib = sib.nextSibling;
          continue;
        }
        if (isBlockBoundary(sib, root)) {
          return null;
        }
        if (sib.nodeType === 1) {
          const first = findFirstTextDescendant(sib, root);
          if (first === false) return null;
          if (first) return first;
        }
        sib = sib.nextSibling;
      }
      cur = cur.parentNode;
      if (isBlockBoundary(cur, root)) {
        return null;
      }
    }
    return null;
  }

  function findFirstTextDescendant(node, root) {
    if (node.nodeType === 3) {
      return node.data && node.data.length > 0 ? node : null;
    }
    if (isBlockBoundary(node, root)) {
      return false;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i += 1) {
      const res = findFirstTextDescendant(children[i], root);
      if (res === false) return false;
      if (res) return res;
    }
    return null;
  }

  function getCharAfterCaret(root, caretRange) {
    if (isPrivateContextBranch(caretRange.endContainer)) return '';
    const container = caretRange.endContainer;
    const offset = caretRange.endOffset;

    if (container.nodeType === 3) {
      if (offset < container.data.length) {
        return container.data[offset];
      }
      const nextText = findNextTextNodeInBlock(container, root);
      return nextText ? nextText.data[0] : '';
    }

    if (container.nodeType === 1) {
      const children = container.childNodes;
      for (let i = offset; i < children.length; i += 1) {
        const res = findFirstTextDescendant(children[i], root);
        if (res === false) return '';
        if (res) return res.data[0];
      }
      const nextText = findNextTextNodeInBlock(container, root);
      return nextText ? nextText.data[0] : '';
    }

    return '';
  }

  function collectBackwardSegments(root, caretRange, maxChars, maxSpaces = 3) {
    const segments = [];
    if (isPrivateContextBranch(caretRange.startContainer)) return segments;
    let collectedLen = 0;
    let curNode = null;
    let curEndOffset = 0;

    const startContainer = caretRange.startContainer;
    const startOffset = caretRange.startOffset;

    if (startContainer.nodeType === 3) {
      curNode = startContainer;
      curEndOffset = startOffset;
    } else if (startContainer.nodeType === 1) {
      if (startOffset > 0) {
        const prevChild = startContainer.childNodes[startOffset - 1];
        const lastText = findLastTextDescendant(prevChild, root);
        if (lastText && lastText !== false) {
          curNode = lastText;
          curEndOffset = lastText.data.length;
        } else if (lastText === null) {
          curNode = findPreviousTextNodeInBlock(prevChild, root);
          curEndOffset = curNode ? curNode.data.length : 0;
        }
      } else {
        curNode = findPreviousTextNodeInBlock(startContainer, root);
        curEndOffset = curNode ? curNode.data.length : 0;
      }
    }

    let spaceCount = 0;
    while (curNode && collectedLen < maxChars) {
      if (curEndOffset > 0) {
        const start = Math.max(0, curEndOffset - (maxChars - collectedLen));
        const slice = curNode.data.slice(start, curEndOffset);
        segments.unshift({ node: curNode, start, end: curEndOffset, text: slice });
        collectedLen += slice.length;
        const matches = slice.match(/[\s\u00A0]/g);
        if (matches) {
          spaceCount += matches.length;
          // Собираем до 2 слов в блоке (для биграмм), если текст ещё короткий.
          if (spaceCount >= maxSpaces || collectedLen >= maxChars) {
            break;
          }
        }
      }
      curNode = findPreviousTextNodeInBlock(curNode, root);
      curEndOffset = curNode ? curNode.data.length : 0;
    }

    return segments;
  }

  function collectForwardSegments(root, caretRange, maxChars) {
    const segments = [];
    if (isPrivateContextBranch(caretRange.endContainer)) return segments;
    let collectedLen = 0;
    let curNode = null;
    let curStartOffset = 0;

    const endContainer = caretRange.endContainer;
    const endOffset = caretRange.endOffset;

    if (endContainer.nodeType === 3) {
      curNode = endContainer;
      curStartOffset = endOffset;
    } else if (endContainer.nodeType === 1) {
      const children = endContainer.childNodes;
      if (endOffset < children.length) {
        const nextChild = children[endOffset];
        const firstText = findFirstTextDescendant(nextChild, root);
        if (firstText && firstText !== false) {
          curNode = firstText;
          curStartOffset = 0;
        } else if (firstText === null) {
          curNode = findNextTextNodeInBlock(nextChild, root);
          curStartOffset = 0;
        }
      } else {
        curNode = findNextTextNodeInBlock(endContainer, root);
        curStartOffset = 0;
      }
    }

    while (curNode && collectedLen < maxChars) {
      if (curStartOffset < curNode.data.length) {
        const end = Math.min(curNode.data.length, curStartOffset + maxChars - collectedLen);
        const slice = curNode.data.slice(curStartOffset, end);
        segments.push({ node: curNode, start: curStartOffset, end, text: slice });
        collectedLen += slice.length;
        if (/[\s\u200B-\u200D\uFEFF]/.test(slice)) {
          break;
        }
      }
      curNode = findNextTextNodeInBlock(curNode, root);
      curStartOffset = 0;
    }

    return segments;
  }

  function buildRangeForSuffix(segments, caretRange, charCount) {
    let remaining = charCount;
    let startNode = null;
    let startOffset = 0;

    for (let i = segments.length - 1; i >= 0; i -= 1) {
      const seg = segments[i];
      if (seg.text.length >= remaining) {
        startNode = seg.node;
        startOffset = seg.end - remaining;
        remaining = 0;
        break;
      }
      remaining -= seg.text.length;
    }

    if (!startNode || remaining > 0) return null;

    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(caretRange.startContainer, caretRange.startOffset);
    return range;
  }

  function buildRangeForWordSpan(backSegments, forwardSegments, caretRange, beforeLen, afterLen) {
    const startRange = buildRangeForSuffix(backSegments, caretRange, beforeLen);
    if (!startRange) return null;
    if (afterLen <= 0) return startRange;

    let remaining = afterLen;
    let endNode = null;
    let endOffset = 0;

    for (let i = 0; i < forwardSegments.length; i += 1) {
      const seg = forwardSegments[i];
      if (seg.text.length >= remaining) {
        endNode = seg.node;
        endOffset = seg.start + remaining;
        remaining = 0;
        break;
      }
      remaining -= seg.text.length;
    }

    if (!endNode || remaining > 0) return null;

    const spanRange = document.createRange();
    spanRange.setStart(startRange.startContainer, startRange.startOffset);
    spanRange.setEnd(endNode, endOffset);
    return spanRange;
  }

  // Firefox can move a ProseMirror caret from the end of a text node
  // to the equivalent boundary immediately after it in its parent paragraph.
  // Do not mutate the native selection or cross a mark, atom or line break.
  function editorRange(root, sel) {
    const range = sel.getRangeAt(0);
    const {startContainer, startOffset} = range;
    if (!range.collapsed || startContainer.nodeType !== 1 || !startOffset ||
        !root.classList?.contains('ProseMirror')) return range;
    const text = startContainer.childNodes[startOffset - 1];
    if (text?.nodeType !== 3 || !text.length) return range;
    const caret = range.cloneRange();
    caret.setStart(text, text.length);
    caret.collapse(true);
    return caret;
  }

  function getContentEditableTokenBeforeCursor(root) {
    const sel = getSelectionForNode(root);
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;

    const caretRange = editorRange(root, sel);
    if (!root.contains(caretRange.startContainer)) return null;

    const forwardSegments = collectForwardSegments(root, caretRange, 64);
    const forwardText = forwardSegments
      .map((s) => s.text)
      .join('')
      .replace(/[\u200B-\u200D\uFEFF]/g, ' ')
      .replace(/\u00A0/g, ' ');
    const afterTail = extractWordTailAfter(forwardText);
    // A strict context cap may cut a pathological unbroken token in two.
    // Never convert a truncated tail into an editable replacement range.
    if (forwardText.length >= 64 && afterTail.length === forwardText.length) return null;
    const isMidWord = afterTail.length > 0;

    const segments = collectBackwardSegments(root, caretRange, 192, settings.inlineCalculatorEnabled ? 12 : 6);
    if (segments.length === 0) return null;

    const fullText = segments.map((s) => s.text).join('');
    const cleanText = fullText.replace(/[\u200B-\u200D\uFEFF]/g, ' ').replace(/\u00A0/g, ' ');
    if (fullText.length >= 192 && !/\s/.test(cleanText)) return null;

    if (!isMidWord) {
      const calc = extractInlineCalcFromLine(cleanText, fullText.length, root);
      if (calc) {
        const calcRange = buildRangeForSuffix(segments, caretRange, calc.rawToken.length);
        if (calcRange && calcRange.toString().replace(/\u00A0/g, ' ') === calc.rawToken) {
          return {
            mode: 'calc',
            prefix: calc.rawToken,
            fullWord: calc.rawToken,
            isMidWord: false,
            prevWord: null,
            prev2Word: null,
            start: calc.start,
            end: calc.end,
            canAutocorrect: false,
            snippet: null,
            calcResult: calc.calcResult,
            wordRange: calcRange,
            blockSignatureText: cleanText.slice(-32)
          };
        }
      }
    }

    // Режим подсказки следующего слова сразу после пробела или запятой+пробела в contenteditable.
    if (!isMidWord) {
      const afterSpaceMatch = cleanText.match(AFTER_SPACE_WORD_RE);
      if (afterSpaceMatch) {
        const ctxPrev = extractPrevContext(cleanText);
        if (ctxPrev.prevWord) {
          const emptyRange = caretRange.cloneRange();
          emptyRange.collapse(true);
          return {
            mode: 'next',
            prefix: '',
            fullWord: '',
            isMidWord: false,
            prevWord: ctxPrev.prevWord,
            prev2Word: ctxPrev.prev2Word,
            prev3Word: ctxPrev.prev3Word,
            prev4Word: ctxPrev.prev4Word,
            leftContext: ctxPrev.leftContext,
            prevPunct: '',
            prevClauseWord: null,
            isBOS: false,
            start: fullText.length,
            end: fullText.length,
            canAutocorrect: false,
            snippet: null,
            wordRange: emptyRange,
            blockSignatureText: cleanText.slice(-32)
          };
        }
      }
      const afterCommaMatch = cleanText.match(AFTER_COMMA_SPACE_RE);
      if (afterCommaMatch) {
        const ctxComma = extractPrevContext(cleanText);
        if (ctxComma.prevPunct === ',') {
          const emptyRange = caretRange.cloneRange();
          emptyRange.collapse(true);
          return {
            mode: 'next',
            prefix: '',
            fullWord: '',
            isMidWord: false,
            prevWord: '',
            prev2Word: null,
            prev3Word: null,
            prev4Word: null,
            leftContext: ctxComma.leftContext,
            prevPunct: ',',
            prevClauseWord: ctxComma.prevClauseWord,
            isBOS: false,
            start: fullText.length,
            end: fullText.length,
            canAutocorrect: false,
            snippet: null,
            wordRange: emptyRange,
            blockSignatureText: cleanText.slice(-32)
          };
        }
      }
    }

    const chunkMatch = cleanText.match(/([^\s]+)$/);
    if (!chunkMatch) return null;

    const snippet = !isMidWord ? matchSnippetForChunk(chunkMatch[1], cleanText) : null;
    const parsed = parseChunkToToken(chunkMatch[1], fullText.length, true);

    if (!parsed && !snippet) return null;

    if (snippet) {
      const snipRange = buildRangeForSuffix(
        segments,
        caretRange,
        snippet.triggerStartOffsetFromEnd
      );
      const rawSnipText = snipRange
        ? snipRange.toString().replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u00A0/g, ' ')
        : '';
      if (!snipRange || rawSnipText !== snippet.rawTrigger) return null;

      return {
        mode: 'snippet',
        prefix: snippet.rawTrigger,
        fullWord: snippet.rawTrigger,
        isMidWord: false,
        prevWord: null,
        prev2Word: null,
        start: fullText.length - snippet.triggerStartOffsetFromEnd,
        end: fullText.length,
        canAutocorrect: false,
        snippet,
        wordRange: snipRange,
        blockSignatureText: cleanText.slice(-32)
      };
    }

    const wordRange = buildRangeForWordSpan(
      segments,
      forwardSegments,
      caretRange,
      parsed.prefix.length,
      afterTail.length
    );
    if (!wordRange) return null;

    const expectedSpanText = parsed.prefix + afterTail;
    const rawSpanText = wordRange
      .toString()
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ');
    if (rawSpanText !== expectedSpanText) {
      return null;
    }

    const beforeCurrent = cleanText.slice(0, cleanText.length - parsed.prefix.length);
    const prevCtx = extractPrevContext(beforeCurrent);

    return {
      mode: 'prefix',
      prefix: parsed.prefix,
      fullWord: expectedSpanText,
      isMidWord,
      prevWord: prevCtx.prevWord,
      prev2Word: prevCtx.prev2Word,
      prev3Word: prevCtx.prev3Word,
      prev4Word: prevCtx.prev4Word,
      leftContext: prevCtx.leftContext,
      prevPunct: prevCtx.prevPunct,
      prevClauseWord: prevCtx.prevClauseWord,
      isBOS: prevCtx.isBOS,
      start: parsed.start,
      end: parsed.end + afterTail.length,
      canAutocorrect: !isMidWord && parsed.canAutocorrect,
      isLayoutPunct: Boolean(parsed.isLayoutPunct),
      snippet,
      wordRange,
      blockSignatureText: cleanText.slice(-32)
    };
  }

  function getTokenBeforeCursor(target) {
    if (!isContextTargetAllowed(target)) return null;
    if (target.kind === 'input') {
      return getInputTokenBeforeCursor(target.el);
    }
    return getContentEditableTokenBeforeCursor(target.el);
  }

  function applyCase(word, prefix) {
    if (!word || !prefix) return word;
    const first = prefix[0];
    const isEnToRuLayout = /[а-яёА-ЯЁ]/.test(word) && EN_TO_RU_LAYOUT_CHARS_RE.test(prefix);

    if (isEnToRuLayout) {
      let hasUpper = false;
      let hasLowerLetter = false;
      let hasLowerPunct = false;
      for (let i = 0; i < prefix.length; i += 1) {
        const ch = prefix[i];
        if ((ch >= 'A' && ch <= 'Z') || SHIFTED_EN_TO_RU_UPPER_SET.has(ch)) {
          hasUpper = true;
        } else if (ch >= 'a' && ch <= 'z') {
          hasLowerLetter = true;
        } else if (EN_TO_RU_LAYOUT_PUNCT_RE.test(ch)) {
          hasLowerPunct = true;
        }
      }
      if (
        prefix.length >= 2 &&
        hasUpper &&
        !hasLowerLetter &&
        (!hasLowerPunct || /[A-Z]{2,}/.test(prefix.replace(/[^A-Za-z]/g, '')))
      ) {
        return word.toUpperCase();
      }
      if ((first >= 'A' && first <= 'Z') || SHIFTED_EN_TO_RU_UPPER_SET.has(first)) {
        return word[0].toUpperCase() + word.slice(1);
      }
      return word;
    }

    const isAllUpper =
      prefix.length >= 2 &&
      prefix === prefix.toUpperCase() &&
      prefix !== prefix.toLowerCase();

    if (isAllUpper) {
      return word.toUpperCase();
    }

    if (first === first.toUpperCase() && first !== first.toLowerCase()) {
      return word[0].toUpperCase() + word.slice(1);
    }

    return word;
  }

  function getFieldSignature(target, wordInfo) {
    const tag =
      wordInfo.mode === 'next'
        ? `next:${wordInfo.prevWord || ''}:${wordInfo.prevPunct || ''}:${wordInfo.prevClauseWord || ''}`
        : `${wordInfo.prefix}|${wordInfo.fullWord || ''}`;
    if (target.kind === 'input') {
      return `in:${wordInfo.start}:${wordInfo.end}:${tag}`;
    }
    return `ce:${wordInfo.blockSignatureText}:${tag}`;
  }

  function previewOnly(el) {
    return Boolean(el && el.closest && el.closest('[data-slate-editor="true"]'));
  }

  // A single replacement cannot preserve marks, atoms or block boundaries.
  function canReplaceRange(root, range) {
    return !previewOnly(root) && range && root.contains(range.startContainer) &&
      (range.collapsed || (range.startContainer === range.endContainer && range.startContainer.nodeType === 3));
  }

  function canReplaceInput(el, replacement, start, end) {
    return !(el.maxLength >= 0 && el.value.length - (end - start) + replacement.length > el.maxLength);
  }

  function dispatchInputEvent(el, data, inputType) {
    try {
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          cancelable: false,
          inputType: inputType || 'insertReplacementText',
          data: data || ''
        })
      );
    } catch (_) {
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    }
  }

  // Undo restores the temporary replacement selection. Restore the user's
  // original caret only for this exact undo unit, leaving native history intact.
  const inputHistory = new WeakMap();
  function restoreInputSelection(el, type) {
    const edit = inputHistory.get(el);
    if (!edit) return;
    if (type === 'historyUndo' && el.value === edit.before) {
      el.setSelectionRange(edit.start, edit.end, edit.direction);
    } else if (type === 'historyRedo' && el.value === edit.after) {
      el.setSelectionRange(edit.caret, edit.caret);
    } else {
      inputHistory.delete(el);
    }
  }

  // Нативное изменение value для корректной работы с React/Vue-инпутами.
  function replaceInputFieldText(el, replacement, start, end, nextCaretOverride) {
    if (!canReplaceInput(el, replacement, start, end)) return false;
    isProgrammaticEdit = true;
    try {
      const tag = (el.tagName || '').toUpperCase();
      const proto =
        tag === 'TEXTAREA' && typeof HTMLTextAreaElement !== 'undefined'
          ? HTMLTextAreaElement.prototype
          : typeof HTMLInputElement !== 'undefined'
            ? HTMLInputElement.prototype
            : null;

      const currentVal = el.value || '';
      const nextVal = currentVal.slice(0, start) + replacement + currentVal.slice(end);
      const nextCaret =
        typeof nextCaretOverride === 'number' && Number.isFinite(nextCaretOverride)
          ? Math.max(0, Math.min(nextVal.length, nextCaretOverride))
          : start + replacement.length;

      // Native editing adds an undo unit and emits one composed input event.
      const command = replacement ? 'insertText' : 'delete';
      if (typeof document.execCommand === 'function' && typeof document.queryCommandSupported === 'function' &&
          document.queryCommandSupported(command) && typeof el.setSelectionRange === 'function' &&
          isTargetFocused({kind: 'input', el})) {
        const edit = {before: currentVal, after: nextVal, caret: nextCaret,
          start: el.selectionStart, end: el.selectionEnd, direction: el.selectionDirection};
        let selectionSet = false;
        try {
          el.setSelectionRange(start, end);
          selectionSet = true;
        } catch (_) {}
        if (selectionSet) {
          let handled = false;
          try {
            handled = document.execCommand(command, false, replacement);
          } catch (_) {}
          if (el.value === nextVal) {
            inputHistory.set(el, edit);
            try {
              el.setSelectionRange(nextCaret, nextCaret);
            } catch (_) {}
            return true;
          }
          // A controlled field may have processed the event and reformatted the result.
          if (handled || el.value !== currentVal) return false;
        }
      }

      let usedNativeSetter = false;
      if (proto) {
        try {
          const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
          if (descriptor && typeof descriptor.set === 'function') {
            descriptor.set.call(el, nextVal);
            usedNativeSetter = true;
          }
        } catch (_) {
          usedNativeSetter = false;
        }
      }

      if (!usedNativeSetter) {
        if (typeof el.setRangeText === 'function') {
          el.setRangeText(replacement, start, end, 'end');
        } else {
          el.value = nextVal;
        }
      }

      if (typeof el.setSelectionRange === 'function') {
        try {
          el.setSelectionRange(nextCaret, nextCaret);
        } catch (_) {
          el.selectionStart = nextCaret;
          el.selectionEnd = nextCaret;
        }
      } else {
        el.selectionStart = nextCaret;
        el.selectionEnd = nextCaret;
      }

      dispatchInputEvent(el, replacement, 'insertReplacementText');
      return el.value === nextVal;
    } finally {
      isProgrammaticEdit = false;
    }
  }

  function replaceContentEditableText(root, wordRange, replacement) {
    if (!canReplaceRange(root, wordRange)) return false;
    if (!isTargetFocused({ kind: 'contenteditable', el: root })) {
      root.focus({ preventScroll: true });
    }

    const sel = getSelectionForNode(root);
    if (!sel) return false;

    isProgrammaticEdit = true;
    try {
      // The fallback temporarily selects the replacement span. If the editor
      // vetoes the edit, restore the user's original selection before allowing
      // the native key. Capture endpoints, not a live Range that may drift.
      const original = sel.rangeCount ? sel.getRangeAt(0) : null;
      const snapshotPoint = (node, offset) => ({node, offset, text: node?.nodeType === 3 ? node.data : null});
      const originalStart = snapshotPoint(original?.startContainer, original?.startOffset);
      const originalEnd = snapshotPoint(original?.endContainer, original?.endOffset);
      const originalAnchor = snapshotPoint(sel.anchorNode, sel.anchorOffset);
      const originalFocus = snapshotPoint(sel.focusNode, sel.focusOffset);
      function restoredOffset(point) {
        const {node, offset, text} = point;
        if (!node || !root.contains(node) || !Number.isInteger(offset)) return null;
        if (text === null || node.data === text) return offset;
        // A vetoing editor may only add/remove its zero-width decorations.
        // Restore the same visible offset, never an offset into different text.
        if (stripZeroWidth(node.data) !== stripZeroWidth(text)) return null;
        const visibleOffset = stripZeroWidth(text.slice(0, offset)).length;
        let pos = 0, visible = 0;
        while (pos < node.data.length) {
          const decorative = /[\u200B-\u200D\uFEFF]/.test(node.data[pos]);
          if (visible >= visibleOffset && !decorative) break;
          if (!decorative) visible++;
          pos++;
        }
        return pos;
      }
      function declineEdit() {
        if (!isTargetFocused({kind:'contenteditable', el:root})) return false;
        try {
          const anchor = restoredOffset(originalAnchor), focus = restoredOffset(originalFocus);
          if (anchor !== null && focus !== null && typeof sel.setBaseAndExtent === 'function') {
            sel.setBaseAndExtent(originalAnchor.node, anchor, originalFocus.node, focus);
          } else {
            const start = restoredOffset(originalStart), end = restoredOffset(originalEnd);
            if (start !== null && end !== null) {
              const range = document.createRange();
              range.setStart(originalStart.node, start);
              range.setEnd(originalEnd.node, end);
              sel.removeAllRanges();
              sel.addRange(range);
            }
          }
        } catch (_) {} // A reconciled editor may have detached the old nodes.
        return false;
      }
      const beforeSnapshot = root.textContent;
      const stripZeroWidth = (s) => String(s || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
      const beforeNorm = stripZeroWidth(beforeSnapshot);
      const rangeNorm = stripZeroWidth(wordRange.toString());
      const replNorm = stripZeroWidth(replacement);
      // Quill records the current selection in its own undo stack. Give it
      // the range directly before selecting any text in the DOM.
      if (root.classList?.contains('ql-editor') && !wordRange.collapsed &&
          typeof StaticRange === 'function' && typeof InputEvent === 'function') {
        const {startContainer, startOffset, endContainer, endOffset} = wordRange;
        const range = new StaticRange({startContainer, startOffset, endContainer, endOffset});
        const event = new InputEvent('beforeinput', {
          bubbles: true, cancelable: true, composed: true, inputType: 'insertReplacementText',
          data: replacement, targetRanges: [range]
        });
        if (event.getTargetRanges?.().length) {
          const allowed = root.dispatchEvent(event);
          if (stripZeroWidth(root.textContent) !== beforeNorm) return true;
          if (!allowed || root.textContent !== beforeSnapshot) return declineEdit();
        }
      }
      sel.removeAllRanges();
      sel.addRange(wordRange);

      let executed = false;
      if (typeof document.execCommand === 'function') {
        try {
          executed = document.execCommand('insertText', false, replacement);
        } catch (_) {
          executed = false;
        }
      }

      const afterExecNorm = stripZeroWidth(root.textContent);
      if (afterExecNorm === beforeNorm && root.textContent !== beforeSnapshot && rangeNorm !== replNorm) {
        return declineEdit();
      }
      if (executed && afterExecNorm === beforeNorm && rangeNorm !== replNorm) {
        executed = false;
      }

      // Если редактор (например, Slate/Draft.js/Lexical) перехватил beforeinput и уже обновил DOM, не вставляем повторно.
      let editorHandledItself = !executed && afterExecNorm !== beforeNorm;

      // Адаптер для современных редакторов (ProseMirror/Safari -> insertReplacementText, затем Lexical/Slate -> insertText).
      if (!executed && !editorHandledItself && typeof InputEvent === 'function') {
        // 1 = text changed, 0 = ignored, -1 = explicit veto/no substantive
        // change. An ignored event can try the next adapter; a veto cannot.
        const tryDispatchBeforeInput = (inputType) => {
          let allowed = true;
          try {
            const biEv = new InputEvent('beforeinput', {
              bubbles: true,
              cancelable: true,
              inputType,
              data: replacement
            });
            try {
              Object.defineProperty(biEv, 'getTargetRanges', {
                value: () => [wordRange],
                configurable: true
              });
            } catch (_) {}
            allowed = root.dispatchEvent(biEv);
          } catch (_) {}
          if (stripZeroWidth(root.textContent) !== beforeNorm) return 1;
          return !allowed || root.textContent !== beforeSnapshot ? -1 : 0;
        };

        const outcome = tryDispatchBeforeInput('insertReplacementText') || tryDispatchBeforeInput('insertText');
        if (outcome < 0) return declineEdit();
        editorHandledItself = outcome > 0;
      }

      // Запасной адаптер через синтетический paste (для редакторов вроде Discord/Slate без execCommand).
      if (
        !executed &&
        !editorHandledItself &&
        typeof ClipboardEvent === 'function' &&
        typeof DataTransfer === 'function'
      ) {
        let allowed = true;
        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', replacement);
          const pasteEv = new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt
          });
          // Firefox may construct a ClipboardEvent with an empty payload,
          // even when DataTransfer was populated. Do not send an empty or
          // unreadable synthetic paste to an editor that may replace content.
          let payload;
          try { payload = pasteEv.clipboardData?.getData?.('text/plain'); } catch (_) {}
          if (payload !== replacement) return declineEdit();
          allowed = root.dispatchEvent(pasteEv);
        } catch (_) {}
        if (stripZeroWidth(root.textContent) !== beforeNorm) editorHandledItself = true;
        else if (!allowed || root.textContent !== beforeSnapshot) return declineEdit();
      }

      if (!executed && !editorHandledItself) {
        wordRange.deleteContents();
        const textNode = document.createTextNode(replacement);
        wordRange.insertNode(textNode);
        wordRange.setStartAfter(textNode);
        wordRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(wordRange);
        dispatchInputEvent(root, replacement, 'insertText');
      } else if (sel.rangeCount > 0 && !sel.isCollapsed && typeof sel.collapseToEnd === 'function') {
        sel.collapseToEnd();
      }
    } finally {
      isProgrammaticEdit = false;
    }

    return true;
  }

