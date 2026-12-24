'use strict';
// Trusted test driver. All fixture text is synthetic. Only geometry and CSS
// scalar facts are printed; candidate strings are never sent to the page world.
const {privateFrame}=require('./private_display');

async function diagnose(page,editor,label,stage,old) {
  const parent=await editor.evaluate(el=>{
    const rect=r=>r?{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,midY:(r.top+r.bottom)/2}:null;
    const root=document.getElementById('ru-t9-extension-host')?.shadowRoot;
    const popup=root?.querySelector('.t9-popup.is-open');
    const word=popup?.querySelector('.is-active .t9-word');
    const iframe=root?.querySelector('.t9-private-display');
    const css=node=>{
      if(!node)return null;
      const c=getComputedStyle(node);
      return {font:c.font,fontFamily:c.fontFamily,fontSize:c.fontSize,fontWeight:c.fontWeight,
        fontStyle:c.fontStyle,lineHeight:c.lineHeight,letterSpacing:c.letterSpacing,
        wordSpacing:c.wordSpacing,fontKerning:c.fontKerning,fontVariantLigatures:c.fontVariantLigatures,
        whiteSpace:c.whiteSpace,direction:c.direction,zoom:c.zoom,opacity:c.opacity,visibility:c.visibility};
    };
    const sel=getSelection(), range=sel?.rangeCount?sel.getRangeAt(0):null;
    const caret=range&&el.contains(range.startContainer)?range.cloneRange():null;
    caret?.collapse(true);
    let prefix=null, beforeChar=null, startNodeType=null, startOffset=null, prefixCodepoints=null, canvas=null;
    if(caret){
      const node=caret.startContainer;startNodeType=node.nodeType;startOffset=caret.startOffset;
      if(node.nodeType===3 && caret.startOffset>=5){
        const p=caret.cloneRange();p.setStart(node,caret.startOffset-5);
        prefix={box:rect(p.getBoundingClientRect()),rects:Array.from(p.getClientRects(),rect)};
        const c=caret.cloneRange();c.setStart(node,caret.startOffset-1);
        beforeChar=rect(c.getBoundingClientRect());
        prefixCodepoints=p.toString()==='прогр';
      }
      const nodeCSS=getComputedStyle(node.nodeType===3?node.parentElement:node);
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.font='16px monospace';const fixtureWidth=ctx.measureText('прогр').width;
      ctx.font=nodeCSS.font;
      canvas={fixtureWidth,renderedFont:ctx.font,renderedWidth:ctx.measureText('прогр').width};
    }
    const field=rect(el.getBoundingClientRect()), slot=word&&rect(word.getBoundingClientRect());
    const actual=caret&&rect(caret.getBoundingClientRect());
    const slots=Array.from(word?.querySelectorAll('[data-t9-private-slot]')||[],node=>({
      slot:node.getAttribute('data-t9-private-slot'),hiddenPrefix:node.classList.contains('t9-prefix'),
      box:rect(node.getBoundingClientRect())
    }));
    if(word?.hasAttribute('data-t9-private-slot')) slots.push({slot:word.getAttribute('data-t9-private-slot'),box:slot});
    return {field,slot,popup:popup&&rect(popup.getBoundingClientRect()),iframe:iframe&&rect(iframe.getBoundingClientRect()),
      revision:popup?.getAttribute('data-t9-privacy-revision'),ready:popup?.getAttribute('data-t9-privacy-ready'),
      fieldCSS:css(el),caretCSS:css(caret?.startContainer?.nodeType===3?caret.startContainer.parentElement:el),
      wordCSS:css(word),iframeCSS:css(iframe),actual,clientRects:caret&&Array.from(caret.getClientRects(),rect),
      prefix,beforeChar,canvas,startNodeType,startOffset,prefixCodepoints,selectionCollapsed:sel?.isCollapsed,
      focus:el.getRootNode().activeElement===el,scroll:[el.scrollTop,el.scrollLeft,el.scrollHeight,el.clientHeight],
      offset:[el.offsetWidth,el.offsetHeight],devicePixelRatio,slots,
      actualDx:actual&&slot?slot.left-actual.left:null,actualDy:actual&&slot?slot.midY-actual.midY:null};
  });
  const renderer=privateFrame(page);
  const rendered=renderer&&await renderer.evaluate(()=>{
    const rect=r=>({left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,midY:(r.top+r.bottom)/2});
    return {revision:document.querySelector('#t9-private-view')?.getAttribute('data-t9-privacy-revision'),
      boxes:Array.from(document.querySelectorAll('.t9-private-text[data-t9-private-slot]'),el=>{
        const css=getComputedStyle(el),r=document.createRange();r.selectNodeContents(el);
        return {slot:el.getAttribute('data-t9-private-slot'),box:rect(el.getBoundingClientRect()),
          inkBox:rect(r.getBoundingClientRect()),font:css.font,lineHeight:css.lineHeight,
          opacity:css.opacity,visibility:css.visibility,clip:rect(el.parentElement.getBoundingClientRect())};
      })};
  }).catch(()=>null);
  const selected=new Set(parent.slots.map(s=>s.slot));
  if(rendered)rendered.boxes=rendered.boxes.filter(s=>selected.has(s.slot));
  // Remove opaque slot IDs from log, keep geometry and labels matched in Node.
  parent.slots.forEach(s=>delete s.slot);rendered?.boxes.forEach(s=>delete s.slot);
  console.log('[CRO03] '+JSON.stringify({label,stage,old,parent,rendered}));
}
module.exports={diagnose};
