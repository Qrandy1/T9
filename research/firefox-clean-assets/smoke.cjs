const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
const ctx = vm.createContext({settings: {emojiSuggestions: true}});
vm.runInContext(read('emoji.js'), ctx);
const map = ctx.RU_T9_EMOJI_MAP;
assert.ok(Object.isFrozen(map));
const ui = read('../../src/content/05_popup_ui.js');
const lookup = ui.match(/  function getEmojiForWord\(word\) \{[\s\S]*?\n  \}/);
assert.ok(lookup);
vm.runInContext('const EMOJI_MAP = globalThis.RU_T9_EMOJI_MAP;\n' + lookup[0], ctx);
const segmenter = new Intl.Segmenter('en', {granularity: 'grapheme'});
let count = 0;
for (const row of read('words.txt').trim().split(/\r?\n/)) {
  const [symbol, ...words] = row.split(' ');
  assert.equal([...segmenter.segment(symbol)].length, 1);
  assert.match(symbol, /\p{Extended_Pictographic}/u);
  assert.ok(words.some(w => /[а-яё]/u.test(w)) && words.some(w => /[a-z]/.test(w)));
  for (const word of words) {
    assert.equal(ctx.getEmojiForWord(' ' + word.toUpperCase() + ' '), symbol);
    assert.equal(ctx.getEmojiForWord(word.replaceAll('ё', 'е')), symbol);
    count++;
  }
}
assert.equal(Object.keys(map).length, count);
for (const input of ['', 'constructor', '__proto__', 'unmapped999']) assert.equal(ctx.getEmojiForWord(input), null);
ctx.settings.emojiSuggestions = false;
assert.equal(ctx.getEmojiForWord(Object.keys(map)[0]), null);
console.log('PASS', count, 'keys', new Set(Object.values(map)).size, 'symbols');
