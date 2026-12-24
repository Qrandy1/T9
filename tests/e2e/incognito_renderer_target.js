'use strict';

// Trusted test-only OOPIF discovery. Match the exact extension view, owning
// browser context and parent frame. Never choose by extension URL alone.
function selectOwnedRendererTarget(targetInfos, { expectedURL, browserContextId, parentFrameId }) {
  if (typeof expectedURL !== 'string' ||
      !/^chrome-extension:\/\/[a-p]{32}\/privacy-display\.html$/.test(expectedURL) ||
      typeof browserContextId !== 'string' || !browserContextId ||
      typeof parentFrameId !== 'string' || !parentFrameId ||
      !Array.isArray(targetInfos)) return null;
  const matches = targetInfos.filter(target => target?.type === 'iframe' &&
    target.url === expectedURL && target.browserContextId === browserContextId &&
    target.parentFrameId === parentFrameId && typeof target.targetId === 'string' && target.targetId);
  return matches.length === 1 ? matches[0] : null;
}

module.exports = { selectOwnedRendererTarget };
