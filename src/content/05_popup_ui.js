  // The host DOM contains only blank measured slots. All text generated from
  // user data (not just candidates labelled userDict/session) stays here or in
  // the extension-origin display document. Provenance tags are not security
  // labels: personalised n-grams, inflection and compose can share public tags.
  const protectedLabels = new Map();
  let protectedSlotSequence = 0;
  let protectedRevision = 0;
  let protectedSelectionIndex = -1;
  let protectedAltExpanded = false;
  let protectedAltTimer = null;
  let privateDisplayFrame = null;
  let privateDisplayPort = null;
  let privateDisplayUrl = '';
  let privateDisplayReady = false;
  let privateDisplayPainted = -1;
  let protectedPaintSerial = 0;
  let paintedProtectedSerial = -1;
  let lastProtectedPaint = null;
  let privateDisplayHasLabels = false;
  let pendingProtectedSlots = new Set();
  let paintedProtectedSlots = new Set();
  const privateRowIndex = new WeakMap();
  const privateAction = new WeakMap();
  let protectedMeasureContext = null;

  function markProtectedRevision() {
    protectedRevision += 1;
    // Never leave an old suffix onscreen under a new token/revision.
    hideProtectedDisplayImmediately();
    if (popupEl) popupEl.setAttribute('data-t9-privacy-revision', String(protectedRevision));
  }

  function hideProtectedDisplayImmediately() {
    lastProtectedPaint = null;
    if (privateDisplayFrame) privateDisplayFrame.style.visibility = 'hidden';
    privateDisplayPainted = -1;
    paintedProtectedSerial = -1;
    paintedProtectedSlots.clear();
    if (popupEl) popupEl.setAttribute('data-t9-privacy-ready', 'false');
  }

  function resetProtectedDisplay() {
    hideProtectedDisplayImmediately();
    if (privateDisplayPort) privateDisplayPort.close();
    if (privateDisplayFrame && privateDisplayFrame.parentNode) privateDisplayFrame.parentNode.removeChild(privateDisplayFrame);
    privateDisplayPort = null;
    privateDisplayFrame = null;
    privateDisplayReady = false;
    privateDisplayHasLabels = false;
    protectedLabels.clear();
    markProtectedRevision();
  }

  function mountProtectedDisplay() {
    // Extension-origin URL, never a srcdoc/data/blob URL containing the user's
    // text. If permissions, CSP, or navigation block it, acceptance fails closed.
    if (!chrome.runtime || typeof chrome.runtime.getURL !== 'function' || typeof MessageChannel !== 'function') return;
    const url = chrome.runtime.getURL('privacy-display.html');
    const origin = /^(?:chrome-extension|moz-extension):\/\/[^/]+(?=\/)/i.exec(url)?.[0];
    if (!origin) return;
    const frame = document.createElement('iframe');
    frame.className = 't9-private-display';
    frame.setAttribute('aria-label', 'Защищённое отображение Т9');
    frame.setAttribute('tabindex', '-1');
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    frame.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;max-width:none;max-height:none;display:block;visibility:hidden;background:transparent;border:0;margin:0;padding:0;pointer-events:none;z-index:2147483647;';
    // Listen before setting src/mounting the frame. A new navigation invalidates
    // readiness/ack, even if a hostile page restores the original src later.
    privateDisplayFrame = frame;
    privateDisplayUrl = url;
    frame.addEventListener('load', (event) => {
      if (event.isTrusted === false || frame !== privateDisplayFrame) return;
      if (privateDisplayPort) privateDisplayPort.close();
      privateDisplayPort = null;
      privateDisplayReady = false;
      hideProtectedDisplayImmediately();
      if (!protectedFrameIntact() || !frame.contentWindow) return;
      try {
        const channel = new MessageChannel();
        privateDisplayPort = channel.port1;
        channel.port1.onmessage = ({ data }) => {
          if (privateDisplayPort !== channel.port1 || frame !== privateDisplayFrame || !data) return;
          if (data.kind === 'ready') {
            privateDisplayReady = true;
            paintProtectedDisplay();
          } else if (data.kind === 'painted' && data.revision === protectedRevision && privateDisplayReady) {
            if (data.serial !== protectedPaintSerial || !protectedFrameIntact()) return;
            privateDisplayPainted = data.revision;
            paintedProtectedSerial = data.serial;
            paintedProtectedSlots = new Set(pendingProtectedSlots);
            if (popupEl) popupEl.setAttribute('data-t9-privacy-ready', privateDisplayHasLabels ? 'true' : 'false');
            frame.style.visibility = privateDisplayHasLabels ? 'visible' : 'hidden';
          }
        };
        channel.port1.start();
        frame.contentWindow.postMessage({ kind: 't9-protected-view-bind' }, origin, [channel.port2]);
      } catch (_) {
        privateDisplayReady = false;
        hideProtectedDisplayImmediately();
      }
    });
    frame.setAttribute('src', url);
    shadowRoot.appendChild(frame);
  }

  function protectedFrameIntact() {
    const frame = privateDisplayFrame;
    return Boolean(frame && frame.isConnected && frame.parentNode === shadowRoot &&
      frame.getAttribute('src') === privateDisplayUrl && frame.getAttribute('srcdoc') === null &&
      frame.getAttribute('sandbox') === 'allow-scripts allow-same-origin');
  }

  function protectedSuggestionViewReady(index = selectedIndex) {
    const row = listEl && Array.from(listEl.children || []).find(el => privateRowIndex.get(el) === index);
    const container = suggestions.length ? row : emojiOnlyLabelEl;
    return Boolean(container && protectedViewReady(container));
  }

  function protectedViewReady(container = null) {
    if (!privateDisplayReady || privateDisplayPainted !== protectedRevision ||
        paintedProtectedSerial !== protectedPaintSerial || !privateDisplayHasLabels ||
        !protectedFrameIntact() ||
        privateDisplayFrame.style.visibility !== 'visible') return false;
    const box = privateDisplayFrame.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return false;
    if (container && !Array.from(protectedLabels).some(([el, record]) =>
      (el === container || container.contains(el)) && paintedProtectedSlots.has(record.slot))) return false;
    const style = window.getComputedStyle(privateDisplayFrame);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function clearProtectedLabelsWithin(container) {
    if (!container) return;
    let changed = false;
    for (const [el] of protectedLabels) {
      if (el !== container && !(container.contains && container.contains(el))) continue;
      protectedLabels.delete(el);
      el.textContent = '';
      el.removeAttribute('data-t9-private-slot');
      el.removeAttribute('data-t9-private-multiline');
      el.classList.remove('t9-private-slot');
      if (el.style) el.style.width = '';
      changed = true;
    }
    if (changed) markProtectedRevision();
  }

  function setProtectedText(el, value, multiline = false) {
    if (!el) return;
    const text = String(value || '').slice(0, 10000);
    const previous = protectedLabels.get(el);
    if (previous && previous.text === text && previous.multiline === multiline) return;
    const slot = previous ? previous.slot : ++protectedSlotSequence;
    protectedLabels.set(el, { slot, text, multiline });
    el.setAttribute('data-t9-private-slot', String(slot));
    if (multiline) el.setAttribute('data-t9-private-multiline', 'true');
    el.classList.add('t9-private-slot');
    el.textContent = '\u00a0';
    markProtectedRevision();
  }

  function clearMirrorText() {
    if (!mirrorEl) return;
    if (mirrorTextNode && mirrorTextNode.parentNode === mirrorEl) {
      mirrorTextNode.nodeValue = '';
      if (mirrorMarkerEl) mirrorMarkerEl.textContent = '';
    } else {
      mirrorEl.textContent = '';
      if (mirrorMarkerEl) {
        mirrorMarkerEl.textContent = '';
        mirrorEl.appendChild(mirrorMarkerEl);
      }
    }
  }

  function labelTypography(el) {
    const css = window.getComputedStyle(el);
    const size = Math.max(4, Math.min(100, parseFloat(css.fontSize) || Number(settings.popupFontSize) || 13));
    // Never measure candidate glyphs using a page-provided custom @font-face.
    // Otherwise an attacker can encode specific words through ligature widths.
    const mono = String(css.fontFamily || '').toLowerCase().split(',').some(f => f.trim() === 'monospace');
    const weight = /^(?:[1-9]00|normal|bold)$/.test(css.fontWeight) ? css.fontWeight : '400';
    return {
      fontFamily: mono ? 'monospace' : 'sans-serif',
      fontSize: size,
      fontWeight: weight,
      fontStyle: ['italic','oblique'].includes(css.fontStyle) ? css.fontStyle : 'normal',
      lineHeight: parseFloat(css.lineHeight) || size * 1.35,
      letterSpacing: parseFloat(css.letterSpacing) || 0,
      wordSpacing: parseFloat(css.wordSpacing) || 0,
      direction: css.direction || 'ltr',
      textAlign: css.textAlign || 'left',
      color: css.color || '#1e293b',
      css
    };
  }

  function textWidth(text, typography) {
    if (!protectedMeasureContext) {
      const canvas = document.createElement('canvas'); // never mounted in page DOM
      if (typeof canvas.getContext === 'function') protectedMeasureContext = canvas.getContext('2d');
    }
    let measured = Array.from(text).length * typography.fontSize * 0.58;
    if (protectedMeasureContext) {
      protectedMeasureContext.font = `${typography.fontStyle} ${typography.fontWeight} ${typography.fontSize}px ${typography.fontFamily}`;
      measured = protectedMeasureContext.measureText(text).width;
    }
    return Math.max(0, measured + Array.from(text).length * typography.letterSpacing +
      (text.match(/ /g) || []).length * typography.wordSpacing);
  }

  function protectedArrow(el) {
    return popupEl && popupEl.getAttribute('data-layout') === 'ghost' &&
      popupEl.getAttribute('data-ghost-mode') === 'chip' &&
      (el.classList.contains('t9-autocorrect-word') || el.classList.contains('t9-replace-word'));
  }

  function measureProtectedLabels() {
    for (const [el, record] of protectedLabels) {
      if (!el.isConnected) continue;
      const typography = labelTypography(el);
      if (record.multiline) {
        const available = Math.max(60, el.clientWidth - (parseFloat(typography.css.paddingLeft) || 0) -
          (parseFloat(typography.css.paddingRight) || 0) || 300);
        const rows = record.text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(textWidth(line, typography) / available)), 0);
        el.textContent = ('\u00a0\n').repeat(Math.min(rows, 500) - 1) + '\u00a0';
      } else {
        const width = 2 * Math.ceil((textWidth(record.text, typography) + (protectedArrow(el) ? textWidth('→ ', typography) : 0)) / 2);
        el.style.width = `${Math.max(1, width)}px`;
      }
    }
  }

  function labelIsOpen(el) {
    if (popupEl && (el === popupEl || popupEl.contains(el))) return popupEl.classList.contains('is-open');
    if (toastEl && (el === toastEl || toastEl.contains(el))) return toastEl.classList.contains('is-visible');
    if (punctPreviewEl && (el === punctPreviewEl || punctPreviewEl.contains(el))) return punctPreviewEl.classList.contains('is-open');
    return false;
  }

  function paintProtectedDisplay() {
    if (!privateDisplayReady || !privateDisplayPort || !protectedFrameIntact()) return;
    const labels = [];
    for (const [el, record] of protectedLabels) {
      if (!el.isConnected || !record.text || !labelIsOpen(el) || el.hidden) continue;
      const rect = el.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      const typography = labelTypography(el);
      let clipLeft = Math.max(0, rect.left), clipTop = Math.max(0, rect.top);
      let clipRight = Math.min(window.innerWidth, rect.right ?? rect.left + rect.width), clipBottom = Math.min(window.innerHeight, rect.bottom ?? rect.top + rect.height);
      let opacity = 1;
      let visible = true;
      for (let node = el; node && node !== hostEl; node = node.parentElement) {
        const css = node === el ? typography.css : window.getComputedStyle(node);
        if (node.hidden || css.display === 'none' || css.visibility === 'hidden') { visible = false; break; }
        const waitingPopup = node === popupEl && popupEl.getAttribute('data-t9-privacy-ready') === 'false';
        if (!waitingPopup && css.opacity !== undefined && css.opacity !== '') opacity *= Number(css.opacity) || 0;
        if (node !== el && ((css.overflowX && css.overflowX !== 'visible') || (css.overflowY && css.overflowY !== 'visible'))) {
          const box = node.getBoundingClientRect();
          if (css.overflowX && css.overflowX !== 'visible') { clipLeft = Math.max(clipLeft, box.left); clipRight = Math.min(clipRight, box.right); }
          if (css.overflowY && css.overflowY !== 'visible') { clipTop = Math.max(clipTop, box.top); clipBottom = Math.min(clipBottom, box.bottom); }
        }
      }
      if (!visible || clipRight <= clipLeft || clipBottom <= clipTop || opacity <= 0.001) continue;
      const sx = el.offsetWidth ? rect.width / el.offsetWidth : 1;
      const sy = el.offsetHeight ? rect.height / el.offsetHeight : 1;
      let left = rect.left, top = rect.top, width = rect.width, height = rect.height;
      if (record.multiline) {
        const pL = parseFloat(typography.css.paddingLeft) || 0, pR = parseFloat(typography.css.paddingRight) || 0;
        const pT = parseFloat(typography.css.paddingTop) || 0;
        left += pL * sx;
        top += (pT - (el.scrollTop || 0)) * sy;
        width = Math.max(1, width - (pL + pR) * sx);
        height = Math.max(height, (el.scrollHeight || rect.height) * sy);
      }
      labels.push({ slot: record.slot, text: record.text, left, top, width, height,
        clipLeft, clipTop, clipWidth: clipRight - clipLeft, clipHeight: clipBottom - clipTop,
        fontFamily: typography.fontFamily, fontSize: typography.fontSize * sy,
        fontWeight: typography.fontWeight, fontStyle: typography.fontStyle,
        lineHeight: typography.lineHeight * sy, letterSpacing: typography.letterSpacing * sx,
        wordSpacing: typography.wordSpacing * sx, color: typography.color, direction: typography.direction,
        textAlign: typography.textAlign, opacity, multiline: record.multiline, arrow: protectedArrow(el) });
    }
    const announcement = isOpen && suggestions[selectedIndex] ? suggestions[selectedIndex] : '';
    // A resize/scroll observer may request an identical repaint just before
    // a trusted Tab. Advancing the serial for that no-op makes a genuinely
    // displayed suggestion temporarily unaccepting. Coalesce only exact
    // payloads within the same revision/port lifetime, including geometry.
    // Invalidation, navigation and new content still require a fresh ACK.
    const payload = JSON.stringify([protectedRevision, labels, announcement]);
    if (payload === lastProtectedPaint) return;
    privateDisplayHasLabels = labels.length > 0;
    pendingProtectedSlots = new Set(labels.map(label => label.slot));
    if (!privateDisplayHasLabels) privateDisplayFrame.style.visibility = 'hidden';
    try {
      const serial = ++protectedPaintSerial;
      privateDisplayPort.postMessage({ kind: 'paint', revision: protectedRevision, serial, labels, announcement });
      lastProtectedPaint = payload;
    } catch (_) {
      privateDisplayReady = false;
      hideProtectedDisplayImmediately();
    }
  }

  function ensurePopup() {
    if (popupEl && hostEl && hostEl.isConnected) {
      return true;
    }

    const mountRoot = document.documentElement || document.body;
    if (!mountRoot) {
      return false;
    }

    // Never adopt a host supplied by the page (even if it has our id/shadow).
    resetProtectedDisplay();
    hostEl = document.createElement('div');
    {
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

    shadowRoot = hostEl.attachShadow({ mode: 'open' });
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
      .t9-private-slot { display: inline-block; vertical-align: baseline; white-space: pre; }
      .t9-private-slot[data-t9-private-multiline="true"] { display: block; white-space: pre-wrap; }
      .t9-private-slot::before { content: none !important; }
      .t9-popup[data-t9-privacy-ready="false"] { opacity: 0 !important; pointer-events: none !important; }
      .t9-popup, .t9-popup.is-open, .t9-punct-preview, .t9-punct-preview.is-open, .t9-toast, .t9-toast.is-visible { transition: none !important; }
      .t9-popup {
        --t9-bg: rgba(255, 255, 255, 0.9);
        --t9-text: #0f172a;
        --t9-muted: #64748b;
        --t9-border: rgba(15, 23, 42, 0.11);
        --t9-shadow: 0 12px 32px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(15, 23, 42, 0.06);
        --t9-item-text: #1e293b;
        --t9-hover-bg: rgba(15, 23, 42, 0.05);
        --t9-active-bg: rgba(37, 99, 235, 0.11);
        --t9-active-text: #1d4ed8;
        --t9-auto-bg: rgba(16, 185, 129, 0.12);
        --t9-auto-active-bg: rgba(16, 185, 129, 0.22);
        --t9-auto-text: #065f46;
        --t9-auto-border: #10b981;
        --t9-badge-bg: rgba(29, 78, 216, 0.09);
        --t9-badge-border: rgba(29, 78, 216, 0.26);
        --t9-badge-text: #1d4ed8;
        --t9-key-bg: rgba(15, 23, 42, 0.06);
        --t9-key-text: #64748b;
        --t9-emoji-bg: rgba(248, 250, 252, 0.85);
        --t9-emoji-hover: rgba(226, 232, 240, 0.9);
        --t9-footer-border: rgba(15, 23, 42, 0.08);
        --t9-latency: #0f766e;
        --t9-font-size: 13px;
        --t9-radius: 12px;
        --t9-backdrop: blur(14px) saturate(160%);
        --t9-item-pad: 5px 8px;

        position: fixed;
        top: 0;
        left: 0;
        min-width: 244px;
        max-width: 340px;
        padding: 5px;
        border-radius: var(--t9-radius);
        background: var(--t9-bg);
        color: var(--t9-text);
        border: 1px solid var(--t9-border);
        box-shadow: var(--t9-shadow);
        backdrop-filter: var(--t9-backdrop);
        -webkit-backdrop-filter: var(--t9-backdrop);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: var(--t9-font-size);
        line-height: 1.35;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(-4px) scale(0.985);
        transition: opacity 120ms ease, transform 120ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 120ms;
      }
      .t9-popup[data-density="compact"] {
        --t9-item-pad: 3px 6px;
        padding: 4px;
      }
      .t9-popup[data-density="large"] {
        --t9-item-pad: 7px 11px;
        padding: 6px;
      }
      .t9-popup[data-layout="horizontal"] {
        min-width: 180px;
        max-width: 560px;
      }
      .t9-popup[data-layout="horizontal"] .t9-list {
        flex-direction: row;
        flex-wrap: wrap;
        gap: 4px;
      }
      .t9-popup[data-layout="horizontal"] .t9-item {
        border-left-width: 1px;
        border: 1px solid transparent;
      }
      .t9-popup[data-layout="horizontal"] .t9-item.is-autocorrect {
        border-color: var(--t9-auto-border);
      }
      .t9-popup[data-layout="horizontal"] .t9-item .t9-badge {
        display: none;
      }
      .t9-popup[data-layout="horizontal"] .t9-item.is-autocorrect .t9-badge {
        display: inline-block;
      }
      .t9-popup[data-layout="ghost"] {
        background: transparent;
        border: none;
        box-shadow: none;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        padding: 0;
        min-width: 0;
        max-width: none;
        transform: none;
        transition: none;
      }
      .t9-popup[data-layout="ghost"].is-open {
        transform: none;
        transition: none;
      }
      .t9-popup[data-layout="ghost"] .t9-footer,
      .t9-popup[data-layout="ghost"] .t9-item:not(.is-active),
      .t9-popup[data-layout="ghost"] .t9-num {
        display: none;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-main {
        align-items: baseline;
        gap: 4px;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-list {
        gap: 0;
        flex: 0 1 auto;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item.is-active {
        background: transparent !important;
        border: none !important;
        padding: 0 !important;
        gap: 6px;
        align-items: baseline;
        color: var(--t9-ghost-color, var(--t9-muted));
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item-left {
        gap: 0;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-prefix {
        display: none;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-word,
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-rest,
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-rest-tail {
        font-family: var(--t9-ghost-font, inherit);
        font-size: var(--t9-ghost-size, var(--t9-font-size));
        font-weight: var(--t9-ghost-weight, 400);
        font-style: var(--t9-ghost-style, normal);
        letter-spacing: var(--t9-ghost-spacing, normal);
        line-height: var(--t9-ghost-lh, 1.35);
        color: var(--t9-ghost-color, var(--t9-muted));
        opacity: 0.44;
        white-space: pre;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-rest-tail {
        opacity: 0.27;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item-right {
        gap: 2px;
      }
      .t9-popup[data-ghost-mode="inline"][data-narrow="true"] .t9-item-right {
        display: none;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-badge {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 10px;
        padding: 1px 5px;
        border-radius: 5px;
        opacity: 0.58;
        line-height: 1.25;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item-ignore {
        opacity: 0;
        width: 0;
        height: 16px;
        padding: 0;
        margin: 0;
        overflow: hidden;
        transition: opacity 90ms ease, width 90ms ease;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item.is-active:hover .t9-item-ignore {
        opacity: 0.78;
        width: 18px;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-emoji-btn {
        padding: 2px 6px;
        min-width: 0;
        border-radius: 7px;
        opacity: 0.78;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] {
        background: var(--t9-ghost-chip-bg, rgba(255, 255, 255, 0.7));
        backdrop-filter: var(--t9-backdrop);
        -webkit-backdrop-filter: var(--t9-backdrop);
        border: 1px solid var(--t9-border);
        border-radius: 999px;
        padding: 3px 10px;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-main {
        align-items: center;
        gap: 6px;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active {
        background: transparent !important;
        border: none !important;
        padding: 0 !important;
        gap: 6px;
        color: var(--t9-text);
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active.is-autocorrect .t9-autocorrect-word::before {
        content: "→ ";
        opacity: 0.65;
      }
      .t9-replace-word {
        font-weight: 600;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active .t9-replace-word::before {
        content: "→ ";
        opacity: 0.6;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-badge {
        font-size: 10px;
        padding: 1px 6px;
        opacity: 0.85;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item-ignore {
        opacity: 0.45;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active:hover .t9-item-ignore {
        opacity: 1;
      }
      .t9-popup[data-placement="top"] {
        transform: translateY(4px) scale(0.985);
      }
      .t9-popup.is-measuring {
        visibility: hidden;
        opacity: 0;
        transition: none !important;
      }
      .t9-popup.is-open {
        visibility: visible;
        opacity: 1;
        pointer-events: auto;
        transform: translateY(0) scale(1);
        transition: opacity 120ms ease, transform 120ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s;
      }
      .t9-main {
        display: flex;
        align-items: stretch;
        gap: 5px;
      }
      .t9-list {
        list-style: none;
        margin: 0;
        padding: 0;
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .t9-emoji-only {
        flex: 1;
        display: flex;
        align-items: center;
        padding: 4px 8px;
        font-size: 12px;
        color: var(--t9-muted);
      }
      .t9-emoji-only[hidden] {
        display: none;
      }
      .t9-emoji-btn {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-width: 46px;
        padding: 4px 7px;
        border-radius: 9px;
        border: 1px solid var(--t9-border);
        background: var(--t9-emoji-bg);
        color: var(--t9-text);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 90ms ease, transform 90ms ease;
      }
      .t9-emoji-btn:hover {
        background: var(--t9-emoji-hover);
        transform: translateY(-1px);
      }
      .t9-emoji-btn[hidden] {
        display: none;
      }
      .t9-emoji-char {
        font-size: 18px;
        line-height: 1.1;
      }
      .t9-emoji-key {
        font-size: 9px;
        font-weight: 600;
        color: var(--t9-muted);
        line-height: 1;
      }
      .t9-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: var(--t9-item-pad);
        border-radius: calc(var(--t9-radius) - 4px);
        cursor: pointer;
        color: var(--t9-item-text);
        border-left: 3px solid transparent;
        transition: background-color 80ms ease;
      }
      .t9-item:hover {
        background: var(--t9-hover-bg);
      }
      .t9-item.is-active {
        background: var(--t9-active-bg);
        color: var(--t9-active-text);
      }
      .t9-item.is-autocorrect {
        background: var(--t9-auto-bg);
        color: var(--t9-auto-text);
        border-left-color: var(--t9-auto-border);
      }
      .t9-item.is-autocorrect.is-active {
        background: var(--t9-auto-active-bg);
        border-left-color: var(--t9-auto-border);
      }
      .t9-item-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        overflow: hidden;
      }
      .t9-num {
        flex-shrink: 0;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 4px;
        background: var(--t9-key-bg);
        color: var(--t9-key-text);
        font-size: 10px;
        font-weight: 700;
        line-height: 16px;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      .t9-num[hidden] {
        display: none;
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
      .t9-item-right {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .t9-badge {
        flex-shrink: 0;
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
        padding: 2px 5px;
        border-radius: 4px;
        border: 1px solid var(--t9-badge-border);
        background: var(--t9-badge-bg);
        color: var(--t9-badge-text);
        opacity: 0;
      }
      .t9-item.is-active .t9-badge {
        opacity: 1;
      }
      .t9-item.is-autocorrect .t9-badge {
        opacity: 1;
        border-color: rgba(5, 150, 105, 0.35);
        background: rgba(16, 185, 129, 0.14);
        color: var(--t9-auto-text);
      }
      .t9-item-ignore {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--t9-muted);
        font-family: inherit;
        font-size: 13px;
        line-height: 1;
        width: 18px;
        height: 18px;
        padding: 0;
        border-radius: 4px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        opacity: 0;
        transition: opacity 90ms ease, background 90ms ease, color 90ms ease;
      }
      .t9-item:hover .t9-item-ignore,
      .t9-item.is-active .t9-item-ignore {
        opacity: 0.72;
      }
      .t9-item-ignore:hover {
        opacity: 1 !important;
        background: rgba(239, 68, 68, 0.14);
        color: #ef4444;
      }
      .t9-footer {
        margin-top: 4px;
        padding: 4px 8px 1px;
        border-top: 1px solid var(--t9-footer-border);
        font-size: 10.5px;
        color: var(--t9-muted);
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .t9-latency {
        flex-shrink: 0;
        font-variant-numeric: tabular-nums;
        color: var(--t9-latency);
        font-weight: 600;
      }
      .t9-toast {
        --toast-bg: rgba(255, 255, 255, 0.9);
        --toast-text: #0f172a;
        --toast-muted: #64748b;
        --toast-border: rgba(16, 185, 129, 0.35);
        --toast-dot: #10b981;
        position: fixed;
        top: 0;
        left: 0;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        background: var(--toast-bg);
        color: var(--toast-text);
        border: 1px solid var(--toast-border);
        box-shadow: 0 8px 20px rgba(15, 23, 42, 0.12);
        backdrop-filter: var(--t9-backdrop, blur(12px) saturate(150%));
        -webkit-backdrop-filter: var(--t9-backdrop, blur(12px) saturate(150%));
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 11px;
        font-weight: 500;
        line-height: 1.25;
        white-space: nowrap;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(3px) scale(0.97);
        transition: opacity 140ms ease, transform 140ms ease, visibility 0s linear 140ms;
      }
      .t9-toast.is-visible {
        visibility: visible;
        opacity: 1;
        transform: translateY(0) scale(1);
        transition: opacity 140ms ease, transform 140ms ease, visibility 0s linear 0s;
      }
      .t9-toast.is-interactive.is-visible {
        pointer-events: auto;
      }
      .t9-toast-undo {
        appearance: none;
        border: 1px solid var(--toast-border);
        background: rgba(16, 185, 129, 0.12);
        color: var(--toast-text);
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1;
        padding: 3px 7px;
        margin-left: 2px;
        border-radius: 999px;
        cursor: pointer;
        transition: background 100ms ease, border-color 100ms ease;
      }
      .t9-toast-undo:hover {
        background: rgba(16, 185, 129, 0.24);
      }
      .t9-toast-undo[hidden] {
        display: none;
      }
      .t9-toast-never {
        appearance: none;
        border: 1px solid rgba(100, 116, 139, 0.34);
        background: rgba(100, 116, 139, 0.10);
        color: var(--toast-text);
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1;
        padding: 3px 7px;
        margin-left: 2px;
        border-radius: 999px;
        cursor: pointer;
        transition: background 100ms ease, border-color 100ms ease;
      }
      .t9-toast-never:hover {
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.45);
      }
      .t9-toast-never[hidden] {
        display: none;
      }
      .t9-toast-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--toast-dot);
        flex-shrink: 0;
      }
      .t9-popup[data-theme="dark"] {
        --t9-bg: rgba(24, 33, 49, 0.88);
        --t9-text: #f1f5f9;
        --t9-muted: #94a3b8;
        --t9-border: rgba(148, 163, 184, 0.22);
        --t9-shadow: 0 14px 36px rgba(0, 0, 0, 0.48), 0 2px 10px rgba(0, 0, 0, 0.28);
        --t9-item-text: #e2e8f0;
        --t9-hover-bg: rgba(148, 163, 184, 0.14);
        --t9-active-bg: rgba(59, 130, 246, 0.24);
        --t9-active-text: #93c5fd;
        --t9-auto-bg: rgba(16, 185, 129, 0.18);
        --t9-auto-active-bg: rgba(16, 185, 129, 0.3);
        --t9-auto-text: #6ee7b7;
        --t9-badge-bg: rgba(59, 130, 246, 0.2);
        --t9-badge-border: rgba(147, 197, 253, 0.35);
        --t9-badge-text: #bfdbfe;
        --t9-key-bg: rgba(148, 163, 184, 0.16);
        --t9-key-text: #cbd5e1;
        --t9-emoji-bg: rgba(148, 163, 184, 0.14);
        --t9-emoji-hover: rgba(148, 163, 184, 0.24);
        --t9-footer-border: rgba(148, 163, 184, 0.18);
        --t9-latency: #5eead4;
      }
      .t9-toast[data-theme="dark"] {
        --toast-bg: rgba(24, 33, 49, 0.92);
        --toast-text: #f1f5f9;
        --toast-muted: #94a3b8;
        --toast-border: rgba(52, 211, 153, 0.4);
        --toast-dot: #34d399;
      }
      .t9-sel-toolbar {
        --t9-sel-bg: rgba(255, 255, 255, 0.94);
        --t9-sel-text: #0f172a;
        --t9-sel-border: rgba(15, 23, 42, 0.14);
        --t9-sel-hover: rgba(37, 99, 235, 0.12);
        --t9-sel-accent: #2563eb;
        --t9-sel-divider: rgba(15, 23, 42, 0.1);
        position: fixed;
        top: 0;
        left: 0;
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 3px;
        border-radius: 10px;
        background: var(--t9-sel-bg);
        color: var(--t9-sel-text);
        border: 1px solid var(--t9-sel-border);
        box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08);
        backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        -webkit-backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 11.5px;
        font-weight: 500;
        line-height: 1.2;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(4px) scale(0.97);
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 110ms;
      }
      .t9-sel-toolbar.is-open {
        visibility: visible;
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s;
      }
      .t9-sel-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--t9-sel-text);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 500;
        padding: 4px 8px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 90ms ease, color 90ms ease;
      }
      .t9-sel-btn:hover {
        background: var(--t9-sel-hover);
        color: var(--t9-sel-accent);
      }
      .t9-sel-btn + .t9-sel-btn {
        position: relative;
      }
      .t9-punct-preview {
        --t9-sel-bg: rgba(255, 255, 255, 0.94);
        --t9-sel-text: #0f172a;
        --t9-sel-border: rgba(15, 23, 42, 0.14);
        --t9-sel-hover: rgba(37, 99, 235, 0.12);
        --t9-sel-accent: #2563eb;
        --t9-sel-divider: rgba(15, 23, 42, 0.1);
        position: fixed;
        top: 0;
        left: 0;
        z-index: 2147483646;
        display: flex;
        flex-direction: column;
        gap: 6px;
        width: min(340px, calc(100vw - 16px));
        max-height: min(260px, calc(100vh - 16px));
        padding: 9px 10px;
        border-radius: 11px;
        background: var(--t9-sel-bg);
        color: var(--t9-sel-text);
        border: 1px solid var(--t9-sel-border);
        box-shadow: 0 14px 34px rgba(15, 23, 42, 0.22), 0 2px 7px rgba(15, 23, 42, 0.1);
        backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        -webkit-backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 11.5px;
        line-height: 1.35;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(4px) scale(0.98);
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 110ms;
      }
      .t9-punct-preview.is-open {
        visibility: visible;
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s;
      }
      .t9-punct-title {
        font-weight: 600;
        font-size: 12px;
      }
      .t9-punct-text {
        white-space: pre-wrap;
        word-break: break-word;
        overflow: auto;
        max-height: 96px;
        padding: 6px 7px;
        border-radius: 7px;
        border: 1px solid var(--t9-sel-divider);
        background: rgba(148, 163, 184, 0.1);
        user-select: text;
      }
      .t9-punct-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
        overflow: auto;
        max-height: 72px;
        font-size: 11px;
        opacity: 0.85;
      }
      .t9-punct-item {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .t9-punct-actions {
        display: flex;
        justify-content: flex-end;
        gap: 6px;
      }
      .t9-punct-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--t9-sel-text);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        padding: 5px 10px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 90ms ease, color 90ms ease;
      }
      .t9-punct-btn:hover {
        background: var(--t9-sel-hover);
        color: var(--t9-sel-accent);
      }
      .t9-punct-btn[data-preview-action="accept"] {
        color: var(--t9-sel-accent);
        background: rgba(37, 99, 235, 0.1);
      }
      .t9-sel-toolbar[data-theme="dark"] {
        --t9-sel-bg: rgba(24, 33, 49, 0.94);
        --t9-sel-text: #f1f5f9;
        --t9-sel-border: rgba(148, 163, 184, 0.24);
        --t9-sel-divider: rgba(148, 163, 184, 0.18);
      }
      .t9-punct-preview[data-theme="dark"] {
        --t9-sel-bg: rgba(24, 33, 49, 0.94);
        --t9-sel-text: #f1f5f9;
        --t9-sel-border: rgba(148, 163, 184, 0.24);
        --t9-sel-divider: rgba(148, 163, 184, 0.18);
      }
      @media (prefers-color-scheme: dark) {
        .t9-popup[data-theme="auto"] {
          --t9-bg: rgba(24, 33, 49, 0.88);
          --t9-text: #f1f5f9;
          --t9-muted: #94a3b8;
          --t9-border: rgba(148, 163, 184, 0.22);
          --t9-shadow: 0 14px 36px rgba(0, 0, 0, 0.48), 0 2px 10px rgba(0, 0, 0, 0.28);
          --t9-item-text: #e2e8f0;
          --t9-hover-bg: rgba(148, 163, 184, 0.14);
          --t9-active-bg: rgba(59, 130, 246, 0.24);
          --t9-active-text: #93c5fd;
          --t9-auto-bg: rgba(16, 185, 129, 0.18);
          --t9-auto-active-bg: rgba(16, 185, 129, 0.3);
          --t9-auto-text: #6ee7b7;
          --t9-badge-bg: rgba(59, 130, 246, 0.2);
          --t9-badge-border: rgba(147, 197, 253, 0.35);
          --t9-badge-text: #bfdbfe;
          --t9-key-bg: rgba(148, 163, 184, 0.16);
          --t9-key-text: #cbd5e1;
          --t9-emoji-bg: rgba(148, 163, 184, 0.14);
          --t9-emoji-hover: rgba(148, 163, 184, 0.24);
          --t9-footer-border: rgba(148, 163, 184, 0.18);
          --t9-latency: #5eead4;
        }
        .t9-toast[data-theme="auto"] {
          --toast-bg: rgba(24, 33, 49, 0.92);
          --toast-text: #f1f5f9;
          --toast-muted: #94a3b8;
          --toast-border: rgba(52, 211, 153, 0.4);
          --toast-dot: #34d399;
        }
        .t9-sel-toolbar[data-theme="auto"] {
          --t9-sel-bg: rgba(24, 33, 49, 0.94);
          --t9-sel-text: #f1f5f9;
          --t9-sel-border: rgba(148, 163, 184, 0.24);
          --t9-sel-divider: rgba(148, 163, 184, 0.18);
        }
        .t9-punct-preview[data-theme="auto"] {
          --t9-sel-bg: rgba(24, 33, 49, 0.94);
          --t9-sel-text: #f1f5f9;
          --t9-sel-border: rgba(148, 163, 184, 0.24);
          --t9-sel-divider: rgba(148, 163, 184, 0.18);
        }
      }
    `;

    mirrorEl = document.createElement('div');
    mirrorEl.className = 't9-mirror';
    mirrorEl.style.cssText = 'position:fixed;top:-9999px;left:-9999px;visibility:hidden;pointer-events:none;overflow:hidden;border-style:solid;';
    mirrorEl.setAttribute('aria-hidden', 'true');
    if (typeof document.createTextNode === 'function') {
      mirrorTextNode = document.createTextNode('');
      mirrorEl.appendChild(mirrorTextNode);
    }
    mirrorMarkerEl = document.createElement('span');
    mirrorEl.appendChild(mirrorMarkerEl);

    popupEl = document.createElement('div');
    popupEl.className = 't9-popup';
    popupEl.setAttribute('role', 'listbox');
    popupEl.setAttribute('aria-label', 'Т9 подсказки');
    popupEl.setAttribute('data-t9-privacy-ready', 'false');
    popupEl.setAttribute('data-theme', settings.theme);
    popupEl.setAttribute('data-placement', 'bottom');

    const mainEl = document.createElement('div');
    mainEl.className = 't9-main';

    listEl = document.createElement('ul');
    listEl.className = 't9-list';

    emojiOnlyLabelEl = document.createElement('div');
    emojiOnlyLabelEl.className = 't9-emoji-only';
    emojiOnlyLabelEl.hidden = true;

    emojiBtnEl = document.createElement('button');
    emojiBtnEl.type = 'button';
    emojiBtnEl.className = 't9-emoji-btn';
    emojiBtnEl.hidden = true;
    emojiBtnEl.title = 'Вставить эмодзи (Alt+E)';

    const emojiCharSpan = document.createElement('span');
    emojiCharSpan.className = 't9-emoji-char';
    const emojiKeySpan = document.createElement('span');
    emojiKeySpan.className = 't9-emoji-key';
    emojiKeySpan.textContent = 'Alt+E';
    emojiBtnEl.appendChild(emojiCharSpan);
    emojiBtnEl.appendChild(emojiKeySpan);

    mainEl.appendChild(listEl);
    mainEl.appendChild(emojiOnlyLabelEl);
    mainEl.appendChild(emojiBtnEl);

    const footerEl = document.createElement('div');
    footerEl.className = 't9-footer';

    hintEl = document.createElement('span');
    hintEl.textContent = '↑↓ выбор · Tab ввод · Esc';

    latencyEl = document.createElement('span');
    latencyEl.className = 't9-latency';

    footerEl.appendChild(hintEl);
    footerEl.appendChild(latencyEl);

    popupEl.appendChild(mainEl);
    popupEl.appendChild(footerEl);

    toastEl = document.createElement('div');
    toastEl.className = 't9-toast';
    toastEl.setAttribute('aria-hidden', 'true');
    toastEl.setAttribute('data-theme', settings.theme);

    const toastDot = document.createElement('span');
    toastDot.className = 't9-toast-dot';
    toastTextEl = document.createElement('span');
    toastUndoBtnEl = document.createElement('button');
    toastUndoBtnEl.type = 'button';
    toastUndoBtnEl.className = 't9-toast-undo';
    toastUndoBtnEl.textContent = 'Отменить';
    toastUndoBtnEl.title = 'Отменить автозамену (Backspace)';
    toastUndoBtnEl.hidden = true;
    toastNeverBtnEl = document.createElement('button');
    toastNeverBtnEl.type = 'button';
    toastNeverBtnEl.className = 't9-toast-never';
    toastNeverBtnEl.textContent = 'Не исправлять';
    toastNeverBtnEl.title = 'Отменить и больше не автоисправлять это слово';
    toastNeverBtnEl.hidden = true;
    toastEl.appendChild(toastDot);
    toastEl.appendChild(toastTextEl);
    toastEl.appendChild(toastUndoBtnEl);
    toastEl.appendChild(toastNeverBtnEl);

    selToolbarEl = document.createElement('div');
    selToolbarEl.className = 't9-sel-toolbar';
    selToolbarEl.setAttribute('role', 'toolbar');
    selToolbarEl.setAttribute('aria-label', 'Действия Т9 с выделением');
    selToolbarEl.setAttribute('aria-hidden', 'true');
    selToolbarEl.setAttribute('data-theme', settings.theme);

    const selActions = [
      { action: 'fix', label: 'Исправить', title: 'Исправить опечатки и раскладку в выделении' },
      { action: 'punctuation', label: 'Пунктуация', title: 'Предложить знаки препинания и типографику для выделенного текста' },
      { action: 'layout', label: 'Раскладка', title: 'Перевести раскладку EN ↔ RU' },
      { action: 'translit', label: 'Транслит', title: 'Перевести транслит в кириллицу (privet → привет)' },
      { action: 'case', label: 'Регистр', title: 'Переключить регистр (Строчный / ЗАГЛАВНЫЙ / С заглавной)' }
    ];
    for (let i = 0; i < selActions.length; i += 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 't9-sel-btn';
      btn.dataset.action = selActions[i].action;
      privateAction.set(btn, selActions[i].action);
      btn.textContent = selActions[i].label;
      btn.title = selActions[i].title;
      selToolbarEl.appendChild(btn);
    }

    punctPreviewEl = document.createElement('div');
    punctPreviewEl.className = 't9-punct-preview';
    punctPreviewEl.setAttribute('role', 'dialog');
    punctPreviewEl.setAttribute('aria-label', 'Предложенная пунктуация');
    punctPreviewEl.setAttribute('aria-hidden', 'true');
    punctPreviewEl.setAttribute('data-theme', settings.theme);

    punctPreviewTitleEl = document.createElement('div');
    punctPreviewTitleEl.className = 't9-punct-title';
    punctPreviewTitleEl.textContent = 'Пунктуация';

    punctPreviewTextEl = document.createElement('div');
    punctPreviewTextEl.className = 't9-punct-text';

    punctPreviewListEl = document.createElement('div');
    punctPreviewListEl.className = 't9-punct-list';
    punctPreviewTextEl.addEventListener('scroll', paintProtectedDisplay);
    punctPreviewListEl.addEventListener('scroll', paintProtectedDisplay);

    const punctActionsEl = document.createElement('div');
    punctActionsEl.className = 't9-punct-actions';
    const punctAcceptBtn = document.createElement('button');
    punctAcceptBtn.type = 'button';
    punctAcceptBtn.className = 't9-punct-btn';
    punctAcceptBtn.dataset.previewAction = 'accept';
    privateAction.set(punctAcceptBtn, 'accept');
    punctAcceptBtn.textContent = 'Применить';
    const punctDeclineBtn = document.createElement('button');
    punctDeclineBtn.type = 'button';
    punctDeclineBtn.className = 't9-punct-btn';
    punctDeclineBtn.dataset.previewAction = 'decline';
    privateAction.set(punctDeclineBtn, 'decline');
    punctDeclineBtn.textContent = 'Отклонить';
    punctActionsEl.appendChild(punctAcceptBtn);
    punctActionsEl.appendChild(punctDeclineBtn);

    punctPreviewEl.appendChild(punctPreviewTitleEl);
    punctPreviewEl.appendChild(punctPreviewTextEl);
    punctPreviewEl.appendChild(punctPreviewListEl);
    punctPreviewEl.appendChild(punctActionsEl);

    shadowRoot.appendChild(style);
    const mirrorHost = document.createElement('div');
    mirrorHost.setAttribute('aria-hidden', 'true');
    const mirrorRoot = mirrorHost.attachShadow({ mode: 'closed' });
    mirrorRoot.appendChild(mirrorEl);
    shadowRoot.appendChild(mirrorHost);
    shadowRoot.appendChild(popupEl);
    shadowRoot.appendChild(toastEl);
    shadowRoot.appendChild(selToolbarEl);
    shadowRoot.appendChild(punctPreviewEl);
    mountProtectedDisplay();

    selToolbarEl.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    selToolbarEl.addEventListener('click', (event) => {
      if (event.isTrusted === false) return;
      const target = event.target;
      const btn = target && typeof target.closest === 'function' ? target.closest('.t9-sel-btn') : null;
      const action = privateAction.get(btn);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      runSelectionToolbarAction(action);
    });

    punctPreviewEl.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    punctPreviewEl.addEventListener('click', (event) => {
      if (event.isTrusted === false) return;
      const target = event.target;
      const btn = target && typeof target.closest === 'function' ? target.closest('.t9-punct-btn') : null;
      const action = privateAction.get(btn);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      runPunctuationPreviewAction(action);
    });

    toastEl.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    toastEl.addEventListener('mouseenter', () => {
      toastHovered = true;
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
    });

    toastEl.addEventListener('mouseleave', () => {
      toastHovered = false;
      if (toastEl && toastEl.classList.contains('is-visible')) {
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          toastTimer = null;
          if (toastEl && !toastHovered) {
            hideAutocorrectToast(true);
          }
        }, 900);
      }
    });

    toastUndoBtnEl.addEventListener('click', (event) => {
      if (event.isTrusted === false) return;
      event.preventDefault();
      event.stopPropagation();
      if (!lastAutocorrect || !lastAutocorrect.el) {
        hideAutocorrectToast(true);
        return;
      }
      const undoTarget = { kind: lastAutocorrect.kind, el: lastAutocorrect.el };
      if (!tryUndoLastAutocorrect(undoTarget, { fromToastClick: true })) {
        hideAutocorrectToast(true);
      }
    });

    toastNeverBtnEl.addEventListener('click', (event) => {
      if (event.isTrusted === false) return;
      event.preventDefault();
      event.stopPropagation();
      if (!lastAutocorrect || !lastAutocorrect.el) {
        hideAutocorrectToast(true);
        return;
      }
      const originalWord = lastAutocorrect.originalWord;
      const replacedWord = lastAutocorrect.replacedWord;
      const undoTarget = { kind: lastAutocorrect.kind, el: lastAutocorrect.el };
      tryUndoLastAutocorrect(undoTarget, { fromToastClick: true, skipAdaptiveToast: true });
      sendBackgroundMessage(
        {
          type: 'T9_SUPPRESS_AUTOCORRECT',
          original: originalWord,
          replaced: replacedWord || '*',
          mode: 'word',
          source: 'toast'
        },
        (res) => {
          if (res && res.temporary) {
            showStatusToast(`«${originalWord}» не исправляется в этом приватном окне`, 1400);
          }
        }
      );
      showStatusToast(`«${originalWord}» больше не автоисправляется`, 1400);
    });

    popupEl.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    popupEl.addEventListener('click', (event) => {
      if (event.isTrusted === false) return;
      const target = event.target;
      const ignoreBtn =
        target && typeof target.closest === 'function' ? target.closest('.t9-item-ignore') : null;
      if (ignoreBtn) {
        event.preventDefault();
        event.stopPropagation();
        const ignoreIdx = privateRowIndex.get(ignoreBtn);
        if (Number.isInteger(ignoreIdx) && ignoreIdx >= 0 && ignoreIdx < suggestions.length) {
          ignoreSuggestionAtIndex(ignoreIdx);
        }
        return;
      }

      const emojiBtn = target && typeof target.closest === 'function' ? target.closest('.t9-emoji-btn') : null;
      if (emojiBtn && emojiBtn === emojiBtnEl) {
        applyEmojiSuggestion();
        return;
      }

      const item = target && typeof target.closest === 'function' ? target.closest('.t9-item') : null;
      if (!item) return;

      const idx = privateRowIndex.get(item);
      if (Number.isInteger(idx) && idx >= 0 && idx < suggestions.length) {
        applySuggestion(idx);
      }
    });

    listEl.addEventListener('mousemove', (event) => {
      if (event.isTrusted === false) return;
      const target = event.target;
      const item = target && typeof target.closest === 'function' ? target.closest('.t9-item') : null;
      if (!item) return;

      const idx = privateRowIndex.get(item);
      if (Number.isInteger(idx) && idx !== selectedIndex && idx >= 0 && idx < suggestions.length) {
        selectedIndex = idx;
        updateSelectionClasses();
      }
    });

    return true;
  }

  function updateSelectionClasses() {
    if (!listEl) return;
    const items = listEl.children || listEl.childNodes || [];
    if (protectedSelectionIndex !== selectedIndex) {
      protectedSelectionIndex = selectedIndex;
      markProtectedRevision();
    }
    const isGhostMulti = settings.popupLayout === 'ghost' && items.length > 1;
    for (let i = 0; i < items.length; i += 1) {
      const active = i === selectedIndex;
      items[i].classList.toggle('is-active', active);
      items[i].setAttribute('aria-selected', active ? 'true' : 'false');
      const badge =
        typeof items[i].querySelector === 'function' ? items[i].querySelector('.t9-badge') : null;
      if (badge && badge.dataset && typeof badge.dataset.baseText === 'string') {
        const baseText = badge.dataset.baseText;
        if (isGhostMulti && active && i > 0) {
          badge.textContent = `${i + 1}/${items.length}${baseText ? ' · ' + baseText : ''}`;
          badge.hidden = false;
        } else {
          badge.textContent = baseText;
          badge.hidden = badge.dataset.baseHidden === '1';
        }
      }
    }
    if (settings.popupLayout === 'ghost' && isOpen && activeTarget) {
      positionPopup(activeTarget, null);
    } else {
      paintProtectedDisplay();
    }
  }

  function getEmojiForWord(word) {
    if (!settings.emojiSuggestions || !word) return null;
    const lower = String(word).trim().toLowerCase();
    if (!lower) return null;
    if (Object.prototype.hasOwnProperty.call(EMOJI_MAP, lower)) {
      return EMOJI_MAP[lower];
    }
    const norm = lower.replace(/ё/g, 'е');
    if (Object.prototype.hasOwnProperty.call(EMOJI_MAP, norm)) {
      return EMOJI_MAP[norm];
    }
    return null;
  }

  function getAcceptKeyLabel() {
    if (settings.acceptKey === 'both') return 'Tab / Enter';
    if (settings.acceptKey === 'enter') return 'Enter';
    if (settings.acceptKey === 'tab') return 'Tab';
    if (settings.digitSelectionMode !== 'off') return '1–5';
    return 'Клик';
  }

  function renderSuggestions(prefix, timingText) {
    if (!ensurePopup()) return;

    applyThemeAttributes();
    const hasAutocorrect = Boolean(currentAutocorrect);
    const hasWords = suggestions.length > 0;
    const acceptLabel = getAcceptKeyLabel();
    const showKeyHints = settings.showKeyHints !== false;
    const digitMode = settings.digitSelectionMode || 'alt_digits';
    const maxDigitShortcuts = Math.min(settings.maxSuggestions || 5, 8);
    const bareDigitsActive = digitMode === 'digits' && currentMode !== 'next' && currentMode !== 'calc';
    const showNums = showKeyHints && (digitMode === 'alt_digits' || bareDigitsActive);

    const nextRenderKey = [
      suggestions.join('\u0001'),
      prefix,
      currentMode,
      currentEmoji || '',
      currentAutocorrect ? `${currentAutocorrect.word}:${currentAutocorrect.reason}` : '',
      currentTranslitWord || '',
      currentMidWordFix ? `${currentMidWordFix.word}:${currentMidWordFix.reason}` : '',
      showKeyHints ? '1' : '0',
      digitMode,
      bareDigitsActive ? '1' : '0',
      maxDigitShortcuts,
      acceptLabel,
      settings.snippetTriggerMode || 'space',
      timingText ? '1' : '0'
    ].join('\u0002');

    const renderedItems = listEl ? listEl.children || listEl.childNodes : null;
    if (
      nextRenderKey === lastRenderedKey &&
      renderedItems &&
      renderedItems.length === suggestions.length
    ) {
      updateSelectionClasses();
      if (latencyEl) {
        latencyEl.textContent = timingText || '';
      }
      return;
    }
    lastRenderedKey = nextRenderKey;
    protectedSelectionIndex = selectedIndex;

    clearProtectedLabelsWithin(listEl);
    listEl.textContent = '';

    listEl.hidden = !hasWords;
    listEl.style.display = hasWords ? 'flex' : 'none';

    if (emojiOnlyLabelEl) {
      if (!hasWords && currentEmoji) {
        emojiOnlyLabelEl.hidden = false;
        setProtectedText(emojiOnlyLabelEl, `Эмодзи для «${prefix}»`);
      } else {
        emojiOnlyLabelEl.hidden = true;
        clearProtectedLabelsWithin(emojiOnlyLabelEl);
      }
    }

    if (emojiBtnEl) {
      if (currentEmoji) {
        emojiBtnEl.hidden = false;
        emojiBtnEl.children[0].textContent = currentEmoji;
        if (emojiBtnEl.children[1]) {
          emojiBtnEl.children[1].hidden = !showKeyHints;
        }
        emojiBtnEl.title = `Вставить ${currentEmoji} (Alt+E)`;
      } else {
        emojiBtnEl.hidden = true;
      }
    }

    for (let i = 0; i < suggestions.length; i += 1) {
      const word = suggestions[i];
      const isAutocorrectRow = hasAutocorrect && i === 0;
      const isMidWordFixRow =
        !isAutocorrectRow && i === 0 && Boolean(currentMidWordFix && word === currentMidWordFix.word);

      const li = document.createElement('li');
      li.className = 't9-item';
      if (isAutocorrectRow || isMidWordFixRow) li.classList.add('is-autocorrect');
      if (i === selectedIndex) li.classList.add('is-active');

      li.dataset.index = String(i);
      privateRowIndex.set(li, i);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-label', `Подсказка ${i + 1} из ${suggestions.length}`);
      li.setAttribute('aria-selected', i === selectedIndex ? 'true' : 'false');

      const leftWrap = document.createElement('span');
      leftWrap.className = 't9-item-left';

      const numSpan = document.createElement('span');
      numSpan.className = 't9-num';
      if (showNums && i < maxDigitShortcuts) {
        numSpan.hidden = false;
        numSpan.textContent = digitMode === 'alt_digits' ? `⌥${i + 1}` : String(i + 1);
      } else {
        numSpan.hidden = true;
      }

      const wordSpan = document.createElement('span');
      wordSpan.className = 't9-word';

      if (isAutocorrectRow) {
        const autoSpan = document.createElement('span');
        autoSpan.className = 't9-autocorrect-word';
        setProtectedText(autoSpan, word);
        wordSpan.appendChild(autoSpan);
      } else if (isMidWordFixRow) {
        const autoSpan = document.createElement('span');
        autoSpan.className = 't9-autocorrect-word';
        setProtectedText(autoSpan, word);
        wordSpan.appendChild(autoSpan);
      } else if (prefix && word.toLowerCase().startsWith(prefix.toLowerCase())) {
        const prefixSpan = document.createElement('span');
        prefixSpan.className = 't9-prefix';
        setProtectedText(prefixSpan, word.slice(0, prefix.length));

        const restText = word.slice(prefix.length);
        const tailSpaceIdx = restText.indexOf(' ');
        if (tailSpaceIdx > 0) {
          const restSpan = document.createElement('span');
          restSpan.className = 't9-rest';
          setProtectedText(restSpan, restText.slice(0, tailSpaceIdx));
          const tailSpan = document.createElement('span');
          tailSpan.className = 't9-rest-tail';
          setProtectedText(tailSpan, restText.slice(tailSpaceIdx));
          wordSpan.appendChild(prefixSpan);
          wordSpan.appendChild(restSpan);
          wordSpan.appendChild(tailSpan);
        } else {
          const restSpan = document.createElement('span');
          restSpan.className = 't9-rest';
          setProtectedText(restSpan, restText);
          wordSpan.appendChild(prefixSpan);
          wordSpan.appendChild(restSpan);
        }
      } else if (prefix && currentMode === 'prefix') {
        const replaceSpan = document.createElement('span');
        replaceSpan.className = 't9-replace-word';
        setProtectedText(replaceSpan, word);
        wordSpan.appendChild(replaceSpan);
      } else if (!prefix && word.indexOf(' ') > 0) {
        const tailSpaceIdx = word.indexOf(' ');
        const headSpan = document.createElement('span');
        headSpan.className = 't9-rest';
        setProtectedText(headSpan, word.slice(0, tailSpaceIdx));
        const tailSpan = document.createElement('span');
        tailSpan.className = 't9-rest-tail';
        setProtectedText(tailSpan, word.slice(tailSpaceIdx));
        wordSpan.appendChild(headSpan);
        wordSpan.appendChild(tailSpan);
      } else {
        setProtectedText(wordSpan, word);
      }

      leftWrap.appendChild(numSpan);
      leftWrap.appendChild(wordSpan);

      const rightWrap = document.createElement('span');
      rightWrap.className = 't9-item-right';

      const badge = document.createElement('span');
      badge.className = 't9-badge';
      const isTranslitRow =
        !isAutocorrectRow &&
        !isMidWordFixRow &&
        currentMode !== 'calc' &&
        Boolean(currentTranslitWord && word === currentTranslitWord);

      if (currentMode === 'calc') {
        badge.textContent = i === 0 ? `= ответ · ${acceptLabel}` : `с выраж. · ${acceptLabel}`;
      } else if (isAutocorrectRow) {
        if (currentAutocorrectReason === 'snippet') {
          badge.textContent =
            settings.snippetTriggerMode === 'tab' ? 'сниппет · Tab' : 'сниппет · Space';
        } else if (currentAutocorrectReason === 'layout') {
          badge.textContent = 'раскл. · Space';
        } else if (currentAutocorrectReason === 'yo') {
          badge.textContent = 'ё · Space';
        } else if (currentAutocorrectReason === 'context') {
          badge.textContent = 'контекст · Space';
        } else {
          badge.textContent = 'авто · Space';
        }
      } else if (isMidWordFixRow) {
        badge.textContent = `исправить · ${acceptLabel}`;
      } else if (isTranslitRow) {
        badge.textContent = `транслит · ${acceptLabel}`;
      } else if (!showKeyHints) {
        badge.textContent = currentMode === 'next' ? 'далее' : '';
        badge.hidden = currentMode !== 'next';
      } else if (settings.popupLayout === 'ghost' && word.indexOf(' ') > 0) {
        badge.textContent = `${acceptLabel} · Ctrl+→`;
      } else if (currentMode === 'next') {
        badge.textContent = `далее · ${acceptLabel}`;
      } else {
        badge.textContent = acceptLabel;
      }

      badge.dataset.baseText = badge.textContent;
      badge.dataset.baseHidden = badge.hidden ? '1' : '0';
      if (settings.popupLayout === 'ghost' && suggestions.length > 1 && i === selectedIndex && i > 0) {
        const baseText = badge.textContent;
        badge.textContent = `${i + 1}/${suggestions.length}${baseText ? ' · ' + baseText : ''}`;
        badge.hidden = false;
      }

      rightWrap.appendChild(badge);
      if (currentMode !== 'calc' && !(isAutocorrectRow && currentAutocorrectReason === 'snippet')) {
        const ignoreBtn = document.createElement('button');
        ignoreBtn.type = 'button';
        ignoreBtn.className = 't9-item-ignore';
        ignoreBtn.dataset.index = String(i);
        privateRowIndex.set(ignoreBtn, i);
        ignoreBtn.textContent = '×';
        ignoreBtn.title = 'Скрыть слово навсегда (в игнор) · Shift+Del';
        ignoreBtn.setAttribute('aria-label', 'Скрыть подсказку');
        rightWrap.appendChild(ignoreBtn);
      }

      li.appendChild(leftWrap);
      li.appendChild(rightWrap);
      listEl.appendChild(li);
    }
    lastRenderedPrefix = prefix || '';

    const footerEl = popupEl.querySelector('.t9-footer');
    if (footerEl) {
      footerEl.hidden = !showKeyHints && !timingText;
    }

    if (hintEl) {
      if (!showKeyHints) {
        hintEl.textContent = '';
      } else {
        const digitLabel =
          digitMode === 'alt_digits'
            ? `Alt+1–${maxDigitShortcuts}`
            : bareDigitsActive
              ? `1–${maxDigitShortcuts}`
              : '';
        const quickKeys = digitLabel ? `${acceptLabel} / ${digitLabel}` : acceptLabel;
        if (!hasWords && currentEmoji) {
          hintEl.textContent = 'Клик или Alt+E · Esc';
        } else if (hasAutocorrect) {
          hintEl.textContent = `Space авто · ${quickKeys} · Esc`;
        } else if (currentMode === 'calc') {
          hintEl.textContent = `↑↓ · ${quickKeys} · Esc`;
        } else if (currentMode === 'next') {
          hintEl.textContent = `Далее · ${quickKeys} · Esc`;
        } else {
          hintEl.textContent = `↑↓ · ${quickKeys} · Esc`;
        }
      }
    }
    if (latencyEl) {
      latencyEl.textContent = timingText || '';
    }
  }

  function getInputCaretRect(el, fieldRect, caretOffsetOverride) {
    if (!mirrorEl || typeof window.getComputedStyle !== 'function') {
      return fieldRect;
    }

    // Mirror in layout pixels. Scroll offsets are unscaled, DOMRects are not.
    const w = el.offsetWidth || fieldRect.width;
    const h = el.offsetHeight || fieldRect.height;
    const sx = fieldRect.width / w || 1;
    const sy = fieldRect.height / h || 1;
    const tag = (el.tagName || '').toUpperCase();
    const isTextarea = tag === 'TEXTAREA';

    if (
      !mirrorStyleCache ||
      mirrorStyleCache.el !== el ||
      mirrorStyleCache.width !== w ||
      mirrorStyleCache.clientWidth !== el.clientWidth ||
      mirrorStyleCache.height !== h ||
      mirrorStyleCache.tag !== tag
    ) {
      const computed = window.getComputedStyle(el);
      for (let i = 0; i < MIRROR_STYLE_PROPS.length; i += 1) {
        const prop = MIRROR_STYLE_PROPS[i];
        mirrorEl.style[prop] = computed[prop] || '';
      }

      mirrorEl.style.boxSizing = 'border-box';
      // clientWidth excludes the vertical scrollbar, including a reserved gutter.
      const borders = (parseFloat(computed.borderLeftWidth) || 0) + (parseFloat(computed.borderRightWidth) || 0);
      mirrorEl.style.width = `${el.clientWidth ? el.clientWidth + borders : w}px`;
      mirrorEl.style.height = isTextarea ? 'auto' : `${h}px`;
      mirrorEl.style.whiteSpace = isTextarea ? computed.whiteSpace || 'pre-wrap' : 'pre';
      mirrorEl.style.overflowWrap = isTextarea ? computed.overflowWrap || 'break-word' : 'normal';
      mirrorEl.style.wordBreak = computed.wordBreak || 'normal';

      mirrorStyleCache = {
        el,
        width: w,
        clientWidth: el.clientWidth,
        height: h,
        tag,
        fontFamily: computed.fontFamily || '',
        fontSize: computed.fontSize || '14px',
        fontWeight: computed.fontWeight || '400',
        fontStyle: computed.fontStyle || 'normal',
        letterSpacing: computed.letterSpacing || 'normal',
        lineHeight: computed.lineHeight || 'normal',
        color: computed.color || '',
        paddingTopNum: parseFloat(computed.paddingTop) || 0,
        paddingBottomNum: parseFloat(computed.paddingBottom) || 0,
        borderTopNum: parseFloat(computed.borderTopWidth) || 0,
        borderBottomNum: parseFloat(computed.borderBottomWidth) || 0,
        lineHeightNum:
          parseFloat(computed.lineHeight) ||
          (parseFloat(computed.fontSize) || 14) * 1.25
      };
    }

    const rawPos =
      typeof caretOffsetOverride === 'number' && Number.isFinite(caretOffsetOverride)
        ? caretOffsetOverride
        : typeof el.selectionStart === 'number'
          ? el.selectionStart
          : 0;
    const val = el.value || '';
    const caretPos = Math.max(0, Math.min(val.length, rawPos));

    if (mirrorTextNode && mirrorMarkerEl && mirrorMarkerEl.parentNode === mirrorEl) {
      mirrorTextNode.nodeValue = val.slice(0, caretPos);
      mirrorMarkerEl.textContent = '\u200b';
    } else {
      mirrorEl.textContent = val.slice(0, caretPos);
      const marker = document.createElement('span');
      marker.textContent = '\u200b';
      mirrorEl.appendChild(marker);
      mirrorMarkerEl = marker;
    }

    let lineH, rawX, mirrorY;
    try {
      lineH = (mirrorMarkerEl.offsetHeight || mirrorStyleCache.lineHeightNum) * sy;
      rawX = fieldRect.left + ((mirrorMarkerEl.offsetLeft || 0) - (el.scrollLeft || 0)) * sx;
      mirrorY = (mirrorMarkerEl.offsetTop || 0) - (el.scrollTop || 0);
    } finally {
      clearMirrorText();
    }
    let rawY;
    if (isTextarea) {
      rawY = fieldRect.top + mirrorY * sy;
    } else {
      const contentTop = fieldRect.top + (mirrorStyleCache.borderTopNum + mirrorStyleCache.paddingTopNum) * sy;
      const contentBottom = fieldRect.bottom - (mirrorStyleCache.borderBottomNum + mirrorStyleCache.paddingBottomNum) * sy;
      const contentH = Math.max(lineH, contentBottom - contentTop);
      rawY = contentTop + (contentH - lineH) / 2;
    }

    return {
      left: rawX,
      right: rawX,
      top: rawY,
      bottom: rawY + lineH,
      width: 0,
      height: lineH
    };
  }

  function getContentEditableCaretRect(root, fieldRect, wordRange) {
    const isNonZeroRect = (r) => Boolean(r && (r.height > 0 || r.top > 0 || r.left > 0));
    const sel = getSelectionForNode(root);
    if (sel && sel.rangeCount > 0) {
      const rawRange = editorRange(root, sel);
      if (typeof root.contains !== 'function' || root.contains(rawRange.startContainer)) {
        const range = rawRange.cloneRange();
        range.collapse(true);

        const clientRects = range.getClientRects ? range.getClientRects() : null;
        if (clientRects && clientRects.length > 0 && isNonZeroRect(clientRects[0])) {
          return clientRects[0];
        }

        const bounding = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
        if (isNonZeroRect(bounding)) {
          return bounding;
        }

        if (
          rawRange.startContainer &&
          rawRange.startContainer.nodeType === 3 &&
          rawRange.startOffset > 0 &&
          typeof document.createRange === 'function'
        ) {
          try {
            const probeRange = document.createRange();
            probeRange.setStart(rawRange.startContainer, rawRange.startOffset - 1);
            probeRange.setEnd(rawRange.startContainer, rawRange.startOffset);
            const probeRects = probeRange.getClientRects ? probeRange.getClientRects() : null;
            const probeRect =
              probeRects && probeRects.length > 0
                ? probeRects[probeRects.length - 1]
                : probeRange.getBoundingClientRect
                  ? probeRange.getBoundingClientRect()
                  : null;
            if (isNonZeroRect(probeRect)) {
              return {
                left: probeRect.right,
                right: probeRect.right,
                top: probeRect.top,
                bottom: probeRect.bottom,
                width: 0,
                height: probeRect.height
              };
            }
          } catch (_) {}
        }
      }
    }

    if (wordRange && typeof wordRange.getClientRects === 'function') {
      const wRects = wordRange.getClientRects();
      if (wRects && wRects.length > 0) {
        const last = wRects[wRects.length - 1];
        if (isNonZeroRect(last)) {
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
    }

    if (wordRange && typeof wordRange.getBoundingClientRect === 'function') {
      const wBound = wordRange.getBoundingClientRect();
      if (isNonZeroRect(wBound)) {
        return {
          left: wBound.right,
          right: wBound.right,
          top: wBound.top,
          bottom: wBound.bottom,
          width: 0,
          height: wBound.height
        };
      }
    }

    return fieldRect;
  }

  function getCaretRectForTarget(target, fieldRect, wordRange) {
    return target.kind === 'input'
      ? getInputCaretRect(target.el, fieldRect)
      : getContentEditableCaretRect(target.el, fieldRect, wordRange);
  }

  function syncGhostTypography(target) {
    if (!popupEl || !target || !target.el) return;
    let styleEl = target.el;
    if (target.kind === 'contenteditable') {
      const sel = getSelectionForNode(target.el);
      if (sel && sel.rangeCount > 0) {
        const sc = sel.getRangeAt(0).startContainer;
        const caretEl = sc && sc.nodeType === 3 ? sc.parentElement : sc;
        if (
          caretEl &&
          caretEl.nodeType === 1 &&
          (caretEl === target.el || (typeof target.el.contains === 'function' && target.el.contains(caretEl)))
        ) {
          styleEl = caretEl;
        }
      }
    }

    let src =
      styleEl === target.el && mirrorStyleCache && mirrorStyleCache.el === target.el
        ? mirrorStyleCache
        : null;
    if (!src && typeof window.getComputedStyle === 'function') {
      const c = window.getComputedStyle(styleEl);
      if (c) {
        src = {
          fontFamily: c.fontFamily || '',
          fontSize: c.fontSize || '14px',
          fontWeight: c.fontWeight || '400',
          fontStyle: c.fontStyle || 'normal',
          letterSpacing: c.letterSpacing || 'normal',
          lineHeight: c.lineHeight || '1.35',
          color: c.color || ''
        };
      }
    }
    if (!src) return;
    if (src.fontFamily) popupEl.style.setProperty('--t9-ghost-font', src.fontFamily);
    if (src.fontSize) popupEl.style.setProperty('--t9-ghost-size', src.fontSize);
    popupEl.style.setProperty('--t9-ghost-weight', src.fontWeight || '400');
    popupEl.style.setProperty('--t9-ghost-style', src.fontStyle || 'normal');
    popupEl.style.setProperty('--t9-ghost-spacing', src.letterSpacing || 'normal');
    popupEl.style.setProperty('--t9-ghost-lh', src.lineHeight || '1.35');
    if (src.color) {
      popupEl.style.setProperty('--t9-ghost-color', src.color);
    } else if (typeof popupEl.style.removeProperty === 'function') {
      popupEl.style.removeProperty('--t9-ghost-color');
    }
  }

  function hasTextAfterCaretOnLine(target) {
    if (!target || !target.el) return false;
    if (target.kind === 'input') {
      const pos = typeof target.el.selectionStart === 'number' ? target.el.selectionStart : 0;
      const after = (target.el.value || '').slice(pos);
      const nlIdx = after.indexOf('\n');
      const lineAfter = nlIdx !== -1 ? after.slice(0, nlIdx) : after;
      return lineAfter.trim().length > 0;
    }
    const sel = getSelectionForNode(target.el);
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    const caretRange = editorRange(target.el, sel);
    const sc = caretRange.startContainer;
    if (sc && sc.nodeType === 3) {
      const textAfter = (sc.data || '').slice(caretRange.startOffset);
      const nlIdx = textAfter.indexOf('\n');
      const sameLine = (nlIdx !== -1 ? textAfter.slice(0, nlIdx) : textAfter).replace(
        /[\u200B-\u200D\uFEFF]/g,
        ''
      );
      if (sameLine.trim().length > 0) return true;
      if (nlIdx === -1) {
        const nextText = findNextTextNodeInBlock(sc, target.el);
        if (nextText && nextText.data) {
          const cleanedNext = nextText.data.replace(/[\u200B-\u200D\uFEFF]/g, '');
          if (cleanedNext.trim().length > 0) return true;
        }
      }
    }
    return false;
  }

  function ghostParent(el) {
    return el.assignedSlot || el.parentElement || el.getRootNode?.().host;
  }

  function ghostVisible(el) {
    return el && el.isConnected !== false && (!el.checkVisibility ||
      el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true, contentVisibilityAuto:true}));
  }

  // Intersect each clipping axis separately, across open shadow boundaries.
  // Keep the actual caret position even when it is outside the scrollport.
  function ghostRoom(el, field, caret) {
    if (document.hidden || !ghostVisible(el) || caret === field || !caret.height) return -1;
    const vv = window.visualViewport;
    let left = vv?.offsetLeft || 0;
    let top = vv?.offsetTop || 0;
    let right = left + (vv?.width || window.innerWidth);
    let bottom = top + (vv?.height || window.innerHeight);
    const focus = el.isContentEditable && getSelectionForNode(el)?.focusNode;
    const start = focus && el.contains(focus) ? (focus.nodeType === 3 ? focus.parentElement : focus) : el;
    for (let node = start; node && node !== document.documentElement; node = ghostParent(node)) {
      if (node.clientWidth == null || node.clientHeight == null) continue;
      const style = node === el ? null : window.getComputedStyle(node);
      const clipX = !style || style.overflowX !== 'visible';
      const clipY = !style || style.overflowY !== 'visible';
      if (!clipX && !clipY) continue;
      const box = node === el ? field : node.getBoundingClientRect();
      const sx = node.offsetWidth ? box.width / node.offsetWidth : 1;
      const sy = node.offsetHeight ? box.height / node.offsetHeight : 1;
      const x = box.left + (node.clientLeft || 0) * sx;
      const y = box.top + (node.clientTop || 0) * sy;
      if (clipX) {
        left = Math.max(left, x);
        right = Math.min(right, x + node.clientWidth * sx);
      }
      if (clipY) {
        top = Math.max(top, y);
        bottom = Math.min(bottom, y + node.clientHeight * sy);
      }
    }
    if (caret.left < left - 1 || caret.left >= right || caret.top < top - 1 || caret.bottom > bottom + 1) return -1;
    return right - caret.left;
  }

  // A key or a click can beat both the scroll event and ResizeObserver.
  function ghostStillVisible(target) {
    if (!isOpen || !ghostVisible(popupEl) || !popupEl.classList.contains('is-open')) return false;
    const field = target.el.getBoundingClientRect();
    const caret = getCaretRectForTarget(target, field, null);
    const room = ghostRoom(target.el, field, caret);
    if (room < 0) return false;
    const inline = popupEl.getAttribute('data-ghost-mode') === 'inline';
    if (inline && room < 44) return false;
    const word = popupEl.querySelector('.is-active .t9-word');
    if (suggestions.length && !word && !popupEl.querySelector('.t9-word')) return false;
    if (word) {
      const box = word.getBoundingClientRect();
      if (!ghostVisible(word) || !box.width || !box.height) return false;
      if (inline && (Math.abs(box.left - caret.left) > 3 ||
          Math.abs(box.top + box.height / 2 - caret.top - caret.height / 2) > 3)) return false;
    }
    return true;
  }

  // Count only the completion itself. The automatic trailing space is optional.
  const MIN_LONG_GHOST_CHARS = 4;
  function setProtectedAltExpanded(expanded) {
    const apply = value => {
      if (protectedAltExpanded === value) return;
      protectedAltExpanded = value;
      if (isOpen && activeTarget) {
        markProtectedRevision();
        positionPopup(activeTarget, null);
      }
    };
    if (expanded) {
      if (protectedAltExpanded || protectedAltTimer || !isOpen || !activeTarget || suggestions.length < 2 ||
          settings.popupLayout !== 'ghost' || settings.digitSelectionMode !== 'alt_digits') return;
      // A quick Alt+Right chord keeps the already-painted first word. Holding
      // Alt reveals the remaining protected rows before a digit can accept one.
      protectedAltTimer = setTimeout(() => {
        protectedAltTimer = null;
        if (isOpen && activeTarget && settings.popupLayout === 'ghost') apply(true);
      }, 60);
    } else {
      clearTimeout(protectedAltTimer);
      protectedAltTimer = null;
      apply(false);
    }
  }

  function positionPopup(target, wordRange) {
    if (!popupEl || !target || !target.el) return;
    if (!privateDisplayFrame) { hidePopup(true, true); return; }

    const vv = window.visualViewport;
    const viewportW = vv && vv.width > 0 ? Math.min(window.innerWidth, vv.width) : window.innerWidth;
    const viewportH = vv && vv.height > 0 ? Math.min(window.innerHeight, vv.height) : window.innerHeight;

    const fieldRect = target.el.getBoundingClientRect();
    if (
      (fieldRect.width === 0 && fieldRect.height === 0) ||
      fieldRect.bottom < (vv?.offsetTop || 0) ||
      fieldRect.top > viewportH + (vv?.offsetTop || 0)
    ) {
      hidePopup(true);
      return;
    }

    const caretRect = getCaretRectForTarget(target, fieldRect, wordRange);
    const margin = 10;
    let gap = 6;

    const wasOpen = popupEl.classList.contains('is-open');
    popupEl.setAttribute('data-layout', protectedAltExpanded ? 'horizontal' : settings.popupLayout);

    if (settings.popupLayout === 'ghost' && !protectedAltExpanded) {
      const activeWord = suggestions[selectedIndex] || '';
      const isAutoRow = selectedIndex === 0 && Boolean(currentAutocorrect);
      const isNonPrefixReplacement =
        currentMode === 'prefix' &&
        Boolean(lastRenderedPrefix) &&
        !activeWord.toLowerCase().startsWith(lastRenderedPrefix.toLowerCase());
      const isPrefixTail =
        Boolean(lastRenderedPrefix) &&
        activeWord.toLowerCase().startsWith(lastRenderedPrefix.toLowerCase()) &&
        activeWord.length > lastRenderedPrefix.length;
      const isNextMode = currentMode === 'next' && activeWord.length > 0;
      const roomRight = ghostRoom(target.el, fieldRect, caretRect);
      if (roomRight < 0) {
        hidePopup(true);
        return;
      }
      watchGhostGeometry(target.el);
      const useInline =
        !isAutoRow &&
        !isNonPrefixReplacement &&
        currentMode !== 'calc' &&
        !currentMidWordFix &&
        !currentIsMidWord &&
        (isPrefixTail || isNextMode) &&
        !hasTextAfterCaretOnLine(target) &&
        roomRight >= 44;

      const inlineOnly = settings.ghostDisplay === 'inline' || settings.ghostDisplay === 'long';
      if (inlineOnly && (!useInline || (settings.ghostDisplay === 'long' &&
          countChars(activeWord.slice(isNextMode ? 0 : lastRenderedPrefix.length)) < MIN_LONG_GHOST_CHARS))) {
        // Remove all keyboard acceptance paths. Space correction is independent
        // of visibility and still requires the original field signature.
        hidePopup(true, true);
        return;
      }

      if (useInline) {
        popupEl.setAttribute('data-ghost-mode', 'inline');
        syncGhostTypography(target);
        const scale = target.el.offsetHeight ? fieldRect.height / target.el.offsetHeight : 1;
        popupEl.style.transformOrigin = 'top left';
        popupEl.style.transform = `scale(${scale})`;
        const width = Math.floor(roomRight / scale);
        popupEl.setAttribute('data-narrow', String(width < 120));
        popupEl.style.maxWidth = `${width}px`;
        popupEl.setAttribute('data-placement', 'inline');
        measureProtectedLabels();
        const word = popupEl.querySelector('.is-active .t9-word');
        const lineHeight = word?.offsetHeight * scale || caretRect.height;
        popupEl.style.top = `${caretRect.top + (caretRect.height - lineHeight) / 2}px`;
        popupEl.style.left = `${caretRect.left}px`;
        popupEl.classList.remove('is-measuring');
        if (!wasOpen) {
          void popupEl.offsetWidth;
        }
        popupEl.classList.add('is-open');
        paintProtectedDisplay();
        return;
      }

      popupEl.setAttribute('data-ghost-mode', 'chip');
      gap = 4;
    } else {
      stopWatchingGhostGeometry();
      popupEl.removeAttribute('data-ghost-mode');
    }

    popupEl.style.transform = '';
    popupEl.style.transformOrigin = '';
    popupEl.style.maxWidth = `${Math.max(180, viewportW - margin * 2)}px`;
    measureProtectedLabels();
    popupEl.classList.add('is-measuring');
    const popupRect = popupEl.getBoundingClientRect();
    const popupWidth = popupRect.width || 244;
    const popupHeight = popupRect.height || 140;

    const spaceBelow = viewportH - caretRect.bottom - margin;
    const spaceAbove = caretRect.top - margin;

    let placement = 'bottom';
    let top = caretRect.bottom + gap;

    if (settings.popupPlacement === 'above') {
      if (spaceAbove >= popupHeight + gap || spaceAbove >= spaceBelow) {
        placement = 'top';
        top = caretRect.top - gap - popupHeight;
      }
    } else if (popupHeight + gap > spaceBelow && (spaceAbove >= popupHeight + gap || spaceAbove > spaceBelow)) {
      placement = 'top';
      top = caretRect.top - gap - popupHeight;
    }

    const maxTop = Math.max(margin, viewportH - popupHeight - margin);
    top = Math.min(Math.max(top, margin), maxTop);

    let left = caretRect.left;
    const maxLeft = Math.max(margin, viewportW - popupWidth - margin);
    left = Math.min(Math.max(left, margin), maxLeft);

    popupEl.setAttribute('data-placement', placement);
    popupEl.style.top = `${Math.round(top)}px`;
    popupEl.style.left = `${Math.round(left)}px`;
    popupEl.classList.remove('is-measuring');

    if (!wasOpen) {
      void popupEl.offsetWidth;
    }
    popupEl.classList.add('is-open');
    paintProtectedDisplay();
  }

  function hideAutocorrectToast(immediate) {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastHovered = false;
    if (!toastEl) return;
    clearProtectedLabelsWithin(toastEl);
    hideProtectedDisplayImmediately();
    if (immediate) {
      toastEl.style.transition = 'none';
      toastEl.classList.remove('is-visible', 'is-interactive');
      void toastEl.offsetWidth;
      toastEl.style.transition = '';
    } else {
      toastEl.classList.remove('is-visible', 'is-interactive');
    }
    paintProtectedDisplay();
  }

  function showStatusToast(text, durationMs) {
    if (!ensurePopup() || !toastEl || !toastTextEl) return;
    applyThemeAttributes();
    setProtectedText(toastTextEl, text);
    measureProtectedLabels();
    if (toastUndoBtnEl) toastUndoBtnEl.hidden = true;
    if (toastNeverBtnEl) toastNeverBtnEl.hidden = true;
    toastEl.classList.remove('is-interactive');

    const top = 14;
    const left = Math.max(12, Math.round((window.innerWidth - 260) / 2));
    toastEl.style.transition = 'none';
    toastEl.classList.remove('is-visible');
    toastEl.style.top = `${top}px`;
    toastEl.style.left = `${left}px`;
    void toastEl.offsetWidth;
    toastEl.style.transition = '';
    toastEl.classList.add('is-visible');
    paintProtectedDisplay();

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (toastEl) hideAutocorrectToast(true);
    }, durationMs || 1400);
  }

  function showAutocorrectToast(target, originalWord, replacedWord, isSnippet, customLabel) {
    if (!settings.showAutocorrectToast) return;
    if (!ensurePopup() || !toastEl || !toastTextEl || !target || !target.el) return;

    applyThemeAttributes();
    const label = customLabel || (isSnippet ? 'сниппет' : 'исправлено');
    setProtectedText(toastTextEl, `${label}: ${originalWord} → ${replacedWord}`);
    measureProtectedLabels();
    const canInteractiveUndo = Boolean(lastAutocorrect);
    const canSuppressWord =
      canInteractiveUndo &&
      !isSnippet &&
      !customLabel &&
      Boolean(
        lastAutocorrect &&
          !lastAutocorrect.isSnippet &&
          !lastAutocorrect.isComma &&
          lastAutocorrect.originalWord
      );
    if (toastUndoBtnEl) {
      toastUndoBtnEl.hidden = !canInteractiveUndo;
    }
    if (toastNeverBtnEl) {
      toastNeverBtnEl.hidden = !canSuppressWord;
    }
    toastEl.classList.toggle('is-interactive', canInteractiveUndo);

    const fieldRect = target.el.getBoundingClientRect();
    const caretRect = getCaretRectForTarget(target, fieldRect, null);
    const margin = 10;
    const gap = 8;

    toastEl.style.transition = 'none';
    toastEl.classList.remove('is-visible');
    const toastRect = toastEl.getBoundingClientRect();
    const toastW = toastRect.width || 250;
    const toastH = toastRect.height || 26;

    // Ставим индикатор над курсором, чтобы не мешать возможной плашке биграмм снизу; если сверху тесно — снизу.
    let top = caretRect.top - gap - toastH;
    if (top < margin) {
      top = Math.min(caretRect.bottom + gap, Math.max(margin, window.innerHeight - toastH - margin));
    }

    const maxLeft = Math.max(margin, window.innerWidth - toastW - margin);
    const left = Math.min(Math.max(caretRect.left, margin), maxLeft);

    toastEl.style.top = `${Math.round(top)}px`;
    toastEl.style.left = `${Math.round(left)}px`;
    void toastEl.offsetWidth;
    toastEl.style.transition = '';
    toastEl.classList.add('is-visible');
    paintProtectedDisplay();

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (toastEl && !toastHovered) hideAutocorrectToast(true);
    }, Math.min(Math.max(Number(settings.toastDurationMs) || 1200, 500), 3000));
  }

  function hidePopup(immediate, keepCorrection = false) {
    stopWatchingGhostGeometry();
    suggestionContext = null;
    suggestionTarget = null;
    if (popupDelayTimer) {
      clearTimeout(popupDelayTimer);
      popupDelayTimer = null;
    }
    if (scrollRepositionRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollRepositionRaf);
    }
    scrollRepositionRaf = 0;
    isOpen = false;
    clearProtectedLabelsWithin(popupEl);
    if (listEl) listEl.textContent = '';
    clearMirrorText();
    hideProtectedDisplayImmediately();
    lastRenderedKey = '';
    lastRenderedPrefix = '';
    protectedSelectionIndex = -1;
    protectedAltExpanded = false;
    clearTimeout(protectedAltTimer);
    protectedAltTimer = null;
    suggestions = [];
    suggestionSources = [];
    selectedIndex = 0;
    currentMode = 'prefix';
    currentEmoji = null;
    if (!keepCorrection) {
      currentAutocorrect = null;
      currentAutocorrectReason = null;
    }
    currentTranslitWord = null;
    currentMidWordFix = null;
    currentIsMidWord = false;
    if (typeof markUsagePopupClosed === 'function') {
      markUsagePopupClosed();
    }
    if (popupEl) {
      if (immediate) {
        popupEl.style.transition = 'none';
        popupEl.classList.remove('is-open');
        void popupEl.offsetWidth;
        popupEl.style.transition = '';
      } else {
        popupEl.classList.remove('is-open');
      }
    }
    paintProtectedDisplay();
  }

