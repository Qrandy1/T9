#!/usr/bin/env node
'use strict';
// A separate real Chromium private-window hostile-page acceptance suite.
// No production instrumentation, no mock incognito, no page access to the
// trusted extension renderer inspector. All data/pages are synthetic.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const {installHostProbe,serverFixture,MARKER,PREFIX,TAIL,HOST_ID}=require('./content_privacy');
const {selectOwnedRendererTarget}=require('./incognito_renderer_target');
const {resolvePrivateParts}=require('./private_display');
const {startStaticServer}=require('./run_e2e');
const {buildFixtures}=require('./build_fixtures');
const {readModel}=require('./editor_models');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const dir=path.resolve(__dirname,'../../dist/chrome');
const labelLog=(name,detail='')=>console.log('[PASS] A3 private',name,detail);

async function waitFor(fn,label,timeout=7000){
  const deadline=Date.now()+timeout;
  do{const result=await fn();if(result)return result;await pause(60);}while(Date.now()<deadline);
  throw Error('Timed out: '+label);
}
async function launch(profile){
  const context=await chromium.launchPersistentContext(profile,{headless:false,
    args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir,'--no-first-run','--no-default-browser-check']});
  try{
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:20000});
    const extId=new URL(worker.url()).host;
    await waitFor(()=>worker.evaluate(async()=>{
      if(typeof ensureReady!=='function')return false;
      const idx=await ensureReady();
      if(idx?.symSpellPromise&&!idx.symSpellReady)await idx.symSpellPromise;
      return !!(idx?.totalWords>100000);
    }).catch(()=>false),'real dictionaries ready',30000);
    await require('./consent_fixture').consent(context,worker);
    return {context,worker,extId};
  }catch(e){await context.close();throw e;}
}
async function allowPrivate(session){
  const page=await session.context.newPage();
  await page.goto('chrome://extensions/?id='+session.extId,{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(500);
  const granted=await page.evaluate(()=>{
    function findDeep(root,selector){
      const direct=root.querySelector(selector);if(direct)return direct;
      for(const node of root.querySelectorAll('*'))if(node.shadowRoot){const hit=findDeep(node.shadowRoot,selector);if(hit)return hit;}
      return null;
    }
    const toggle=findDeep(document,'#allow-incognito');
    if(!toggle)return false;
    const inner=toggle.shadowRoot?.querySelector('cr-toggle');
    if(!inner?.checked)(inner||toggle).click();
    return !!(inner?inner.checked:true);
  });
  assert.equal(granted,true,'real Allow in incognito toggle');
  await page.waitForTimeout(400);
}

function rpc(browserCDP){
  let seq=0;
  return (sessionId,method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq;
    let timer;
    function cleanup(){clearTimeout(timer);browserCDP.off('Target.receivedMessageFromTarget',listener);}
    function listener(event){
      if(event.sessionId!==sessionId)return;
      const msg=JSON.parse(event.message);
      if(msg.id!==id)return;
      cleanup();
      if(msg.error)reject(Error(method+': '+msg.error.message));else resolve(msg.result);
    }
    browserCDP.on('Target.receivedMessageFromTarget',listener);
    timer=setTimeout(()=>{cleanup();reject(Error(method+' CDP response timeout'));},10000);
    browserCDP.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})})
      .catch(e=>{cleanup();reject(e);});
  });
}
async function attachRealPrivate(session,server){
  const bootstrap=server.originA+'/?a3-bootstrap=1';
  const normal=await session.context.newPage();
  await normal.goto(server.originA+'/?a3-normal-control=1');
  const normalUrl=normal.url();
  const created=await session.worker.evaluate(url=>chrome.windows.create({url,incognito:true}),bootstrap);
  assert.equal(created.incognito,true);assert.equal(created.tabs?.[0]?.incognito,true);
  const tabId=created.tabs[0].id;
  const tab=await session.worker.evaluate(id=>chrome.tabs.get(id),tabId);
  assert.equal(tab.incognito,true);assert.equal(tab.windowId,created.id);
  const bcdp=await session.context.browser().newBrowserCDPSession();
  const target=await waitFor(async()=>{
    const {targetInfos}=await bcdp.send('Target.getTargets');
    const priv=targetInfos.filter(t=>t.type==='page'&&t.url===bootstrap);
    const ordinary=targetInfos.filter(t=>t.type==='page'&&t.url===normalUrl);
    if(priv.length!==1||ordinary.length!==1)return null;
    assert.ok(priv[0].browserContextId);
    assert.notEqual(priv[0].browserContextId,ordinary[0].browserContextId,'private and ordinary browser contexts must differ');
    return priv[0];
  },'unique private page target');
  const attached=await bcdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});
  const sendTo=rpc(bcdp);
  const send=(method,params)=>sendTo(attached.sessionId,method,params);
  const evaluate=async(expression)=>{
    const res=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(res.exceptionDetails)throw Error('page realm evaluation failed: '+res.exceptionDetails.text);
    return res.result?.value;
  };
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+installHostProbe.toString()+')('+JSON.stringify({marker:MARKER,tail:TAIL,hostId:HOST_ID})+')'});
  const navigate=async url=>{
    // Browser canonicalizes bare HTTP origins to "/" in location.href.
    const expected=new URL(url).href;
    await send('Page.navigate',{url:expected});
    await waitFor(()=>evaluate('location.href==='+JSON.stringify(expected)+' && Boolean(window.__t9PrivacyProbe && document.querySelector("#editor"))').catch(()=>false),'page-world probe and synthetic editor at exact navigation').catch(async error=>{
      console.error('[A3 navigation diagnostic]',{expected,state:await evaluate('({url:location.href,hasProbe:!!window.__t9PrivacyProbe,hasEditor:!!document.querySelector("#editor")})').catch(()=>null)});
      throw error;
    });
    await send('Page.bringToFront');
    await pause(250);
  };
  const key=async(key,code=key,windowsVirtualKeyCode=0,text)=>{
    const down={type:'keyDown',key,code,windowsVirtualKeyCode};
    if(text!==undefined)down.text=text;
    await send('Input.dispatchKeyEvent',down);
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode});
  };
  const insert=text=>send('Input.insertText',{text});
  const focus=async selector=>{
    await evaluate('document.querySelector('+JSON.stringify(selector)+').focus()');
    await waitFor(()=>evaluate('document.activeElement===document.querySelector('+JSON.stringify(selector)+')'),'native field focus');
    await pause(100);
  };
  const value=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').value');
  const typePrefix=async(selector,text)=>{
    await focus(selector);await insert(text);await pause(1000);
    assert.equal(await value(selector),text);
  };
  const parentState=()=>evaluate(`(()=>{
    const hosts=Array.from(document.querySelectorAll('#ru-t9-extension-host')).filter(h=>h.shadowRoot?.querySelector('.t9-popup'));
    if(hosts.length!==1)return {hostCount:hosts.length};
    const root=hosts[0].shadowRoot,p=root.querySelector('.t9-popup'),f=root.querySelector('.t9-private-display');
    const el=p.querySelector('.t9-item.is-active .t9-word, .t9-item.is-active .t9-autocorrect-word, .t9-item.is-active .t9-replace-word');
    const parts=node=>!node?[]:node.nodeType===1&&node.hasAttribute('data-t9-private-slot')?
      [{slot:node.getAttribute('data-t9-private-slot'),hiddenPrefix:node.classList.contains('t9-prefix')}]:
      node.nodeType===3?[{text:node.nodeValue||''}]:Array.from(node.childNodes||[]).flatMap(parts);
    return {hostCount:1,open:p.classList.contains('is-open'),ready:p.getAttribute('data-t9-privacy-ready')==='true',
      revision:p.getAttribute('data-t9-privacy-revision'),layout:p.dataset.layout,
      mode:p.dataset.ghostMode,framePresent:!!f,frameVisible:!!(f&&getComputedStyle(f).visibility==='visible'&&
        getComputedStyle(f).display!=='none'&&Number(getComputedStyle(f).opacity)>0&&f.getBoundingClientRect().width>0),
      popupVisible:Number(getComputedStyle(p).opacity)>0,parts:parts(el)};
  })()`);
  const renderer=async()=>{
    const expectedURL='chrome-extension://'+session.extId+'/privacy-display.html';
    const {frameTree}=await send('Page.getFrameTree');
    // Strict extension-owned target identity, plus proof of direct ancestry.
    const expression=`(()=>location.href!==${JSON.stringify(expectedURL)}?null:(()=>{
      const v=document.getElementById('t9-private-view'),a=document.getElementById('t9-private-announcement');
      if(!v||!a)return null;
      const labels={},visibleSlots=[];
      for(const el of v.querySelectorAll('.t9-private-text[data-t9-private-slot]')){
        const slot=el.getAttribute('data-t9-private-slot'),r=el.getBoundingClientRect(),s=getComputedStyle(el);
        labels[slot]=el.textContent||'';
        if(r.width>0&&r.height>0&&s.display!=='none'&&s.visibility==='visible'&&Number(s.opacity)>0)visibleSlots.push(slot);
      }
      return {labels:{...labels,__announcement:a.textContent||''},visibleSlots,
        revision:v.getAttribute('data-t9-privacy-revision'),bodyText:v.textContent||'',announcement:a.textContent||''};
    })())()`;
    const local=(frameTree.childFrames||[]).map(x=>x.frame).filter(f=>f.url===expectedURL);
    if(local.length===1)try{
      const {executionContextId}=await send('Page.createIsolatedWorld',{frameId:local[0].id,worldName:'T9 private A3 inspector'});
      const r=await send('Runtime.evaluate',{expression,contextId:executionContextId,returnByValue:true});
      if(!r.exceptionDetails&&r.result.value)return r.result.value;
    }catch(_){}
    const {targetInfos}=await bcdp.send('Target.getTargets');
    const owned=selectOwnedRendererTarget(targetInfos,{expectedURL,browserContextId:target.browserContextId,parentFrameId:frameTree.frame.id});
    if(!owned)return null;
    const child=await bcdp.send('Target.attachToTarget',{targetId:owned.targetId,flatten:false});
    try{
      const r=await sendTo(child.sessionId,'Runtime.evaluate',{expression,returnByValue:true});
      if(r.exceptionDetails)throw Error('private renderer evaluation failed');
      return r.result.value||null;
    }finally{await bcdp.send('Target.detachFromTarget',{sessionId:child.sessionId}).catch(()=>{});}
  };
  const waitRenderer=async(expected,name)=>{
    const result=await waitFor(async()=>{
      const p=await parentState();
      if(!p.open||!p.ready||!p.frameVisible||!p.popupVisible||!p.revision)return null;
      const r=await renderer();
      if(!r||r.revision!==p.revision||!p.parts.some(part=>r.visibleSlots.includes(part.slot)))return null;
      const q=await parentState();
      if(!q.open||!q.ready||!q.frameVisible||!q.popupVisible||q.revision!==p.revision||
         JSON.stringify(q.parts)!==JSON.stringify(p.parts))return null;
      const word=resolvePrivateParts(p.parts,r.labels);
      if(!word||!expected(word))return null;
      return {word,revision:r.revision,slots:r.visibleSlots.length,layout:q.layout,mode:q.mode,forged:r.bodyText.includes('attacker-forged-ui')||r.announcement.includes('attacker-forged-ui')};
    },name);
    assert.equal(result.forged,false);
    return result;
  };
  const clean=async name=>{
    const report=await evaluate('window.__t9PrivacyProbe.snapshot()');
    assert(report.snapshots>0,'host page probe never executed');
    assert.deepEqual(report.hits,[],name+' unaccepted marker readable in page realm');
    labelLog(name,'no marker');
  };
  const resetProbe=()=>evaluate('window.__t9PrivacyProbe.reset()');
  const cleared=async name=>{
    await pause(150);
    const state=await parentState();
    assert.equal(!!state.frameVisible,false,name+' retained visible protected frame');
    if(state.framePresent){
      const r=await renderer();assert(r,name+' could not inspect owned hidden renderer');
      assert.equal(r.bodyText,'',name+' retained hidden renderer labels');
      assert.equal(r.announcement,'',name+' retained hidden announcement');
    }
    labelLog(name,'private renderer empty');
  };
  const clickActive=async()=>{
    const point=await evaluate(`(()=>{const root=Array.from(document.querySelectorAll('#ru-t9-extension-host')).find(h=>h.shadowRoot?.querySelector('.t9-popup.is-open'))?.shadowRoot;
      const el=root?.querySelector('.t9-popup.is-open .t9-item.is-active');
      const r=el?.getBoundingClientRect();return r&&r.width>0&&r.height>0?{x:r.x+r.width/2,y:r.y+r.height/2}:null})()`);
    assert(point,'native row click target unavailable');
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  };
  const refreshPersonal=async()=>{
    await focus('#editor');await key('End','End',35);await key('Backspace','Backspace',8);
    await insert(PREFIX.slice(-1));assert.equal(await value('#editor'),PREFIX);
  };
  return {tabId,windowId:created.id,bcdp,send,evaluate,navigate,key,insert,focus,value,typePrefix,waitRenderer,clean,resetProbe,cleared,clickActive,refreshPersonal,
    async close(){await bcdp.send('Target.detachFromTarget',{sessionId:attached.sessionId}).catch(()=>{});await bcdp.detach().catch(()=>{});
      await session.worker.evaluate(id=>chrome.windows.remove(id),created.id);await normal.close();}
  };
}

const privateQueryCount=(session,tabId)=>session.worker.evaluate(id=>self.__a3PrivateQueries.filter(m=>m.tabId===id&&m.incognito).length,tabId);
async function scenario(p,session,url,layout,label){
  const beforeQueries=await privateQueryCount(session,p.tabId);
  await session.worker.evaluate(v=>chrome.storage.local.set({popupLayout:v,ghostDisplay:'inline'}),layout);
  await p.navigate(url);
  await p.typePrefix('#editor',PREFIX);
  const initial=await p.waitRenderer(w=>w===MARKER,label+' visible personal canary');
  assert.equal(initial.layout,layout);
  if(layout==='ghost')assert.equal(initial.mode,'inline');
  labelLog(label+' visible extension-owned personal marker',initial.slots+' slots');
  const boundary=await p.evaluate('window.__t9PrivacyProbe.inaccessibleRenderer()');
  assert(boundary.seen>0&&boundary.readable===0,label+' renderer accessible to page');
  assert(await p.evaluate('window.__t9PrivacyProbe.forgeRendererChannel()'),label+' forged channel unavailable');
  await pause(100);
  await p.waitRenderer(w=>w===MARKER,label+' after forged channel');
  await p.clean(label+' focused + forged channel');
  await p.send('Emulation.setDeviceMetricsOverride',{width:980,height:700,deviceScaleFactor:1,mobile:false});
  await p.evaluate("document.querySelector('section').scrollTop=15");
  await pause(150);
  await p.clean(label+' resize/scroll');
  const find=await p.evaluate('window.__t9PrivacyProbe.findProbe()');
  assert(!find.readableSelection);assert.notEqual(find.found,true);
  labelLog(label+' page find/selection oracle',JSON.stringify(find));
  await p.clean(label+' after find');
  await p.focus('#blur');await p.clean(label+' after blur');
  await p.resetProbe();await p.clean(label+' stale scan');
  await p.cleared(label+' blur');

  assert(await p.evaluate('window.__t9PrivacyProbe.fakePristine()'),label+' fake host changed');
  await p.evaluate("document.querySelector('section').scrollTop=0");
  await p.refreshPersonal();
  await p.waitRenderer(w=>w===MARKER,label+' before native Tab');
  // Untrusted synthetic key must never accept even with current paint.
  await p.evaluate("document.querySelector('#editor').dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',code:'Tab',bubbles:true,composed:true,cancelable:true}))");
  assert.equal(await p.value('#editor'),PREFIX);
  await p.clean(label+' synthetic key refused');
  await p.key('Tab','Tab',9);
  assert.equal(await p.value('#editor'),MARKER+' ',label+' native Tab failed');
  await p.key('Backspace','Backspace',8);assert.equal(await p.value('#editor'),PREFIX);
  await p.focus('#blur');await p.resetProbe();await p.clean(label+' native acceptance/undo stale scan');
  await p.cleared(label+' native undo/blur');
  labelLog(label+' native Tab + Backspace');
  if(layout==='horizontal'){
    await p.refreshPersonal();await p.waitRenderer(w=>w===MARKER,label+' before native click');
    assert(await p.evaluate(`(()=>{const host=Array.from(document.querySelectorAll('#ru-t9-extension-host')).find(h=>h.shadowRoot?.querySelector('.t9-popup.is-open'));const row=host?.shadowRoot?.querySelector('.t9-item.is-active');if(!row)return false;row.dataset.index='99999';row.click();return true})()`));
    assert.equal(await p.value('#editor'),PREFIX);
    await p.clean(label+' forged index and synthetic click refused');
    await p.clickActive();assert.equal(await p.value('#editor'),MARKER+' ');
    await p.key('Backspace','Backspace',8);assert.equal(await p.value('#editor'),PREFIX);
    await p.focus('#blur');await p.resetProbe();await p.clean(label+' native click undo stale scan');
    await p.cleared(label+' pointer undo/blur');
    labelLog(label+' native click + Backspace');
  }
  await p.typePrefix('#next','прогр');
  const ordinary=await p.waitRenderer(w=>/^прогр.+/.test(w),label+' ordinary visible candidate');
  await p.key('Tab','Tab',9);assert.equal(await p.value('#next'),ordinary.word+' ');
  await p.key('Backspace','Backspace',8);assert.equal(await p.value('#next'),'прогр');
  await p.focus('#blur');await p.clean(label+' ordinary acceptance/undo');
  assert(await privateQueryCount(session,p.tabId)>beforeQueries,label+' no new real private sender queries');
}
async function controls(p,session,server){
  await p.navigate(server.originA+'/?positive-control=1');
  const positive=await p.evaluate(`(()=>{const el=document.createElement('span');el.textContent=${JSON.stringify(MARKER)};document.body.appendChild(el);const result=window.__t9PrivacyProbe.snapshot();el.remove();return result})()`);
  assert(positive.hits.length>0&&positive.snapshots>0,'host probe positive control did not detect deliberately exposed marker');
  labelLog('host probe positive control','intentional synthetic leak was detected');
  await p.navigate(server.originA+'/?sensitive-fields=1');
  await p.typePrefix('#otp',PREFIX);await p.clean('private OTP');
  await p.cleared('private OTP');await p.key('Tab','Tab',9);assert.equal(await p.value('#otp'),PREFIX);
  await p.typePrefix('#next',PREFIX);await p.waitRenderer(w=>w===MARKER,'private before dynamic password');
  await p.evaluate("const el=document.querySelector('#next');el.type='password';el.autocomplete='current-password'");
  await p.clean('private dynamic password');await p.cleared('private dynamic password');
  await p.key('Tab','Tab',9);assert.equal(await p.value('#next'),PREFIX);
  await session.worker.evaluate(()=>chrome.storage.local.set({disabledSites:['localhost']}));
  await p.navigate(server.originB+'/?disabled=1');await p.typePrefix('#editor',PREFIX);
  await p.key('Tab','Tab',9);assert.equal(await p.value('#editor'),PREFIX);
  await p.clean('private disabled origin');await p.cleared('private disabled origin');
  await session.worker.evaluate(()=>chrome.storage.local.set({disabledSites:[]}));
}
async function editorPrivacy(p,session,baseUrl){
  await session.worker.evaluate(()=>chrome.storage.local.set({popupLayout:'ghost',ghostDisplay:'inline'}));
  for(const kind of ['contenteditable','react','quill','prosemirror','slate','shadow-textarea']){
    const beforeQueries=await privateQueryCount(session,p.tabId);
    const shadow=kind==='shadow-textarea';
    await p.navigate(baseUrl+'/'+(shadow?'textarea':kind)+'.html');
    if(shadow)await p.evaluate(`(()=>{
      const el=document.getElementById('editor'),host=document.createElement('div');
      document.body.appendChild(host);host.id='a3-shadow-editor-host';
      host.attachShadow({mode:'open'}).appendChild(el);
      el.focus();
    })()`);
    const focusEditor=async()=>{
      if(shadow){
        await p.evaluate("document.getElementById('a3-shadow-editor-host').shadowRoot.querySelector('#editor').focus()");
      }else if(kind==='prosemirror'){
        await p.evaluate("window.__pmView.focus()");
      }else await p.focus('#editor');
      await pause(150);
    };
    const read=async()=>{
      if(shadow)return p.evaluate(`(()=>{const h=document.getElementById('a3-shadow-editor-host'),e=h.shadowRoot.querySelector('#editor');return {dom:e.value,model:e.value,submitted:e.value,focused:document.activeElement===h&&h.shadowRoot.activeElement===e,selection:[e.selectionStart,e.selectionEnd]}})()`);
      if(kind==='contenteditable')return p.evaluate(`(()=>{const e=document.getElementById('editor'),s=getSelection();const r=s?.rangeCount?s.getRangeAt(0):null;let start=null,end=null;
        if(r&&e.contains(r.startContainer)&&e.contains(r.endContainer)){const pos=(n,o)=>{const a=document.createRange();a.selectNodeContents(e);a.setEnd(n,o);return a.toString().length};start=pos(r.startContainer,r.startOffset);end=pos(r.endContainer,r.endOffset);}
        const text=e.textContent.replace(/\u00a0/g,' ');return {dom:text,model:text,submitted:text,focused:document.activeElement===e,selection:[start,end]}})()`);
      return p.evaluate('('+readModel.toString()+')('+JSON.stringify(kind)+')');
    };
    const verify=async(expected,focus=true)=>{
      await pause(200);const state=await read();
      assert.deepEqual([state.dom,state.model,state.submitted],[expected,expected,expected],kind+' DOM/model/serialized consistency');
      if(focus){
        assert.equal(state.focused,true,kind+' lost focus');
        assert.deepEqual(state.selection,[expected.length,expected.length],kind+' caret changed');
      }
    };
    await focusEditor();await p.insert(PREFIX);
    await verify(PREFIX);
    await p.waitRenderer(w=>w===MARKER,kind+' actual private personal Ghost');
    labelLog(kind+' private personal Ghost visible');
    await p.clean(kind+' host probe before Escape');
    await p.key('Escape','Escape',27);await verify(PREFIX);
    await p.cleared(kind+' Escape clears renderer');
    await p.clean(kind+' after Escape');
    await focusEditor();await p.key('End','End',35);await p.key('Backspace','Backspace',8);
    await p.insert(PREFIX.slice(-1));await verify(PREFIX);
    await p.waitRenderer(w=>w===MARKER,kind+' before native Tab');
    await p.clean(kind+' just before native Tab');
    // Keep Slate's deliberate preview-only contract; it must not insert the
    // suggestion. Other supported editors must accept and undo faithfully.
    await p.key('Tab','Tab',9);
    if(kind==='slate'){
      await verify(PREFIX,false);await p.clean(kind+' preview-only native Tab');
    }else{
      await verify(MARKER+' ');await p.key('Backspace','Backspace',8);await verify(PREFIX);
      labelLog(kind+' native Tab and undo + model consistency');
    }
    await p.evaluate('document.activeElement?.blur()');
    if(shadow)await p.evaluate("document.getElementById('a3-shadow-editor-host').shadowRoot.activeElement?.blur()");
    await pause(150);await p.resetProbe();await p.clean(kind+' after blur no stale UI');
    await p.cleared(kind+' blur');
    assert(await privateQueryCount(session,p.tabId)>beforeQueries,kind+' no new real private sender query');
  }
}
async function main(){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'t9-private-a3-'));
  let session,server,editorServer,p;
  try{
    server=await serverFixture();
    await buildFixtures();editorServer=await startStaticServer();
    session=await launch(profile);
    await allowPrivate(session);
    await session.context.close();session=null;await pause(300);
    session=await launch(profile);
    assert.equal(await session.worker.evaluate(()=>chrome.extension.isAllowedIncognitoAccess()),true);
    await session.worker.evaluate(({marker})=>chrome.storage.local.set({enabled:true,uiStyleVersion:2,popupLayout:'horizontal',showSuggestions:true,popupDelayMs:0,
      learningEnabled:false,learnOnUndo:false,adaptiveAutocorrect:false,typingSpeedEnabled:false,autoCapitalize:false,insertSpaceAfterAccept:true,
      ghostDisplay:'inline',sessionVocabulary:false,userDict:{[marker]:{word:marker,count:100,source:'manual',addedAt:Date.now()}}}),{marker:MARKER});
    await waitFor(()=>session.worker.evaluate(async({prefix,marker})=>{
      const idx=await ensureReady();return querySuggestions(idx,prefix,5,{}).suggestions.includes(marker);
    },{prefix:PREFIX,marker:MARKER}),'actual engine seeded personal marker');
    labelLog('ordinary engine seed');
    await session.worker.evaluate(()=>{
      self.__a3PrivateQueries=[];
      chrome.runtime.onMessage.addListener((msg,sender)=>{
        if(msg?.type==='T9_QUERY'&&sender?.tab?.incognito===true)self.__a3PrivateQueries.push({type:msg.type,tabId:sender.tab.id,incognito:true});
      });
    });
    const dataKeys=await session.worker.evaluate(()=>FULL_RESET_USER_KEYS.slice());
    assert(dataKeys.includes('userDict')&&dataKeys.includes('userBigrams')&&dataKeys.includes('usageMetrics'));
    const storageBefore=await session.worker.evaluate(k=>chrome.storage.local.get(k),dataKeys);
    p=await attachRealPrivate(session,server);
    labelLog('real Chromium private tab and isolated browser context');
    await controls(p,session,server);
    for(const [layout,origin,name] of [
      ['horizontal',server.originA,'A list'],['ghost',server.originB,'B Ghost'],
      ['horizontal',server.originB,'B list spoofed host'],['ghost',server.originA,'A Ghost spoofed host']
    ])await scenario(p,session,origin+(name.includes('spoofed')?'/?spoof=1':''),layout,name);
    await editorPrivacy(p,session,editorServer.baseUrl);
    await p.close();p=null;await pause(1400);
    const after=await session.worker.evaluate(k=>chrome.storage.local.get(k),dataKeys);
    assert.deepEqual(after,storageBefore,'private UI session altered normal stored categories');
    labelLog('private close + normal storage unchanged for tracked categories');
    console.log('REAL CHROMIUM PRIVATE A3 HOST DOM PRIVACY CHECKS PASSED (four origin/layout combinations + six editor fixtures)');
  }finally{
    try{if(p)await p.close().catch(()=>{});if(session)await session.context.close();}
    finally{server?.close();editorServer?.server.close();await fs.rm(profile,{recursive:true,force:true});}
  }
}
module.exports={launch,allowPrivate,attachRealPrivate,waitFor};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
