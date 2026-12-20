'use strict';

const {firefox} = require('playwright');
const {once} = require('node:events');
const net = require('node:net');

// Playwright handles native keyboard input. Install the unpacked add-on
// in the same disposable profile via Firefox's WebDriver BiDi endpoint.
async function launchFirefox(path) {
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const {port} = listener.address();
  listener.close();
  const context = await firefox.launchPersistentContext('', {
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
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}
module.exports = {launchFirefox};
