'use strict';

const {firefox} = require('playwright');
const {once} = require('node:events');
const net = require('node:net');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function confirmFirefoxConsent(send) {
  // Juggler may omit extension tabs from context.pages(). Use the
  // install session to operate the actual extension UI instead.
  let clicked = false;
  for (let attempt=0; attempt<150; attempt++) {
    await new Promise(resolve=>setTimeout(resolve,100));
    const {contexts} = await send('browsingContext.getTree',{});
    const tab = contexts.find(p=>/^moz-extension:.*\/options\.html#disclosure$/.test(p.url));
    if (!tab) continue;
    const target = {context:tab.context};
    const result = await send('script.evaluate',{target,awaitPromise:true,expression:clicked
      ? `browser.runtime.sendMessage({type:'T9_DISCLOSURE_STATE'}).then(s=>
          s.mode==='personal' && s.active && s.page && s.privateWindows && s.expected)`
      : `(()=>{
          if(!document.querySelector('#disclosure-basic:enabled')) return false;
          document.querySelector('#disclosure-context').click();
          document.querySelector('#disclosure-incognito').click();
          document.querySelector('#disclosure-personal').click();
          return true;
        })()`});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    if (!result.result.value) continue;
    if (!clicked) { clicked=true; continue; }
    await send('browsingContext.close',target);
    return result.result.value;
  }
  throw Error('Firefox disclosure not confirmed');
}

// Playwright handles native keyboard input. Install the unpacked add-on
// in the same disposable profile via Firefox's WebDriver BiDi endpoint.
async function launchFirefox(path, {fresh = false, profile = ''} = {}) {
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const {port} = listener.address();
  listener.close();
  const context = await firefox.launchPersistentContext(profile, {
    env: {...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'},
    args: ['--remote-debugging-port=' + port]
  });
  try {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/session');
    try {
      await once(ws, 'open');
      async function send(id, method, params) {
        ws.send(JSON.stringify({id, method, params}));
        const [message] = await once(ws, 'message', {signal: AbortSignal.timeout(15000)});
        const reply = JSON.parse(message.data);
        if (reply.type !== 'success') throw new Error(message.data);
        return reply.result;
      }
      await send(1, 'session.new', {capabilities: {}});
      await send(2, 'webExtension.install', {extensionData: {type: 'path', path}});
      if (!fresh) {
        let id = 2;
        await confirmFirefoxConsent((method,params)=>send(++id,method,params));
      }
    } finally { ws.close(); }
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}
// Firefox lacks Chromium's serviceWorker.evaluate. Seed disposable profiles
// through the temporary add-on without editing the distribution or manifests.
async function withFirefoxSettings(extensionDir, settings, run, launch = launchFirefox) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 't9-test-'));
  let context;
  try {
    await fs.cp(extensionDir, dir, {recursive: true});
    await fs.appendFile(path.join(dir, 'background.js'),
      '\nbrowser.storage.local.set(' + JSON.stringify(settings) + ');\n');
    context = await launch(dir);
    await run(context);
  } finally {
    try {
      if (context) await context.close();
    } finally { await fs.rm(dir, {recursive: true, force: true}); }
  }
}

module.exports = {launchFirefox, withFirefoxSettings, confirmFirefoxConsent};
