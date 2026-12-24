// Make the offline Python trainer regression part of the ordinary Node suite.
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const candidates = process.platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python'];
const python = candidates.find((candidate) => {
  try {
    execFileSync(candidate, ['-c', 'import numpy'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
});
assert(python, 'Python + NumPy required for training manifest regression');
execFileSync(python, [path.join(__dirname, 'test_training_ngram_manifest.py')], {
  env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  stdio: 'inherit',
});
