'use strict';

const fs = require('fs');
const path = require('path');

const REGISTRY_PATH = path.resolve(__dirname, '..', 'known_failures.json');

function loadKnownFailuresRegistry() {
  const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  const list = Array.isArray(raw.knownFailures) ? raw.knownFailures : [];
  const byId = new Map();
  for (const item of list) {
    if (!item || !item.id) continue;
    byId.set(item.id, item);
  }
  return { raw, list, byId };
}

function isStrictKnownMode() {
  return process.env.T9_STRICT_KNOWN === '1' || process.argv.includes('--strict-known');
}

function checkExpectation(knownFailureId, checkFn, meta) {
  const registry = loadKnownFailuresRegistry();
  if (!knownFailureId) {
    checkFn();
    return { status: 'pass' };
  }
  const entry = registry.byId.get(knownFailureId);
  if (!entry) {
    throw new Error(`Unknown knownFailureId "${knownFailureId}" — register it in tests/known_failures.json first`);
  }
  if (isStrictKnownMode()) {
    checkFn();
    return { status: 'pass' };
  }
  let failedErr = null;
  try {
    checkFn();
  } catch (err) {
    failedErr = err;
  }
  if (!failedErr) {
    throw new Error(
      `[XPASS] Known failure "${knownFailureId}" now passes! Remove it from tests/known_failures.json.`
    );
  }
  const payload = {
    id: entry.id,
    suite: (meta && meta.suite) || entry.suite || '',
    stage: entry.plannedFixStage || '',
    auditRef: entry.auditRef || '',
    message: failedErr && failedErr.message ? String(failedErr.message) : String(failedErr)
  };
  console.log(`[KNOWN_FAIL] ${JSON.stringify(payload)}`);
  return { status: 'xfail', entry, error: failedErr };
}

module.exports = {
  REGISTRY_PATH,
  loadKnownFailuresRegistry,
  isStrictKnownMode,
  checkExpectation
};
