'use strict';

// Test-only Node preload used by `tests/run_all.js --quick` (`npm run test:quick`).
// Skips reading data/neural_lm.bin.gz so non-neural test suites avoid decompressing
// and parsing the 8 MB neural reranker artifact on every worker boot.
const fs = require('fs');

const origReadFileSync = fs.readFileSync;
const NEURAL_LM_RE = /(?:^|[\\/])neural_lm\.bin\.gz$/;

fs.readFileSync = function readFileSyncSkipNeuralLm(filePath, ...args) {
  if (typeof filePath === 'string' && NEURAL_LM_RE.test(filePath)) {
    const err = new Error('Skipped neural_lm.bin.gz in --quick test mode');
    err.code = 'ENOENT';
    throw err;
  }
  return origReadFileSync.call(this, filePath, ...args);
};
