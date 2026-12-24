#!/usr/bin/env node
'use strict';
// Separate audit gate. No downloads or modifications; does not determine legal rights.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseArgs } = require('node:util');

function audit(root, registry) {
  const integrity = [], rights = [];
  if (registry.schemaVersion !== 1 || !registry.artifacts || !registry.requiredDecisions) {
    throw new Error('Unsupported or incomplete registry');
  }
  const expected = new Set(Object.keys(registry.artifacts));
  const observed = new Set();
  function inspect(relative) {
    const full = path.join(root, relative);
    let st;
    try { st = fs.lstatSync(full); }
    catch (e) { integrity.push(relative + ': ' + e.code); return; }
    if (st.isSymbolicLink()) { integrity.push(relative + ': symlink'); return; }
    if (st.isDirectory()) {
      if (![...expected].some(p => p.startsWith(relative + '/'))) {
        integrity.push(relative + ': unexpected directory'); return;
      }
      for (const child of fs.readdirSync(full)) inspect(relative + '/' + child);
      return;
    }
    observed.add(relative);
    const entry = registry.artifacts[relative];
    if (!expected.has(relative)) { integrity.push(relative + ': unexpected file'); return; }
    if (!st.isFile()) { integrity.push(relative + ': not regular file'); return; }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    if (st.size !== entry.bytes || hash !== entry.sha256) integrity.push(relative + ': size/hash mismatch');
  }
  for (const name of ['data', 'icons', 'emoji.js']) inspect(name);
  for (const name of expected) {
    if (!/^(?:data\/[^/]+|icons\/[^/]+|emoji\.js)$/.test(name) ||
        name.split('/').some(part => part === '.' || part === '..')) integrity.push(name + ': invalid scope');
    if (!observed.has(name)) integrity.push(name + ': missing');
    const e = registry.artifacts[name];
    if (e.rights !== 'cleared' || typeof e.decisionEvidence !== 'string' || !e.decisionEvidence.trim()) rights.push(name);
  }
  for (const name of ['originalCodeAndAssets', 'thirdPartyRightsAndLicenseScopes', 'actualCorpusAndModelLineage', 'noticesInBothPackages', 'releaseOwnerApproval']) {
    const e = registry.requiredDecisions[name];
    if (!e || e.status !== 'cleared' || typeof e.evidence !== 'string' || !e.evidence.trim()) rights.push(name);
  }
  return { integrity, rights, checked: observed.size };
}

function main() {
  const { values } = parseArgs({ options: {
    root: { type: 'string', default: path.join(__dirname, '..') },
    registry: { type: 'string', default: path.join(__dirname, '../docs/RELEASE_PROVENANCE_LOCK.json') },
    'inventory-only': { type: 'boolean', default: false }
  } });
  const result = audit(values.root, JSON.parse(fs.readFileSync(values.registry, 'utf8')));
  console.log(JSON.stringify(result, null, 2));
  if (result.integrity.length) console.log('INTEGRITY FAIL');
  else console.log('INTEGRITY PASS');
  if (result.rights.length) console.log('RIGHTS NO-GO: outstanding documented decisions');
  else console.log('RIGHTS RECORDS COMPLETE: not an independent legal certification');
  if (result.integrity.length || (!values['inventory-only'] && result.rights.length)) process.exitCode = 1;
}
if (require.main === module) main();
module.exports = { audit };
