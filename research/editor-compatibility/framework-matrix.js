'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const kinds = ['react', 'react-input', 'quill', 'prosemirror', 'slate'];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function skip(message) { const e = new Error(message); e.skip = true; throw e; }

/* Observe real fixture model, submission/serialization and DOM independently.
 * The existing Slate fixture does not export block boundaries in its serialization.
 * For Slate alone, compare concatenated model/submission and separately count
 * rendered Slate blocks; do not pretend concatenation proves serialized structure.
 */
function snapshot(kind) {
  const el = document.getElementById('editor');
  const norm = s => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\uFEFF/g, '');
  const focused = document.activeElement === el;
  let dom, model, serialized, selection, modelData, blocks;
  if (kind.startsWith('react')) {
    dom = el.value;
    model = document.querySelector('output').textContent;
    serialized = new FormData(el.form).get(el.name);
    selection = [el.selectionStart, el.selectionEnd];
    blocks = dom.split('\n').length;
  } else if (kind === 'quill') {
    const s = window.readQuill();
    if (!s.text.endsWith('\n')) throw new Error('Quill terminal newline missing');
    const delta = JSON.parse(JSON.stringify(s.delta));
    if (delta.some(x => typeof x.insert !== 'string')) throw new Error('Unexpected non-text delta insert');
    model = s.text.slice(0, -1);
    serialized = delta.map(x => x.insert).join('').replace(/\n$/, '');
    dom = Array.from(el.children).map(x => x.textContent).join('\n');
    selection = [s.start ?? null, s.end ?? null];
    modelData = delta;
    blocks = el.children.length;
  } else if (kind === 'prosemirror') {
    const {doc, selection: sel} = window.__pmView.state;
    const json = doc.toJSON();
    model = doc.textBetween(0, doc.content.size, '\n');
    const textOf = node => node.text ?? (node.content || []).map(textOf).join('');
    serialized = json.content.map(textOf).join('\n');
    dom = Array.from(el.children).map(x => x.textContent).join('\n');
    selection = [doc.textBetween(0, sel.from, '\n').length, doc.textBetween(0, sel.to, '\n').length];
    modelData = json;
    blocks = el.children.length;
  } else {
    const s = window.readSlate();
    dom = s.dom;
    model = s.model;
    serialized = s.serialized;
    selection = window.readSlateSelection() || [null, null];
    blocks = el.querySelectorAll(':scope > [data-slate-node="element"]').length;
    modelData = {undo:s.undo, redo:s.redo};
  }
  let domSelection = selection;
  if (!kind.startsWith('react')) {
    const sel = getSelection();
    const offset = (node,n) => {
      if (!node || !el.contains(node)) return null;
      const r = document.createRange();
      r.selectNodeContents(el);
      r.setEnd(node,n);
      return norm(r.toString()).length;
    };
    domSelection = [offset(sel.anchorNode,sel.anchorOffset), offset(sel.focusNode,sel.focusOffset)].sort((a,b)=>a-b);
    selection = selection.slice().sort((a,b)=>a-b);
  }
  const raw={dom:kind==='slate'?el.textContent:dom,model,serialized};
  return {dom:norm(dom), model:norm(model), serialized:norm(serialized), raw,
    focused, selection:focused?selection:null, domSelection:focused?domSelection:null, blocks,
    ...(modelData?{modelData}:{}), html: kind.startsWith('react')?null:el.innerHTML};
}

async function observe(page, kind, expectedText, opts = {}) {
  const {caret, focused=true, blocks, domCaret=caret} = opts;
  const text = kind === 'slate' ? expectedText.replace(/\n/g, '') : expectedText;
  const expected = {dom:text, model:text, serialized:text, focused,
    ...(kind.startsWith('react')?{raw:{dom:text,model:text,serialized:text}}:{}),
    ...(caret !== undefined && focused ? {selection:Array.isArray(caret)?caret:[caret,caret]}:{}),
    ...(domCaret !== undefined && focused ? {domSelection:Array.isArray(domCaret)?domCaret:[domCaret,domCaret]}:{}),
    ...(blocks !== undefined ? {blocks}: {})};
  // Give model reconciliation, MutationObserver and extension event handlers time
  // to settle. Assert the exact snapshot, not merely the presence of a substring.
  let actual, observed;
  for (let i=0; i<10; i++) {
    await pause(80);
    actual = await page.evaluate(snapshot, kind);
    observed = Object.fromEntries(Object.keys(expected).map(k=>[k,actual[k]]));
    try { assert.deepEqual(observed, expected); return {expected,actual}; }
    catch (e) {
      if (i===9) {
        // Preserve the full raw DOM/model/serialized snapshot on a failed
        // assertion too, rather than only the normalized comparison subset.
        e.actual = actual;
        throw e;
      }
    }
  }
}

async function open(page, baseUrl, kind) {
  await page.goto(baseUrl + '/' + (kind==='react-input'?'framework-react-input':kind) + '.html');
  await page.waitForFunction(() => document.getElementById('editor'));
  await page.bringToFront();
  await page.click('#editor');
  if (kind === 'prosemirror') await page.evaluate(()=>window.__pmView.focus());
  // Content settings are read asynchronously on first eligible field focus.
  // Leave time for that read; this is a steady-state compatibility matrix,
  // not a page-activation race stress test.
  await page.waitForTimeout(1500);
  return page.keyboard;
}

async function hint(page, expectedMode) {
  await page.waitForFunction(() => {
    const popup=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode]');
    const word=popup?.querySelector('.is-active .t9-word');
    return Boolean(word && popup.getBoundingClientRect().width && Number(getComputedStyle(popup).opacity)>0);
  },null,{timeout:12000});
  const result=await page.evaluate(()=>{
    const popup=document.getElementById('ru-t9-extension-host').shadowRoot.querySelector('.is-open[data-ghost-mode]');
    return {word:popup.querySelector('.is-active .t9-word').textContent,mode:popup.dataset.ghostMode};
  });
  if (expectedMode) assert.equal(result.mode,expectedMode);
  return result.word;
}

async function chooseMiddle(kb) {
  // alpha [beta] omega: use actual navigation/selection rather than DOM patches
  await kb.press('Home');
  for(let i=0;i<6;i++) await kb.press('ArrowRight');
  for(let i=0;i<4;i++) await kb.press('Shift+ArrowRight');
}

async function clipboardSeed(page, text) {
  // Chromium grants; Firefox uses transient activation. The clipboard payload is
  // only test text, written by a disposable local-origin profile.
  const origin=new URL(page.url()).origin;
  try {
    await page.context().grantPermissions(['clipboard-write'], {origin});
    await page.evaluate(t=>navigator.clipboard.writeText(t),text);
  } catch {
    await page.evaluate(t=>{
      const button=document.createElement('button');
      button.id='clipboard-seed';
      button.textContent='seed test clipboard';
      window.clipboardSeedResult = null;
      button.addEventListener('click',()=>{
        navigator.clipboard.writeText(t)
          .then(()=>{window.clipboardSeedResult='ok';})
          .catch(e=>{window.clipboardSeedResult=e.name+': '+e.message;});
      },{once:true});
      document.body.append(button);
    },text);
    await page.click('#clipboard-seed');
    try { await page.waitForFunction(()=>window.clipboardSeedResult!==null,null,{timeout:3000}); }
    catch { skip('Clipboard seeding did not complete'); }
    const result=await page.evaluate(()=>window.clipboardSeedResult);
    if(result!=='ok') skip('Clipboard API unavailable: '+result);
    await page.click('#editor');
    await page.keyboard.press('End');
  }
}

async function watchPmNavigation(page) {
  await page.evaluate(()=>{
    window.clipNavigationTrace=[];
    const el=document.getElementById('editor');
    function boundary(node,offset) {
      return node?{type:node.nodeType,name:node.nodeName,offset,text:node.textContent,
        previous:node.nodeType===1&&offset>0?{type:node.childNodes[offset-1]?.nodeType??null,text:node.childNodes[offset-1]?.textContent??null}:null}:null;
    }
    function trace(event) {
      const selection=window.__pmView.state.selection;
      const domSel=getSelection();
      const popup=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode]');
      window.clipNavigationTrace.push({event:event.type,key:event.key??null,inputType:event.inputType??null,
        prevented:event.defaultPrevented,text:el.textContent,model:window.__pmView.state.doc.textContent,
        modelSelection:[selection.from-1,selection.to-1],
        anchor:boundary(domSel?.anchorNode,domSel?.anchorOffset),focus:boundary(domSel?.focusNode,domSel?.focusOffset),
        active:document.activeElement?.id??null,
        suggestion:popup?.querySelector('.is-active .t9-word')?.textContent??null,ghostMode:popup?.dataset.ghostMode??null});
    }
    for(const name of ['keydown','keyup','beforeinput','input','selectionchange','focusin','focusout']) document.addEventListener(name,trace,true);
  });
}

async function watchComposition(page) {
  await page.evaluate(()=>{
    window.compositionTrace=[];
    const el=document.querySelector('#editor');
    for(const event of ['compositionstart','compositionupdate','compositionend','beforeinput','input']) {
      el.addEventListener(event,e=>window.compositionTrace.push({
        event, data:e.data ?? null, composing:e.isComposing ?? null, trusted:e.isTrusted, inputType:e.inputType??null
      }),true);
    }
  });
}

module.exports=async function runFrameworkMatrix({context,baseUrl,browser,runCase}) {
  // Keep the new source fixture isolated. Like the existing fixture builder,
  // emit an ignored, distinctly named bundle to tests/e2e/dist, never tracked.
  await require('esbuild').build({
    entryPoints:[path.join(__dirname,'framework-react-input.jsx')],
    outfile:path.resolve(__dirname,'../../tests/e2e/dist/dot-react-input.js'),
    bundle:true
  });
  for (const kind of kinds) {
    const one=(scenario,fn)=>runCase(kind,scenario,async()=>{
      const page=await context.newPage();
      const pageerrors=[];
      page.on('pageerror',e=>pageerrors.push(e.message));
      try {
        const kb=await open(page,baseUrl,kind);
        const result=await fn(page,kb);
        assert.deepEqual(pageerrors,[],'Fixture page errors');
        return result;
      } finally { await page.close(); }
    });
    await one('ordinary and fast typing mixed RU/EN',async(page,kb)=>{
      await kb.type('alpha',{delay:45});
      await observe(page,kind,'alpha',{caret:5});
      await kb.type(' beta',{delay:0});
      await observe(page,kind,'alpha beta',{caret:10});
      await kb.type(' привет',{delay:0});
      return observe(page,kind,'alpha beta привет',{caret:17});
    });
    await one('middle selection replacement and caret',async(page,kb)=>{
      await kb.insertText('alpha beta omega');
      await observe(page,kind,'alpha beta omega',{caret:16});
      await chooseMiddle(kb);
      await observe(page,kind,'alpha beta omega',{caret:[6,10]});
      await kb.insertText('Привет');
      return observe(page,kind,'alpha Привет omega',{caret:12});
    });
    if(kind==='react-input') {
      await one('single-line Enter submits without inserting newline',async(page,kb)=>{
        await kb.insertText('alpha');
        await kb.press('Enter');
        const result=await observe(page,kind,'alpha',{caret:5,blocks:1});
        assert.equal(await page.evaluate(()=>document.getElementById('submitted-count').textContent),'1');
        return result;
      });
    } else await one('newline separation and model serialization',async(page,kb)=>{
      await kb.insertText('alpha');
      await kb.press('Enter');
      await kb.insertText('beta');
      const caret = kind==='slate'?4:10;
      // DOM Range.toString ignores block boundaries in rich editors;
      // model offsets include them. Slate's public helper gives block-local offset.
      const domCaret=kind.startsWith('react')?10:9;
      return observe(page,kind,'alpha\nbeta',{caret,domCaret,blocks:2});
    });
    await one('field switch with pending Ghost',async(page,kb)=>{
      await kb.insertText('прогр');
      await hint(page,'inline');
      await page.evaluate(()=>{
        const other=document.createElement('textarea');
        other.id='other-field';other.value='outside';
        document.body.append(other);
      });
      await page.click('#other-field');
      await kb.press('End');
      await kb.insertText(' text');
      await page.waitForTimeout(250);
      assert.equal(await page.evaluate(()=>document.getElementById('other-field').value),'outside text');
      return observe(page,kind,'прогр',{focused:false});
    });
    await one('Ghost exact acceptance + Backspace',async(page,kb)=>{
      await kb.insertText('прогр');
      const word=await hint(page,'inline');
      assert.match(word,/^прогр.+/);
      await observe(page,kind,'прогр',{caret:5});
      await kb.press('Tab');
      if(kind==='slate') {
        // Stage-18 states Slate is preview-only: native Tab must not mutate it.
        return observe(page,kind,'прогр',{focused:false});
      }
      await observe(page,kind,word+' ',{caret:word.length+1});
      await kb.press('Backspace');
      return observe(page,kind,'прогр',{caret:5});
    });
    await one('autocorrect Space + Backspace restoration',async(page,kb)=>{
      await kb.insertText('првиет');
      await hint(page,'chip');
      await kb.press('Space');
      const expected=kind==='slate'?'првиет ':'привет ';
      await observe(page,kind,expected,{caret:7});
      await kb.press('Backspace');
      // tryUndoLastAutocorrect restores originalWord + triggerChar for supported
      // editors; Slate is native preview-only and Backspace deletes the space.
      const restored=kind==='slate'?'првиет':'првиет ';
      return observe(page,kind,restored,{caret:restored.length});
    });
    await one('Ghost/editor Undo and Redo with adjacent text',async(page,kb)=>{
      await kb.insertText('alpha прогр');
      const word=await hint(page,'inline');
      await pause(1150); // Keep the extension transaction out of native typing history.
      if(kind==='slate') {
        // Preview-only. Native edits and history still must not lose preceding text.
        await kb.press('Space');
        await observe(page,kind,'alpha прогр ',{caret:12});
        await kb.press('Control+z');
        // Verified no-extension Slate control: contiguous inserts coalesce
        // into one history group even after the 1150 ms pause.
        const undo=await observe(page,kind,'',{caret:0});
        await kb.press('Control+Shift+z');
        const redo=await observe(page,kind,'alpha прогр ',{caret:12});
        return {...redo,undo:undo.actual,mechanism:'native Slate history group; no-extension control has identical undo boundary'};
      }
      await kb.press('Tab');
      await observe(page,kind,'alpha '+word+' ',{caret:word.length+7});
      await kb.press('Control+z');
      await observe(page,kind,'alpha прогр',{caret:11});
      await kb.press('Control+Shift+z');
      return observe(page,kind,'alpha '+word+' ',{caret:word.length+7});
    });
    if(kind==='slate') await one('Slate native history grouping control (no Ghost required)',async(page,kb)=>{
      await kb.insertText('alpha прогр');
      await pause(1150);
      await kb.press('Space');
      await observe(page,kind,'alpha прогр ',{caret:12});
      await kb.press('Control+z');
      await page.waitForTimeout(150);
      const undo=await page.evaluate(snapshot,kind);
      // Slate-history may coalesce contiguous insert_text operations independent
      // of the elapsed pause. Capture the native group boundary, then require
      // exact DOM/model/serialized consistency and full restoration on redo.
      assert.equal(undo.dom,undo.model);
      assert.equal(undo.model,undo.serialized);
      assert.ok(['','alpha прогр'].includes(undo.model),'Unexpected native undo text');
      await kb.press('Control+Shift+z');
      const redo=await observe(page,kind,'alpha прогр ',{caret:12});
      return {...redo,undo};
    });
    await one('real Ctrl+V clipboard selection replacement',async(page,kb)=>{
      const pasted='Привет + EN';
      await kb.insertText('alpha beta omega');
      if(kind==='prosemirror') await watchPmNavigation(page);
      await clipboardSeed(page,pasted);
      try {
        await chooseMiddle(kb);
        try {await observe(page,kind,'alpha beta omega',{caret:[6,10]});}
        catch(e) {
          if(kind==='prosemirror') e.actual={...e.actual,trace:await page.evaluate(()=>window.clipNavigationTrace),pasteExecuted:false};
          throw e;
        }
        await page.evaluate(()=>{
          window.pasteTrace=null;
          document.getElementById('editor').addEventListener('paste',
            e=>{window.pasteTrace={trusted:e.isTrusted,text:e.clipboardData?.getData('text/plain')};},{once:true});
        });
        await kb.press('Control+v');
        await page.waitForTimeout(200);
        const trace=await page.evaluate(()=>window.pasteTrace);
        // No trusted event with the seeded fixture payload: clipboard delivery
        // itself was not established. Do not infer a T9 data-loss result.
        if(!trace?.trusted || trace.text!==pasted) skip('Native clipboard payload not observed: '+JSON.stringify(trace));
        const result=await observe(page,kind,'alpha '+pasted+' omega',{caret:6+pasted.length});
        return {...result,mechanism:'native paste event after Ctrl+V'};
      } finally { await page.context().clearPermissions?.().catch(()=>{}); }
    });
    if(kind==='prosemirror') {
      await one('real Ctrl+V after dismissing Ghost and stable selection',async(page,kb)=>{
        const pasted='Привет + EN';
        await kb.insertText('alpha beta omega');
        await clipboardSeed(page,pasted);
        try {
          // Keep the real rapid-navigation regression above. The no-extension
          // control showed PM can restore its caret to the line end after
          // refocus/Home; isolate actual paste via official model selection
          // setup, not by claiming that keyboard navigation works here.
          await kb.press('Escape');
          await page.evaluate(()=>{
            const view=window.__pmView;
            const {state}=view;
            view.dispatch(state.tr.setSelection(state.selection.constructor.create(state.doc,7,11)));
            view.focus();
          });
          await observe(page,kind,'alpha beta omega',{caret:[6,10]});
          await page.evaluate(()=>{
            window.pasteTrace=null;
            document.getElementById('editor').addEventListener('paste',
              e=>{window.pasteTrace={trusted:e.isTrusted,text:e.clipboardData?.getData('text/plain')};},{once:true});
          });
          await kb.press('Control+v');
          await page.waitForTimeout(200);
          const trace=await page.evaluate(()=>window.pasteTrace);
          if(!trace?.trusted || trace.text!==pasted) skip('Native clipboard payload not observed: '+JSON.stringify(trace));
          const result=await observe(page,kind,'alpha '+pasted+' omega',{caret:6+pasted.length});
          return {...result,trace,mechanism:'trusted native Ctrl+V after programmatic ProseMirror model selection setup; keyboard navigation not claimed'};
        } finally {await page.context().clearPermissions?.().catch(()=>{});}
      });
      await one('refocus End then Home/right navigation must not accept stale Ghost',async(page,kb)=>{
        await kb.insertText('alpha beta omega');
        await page.evaluate(()=>{
          const button=document.createElement('button');
          button.id='nav-blur';button.textContent='other control';
          document.body.append(button);
          window.navTrace=[];
          function trace(event) {
            const el=document.getElementById('editor');
            const selection=window.__pmView.state.selection;
            const domSel=getSelection();
            const r=document.createRange();r.selectNodeContents(el);
            let caret=null;
            if(domSel?.focusNode && el.contains(domSel.focusNode)) {
              r.setEnd(domSel.focusNode,domSel.focusOffset);caret=r.toString().length;
            }
            const popup=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode]');
            window.navTrace.push({event:event.type,key:event.key??null,inputType:event.inputType??null,
              prevented:event.defaultPrevented,text:el.textContent,model:window.__pmView.state.doc.textContent,
              modelSelection:[selection.from-1,selection.to-1],domCaret:caret,
              suggestion:popup?.querySelector('.is-active .t9-word')?.textContent??null,ghostMode:popup?.dataset.ghostMode??null});
          }
          for(const name of ['keydown','keyup','beforeinput','input','selectionchange']) document.addEventListener(name,trace,true);
        });
        await page.click('#nav-blur');
        await page.click('#editor');
        await kb.press('End');
        await page.waitForTimeout(500);
        const before=await page.evaluate(()=>{
          const popup=document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open[data-ghost-mode]');
          return {suggestion:popup?.querySelector('.is-active .t9-word')?.textContent??null,ghostMode:popup?.dataset.ghostMode??null};
        });
        await chooseMiddle(kb);
        const trace=await page.evaluate(()=>window.navTrace);
        try {
          const result=await observe(page,kind,'alpha beta omega',{caret:[6,10]});
          return {...result,preNavigation:before,trace};
        } catch(e) {e.actual={...e.actual,preNavigation:before,trace};throw e;}
      });
      await one('autocorrect observable commit followed by immediate Backspace trace',async(page,kb)=>{
        await kb.insertText('првиет');
        await hint(page,'chip');
        await page.evaluate(()=>{
          const el=document.getElementById('editor');window.undoTrace=[];
          for(const name of ['keydown','keyup','beforeinput','input','selectionchange']) document.addEventListener(name,event=>{
            const sel=window.__pmView.state.selection;
            const domSel=getSelection();
            const boundary=(node,offset)=>node?{type:node.nodeType,name:node.nodeName,offset,text:node.textContent,
              previous:node.nodeType===1&&offset>0?{type:node.childNodes[offset-1]?.nodeType??null,text:node.childNodes[offset-1]?.textContent??null}:null}:null;
            window.undoTrace.push({event:event.type,key:event.key??null,inputType:event.inputType??null,
              prevented:event.defaultPrevented,dom:el.textContent,model:window.__pmView.state.doc.textContent,
              selection:[sel.from-1,sel.to-1],anchor:boundary(domSel?.anchorNode,domSel?.anchorOffset),
              focus:boundary(domSel?.focusNode,domSel?.focusOffset)});
          },true);
        });
        await kb.press('Space');
        await page.waitForFunction(()=>window.__pmView.state.doc.textContent.replace(/\u00a0/g,' ')==='привет ',null,{timeout:5000});
        await kb.press('Backspace');
        const trace=await page.evaluate(()=>window.undoTrace);
        try {
          const result=await observe(page,kind,'првиет ',{caret:7});
          return {...result,trace};
        } catch(e) {e.actual={...e.actual,trace};throw e;}
      });
    }
    if(browser==='Chromium') {
      await one('trusted CDP IME composition replacing middle selection',async(page,kb)=>{
        await kb.insertText('alpha beta omega');
        await chooseMiddle(kb);
        await observe(page,kind,'alpha beta omega',{caret:[6,10]});
        await watchComposition(page);
        const cdp=await context.newCDPSession(page);
        try {
          await cdp.send('Input.imeSetComposition',{text:'прогр',selectionStart:5,selectionEnd:5});
          await page.waitForTimeout(250);
          await cdp.send('Input.imeSetComposition',{text:'привет',selectionStart:6,selectionEnd:6});
          await cdp.send('Input.insertText',{text:'привет'});
          const result=await observe(page,kind,'alpha привет omega',{caret:12});
          const trace=await page.evaluate(()=>window.compositionTrace);
          assert.ok(trace.some(e=>e.event==='compositionstart'&&e.trusted),'No trusted compositionstart');
          assert.ok(trace.some(e=>e.event==='compositionend'&&e.trusted),'No trusted compositionend');
          return {...result,trace,mechanism:'Chromium CDP trusted composition; not OS IME'};
        } finally {await cdp.detach();}
      });
    } else {
      await one('native/OS IME composition (not available through Firefox Playwright)',async()=>{
        skip('No trusted IME protocol in Firefox Playwright harness; synthetic lifecycle tested separately');
      });
    }
    await one('synthetic composition lifecycle on selection (event guard only)',async(page,kb)=>{
      await kb.insertText('alpha beta omega');
      await pause(1150);
      await chooseMiddle(kb);
      await observe(page,kind,'alpha beta omega',{caret:[6,10]});
      await watchComposition(page);
      await page.evaluate(()=>{
        const el=document.getElementById('editor');
        el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));
        el.dispatchEvent(new CompositionEvent('compositionupdate',{bubbles:true,data:'прогр'}));
      });
      // Browser insertText is trusted, but composition events are explicitly synthetic.
      await kb.insertText('привет');
      await page.evaluate(()=>{
        document.getElementById('editor').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'привет'}));
      });
      const result=await observe(page,kind,'alpha привет omega',{caret:12});
      const trace=await page.evaluate(()=>window.compositionTrace);
      assert.ok(trace.some(e=>e.event==='compositionstart'&&!e.trusted),'Synthetic compositionstart not received');
      assert.ok(trace.some(e=>e.event==='compositionend'&&!e.trusted),'Synthetic compositionend not received');
      return {...result,trace,mechanism:'synthetic composition events + browser text input; not native IME'};
    });
    await one('composition lifecycle with exact Undo/Redo (synthetic events)',async(page,kb)=>{
      await kb.insertText('alpha beta omega');
      await pause(1150);
      await chooseMiddle(kb);
      await observe(page,kind,'alpha beta omega',{caret:[6,10]});
      await page.evaluate(()=>{
        document.getElementById('editor').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));
      });
      await kb.insertText('привет');
      await page.evaluate(()=>{
        document.getElementById('editor').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'привет'}));
      });
      await observe(page,kind,'alpha привет omega',{caret:12});
      await pause(1150);
      await kb.press('Control+z');
      const undo=await observe(page,kind,'alpha beta omega');
      await kb.press('Control+Shift+z');
      const result=await observe(page,kind,'alpha привет omega');
      return {...result,undo:undo.actual,mechanism:'synthetic composition lifecycle; editor-native history keys; restored caret recorded (no cross-editor fixed caret oracle)'};
    });
    if(kind==='quill'||kind==='prosemirror') {
      const verifyBold=result=>{
        assert.match(result.actual.html,/<strong>alpha<\/strong>/,'DOM bold span changed');
        const bold=kind==='quill'?result.actual.modelData.find(x=>x.attributes?.bold)?.insert:result.actual.modelData.content[0].content.find(x=>x.marks?.some(m=>m.type==='strong'))?.text;
        assert.equal(bold,'alpha','Bold model range changed');
      };
      const seedBold=async(page,kb)=>{
        if(kind==='prosemirror') {
          await page.evaluate(()=>window.setDocument('<p><strong>alpha</strong> beta omega</p>'));
          await kb.press('End');
        } else {
          await kb.insertText('alpha beta omega');
          await kb.press('Home');
          for(let i=0;i<5;i++) await kb.press('Shift+ArrowRight');
          await kb.press('Control+b');
          await kb.press('End');
        }
        const before=await observe(page,kind,'alpha beta omega',{caret:16});
        verifyBold(before);
        return before;
      };
      await one('preserve formatting on adjacent middle edit',async(page,kb)=>{
        await seedBold(page,kb);
        await chooseMiddle(kb);
        await kb.insertText('Привет');
        const result=await observe(page,kind,'alpha Привет omega',{caret:12});
        verifyBold(result);
        return result;
      });
      await one('preserve formatting through real Ghost and autocorrect edits',async(page,kb)=>{
        await seedBold(page,kb);
        await kb.press('Space');
        await kb.insertText('прогр');
        const prefix='alpha beta omega ';
        const word=await hint(page,'inline');
        assert.match(word,/^прогр.+/);
        verifyBold(await observe(page,kind,prefix+'прогр',{caret:prefix.length+5}));
        await kb.press('Tab');
        verifyBold(await observe(page,kind,prefix+word+' ',{caret:prefix.length+word.length+1}));
        await kb.press('Backspace');
        verifyBold(await observe(page,kind,prefix+'прогр',{caret:prefix.length+5}));
        for(let i=0;i<5;i++) await kb.press('Shift+ArrowLeft');
        await kb.insertText('првиет');
        verifyBold(await observe(page,kind,prefix+'првиет',{caret:prefix.length+6}));
        await hint(page,'chip');
        await kb.press('Space');
        verifyBold(await observe(page,kind,prefix+'привет ',{caret:prefix.length+7}));
        await kb.press('Backspace');
        const result=await observe(page,kind,prefix+'првиет ',{caret:prefix.length+7});
        verifyBold(result);
        return result;
      });
      await one('preserve formatting through synthetic composition and history',async(page,kb)=>{
        await seedBold(page,kb);
        await pause(1150);
        await chooseMiddle(kb);
        await observe(page,kind,'alpha beta omega',{caret:[6,10]});
        await watchComposition(page);
        await page.evaluate(()=>{
          document.getElementById('editor').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));
        });
        await kb.insertText('привет');
        await page.evaluate(()=>{
          document.getElementById('editor').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'привет'}));
        });
        const edited=await observe(page,kind,'alpha привет omega',{caret:12});
        verifyBold(edited);
        await pause(1150);
        await kb.press('Control+z');
        const undo=await observe(page,kind,'alpha beta omega');
        verifyBold(undo);
        await kb.press('Control+Shift+z');
        const redo=await observe(page,kind,'alpha привет omega');
        verifyBold(redo);
        return {...redo,undo:undo.actual,trace:await page.evaluate(()=>window.compositionTrace),mechanism:'synthetic composition lifecycle; editor-native history keys; original bold text preserved'};
      });
    }
  }
};
