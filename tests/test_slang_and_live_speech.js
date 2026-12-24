const fs = require('fs');
const path = require('path');
const { EXTENSION_BASE, ADMIN_UI } = require('./helpers/mock_sender');
const vm = require('vm');
const assert = require('assert');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');

async function run() {
  // 1. Validate data/slang_dict.json directly (>= 3500 forms, 0 benchmark collisions)
  const slangRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'slang_dict.json'), 'utf8'));
  const ruList = Array.isArray(slangRaw.ru) ? slangRaw.ru : [];
  const enList = Array.isArray(slangRaw.en) ? slangRaw.en : [];
  assert(ruList.length + enList.length >= 3500, `Expected >= 3500 slang forms, got ${ruList.length + enList.length}`);

  const bmText = fs.readFileSync(path.join(ROOT, 'scripts', 'benchmark.js'), 'utf8');
  const typoWords = new Set([...bmText.matchAll(/\{\s*word:\s*'([^']+)'/g)].map((m) => m[1].toLowerCase()));
  const allSlangSet = new Set([...ruList, ...enList]);
  for (const tw of typoWords) {
    assert(!allSlangSet.has(tw), `Benchmark typo "${tw}" must never be in slang_dict.json`);
  }
  console.log(`✓ slang_dict.json validated: ${allSlangSet.size} forms (RU ${ruList.length}, EN ${enList.length}), 0 typo collisions`);

  // 2. Boot real background SW in VM sandbox
  const storageData = { ...require('./helpers/disclosure').accepted(), protectSlang: true, yoMode: 'force', aggressiveness: 'normal' };
  const listeners = [];
  const storageListeners = [];
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  const chrome = {
    runtime: {
      lastError: null,
      getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(ROOT, rel),
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: { addListener() {} }
    },
    storage: {
      local: {
        get(defaults, cb) {
          const out = {};
          for (const k of Object.keys(defaults || {})) {
            out[k] = k in storageData ? clone(storageData[k]) : clone(defaults[k]);
          }
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          const changes = {};
          for (const k of Object.keys(items)) {
            changes[k] = { oldValue: clone(storageData[k]), newValue: clone(items[k]) };
            storageData[k] = clone(items[k]);
          }
          for (const fn of storageListeners) fn(clone(changes), 'local');
          if (cb) cb();
          return Promise.resolve();
        }
      },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    }
  };

  const sandbox = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    chrome,
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  const send = (msg, sender = {}) =>
    new Promise((resolve, reject) => {
      let done = false;
      const finish = (resp) => { if (!done) { done = true; resolve(resp); } };
      let handled = false;
      for (const fn of listeners) {
        if (fn(require('./helpers/disclosure').editorMessage(storageData, msg), sender, finish) === true) handled = true;
      }
      if (!handled && !done) reject(new Error('Unhandled message ' + msg.type));
    });

  await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);

  const auto = (word, opts = {}) =>
    send({
      type: 'T9_AUTOCORRECT',
      word,
      allowTypos: true,
      allowLayout: true,
      yoMode: 'force',
      ...opts
    });

  // 3. Protect declined/conjugated RU & EN slang forms
  const protectedSlangWords = [
    // Conversational + declined
    'щас', 'чел', 'челик', 'изи', 'жиза', 'вайбово', 'вайбовый', 'имбовый', 'имбовых',
    'кринжанул', 'кринжанули', 'рофлишь', 'рофлили', 'душнит', 'душнилу', 'зачиллить',
    'скуфом', 'скуфы', 'альтушку', 'пруфы', 'пруфов', 'заскамили', 'зашквар',
    // IT / dev
    'пофиксил', 'задеплоили', 'заапрувил', 'закоммитил', 'ребейзить', 'отревьюил', 'бэкендом',
    // Gaming
    'понерфили', 'залутал', 'забанили', 'нафармил', 'скрафтил', 'респавн',
    // EN slang / dev
    'idk', 'tbh', 'ngl', 'btw', 'nvm', 'lmao', 'bruh', 'vibing', 'goated', 'lgtm', 'monorepo'
  ];

  for (const word of protectedSlangWords) {
    const r = await auto(word, { protectSlang: true });
    assert.strictEqual(r.autocorrect, null, `Slang "${word}" was wrongly fixed to "${r.autocorrect}" (reason=${r.autocorrectReason})`);
  }
  console.log(`✓ All ${protectedSlangWords.length} inflected RU/EN slang words protected with protectSlang=true`);

  // 4. Laughter & interjections protected, while stuck-key typos STILL work
  for (const laugh of ['ахаха', 'ахахах', 'ахахаха', 'пхахах', 'хехехе', 'хихих', 'пффф', 'хммм', 'мммм', 'бррр', 'тссс', 'hahaha', 'hehehe', 'hmmm']) {
    const r = await auto(laugh, { protectSlang: true });
    assert.strictEqual(r.autocorrect, null, `Laughter/interjection "${laugh}" was wrongly fixed to "${r.autocorrect}"`);
  }
  for (const [typo, exp] of [['привввет', 'привет'], ['даааа', 'да'], ['нееет', 'нет'], ['очееень', 'очень'], ['hellooo', 'hello']]) {
    const r = await auto(typo, { protectSlang: true });
    assert.strictEqual(r.autocorrect, exp, `Stuck-key typo "${typo}" must still fix to "${exp}", got "${r.autocorrect}"`);
  }
  console.log('✓ Laughter/interjection protection passed without regressing stuck-key typos');

  // 5. Layer 2: Brand-new unseen short words with only distant non-adjacent neighbors must NOT auto-replace
  for (const unseen of ['зрум', 'блямс', 'тюбз', 'вайз', 'флук']) {
    const r = await auto(unseen, { protectSlang: true, aggressiveness: 'normal' });
    assert.strictEqual(r.autocorrect, null, `Unseen slang-like "${unseen}" was force-replaced with "${r.autocorrect}"`);
  }
  console.log('✓ Unseen 4-5 char slang-like distant-substitution guard passed');

  // 17.6-B DEV. The same contexts must work with empty and full learning tables.
  const keep = [
    'ответить чатботу', 'через маркетплейсы', 'включая аутлеты', 'мало времени',
    'мы пофиксили', 'вижу Сашу', 'сегодня завтра', 'мы рофлили', 'новые чатботы',
    'купить ремни', 'тестирую Telegram', 'напишу Марине', 'на маркетплейсе',
    'через аутлеты', 'проверю чатбота', 'приду вовремя'
  ];
  const fix = [
    ['мало времни', 'времени'], ['приеду затвра', 'завтра'], ['отправь првиет', 'привет'],
    ['надо сдеалть', 'сделать'], ['здесь сегдоня', 'сегодня'], ['отправил сообщние', 'сообщение'],
    ['уже вобщем', 'в общем'], ['я незнаю', 'не знаю'], ['работаю вчате', 'в чате']
  ];
  async function checkPairs() {
    for (const [phrase, expected] of [...keep.map(s => [s, null]), ...fix]) {
      const [prevWord, word] = phrase.split(' ');
      const result = await auto(word, {prevWord, protectSlang: true});
      assert.strictEqual(result.autocorrect, expected, phrase + ' → ' + result.autocorrect);
    }
  }
  await checkPairs();
  const token = i => 'word' + String.fromCharCode(97 + Math.floor(i / 676), 97 + Math.floor(i / 26) % 26, 97 + i % 26);
  for (let i = 0; i < 2000; i++) {
    assert(ctx.recordBigramPair(token(i), 'next'));
    if (i < 1500) assert(ctx.recordTrigramTriple('first', token(i), 'next'));
  }
  ctx.recordBigramPair(token(0), 'next');
  ctx.recordTrigramTriple('first', token(0), 'next');
  // Identical timestamps are possible on fast machines. Explicit ages make eviction deterministic.
  vm.runInContext(`
    for (const map of [flatBigrams, flatTrigrams]) {
      const entries = map.values();
      entries.next().value.updatedAt = 1;
      entries.next().value.updatedAt = 2;
    }
  `, ctx);
  ctx.recordBigramPair('fresh', 'next');
  ctx.recordTrigramTriple('first', 'fresh', 'next');
  for (const [rows, limit, index] of [[ctx.serializeBigrams(), 2000, 0], [ctx.serializeTrigrams(), 1500, 1]]) {
    assert.strictEqual(rows.length, limit);
    assert(rows.some(row => row[index] === token(0) && row.at(-2) === 2));
    assert(!rows.some(row => row[index] === token(1)));
    assert(rows.some(row => row[index] === 'fresh'));
  }
  vm.runInContext('invalidateQueryCache()', ctx);
  await checkPairs();
  console.log('✓ 17.6-B DEV: 0/16 false positives, 9/9 corrections with empty and full context; eviction verified');

  // 6. Dynamic toggle: protectSlang=false lifts slang/laughter block immediately without index rebuild
  await chrome.storage.local.set({ protectSlang: false });
  const offLaugh = await auto('ахахах', { protectSlang: false });
  const offTypoOrSlang = await auto('хммм', { protectSlang: false });
  // At least one of these normally finds a closest dictionary neighbor once guard is disabled
  assert(
    offLaugh.autocorrect !== null || offTypoOrSlang.autocorrect !== null,
    'Disabling protectSlang should stop blocking slang/laughter heuristics dynamically'
  );
  console.log('✓ Dynamic protectSlang=false toggle verified');
}

run().catch((err) => {
  console.error('SLANG & LIVE SPEECH TEST FAILED:', err);
  process.exitCode = 1;
});
