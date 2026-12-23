'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { createRuntimeHarness, MockEvent, waitUntil, tick, visualText } = require('./helpers/mock_env');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const MARKER = 'zzprivacycanaryexample';
const PREFIX = 'zzprivacy';
const TAIL = MARKER.slice(PREFIX.length);
const HOST_ID = 'ru-t9-extension-host';

// Deliberately do not use visualText here: the mock renderer projection is a
// trusted test inspector, not a page DOM accessor. This assertion traverses the
// raw host tree including all readable shadow roots, attributes and text nodes.
// Real origin isolation is covered separately by tests/e2e/content_privacy.js.
function pageReadable(root, seen = new Set()) {
  if (!root || seen.has(root)) return '';
  seen.add(root);
  const own = [root.nodeValue, root.value, root.title, root.className,
    ...Object.values(root._attrs || {}), ...Object.values(root.dataset || {})].filter(x=>typeof x==='string');
  return own.concat(Array.from(root.childNodes || [],child=>pageReadable(child,seen)),
    root.shadowRoot ? pageReadable(root.shadowRoot,seen) : '').join('\n');
}
function assertNoMarker(doc, label) {
  const data = pageReadable(doc).toLowerCase();
  assert(!data.includes(MARKER) && !data.includes(TAIL), `${label}: unaccepted completion in page-readable DOM`);
}

async function run() {
  const env = createRuntimeHarness(ROOT,{initialStorage:{
    enabled:true,uiStyleVersion:2,popupLayout:'horizontal',showSuggestions:true,popupDelayMs:0,
    learningEnabled:false,typingSpeedEnabled:false,autoCapitalize:false,insertSpaceAfterAccept:true,
    sessionVocabulary:false,userDict:{[MARKER]:{word:MARKER,count:100,addedAt:Date.now(),source:'manual'}}
  }});
  const {doc,clientChrome} = env;
  await env.sendBgMessage({type:'T9_STATS',waitSymSpell:true});
  const canary = await env.sendBgMessage({type:'T9_QUERY',prefix:PREFIX,limit:5,waitSymSpell:true});
  assert(canary.ok && canary.suggestions.includes(MARKER),'Canary must originate from the actual dictionary/model');
  const fake=doc.createElement('div');fake.id=HOST_ID;
  const fakeRoot=fake.attachShadow({mode:'open'});fakeRoot.textContent='page-owned sentinel';doc.body.appendChild(fake);
  const editor=doc.createElement('textarea');doc.body.appendChild(editor);
  const leave=doc.createElement('button');doc.body.appendChild(leave);
  function popup() {
    const hosts=doc.documentElement.querySelectorAll('#'+HOST_ID);
    // Do not depend on getElementById choosing the correct node when the host
    // page intentionally creates a duplicate ID.
    return hosts.map(h=>h.shadowRoot?.querySelector('.t9-popup')).find(p=>p?.classList.contains('is-open')) || null;
  }
  function input(text) {
    editor.value=text;editor.setSelectionRange(text.length,text.length);
    editor.dispatchEvent(new MockEvent('input',{bubbles:true,inputType:'insertText',data:text.slice(-1)}));
  }
  const key=(value,trusted=true)=>editor.dispatchEvent(new MockEvent('keydown',{key:value,bubbles:true,cancelable:true,isTrusted:trusted}));
  async function show() {
    editor.focus();await tick(30);input(PREFIX);
    await waitUntil(()=>Boolean(popup()),2500);
    assert(popup(),'Personal suggestion must be visible, not globally suppressed');
    const visual=visualText(popup());
    assert(visual.includes(MARKER)||visual.includes(TAIL),`Trusted renderer did not paint the canary: ${visual}`);
    assertNoMarker(doc,'focused');
    assert.equal(fakeRoot.textContent,'page-owned sentinel','Extension must not reuse/overwrite page-created host');
    assert.equal(editor.value,PREFIX,'Unaccepted suggestion must not alter field');
  }
  await show();
  key('Tab',false);
  assert.equal(editor.value,PREFIX,'Page-generated key must not accept private candidate');
  const item=popup()?.querySelector('.t9-item');
  item?.dispatchEvent(new MockEvent('click',{bubbles:true,cancelable:true,isTrusted:false}));
  assert.equal(editor.value,PREFIX,'Page-generated click must not accept private candidate');
  leave.focus();await tick(100);
  assertNoMarker(doc,'blur');
  assert(!popup(),'Blur closes the suggestion');
  await clientChrome.storage.local.set({popupLayout:'ghost',ghostDisplay:'inline'});
  await show();
  key('Tab');assert.equal(editor.value,MARKER+' ','Trusted keyboard must accept displayed personal word');
  key('Backspace');assert.equal(editor.value,PREFIX,'Undo restores typed prefix');
  leave.focus();await tick(100);assertNoMarker(doc,'after explicit accept/undo and blur');
  await clientChrome.storage.local.set({enabled:false});await tick(50);
  editor.focus();input(PREFIX);await tick(100);assert(!popup());assertNoMarker(doc,'disabled');
  console.log('PASS content privacy: actual model canary, isolated renderer projection, fake host, untrusted/native accept, undo, blur, disabled');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
