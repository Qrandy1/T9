'use strict';
// Read only the committed inline DEV case literals, never execute benchmark
// programs, never read production dictionaries/weights or restricted test sets.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const z = require('zlib');
const root = path.resolve(__dirname, '../..');
function cases(file, name) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const start = source.indexOf('const ' + name + ' = [');
  const end = source.indexOf('\n];', start);
  if (start < 0 || end < 0) throw Error('DEV literal missing');
  const literal = source.slice(start + ('const ' + name + ' = ').length, end + 2);
  // Trusted, separately hash-bound repo code; fresh isolated context, no
  // require/process/network supplied and no dynamic-code generation.
  const result = vm.runInNewContext('(' + literal + ')', Object.create(null), {
    timeout: 1000, contextCodeGeneration: {strings: false, wasm: false}
  });
  if (!Array.isArray(result) || result.length > 10000) throw Error('DEV array invalid');
  return JSON.parse(JSON.stringify(result));
}
if (process.argv[2] === 'cases') {
  const predict = cases('scripts/benchmark_predict.js', 'CASES');
  const ksr = cases('scripts/benchmark_ksr.js', 'SENTENCES');
  console.log(JSON.stringify({predict, ksr}));
} else if (process.argv[2] === 'parse' && process.argv.length === 4) {
  const parser = require(path.join(root, 'engine.js')).parseCorpusNgramsBuffer;
  const decoded = parser(z.gunzipSync(fs.readFileSync(process.argv[3]), {maxOutputLength: 64*1024*1024}));
  if (!decoded) process.exit(3);
  console.log(JSON.stringify({words: decoded.words, bi: decoded.biEntryCount,
    tri: decoded.triEntryCount, vo: decoded.voEntryCount, version: decoded.version}));
} else process.exit(2);
