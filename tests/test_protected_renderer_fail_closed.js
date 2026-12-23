'use strict';

// 18.5-A: extension-display failure is not permission to insert a hidden
// suggestion. This exercises the actual renderer protocol via a separate VM
// fixture; page-world isolation itself is covered by real browser tests.
const assert = require('node:assert/strict');
const path = require('node:path');
const {createRuntimeHarness, MockEvent, tick, waitUntil} = require('./helpers/mock_env');
const {setMockPrivateDisplayBlocked, visualText} = require('./helpers/mock_private_display');
const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const PREFIX = 'zzprivacy';
const MARKER = PREFIX + 'canaryexample';

async function scenario(blocked) {
  const {doc, clientChrome, getHost} = createRuntimeHarness(ROOT, {
    initialStorage: {popupLayout: 'horizontal', autoCapitalize: false, popupDelayMs: 0, learningEnabled: false}
  });
  setMockPrivateDisplayBlocked(doc, blocked);
  let requests = 0;
  const send = clientChrome.runtime.sendMessage.bind(clientChrome.runtime);
  clientChrome.runtime.sendMessage = (message, reply) => {
    if (message.type === 'T9_QUERY') {
      requests += 1;
      if (typeof reply === 'function') reply({ok: true, suggestions: [MARKER], autocorrect: null});
      return Promise.resolve({ok: true, suggestions: [MARKER], autocorrect: null});
    }
    return send(message, reply);
  };
  const field = doc.createElement('textarea');
  doc.body.appendChild(field);
  field.focus();
  await tick(50);
  field.value = PREFIX;
  field.setSelectionRange(PREFIX.length, PREFIX.length);
  field.dispatchEvent(new MockEvent('input', {bubbles:true, cancelable:true}));
  const ready = await waitUntil(() => requests > 0 && !!getHost()?.shadowRoot?.querySelector('.t9-private-display'), 800);
  assert(ready, 'query must actually supply the synthetic candidate and mount the protected display');
  const root = getHost().shadowRoot;
  const frame = root.querySelector('.t9-private-display');
  const popup = root.querySelector('.t9-popup');
  if (!blocked) {
    assert(await waitUntil(() => visualText(popup).includes(MARKER), 800), 'working display must render the candidate via renderer');
    // Host navigation to its own origin invalidates the extension display.
    frame.setAttribute('src', 'https://other.invalid/replaced-frame');
    frame.dispatchEvent(new MockEvent('load', {isTrusted:true}));
  }
  assert(!root.textContent.includes(MARKER), 'host DOM never receives a plaintext candidate');
  assert(!visualText(popup).includes(MARKER), 'candidate is not visibly painted after display failure');
  const key = new MockEvent('keydown', {key:'Tab', bubbles:true,cancelable:true,isTrusted:true});
  field.dispatchEvent(key);
  assert.equal(key.defaultPrevented, false, 'Tab falls through when the protected display is unavailable');
  assert.equal(field.value, PREFIX, 'failed display must never accept hidden/old candidate');
  console.log(`✓ ${blocked ? 'blocked' : 'navigated'} extension display fails closed (native key and field preserved)`);
}

async function digitScenario(layout, expectAccepted, expand = false) {
  const {doc, clientChrome, getHost, win} = createRuntimeHarness(ROOT, {
    initialStorage:{popupLayout:layout, ghostDisplay:'auto', digitSelectionMode:'alt_digits',
      autoCapitalize:false, popupDelayMs:0, learningEnabled:false, insertSpaceAfterAccept:true}
  });
  const alternative = PREFIX + 'secondexample';
  const send = clientChrome.runtime.sendMessage.bind(clientChrome.runtime);
  clientChrome.runtime.sendMessage = (message, reply) => {
    if (message.type === 'T9_QUERY') {
      const response = {ok:true, suggestions:[MARKER, alternative], autocorrect:null};
      if (typeof reply === 'function') reply(response);
      return Promise.resolve(response);
    }
    return send(message, reply);
  };
  // The simplified VM has no CSS layout engine. Explicitly model the real
  // Ghost selector `.t9-item:not(.is-active) {display:none}` when computing
  // visibility; the expanded list must leave both rows visible.
  const computed = win.getComputedStyle.bind(win);
  win.getComputedStyle = node => {
    const css = computed(node);
    const popup = node.closest?.('.t9-popup');
    if (layout === 'ghost' && popup?.getAttribute('data-layout') === 'ghost' && String(node.className || '').split(/\s+/).includes('t9-item') && !node.classList.contains('is-active')) {
      return {...css, display:'none'};
    }
    return css;
  };
  const field = doc.createElement('textarea');doc.body.appendChild(field);field.focus();await tick(50);
  field.value = PREFIX;field.setSelectionRange(PREFIX.length,PREFIX.length);
  field.dispatchEvent(new MockEvent('input',{bubbles:true,cancelable:true,isTrusted:true,inputType:'insertText'}));
  assert(await waitUntil(() => {
    const el = getHost()?.shadowRoot?.querySelector('.t9-popup');
    return el && visualText(el).includes('canaryexample');
  },800),'active protected suggestion must actually be painted');
  const popup = getHost().shadowRoot.querySelector('.t9-popup');
  const second = popup.querySelectorAll('.t9-item')[1];
  assert(second,'second suggestion must exist in the internal list');
  if (expand) {
    assert(!visualText(second).includes('secondexample'),'alternate must start hidden');
    field.dispatchEvent(new MockEvent('keydown',{key:'Alt',code:'AltLeft',altKey:true,bubbles:true,cancelable:true,isTrusted:true}));
    assert(await waitUntil(() => visualText(second).includes('secondexample'),800),'trusted Alt reveals protected list');
  }
  assert.equal(visualText(second).includes('secondexample'),expectAccepted,'second suggestion paint visibility');
  const key = new MockEvent('keydown',{key:'2',code:'Digit2',altKey:true,bubbles:true,cancelable:true,isTrusted:true});
  field.dispatchEvent(key);
  assert.equal(key.defaultPrevented,expectAccepted,'only a painted digit suggestion can intercept the native key');
  assert.equal(field.value,expectAccepted ? alternative + ' ' : PREFIX,'hidden unpainted suggestion must not be inserted');
  console.log(`✓ ${layout} ${expectAccepted?'visible digit accepts':'unpainted digit fails closed'}`);
}

(async () => { await scenario(true); await scenario(false); await digitScenario('horizontal',true); await digitScenario('ghost',false); await digitScenario('ghost',true,true); })().catch(error => { console.error(error); process.exitCode = 1; });
