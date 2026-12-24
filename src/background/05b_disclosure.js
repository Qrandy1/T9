// A preference alone (including a legacy true) is never a grant.
// Publish the matching commit only AFTER reading back the staged receipt.
// A worker lost between those writes leaves a closed gate on the next boot.
const disclosureKeys = {
  privacyDisclosureDecision: null, privacyDisclosureCommit: null, storeOriginalWords: null
};
let disclosureEpoch = 0;
let disclosureBusy = 0;
let disclosureFailed = false;
let disclosureSnapshot = null;

function verifiedDisclosure(items) {
  const d = items?.privacyDisclosureDecision;
  if (!d || Array.isArray(d) || Object.keys(d).length !== 6 ||
      d.schema !== 1 || d.revision !== 1 ||
      !['basic', 'personal', 'later'].includes(d.mode) ||
      typeof d.page !== 'boolean' || typeof d.privateWindows !== 'boolean' ||
      typeof d.token !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(d.token) ||
      d.token !== items.privacyDisclosureCommit ||
      items.storeOriginalWords !== (d.mode === 'personal')) return null;
  return d;
}

function invalidateDisclosure() {
  disclosureEpoch++;
  disclosureSnapshot = null;
  applyWordStoragePreference(false);
  incognitoIgnoredByScope.clear();
  incognitoSuppressedWordsByScope.clear();
  incognitoSuppressedPairsByScope.clear();
  clearAllQueryContextCaches();
}

async function readDisclosure() {
  const epoch = disclosureEpoch;
  const items = await readProfileStorage(disclosureKeys);
  if (epoch !== disclosureEpoch || !items ||
      Object.keys(disclosureKeys).some(k => !Object.hasOwn(items, k))) throw Error('Disclosure read failed');
  const decision = disclosureFailed ? null : verifiedDisclosure(items);
  disclosureSnapshot = decision;
  applyWordStoragePreference(decision?.mode === 'personal');
  return decision;
}

function disclosureState(d, sender) {
  const privateWindow = isIncognitoSender(sender);
  const active = Boolean(d && d.mode !== 'later' && (!privateWindow || d.privateWindows));
  const result = { ok: true, active, token: active ? d.token : '', page: active && d.page };
  if (isTrustedAdminSender(sender)) {
    result.mode = d?.mode || 'pending';
    result.expected = d?.token || '';
    result.privateWindows = Boolean(d?.privateWindows);
    result.readOnly = privateWindow;
    result.storeOriginalWords = active && d.mode === 'personal';
  }
  return result;
}

function isDisclosureWriter(sender) {
  return isTrustedAdminSender(sender) && !isIncognitoSender(sender) &&
    sender.url.split(/[?#]/)[0] === chrome.runtime.getURL('') + 'options.html' &&
    !sender.frameId;
}

async function failDisclosure(epoch) {
  disclosureFailed = true;
  invalidateDisclosure();
  // Never restore a previous grant. Removal also works at the quota limit.
  if (epoch === storageResetEpoch) {
    try {
      if (chrome.storage.local.remove) await chrome.storage.local.remove('privacyDisclosureCommit');
      else await storageLocalSetAsync({ privacyDisclosureCommit: '' }, epoch);
    } catch (_) {}
  }
}

async function changeDisclosure(message, sender) {
  const epoch = storageResetEpoch;
  const settingsRevision = migrationSettingsRevision;
  let previous;
  try {
    previous = await readDisclosure();
  } catch (error) {
    await failDisclosure(epoch);
    throw error;
  }
  if (message.expected !== (previous?.token || '')) throw Error('Stale decision');
  // The legacy control may tighten an active policy. Granting or broadening
  // requires the separate disclosure buttons, even after an import or reset.
  const legacy = message.type === 'T9_WORD_STORAGE_POLICY';
  if (legacy && (message.storeOriginalWords !== false || previous?.mode !== 'personal')) {
    throw Error('Review disclosure');
  }
  const { mode, page, privateWindows } = legacy ? { ...previous, mode: 'basic' } : message;
  if (!['later', 'basic', 'personal'].includes(mode) ||
      typeof page !== 'boolean' || typeof privateWindows !== 'boolean') throw Error('Invalid choice');
  const decision = {
    schema: 1, revision: 1, mode, page: mode !== 'later' && page,
    privateWindows: mode !== 'later' && privateWindows, token: crypto.randomUUID()
  };
  const staged = {
    privacyDisclosureDecision: decision, storeOriginalWords: mode === 'personal',
    privacyDisclosureCommit: ''
  };
  const checkCurrent = () => {
    if (epoch !== storageResetEpoch || settingsRevision !== migrationSettingsRevision) throw Error('Superseded');
  };
  try {
    invalidateDisclosure();
    await persistVerifiedProfilePatch({ privacyDisclosureCommit: '' }, epoch);
    await Promise.allSettled([...inFlightBackgroundMessages]);
    await waitForProfileStorageWrites();
    checkCurrent();
    await persistVerifiedProfilePatch(staged, epoch);
    checkCurrent();
    await storageLocalSetAsync({ privacyDisclosureCommit: decision.token }, epoch);
    await verifyProfileStoragePatch({ ...staged, privacyDisclosureCommit: decision.token });
    checkCurrent();
    disclosureFailed = false;
    disclosureSnapshot = decision;
    applyWordStoragePreference(mode === 'personal');
    return disclosureState(decision, sender);
  } catch (error) {
    await failDisclosure(epoch);
    throw error;
  }
}

async function showDisclosureIfNeeded() {
  let decision;
  try { decision = await readDisclosure(); } catch (_) {}
  if (!decision && chrome.tabs?.create && !isIncognitoSender(null)) {
    try { await chrome.tabs.create({ url: chrome.runtime.getURL('options.html#disclosure') }); } catch (_) {}
  }
}
