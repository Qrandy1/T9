'use strict';
// An independent native layout reference for the simple synthetic CE fixture.
// Do not use a canvas width as a proxy for the browser's real laid-out glyphs.
function readNativeCeGeometry(el) {
  const numRect=r=>r?{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,midY:(r.top+r.bottom)/2}:null;
  const sel=getSelection(), range=sel?.rangeCount===1?sel.getRangeAt(0):null;
  if(!range?.collapsed || !el.contains(range.startContainer) || el.getRootNode().activeElement!==el)return null;
  const node=range.startContainer, offset=range.startOffset;
  if(node.nodeType!==3 || offset<5 || offset!==node.length)return null;
  const prefix=range.cloneRange();prefix.setStart(node,offset-5);
  if(prefix.toString()!=='прогр' || prefix.getClientRects().length!==1)return null;
  const after=range.cloneRange();after.selectNodeContents(el);after.setStart(node,offset);
  if(after.toString()!=='')return null;
  const field=numRect(el.getBoundingClientRect()), glyph=numRect(prefix.getBoundingClientRect()), caret=numRect(range.getBoundingClientRect());
  const root=document.getElementById('ru-t9-extension-host')?.shadowRoot;
  const popup=root?.querySelector('.t9-popup.is-open');
  const word=popup?.querySelector('.is-active .t9-word'), frame=root?.querySelector('.t9-private-display');
  if(!word || !frame)return null;
  const frameCss=getComputedStyle(frame);
  const slots=Array.from(word.querySelectorAll('[data-t9-private-slot]'),n=>({
    slot:n.getAttribute('data-t9-private-slot'),box:numRect(n.getBoundingClientRect()),
    hidden:getComputedStyle(n).display==='none'
  })).filter(n=>!n.hidden&&n.box.width>0&&n.box.height>0);
  return {field,glyph,caret,word:numRect(word.getBoundingClientRect()),frame:numRect(frame.getBoundingClientRect()),
    visible:frameCss.visibility==='visible'&&frameCss.display!=='none'&&Number(frameCss.opacity)>0&&Number(getComputedStyle(popup).opacity)>0,
    ready:popup.getAttribute('data-t9-privacy-ready')==='true',
    revision:popup.getAttribute('data-t9-privacy-revision'),slots,
    overflow:el.scrollHeight-el.clientHeight,mode:popup.dataset.ghostMode};
}
function ceGeometryError(p) {
  if(!p?.field || !p.glyph || !p.caret || !p.word || !p.frame || !p.slots?.length ||
      !p.ready || !p.visible || !p.revision || !p.glyph.width || !p.glyph.height || !p.caret.height ||
      !p.word.width || !p.word.height || p.overflow<=100 || p.mode!=='inline')return null;
  const scale=p.field.height/96;
  const values={
    // Non-tautological glyph-segment oracle with a separate native caret
    // consistency check. Verify the fixture still ends on the intended line.
    caretDx:p.caret.left-p.glyph.right,caretDy:p.caret.midY-p.glyph.midY,
    lineDx:p.glyph.left-(p.field.left+9*scale),
    lineDy:p.glyph.midY-(p.field.bottom-21*scale),
    dx:p.word.left-p.glyph.right,dy:p.word.midY-p.glyph.midY
  };
  return Object.values(values).every(Number.isFinite)?values:null;
}
function withinGeometryTolerance(values){
  return !!values && Object.values(values).every(n=>Number.isFinite(n)&&Math.abs(n)<3);
}
function rendererError(p,renderer) {
  if(!p?.frame || !p?.glyph || !p.slots?.length || !renderer || p.revision!==renderer.revision)return null;
  const values={};
  for(let i=0;i<p.slots.length;i++){
    const slot=p.slots[i], matches=renderer.boxes.filter(r=>r.slot===slot.slot);
    if(matches.length!==1)return null;
    const r=matches[0];
    if(!r.visible || !r.box.width || !r.box.height || !r.glyph.width || !r.glyph.height)return null;
    values['slotDx'+i]=p.frame.left+r.box.left-slot.box.left;
    values['slotDy'+i]=p.frame.top+r.box.midY-slot.box.midY;
    if(i===0){
      values.renderedDx=p.frame.left+r.glyph.left-p.glyph.right;
      values.renderedDy=p.frame.top+r.glyph.midY-p.glyph.midY;
    }
  }
  return Object.values(values).every(Number.isFinite)?values:null;
}
async function readRendererGeometry(page){
  const renderer=require('./private_display').privateFrame(page);
  if(!renderer)return null;
  return renderer.evaluate(()=>{
    const rect=r=>({left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,midY:(r.top+r.bottom)/2});
    return {revision:document.querySelector('#t9-private-view')?.getAttribute('data-t9-privacy-revision'),
      boxes:Array.from(document.querySelectorAll('.t9-private-text[data-t9-private-slot]'),el=>{
        const css=getComputedStyle(el),r=document.createRange();r.selectNodeContents(el);
        return {slot:el.getAttribute('data-t9-private-slot'),box:rect(el.getBoundingClientRect()),
          glyph:rect(r.getBoundingClientRect()),visible:css.visibility==='visible'&&css.display!=='none'&&Number(css.opacity)>0};
      })};
  }).catch(()=>null);
}
module.exports={readNativeCeGeometry,ceGeometryError,withinGeometryTolerance,rendererError,readRendererGeometry};
