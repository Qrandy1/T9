'use strict';

const {firefox} = require('playwright');
const {once} = require('node:events');
const net = require('node:net');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// Playwright handles native keyboard input. Install the unpacked add-on
// in the same disposable profile via Firefox's WebDriver BiDi endpoint.
async function launchFirefox(path, {fresh = false, profile = ''} = {}) {
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const {port} = listener.address();
  listener.close();
  const context = await firefox.launchPersistentContext(profile, {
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
      }
      await send(1, 'session.new', {capabilities: {}});
      await send(2, 'webExtension.install', {extensionData: {type: 'path', path}});
    } finally { ws.close(); }
    if (!fresh) await require('./consent_fixture').consent(context);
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

module.exports = {launchFirefox, withFirefoxSettings};
