  // No keystroke log. Send a daily delta every few seconds and on focus loss.
  const SPEED_IDLE_MS = 2500;
  let speedBatch = null;
  let speedTimer = null;
  let speedLast = null;
  let speedBefore = null;
  let speedComposition = null;
  let speedSuggestion = null;

  function countChars(text) {
    return text ? Array.from(text).length : 0;
  }

  function resetSpeedTracking() {
    clearTimeout(speedTimer);
    speedTimer = speedBatch = speedLast = speedBefore = speedComposition = speedSuggestion = null;
  }

  function flushTypingStats(stop = false) {
    clearTimeout(speedTimer);
    speedTimer = null;
    if (stop) speedLast = speedBefore = speedComposition = null;
    const speed = speedBatch;
    speedBatch = null;
    if (speed && settings.typingSpeedEnabled) {
      sendBackgroundMessage({type: 'T9_REPORT_TYPING_STATS', speed}, () => {});
    }
  }

  function canMeasureSpeed(target) {
    return settings.typingSpeedEnabled && target && !document.hidden &&
      !isSensitiveField(target.el) && isTargetFocused(target);
  }

  function recordSpeed(target, manual, output, suggested = 0, activity = true) {
    if (!canMeasureSpeed(target)) return;
    const now = Date.now();
    const date = new Date(now);
    const day = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
    if (speedBatch && speedBatch.day !== day) flushTypingStats(true);
    if (!speedBatch) speedBatch = {day, manual: 0, output: 0, suggested: 0, activeMs: 0};
    if (activity) {
      const gap = speedLast && speedLast.el === target.el && speedLast.day === day ? now - speedLast.at : 0;
      if (gap > 0 && gap <= SPEED_IDLE_MS) speedBatch.activeMs += gap;
      speedLast = {el: target.el, at: now, day};
    }
    speedBatch.manual += manual;
    speedBatch.output += output;
    speedBatch.suggested += suggested;
    if (!speedTimer) speedTimer = setTimeout(flushTypingStats, 2800);
  }

  function speedLength(target) {
    return (target.kind === 'input' ? target.el.value : target.el.textContent).length;
  }

  function recordSuggestionSpeed(target, gain) {
    if (!canMeasureSpeed(target)) return;
    speedSuggestion = {el: target.el, gain, length: speedLength(target), undone: false};
    recordSpeed(target, 0, gain, Math.max(0, gain));
  }

  function captureSpeedBefore(event) {
    if (isProgrammaticEdit || composing || event.isComposing || !settings.typingSpeedEnabled) return;
    speedBefore = null;
    const node = getEventTarget(event);
    if (event.isTrusted === false || !isExtensionActiveOnSite(node)) return;
    const target = resolveEditableTarget(node);
    if (!canMeasureSpeed(target)) return;
    const type = event.inputType;
    if (!/^(insertText|insertLineBreak|insertParagraph|delete|history|compositionstart)/.test(type || event.type)) return;
    let selected = 0;
    if (target.kind === 'input') {
      const el = target.el;
      if (el.selectionStart !== el.selectionEnd) selected = countChars(el.value.slice(el.selectionStart, el.selectionEnd));
    } else {
      const sel = getSelectionForNode(target.el);
      if (sel && !sel.isCollapsed) selected = countChars(sel.toString());
    }
    speedBefore = {el: target.el, selected, type,
      length: /^(delete|history)/.test(type) ? speedLength(target) : 0};
  }

  function recordTypingBurstActivity(target, event) {
    const type = event.inputType;
    const before = speedBefore;
    speedBefore = null;
    if (!canMeasureSpeed(target) || event.isTrusted === false || event.isComposing || composing) return;
    const matching = before && before.el === target.el && before.type === type;
    if (type === 'historyUndo' || type === 'historyRedo') {
      if (!matching) return;
      const delta = speedLength(target) - before.length;
      const rec = speedSuggestion;
      let suggested = 0;
      if (rec && rec.el === target.el && rec.gain > 0 &&
          (type === 'historyUndo' && !rec.undone && before.length === rec.length && delta === -rec.gain ||
           type === 'historyRedo' && rec.undone && speedLength(target) === rec.length && delta === rec.gain)) {
        suggested = delta;
        rec.undone = !rec.undone;
      }
      if (delta) recordSpeed(target, 0, delta, suggested);
      return;
    }
    speedSuggestion = null;
    if (type === 'insertText' && event.data && countChars(event.data) <= 4) {
      const chars = countChars(event.data);
      recordSpeed(target, chars, chars - (matching ? before.selected : 0));
    } else if (type === 'insertLineBreak' || type === 'insertParagraph') {
      recordSpeed(target, 1, 1 - (matching ? before.selected : 0));
    } else if (matching && /^delete(Content|Word|SoftLine|HardLine)/.test(type)) {
      recordSpeed(target, 0, Math.min(0, speedLength(target) - before.length));
    } else {
      speedLast = null;
    }
  }
