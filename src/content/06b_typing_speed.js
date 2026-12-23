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
  let speedBases = new WeakMap();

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
    speedBases = new WeakMap();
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

  // Track only contributed text. DOM offsets and native history deltas are
  // UTF-16 units. Each numeric run stores the width of one Unicode code point.
  // Eviction forgets credit for future deletions, never charges old documents.
  function speedRangeChange(before, start, removed, inserted, data = null) {
    if (!Number.isInteger(start) || start < 0) return {before, after: [], overlap: 0};
    const end = start + removed;
    const delta = inserted - removed;
    let overlap = 0;
    const after = [];
    function add(left, right, width) {
      if (right <= left) return;
      const last = after.at(-1);
      if (last && last[1] === left && last[2] === width) last[1] = right;
      else after.push([left, right, width]);
    }
    for (const [left, right, width] of before) {
      add(left, Math.min(start, right), width);
      overlap += Math.floor(Math.max(0, Math.min(end, right) - Math.max(start, left)) / width);
    }
    let pos = start;
    if (typeof data === 'number') {
      add(pos, pos + inserted, data);
    } else if (data) {
      for (const ch of data) {
        add(pos, pos + ch.length, ch.length);
        pos += ch.length;
      }
    }
    for (const [left, right, width] of before) add(Math.max(left, end) + delta, right + delta, width);
    if (after.length > SPEED_EDIT_LIMIT) after.splice(0, after.length - SPEED_EDIT_LIMIT);
    return {before, after, overlap, start, removed, inserted};
  }

  function currentSpeedEdits(el) {
    const edits = speedEdits.get(el);
    if (!edits || Date.now() < edits.expires) return edits;
    // The text left in an open field overnight belongs to yesterday's
    // volume. Today's deletions must not debit yesterday's typing again.
    speedEdits.delete(el);
    if (speedSuggestion?.el === el) speedSuggestion = null;
    return null;
  }

  function speedRanges(target) {
    return currentSpeedEdits(target.el)?.ranges || [];
  }

  // Cache only the numeric base of the active text node during a typing run.
  // Recompute on navigation to a different node, history or a selection edit.
  function speedSelectionStart(target) {
    const el = target.el;
    if (target.kind === 'input') return el.selectionStart;
    const selection = getSelectionForNode(el);
    if (!selection?.rangeCount) return null;
    const range = selection.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType === 3 && range.collapsed && speedLast?.el === el && speedBases.has(node)) {
      return speedBases.get(node) + range.startOffset;
    }
    const offset = contentEditableBoundaryOffset(el, node, range.startOffset);
    speedBases = new WeakMap();
    if (node.nodeType === 3 && offset >= 0) speedBases.set(node, offset - range.startOffset);
    return offset < 0 ? null : offset;
  }

  // Coalesce contiguous, single-unit insertions. Keep their two endpoint
  // snapshots so a partial native Undo can reconstruct the intermediate one.
  function appendSpeedEdit(stack, edit) {
    const prev = stack.at(-1);
    if (edit.merge && prev?.merge && prev.series === edit.series &&
        prev.change.start + prev.delta === edit.change.start) {
      prev.delta += edit.delta;
      prev.output += edit.output;
      prev.change.after = edit.change.after;
      prev.change.inserted += edit.delta;
      return;
    }
    stack.push(edit);
    if (stack.length > SPEED_EDIT_LIMIT) stack.shift();
  }

  function rememberSpeedEdit(el, delta, output, suggested, series, merge = false, change = null) {
    let edits = currentSpeedEdits(el);
    if (!edits) {
      const midnight = new Date(Date.now());
      const expires = midnight.setHours(24, 0, 0, 0);
      speedEdits.set(el, edits = {undo: [], redo: [], expires});
    }
    edits.redo.length = 0;
    if (typeof el.selectionStart === 'number') edits.length = el.value.length;
    if (change) edits.ranges = change.after;
    appendSpeedEdit(edits.undo, {delta, output, suggested, series, merge, change});
  }

  function excludeSpeedEdit(target, delta, change = null) {
    if (!canMeasureSpeed(target)) return;
    speedLast = speedSuggestion = null;
    rememberSpeedEdit(target.el, delta, 0, 0, null, false, change);
  }

  function applySpeedHistory(target, delta, undo) {
    const edits = currentSpeedEdits(target.el);
    if (!edits) return;
    if (target.kind === 'input') edits.length = target.el.value.length;
    const from = undo ? edits.undo : edits.redo;
    const to = undo ? edits.redo : edits.undo;
    const sign = undo ? -1 : 1;
    // Find a complete suffix before moving any history. A replacement
    // followed by typing may have a negative or zero combined length delta.
    let remaining = sign * delta;
    let first = from.length, partial = false;
    while (first > 0) {
      const edit = from[--first];
      if (edit.merge && remaining > 0 && remaining < edit.delta) {
        partial = true;
        break;
      }
      remaining -= edit.delta;
      if (!remaining) break;
      if (first === 0) break;
      const earlier = undo ? from[first - 1] : edit;
      const later = undo ? edit : from[first - 1];
      if (earlier.delta * later.delta <= 0 &&
          !(earlier.change?.removed && earlier.change.inserted && later.change?.removed === 0 &&
            later.change.start === earlier.change.start + earlier.change.inserted)) break;
    }
    if (!from.length || (remaining && !partial)) {
      // Unknown browser history. Never charge a raw DOM delta.
      speedEdits.delete(target.el);
      return;
    }
    let output = 0, suggested = 0, activeOutput = 0;
    for (let i = from.length - 1; i >= first; i--) {
      const edit = from[i];
      let part = edit;
      if (partial && i === first) {
        const {before, after, start} = edit.change;
        const split = undo ? edit.delta - remaining : remaining;
        const middle = speedRangeChange(after, start + split, edit.delta - split, 0).after;
        const left = {before, after: middle, start, removed: 0, inserted: split};
        const right = {before: middle, after, start: start + split, removed: 0, inserted: edit.delta - split};
        part = {...edit, delta: remaining, output: remaining, change: undo ? right : left};
        edit.change = undo ? left : right;
        edit.delta -= remaining;
        edit.output -= remaining;
      } else {
        from.pop();
      }
      if (part.change) edits.ranges = undo ? part.change.before : part.change.after;
      appendSpeedEdit(to, part);
      output += sign * part.output;
      if (part.series?.active) activeOutput += sign * part.output;
      suggested += sign * part.suggested;
    }
    if (output || suggested) recordSpeed(target, 0, output, suggested, false, {activeOutput});
  }

  function recordManualEdit(target, start, removed, data) {
    const change = speedRangeChange(speedRanges(target), start, removed, data.length, data);
    const manual = countChars(data);
    recordSpeed(target, manual, manual - change.overlap, 0, true, null, change, data.length - removed);
  }

  function recordSpeed(target, manual, output, suggested = 0, activity = true, history = null,
                       change = null, delta = output) {
    if (!canMeasureSpeed(target)) return;
    // Programmatic corrections report their net gain after moving the caret.
    if (!history && !change && delta) {
      const caret = speedSelectionStart(target);
      const added = Math.max(0, delta);
      change = speedRangeChange(speedRanges(target), caret == null ? null : caret - added,
        added - delta, added, 1);
      if (delta < 0) output = -change.overlap;
    }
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
      rememberSpeedEdit(target.el, delta, output, suggested, series,
        !suggested && change?.removed === 0 && manual === delta && delta > 0 && output === delta, change);
    }
    speedBatch.manual += manual;
    speedBatch.output += output;
    speedBatch.suggested += suggested;
    if (!speedTimer) speedTimer = setTimeout(flushTypingStats, 2800);
  }

  function speedLength(target) {
    return target.kind === 'input' ? target.el.value.length : textLengthOfNode(target.el);
  }

  function recordSuggestionSpeed(target, gain) {
    if (!canMeasureSpeed(target)) return;
    recordSpeed(target, 0, gain, Math.max(0, gain));
    speedSuggestion = {el: target.el, series: speedLast.series, edit: speedEdits.get(target.el).undo.at(-1)};
  }

  function reverseSuggestionSpeed(target, gain) {
    if (!gain || speedSuggestion?.el !== target.el || !canMeasureSpeed(target)) return;
    if (!currentSpeedEdits(target.el)) return;
    const {series, edit} = speedSuggestion;
    speedSuggestion = speedLast = null;
    const suggested = -Math.max(0, gain);
    const change = edit.change && {before: edit.change.after, after: edit.change.before};
    rememberSpeedEdit(target.el, -edit.delta, -edit.output, suggested, series, false, change);
    recordSpeed(target, 0, -edit.output, suggested, false, {activeOutput: series.active ? -edit.output : 0});
  }

  function captureSpeedBefore(event) {
    if (isProgrammaticEdit || composing || event.isComposing || !settings.typingSpeedEnabled) return;
    speedBefore = null;
    const node = getEventTarget(event);
    if (event.isTrusted === false || !isExtensionActiveOnSite(node)) return;
    const target = resolveEditableTarget(node);
    if (!canMeasureSpeed(target)) return;
    const type = event.inputType;
    const bulk = /^(insertFromPaste|insertFromDrop|insertReplacementText)/.test(type) ||
      (type === 'insertText' && !manualChars(event.data));
    const el = target.el;
    const edits = currentSpeedEdits(el);
    if (edits && target.kind === 'input' && edits.length !== el.value.length) {
      // The app replaced the document outside the input stream.
      speedEdits.delete(el);
      speedLast = speedSuggestion = null;
    }
    const history = /^history/.test(type);
    const start = history ? null : speedSelectionStart(target);
    let selected = 0;
    if (!history && target.kind === 'input') selected = el.selectionEnd - start;
    else if (!history) {
      const sel = getSelectionForNode(el);
      if (sel?.rangeCount && !sel.isCollapsed) {
        const r = sel.getRangeAt(0);
        selected = contentEditableBoundaryOffset(el, r.endContainer, r.endOffset) - start;
      }
    }
    speedBefore = {el, selected, type, start};
    if (type?.startsWith('delete') && !selected && target.kind !== 'input') {
      // A native deletion within a text node exposes its range directly.
      // Avoid two full DOM walks on every Backspace in a long document.
      const range = event.getTargetRanges?.()[0];
      if (range?.startContainer?.nodeType === 3 && range.startContainer === range.endContainer) {
        speedBefore.removed = range.endOffset - range.startOffset;
      }
    }
    if (bulk || history || (type?.startsWith('delete') && !selected && !speedBefore.removed)) {
      speedBefore.length = speedLength(target);
    }
    // Firefox/WebDriver may deliver a surrogate pair in two trusted events.
    if (type === 'insertText' && /^[\uDC00-\uDFFF]/u.test(event.data) && start > 0) {
      speedBefore.pair = target.kind === 'input' && /[\uD800-\uDBFF]/u.test(el.value[start - 1]);
    }
  }

  function recordTypingBurstActivity(target, event) {
    const type = event.inputType;
    const before = speedBefore;
    speedBefore = null;
    if (event.isTrusted === false || event.isComposing || composing) return;
    if (!canMeasureSpeed(target)) {
      // An unmeasured append leaves earlier runs intact. Keep only the
      // physical length, without counting or copying the appended text.
      const edits = target && speedEdits.get(target.el);
      if (edits && document.hidden && target.kind === 'input' && !isSensitiveField(target.el) &&
          type === 'insertText' &&
          target.el.selectionStart === edits.length + event.data?.length &&
          target.el.value.length === target.el.selectionStart) edits.length = target.el.selectionStart;
      return;
    }
    const matching = before && before.el === target.el && before.type === type;
    speedSuggestion = null;
    if (type === 'historyUndo' || type === 'historyRedo') {
      speedLast = null;
      if (matching) applySpeedHistory(target, speedLength(target) - before.length, type === 'historyUndo');
      else speedEdits.delete(target.el);
      return;
    }
    const selected = matching ? before.selected : 0;
    const start = matching ? before.start : null;
    if (type === 'insertText' && manualChars(event.data)) {
      if (matching && before.pair) {
        const change = speedRangeChange(speedRanges(target), start - 1, 1, 2, 2);
        recordSpeed(target, 0, 0, 0, false, null, change, 1);
      } else {
        recordManualEdit(target, start, selected, event.data);
      }
    } else if (type === 'insertLineBreak' || type === 'insertParagraph') {
      recordManualEdit(target, start, selected, '\n');
    } else if (matching && type?.startsWith('delete')) {
      const removed = selected || before.removed || Math.max(0, before.length - speedLength(target));
      const pos = start != null && !selected && type.endsWith('Backward') ? start - removed : start;
      recordManualEdit(target, pos, removed, '');
    } else if (matching && before.length != null) {
      const delta = speedLength(target) - before.length;
      const change = speedRangeChange(speedRanges(target), start, selected, delta + selected);
      excludeSpeedEdit(target, delta, change);
    } else if (type !== 'insertFromComposition') {
      speedLast = null;
      speedEdits.delete(target.el);
    }
  }
