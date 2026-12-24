'use strict';

// Browser-supplied metadata for old VM harnesses which represent both direct
// options/popup test calls and content-script traffic on one mock runtime.
// These are test fixtures only; real authority never derives from message.type.
const EXTENSION_BASE = 'chrome-extension://test-ext-id/';
const ADMIN_UI = { url: EXTENSION_BASE + 'options.html' };
const WEB_CONTENT = {};
function fixtureSenderForDirectTest(message, webSender = WEB_CONTENT) {
  const type = String(message && message.type || '');
  if (type === 'T9_STATS' || type === 'T9_FULL_RESET' || type === 'T9_WORD_STORAGE_POLICY' ||
      type.startsWith('T9_USER_DICT_') || type.startsWith('T9_CLEAR_') ||
      type.startsWith('T9_NGRAM_') || type === 'T9_NGRAMS_CLEAR' ||
      type === 'T9_IGNORED_REMOVE' || type === 'T9_IGNORED_CLEAR' ||
      type === 'T9_UNSUPPRESS_AUTOCORRECT' || type === 'T9_REMOVE_PERSONAL_KEY_PAIR') {
    return ADMIN_UI;
  }
  return webSender;
}

function asAdminChrome(chrome) {
  return {
    ...chrome,
    runtime: {
      ...chrome.runtime,
      get lastError() { return chrome.runtime.lastError; },
      sendMessage: (message, callback) => chrome.runtime.sendMessage(message, callback, ADMIN_UI)
    }
  };
}

module.exports = { EXTENSION_BASE, ADMIN_UI, fixtureSenderForDirectTest, asAdminChrome };
