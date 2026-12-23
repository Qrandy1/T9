'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { audit } = require('../scripts/check_release_provenance');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'provenance-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'data'));
  fs.mkdirSync(path.join(root, 'icons'));
  const artifacts = {};
  for (const name of ['data/sample.bin', 'icons/sample.png', 'emoji.js']) {
    fs.writeFileSync(path.join(root, name), name);
    artifacts[name] = { bytes: Buffer.byteLength(name), sha256: crypto.createHash('sha256').update(name).digest('hex'), rights: 'pending' };
  }
  const requiredDecisions = Object.fromEntries(['originalCodeAndAssets', 'thirdPartyRightsAndLicenseScopes', 'actualCorpusAndModelLineage', 'noticesInBothPackages', 'releaseOwnerApproval'].map(k => [k, { status: 'pending' }]));
  return { root, lock: { schemaVersion: 1, artifacts, requiredDecisions } };
}
test('exact inventory passes independently of unresolved rights', t => {
  const { root, lock } = fixture(t);
  const x = audit(root, lock);
  assert.deepEqual(x.integrity, []);
  assert.equal(x.rights.length, 8);
  assert.equal(x.checked, 3);
});
test('tampering or absent file fails', t => {
  const { root, lock } = fixture(t);
  fs.writeFileSync(path.join(root, 'emoji.js'), 'x');
  fs.unlinkSync(path.join(root, 'data/sample.bin'));
  const x = audit(root, lock);
  assert(x.integrity.some(s => s.includes('size/hash mismatch')));
  assert(x.integrity.some(s => s.includes('data/sample.bin: missing')));
});
test('unexpected file and directory fail', t => {
  const { root, lock } = fixture(t);
  fs.writeFileSync(path.join(root, 'data/unexpected'), 'synthetic');
  fs.mkdirSync(path.join(root, 'icons/unexpected'));
  assert.equal(audit(root, lock).integrity.length, 2);
});
test('symlink fails even for identical bytes', t => {
  const { root, lock } = fixture(t);
  fs.renameSync(path.join(root, 'emoji.js'), path.join(root, 'target'));
  fs.symlinkSync('target', path.join(root, 'emoji.js'));
  assert(audit(root, lock).integrity.includes('emoji.js: symlink'));
});
test('symlink in directory rejected', t => {
  const { root, lock } = fixture(t);
  fs.renameSync(path.join(root, 'data'), path.join(root, 'other'));
  fs.symlinkSync('other', path.join(root, 'data'), 'dir');
  assert(audit(root, lock).integrity.includes('data: symlink'));
});
test('explicit evidence required for all records', t => {
  const { root, lock } = fixture(t);
  for (const e of Object.values(lock.artifacts)) e.rights = 'cleared';
  for (const e of Object.values(lock.requiredDecisions)) e.status = 'cleared';
  assert.equal(audit(root, lock).rights.length, 8);
  for (const e of Object.values(lock.artifacts)) e.decisionEvidence = 'synthetic decision';
  for (const e of Object.values(lock.requiredDecisions)) e.evidence = 'synthetic decision';
  assert.deepEqual(audit(root, lock).rights, []);
  delete lock.requiredDecisions.releaseOwnerApproval;
  assert.deepEqual(audit(root, lock).rights, ['releaseOwnerApproval']);
});
