'use strict';
// Synthetic profiles only. The content probe counts operations, never text.
// Inject quota, partial write and readback failure in a disposable copy.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const wait = require('node:timers/promises').setTimeout;
const {chromium} = require('playwright');
const {startStaticServer} = require('./run_e2e');
const firefox = process.argv.includes('--firefox');

function probe() {
  const data = document.documentElement.dataset;
  data.reads = data.editorMessages = data.queries = '0';
  if (!document.querySelector('#editor')) return;
  const proto = HTMLTextAreaElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto,'value');
  Object.defineProperty(proto,'value',{...descriptor,get() {
    data.reads++;
    return descriptor.get.call(this);
  }});
  const send = chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.runtime.sendMessage = (m,...args) => {
    if (m.type !== 'T9_DISCLOSURE_STATE') data.editorMessages++;
    if (m.type === 'T9_QUERY') {
      data.queries++;
      if (data.delay === '1') {
        return send(m, result => {
          if (result?.ok) data.held = '1';
          document.addEventListener('release-response', () => {
            data.released = '1';
            args[0](result);
          }, {once:true});
        });
      }
    }
    return send(m,...args);
  };
  send({type:'T9_DISCLOSURE_CHOOSE',mode:'personal',page:true,privateWindows:true,expected:''},
    reply => { data.denied = String(reply?.reason === 'forbidden_sender'); });
}

function faults() {
  const set = chrome.storage.local.set.bind(chrome.storage.local);
  const get = chrome.storage.local.get.bind(chrome.storage.local);
  let count = 0, failReadback = false;
  chrome.storage.local.get = (keys, ...args) => {
    if (failReadback && keys?.privacyDisclosureDecision === null) {
      failReadback = false;
      throw Error('Synthetic staged readback failure');
    }
    return get(keys,...args);
  };
  chrome.storage.local.set = (patch, ...args) => {
    if (patch.privacyDisclosureDecision?.mode === 'personal') {
      if (++count === 1) throw Error('Synthetic quota failure');
      if (count === 3) failReadback = true;
      if (count === 2) return set({privacyDisclosureDecision:patch.privacyDisclosureDecision},...args);
    }
    return set(patch,...args);
  };
}

async function until(test, label) {
  for (let i=0;i<180;i++) {
    const value = await test();
    if (value) return value;
    await wait(100);
  }
  throw Error('Timeout: ' + label);
}

async function launch(profile, dir) {
  if (firefox) {
    const driver = await require('./disclosure_firefox').launch(profile);
    const {send} = driver;
    try {
      await driver.install(dir);
      const tabs = new Map();
      return {
        close: driver.close,
        pages: async () => (await send('browsingContext.getTree')).contexts,
        async open(url) {
          // Avoid creating a second foreground tab while Firefox is still
          // activating the extension's install page on Windows.
          const options = (await until(async()=> (await this.pages()).find(p=>
            p.url.startsWith('moz-extension:') && p.url.includes('/options.html')), 'options')).context;
          const address = url+'?fixture='+tabs.size;
          const id = await this.evaluate(options,async url=>(await browser.tabs.create({url,active:false})).id,address);
          const {context} = await until(async()=> (await this.pages()).find(p=>p.url===address),'editor tab');
          tabs.set(context,{options,id});
          return context;
        },
        async evaluate(context, fn, arg) {
          const expression = '(async()=>JSON.stringify(await ('+fn.toString()+')('+JSON.stringify(arg)+')))()';
          const r = await send('script.evaluate',{target:{context},expression,awaitPromise:true});
          assert(!r.exceptionDetails,r.exceptionDetails?.text);
          return r.result.value && JSON.parse(r.result.value);
        },
        async type(context,text) {
          const {options,id} = tabs.get(context);
          await this.evaluate(options,async id=>{await browser.tabs.update(id,{active:true});},id);
          await until(()=>this.evaluate(context,()=>document.visibilityState==='visible'),'visible editor');
          await this.evaluate(context,()=>document.getElementById('editor').focus());
          const actions = [...text].flatMap(value=>[{type:'keyDown',value},{type:'keyUp',value},{type:'pause',duration:55}]);
          await send('input.performActions',{context,actions:[{type:'key',id:'keys',actions}]});
        }
      };
    } catch (e) { await driver.close(); throw e; }
  }
  const browser = await chromium.launchPersistentContext(profile,{headless:false,
    args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir]});
  return {
    close:()=>browser.close(),
    pages:async()=>browser.pages().map(context=>({context,url:context.url()})),
    async open(url) {const page = await browser.newPage(); await page.goto(url); return page;},
    evaluate:(page,fn,arg)=>page.evaluate(fn,arg),
    async type(page,text) {
      await page.bringToFront();
      for (const key of text) {
        if (key === '\uE003') await page.keyboard.press('Backspace');
        else await page.keyboard.type(key,{delay:55});
      }
    }
  };
}

async function run() {
  const {server,baseUrl} = await startStaticServer();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'t9-consent-'));
  const dir = path.join(temp,'addon'), profile = path.join(temp,'profile');
  fs.mkdirSync(profile);
  let driver;
  try {
    fs.cpSync(path.resolve(__dirname,'../../dist',firefox?'firefox':'chrome'),dir,{recursive:true});
    const content = path.join(dir,'content.js');
    fs.writeFileSync(content,';('+probe.toString()+')();\n'+fs.readFileSync(content,'utf8'));
    fs.appendFileSync(path.join(dir,'background.js'),'\n;('+faults.toString()+')();');
    driver = await launch(profile,dir);
    const evaluate = (...args) => driver.evaluate(...args);
    const first = await until(async()=> (await driver.pages()).find(p=>p.url.endsWith('/options.html#disclosure')), 'automatic tab');
    const ui = first.context;
    const state = page => evaluate(page,()=> (globalThis.browser||chrome).runtime.sendMessage({type:'T9_DISCLOSURE_STATE'}));
    const read = page => evaluate(page,()=> (globalThis.browser||chrome).storage.local.get(null));
    const click = async (page, id) => {
      await until(()=>evaluate(page,id=>!!document.querySelector('#'+id+':enabled'),id),id);
      await evaluate(page,id=>document.getElementById(id).click(),id);
    };
    const choose = async (page,mode) => {
      await click(page,'disclosure-'+mode);
      await until(async()=> (await state(page)).mode === mode,mode);
    };
    const openEditor = async () => {
      const page = await driver.open(baseUrl+'/textarea.html');
      await until(()=>evaluate(page,()=>document.documentElement.dataset.denied==='true'),'denied content grant');
      await evaluate(page,()=>document.getElementById('editor').focus());
      await wait(400);
      return page;
    };
    const exercise = async (page,text) => {
      await evaluate(page,()=>{const el=document.getElementById('editor');el.value='';el.focus();});
      await driver.type(page,text);
      await wait(400);
    };
    const counts = page=>evaluate(page,()=>{
      const d=document.documentElement.dataset;
      return [+d.reads,+d.editorMessages,+d.queries];
    });
    const negative = async page=>{
      const before = await counts(page);
      await exercise(page,'zzpending ');
      await evaluate(page,()=>{
        const el=document.getElementById('editor');
        el.select();
        for(const name of ['compositionstart','paste','input','compositionend','selectionchange']) {
          el.dispatchEvent(new Event(name,{bubbles:true}));
        }
      });
      await wait(300);
      assert.deepEqual(await counts(page),before);
      assert(!await evaluate(page,()=>!!document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open')));
    };

    await until(()=>evaluate(ui,()=>!!document.querySelector('#disclosure-basic:enabled')),'UI ready');
    assert.equal((await state(ui)).mode,'pending');
    assert.deepEqual(await evaluate(ui,()=>['ru','en'].map(lang=>{
      const select=document.querySelector('#disclosure-lang');
      select.value=lang;select.dispatchEvent(new Event('change'));
      return [...document.querySelectorAll('#disclosure-actions button')].map(b=>b.textContent);
    })),[['Начать без автоматического сохранения слов','Начать с персонализацией','Не сейчас'],
      ['Start without automatic word storage','Start with personalization','Not now']]);
    assert(!await evaluate(ui,()=>!!document.querySelector('#disclosure input:checked')));
    console.log('PASS initial pending and unchecked controls');
    const one=await openEditor(), two=await openEditor();
    console.log('PASS two instrumented editor tabs');
    await negative(one);
    assert.deepEqual(await counts(one),[0,0,0]);
    assert(!('typingStats' in await read(ui)));
    await choose(ui,'later');
    await negative(two);
    console.log('PASS fresh, RU/EN, direct sender, Not now, zero editor reads and messages');
    for (const failure of ['quota','partial','readback']) {
      await click(ui,'disclosure-personal');
      await until(()=>evaluate(ui,()=>!document.querySelector('#disclosure-retry').hidden),failure);
      assert.equal((await state(ui)).active,false);
      assert(!(await read(ui)).privacyDisclosureCommit);
      await negative(one);
      await click(ui,'disclosure-retry');
      console.log('PASS',failure,'closed, retry available');
    }
    await choose(ui,'basic');
    const basic=await state(ui);
    assert(!basic.page && !basic.privateWindows && !basic.storeOriginalWords);
    await evaluate(ui,()=> (globalThis.browser||chrome).storage.local.set({autoCapitalize:false,autoLearnThreshold:1}));
    await exercise(one,'прог');
    await until(async()=> (await counts(one))[2]>0,'positive query');
    await until(()=>evaluate(one,()=>!!document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open')),'Ghost');
    await exercise(one,'првиет ');
    await until(()=>evaluate(one,()=>document.querySelector('#editor').value==='привет '),'autocorrect');
    await driver.type(one,'\uE003');
    assert.equal(await evaluate(one,()=>document.querySelector('#editor').value),'првиет ');
    await exercise(one,'zzbasicword ');
    await until(async()=> {
      const current = await read(ui);
      return current.typingStats?.totalUndos && current.usageMetrics?.autocorrect?.typo?.undone;
    },'persisted numeric metrics');
    const data=await read(ui);
    assert.equal(data.typingStats.totalCorrections,0); // Net corrections after undo.
    assert.equal(data.typingStats.totalUndos,1);
    assert.equal(data.usageMetrics.autocorrect.typo.applied,1);
    assert.equal(data.usageMetrics.autocorrect.typo.undone,1);
    assert(!JSON.stringify(data).includes('zzbasicword'));
    console.log('PASS basic, Ghost, correction, undo, numeric metrics');

    await evaluate(ui,async()=>{
      const api=globalThis.browser||chrome;
      await api.tabs.create({url:api.runtime.getURL('options.html')});
    });
    const other=(await until(async()=> (await driver.pages()).find(p=>p.url.endsWith('/options.html')), 'second tab')).context;
    await until(()=>evaluate(other,()=>!!document.querySelector('#disclosure-basic:enabled')),'second options');
    await choose(ui,'personal');
    const stale=await evaluate(other,expected=>(globalThis.browser||chrome).runtime.sendMessage({
      type:'T9_DISCLOSURE_CHOOSE',mode:'basic',expected,page:false,privateWindows:false
    }),basic.expected);
    assert(!stale.ok);
    assert.equal((await state(other)).mode,'personal');
    await exercise(two,'zzpersonalword ');
    await until(async()=>!!(await read(ui)).userDict?.zzpersonalword,'real learning');
    await choose(ui,'basic');
    await exercise(two,'zzswitchedoff ');
    assert((await read(ui)).userDict.zzpersonalword);
    assert(!JSON.stringify(await read(ui)).includes('zzswitchedoff'));
    await choose(ui,'personal');
    await exercise(one,'прог');
    await evaluate(one,()=>{document.documentElement.dataset.delay='1';});
    await exercise(one,'zzpers');
    await until(()=>evaluate(one,()=>document.documentElement.dataset.held==='1'),'held query');
    await choose(other,'later');
    await wait(450);
    await evaluate(one,()=>{
      document.documentElement.dataset.delay='0';
      document.dispatchEvent(new Event('release-response'));
    });
    await wait(300);
    assert(await evaluate(one,()=>document.documentElement.dataset.released==='1' &&
      !document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector('.is-open')));
    await negative(one);
    await negative(two);
    assert((await read(ui)).userDict.zzpersonalword);
    console.log('PASS learning, stale tab, withdrawal in two editors, preserved words');

    await evaluate(other,()=>{
      const input=document.getElementById('input-import-json');
      const grant={mode:'personal',revision:1};
      const data={settings:{popupDelayMs:30,storeOriginalWords:true,privacyDisclosureDecision:grant,
        privacyDisclosureCommit:'forged'},privacyDisclosureDecision:grant,storeOriginalWords:true};
      const dt=new DataTransfer();
      dt.items.add(new File([JSON.stringify({format:'ru-en-t9-backup',schemaVersion:2,data})],'test.json'));
      input.files=dt.files;
      input.dispatchEvent(new Event('change'));
    });
    await until(async()=> (await read(ui)).popupDelayMs===30,'import');
    assert.equal((await state(ui)).mode,'later');
    await choose(ui,'basic');
    const token=(await state(ui)).expected;
    await click(other,'btn-reset-settings');
    await until(async()=> (await read(ui)).popupDelayMs!==30,'settings reset');
    assert.equal((await state(ui)).expected,token);
    await click(other,'btn-reset-all');
    await click(other,'btn-reset-all');
    await until(()=>evaluate(other,()=>document.querySelector('#reset-feedback').textContent.includes('Выполнен полный сброс')),'full reset');
    assert.equal((await state(ui)).mode,'pending');
    await negative(one);
    console.log('PASS import, settings reset, full reset');
    await choose(ui,'basic');
    const persisted=(await state(ui)).expected;
    await driver.close();
    // Firefox BiDi forbids direct navigation to extension URLs. Open
    // options from the test copy itself only on this second installation.
    if (firefox) fs.appendFileSync(path.join(dir,'background.js'),"\nchrome.runtime.onInstalled.addListener(()=>chrome.tabs.create({url:chrome.runtime.getURL('options.html')}));");
    driver=await launch(profile,dir);
    const restarted=await openEditor();
    await exercise(restarted,'прог');
    await until(async()=> (await counts(restarted))[2]>0,'authorized after browser restart');
    const options=firefox ? (await until(async()=> (await driver.pages()).find(p=>p.url.endsWith('/options.html')), 'restart options')).context : await driver.open(first.url.split('#')[0]);
    assert.equal((await state(options)).expected,persisted);
    console.log('PASS same profile browser restart');
  } finally {
    if(driver) await driver.close();
    server.close();
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:5});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
