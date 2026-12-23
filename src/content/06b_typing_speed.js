  // No keystroke log. Send a daily delta every few seconds and on focus loss.
  const SPEED_IDLE_MS = 2500;
  let speedBatch = null;
  let speedTimer = null;
  let speedLast = null;
  let speedBefore = null;
  let speedComposition = null;
  let speedSuggestion = null;
  const SPEED_EDIT_LIMIT = 128;
  let speedEdits = new WeakMap();

  function countChars(text) {
    // Code points, including on deletion. Avoid a field-sized array on Undo.
    let length = 0;
    for (const ch of text || '') length++;
    return length;
  }

  function manualChars(data) {
    if (!data) return 0;
    const length = countChars(data);
    if (length <= 4) return length;
    // A single emoji can contain many code points (family, skin tone, ZWJ).
    // Keep the bulk insert guard for ordinary text.
    if (!/\p{Extended_Pictographic}/u.test(data) || typeof Intl.Segmenter !== 'function') return 0;
    const parts = new Intl.Segmenter().segment(data)[Symbol.iterator]();
    parts.next();
    return parts.next().done ? length : 0;
  }

  function resetSpeedTracking() {
    clearTimeout(speedTimer);
    speedEdits = new WeakMap();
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

  // Keep only bounded numeric runs per live editor. Never persist edit history.
  // Native undo may combine many insertText events or split one typing run.
  function appendSpeedEdit(stack, edit) {
    const prev = stack.at(-1);
    if (edit.merge && prev?.merge && prev.series === edit.series && prev.delta * edit.delta > 0) {
      prev.delta += edit.delta;
      prev.output += edit.output;
      return;
    }
    stack.push(edit);
    if (stack.length > SPEED_EDIT_LIMIT) stack.shift();
  }

  function rememberSpeedEdit(el, delta, output, suggested, series, merge = false) {
    let edits = speedEdits.get(el);
    if (!edits) speedEdits.set(el, edits = {undo: [], redo: []});
    edits.redo.length = 0;
    appendSpeedEdit(edits.undo, {delta, output, suggested, series, merge});
  }

  function excludeSpeedEdit(target, delta) {
    if (!canMeasureSpeed(target)) return;
    speedLast = speedSuggestion = null;
    rememberSpeedEdit(target.el, delta, 0, 0, null);
  }

  function applySpeedHistory(target, delta, undo) {
    const edits = speedEdits.get(target.el);
    if (!edits) return;
    const from = undo ? edits.undo : edits.redo;
    if (!delta && from.at(-1)?.delta !== 0) return;
    const to = undo ? edits.redo : edits.undo;
    const sign = undo ? -1 : 1;
    let remaining = sign * delta;
    let output = 0, suggested = 0, activeOutput = 0;
    do {
      const edit = from.at(-1);
      if (!edit || (edit.delta !== remaining && (!edit.merge || edit.delta * remaining <= 0))) {
        // Unknown browser history (e.g. after reset). Never charge a raw DOM delta.
        speedEdits.delete(target.el);
        return;
      }
      let part = edit;
      if (Math.abs(edit.delta) > Math.abs(remaining)) {
        part = {...edit, delta: remaining, output: remaining};
        edit.delta -= remaining;
        edit.output -= remaining;
      } else {
        from.pop();
      }
      appendSpeedEdit(to, part);
      remaining -= part.delta;
      output += sign * part.output;
      if (part.series?.active) activeOutput += sign * part.output;
      suggested += sign * part.suggested;
    } while (remaining);
    if (output || suggested) recordSpeed(target, 0, output, suggested, false, {activeOutput});
  }

  function recordSpeed(target, manual, output, suggested = 0, activity = true, history = null) {
    if (!canMeasureSpeed(target)) return;
    const now = Date.now();
    const date = new Date(now);
    const day = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
    if (speedBatch && speedBatch.day !== day) flushTypingStats(true);
    if (!speedBatch) speedBatch = {day, manual: 0, output: 0, suggested: 0,
      activeMs: 0, activeManual: 0, activeOutput: 0};
    if (history) {
      speedBatch.activeOutput += history.activeOutput;
    } else {
      const last = speedLast?.el === target.el && speedLast.day === day ? speedLast : null;
      const gap = last ? now - last.at : Infinity;
      // Only a second action within the threshold can establish an interval.
      // Keep zero-duration edits together, including asynchronous corrections.
      const series = last && (!activity || gap >= 0 && gap <= SPEED_IDLE_MS)
        ? last.series : {active: false, manual: 0, output: 0};
      if (activity) {
        if (last && last.series === series && gap > 0) {
          speedBatch.activeMs += gap;
          if (!series.active) {
            series.active = true;
            speedBatch.activeManual += series.manual;
            speedBatch.activeOutput += series.output;
          }
        }
        speedLast = {el: target.el, at: now, day, series};
      }
      if (series.active) {
        speedBatch.activeManual += manual;
        speedBatch.activeOutput += output;
      } else {
        series.manual += manual;
        series.output += output;
      }
      rememberSpeedEdit(target.el, output, output, suggested, series,
        !suggested && (manual === output || !manual && output < 0));
    }
    speedBatch.manual += manual;
    speedBatch.output += output;
    speedBatch.suggested += suggested;
    if (!speedTimer) speedTimer = setTimeout(flushTypingStats, 2800);
  }

  function speedLength(target) {
    return countChars(target.kind === 'input' ? target.el.value : target.el.textContent);
  }

  function recordSuggestionSpeed(target, gain) {
    if (!canMeasureSpeed(target)) return;
    recordSpeed(target, 0, gain, Math.max(0, gain));
    speedSuggestion = {el: target.el, series: speedLast.series};
  }

  function reverseSuggestionSpeed(target, gain) {
    if (!gain || speedSuggestion?.el !== target.el || !canMeasureSpeed(target)) return;
    const {series} = speedSuggestion;
    speedSuggestion = speedLast = null;
    const suggested = -Math.max(0, gain);
    rememberSpeedEdit(target.el, -gain, -gain, suggested, series);
    recordSpeed(target, 0, -gain, suggested, false, {activeOutput: series.active ? -gain : 0});
  }

  function captureSpeedBefore(event) {
    if (isProgrammaticEdit || composing || event.isComposing || !settings.typingSpeedEnabled) return;
    speedBefore = null;
    const node = getEventTarget(event);
    if (event.isTrusted === false || !isExtensionActiveOnSite(node)) return;
    const target = resolveEditableTarget(node);
    if (!canMeasureSpeed(target)) return;
    const type = event.inputType;
    if (/^(delete|history|insertFromPaste|insertFromDrop|insertReplacementText)/.test(type) ||
        (type === 'insertText' && !manualChars(event.data))) {
      speedBefore = {el: target.el, type, length: speedLength(target)};
      return;
    }
    let selected = 0;
    if (target.kind === 'input') {
      const el = target.el;
      if (el.selectionStart !== el.selectionEnd) selected = countChars(el.value.slice(el.selectionStart, el.selectionEnd));
    } else {
      const sel = getSelectionForNode(target.el);
      if (sel && !sel.isCollapsed) selected = countChars(sel.toString());
    }
    speedBefore = {el: target.el, selected, type};
    // Firefox/WebDriver may deliver a surrogate pair in two trusted events.
    if (type === 'insertText' && /^[\uDC00-\uDFFF]/u.test(event.data)) {
      speedBefore.splitLength = speedLength(target);
    }
  }

  function recordTypingBurstActivity(target, event) {
    const type = event.inputType;
    const before = speedBefore;
    speedBefore = null;
    if (!canMeasureSpeed(target) || event.isTrusted === false || event.isComposing || composing) return;
    const matching = before && before.el === target.el && before.type === type;
    speedSuggestion = null;
    if (type === 'historyUndo' || type === 'historyRedo') {
      speedLast = null;
      if (matching) applySpeedHistory(target, speedLength(target) - before.length, type === 'historyUndo');
      else speedEdits.delete(target.el);
      return;
    }
    const chars = type === 'insertText' ? manualChars(event.data) : 0;
    if (chars) {
      const selected = matching ? before.selected || 0 : 0;
      const delta = matching && before.splitLength != null
        ? speedLength(target) - before.splitLength : chars - selected;
      if (delta || selected) recordSpeed(target, Math.max(0, delta + selected), delta);
    } else if (type === 'insertLineBreak' || type === 'insertParagraph') {
      recordSpeed(target, 1, 1 - (matching ? before.selected : 0));
    } else if (matching && /^delete(Content|Word|SoftLine|HardLine)/.test(type)) {
      recordSpeed(target, 0, Math.min(0, speedLength(target) - before.length));
    } else if (matching && before.length != null) {
      excludeSpeedEdit(target, speedLength(target) - before.length);
    } else if (type !== 'insertFromComposition') {
      speedLast = null;
      speedEdits.delete(target.el);
    }
  }
