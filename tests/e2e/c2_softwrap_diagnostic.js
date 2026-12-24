#!/usr/bin/env node
'use strict';
// Diagnostic only: a disposable add-on copy records scalar state, never
// typed text or private candidate labels in page-visible DOM. The production
// package and required geometry suite remain unmodified.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {startStaticServer}=require('./run_e2e');
const {withFirefoxSettings,launchFirefox}=require('./firefox');
const {privateText}=require('./private_display');
const dist=path.resolve(process.argv.find(arg=>arg.startsWith('--dist='))?.slice(7)||path.join(__dirname,'../../dist/firefox'));
const ghost='#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word';
function replaceOnce(s,old,next){
  assert.equal(s.split(old).length,2,'trace anchor should be unique: '+old);
  return s.replace(old,next);
}
async function instrumentedLaunch(dir){
  const filename=path.join(dir,'content.js');
  let s=await fs.readFile(filename,'utf8');
  s=replaceOnce(s,'function getInputCaretRect(el,fieldRect,caretOffsetOverride){',
    `function t9TestTrace(kind,values){const e=document.documentElement;let a=JSON.parse(e.dataset.t9TestTrace||"[]");a.push({kind,...values});if(a.length>120)a.shift();e.dataset.t9TestTrace=JSON.stringify(a)}
function getInputCaretRect(el,fieldRect,caretOffsetOverride){`);
  s=replaceOnce(s,'mirrorY=(mirrorMarkerEl.offsetTop||0)-(el.scrollTop||0)}finally{clearMirrorText()}',
    'mirrorY=(mirrorMarkerEl.offsetTop||0)-(el.scrollTop||0);t9TestTrace("mirror",{pos:caretPos,length:val.length,scroll:el.scrollTop,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,clientWidth:el.clientWidth,markerLeft:mirrorMarkerEl.offsetLeft,markerTop:mirrorMarkerEl.offsetTop,markerHeight:mirrorMarkerEl.offsetHeight,mirrorWidth:mirrorEl.offsetWidth,mirrorHeight:mirrorEl.offsetHeight,lineH,rawX,mirrorY,sx,sy})}finally{clearMirrorText()}');
  s=replaceOnce(s,'return caret.left<left-1||caret.left>=right||caret.top<top-1||caret.bottom>bottom+1?-1:right-caret.left}',
    't9TestTrace("clip",{left,top,right,bottom,caretLeft:caret.left,caretTop:caret.top,caretBottom:caret.bottom,caretHeight:caret.height});return caret.left<left-1||caret.left>=right||caret.top<top-1||caret.bottom>bottom+1?-1:right-caret.left}');
  s=replaceOnce(s,'roomRight=ghostRoom(target.el,fieldRect,caretRect);if(roomRight<0)',
    'roomRight=ghostRoom(target.el,fieldRect,caretRect);t9TestTrace("room",{roomRight,isAutoRow,isNonPrefixReplacement,isPrefixTail,isNextMode,mid:currentIsMidWord,after:hasTextAfterCaretOnLine(target)});if(roomRight<0)');
  s=replaceOnce(s,'function paintProtectedDisplay(){','function paintProtectedDisplay(){t9TestTrace("paint",{ready:privateDisplayReady,open:isOpen,revision:protectedRevision,serial:protectedPaintSerial});');
  s=replaceOnce(s,'if(data.serial!==protectedPaintSerial||!protectedFrameIntact())return;',
    't9TestTrace("ack",{revision:data.revision,serial:data.serial,expected:protectedPaintSerial});if(data.serial!==protectedPaintSerial||!protectedFrameIntact())return;');
  s=replaceOnce(s,'ignoreDismissed=!1,continuation=null}={}){',
    'ignoreDismissed=!1,continuation=null}={}){t9TestTrace("update",{request:latestRequestId,focus:isTargetFocused(target)});');
  s=replaceOnce(s,'const executeQuery=()=>{',
    'const executeQuery=()=>{t9TestTrace("query",{request:reqId,latest:latestRequestId,focus:isTargetFocused(target)});');
  s=replaceOnce(s,'sendBackgroundMessage(messagePayload,response=>{',
    'sendBackgroundMessage(messagePayload,response=>{t9TestTrace("response",{request:reqId,latest:latestRequestId,context:!!suggestionContext,ok:!!response?.ok,count:response?.suggestions?.length||0});');
  s=replaceOnce(s,'const scrollTarget=event?getEventTarget(event)||event.target:null;',
    'const scrollTarget=event?getEventTarget(event)||event.target:null;t9TestTrace("scroll",{request:latestRequestId,internal:!!isInternalTargetScroll(scrollTarget),field:!!ghostField,active:!!activeTarget,element:scrollTarget?.nodeType===1,editor:scrollTarget?.id==="editor",context:!!suggestionContext});');
  await fs.writeFile(filename,s);
  return launchFirefox(dir);
}
async function scenario(context,baseUrl,kind,mode){
  const page=await context.newPage();
  try{
    await page.goto(baseUrl+'/'+kind+'.html');
    await page.waitForTimeout(300);
    await page.evaluate(mode=>{
      const el=document.getElementById('editor');
      const outer=document.createElement('section');
      outer.style.cssText='height:190px;width:620px;overflow:auto;padding:0 12px';
      document.body.append(outer);
      const inner=document.createElement('div');
      inner.style.cssText='padding:45px 0 300px;transform-origin:top left';
      outer.append(inner);inner.append(el);
      el.style.cssText='display:block;box-sizing:border-box;width:'+(mode==='wide'?'60ch':'30ch')+';height:96px;min-height:0;overflow:auto;font:16px/24px monospace;padding:7px;border:2px solid;white-space:pre-wrap';
      el.focus();
    },mode);
    const editor=page.locator('#editor');
    await page.waitForTimeout(400);
    await editor.evaluate((el,mode)=>{
      const text=mode==='hard'?'длинная строка с переносом '.repeat(10)+'\nпро':
        mode==='wide'?'про':('я'.repeat(24)+' ').repeat(9)+'про';
      if(el.isContentEditable){el.textContent=text;getSelection().collapse(el.firstChild,text.length);}
      else{el.value=text;el.setSelectionRange(text.length,text.length);}
      el.scrollTop=el.scrollHeight;
    },mode);
    if(mode==='soft-settled')await page.waitForTimeout(150);
    await page.keyboard.insertText('гр');
    await editor.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    let visible=false;
    try{await page.locator(ghost).waitFor({state:'visible',timeout:5000});await privateText(page,ghost);visible=true;}
    catch(e){/* Report observation independently, not a required test. */}
    const data=await editor.evaluate(el=>({selection:[el.selectionStart,el.selectionEnd],
      focus:el.getRootNode().activeElement===el,scrollTop:el.scrollTop,scrollHeight:el.scrollHeight,
      clientHeight:el.clientHeight,clientWidth:el.clientWidth,field:el.getBoundingClientRect().toJSON(),
      trace:JSON.parse(document.documentElement.dataset.t9TestTrace||'[]')}));
    console.log(JSON.stringify({kind,mode,visible,...data}));
  }finally{await page.close();}
}
async function main(){
  const {server,baseUrl}=await startStaticServer();
  try{
    await withFirefoxSettings(dist,{popupLayout:'ghost',ghostDisplay:'inline',learningEnabled:false,autoCapitalize:false},async context=>{
      if(process.argv.includes('--geometry')){
        for(const [kind,shadow] of [['textarea',false],['contenteditable',false],['textarea',true]]){
          const page=await context.newPage();
          try{await require('./ghost').geometry(page,baseUrl,kind,shadow);}
          catch(e){
            console.error('ORIGINAL GEOMETRY',kind,shadow,e.stack);
            console.log(JSON.stringify({kind,shadow,trace:await page.evaluate(()=>JSON.parse(document.documentElement.dataset.t9TestTrace||'[]'))}));
          }finally{await page.close();}
        }
      }else for(const kind of ['textarea','contenteditable'])for(const mode of ['soft','hard','wide','soft-settled'])await scenario(context,baseUrl,kind,mode);
    },instrumentedLaunch);
  }finally{server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
