'use strict';

// Broader sensitivity check. Vary positions, directions and the second
// replacement independently of the original 50-word fixed-key test.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.resolve(process.argv[2] || path.join(__dirname, '../../..'));
const {createRuntimeEnv} = require(path.join(root, 'research/autocorrect-quality/benchmark'));
const rows = ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю'];
const keys = rows.join('');
let seed = 177;
function pick(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor(n * seed / 4294967296);
}
function mutate(word) {
  const chars = [...word];
  const i = pick(word.length);
  const j = (i + 1 + pick(word.length - 1)) % word.length;
  const row = rows.find(r => r.includes(chars[i]));
  const pos = row.indexOf(chars[i]);
  const dir = pick(2) ? 1 : -1;
  chars[i] = row[pos + dir] || row[pos - dir];
  chars[j] = keys[(keys.indexOf(chars[j]) + 1 + pick(keys.length - 1)) % keys.length];
  return chars.join('');
}

async function run() {
  const {send} = createRuntimeEnv('normal');
  if (!(await send({type: 'T9_STATS', waitSymSpell: true}))?.ok) throw Error('Initialization failed');
  const words = zlib.gunzipSync(fs.readFileSync(path.join(root, 'data/ru_dict.txt.gz'))).toString()
    .split('\n').map(line => line.split(' ')[0].replace(/ё/g, 'е')).filter(word => /^[а-я]{5,8}$/.test(word));
  const counts = {correct: 0, wrong: 0, skip: 0};
  for (let i = 0; i < 1000; i++) {
    const expected = words[3 * i];
    const word = mutate(expected);
    const res = await send({type: 'T9_AUTOCORRECT', word});
    if (!res?.ok) throw Error(word);
    const actual = res.autocorrect?.replace(/ё/g, 'е') || word;
    if (actual === expected) counts.correct++;
    else if (actual === word) counts.skip++;
    else counts.wrong++;
    if (process.argv.includes('--verbose')) console.log(expected, word, actual);
  }
  console.log(counts);
}
run().catch(err => { console.error(err); process.exitCode = 1; });
