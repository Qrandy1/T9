'use strict';
// EDC-01 tests the actual production mutation helper, not a duplicate.
// Synthetic editor event handlers can accept, ignore, or explicitly decline.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root,'src/content/04_caret_and_editing.js'),'utf8');
const start = source.indexOf('  function replaceContentEditableText(');
assert(start >= 0);
const helper = source.slice(start);
function run(mode, backward=false) {
  return JSON.parse(JSON.stringify(vm.runInNewContext(`
    let isProgrammaticEdit=false;
    const node={nodeType:3,data:'првиет'}, trace=[];
    const range=(a,b)=>({startContainer:node,endContainer:node,startOffset:a,endOffset:b,
      get collapsed(){return this.startOffset===this.endOffset},toString(){return node.data.slice(this.startOffset,this.endOffset)},
      setStart(n,o){this.startContainer=n;this.startOffset=o},setEnd(n,o){this.endContainer=n;this.endOffset=o}});
    let current=range(backward?2:6,6),anchor=6,focus=backward?2:6;
    const sel={get rangeCount(){return 1},get isCollapsed(){return anchor===focus},
      get anchorNode(){return node},get focusNode(){return node},get anchorOffset(){return anchor},get focusOffset(){return focus},
      getRangeAt(){return current},removeAllRanges(){},
      addRange(r){current=r;anchor=r.startOffset;focus=r.endOffset},
      setBaseAndExtent(a,ao,f,fo){trace.push('restored');anchor=ao;focus=fo;current=range(Math.min(ao,fo),Math.max(ao,fo))},
      collapseToEnd(){current=range(current.endOffset,current.endOffset);anchor=focus=current.endOffset}};
    const canReplaceRange=()=>true,isTargetFocused=()=>true,getSelectionForNode=()=>sel;
    const document={execCommand(){trace.push('exec');return mode==='native-noop'},createRange(){return range(0,0)}};
    class InputEvent {constructor(type,opts){Object.assign(this,opts,{type})}getTargetRanges(){return this.targetRanges||[]}}
    class StaticRange {constructor(opts){Object.assign(this,opts)}}
    class DataTransfer {setData(type,data){this.data=data}getData(){return mode==='unreadable-paste'?'':this.data}}
    class ClipboardEvent {constructor(type,opts){Object.assign(this,opts,{type})}}
    const root={contains:n=>n===node,get textContent(){return node.data},classList:{contains:()=>mode.startsWith('quill')},
      dispatchEvent(ev){
        const type=ev.type==='paste'?'paste':ev.inputType;
        trace.push(type);
        const first=type==='insertReplacementText', second=type==='insertText';
        const decline=(mode==='cancel-first'&&first)||(mode==='cancel-second'&&second)||(mode==='cancel-paste'&&type==='paste')||
          (mode==='quill-cancel'&&first)||(mode==='invisible-only'&&first);
        const handled=(mode==='handled-first'&&first)||(mode==='native-noop'&&second)||(mode==='handled-paste'&&type==='paste')||(mode==='quill-handled'&&first);
        if(handled){node.data=ev.data||ev.clipboardData.data;current=range(7,7);anchor=focus=7;return false;}
        if(mode==='invisible-only'&&first)node.data='\\u200b'+node.data;
        return !decline;
      }};
    function dispatchInputEvent(){throw Error('Unexpected raw DOM fallback after explicit cancel/handle')}
    ` + helper + `
    const applied=replaceContentEditableText(root,range(0,6),'привет ');
    ({applied,text:node.data,anchor,focus,trace,isProgrammaticEdit})
  `, {mode,backward}, {timeout:3000})));
}
for(const [mode,events] of [
  ['cancel-first',['exec','insertReplacementText']],
  ['cancel-second',['exec','insertReplacementText','insertText']],
  ['cancel-paste',['exec','insertReplacementText','insertText','paste']],
  ['unreadable-paste',['exec','insertReplacementText','insertText']],
  ['quill-cancel',['insertReplacementText']],
  ['invisible-only',['exec','insertReplacementText']]
]){
  const result=run(mode);
  assert.equal(result.applied,false,mode+': cancellation is not a successful correction');
  assert.equal(result.text,mode==='invisible-only'?'\u200bпрвиет':'првиет',mode+': no second mutation');
  assert.deepEqual([result.anchor,result.focus],mode==='invisible-only'?[7,7]:[6,6],mode+': original visible caret restored');
  assert.deepEqual(result.trace,[...events,'restored'],mode+': no further fallback after cancellation');
  assert.equal(result.isProgrammaticEdit,false);
}
const backward=run('cancel-first',true);
assert.equal(backward.applied,false);
assert.deepEqual([backward.anchor,backward.focus],[6,2],'backward selection direction restored');
for(const [mode,events] of [
  ['handled-first',['exec','insertReplacementText']],
  ['native-noop',['exec','insertReplacementText','insertText']],
  ['handled-paste',['exec','insertReplacementText','insertText','paste']],
  ['quill-handled',['insertReplacementText']]
]){
  const result=run(mode);
  assert.equal(result.applied,true,mode+': actual edit is successful');
  assert.equal(result.text,'привет ');
  assert.deepEqual([result.anchor,result.focus],[7,7]);
  assert.deepEqual(result.trace,events,mode+': no second mutation');
  assert.equal(result.isProgrammaticEdit,false);
}
console.log('✓ EDC-01 declined / handled fallback, selection direction and no repeated mutations');
