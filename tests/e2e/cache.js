'use strict';

const assert = require('node:assert/strict');

async function cacheCases(context, worker) {
  const tabs = await Promise.all([context.newPage(), context.newPage()]);
  const failures = [];
  try {
    for (const tab of tabs) await tab.goto(new URL('icons/icon-48.png', worker.url()).href);
    const send = async (tab, message) => {
      const result = await tab.evaluate(async m => {
        const {token} = await chrome.runtime.sendMessage({type:'T9_DISCLOSURE_STATE'});
        return chrome.runtime.sendMessage({...m,disclosureToken:token});
      }, {...message, waitSymSpell: true});
      assert.ok(result.ok);
      const {autocorrect, prevReplacement, replacePrevWord, suggestions, autocorrectReason} = result;
      return {autocorrect, prevReplacement, replacePrevWord, suggestions, autocorrectReason};
    };
    const auto = (word, prevWord, prev2Word) => ({type: 'T9_AUTOCORRECT', word, prevWord, prev2Word});
    const session = (count, isProper) => ({type: 'T9_QUERY', prefix: 'кер', limit: 5,
      sessionWords: [{word: 'керметизм', count: 2}, {word: 'керминатор', count, isProper}]});
    const clear = () => worker.evaluate(() => queryCache.clear());
    for (const [name, a, b] of [
      ['d', auto('доме', 'd'), auto('доме', 'D')],
      ['yt', auto('знаю', 'yt', 'я'), auto('знаю', 'YT', 'я')],
      ['autoYo', {...auto('ежик'), autoYo: true}, {...auto('ежик'), autoYo: false}],
      ['count', session(1, false), session(15, false)],
      ['isProper', session(1, false), session(1, true)]
    ]) {
      for (const [first, second] of [[a, b], [b, a]]) {
        await clear();
        const initial = await send(tabs[0], first);
        const warm = await send(tabs[1], second);
        await clear();
        const fresh = await send(tabs[1], second);
        assert.notDeepEqual(initial, fresh, 'ineffective cache fixture ' + name);
        try { assert.deepEqual(warm, fresh); }
        catch { failures.push(name); }
      }
    }
    assert.deepEqual(failures, []);
    console.log('[PASS] B4 two tabs, both orders, 5 cache pairs');
  } finally { await Promise.all(tabs.map(tab => tab.close())); }
}
module.exports = {cacheCases};
