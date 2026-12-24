'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { firefox } = require('playwright');
const { prepare, inspect, verify, seed, stale } = require('./stage20_profile_migration');

async function session(oldBuild, candidate, stages, profile, snapshot) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 't9-stage20-ff-'));
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  listener.close();
  let context, ws, receive;
  // Playwright has no worker.evaluate for Firefox extension backgrounds.
  // Return only the synthetic fixture and observations over loopback.
  const server = http.createServer((req, res) => {
    if (!receive || req.method !== 'POST' || req.url !== '/report') {
      res.writeHead(404).end();
      return;
    }
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 65536) req.destroy(); });
    req.on('end', () => { res.end('ok'); receive(data); });
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/report';
    context = await firefox.launchPersistentContext(profile, { args: ['--remote-debugging-port=' + port] });
    ws = new WebSocket('ws://127.0.0.1:' + port + '/session');
    await once(ws, 'open');
    let sequence = 0;
    async function send(method, params) {
      ws.send(JSON.stringify({ id: ++sequence, method, params }));
      const [message] = await once(ws, 'message', { signal: AbortSignal.timeout(30000) });
      const reply = JSON.parse(message.data);
      assert.equal(reply.id, sequence);
      assert.equal(reply.type, 'success', message.data);
      return reply.result;
    }
    const { capabilities } = await send('session.new', { capabilities: {} });
    console.log('Firefox', capabilities.browserVersion);
    let id;
    for (const [stage, version, previous] of stages) {
      const dir = path.join(temp, stage);
      prepare(stage === 'old' ? oldBuild : candidate, dir, stage, version);
      fs.appendFileSync(path.join(dir, 'background.js'),
        '\n;(' + inspect.toString() + ')(' + JSON.stringify({ seed, stale }) + ')' +
        '.catch(e => ({failure: String(e), stack: e.stack})).then(data => fetch(' +
        JSON.stringify(endpoint) + ', {method: "POST", body: JSON.stringify(data)}));\n');
      const report = new Promise(resolve => { receive = resolve; });
      const { extension } = await send('webExtension.install', { extensionData: { type: 'path', path: dir } });
      if (!id) id = extension;
      assert.equal(extension, id);
      assert.equal(id, 'ru-t9@dev.local');
      let timer;
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('No Firefox report for ' + stage)), 60000);
        });
        const result = JSON.parse(await Promise.race([report, timeout]));
        assert(!result.failure, result.failure + '\n' + result.stack);
        assert.equal(result.stage, stage);
        verify(result, id, version, previous, snapshot);
        if (stage === 'update') snapshot = result.data;
      } finally { clearTimeout(timer); }
    }
    return snapshot;
  } finally {
    ws?.close();
    server.close();
    if (context) await context.close();
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function run(oldBuild, candidate) {
  await session(oldBuild, candidate, [['clean', '0.9.9']], '');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 't9-stage20-ff-restart-'));
  try {
    const snapshot = await session(oldBuild, candidate, [
      ['old', '0.9.9'], ['update', '0.9.10', '0.9.9'], ['repeat', '0.9.11', '0.9.10']
    ], profile);
    assert(snapshot);
    await session(oldBuild, candidate, [['restart', '0.9.11']], profile, snapshot);
    console.log('PASS Firefox restart');
  } finally { fs.rmSync(profile,{ recursive: true, force: true, maxRetries: 5 }); }
}

run(...process.argv.slice(2)).catch(err => { console.error(err); process.exitCode = 1; });
