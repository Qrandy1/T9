'use strict';

const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const {createRuntimeEnv} = require(path.join(root, 'research/autocorrect-quality/benchmark'));

async function run() {
  const {send} = createRuntimeEnv('normal');
  assert.ok((await send({type: 'T9_STATS', waitSymSpell: true})).ok);
  async function check(phrase, expected = null, options = {}) {
    const [word, prevWord, prev2Word, prev3Word] = phrase.split(' ').reverse();
    const res = await send({type: 'T9_AUTOCORRECT', word, prevWord, prev2Word, prev3Word, ...options});
    assert.ok(res?.ok, phrase);
    assert.equal(res.autocorrect || null, expected, phrase);
    assert.ok(!res.replacePrevWord && !res.prevReplacement, phrase);
  }

  for (const [word, expected] of [
    ['плдфрок', 'подарок'], ['снкржт', 'секрет'], ['влпржс', 'вопрос'],
    ['слкчье', 'случае'], ['плмньте', 'помните'], ['прввьла', 'правила']
  ]) await check(word, expected);
  await check('снкржт', null, {keyboardProximity: false});
  for (const phrase of [
    'мгистр', 'сбеал', 'выяанять', 'знаяил', 'процик райзен', 'прям гипер', 'с промтом', 'в дзшке',
    'сделать выводы', 'получить результаты', 'принять решения', 'играть роли', 'не принимать участия',
    'не иметь значения', 'не получить поддержки', 'не задать вопросов', 'в репке', 'в лсшке',
    'в дискордике', 'не будем задавать вопросов', 'удариться об пол', 'не стоит принимать участия'
  ]) await check(phrase);
  for (const phrase of [
    'CMake', 'rustup', 'uvicorn', 'zsh', 'ngrok', 'код на шарпе', 'он в конфе', 'наш фронтендер',
    'QBasic', 'PInvoke', 'RStudio', 'JMeter', 'GParted', 'ZBrush', 'QMake', 'OCaml',
    'swc', 'gdb', 'ldd', 'lsp', 'npx', 'xclip', 'dwm', 'xargs', 'pylint', 'pytest', 'wget',
    'axios', 'pygame', 'scipy', 'Django', 'Zotero', 'podman', 'Vite', 'Whisper', 'Gemma', 'Mixtral',
    'на рейве', 'на тайпе', 'мой бэкендер', 'в админке', 'в джире', 'опытный фулстекер'
  ]) await check(phrase);
  for (const [phrase, expected] of [
    ['HEllo', 'hello'], ['ПРивет', 'привет'], ['ghbdtn', 'привет'], ['recieve', 'receive'],
    ['thst', 'that'], ['teh', 'the'], ['tommorow', 'tomorrow'], ['в окен', 'окне'], ['на рбаоте', 'работе'],
    ['на рабте', 'работе'], ['в мсокве', 'москве']
  ]) await check(phrase, expected);
  console.log('✓ Technical names, inflections, case and genuine typos');
  console.log('✓ Two isolated substitutions and preservation of valid forms');
}
run().catch(err => { console.error(err); process.exitCode = 1; });
