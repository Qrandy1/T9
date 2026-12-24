'use strict';
// Trusted test driver, not page code. A renderer may paint a label before
// the parent has consumed its ACK and made it visible. Wait for the user-
// observable state, not just for locator visibility or renderer text.
const {setTimeout:pause}=require('node:timers/promises');
const {privateLabels,resolvePrivateParts}=require('./private_display');

function parentState(el) {
  const root=el.getRootNode();
  const popup=el.closest('.t9-popup');
  const frame=root.querySelector('.t9-private-display');
  const css=frame && getComputedStyle(frame);
  const box=frame?.getBoundingClientRect();
  const collect=node=>{
    if(node.nodeType===1 && node.hasAttribute('data-t9-private-slot')){
      return [{slot:node.getAttribute('data-t9-private-slot'),hiddenPrefix:node.classList.contains('t9-prefix')}];
    }
    if(node.nodeType===3)return [{text:node.nodeValue||''}];
    return Array.from(node.childNodes||[]).flatMap(collect);
  };
  return {revision:popup?.getAttribute('data-t9-privacy-revision'),
    ready:popup?.getAttribute('data-t9-privacy-ready')==='true',
    open:!!popup?.classList.contains('is-open'),
    visible:!!(popup && box?.width && box?.height && css.visibility==='visible' &&
      css.display!=='none' && Number(css.opacity)>0 && Number(getComputedStyle(popup).opacity)>0),
    parts:collect(el)};
}

function resolveAcknowledgedPrivateText(before,labels,after) {
  if(!before?.ready || !before.open || !before.visible || !before.revision ||
     !after?.ready || !after.open || !after.visible || before.revision!==after.revision ||
     before.revision!==labels?.__revision ||
     !Array.isArray(before.parts) || !Array.isArray(after.parts) ||
     JSON.stringify(before.parts)!==JSON.stringify(after.parts)) return null;
  if(!before.parts.some(p=>p.slot!==undefined && !p.hiddenPrefix &&
    Object.hasOwn(labels,p.slot) && labels[p.slot]))return null;
  const text=resolvePrivateParts(before.parts,labels);
  return text || null;
}

async function acknowledgedPrivateText(pageOrFrame,locatorOrSelector,timeout=2500) {
  const locator=typeof locatorOrSelector==='string'?pageOrFrame.locator(locatorOrSelector):locatorOrSelector;
  const deadline=Date.now()+timeout;
  do{
    const before=await locator.evaluate(parentState).catch(()=>null);
    if(before?.ready && before.open && before.visible){
      // Candidate bytes are held only by trusted Node automation. Do not
      // inject renderer labels into the page or pass them to locator.evaluate.
      const labels=await privateLabels(pageOrFrame);
      const after=await locator.evaluate(parentState).catch(()=>null);
      const text=resolveAcknowledgedPrivateText(before,labels,after);
      if(text!==null)return text;
    }
    await pause(25);
  }while(Date.now()<deadline);
  throw Error('Extension-owned private display not visibly acknowledged for matching revision and slots');
}
module.exports={acknowledgedPrivateText,resolveAcknowledgedPrivateText};
