'use strict';
// VM fixtures for a returning profile. Fresh/upgrade tests deliberately omit
// this fixture. Real browser profiles use the options UI.
function accepted(personal = true) {
  const token = crypto.randomUUID();
  return {
    privacyDisclosureDecision: {
      schema: 1, revision: 1, mode: personal ? 'personal' : 'basic',
      privateWindows: true, page: true, token
    },
    privacyDisclosureCommit: token, storeOriginalWords: personal
  };
}
function editorMessage(storage, msg) {
  return { disclosureToken: storage.privacyDisclosureCommit, ...msg };
}
function choose(mode, expected = '') {
  return {type:'T9_DISCLOSURE_CHOOSE', mode, expected, privateWindows:true, page:true};
}
module.exports = { accepted, editorMessage, choose };
