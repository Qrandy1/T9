'use strict';
const assert = require('node:assert/strict');
// Sensitive categories now need an explicit second click. Preserve all original
// export assertions; verify the UI warns before issuing the confirmation.
function confirmPrivacyExport(doc) {
  const button = doc.getElementById('btn-export-json');
  const sensitive = ['exp-dicts','exp-snippets','exp-sites','exp-key-model'].some(id => {
    const control = doc.getElementById(id);
    return !control || control.checked;
  });
  button.click();
  if (sensitive) {
    assert.match(doc.getElementById('backup-feedback').textContent, /Нажмите ещё раз/);
    button.click();
  }
}
module.exports = { confirmPrivacyExport };
