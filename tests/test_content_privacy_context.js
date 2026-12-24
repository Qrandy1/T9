'use strict';

// A2 contract: exercise the generated content bundle against synthetic DOM and
// capture the actual editor->background query payload. No personal data or accounts.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { MockDocument, MockElement, MockText, MockHTMLInputElement, MockHTMLTextAreaElement, MockEvent } = require('./helpers/mock_env');
const {installMockPrivateDisplay, visualText} = require('./helpers/mock_private_display');
const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const bundle = fs.readFileSync(path.join(ROOT, 'content.js'), 'utf8');
const plain = x => JSON.parse(JSON.stringify(x));
function mount(initial = {}, subframe = false, deferSettings = false, respond = null) {
  const doc = new MockDocument(), payloads = [], logs = [], onChanged = [], watched = [];
  let releaseSettings = null;
  const storage = { enabled: true, showSuggestions: true, popupDelayMs: 0, sessionVocabulary: true, debug: true, ...initial };
  const win = {
    location: { protocol: 'https:', hostname: 'child.example', href: 'https://child.example/' },
    innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0, addEventListener() {}, removeEventListener() {},
    getSelection: () => doc.getSelection(), matchMedia: () => ({ matches: false }),
    getComputedStyle: el => ({ fontFamily: 'sans-serif', fontSize: '14px', ...el.style,
      ...(el.className === 'css-hidden' ? { display: 'none' } : {}),
      ...(el.className === 'invisible' ? { visibility: 'hidden' } : {}) })
  };
  win.self = win;
  win.top = subframe ? { location: { href: 'https://top.example/' } } : win;
  doc.defaultView = win;
  class MutationObserver {
    constructor(fn) { this.fn = fn; this.targets = []; watched.push(this); }
    observe(el, opts) { this.targets.push({ el, opts }); }
    disconnect() { this.targets = []; }
  }
  const chrome = {
    runtime: { lastError: null, getURL: f => 'moz-extension://synthetic/' + f,
      sendMessage(msg, cb) {
        if (msg.type === 'T9_DISCLOSURE_STATE') return cb({ok:true,active:true,page:true,token:'synthetic'});
        payloads.push(plain(msg));
        if (msg.type === 'T9_GET_SITE_POLICY') cb({ ok: true, allowed: true, topAllowed: true, frameAllowed: true });
        else if (!respond?.(msg, cb)) cb({ ok: true, suggestions: [] });
      } },
    storage: { local: { get(defaults, cb) {
      const finish = () => cb({ ...defaults, ...storage });
      if (deferSettings) releaseSettings = finish; else finish();
    }, set(patch, cb) { Object.assign(storage, patch); cb?.(); } },
      onChanged: { addListener(fn) { onChanged.push(fn); } } }
  };
  const sandbox = vm.createContext({ console: { info: (...args) => logs.push(args), error: (...args) => logs.push(args), warn: (...args) => logs.push(args) },
    document: doc, window: win, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 }, Element: MockElement, HTMLElement: MockElement,
    HTMLInputElement: MockHTMLInputElement, HTMLTextAreaElement: MockHTMLTextAreaElement,
    Event: MockEvent, KeyboardEvent: MockEvent, InputEvent: MockEvent, MouseEvent: MockEvent,
    MutationObserver, chrome, performance, URL, setTimeout, clearTimeout, requestAnimationFrame: fn => { fn(); return 1; }, cancelAnimationFrame() {} });
  if (respond) installMockPrivateDisplay(sandbox);
  const closure = bundle.lastIndexOf('})();');
  assert(closure >= 0, 'content bundle closure');
  const instrumented = bundle.slice(0, closure) + `\n  globalThis.__A2_TEST = {resolveEditableTarget, getRelevantSessionWords, collectTopicWords, recordSessionTopicWord,
    isEligibleInputEl, applyAutocorrectNow, isPrivateContextBranch, isContextSelectionAllowed, collectBackwardSegments, getTokenBeforeCursor,
    walkVisibleContextText, debugLog, updateForTarget, checkSpaNavigation, get scope(){return contextScopeEl;}};\n` + bundle.slice(closure);
  for (const f of ['languages.js', 'settings.js', 'emoji.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  vm.runInContext(instrumented, sandbox);
  const api = sandbox.__A2_TEST;
  function patch(values) {
    const changes = {};
    for (const [k,v] of Object.entries(values)) { changes[k] = { oldValue: storage[k], newValue: v }; storage[k] = v; }
    for (const cb of onChanged) cb(changes, 'local');
  }
  function text(parent, raw, attrs = {}) {
    const el = doc.createElement('span');
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.appendChild(doc.createTextNode(raw)); parent.appendChild(el); return el;
  }
  function field(raw, parent = doc.body) {
    const el = doc.createElement('textarea'); el.value = raw; el.setSelectionRange(raw.length, raw.length); parent.appendChild(el); el.focus(); return el;
  }
  return { doc, win, api, payloads, logs, patch, text, field, watched, releaseSettings:()=>releaseSettings?.() };
}
function words(s, target) { return plain(s.api.getRelevantSessionWords(target, 'synthetic', 'prefix')).map(r => r.word.toLowerCase()); }
function type(s, el, value) { el.value = value; el.setSelectionRange(value.length, value.length); el.dispatchEvent(new MockEvent('input',{bubbles:true,inputType:'insertText',data:value.slice(-1)})); }

const s = mount();
const visible = s.text(s.doc.body, 'syntheticvisible syntheticvisible');
const hiddenCss = s.text(s.doc.body, 'synthetichiddencss synthetichiddencss', { class:'css-hidden' });
const hiddenVisibility = s.text(s.doc.body, 'synthetichiddenvisibility synthetichiddenvisibility', { class:'invisible' });
const hiddenAttr = s.text(s.doc.body, 'synthetichiddenattr synthetichiddenattr', { hidden:'' });
const hiddenAria = s.text(s.doc.body, 'synthetichiddenaria synthetichiddenaria', { 'aria-hidden':'true' });
const parent = s.doc.createElement('div'); parent.style.opacity = '0'; s.doc.body.appendChild(parent);
s.text(parent, 'syntheticancestor syntheticancestor');
const ignored = s.doc.createElement('div'); ignored.setAttribute('data-t9-ignore','true'); s.doc.body.appendChild(ignored);
s.text(ignored,'syntheticprivateignored syntheticprivateignored');
s.text(s.doc.body,'syntheticprivatehint syntheticprivatehint', {'aria-label':'Verification code'});
const el = s.field('synthetic'); const target = s.api.resolveEditableTarget(el); assert(target);
assert.deepEqual(words(s,target),['syntheticvisible']);
// CSSOM-style visibility change is not necessarily a mutation observer event.
visible.className = 'css-hidden'; assert.deepEqual(words(s,target),[]);
visible.className = ''; assert.deepEqual(words(s,target),['syntheticvisible']);
type(s,el,'synthetic');
const q = s.payloads.filter(m=>m.type==='T9_QUERY').at(-1); assert(q,'normal editor must still query');
assert(q.sessionWords.some(r=>r.word.toLowerCase()==='syntheticvisible'));
assert(!JSON.stringify(q).match(/synthetic(?:hidden|ancestor|private)/i),'private/hidden body context must not enter payload');
console.log('✓ visible body context, display/visibility/hidden/aria/ancestor/private exclusions and fresh query payload');

s.api.recordSessionTopicWord('synthetictopicold',target);
assert(s.api.collectTopicWords(target).includes('synthetictopicold'));
const second = s.field('syntheticfieldnext'); const secondTarget = s.api.resolveEditableTarget(second);
assert(!s.api.collectTopicWords(secondTarget).includes('synthetictopicold'),'previous field topic must not cross focus');
second.value = 'synthetictopicone xx'; second.setSelectionRange(second.value.length,second.value.length);
assert(s.api.collectTopicWords(secondTarget).includes('synthetictopicone'));
second.value = 'synthetictopictwo xx'; second.setSelectionRange(second.value.length,second.value.length);
const changed = s.api.collectTopicWords(secondTarget); assert(changed.includes('synthetictopictwo') && !changed.includes('synthetictopicone'),'same-length plain-input cache refresh');
s.api.recordSessionTopicWord('synthetictopicnext',secondTarget);
s.win.location.href = 'https://child.example/new-route'; s.api.checkSpaNavigation();
assert(!s.api.collectTopicWords(secondTarget).includes('synthetictopicnext'),'SPA route must reset topic scope');
s.patch({sessionVocabulary:false}); assert.deepEqual(words(s,secondTarget),[]);
s.patch({sessionVocabulary:true}); assert.deepEqual(words(s,secondTarget),['syntheticvisible']);
s.patch({enabled:false}); assert.deepEqual(words(s,secondTarget),[]); s.patch({enabled:true});
s.patch({siteFilterMode:'whitelist', allowedSites:['other.example']}); assert.deepEqual(words(s,secondTarget),[]);
s.patch({allowedSites:['child.example']}); assert.deepEqual(words(s,secondTarget),['syntheticvisible']);
console.log('✓ session settings, field switch, SPA, off and whitelist boundaries');

for (const attrs of [{type:'password'},{autocomplete:'one-time-code'},{inputmode:'numeric'}, {'aria-label':'Verification code'}, {placeholder:'Enter recovery code'}, {'data-sensitive':'true'},{name:'verificationCode'}]) {
  const p = s.doc.createElement('input'); p.setAttribute('type','text'); Object.entries(attrs).forEach(([k,v])=>p.setAttribute(k,v));
  p.value='syntheticprivatevalue'; s.doc.body.appendChild(p); p.focus();
  assert(!s.api.resolveEditableTarget(p),JSON.stringify(attrs));
  const n=s.payloads.filter(m=>m.type==='T9_QUERY'||m.type==='T9_AUTOCORRECT').length;
  type(s,p,'syntheticprivatevalue'); assert.equal(s.payloads.filter(m=>m.type==='T9_QUERY'||m.type==='T9_AUTOCORRECT').length,n);
  s.doc.body.removeChild(p);
}
const dynamic = s.doc.createElement('input'); dynamic.setAttribute('type','text'); s.doc.body.appendChild(dynamic); dynamic.focus();
type(s,dynamic,'syntheticdynamic'); assert(s.api.resolveEditableTarget(dynamic));
const before = s.payloads.filter(m=>m.type==='T9_QUERY').length;
dynamic.setAttribute('type','password');
for(const ob of s.watched) if(ob.targets.some(t=>t.el===dynamic)) ob.fn();
type(s,dynamic,'syntheticprivatevalue'); assert.equal(s.payloads.filter(m=>m.type==='T9_QUERY').length,before);
console.log('✓ nonstandard password/OTP/financial hints, dynamic type change and no private query');

const ce = s.doc.createElement('div'); ce.setAttribute('contenteditable','true'); s.doc.body.appendChild(ce);
const left = s.doc.createTextNode('synthetictopicbefore '); ce.appendChild(left);
const protectedSpan = s.text(ce, 'syntheticprivateembedded syntheticprivateembedded', {'aria-hidden':'true'});
const after = s.doc.createTextNode(' syntheticvisiblecurrent synthetic'); ce.appendChild(after); ce.focus();
s.doc.getSelection().collapse(after,after.data.length);
const ceTarget = s.api.resolveEditableTarget(ce); assert(ceTarget);
const topic = plain(s.api.collectTopicWords(ceTarget)); assert(topic.includes('syntheticvisiblecurrent')); assert(!topic.join(' ').match(/syntheticprivate/));
const token = s.api.getTokenBeforeCursor(ceTarget); assert(token&&token.prefix==='synthetic'); assert(!JSON.stringify(plain(token.leftContext)).match(/syntheticprivate|synthetictopicbefore/));
const range = s.doc.createRange(); range.setStart(left,0); range.setEnd(after,after.data.length); s.doc.getSelection().addRange(range);
assert(!s.api.isContextSelectionAllowed(ce),'selection spanning protected CE branch must be rejected');
s.doc.getSelection().collapse(protectedSpan.childNodes[0],3); assert(!s.api.resolveEditableTarget(ce),'caret inside protected CE branch must be rejected');
const longCE = s.doc.createElement('div'); longCE.setAttribute('contenteditable','true'); s.doc.body.appendChild(longCE);
const longNode=s.doc.createTextNode('a'.repeat(250)); longCE.appendChild(longNode); longCE.focus();
s.doc.getSelection().collapse(longNode,10); assert(!s.api.getTokenBeforeCursor(s.api.resolveEditableTarget(longCE)),'truncated forward token must not be editable');
s.doc.getSelection().collapse(longNode,250); assert(!s.api.getTokenBeforeCursor(s.api.resolveEditableTarget(longCE)),'truncated backward token must not be editable');
console.log('✓ CE hidden descendants excluded from topic and adjacent token range; unsafe selection/truncated token denied');

const budgets = mount();
for(let i=0;i<30;i++) budgets.text(budgets.doc.body,'x'.repeat(1600));
let chars=0; budgets.api.walkVisibleContextText(budgets.doc.body,12000,400,1500,false,()=>false,txt=>{chars+=txt.length;});
assert.equal(chars,12000);
const many=mount(); for(let i=0;i<1000;i++) many.text(many.doc.body,'x');
let visited=0; many.api.walkVisibleContextText(many.doc.body,12000,400,1500,false,()=>false,()=>{visited++;});
assert.equal(visited,199); // body + 199 spans/texts + one unvisited text budget boundary
console.log('✓ strict character and node budgets');

const frame = mount({siteFilterMode:'whitelist', allowedSites:['child.example']},true);
frame.text(frame.doc.body,'syntheticvisible syntheticvisible'); const frameField=frame.field('synthetic');
assert.deepEqual(words(frame,{kind:'input',el:frameField}),[],'top host must also be allowed');
frame.patch({allowedSites:['child.example','top.example']}); assert.deepEqual(words(frame,{kind:'input',el:frameField}),['syntheticvisible']);
console.log('✓ iframe context respects both origin policies');

// Storage is asynchronous in a real newly focused frame. Placeholder default
// settings must not authorize its first input. An allowed live focus is
// refreshed after the actual settings become available.
const delayedBlocked = mount({siteFilterMode:'whitelist', allowedSites:['other.example']},false,true);
const blockedField=delayedBlocked.field(''); type(delayedBlocked,blockedField,'syntheticprivatefirst');
assert(!delayedBlocked.payloads.some(r=>r.type==='T9_QUERY'));
delayedBlocked.releaseSettings(); assert(!delayedBlocked.payloads.some(r=>r.type==='T9_QUERY'));
const delayedAllowed = mount({},false,true); const allowedField=delayedAllowed.field('');
type(delayedAllowed,allowedField,'synthetic');assert(!delayedAllowed.payloads.some(r=>r.type==='T9_QUERY'));
delayedAllowed.releaseSettings();assert(delayedAllowed.payloads.some(r=>r.type==='T9_QUERY'&&r.prefix==='synthetic'));
allowedField.setAttribute('name', 'api_token');
notifyMutation(delayedAllowed, allowedField, 'name');
assert.equal(delayedAllowed.api.scope, null);
console.log('✓ asynchronous first-input policy is fail-closed and allowed focus refreshes');

s.api.debugLog('Synthetic event', 'syntheticprivatecanary'); assert(!JSON.stringify(s.logs).includes('syntheticprivatecanary'));
console.log('✓ debug event sink contains no supplied user text');

// Exercise the event path with learning ON. The Enter control must actually
// commit, otherwise the absence of a commit on protected inputs proves little.
const key = (el, key) => el.dispatchEvent(new MockEvent('keydown', {key, bubbles:true, cancelable:true}));
const blocked = [
  {name:'api_token'}, {id:'APIToken'}, {name:'form[apiKey]'}, {name:'ssn'}, {id:'customerSSN'},
  {name:'recovery_code'}, {id:'profile_recovery_code'}, {name:'oauth.accessToken'},
  {name:'client_secret'}, {'aria-label':'Password'}, {'aria-label':'Код восстановления'},
  {'aria-placeholder':'Введите ПАРОЛЬ'}, {placeholder:'пароль'}, {title:'Social security number'},
  {'data-testid':'profile-backup-code-input'}, {autocomplete:'street-address'}, {autocomplete:'tel'},
  {autocomplete:'section-cart billing HOME TEL-NATIONAL'}, {autocomplete:'shipping address-line2'},
  {autocomplete:'postal-code'}, {inputmode:'email'}, {inputmode:'tel'}, {type:'tel'},
  {type:'password'}, {autocomplete:'one-time-code'}, {'data-private':' TRUE '}
];
const allowed = [
  {name:'code'}, {name:'api'}, {name:'token'}, {name:'key'}, {name:'recovery'}, {name:'message'},
  {id:'address'}, {id:'classNotes'}, {name:'email_body'}, {autocomplete:'off'}, {type:'search'},
  {autocomplete:'section-tel on'}, {inputmode:'search'}, {'aria-label':'Search code snippets'},
  {placeholder:'Текст сообщения'}, {title:'API documentation'}, {name:'shipping_notes'}
];
const matrix = mount({learningEnabled:true, popupLayout:'ghost', bigramSuggestions:true});
for (const attrs of [...allowed, ...blocked]) {
  const ok = allowed.includes(attrs), label = JSON.stringify(attrs);
  const el = matrix.doc.createElement('input');
  for (const [k,v] of Object.entries({type:'text', ...attrs})) el.setAttribute(k,v);
  matrix.doc.body.appendChild(el);
  const start = matrix.payloads.length;
  el.focus();
  assert.equal(matrix.api.isEligibleInputEl(el),ok,label);
  assert.equal(Boolean(matrix.api.resolveEditableTarget(el)),ok,label);
  type(matrix,el,'syntheticmarker');
  key(el,'Enter');
  if (!ok) {
    key(el,' '); key(el,'Tab');
    type(matrix,el,'syntheticmarker ');
    const stale = {kind:'input',el};
    assert.equal(matrix.api.getTokenBeforeCursor(stale),null,label);
    assert.deepEqual(plain(matrix.api.collectTopicWords(stale)),[],label);
    assert.deepEqual(words(matrix,stale),[],label);
  }
  const sent = matrix.payloads.slice(start);
  assert.equal(sent.some(m=>m.type==='T9_QUERY' && m.prefix==='syntheticmarker'),ok,label);
  assert.equal(sent.some(m=>m.type==='T9_COMMIT_WORD' && m.word==='syntheticmarker'),ok,label);
  if (!ok) assert.deepEqual(sent,[],label);
  matrix.doc.body.removeChild(el);
}
console.log('✓ A2 direct query and learning matrix',blocked.length,'blocked /',allowed.length,'allowed');

const nested = mount({learningEnabled:true});
nested.text(nested.doc.body,'syntheticprivatepage syntheticprivatepage',{id:'billing_ssn'});
nested.text(nested.doc.body,'syntheticpublicpage syntheticpublicpage',{id:'token'});
const rich = nested.doc.createElement('div');
for (const [k,v] of Object.entries({contenteditable:'true',role:'textbox',spellcheck:'false','aria-label':'Сообщение / Message / メッセージ'})) rich.setAttribute(k,v);
nested.doc.body.appendChild(rich);
const island = nested.text(rich,'syntheticprivateinner syntheticprivateinner ',{contenteditable:'true',name:'api_token'});
const normal = nested.text(rich,'Привет hello synthetic');
rich.focus();
const editRich = node => {
  nested.doc.getSelection().collapse(node,node.data.length);
  rich.dispatchEvent(new MockEvent('input',{bubbles:true,inputType:'insertText',data:'c'}));
};
editRich(normal.childNodes[0]);
const publicQuery = nested.payloads.find(m=>m.type==='T9_QUERY');
assert(publicQuery && publicQuery.sessionWords.some(x=>x.word==='syntheticpublicpage'));
assert.equal(publicQuery.prevWord,'hello');
assert(!JSON.stringify(publicQuery).includes('syntheticprivate'));
// An inherited CE state must not turn a rejected native input into the root.
const native = nested.doc.createElement('input');
native.setAttribute('type','tel');
native.isContentEditable = true;
rich.appendChild(native);
assert.equal(nested.api.resolveEditableTarget(native),null);
const richStart = nested.payloads.length;
editRich(island.childNodes[0]);
key(rich,'Enter');
assert(!nested.api.resolveEditableTarget(rich));
assert.deepEqual(nested.payloads.slice(richStart),[]);
console.log('✓ Multilingual rich editor, sensitive nested caret, page/session words and adjacent context');

function notifyMutation(env, target, attributeName) {
  const watcher = env.watched.find(ob=>ob.targets.some(({el,opts})=>
    (el===target || (opts.subtree && el.contains(target))) &&
    (attributeName ? opts.attributeFilter?.includes(attributeName) : opts.childList)));
  assert(watcher,'missing observer for '+attributeName);
  watcher.fn([{target,attributeName}]);
}

async function transitions() {
  let hold = false, late;
  const env = mount({learningEnabled:true, popupLayout:'ghost', ghostDisplay:'inline', uiStyleVersion:2},false,false,(msg,cb)=>{
    if (msg.type !== 'T9_QUERY') return false;
    const finish = ()=>cb({ok:true,suggestions:['syntheticcompletion']});
    if (hold) late = finish; else finish();
    return true;
  });
  const label = env.text(env.doc.body,'Message',{id:'caption'});
  const parent = env.doc.createElement('div');
  env.doc.body.appendChild(parent);
  const field = env.field('',parent);
  const popup = ()=>env.doc.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-popup');
  const open = ()=>Boolean(popup()?.classList.contains('is-open'));
  const show = async()=>{
    type(env,field,'synthetic');
    await new Promise(resolve=>setTimeout(resolve,30));
    assert(open() && visualText(popup()).includes('completion'),'Ghost positive control');
  };
  await show();
  parent.setAttribute('name','api_token');
  notifyMutation(env,parent,'name');
  assert(!open() && !visualText(popup()).includes('completion'));
  assert.equal(env.api.scope,null);
  key(field,'Tab');
  assert.equal(field.value,'synthetic');
  parent.setAttribute('name','compose');
  await show();
  field.setAttribute('aria-labelledby','caption');
  notifyMutation(env,field,'aria-labelledby');
  label.textContent='Пароль';
  notifyMutation(env,label);
  assert(!open() && !env.api.resolveEditableTarget(field));
  label.textContent='Message';
  hold=true;
  type(env,field,'synthetic');
  assert(late);
  field.setAttribute('autocomplete','tel');
  notifyMutation(env,field,'autocomplete');
  field.setAttribute('autocomplete','off');
  late();
  assert(!open(),'stale reply after sensitive → normal must be dropped');
  hold=false;
  await show();
  field.addEventListener('input',e=>{
    if (e.inputType==='insertReplacementText') parent.setAttribute('aria-label','Password');
  });
  const start = env.payloads.length;
  key(field,'Tab');
  assert(field.value.startsWith('syntheticcompletion'),'replacement actually consumed');
  assert(!env.api.resolveEditableTarget(field));
  assert(!env.payloads.slice(start).some(m=>m.type==='T9_RECORD_SELECTION'||m.type==='T9_NEXT_WORD'));
  parent.setAttribute('aria-label','Message');
  type(env,field,'synthetic');
  const t = env.api.resolveEditableTarget(field);
  const before = env.payloads.length;
  assert(env.api.applyAutocorrectNow(t,env.api.getTokenBeforeCursor(t),'syntheticfixed',' ',false,'typo'));
  assert.equal(field.value,'syntheticfixed ');
  assert(!env.payloads.slice(before).some(m=>['T9_COMMIT_WORD','T9_LOG_AUTOCORRECT','T9_NEXT_WORD'].includes(m.type)));
  parent.setAttribute('aria-label','Message');
  const root = env.doc.createElement('div');
  root.setAttribute('contenteditable','true');
  env.doc.body.appendChild(root);
  const previous = env.text(root,'syntheticprevious ');
  const current = env.text(root,'synthetic');
  root.focus();
  env.doc.getSelection().collapse(current.childNodes[0],9);
  hold = true;
  late = null;
  root.dispatchEvent(new MockEvent('input',{bubbles:true,inputType:'insertText',data:'c'}));
  assert(late);
  previous.setAttribute('id','api_token');
  notifyMutation(env,previous,'id');
  assert(env.api.resolveEditableTarget(root),'safe sibling stays editable');
  assert.equal(env.api.scope,null);
  late();
  assert(!open(),'a newly sensitive CE sibling invalidates old context');
  console.log('✓ Ghost clear, ancestor and ARIA changes, stale reply and synchronous opt-out during replacement');
}
transitions().catch(e=>{console.error(e);process.exitCode=1;});
