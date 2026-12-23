'use strict';

// Synthetic sensitivity check, separate from the hand-labelled panel.
// Optional argument: repository root of the revision to measure.
const path = require('node:path');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '../../..');
const {createRuntimeEnv} = require(path.join(root, 'research/autocorrect-quality/benchmark'));
const words = [
  'зеркало лампа мышка кружка чайник домик машина ракета книга письмо',
  'свеча ветер поезд завтрак журнал палатка семья облако молния пламя',
  'карман речка город стакан парус тетрадь обложка яблоко радуга деньги',
  'кошка кошелёк одежда звезда музыка солнце колесо страна сосна мостик',
  'ворота яблоня берёза камень футбол песок лопата капля песня камин'
].join(' ').replace(/ё/g, 'е').split(' ');
const rows = ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю'];

function adjacent(word, i) {
  const row = rows.find(keys => keys.includes(word[i]));
  const pos = row.indexOf(word[i]);
  return word.slice(0, i) + (row[pos + 1] || row[pos - 1]) + word.slice(i + 1);
}

async function run() {
  const {send} = createRuntimeEnv('normal');
  const stats = await send({type: 'T9_STATS', waitSymSpell: true});
  if (!stats?.ok) throw new Error('Initialization failed');
  for (const test of ['clean', 'single', 'double', 'fixedKey']) {
    const counts = {correct: 0, wrong: 0, skip: 0};
    for (const expected of words) {
      let word = test === 'clean' ? expected : adjacent(expected, 1);
      if (test === 'double') word = adjacent(word, word.length - 2);
      if (test === 'fixedKey') {
        word = word.slice(0, -2) + (word.at(-2) === 'ж' ? 'ф' : 'ж') + word.at(-1);
      }
      const result = await send({type: 'T9_AUTOCORRECT', word});
      if (!result?.ok) throw new Error(word);
      const actual = result.autocorrect?.replace(/ё/g, 'е') || word;
      if (actual === expected) counts.correct++;
      else if (actual === word) counts.skip++;
      else counts.wrong++;
    }
    console.log(test, counts);
  }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
