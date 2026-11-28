(function () {
  'use strict';

  if (globalThis.__RU_T9_INITIALIZED__) {
    return;
  }
  globalThis.__RU_T9_INITIALIZED__ = true;

  const MAX_SUGGESTIONS = 5;
  const MIN_PREFIX_LENGTH = 1;
  const MIN_AUTOCORRECT_LENGTH = 3;
  const HOST_ID = 'ru-t9-extension-host';
  const WORD_CHAR_RE = /^[a-zA-Zа-яА-ЯёЁ]/;
  const PURE_WORD_RE = /^[a-zA-Zа-яА-ЯёЁ]+$/;
  const AUTOCORRECT_TRIGGERS = new Set([' ', '.', ',', '!', '?', ';', ':']);
  const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DIV', 'DL', 'DT',
    'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3',
    'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE',
    'SECTION', 'TABLE', 'TD', 'TH', 'TR', 'UL'
  ]);
  const CODE_EDITOR_SELECTOR =
    '.monaco-editor, .CodeMirror, .cm-editor, .ace_editor, pre, code';
  const MIRROR_STYLE_PROPS = [
    'direction', 'width', 'paddingTop', 'paddingRight',
    'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
    'borderBottomWidth', 'borderLeftWidth', 'fontStyle', 'fontVariant',
    'fontWeight', 'fontStretch', 'fontSize', 'fontFamily', 'lineHeight',
    'letterSpacing', 'wordSpacing', 'textAlign', 'textTransform', 'textIndent',
    'tabSize'
  ];

  let hostEl = null;
  let shadowRoot = null;
  let popupEl = null;
  let listEl = null;
  let hintEl = null;
  let latencyEl = null;
  let mirrorEl = null;

  let activeTarget = null; // { kind: 'input' | 'contenteditable', el: HTMLElement }
  let suggestions = [];
  let selectedIndex = 0;
  let isOpen = false;
  let currentAutocorrect = null; // { signature, word, reason }
  let currentAutocorrectReason = null;
  let dismissedSignature = null;
  let undoneSignature = null;
  let lastAutocorrect = null;
  let latestRequestId = 0;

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

  function isInsideCodeEditor(el) {
    if (!el || typeof el.closest !== 'function') return false;
    if (el.closest(CODE_EDITOR_SELECTOR)) return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    return /\b(inputarea|ace_text-input|cm-content)\b/.test(cls);
  }

  function isEligibleInputEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    if (isInsideCodeEditor(el)) return false;

    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA') {
      return true;
    }

    if (tag === 'INPUT') {
      const attrType = (el.getAttribute('type') || 'text').trim().toLowerCase();
      const propType = (el.type || '').toLowerCase();
      // Строго игнорируем type="password" и любые нетекстовые типы полей.
      if (attrType === 'password' || propType === 'password') {
        return false;
      }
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

    if (isEligibleInputEl(el)) {
      return { kind: 'input', el };
    }

    if (isContentEditableEl(el)) {
      let root = el;
      while (root.parentElement && isContentEditableEl(root.parentElement)) {
        root = root.parentElement;
      }
      if (isInsideCodeEditor(root) || isInsideCodeEditor(el)) {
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
    if (el.getAttribute('role') === 'textbox' && !isInsideCodeEditor(el)) {
      if (isContentEditableEl(el)) {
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

  function parseChunkToToken(rawChunk, caretEnd) {
    if (!rawChunk) return null;

    let token = rawChunk;
    const sepMatch = token.match(/(?:^|.*[,;!?(\["'«{])([^,;!?(\["'«{]+)$/);
    if (sepMatch) {
      token = sepMatch[1];
    }

    if (!token) return null;

    // Строгое правило: игнорируем токены с цифрами, @, #, http и с точками/слэшами (URL/email).
    if (/^(@|#|http)/i.test(token) || /\d/.test(token) || /[./\\:@#]/.test(token)) {
      return null;
    }

    if (!PURE_WORD_RE.test(token) || token.length < MIN_PREFIX_LENGTH) {
      return null;
    }

    return {
      prefix: token,
      start: caretEnd - token.length,
      end: caretEnd,
      canAutocorrect: token.length >= MIN_AUTOCORRECT_LENGTH
    };
  }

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

    if (WORD_CHAR_RE.test(after)) {
      return null;
    }

    const chunkMatch = before.match(/([^\s]+)$/);
    if (!chunkMatch) return null;

    return parseChunkToToken(chunkMatch[1], caret);
  }

  function isBlockBoundary(node, root) {
    if (!node || node === root || node.nodeType !== 1) return false;
    return BLOCK_TAGS.has((node.tagName || '').toUpperCase());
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

  function collectBackwardSegments(root, caretRange, maxChars) {
    const segments = [];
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

    while (curNode && collectedLen < maxChars) {
      if (curEndOffset > 0) {
        const slice = curNode.data.slice(0, curEndOffset);
        segments.unshift({ node: curNode, start: 0, end: curEndOffset, text: slice });
        collectedLen += slice.length;
        if (/[\s\u200B-\u200D\uFEFF]/.test(slice)) {
          break;
        }
      }
      curNode = findPreviousTextNodeInBlock(curNode, root);
      curEndOffset = curNode ? curNode.data.length : 0;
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

  function getContentEditableTokenBeforeCursor(root) {
    if (typeof window.getSelection !== 'function') return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;

    const caretRange = sel.getRangeAt(0);
    if (!root.contains(caretRange.startContainer)) return null;

    const nextChar = getCharAfterCaret(root, caretRange);
    if (nextChar && WORD_CHAR_RE.test(nextChar)) {
      return null;
    }

    const segments = collectBackwardSegments(root, caretRange, 128);
    if (segments.length === 0) return null;

    const fullText = segments.map((s) => s.text).join('');
    const cleanText = fullText.replace(/[\u200B-\u200D\uFEFF]/g, ' ');
    const chunkMatch = cleanText.match(/([^\s]+)$/);
    if (!chunkMatch) return null;

    const parsed = parseChunkToToken(chunkMatch[1], fullText.length);
    if (!parsed) return null;

    const wordRange = buildRangeForSuffix(segments, caretRange, parsed.prefix.length);
    if (!wordRange) return null;

    if (wordRange.toString() !== parsed.prefix) {
      return null;
    }

    return {
      prefix: parsed.prefix,
      start: parsed.start,
      end: parsed.end,
      canAutocorrect: parsed.canAutocorrect,
      wordRange,
      blockSignatureText: cleanText.slice(-32)
    };
  }

  function getTokenBeforeCursor(target) {
    if (!target) return null;
    if (target.kind === 'input') {
      return getInputTokenBeforeCursor(target.el);
    }
    return getContentEditableTokenBeforeCursor(target.el);
  }

  function applyCase(word, prefix) {
    if (!prefix) return word;
    const first = prefix[0];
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
    if (target.kind === 'input') {
      return `in:${wordInfo.start}:${wordInfo.end}:${wordInfo.prefix}`;
    }
    return `ce:${wordInfo.blockSignatureText}:${wordInfo.prefix}`;
  }

  function dispatchInputEvent(el, data, inputType) {
    try {
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: false,
          inputType: inputType || 'insertReplacementText',
          data: data || ''
        })
      );
    } catch (_) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // Нативное изменение value для корректной работы с React/Vue-инпутами.
  function replaceInputFieldText(el, replacement, start, end) {
    const tag = (el.tagName || '').toUpperCase();
    const proto =
      tag === 'TEXTAREA' && typeof HTMLTextAreaElement !== 'undefined'
        ? HTMLTextAreaElement.prototype
        : typeof HTMLInputElement !== 'undefined'
          ? HTMLInputElement.prototype
          : null;

    const currentVal = el.value || '';
    const nextVal = currentVal.slice(0, start) + replacement + currentVal.slice(end);
    const nextCaret = start + replacement.length;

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
  }

  function replaceContentEditableText(root, wordRange, replacement) {
    if (!isTargetFocused({ kind: 'contenteditable', el: root })) {
      root.focus({ preventScroll: true });
    }

    const sel = window.getSelection();
    if (!sel) return false;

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

    if (!executed) {
      wordRange.deleteContents();
      const textNode = document.createTextNode(replacement);
      wordRange.insertNode(textNode);
      wordRange.setStartAfter(textNode);
      wordRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(wordRange);
      dispatchInputEvent(root, replacement, 'insertText');
    }

    return true;
  }

  function ensurePopup() {
    if (popupEl && hostEl && hostEl.isConnected) {
      return true;
    }

    const mountRoot = document.documentElement || document.body;
    if (!mountRoot) {
      return false;
    }

    hostEl = document.getElementById(HOST_ID);
    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = HOST_ID;
      hostEl.style.cssText =
        'position: fixed !important;' +
        'top: 0 !important;' +
        'left: 0 !important;' +
        'width: 0 !important;' +
        'height: 0 !important;' +
        'overflow: visible !important;' +
        'z-index: 2147483647 !important;' +
        'pointer-events: none !important;' +
        'margin: 0 !important;' +
        'padding: 0 !important;' +
        'border: 0 !important;';
      mountRoot.appendChild(hostEl);
    }

    shadowRoot = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
    shadowRoot.textContent = '';

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
      }
      *, *::before, *::after {
        box-sizing: border-box;
      }
      .t9-mirror {
        position: fixed;
        top: -9999px;
        left: -9999px;
        visibility: hidden;
        pointer-events: none;
        overflow: hidden;
        border-style: solid;
      }
      .t9-popup {
        position: fixed;
        top: 0;
        left: 0;
        display: none;
        min-width: 230px;
        max-width: 320px;
        padding: 4px;
        border-radius: 10px;
        background: #ffffff;
        color: #0f172a;
        border: 1px solid rgba(15, 23, 42, 0.12);
        box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.06);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 13px;
        line-height: 1.35;
        pointer-events: auto;
        user-select: none;
      }
      .t9-popup.is-open {
        display: block;
      }
      .t9-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .t9-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 5px 8px;
        border-radius: 7px;
        cursor: pointer;
        color: #1e293b;
        border-left: 3px solid transparent;
        transition: background-color 80ms ease;
      }
      .t9-item:hover {
        background: #f1f5f9;
      }
      .t9-item.is-active {
        background: #eff6ff;
        color: #1d4ed8;
      }
      .t9-item.is-autocorrect {
        background: #ecfdf5;
        color: #065f46;
        border-left-color: #10b981;
      }
      .t9-item.is-autocorrect.is-active {
        background: #d1fae5;
        color: #064e3b;
        border-left-color: #059669;
      }
      .t9-word {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .t9-prefix {
        font-weight: 700;
      }
      .t9-rest {
        font-weight: 400;
      }
      .t9-autocorrect-word {
        font-weight: 700;
      }
      .t9-badge {
        flex-shrink: 0;
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
        padding: 2px 5px;
        border-radius: 4px;
        border: 1px solid rgba(29, 78, 216, 0.28);
        background: rgba(29, 78, 216, 0.08);
        color: #1d4ed8;
        opacity: 0;
      }
      .t9-item.is-active .t9-badge {
        opacity: 1;
      }
      .t9-item.is-autocorrect .t9-badge {
        opacity: 1;
        border-color: rgba(5, 150, 105, 0.35);
        background: rgba(16, 185, 129, 0.14);
        color: #047857;
      }
      .t9-footer {
        margin-top: 4px;
        padding: 3px 8px 1px;
        border-top: 1px solid rgba(15, 23, 42, 0.07);
        font-size: 10.5px;
        color: #64748b;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .t9-latency {
        flex-shrink: 0;
        font-variant-numeric: tabular-nums;
        color: #0f766e;
        font-weight: 600;
      }
      @media (prefers-color-scheme: dark) {
        .t9-popup {
          background: #1e293b;
          color: #f1f5f9;
          border-color: rgba(148, 163, 184, 0.22);
          box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
        }
        .t9-item {
          color: #e2e8f0;
        }
        .t9-item:hover {
          background: rgba(148, 163, 184, 0.12);
        }
        .t9-item.is-active {
          background: rgba(59, 130, 246, 0.22);
          color: #93c5fd;
        }
        .t9-item.is-autocorrect {
          background: rgba(16, 185, 129, 0.16);
          color: #6ee7b7;
          border-left-color: #10b981;
        }
        .t9-item.is-autocorrect.is-active {
          background: rgba(16, 185, 129, 0.28);
          color: #a7f3d0;
          border-left-color: #34d399;
        }
        .t9-badge {
          border-color: rgba(147, 197, 253, 0.35);
          background: rgba(59, 130, 246, 0.18);
          color: #bfdbfe;
        }
        .t9-item.is-autocorrect .t9-badge {
          border-color: rgba(52, 211, 153, 0.4);
          background: rgba(16, 185, 129, 0.22);
          color: #a7f3d0;
        }
        .t9-footer {
          border-top-color: rgba(148, 163, 184, 0.16);
          color: #94a3b8;
        }
        .t9-latency {
          color: #5eead4;
        }
      }
    `;

    mirrorEl = document.createElement('div');
    mirrorEl.className = 't9-mirror';
    mirrorEl.setAttribute('aria-hidden', 'true');

    popupEl = document.createElement('div');
    popupEl.className = 't9-popup';
    popupEl.setAttribute('role', 'listbox');
    popupEl.setAttribute('aria-label', 'Т9 подсказки');

    listEl = document.createElement('ul');
    listEl.className = 't9-list';

    const footerEl = document.createElement('div');
    footerEl.className = 't9-footer';

    hintEl = document.createElement('span');
    hintEl.textContent = '↑↓ выбор · Tab ввод · Esc';

    latencyEl = document.createElement('span');
    latencyEl.className = 't9-latency';

    footerEl.appendChild(hintEl);
    footerEl.appendChild(latencyEl);

    popupEl.appendChild(listEl);
    popupEl.appendChild(footerEl);
    shadowRoot.appendChild(style);
    shadowRoot.appendChild(mirrorEl);
    shadowRoot.appendChild(popupEl);

    popupEl.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    popupEl.addEventListener('click', (event) => {
      const target = event.target;
      const item = target && typeof target.closest === 'function' ? target.closest('.t9-item') : null;
      if (!item) return;

      const idx = Number(item.dataset.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < suggestions.length) {
        applySuggestion(idx);
      }
    });

    listEl.addEventListener('mousemove', (event) => {
      const target = event.target;
      const item = target && typeof target.closest === 'function' ? target.closest('.t9-item') : null;
      if (!item) return;

      const idx = Number(item.dataset.index);
      if (Number.isInteger(idx) && idx !== selectedIndex && idx >= 0 && idx < suggestions.length) {
        selectedIndex = idx;
        updateSelectionClasses();
      }
    });

    return true;
  }

  function updateSelectionClasses() {
    if (!listEl) return;
    const items = listEl.children;
    for (let i = 0; i < items.length; i += 1) {
      const active = i === selectedIndex;
      items[i].classList.toggle('is-active', active);
      items[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function renderSuggestions(prefix, timingText) {
    if (!ensurePopup()) return;

    listEl.textContent = '';
    const hasAutocorrect = Boolean(currentAutocorrect);

    for (let i = 0; i < suggestions.length; i += 1) {
      const word = suggestions[i];
      const isAutocorrectRow = hasAutocorrect && i === 0;

      const li = document.createElement('li');
      li.className = 't9-item';
      if (isAutocorrectRow) li.classList.add('is-autocorrect');
      if (i === selectedIndex) li.classList.add('is-active');

      li.dataset.index = String(i);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', i === selectedIndex ? 'true' : 'false');

      const wordSpan = document.createElement('span');
      wordSpan.className = 't9-word';

      if (isAutocorrectRow) {
        const autoSpan = document.createElement('span');
        autoSpan.className = 't9-autocorrect-word';
        autoSpan.textContent = word;
        wordSpan.appendChild(autoSpan);
      } else if (word.toLowerCase().startsWith(prefix.toLowerCase())) {
        const prefixSpan = document.createElement('span');
        prefixSpan.className = 't9-prefix';
        prefixSpan.textContent = word.slice(0, prefix.length);

        const restSpan = document.createElement('span');
        restSpan.className = 't9-rest';
        restSpan.textContent = word.slice(prefix.length);

        wordSpan.appendChild(prefixSpan);
        wordSpan.appendChild(restSpan);
      } else {
        wordSpan.textContent = word;
      }

      const badge = document.createElement('span');
      badge.className = 't9-badge';
      if (isAutocorrectRow) {
        badge.textContent =
          currentAutocorrectReason === 'layout' ? 'раскл. · Space' : 'авто · Space';
      } else {
        badge.textContent = 'Tab';
      }

      li.appendChild(wordSpan);
      li.appendChild(badge);
      listEl.appendChild(li);
    }

    if (hintEl) {
      hintEl.textContent = hasAutocorrect
        ? 'Space автозамена · ↑↓ · Tab · Esc'
        : '↑↓ выбор · Tab ввод · Esc';
    }
    if (latencyEl) {
      latencyEl.textContent = timingText || '';
    }
  }

  function getInputCaretRect(el, fieldRect) {
    if (!mirrorEl || typeof window.getComputedStyle !== 'function') {
      return fieldRect;
    }

    const computed = window.getComputedStyle(el);
    const isTextarea = (el.tagName || '').toUpperCase() === 'TEXTAREA';

    for (let i = 0; i < MIRROR_STYLE_PROPS.length; i += 1) {
      const prop = MIRROR_STYLE_PROPS[i];
      mirrorEl.style[prop] = computed[prop] || '';
    }

    mirrorEl.style.boxSizing = 'border-box';
    mirrorEl.style.width = `${fieldRect.width}px`;
    mirrorEl.style.height = isTextarea ? 'auto' : `${fieldRect.height}px`;
    mirrorEl.style.whiteSpace = isTextarea ? 'pre-wrap' : 'pre';
    mirrorEl.style.overflowWrap = isTextarea ? 'break-word' : 'normal';
    mirrorEl.style.wordWrap = isTextarea ? 'break-word' : 'normal';

    const caretPos = typeof el.selectionStart === 'number' ? el.selectionStart : 0;
    const val = el.value || '';
    mirrorEl.textContent = val.slice(0, caretPos);

    const marker = document.createElement('span');
    marker.textContent = val.slice(caretPos, caretPos + 1) || '.';
    mirrorEl.appendChild(marker);

    const rawX = fieldRect.left + marker.offsetLeft - (el.scrollLeft || 0);
    const rawY = fieldRect.top + marker.offsetTop - (el.scrollTop || 0);
    const lineH =
      marker.offsetHeight ||
      parseFloat(computed.lineHeight) ||
      (parseFloat(computed.fontSize) || 14) * 1.25;

    const clampedX = Math.min(Math.max(rawX, fieldRect.left), fieldRect.right);
    const clampedY = Math.min(Math.max(rawY, fieldRect.top), Math.max(fieldRect.top, fieldRect.bottom - lineH));

    return {
      left: clampedX,
      right: clampedX,
      top: clampedY,
      bottom: Math.min(clampedY + lineH, fieldRect.bottom + 4),
      width: 0,
      height: lineH
    };
  }

  function getContentEditableCaretRect(root, fieldRect, wordRange) {
    if (typeof window.getSelection === 'function') {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0).cloneRange();
        range.collapse(true);

        const clientRects = range.getClientRects ? range.getClientRects() : null;
        if (clientRects && clientRects.length > 0) {
          const r = clientRects[0];
          if (r.height > 0 || r.top > 0 || r.left > 0) {
            return r;
          }
        }

        const bounding = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
        if (bounding && (bounding.height > 0 || bounding.top > 0 || bounding.left > 0)) {
          return bounding;
        }
      }
    }

    if (wordRange && typeof wordRange.getClientRects === 'function') {
      const wRects = wordRange.getClientRects();
      if (wRects && wRects.length > 0) {
        const last = wRects[wRects.length - 1];
        return {
          left: last.right,
          right: last.right,
          top: last.top,
          bottom: last.bottom,
          width: 0,
          height: last.height
        };
      }
    }

    return fieldRect;
  }

  function positionPopup(target, wordRange) {
    if (!popupEl || !target || !target.el) return;

    const fieldRect = target.el.getBoundingClientRect();
    if (
      (fieldRect.width === 0 && fieldRect.height === 0) ||
      fieldRect.bottom < 0 ||
      fieldRect.top > window.innerHeight
    ) {
      hidePopup();
      return;
    }

    const caretRect =
      target.kind === 'input'
        ? getInputCaretRect(target.el, fieldRect)
        : getContentEditableCaretRect(target.el, fieldRect, wordRange);

    popupEl.style.visibility = 'hidden';
    popupEl.classList.add('is-open');

    const popupRect = popupEl.getBoundingClientRect();
    const margin = 8;
    const gap = 5;

    let top = caretRect.bottom + gap;
    const fitsBelow = top + popupRect.height <= window.innerHeight - margin;
    const fitsAbove = caretRect.top - gap - popupRect.height >= margin;

    if (!fitsBelow && fitsAbove) {
      top = caretRect.top - gap - popupRect.height;
    } else if (!fitsBelow) {
      top = Math.max(margin, window.innerHeight - popupRect.height - margin);
    }

    let left = caretRect.left;
    const maxLeft = Math.max(margin, window.innerWidth - popupRect.width - margin);
    if (left > maxLeft) {
      left = maxLeft;
    }
    if (left < margin) {
      left = margin;
    }

    popupEl.style.top = `${Math.round(top)}px`;
    popupEl.style.left = `${Math.round(left)}px`;
    popupEl.style.visibility = 'visible';
  }

  function hidePopup() {
    isOpen = false;
    suggestions = [];
    selectedIndex = 0;
    currentAutocorrect = null;
    currentAutocorrectReason = null;
    if (popupEl) {
      popupEl.classList.remove('is-open');
    }
  }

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

  function updateForTarget(target, { ignoreDismissed = false } = {}) {
    const wordInfo = getTokenBeforeCursor(target);
    if (!wordInfo) {
      latestRequestId += 1;
      dismissedSignature = null;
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

    const allowAutocorrect =
      wordInfo.canAutocorrect && undoneSignature !== expectedSignature;

    const reqId = ++latestRequestId;
    const queryStartedAt = performance.now();

    sendBackgroundMessage(
      {
        type: 'T9_QUERY',
        prefix: wordInfo.prefix,
        limit: MAX_SUGGESTIONS,
        allowAutocorrect
      },
      (response) => {
        if (reqId !== latestRequestId) return;
        if (!isTargetFocused(target)) return;
        if (dismissedSignature === expectedSignature) return;

        const currentWordInfo = getTokenBeforeCursor(target);
        if (
          !currentWordInfo ||
          getFieldSignature(target, currentWordInfo) !== expectedSignature
        ) {
          return;
        }

        if (!response || !response.ok || !Array.isArray(response.suggestions)) {
          hidePopup();
          return;
        }

        const nextSuggestions = response.suggestions.map((word) =>
          applyCase(word, currentWordInfo.prefix)
        );

        if (nextSuggestions.length === 0) {
          hidePopup();
          return;
        }

        const autocorrectWord = response.autocorrect
          ? applyCase(response.autocorrect, currentWordInfo.prefix)
          : null;

        currentAutocorrect =
          autocorrectWord && autocorrectWord !== currentWordInfo.prefix
            ? {
                signature: expectedSignature,
                word: autocorrectWord,
                reason: response.autocorrectReason || 'typo'
              }
            : null;
        currentAutocorrectReason = currentAutocorrect ? currentAutocorrect.reason : null;

        const roundTripMs = performance.now() - queryStartedAt;
        const searchMs = typeof response.tookMs === 'number' ? response.tookMs : roundTripMs;
        const timingText = `${searchMs.toFixed(2)} мс`;

        activeTarget = target;
        suggestions = nextSuggestions;
        selectedIndex = 0;
        isOpen = true;

        renderSuggestions(currentWordInfo.prefix, timingText);
        positionPopup(target, currentWordInfo.wordRange || null);
      }
    );
  }

  function applySuggestion(index) {
    if (!activeTarget || index < 0 || index >= suggestions.length) {
      hidePopup();
      return;
    }

    const word = suggestions[index];
    const wordInfo = getTokenBeforeCursor(activeTarget);
    if (!wordInfo) {
      hidePopup();
      return;
    }

    latestRequestId += 1;
    lastAutocorrect = null;
    undoneSignature = null;

    if (activeTarget.kind === 'input') {
      activeTarget.el.focus({ preventScroll: true });
      replaceInputFieldText(activeTarget.el, word, wordInfo.start, wordInfo.end);
    } else {
      replaceContentEditableText(activeTarget.el, wordInfo.wordRange, word);
    }

    dismissedSignature = null;
    hidePopup();
  }

  function recordLastAutocorrect(target, wordInfo, replacement, triggerChar) {
    if (target.kind === 'input') {
      lastAutocorrect = {
        kind: 'input',
        el: target.el,
        originalWord: wordInfo.prefix,
        replacedWord: replacement,
        triggerChar,
        start: wordInfo.start,
        endWithTrigger: wordInfo.start + replacement.length + triggerChar.length
      };
      return;
    }

    lastAutocorrect = {
      kind: 'contenteditable',
      el: target.el,
      originalWord: wordInfo.prefix,
      replacedWord: replacement,
      triggerChar
    };
  }

  function applyAutocorrectNow(target, wordInfo, replacement, triggerChar) {
    latestRequestId += 1;
    const textWithTrigger = replacement + triggerChar;

    if (target.kind === 'input') {
      target.el.focus({ preventScroll: true });
      replaceInputFieldText(target.el, textWithTrigger, wordInfo.start, wordInfo.end);
    } else {
      replaceContentEditableText(target.el, wordInfo.wordRange, textWithTrigger);
    }

    recordLastAutocorrect(target, wordInfo, replacement, triggerChar);
    dismissedSignature = null;
    undoneSignature = null;
    hidePopup();
  }

  function tryAsyncAutocorrectAfterTrigger(target, wordInfo, triggerChar) {
    const expectedSignature = getFieldSignature(target, wordInfo);

    sendBackgroundMessage(
      {
        type: 'T9_AUTOCORRECT',
        word: wordInfo.prefix
      },
      (response) => {
        if (!response || !response.ok || !response.autocorrect) return;
        if (!isTargetFocused(target)) return;
        if (undoneSignature === expectedSignature) return;

        const replacement = applyCase(response.autocorrect, wordInfo.prefix);
        if (replacement === wordInfo.prefix) return;

        if (target.kind === 'input') {
          const el = target.el;
          const expectedSlice = wordInfo.prefix + triggerChar;
          const expectedCaret = wordInfo.end + triggerChar.length;

          if (
            el.selectionStart !== expectedCaret ||
            el.selectionEnd !== expectedCaret ||
            (el.value || '').slice(wordInfo.start, expectedCaret) !== expectedSlice
          ) {
            return;
          }

          replaceInputFieldText(el, replacement + triggerChar, wordInfo.start, expectedCaret);
          recordLastAutocorrect(target, wordInfo, replacement, triggerChar);
          hidePopup();
          return;
        }

        // Contenteditable fallback
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
        const caretRange = sel.getRangeAt(0);
        if (!target.el.contains(caretRange.startContainer)) return;

        const expectedLen = wordInfo.prefix.length + triggerChar.length;
        const segments = collectBackwardSegments(target.el, caretRange, expectedLen + 4);
        const text = segments.map((s) => s.text).join('');
        const normalizedTail = text.slice(-expectedLen).replace(/\u00A0/g, ' ');
        if (normalizedTail !== wordInfo.prefix + triggerChar) return;

        const range = buildRangeForSuffix(segments, caretRange, expectedLen);
        if (!range) return;

        replaceContentEditableText(target.el, range, replacement + triggerChar);
        recordLastAutocorrect(target, wordInfo, replacement, triggerChar);
        hidePopup();
      }
    );
  }

  function tryUndoLastAutocorrect(target) {
    if (!lastAutocorrect || lastAutocorrect.el !== target.el) return false;

    const expectedSlice = lastAutocorrect.replacedWord + lastAutocorrect.triggerChar;
    const restored = lastAutocorrect.originalWord + lastAutocorrect.triggerChar;

    if (lastAutocorrect.kind === 'input' && target.kind === 'input') {
      const el = target.el;
      if (el.selectionStart !== el.selectionEnd) return false;
      if (el.selectionStart !== lastAutocorrect.endWithTrigger) return false;

      const currentSlice = (el.value || '').slice(
        lastAutocorrect.start,
        lastAutocorrect.endWithTrigger
      );
      if (currentSlice !== expectedSlice) return false;

      replaceInputFieldText(el, restored, lastAutocorrect.start, lastAutocorrect.endWithTrigger);

      undoneSignature = `in:${lastAutocorrect.start}:${
        lastAutocorrect.start + lastAutocorrect.originalWord.length
      }:${lastAutocorrect.originalWord}`;
      lastAutocorrect = null;
      hidePopup();
      return true;
    }

    if (lastAutocorrect.kind === 'contenteditable' && target.kind === 'contenteditable') {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const caretRange = sel.getRangeAt(0);
      if (!target.el.contains(caretRange.startContainer)) return false;

      const len = expectedSlice.length;
      const segments = collectBackwardSegments(target.el, caretRange, len + 16);
      const rawTail = segments.map((s) => s.text).join('');
      const normalizedTail = rawTail.slice(-len).replace(/\u00A0/g, ' ');
      if (normalizedTail !== expectedSlice) return false;

      const undoRange = buildRangeForSuffix(segments, caretRange, len);
      if (!undoRange) return false;

      replaceContentEditableText(target.el, undoRange, restored);

      const ceToken = getContentEditableTokenBeforeCursor(target.el);
      undoneSignature = ceToken ? getFieldSignature(target, ceToken) : null;
      lastAutocorrect = null;
      hidePopup();
      return true;
    }

    return false;
  }

  function handleInput(event) {
    if (isFromOwnHost(event) || event.isComposing) return;

    if (
      event.inputType === 'historyUndo' ||
      event.inputType === 'historyRedo' ||
      event.inputType === 'insertFromPaste'
    ) {
      latestRequestId += 1;
      lastAutocorrect = null;
      hidePopup();
      return;
    }

    const rawNode = getEventTarget(event);
    const target = resolveEditableTarget(rawNode) || resolveEditableTarget(getDeepActiveElement());
    if (!target) {
      latestRequestId += 1;
      hidePopup();
      return;
    }

    lastAutocorrect = null;
    undoneSignature = null;
    updateForTarget(target, { ignoreDismissed: true });
  }

  function handleKeyDown(event) {
    if (isFromOwnHost(event) || event.isComposing) return;

    // При нажатых Ctrl, Alt или Meta никогда не перехватываем управление.
    if (event.ctrlKey || event.altKey || event.metaKey) {
      if (isOpen) hidePopup();
      return;
    }

    const rawNode = getEventTarget(event);
    const target = resolveEditableTarget(rawNode) || resolveEditableTarget(getDeepActiveElement());
    if (!target) return;

    // Мгновенная отмена (Undo) по Backspace сразу после автозамены.
    if (event.key === 'Backspace' && !event.shiftKey) {
      if (tryUndoLastAutocorrect(target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    // Автозамена при нажатии пробела или знака препинания (.,!?;:).
    if (AUTOCORRECT_TRIGGERS.has(event.key)) {
      lastAutocorrect = null;
      const wordInfo = getTokenBeforeCursor(target);
      if (wordInfo && wordInfo.canAutocorrect) {
        const signature = getFieldSignature(target, wordInfo);
        if (undoneSignature !== signature) {
          if (
            currentAutocorrect &&
            currentAutocorrect.signature === signature &&
            currentAutocorrect.word !== wordInfo.prefix
          ) {
            event.preventDefault();
            event.stopPropagation();
            applyAutocorrectNow(target, wordInfo, currentAutocorrect.word, event.key);
            return;
          }

          tryAsyncAutocorrectAfterTrigger(target, wordInfo, event.key);
        }
      }
      hidePopup();
      return;
    }

    if (!isOpen || suggestions.length === 0) return;
    if (!activeTarget || target.el !== activeTarget.el) {
      return;
    }

    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      applySuggestion(selectedIndex);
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

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      latestRequestId += 1;
      const wordInfo = getTokenBeforeCursor(activeTarget);
      dismissedSignature = wordInfo ? getFieldSignature(activeTarget, wordInfo) : null;
      hidePopup();
    }
  }

  function handleKeyUp(event) {
    if (isFromOwnHost(event) || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }

    const rawNode = getEventTarget(event);
    const target = resolveEditableTarget(rawNode) || resolveEditableTarget(getDeepActiveElement());
    if (!target || !isTargetFocused(target)) return;
    lastAutocorrect = null;
    updateForTarget(target);
  }

  function handleMouseUp(event) {
    if (isFromOwnHost(event)) return;
    const rawNode = getEventTarget(event);
    const target = resolveEditableTarget(rawNode);
    if (!target) return;

    lastAutocorrect = null;
    requestAnimationFrame(() => {
      if (isTargetFocused(target)) {
        updateForTarget(target, { ignoreDismissed: true });
      }
    });
  }

  function handleFocusOut(event) {
    if (isFromOwnHost(event)) return;
    requestAnimationFrame(() => {
      if (!activeTarget || !isTargetFocused(activeTarget)) {
        latestRequestId += 1;
        dismissedSignature = null;
        lastAutocorrect = null;
        hidePopup();
      }
    });
  }

  function handleViewportChange() {
    if (!isOpen || !activeTarget) return;
    if (!activeTarget.el.isConnected) {
      hidePopup();
      return;
    }
    const wordInfo = getTokenBeforeCursor(activeTarget);
    positionPopup(activeTarget, wordInfo ? wordInfo.wordRange : null);
  }

  document.addEventListener('input', handleInput, true);
  document.addEventListener('keydown', handleKeyDown, true);
  document.addEventListener('keyup', handleKeyUp, true);
  document.addEventListener('mouseup', handleMouseUp, true);
  document.addEventListener('focusout', handleFocusOut, true);
  window.addEventListener('blur', () => {
    latestRequestId += 1;
    lastAutocorrect = null;
    hidePopup();
  });
  window.addEventListener('scroll', handleViewportChange, { capture: true, passive: true });
  window.addEventListener('resize', handleViewportChange, { passive: true });
})();
