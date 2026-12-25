'use strict';

// Usage: node research/reserve-autocorrect-evidence/test.js [--baseline]
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const baseline = process.argv.includes('--baseline');
const engineDir = 'src/engine';

// Read only the engine fragments and language definitions. Apply the candidate
// to disposable copies, never to the checkout or generated bundles.
function loadEngine() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 't9-evidence-'));
  try {
    const dir = path.join(temp, engineDir);
    fs.mkdirSync(dir, { recursive: true });
    const files = fs.readdirSync(path.join(root, engineDir)).filter(f => f.endsWith('.js')).sort();
    for (const f of files) fs.copyFileSync(path.join(root, engineDir, f), path.join(dir, f));
    if (!baseline) {
      execFileSync('git', ['apply', '--no-index', '--whitespace=error', path.join(__dirname, 'acceptance.patch')],
        { cwd: temp, stdio: 'inherit' });
    }
    const sandbox = { performance, TextDecoder };
    const code = [path.join(root, 'languages.js'), ...files.map(f => path.join(dir, f))]
      .map(f => fs.readFileSync(f, 'utf8')).join('\n');
    vm.runInNewContext(code, sandbox);
    return sandbox;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

const sandbox = loadEngine();
const E = sandbox.T9_ENGINE;
const languages = sandbox.T9_LANGUAGE_REGISTRY.getActiveLanguages(['ru', 'en']);
function indexFor(entries) {
  const ids = new Map(entries.map(([w]) => [w, /^[a-z]/.test(w) ? 'en' : 'ru']));
  const index = E.buildSearchIndex(new Map(entries), languages, ids);
  index.activeLangSet = new Set(languages.map(l => l.id));
  return index;
}

// One regular noun paradigm, one adjective, no verbs. Use the real v1 parser.
function morphology(noun, adjective) {
  const strings = Buffer.from(['а,ы,е,у,ой,е,ы,,ам,ы,ами,ах', noun, adjective, '', ''].join('\0'));
  const header = Buffer.alloc(32);
  header.write('T9RM');
  header.writeUInt16LE(1, 4);
  header.writeUInt16LE(1, 6);
  header.writeInt32LE(1, 8);
  header.writeInt32LE(1, 12);
  header.writeInt32LE(strings.length, 24);
  const bytes = Buffer.concat([header, strings, Buffer.from([1, E.RU_GENDER_F, 0, 0, 0])]);
  const parsed = E.parseRuMorphBuffer(bytes);
  assert.ok(parsed);
  return parsed;
}

let checked = 0;
let failed = 0;
function check(name, input, entries, expected, { ctx = {}, opts = {}, visible = [], absent = [] } = {}) {
  const idx = indexFor(entries);
  const commit = E.queryAutocorrectOnly(idx, input, opts, ctx);
  const preview = E.querySuggestions(idx, input, 5, opts, ctx);
  checked++;
  try {
    for (const result of [commit, preview]) {
      assert.equal(result.ok, true);
      assert.equal(result.autocorrect, expected?.[0] ?? null);
      assert.equal(result.autocorrectReason, expected?.[1] ?? null);
    }
    for (const word of visible) assert.ok(preview.suggestions.includes(word), 'missing suggestion ' + word);
    for (const word of absent) assert.ok(!preview.suggestions.includes(word), 'unexpected suggestion ' + word);
  } catch (e) {
    failed++;
    console.error(name, input, 'commit', commit.autocorrect, 'preview', preview.autocorrect, e.message);
  }
}

const common = 50000;
const nextWords = (...words) => ({
  bigramsByPrev: new Map([['open', words.map(next => ({ next, count: 3 }))]])
});
const previous = { prevWord: 'open' };

// Membership alone provides no measured source/target odds.
for (const [input, target] of [['tine', 'time'], ['sear', 'seat'], ['тары', 'дары']]) {
  check('lexical floor', input, [[input, 1], [target, common]], null, { visible: [target] });
}
const pair = [['tine', 1], ['time', common]];
check('language switch without context match', 'tine', pair, null, { opts: { prevWord: 'сверка' } });
check('explicit preference', 'tine', pair, ['time', 'typo'], { ctx: { userBoosts: { time: 2 } } });
check('unique contextual evidence', 'tine', pair, ['time', 'context'], { ctx: nextWords('time'), opts: previous });
check('ordinary measured ratio', 'tume', [['tume', 100], ['time', 200000]], ['time', 'typo']);

// Changing the insertion order cannot confer confidence. Exercise both
// the regular fuzzy path and the earlier real-word context path.
for (const words of [['bar', 'bay'], ['bay', 'bar']]) {
  const candidates = words.map(w => [w, common]);
  check('equal ranks', 'bat', candidates, null, { visible: words });
  check('equal context ranks', 'bat', [['bat', 1], ...candidates], null,
    { visible: words, ctx: nextWords(...words), opts: previous });
  check('context breaks tie', 'bat', candidates, ['bay', 'typo'], { ctx: nextWords('bay'), opts: previous });
}
check('later candidate breaks a context tie', 'bat',
  [['bat', 1], ['bar', common], ['bay', common], ['bag', 200000]], ['bag', 'context'],
  { ctx: nextWords('bar', 'bay', 'bag'), opts: previous });
for (const stem of ['pa', 'ma']) {
  for (const order of ['ry', 'yr']) {
    const targets = [...order].map(c => stem + c);
    check('permuted neighbours', stem + 't', targets.map(w => [w, common]), null, { visible: targets });
  }
}
check('distinct ranks', 'bat', [['bar', common], ['bay', 60000]], ['bay', 'typo']);
check('unambiguous swap', 'bta', [['bat', common]], ['bat', 'typo']);

// Slang membership is independent of dictionary frequency and candidate supply.
check('protected spelling', 'bta', [['bat', common]], null, { ctx: { slangWordsSet: new Set(['bta']) } });
check('protection alone supplies no target', 'bta', [['oak', common]], null,
  { ctx: { slangWordsSet: new Set(['bat']) }, absent: ['bat'] });
check('independent dictionary evidence', 'bta', [['bat', common]], ['bat', 'typo'],
  { ctx: { slangWordsSet: new Set(['bat']) } });

check('slang protection disabled', 'tume', [['time', common]], ['time', 'typo'],
  { ctx: { slangWordsSet: new Set(['tume']), settings: { protectSlang: false } } });
check('floor independent of slang', 'tine', pair, null, { ctx: { settings: { protectSlang: false } } });

const ctx = { ruMorph: morphology('тара', 'алый') };
const nouns = [['тара', 1000], ['дары', common]];
check('missing nominal surface', 'тары', nouns, null, { ctx, visible: ['дары'] });
check('morphology independent of slang', 'лапы', [['лапа', 1000], ['ламы', common]], null,
  { ctx: { ruMorph: morphology('лапа', 'алый'), settings: { protectSlang: false } }, visible: ['ламы'] });
check('inflection against its own lemma', 'раме', [['рама', 1000]], null,
  { ctx: { ruMorph: morphology('рама', 'алый') }, visible: ['рама'] });
check('indexed nominal surface', 'тары', [['тары', 100], ['тара', 1000], ['дары', 200000]], null,
  { ctx, visible: ['дары'] });
check('compatible preposition', 'тары', nouns, null, { ctx, opts: { prevWord: 'без' } });
// A made-up lemma lets us vary morphological and frequency evidence separately.
const artificial = { ruMorph: morphology('тыма', 'алый') };
const rival = ['дымы', common];
check('no morphology', 'тымы', [['тыма', 1000], rival], ['дымы', 'typo']);
check('unconfirmed lemma', 'тымы', [['тыма', 1], rival], ['дымы', 'typo'], { ctx: artificial });
check('confirmed lemma', 'тымы', [['тыма', 1000], rival], null, { ctx: artificial, visible: ['дымы'] });
check('unlicensed noun ending', 'таря', [['тара', 1000], ['даря', common]], ['даря', 'typo'], { ctx });
check('preposition disallows reading', 'тару', [['тара', 1000], ['таре', common]], ['таре', 'typo'],
  { ctx, opts: { prevWord: 'к' } });
for (const form of ['алые', 'алая', 'алого']) {
  check('missing adjective surface', form, [['алый', 1000], ['м' + form, common]], null,
    { ctx, visible: ['м' + form] });
}
// Exercise the shared table through the original generation API as well.
const plural = { caseMask: E.RU_CASE_NOM, numberMask: E.RU_NUM_PL, genderMask: E.RU_GENDER_ALL, animMask: 3 };
const generated = E.inflectRuAdjToSlot('алый', { readings: [plural] }, ctx.ruMorph,
  indexFor([['алые', 1000]]), E.buildFoldConfig(), {}, ctx);
assert.ok(generated.includes('алые'));
check('wrong adjective paradigm', 'алие', [['алый', 1000], ['алые', common]], ['алые', 'typo'], { ctx });

for (const [input, target] of [['gfy', 'пан'], ['ьфз', 'map']]) {
  check('layout floor', input, [[target, 1]], null, { visible: [target] });
  check('observed layout', input, [[target, 100]], [target, 'layout']);
  check('personal layout', input, [[target, 1]], [target, 'layout'],
    { ctx: { userDict: { [target]: { word: target, norm: target } } } });
}
check('mixed script', 'gfн', [['пан', common]], null);

console.log(baseline ? 'base' : 'candidate', checked - failed, 'passed,', failed, 'failed');
if (failed) process.exitCode = 1;
