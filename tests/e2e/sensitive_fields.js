#!/usr/bin/env node
'use strict';

// Synthetic loopback only. Firefox uses the actual add-on, normal and private.
// --chromium-dom runs the same field checks with a stub transport, without
// installing an extension. It cannot certify renderer or sender isolation.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout: wait} = require('node:timers/promises');
const {chromium, firefox} = require('playwright');
const {startStaticServer} = require('./run_e2e');
const {buildFixtures} = require('./build_fixtures');
const {readModel} = require('./editor_models');
const root = path.resolve(__dirname, '../..');

// In a disposable copy, record message counts and a canary bit, never words.
// Return the real response untouched. Positive controls check the probe itself.
function observeMessages() {
  const state = document.documentElement.dataset;
  const send = chrome.runtime.sendMessage.bind(chrome.runtime);
  state.privateMode = String(chrome.extension?.inIncognitoContext);
  state.queries = state.lexical = '0';
  chrome.runtime.sendMessage = (message, ...args) => {
    if (message.type === 'T9_QUERY') state.queries++;
    if (!['T9_REPORT_LATENCY','T9_RECORD_USAGE_EVENT','T9_REPORT_TYPING_STATS'].includes(message.type)) state.lexical++;
    if (JSON.stringify(message).includes('syntheticprivate')) state.leak = 'true';
    return send(message, ...args);
  };
}

// The scenario compares exact lowercase DOM/model/submission. Default T9
// auto-capitalizes a sentence start in native Firefox (not all mock/event
// drivers exercise that path). Freeze this unrelated preference in the
// disposable test profile and verify the actual stored value before input.
function configureA2Case() {
  const state = document.documentElement.dataset;
  state.a2AutoCapitalize = 'pending';
  chrome.runtime.sendMessage({type:'T9_A2_FIXTURE_CONFIGURE'}, result => {
    if (chrome.runtime.lastError || !result?.ok || result.autoCapitalize !== false) {
      state.a2AutoCapitalize = 'error';
      return;
    }
    chrome.storage.local.get({autoCapitalize:true}, items => {
      state.a2AutoCapitalize = chrome.runtime.lastError ? 'error' : String(items.autoCapitalize);
    });
  });
}

// Observe the real onInstalled migration, rather than racing an early
// content-side preference write against initial defaults. Test-only script,
// appended to the disposable copy after the original background modules.
function observeA2FixtureMigration(origin, choice) {
  let migration, configured;
  const original = migrateInstalledSettings;
  migrateInstalledSettings = function(...args) {
    const actual = original.apply(this,args);
    migration = Promise.resolve(actual);
    migration.catch(()=>{});
    return actual;
  };
  async function configure() {
    for(let i=0;i<80 && !migration;i++) await new Promise(resolve=>setTimeout(resolve,100));
    if(!migration) throw Error('A2 actual install migration not observed');
    await migration;
    await persistVerifiedProfilePatch({...choice, autoCapitalize:false});
    const stored = await readProfileStorage({autoCapitalize:true});
    if(stored.autoCapitalize !== false) throw Error('A2 fixture preference readback mismatch');
    return {ok:true,autoCapitalize:false};
  }
  chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
    if (message?.type !== 'T9_A2_FIXTURE_CONFIGURE' || !sender?.tab) return false;
    try { if(new URL(sender.url || sender.tab.url).origin !== origin) return false; }
    catch (_) { return false; }
    configured ||= configure();
    configured.then(sendResponse,error=>{
      console.error('A2 fixture setup failed:',String(error.message||error));
      sendResponse({ok:false});
    });
    return true;
  });
}

async function firefoxProfile(baseUrl, privateMode, tmp, run) {
  const dir = path.join(tmp, 'addon'), profile = path.join(tmp, 'profile');
  await fs.mkdir(profile);
  await fs.cp(process.env.T9_FIREFOX_DIST || path.join(root,'dist/firefox'), dir, {recursive:true});
  const manifest = JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8'));
  manifest.content_scripts[0].js.unshift('probe.js');
  manifest.background.scripts.push('a2-fixture-background.js');
  // Private-only Firefox cannot grant consent. Use a disposable returning
  // profile with an explicit synthetic choice including private processing.
  await fs.writeFile(path.join(dir,'a2-fixture-background.js'),'('+observeA2FixtureMigration.toString()+')('+JSON.stringify(baseUrl)+','+JSON.stringify(require('../helpers/disclosure').accepted())+');');
  await fs.writeFile(path.join(dir,'manifest.json'), JSON.stringify(manifest));
  await fs.writeFile(path.join(dir,'probe.js'),
    'if(location.origin===' + JSON.stringify(baseUrl) + '){(' + observeMessages.toString() + ')();(' + configureA2Case.toString() + ')();}');
  await fs.writeFile(path.join(profile,'extension-preferences.json'), JSON.stringify({
    [manifest.browser_specific_settings.gecko.id]:{permissions:['internal:privateBrowsingAllowed'], origins:[], data_collection:[]}
  }));
  await fs.writeFile(path.join(profile,'user.js'), 'user_pref("browser.privatebrowsing.autostart",' + privateMode + ');');
  const child = spawn(process.env.T9_FIREFOX_ESR_PATH || firefox.executablePath(),
    ['-headless','-no-remote','-profile',profile,'--remote-debugging-port=0','about:blank'],
    {env:{...process.env,HOME:tmp},stdio:['ignore','ignore','pipe']});
  let ws;
  const exited = once(child,'exit');
  try {
    const endpoint = await Promise.race([
      exited.then(()=>{throw Error('Firefox exited during startup');}),
      new Promise((resolve,reject)=>{
        const timer = setTimeout(()=>reject(Error('Firefox BiDi startup timeout')),30000);
        timer.unref();
        child.stderr.on('data', data=>{
          const match = /WebDriver BiDi listening on (ws:\/\/127\.0\.0\.1:\d+)/.exec(String(data));
          if (match) { clearTimeout(timer); resolve(match[1]); }
        });
      })
    ]);
    ws = new WebSocket(endpoint + '/session');
    await once(ws,'open',{signal:AbortSignal.timeout(10000)});
    let serial = 0;
    async function send(method, params) {
      const id = ++serial;
      ws.send(JSON.stringify({id,method,params}));
      const [event] = await once(ws,'message',{signal:AbortSignal.timeout(30000)});
      const reply = JSON.parse(event.data);
      assert.equal(reply.id,id);
      assert.equal(reply.type,'success',event.data);
      return reply.result;
    }
    const session = await send('session.new',{capabilities:{}});
    console.log('Firefox',session.capabilities.browserVersion,{privateMode});
    const {context} = (await send('browsingContext.getTree',{})).contexts[0];
    await send('webExtension.install',{extensionData:{type:'path',path:dir}});
    const tree = () => send('browsingContext.getTree',{});
    if (!privateMode) {
      // Avoid navigating while the install UI is taking focus.
      for (let n=0;n<100;n++) {
        const tab=(await tree()).contexts.find(t=>t.url.endsWith('/options.html#disclosure'));
        if (tab) { await send('browsingContext.close',{context:tab.context}); break; }
        await wait(100);
      }
    }
    async function evaluate(expression, id=context) {
      const reply = await send('script.evaluate',{target:{context:id},expression:'JSON.stringify('+expression+')',awaitPromise:true});
      assert(!reply.exceptionDetails,reply.exceptionDetails?.text);
      return reply.result.value && JSON.parse(reply.result.value);
    }
    await run({
      evaluate,
      async goto(url) {
        await send('browsingContext.navigate',{context,url,wait:'complete'});
        // The extension-owned disclosure tab may have taken focus.
        await send('browsingContext.activate',{context});
        // document_idle can run after BiDi reports navigation complete.
        let mode, capitalization;
        for (let i=0; i<80 && (mode===undefined || capitalization!=='false'); i++) {
          await wait(100);
          [mode, capitalization] = await evaluate('[document.documentElement.dataset.privateMode ?? null,document.documentElement.dataset.a2AutoCapitalize ?? null]');
          if (mode===null) mode=undefined;
          if (capitalization==='error') throw Error('A2 lowercase fixture preference write/read failed');
        }
        await send('browsingContext.activate',{context});
        assert.equal(mode,String(privateMode),'content probe must run in the requested profile');
        assert.equal(capitalization,'false','A2 lowercase fixture preference confirmed by actual storage');
      },
      async clickEditor() {
        const [x,y] = await evaluate(`(()=>{
          const r=document.getElementById('editor').getBoundingClientRect();
          return [Math.floor(r.x+15),Math.floor(r.y+12)];
        })()`);
        await send('input.performActions',{context,actions:[{
          type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},
          actions:[{type:'pointerMove',x,y},{type:'pointerDown',button:0},{type:'pointerUp',button:0}]
        }]});
      },
      async type(text) {
        const actions = Array.from(text).flatMap(value=>[{type:'keyDown',value},{type:'keyUp',value},{type:'pause',duration:50}]);
        await send('input.performActions',{context,actions:[{type:'key',id:'keys',actions}]});
      },
      async checkRenderer(visible) {
        const frame = (await tree()).contexts[0].children.find(f=>
          f.url.startsWith('moz-extension://') && f.url.endsWith('/privacy-display.html'));
        assert(frame,'extension renderer');
        const text = await evaluate('[document.getElementById("t9-private-view").textContent,document.getElementById("t9-private-announcement").textContent]',frame.context);
        if (visible) assert(text[0].length,'painted Ghost');
        else assert.deepEqual(text,['',''],'stale renderer text or announcement');
      }
    });
  } finally {
    ws?.close();
    if (child.exitCode === null) child.kill();
    await exited;
  }
}

async function chromiumDOM(privateMode, tmp, run) {
  const normal = await chromium.launchPersistentContext(tmp,{executablePath:process.env.T9_CHROMIUM_PATH});
  try {
    const context = privateMode ? await normal.browser().newContext() : normal;
    const page = await context.newPage();
    console.log('Chromium DOM only',normal.browser().version(),{privateMode});
    await run({
      evaluate: expression=>page.evaluate(expression),
      clickEditor: ()=>page.click('#editor'),
      type: text=>page.keyboard.type(text,{delay:50}),
      async goto(url) {
        await page.goto(url);
        await page.evaluate(()=>{
          window.chrome.runtime = {getURL:()=>'',sendMessage:(msg,cb)=>cb(msg.type === 'T9_DISCLOSURE_STATE' ? {ok:true,active:true,token:'synthetic',page:true} : {ok:true,suggestions:[]})};
          window.chrome.storage = {local:{get:(defaults,cb)=>cb({...defaults,popupDelayMs:0,learningEnabled:true,sessionVocabulary:true})},
            onChanged:{addListener(){}}};
        });
        await page.evaluate(observeMessages);
        for (const file of ['languages.js','settings.js','emoji.js','content.js']) {
          await page.addScriptTag({path:path.join(root,file)});
        }
      }
    });
  } finally { await normal.close(); }
}

async function exercise({goto,evaluate,type,clickEditor,checkRenderer}, baseUrl) {
  const count = key=>evaluate('Number(document.documentElement.dataset.' + key + ')');
  const ghost = () => evaluate(`(()=>{
    const shadow=document.getElementById('ru-t9-extension-host')?.shadowRoot;
    const popup=shadow?.querySelector('.t9-popup');
    return !!(popup?.classList.contains('is-open') && popup.dataset.layout==='ghost' &&
      popup.dataset.t9PrivacyReady==='true' && shadow.querySelector('.t9-private-display')?.style.visibility==='visible');
  })()`);
  async function positive(previous) {
    for (let i=0; i<80; i++) {
      if (await count('queries') > previous && (!checkRenderer || await ghost())) {
        if (checkRenderer) await checkRenderer(true);
        assert.equal(await evaluate('document.documentElement.dataset.leak'),undefined);
        return;
      }
      await wait(100);
    }
    throw Error('Missing fresh query or visible Ghost at ' + await evaluate('location.pathname'));
  }
  async function protectedInput(text) {
    await wait(250);
    assert(!await ghost());
    if (checkRenderer) await checkRenderer(false);
    const before = await count('lexical');
    await type(text);
    await wait(300);
    assert.equal(await count('lexical'),before,'protected edit sent a message');
    assert(!await ghost());
  }
  await goto(baseUrl+'/textarea.html');
  await evaluate(`(()=>{
    document.body.insertAdjacentHTML('beforeend',
      '<span name="api_token">syntheticprivatepage syntheticprivatepage</span>' +
      '<div id="wrap"><span id="caption">Message</span><input aria-labelledby="caption" style="width:450px"></div>');
    document.querySelector('#wrap input').focus();
  })()`);
  await wait(350);
  await type('прогр');
  await positive(0);
  const cases = [
    ['name','api_token'], ['id','ssn'], ['name','recovery_code'], ['aria-label','Password'],
    ['placeholder','пароль'], ['autocomplete','tel'], ['autocomplete','street-address'],
    ['inputmode','email'], ['aria-placeholder','Код восстановления'],
    ['parent','profile_recovery_code'], ['label','Password']
  ];
  for (const [key,value] of cases) {
    const change = v=>evaluate(`(()=>{
      const el=document.querySelector('#wrap input'), k=${JSON.stringify(key)}, v=${JSON.stringify(v)};
      if (k==='label') document.getElementById('caption').textContent=v||'Message';
      else if (k==='parent') el.parentElement.setAttribute('name',v);
      else el.setAttribute(k,v);
    })()`);
    await change(value);
    await protectedInput('x ');
    const previous = await count('queries');
    await evaluate("document.querySelector('#wrap input').value=''");
    await change('');
    await type('прогр');
    await positive(previous);
  }
  console.log('[PASS]',cases.length,'sensitive transitions and recovery');

  for (const kind of ['prosemirror','quill','react','slate']) {
    await goto(baseUrl+'/'+kind+'.html');
    await clickEditor();
    await evaluate(`(()=>{
      const editor=document.getElementById('editor');
      editor.setAttribute('aria-label','Сообщение / Message / メッセージ');
      if (window.__pmView) window.__pmView.focus(); else editor.focus();
    })()`);
    await wait(400);
    const verify = async expected=>{
      const state = await evaluate('('+readModel.toString()+')('+JSON.stringify(kind)+')');
      assert.deepEqual([state.dom,state.model,state.submitted], Array(3).fill(expected),kind);
    };
    await type('прогр');
    await wait(350);
    await verify('прогр');
    // Slate consumes beforeinput and may never dispatch input. Exercise
    // the same explicit post-render preview refresh on BOTH sides of A2.
    const refresh = async()=>{
      if (kind==='slate') await evaluate(`document.getElementById('editor').dispatchEvent(
        new InputEvent('input',{bubbles:true,inputType:'insertText'}))`);
    };
    await refresh();
    await positive(0);
    await evaluate("document.getElementById('editor').setAttribute('aria-label','Password')");
    await protectedInput('а ');
    const before = await count('lexical');
    await refresh();
    await wait(250);
    assert.equal(await count('lexical'),before);
    await verify('програ ');
    console.log('[PASS]',kind,'DOM/model/submission',kind==='slate'?'with explicit preview refresh':'');
  }
}

async function main() {
  await buildFixtures();
  const {server,baseUrl} = await startStaticServer();
  try {
    for (const privateMode of [true,false]) {
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(),'t9-a2-'));
      let scenarioError;
      try {
        const run = browser=>exercise(browser,baseUrl);
        if (process.argv.includes('--chromium-dom')) await chromiumDOM(privateMode,tmp,run);
        else await firefoxProfile(baseUrl,privateMode,tmp,run);
      } catch (error) {
        scenarioError = error;
        throw error;
      } finally {
        // Windows Firefox subprocesses can hold SQLite WAL/SHM briefly after
        // the launcher exits. Retry only removal of the owned temp profile;
        // an eventual cleanup error still fails the test and cannot mask a
        // scenario failure. No assertion or scenario wait is changed.
        try { await fs.rm(tmp,{recursive:true,force:true,maxRetries:10,retryDelay:250}); }
        catch (cleanupError) {
          if (scenarioError) throw new AggregateError([scenarioError,cleanupError],'A2 scenario and disposable profile cleanup both failed');
          throw cleanupError;
        }
      }
    }
  } finally { server.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
