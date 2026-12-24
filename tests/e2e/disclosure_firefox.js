'use strict';

const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {firefox} = require('playwright');
const assert = require('node:assert/strict');

// Native WebDriver BiDi works with both Playwright Firefox and Firefox ESR.
// One outstanding command at a time, no event subscriptions.
async function launch(profile) {
  const child = spawn(process.env.T9_FIREFOX_ESR_PATH || firefox.executablePath(),
    ['-headless','-no-remote','-profile',profile,'--remote-debugging-port=0','about:blank'],
    // Firefox 162 requires explicit driver access to the disposable
    // moz-extension options tab. Never use a user's browser profile.
    {env:{...process.env,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'},stdio:['ignore','ignore','pipe']});
  let ws, serial = 0;
  const exited = once(child, 'exit');
  async function send(method, params = {}) {
    const id = ++serial;
    ws.send(JSON.stringify({id, method, params}));
    const [event] = await once(ws,'message',{signal:AbortSignal.timeout(30000)})
      .catch(error=>{throw Error('BiDi command '+id+' '+method+' failed',{cause:error});});
    const reply = JSON.parse(event.data);
    assert.equal(reply.id,id);
    assert.equal(reply.type,'success',event.data);
    return reply.result;
  }
  async function close() {
    if (ws?.readyState === 1) await send('browser.close').catch(() => {});
    ws?.close();
    if (child.exitCode === null) {
      await Promise.race([exited,new Promise(r=>setTimeout(r,3000).unref())]);
      if (child.exitCode === null) child.kill();
    }
    await exited;
  }
  try {
    const endpoint = await Promise.race([
      exited.then(()=>{throw Error('Firefox exited during startup');}),
      new Promise((resolve,reject)=>{
        setTimeout(()=>reject(Error('Firefox BiDi startup timeout')),30000).unref();
        child.stderr.on('data', data=>{
          const match = /WebDriver BiDi listening on (ws:\/\/127\.0\.0\.1:\d+)/.exec(String(data));
          if (match) resolve(match[1]);
        });
      })
    ]);
    ws = new WebSocket(endpoint + '/session');
    await once(ws,'open',{signal:AbortSignal.timeout(10000)});
    const {capabilities} = await send('session.new',{capabilities:{}});
    console.log('Firefox',capabilities.browserVersion);
    return {send, close, install:path=>send('webExtension.install',{extensionData:{type:'path',path}})};
  } catch (e) { await close(); throw e; }
}

module.exports = {launch};
