'use strict';

// Real-browser user-input matrix for synthetic native editors. No production hooks,
// no extension mock, and no account/network pages. Direct fixture setup only seeds
// initial text/markup; all tested edits use browser keyboard/clipboard interfaces.
const assert = require('node:assert/strict');

const editors = [
  {name:'input', locator:'#input'},
  {name:'textarea', locator:'#textarea', multiline:true},
  {name:'contenteditable', locator:'#rich', rich:true, multiline:true},
  {name:'shadow-input', locator:'#shadow-input'},
  {name:'iframe-textarea', locator:'#frame-editor', iframe:true, multiline:true}
];
const ghostSelector = '#ru-t9-extension-host .is-open[data-ghost-mode] .is-active .t9-word';
const pause = (page, ms=220) => page.waitForTimeout(ms);
const normalize = text => String(text).replace(/\u00a0/g, ' ');

async function state(field) {
  return field.evaluate(el => {
    const norm = text => String(text).replace(/\u00a0/g,' ');
    const focused = el.getRootNode().activeElement === el;
    if ('selectionStart' in el) return {text:el.value,rawText:el.value,selection:[el.selectionStart,el.selectionEnd],focused};
    const sel = el.ownerDocument.getSelection();
    const offset = (node, n) => {
      if (!node || !el.contains(node)) return null;
      const r = el.ownerDocument.createRange(); r.selectNodeContents(el); r.setEnd(node,n);
      return norm(r.toString()).length;
    };
    return {text:norm(el.innerText),rawText:el.innerText,rawHTML:el.innerHTML, selection:sel.rangeCount ? [offset(sel.anchorNode,sel.anchorOffset),offset(sel.focusNode,sel.focusOffset)].sort((a,b)=>a-b) : [null,null], focused, collapsed:sel.isCollapsed};
  });
}
async function select(field, start, end=start) {
  await field.evaluate((el,[start,end]) => {
    el.focus();
    if ('setSelectionRange' in el) {el.setSelectionRange(start,end); return;}
    const doc=el.ownerDocument, w=doc.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    const points={}; let n, pos=0;
    while ((n=w.nextNode())) {
      for (const [k,v] of [['start',start],['end',end]]) if (!points[k] && v>=pos && v<=pos+n.length) points[k]=[n,v-pos];
      pos+=n.length;
    }
    if (pos===0 && start===0 && end===0) points.start=points.end=[el,0];
    if (!points.start || !points.end) throw new Error('fixture selection outside bounds');
    const sel=doc.getSelection(), range=doc.createRange(); range.setStart(...points.start); range.setEnd(...points.end); sel.removeAllRanges();sel.addRange(range);
  },[start,end]);
}
async function verify(field, text, start=text.length, end=start, focused=true) {
  const actual = await state(field);
  assert.equal(actual.text, text, 'exact text (no loss/duplication)');
  assert.deepEqual(actual.selection,[start,end],'exact UTF-16 selection offsets');
  assert.equal(actual.focused,focused,'editor focus');
  if ('collapsed' in actual) assert.equal(actual.collapsed,start===end,'collapsed selection');
  return actual;
}
async function ghost(scope, timeout=10000) {
  const hint = scope.locator(ghostSelector);
  await hint.waitFor({state:'visible', timeout});
  const word = normalize(await hint.textContent());
  assert(word,'visible extension suggestion must be nonempty');
  return word;
}
function makeSkip(reason) {const error=new Error(reason);error.auditSkip=true;throw error;}

const scenarios = [
  {id:'activation', expected:'visible Ghost suggestion beginning прогр; unchanged prefix, correct cursor', run:async({field,kb,scope})=>{
    await kb.insertText('прогр');const hint=await ghost(scope);assert.match(hint,/^прогр.+/);return {hint,...await verify(field,'прогр')};
  }},
  {id:'normal-mixed', expected:'alpha beta привет world at end, exact text', run:async({field,kb,page})=>{
    await kb.type('alpha beta ',{delay:55}); await kb.insertText('привет'); await kb.press('Space'); await kb.type('world',{delay:55});await pause(page);return verify(field,'alpha beta привет world');
  }},
  {id:'rapid-keypress', expected:'qzx123qzx321 retained after consecutive keypresses, exact caret', run:async({field,kb,page})=>{
    await kb.type('qzx123qzx321',{delay:0});await pause(page);return verify(field,'qzx123qzx321');
  }},
  {id:'rapid-stale', expected:'full typed prefix прогресс is retained, or a fresh compatible candidate accepted; old incompatible candidate cannot overwrite it', run:async({field,kb,scope,page})=>{
    await kb.insertText('прогр');const oldHint=await ghost(scope);await kb.insertText('есс');
    const beforeTab=await state(field);assert.equal(beforeTab.text,'прогресс','the full prefix must exist before Tab');
    // Snapshot without waiting for a fresh query. Sequential browser input may
    // legitimately produce a new candidate before Tab (especially WebDriver).
    const currentHint=await scope.evaluate(()=>{
      const hint=document.querySelector('#ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode] .is-active .t9-word');
      if(!hint||!hint.getBoundingClientRect().width)return null;
      return hint.textContent.trim();
    });
    await kb.press('Tab');await pause(page);const result=await state(field);
    if(result.text==='прогресс')return {oldHint,currentHint,beforeTab,classification:'typed prefix preserved',...result};
    const freshCompatible=result.text.toLocaleLowerCase('ru').startsWith('прогресс')&&result.text.endsWith(' ');
    assert(freshCompatible,JSON.stringify({message:'stale or incompatible candidate replaced full prefix',oldHint,currentHint,beforeTab,result}));
    assert.equal(result.focused,true,'accepting a compatible candidate must preserve focus');
    assert.deepEqual(result.selection,[result.text.length,result.text.length],'caret at end of accepted candidate');
    const confirmed=currentHint!==null&&result.text===normalize(currentHint)+' ';
    return {oldHint,currentHint,beforeTab,classification:confirmed?'compatible visible candidate accepted':'compatible candidate accepted; freshness not independently proven',...result};
  }},
  {id:'autocorrect-backspace', expected:'првиет → привет[space] → првиет[space], exact caret and no lost prefix (tryUndoLastAutocorrect preserves triggerChar)', run:async({field,kb,page,scope})=>{
    await kb.insertText('alpha првиет'); await ghost(scope);await kb.press('Space');await pause(page,420);const corrected=await verify(field,'alpha привет ');await kb.press('Backspace');await pause(page);const restored=await verify(field,'alpha првиет ');return {corrected,restored};
  }},
  {id:'ghost-accept-history', expected:'visible candidate accepted once, prior text preserved, Ctrl+Z and redo exact; allow proven native Firefox rich-token Undo selection', run:async({field,kb,scope,page,editor})=>{
    await kb.insertText('alpha прогр');const hint=await ghost(scope);assert.match(hint,/^прогр.+/);await pause(page,1200);await kb.press('Tab');await pause(page);const expected='alpha '+hint+' ';const accepted=await verify(field,expected);await kb.press('Control+z');await pause(page);
    // Firefox's native execCommand insertion history restores the selected
    // token, rather than a collapsed caret. Verified separately with no T9:
    // results/firefox-bidi-native-controls.json, Contenteditable native control.
    let undone=await state(field),undoSelectionKind='collapsed-original-caret';
    const firefoxRich=editor.rich&&await scope.evaluate(()=>/Firefox\//.test(navigator.userAgent));
    if(firefoxRich&&undone.selection[0]===6&&undone.selection[1]===11){
      assert.equal(undone.text,'alpha прогр');assert.equal(undone.focused,true);assert.equal(undone.collapsed,false);
      undoSelectionKind='native-restored-token-selection';
    }else undone=await verify(field,'alpha прогр');
    await kb.press('Control+Shift+z');await pause(page);const redone=await verify(field,expected);
    return {hint,accepted,undone,undoSelectionKind,...(undoSelectionKind==='native-restored-token-selection'?{baseline:'results/firefox-bidi-native-controls.json'}:{}),redone};
  }},
  {id:'replace-selection', expected:'alpha MIDDLE omega → alpha новый omega, selected fragment only, caret after новый', run:async({field,kb,page})=>{
    await kb.insertText('alpha MIDDLE omega');await select(field,6,12);await verify(field,'alpha MIDDLE omega',6,12);await kb.insertText('новый');await pause(page);return verify(field,'alpha новый omega',11);
  }},
  {id:'middle-insert', expected:'first last → first middle last, no tail loss, cursor after middle space', run:async({field,kb,page})=>{
    await kb.insertText('first last');await select(field,6);await kb.type('middle ',{delay:12});await pause(page);return verify(field,'first middle last',13);
  }},
  {id:'line-break', applicable:e=>e.multiline, expected:'alpha newline beta, cursor end and no newline loss', run:async({field,kb,page,editor})=>{
    await kb.type('alpha',{delay:30});await kb.press('Enter');await kb.type('beta',{delay:30});await pause(page);
    // Range.toString excludes browser-generated block separations. Verify
    // exact visual line break and collapsed cursor at the final text node.
    if(editor.rich){const actual=await state(field);assert.equal(actual.text,'alpha\nbeta');assert.equal(actual.focused,true);assert.equal(actual.collapsed,true);await kb.type('x');assert.equal((await state(field)).text,'alpha\nbetax');return actual;}
    return verify(field,'alpha\nbeta');
  }},
  {id:'focus-switch-stale', expected:'first prefix прогр retained; second field begins independently with beta', run:async({field,kb,scope,peer,page})=>{
    await kb.insertText('прогр');await ghost(scope);await peer.focus();await kb.type('beta',{delay:10});await pause(page);const first=await state(field),second=await state(peer);assert.equal(first.text,'прогр');assert.equal(first.focused,false);assert.equal(second.text,'beta');assert.equal(second.focused,true);return {first,second};
  }},
  {id:'native-paste', expected:'alpha [MIDDLE] omega → alpha RU/EN Ж🙂 omega; trusted paste and exact caret', run:async({field,kb,scope,page})=>{
    const payload='RU/EN Ж🙂';
    // Paste is reported only when a browser-generated (trusted) paste event is observed.
    // This writes a synthetic test string only into the isolated browser profile clipboard.
    try {await page.context().grantPermissions(['clipboard-write'],{origin:new URL(page.url()).origin});} catch (_) {}
    try{
      await kb.insertText('alpha MIDDLE omega');await select(field,6,12);
      await field.evaluate(el=>{el.__auditPaste=[];el.addEventListener('paste',e=>el.__auditPaste.push({trusted:e.isTrusted,data:e.clipboardData?.getData('text/plain')}));});
      try{await scope.evaluate(text=>navigator.clipboard.writeText(text),payload);}catch(error){makeSkip('native clipboard-write unavailable: '+error.message);}
      await kb.press('Control+v');await pause(page,420);
      const events=await field.evaluate(el=>el.__auditPaste);if(!events.some(e=>e.trusted))makeSkip('platform produced no trusted paste event');
      assert.deepEqual(events,[{trusted:true,data:payload}]);return {events,...await verify(field,'alpha '+payload+' omega',6+payload.length)};
    } finally {await page.context().clearPermissions().catch(()=>{});}
  }},
  {id:'ime-cdp', expected:'real Chromium composition events: прогр + есс → прогресс, no stale mutation', run:async({field,kb,scope,page,editor})=>{
    let cdp;try{cdp=await page.context().newCDPSession(page);}catch(error){makeSkip('native CDP IME interface unavailable: '+error.message);}
    try{
      await kb.insertText('прогр');await ghost(scope);
      await field.evaluate(el=>{el.__imeEvents=[];for(const name of ['compositionstart','compositionupdate','compositionend'])el.addEventListener(name,e=>el.__imeEvents.push([name,e.isTrusted]));});
      await cdp.send('Input.imeSetComposition',{text:'есс',selectionStart:3,selectionEnd:3});await pause(page,120);
      const composing=await state(field);assert.equal(composing.text,'прогресс');
      await cdp.send('Input.insertText',{text:'есс'});await pause(page);const events=await field.evaluate(el=>el.__imeEvents);
      assert(events.some(([name,trusted])=>name==='compositionstart'&&trusted),'missing trusted compositionstart');
      assert(events.some(([name,trusted])=>name==='compositionend'&&trusted),'missing trusted compositionend');
      return {events,...await verify(field,'прогресс')};
    } finally {await cdp.detach().catch(()=>{});}
  }},
  {id:'composition-guard-synthetic', expected:'explicit synthetic compositionstart + Tab is not canceled by extension and text untouched; not real IME', run:async({field,kb,scope})=>{
    await kb.insertText('прогр');await ghost(scope);
    const uncanceled=await field.evaluate(el=>{const event=new CompositionEvent('compositionstart',{bubbles:true,composed:true});el.dispatchEvent(event);const result=el.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,composed:true,cancelable:true,isComposing:true}));el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true}));return result;});
    assert.equal(uncanceled,true,'composition Tab must remain native');return {synthetic:true,uncanceled,...await verify(field,'прогр')};
  }},
  {id:'controlled-formatter-space', applicable:e=>e.name==='input', expected:'native field formatter observes replacement and uppercases it once; one trigger Space only', run:async({field,kb,page,scope})=>{
    await field.evaluate(el=>{el.__formatEvents=[];el.addEventListener('input',e=>{el.__formatEvents.push({value:el.value,type:e.inputType,trusted:e.isTrusted});if(el.value==='привет '){el.value='ПРИВЕТ ';el.setSelectionRange(el.value.length,el.value.length);}});});
    await kb.insertText('првиет');await ghost(scope);await kb.press('Space');await pause(page,420);
    const events=await field.evaluate(el=>el.__formatEvents);assert(events.some(e=>e.value==='привет '),'formatter never observed actual autocorrection');
    const actual=await state(field);assert.equal(actual.text,'ПРИВЕТ ','formatter must not cause a duplicate trigger Space');assert.deepEqual(actual.selection,[7,7]);return {events,...actual};
  }},
  {id:'nested-formatting', applicable:e=>e.rich, expected:'only middle text edited; strong/em/link and nested HTML retained', run:async({field,kb,page})=>{
    await field.evaluate(el=>{el.innerHTML='<strong data-keep="1">alpha</strong> <span data-target="true">MIDDLE</span> <em>omega</em> <a href="/native.html">link</a>';});
    const structural=()=>field.evaluate(el=>({strong:el.querySelector('strong')?.outerHTML,em:el.querySelector('em')?.outerHTML,link:el.querySelector('a')?.outerHTML}));
    const before=await structural();await select(field,6,12);await kb.insertText('новый');await pause(page);const after=await structural();assert.deepEqual(after,before,'untouched formatting/links must survive');return {before,after,...await verify(field,'alpha новый omega link',11)};
  }}
];

async function runNativeMatrix({context,baseUrl,onRow}) {
  const rows=[];
  const append=row=>{rows.push(row);if(onRow)onRow(row);};
  const editorRegex=process.env.T9_NATIVE_EDITOR_REGEX?new RegExp(process.env.T9_NATIVE_EDITOR_REGEX):null;
  const caseRegex=process.env.T9_NATIVE_CASE_REGEX?new RegExp(process.env.T9_NATIVE_CASE_REGEX):null;
  const selectedEditors=editors.filter(e=>(!process.env.T9_NATIVE_EDITOR||e.name===process.env.T9_NATIVE_EDITOR)&&(!editorRegex||editorRegex.test(e.name)));
  const selectedScenarios=scenarios.filter(s=>(!process.env.T9_NATIVE_CASE||s.id===process.env.T9_NATIVE_CASE)&&(!caseRegex||caseRegex.test(s.id)));
  if(!selectedEditors.length||!selectedScenarios.length) throw new Error('T9_NATIVE_EDITOR/T9_NATIVE_CASE exact or regex filter selected no rows');
  for(const editor of selectedEditors) for(const scenario of selectedScenarios) {
    const row={case:editor.name+'/'+scenario.id,editor:editor.name,scenario:scenario.id,expected:scenario.expected};
    if(scenario.applicable&&!scenario.applicable(editor)){append({...row,outcome:'SKIP',actual:'not applicable to this editor'});continue;}
    const page=await context.newPage();let field;const errors=[];
    page.on('pageerror',error=>errors.push(String(error)));
    try{
      await page.goto(baseUrl+'/native.html',{waitUntil:'domcontentloaded'});
      const scope=editor.iframe?page.frameLocator('#iframe'):page;
      // A frame locator lacks evaluate(); obtain its Frame for clipboard calls.
      const frame=editor.iframe?await (await page.locator('#iframe').elementHandle()).contentFrame():page;
      field=scope.locator(editor.locator);await field.waitFor({state:'visible'});await field.click();
      // T9 host is lazily mounted when a suggestion is rendered. Native-only
      // scenarios validate user safety in the installed-extension profile;
      // activation/action scenarios independently require visible T9 UI.
      const warmup=Number(process.env.T9_NATIVE_WARMUP_MS??1200);
      if(!Number.isFinite(warmup)||warmup<0)throw new Error('invalid T9_NATIVE_WARMUP_MS');
      await pause(page,warmup);
      const peer=scope.locator(editor.iframe?'#frame-peer':'#peer');
      const actual=await scenario.run({scope:frame,field,peer,page,kb:page.keyboard,editor});
      assert.deepEqual(errors,[],'uncaught fixture/page errors');append({...row,outcome:'PASS',actual});
    }catch(error){
      let observed,events;try{observed=field?await state(field):null;events=field?await field.evaluate(el=>({paste:el.__auditPaste,format:el.__formatEvents,ime:el.__imeEvents})):null;}catch(_){}
      append({...row,outcome:error.auditSkip?'SKIP':'FAIL',actual:{message:error.message,observed,events,assertActual:error.actual,assertExpected:error.expected,pageErrors:errors}});
    }finally{await page.close();}
  }
  return rows;
}
module.exports=runNativeMatrix;
