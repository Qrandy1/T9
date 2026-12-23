'use strict';
// Measure just the synchronous beforeinput + input path without prediction latency.
const path = require('node:path');
const {createRuntimeHarness, MockEvent, tick} = require('../tests/helpers/mock_env');

async function measure(enabled) {
  const env = createRuntimeHarness(path.resolve(__dirname, '..'), {
    initialStorage: {showSuggestions: false, typingSpeedEnabled: enabled}
  });
  await env.sendBgMessage({type: 'T9_STATS', waitSymSpell: true});
  const el = env.doc.createElement('textarea');
  env.doc.body.appendChild(el);
  el.focus();
  await tick(100);
  const times = [];
  for (let i = 0; i < 3300; i++) {
    const init = {inputType: 'insertText', data: 'а', bubbles: true};
    const before = new MockEvent('beforeinput', init);
    const input = new MockEvent('input', init);
    const start = performance.now();
    el.dispatchEvent(before);
    el.value += 'а';
    el.setSelectionRange(el.value.length, el.value.length);
    el.dispatchEvent(input);
    if (i >= 300) times.push(performance.now() - start);
    if (i % 40 === 39) el.value = '';
  }
  times.sort((a, b) => a - b);
  console.log({enabled, n: times.length, p50Ms: times[1499], p95Ms: times[2849]});
}
measure(false).then(() => measure(true)).then(() => process.exit(0));
