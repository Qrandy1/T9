'use strict';

// Test-only diagnostics for the known Chromium C3b popup timeout.
// Use only the disposable synthetic profile. Never write renderer labels to a
// page, expose them via DOM, or log text/URLs/sender identifiers.
async function installBackgroundTrace(worker) {
  await worker.evaluate(() => {
    const original = handleBackgroundMessage;
    self.__cro02Trace = [];
    handleBackgroundMessage = function(message, sender, respond) {
      const type = message && message.type;
      if (!sender?.tab?.incognito || !['T9_GET_SITE_POLICY', 'T9_QUERY'].includes(type)) {
        return original(message, sender, respond);
      }
      const row = { type, incognito: sender.tab.incognito === true, received: true, responded: false };
      self.__cro02Trace.push(row);
      return original(message, sender, response => {
        row.responded = true;
        row.ok = response?.ok === true;
        row.allowed = response?.allowed === true;
        row.blocked = response?.blocked === true;
        row.suggestions = Array.isArray(response?.suggestions) ? response.suggestions.length : null;
        row.hasError = Boolean(response?.error);
        return respond(response);
      });
    };
  });
}

// Keep diagnostic error classes bounded; never emit payloads or opaque URLs.
function errorKind(error) {
  const s = String(error?.message || error);
  if (/No target|target.*not found/i.test(s)) return 'target-not-found';
  if (/frame.*not found|No frame|frame.*does not belong/i.test(s)) return 'frame-not-found';
  if (/context.*not found|Cannot find context|execution context/i.test(s)) return 'context-not-found';
  if (/Session.*closed|Target.*closed/i.test(s)) return 'closed';
  return 'other-error';
}

async function observeIncognito({ worker, bcdp, incogTarget, sendIncog, sendToSession, evalIncog, readRendererLabels, extId, phase }) {
  const result = { phase };
  const expectedURL = 'chrome-extension://' + extId + '/privacy-display.html';
  const isExpected = url => typeof url === 'string' && url.split(/[?#]/)[0] === expectedURL;
  try {
    result.page = await evalIncog(`(() => {
      const editor = document.querySelector('#editor');
      const host = document.getElementById('ru-t9-extension-host');
      const root = host?.shadowRoot;
      const popup = root?.querySelector('.t9-popup');
      const frame = [...(root?.querySelectorAll('iframe') || [])].find(x => x.src.startsWith('chrome-extension://') && x.src.includes('/privacy-display.html'));
      const style = popup && getComputedStyle(popup);
      const rect = frame?.getBoundingClientRect();
      return {
        editorPresent: Boolean(editor), expectedSyntheticPrefix: editor?.value === 'прогр',
        focused: document.activeElement === editor, hasFocus: document.hasFocus(),
        visibility: document.visibilityState,
        host: Boolean(host), shadow: Boolean(root), popup: Boolean(popup),
        open: Boolean(popup?.classList.contains('is-open')),
        privacyReady: popup?.getAttribute('data-t9-privacy-ready') === 'true',
        itemCount: popup?.querySelectorAll('.t9-item').length ?? 0,
        slots: popup?.querySelectorAll('[data-t9-private-slot]').length ?? 0,
        popupOpacity: style ? Number(style.opacity) : null,
        renderer: Boolean(frame), rendererVisible: Boolean(rect?.width && rect?.height && getComputedStyle(frame).visibility === 'visible')
      };
    })()`);
  } catch (error) { result.pageError = errorKind(error); }
  try {
    result.originalInspector = { labels: Object.keys(await readRendererLabels()).filter(k => k !== '__announcement').length };
  } catch (error) { result.originalInspector = { error: errorKind(error) }; }
  try {
    const { frameTree } = await sendIncog('Page.getFrameTree');
    const walk = tree => [tree.frame, ...(tree.childFrames || []).flatMap(walk)];
    const { targetInfos } = await bcdp.send('Target.getTargets');
    const candidates = targetInfos.filter(t => t.type === 'iframe' && isExpected(t.url));
    result.discovery = {
      childFrames: walk(frameTree).length - 1,
      rendererInFrameTree: walk(frameTree).some(f => isExpected(f.url)),
      extensionIframeTargets: candidates.length,
      sameContext: candidates.filter(t => t.browserContextId && t.browserContextId === incogTarget.browserContextId).length,
      parentMatchesRoot: candidates.filter(t => t.parentFrameId === frameTree.frame.id).length,
      sameContextAndParent: candidates.filter(t => t.browserContextId && t.browserContextId === incogTarget.browserContextId && t.parentFrameId === frameTree.frame.id).length
    };
    // Only attach with positive parent-frame proof and matching context, not a
    // renderer from another tab/profile. A missing parent identity is reported,
    // never guessed from extension URL alone.
    const owned = candidates.filter(t => t.browserContextId && t.browserContextId === incogTarget.browserContextId && t.parentFrameId === frameTree.frame.id);
    if (owned.length === 1) {
      const attach = await bcdp.send('Target.attachToTarget', { targetId: owned[0].targetId, flatten: false });
      try {
        const expression = `(() => ({
          correctLocation: location.href.split(/[?#]/)[0] === ${JSON.stringify(expectedURL)},
          renderedSlots: document.querySelectorAll('.t9-private-text[data-t9-private-slot]').length,
          nonEmptySlots: [...document.querySelectorAll('.t9-private-text[data-t9-private-slot]')].filter(el=>el.textContent.length>0).length,
          syntheticPrefixLabel: [...document.querySelectorAll('.t9-private-text[data-t9-private-slot]')].some(el=>el.textContent.toLowerCase().startsWith('прогр'))
        }))()`;
        const response = await sendToSession(attach.sessionId, 'Runtime.evaluate', {expression, returnByValue:true});
        result.ownedInspector = response.exceptionDetails ? {error:'evaluation-exception'} : response.result.value;
      } finally { await bcdp.send('Target.detachFromTarget',{sessionId:attach.sessionId}).catch(()=>{}); }
    }
  } catch (error) { result.discoveryError = errorKind(error); }
  try {
    result.background = await worker.evaluate(() => ({
      types: (self.__c3IncogMessages || []).reduce((out,m)=>(out[m.type]=(out[m.type]||0)+1,out),{}),
      trace: (self.__cro02Trace || []).slice(-20)
    }));
  } catch (error) { result.backgroundError = errorKind(error); }
  console.log('[CRO02]', JSON.stringify(result));
  return result;
}

module.exports = {installBackgroundTrace, observeIncognito};
