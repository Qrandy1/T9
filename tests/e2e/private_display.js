'use strict';

// Trusted automation reads for 18.5-A's cross-origin renderer. Never pass the
// returned plaintext into page.evaluate, page-owned DOM, or a page observer.
// A page-world adversary must use content_privacy.js' independent DOM probe.
const { setTimeout: pause } = require('node:timers/promises');

function privateFrame(pageOrFrame) {
  const children = typeof pageOrFrame.childFrames === 'function'
    ? pageOrFrame.childFrames() : pageOrFrame.mainFrame().childFrames();
  return children.find(frame => /^(?:moz|chrome)-extension:\/\/[^/]+\/privacy-display\.html(?:[?#]|$)/.test(frame.url())) || null;
}

// Pass this function to a locator.evaluate or embed its logic in a geometry
// evaluation. It returns only public text/opaque slot numbers, never private
// renderer text. Preserve DOM order for prefix/rest and grouped candidates.
function privateParts(node) {
  if (!node) return [];
  if (node.nodeType === 1 && node.hasAttribute('data-t9-private-slot')) {
    return [{slot:node.getAttribute('data-t9-private-slot'),hiddenPrefix:node.classList.contains('t9-prefix')}];
  }
  if (node.nodeType === 3) return [{text:node.nodeValue || ''}];
  return Array.from(node.childNodes || []).flatMap(privateParts);
}

async function privateLabels(pageOrFrame) {
  const frame=privateFrame(pageOrFrame);
  if(!frame) return {};
  return frame.evaluate(() => ({...Object.fromEntries(Array.from(document.querySelectorAll('.t9-private-text[data-t9-private-slot]'))
    .map(el=>[el.getAttribute('data-t9-private-slot'),el.textContent || ''])),
    __announcement:document.getElementById('t9-private-announcement')?.textContent || '',
    __revision:document.getElementById('t9-private-view')?.getAttribute('data-t9-privacy-revision') || ''})).catch(()=>({}));
}

function resolvePrivateParts(parts, labels) {
  if (!parts) return null;
  const missing=parts.filter(part=>part.slot!==undefined && !Object.prototype.hasOwnProperty.call(labels,part.slot));
  if(missing.length) {
    // Inline Ghost visually hides the already-typed prefix. The isolated live
    // announcement contains the full active suggestion; require the painted
    // suffix to match before using it as the full candidate's trusted label.
    if(missing.some(part=>!part.hiddenPrefix)) return null;
    const suffix=parts.filter(part=>!missing.includes(part)).map(part=>part.slot===undefined?part.text||'':labels[part.slot]).join('');
    return suffix && labels.__announcement?.endsWith(suffix) ? labels.__announcement : null;
  }
  return parts.map(part=>part.slot===undefined ? part.text || '' : labels[part.slot]).join('');
}

async function privateText(pageOrFrame, locatorOrSelector, timeout = 2500) {
  const locator=typeof locatorOrSelector==='string' ? pageOrFrame.locator(locatorOrSelector) : locatorOrSelector;
  const deadline=Date.now()+timeout;
  do {
    const parts=await locator.evaluate(privateParts).catch(()=>null);
    if(parts) {
      const text=resolvePrivateParts(parts,await privateLabels(pageOrFrame));
      if(text!==null && parts.length) return text;
    }
    await pause(25);
  } while(Date.now()<deadline);
  throw Error('Extension-owned private display slot not painted');
}

module.exports={privateFrame,privateParts,privateLabels,resolvePrivateParts,privateText};
