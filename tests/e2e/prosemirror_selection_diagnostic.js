'use strict';
// Synthetic native-selection probe. The trace emits only boolean branch and
// selection geometry facts, never text or URLs from the content script.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const {startStaticServer}=require('./run_e2e');
const {buildFixtures}=require('./build_fixtures');
const {withFirefoxSettings}=require('./firefox');
const html='<p>првиет друг<br>cat</p><p><strong>two</strong> <a href="/">words</a><img src="/favicon.ico"></p>';
const plainComplex=html.replace('<img src="/favicon.ico">','');

function instrument(source){
  const needle='function isContextSelectionAllowed(root){';
  assert.equal(source.split(needle).length,2);
  return source.replace(needle,`
function isContextSelectionAllowed(root){
  const allowed=pmOriginalContextSelectionAllowed(root);
  if(root.classList?.contains('ProseMirror')){
    const sel=getSelectionForNode(root);
    if(sel?.rangeCount&&!sel.isCollapsed){
      const range=sel.getRangeAt(0);
      const blocked=Array.from(root.querySelectorAll('*')).filter(el=>range.intersectsNode(el)).map(el=>({
        tag:el.tagName,notEditable:String(el.getAttribute('contenteditable')||'').toLowerCase()==='false',
        hidden:isHiddenContextElement(el),sensitive:isSensitiveField(el)
      })).filter(el=>el.notEditable||el.hidden||el.sensitive);
      queueMicrotask(()=>console.log('[PM-GUARD] '+JSON.stringify({allowed,blocked})));
    }
  }
  return allowed;
}
function pmOriginalContextSelectionAllowed(root){`);
}
async function inspect(page){
  return page.evaluate(()=>{
    const editor=document.querySelector('#editor'),sel=getSelection(),range=sel?.rangeCount?sel.getRangeAt(0):null;
    const toolbar=document.querySelector('#ru-t9-extension-host')?.shadowRoot?.querySelector('.t9-sel-toolbar');
    const nodes=range&&Array.from(editor.querySelectorAll('*')).filter(n=>range.intersectsNode(n)).map(n=>({
      tag:n.tagName,notEditable:n.getAttribute('contenteditable')==='false',ariaHidden:n.getAttribute('aria-hidden')==='true',
      hidden:!!n.hidden,private:n.getAttribute('data-private')==='true',display:getComputedStyle(n).display
    }));
    return {selectedLength:sel?.toString().length,collapsed:sel?.isCollapsed,focus:document.activeElement===editor,
      startWithin:!!range&&editor.contains(range.startContainer),endWithin:!!range&&editor.contains(range.endContainer),
      singleTextNode:!!range&&range.startContainer===range.endContainer&&range.startContainer.nodeType===3,
      modelType:window.__pmView?.state.selection.constructor.name,modelBounds:window.__pmView?.state.selection.toJSON(),
      toolbarPresent:!!toolbar,toolbarOpen:!!toolbar?.classList.contains('is-open'),ariaHidden:toolbar?.getAttribute('aria-hidden'),
      buttons:toolbar?.querySelectorAll('button[data-action]').length||0,nodes};
  });
}
const snapshot=page=>page.evaluate(()=>({html:document.querySelector('#editor').innerHTML,doc:window.__pmView.state.doc.toJSON()}));
const selection=page=>page.evaluate(()=>{const s=getSelection();return [s.toString(),s.anchorOffset,s.focusOffset,s.direction,window.__pmView.state.selection.toJSON()];});

async function scenario(context,baseUrl,mode,action){
  const page=await context.newPage();
  page.on('console',msg=>{if(msg.text().startsWith('[PM-GUARD] '))console.log(msg.text());});
  try{
    await page.goto(baseUrl+'/prosemirror.html');
    await page.waitForTimeout(300);
    await page.click('#editor');
    await page.waitForTimeout(150);
    await page.evaluate(h=>window.setDocument(h),mode==='atom'?html:mode==='complex'?plainComplex:'<p>првиет</p>');
    await page.waitForTimeout(600);
    if(mode==='simple'){await page.keyboard.press('End');await page.keyboard.press('Shift+Home');}
    else await page.keyboard.press('Control+a');
    const before=await snapshot(page),selected=await selection(page);
    assert.match(selected[0],/првиет/);
    let atSelect=await inspect(page);
    let click='not-attempted';
    if(mode==='atom'){
      assert.ok(atSelect.nodes.some(n=>n.tag==='IMG'&&n.notEditable),'selected non-editable atom is required');
      assert.equal(atSelect.toolbarOpen,false,'privacy-protected selection must have no toolbar');
      assert.equal(await page.locator('.t9-sel-toolbar.is-open [data-action]').count(),0);
      if(action==='layout') await page.keyboard.press('Alt+r');
      else if(process.env.T9_PM_LEGACY==='1'){
        try{await page.locator('[data-action='+action+']').click({timeout:2000});click='clicked';}
        catch(e){click='timeout';console.log('[PM-CLICK]',mode,action,e.message.split('\n')[0]);}
        assert.equal(click,'timeout','legacy expectation must fail closed on atom');
      }
    }else{
      await page.locator('.t9-sel-toolbar.is-open').waitFor({state:'visible',timeout:2000});
      atSelect=await inspect(page);
      assert.equal(atSelect.toolbarOpen,true);
      assert.equal(atSelect.singleTextNode,mode==='simple');
      if(action==='layout')await page.keyboard.press('Alt+r');
      else{await page.locator('[data-action='+action+']').click({timeout:2000});click='clicked';}
    }
    await page.waitForTimeout(300);
    const changedSnapshot=await snapshot(page);
    const changed=JSON.stringify(changedSnapshot)!==JSON.stringify(before);
    const selectionSame=JSON.stringify(await selection(page))===JSON.stringify(selected);
    const after=await inspect(page);
    await page.keyboard.press('Control+z');await page.waitForTimeout(100);
    const undoSnapshot=await snapshot(page);
    const undoChanged=JSON.stringify(undoSnapshot)!==JSON.stringify(before);
    await page.keyboard.press('Control+Shift+z');await page.waitForTimeout(100);
    const redoSnapshot=await snapshot(page);
    const redoRestored=JSON.stringify(redoSnapshot)===JSON.stringify(before);
    console.log('[PM-RESULT] '+JSON.stringify({mode,action,atSelect,click,changed,selectionSame,after,undoChanged,redoRestored}));
    assert.equal(atSelect.focus,true);assert.equal(atSelect.collapsed,false);
    if(mode!=='simple'){
      assert.equal(changed,false,'complex document must not be changed');
      assert.equal(selectionSame,true,'complex selection must not be changed');
      assert.equal(undoChanged,true);assert.equal(redoRestored,true);
    }else{
      const expected={case:'Првиет',fix:'привет',layout:'ghdbtn'}[action];
      assert.deepEqual(changedSnapshot.doc,{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:expected}]}]});
      assert.equal(changedSnapshot.html,'<p>'+expected+'</p>');
      assert.deepEqual(undoSnapshot,before,'undo must restore original single-node correction');
      assert.deepEqual(redoSnapshot,changedSnapshot,'redo must restore exact correction');
    }
    return {mode,action,click,changed,selectionSame};
  }finally{await page.close();}
}
async function main(){
  await buildFixtures();
  const {server,baseUrl}=await startStaticServer();
  const firefox=process.argv.includes('--firefox');
  const dir=path.resolve(__dirname,'../../dist/'+(firefox?'firefox':'chrome'));
  const settings={popupLayout:'ghost',learningEnabled:false};
  const results=[];
  let context,profile;
  const filename=path.join(dir,'content.js'),source=await fs.readFile(filename,'utf8');
  try{
    if(process.env.T9_PM_TRACE==='1')await fs.writeFile(filename,instrument(source));
    const run=async c=>{
      for(const mode of ['atom','complex','simple'])for(const action of ['case','fix','layout'])
        results.push(await scenario(c,baseUrl,mode,action));
    };
    if(firefox)await withFirefoxSettings(dir,settings,run);
    else{
      profile=await fs.mkdtemp(path.join(os.tmpdir(),'t9-pm-'));
      context=await chromium.launchPersistentContext(profile,{headless:false,args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir,'--no-first-run','--no-default-browser-check']});
      const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:20000});
      assert.equal(await worker.evaluate(async()=>{
        const idx=await ensureReady();if(idx?.symSpellPromise&&!idx.symSpellReady)await idx.symSpellPromise;return !!(idx?.totalWords>100000);
      }),true);
      await worker.evaluate(s=>chrome.storage.local.set(s),settings);
      await run(context);
    }
    console.log('[PM-TOTAL] '+JSON.stringify(results));
  }finally{
    try{if(context)await context.close();}finally{await fs.writeFile(filename,source);if(profile)await fs.rm(profile,{recursive:true,force:true});server.close();}
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={instrument};
