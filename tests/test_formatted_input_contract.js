'use strict';
// EDC-03: exercise the exact production input helper and its synchronous
// key-trigger caller with a deterministic formatter, not a mock replacement.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
function extract(file, from, to) {
  const source = fs.readFileSync(path.join(root, 'src/content', file), 'utf8');
  const start = source.indexOf('  function ' + from + '(');
  const end = source.indexOf('  function ' + to + '(', start + 1);
  assert(start >= 0 && end > start, 'production function boundaries');
  return source.slice(start, end);
}
const helper = extract('04_caret_and_editing.js','replaceInputFieldText','replaceContentEditableText');
const caller = extract('08_autocorrect_and_events.js','applyAutocorrectNow','tryAsyncAutocorrectAfterTrigger');
function check(mode, initial, start, end, transformed, caret, expected, consumed, logged) {
  const setup = `
    let latestRequestId=0,layoutEpoch=0,latestAutocorrectRequestId=0,pendingAutoTrigger=null,
      lastAcceptedSuggestion=null,ignoreScrollUntil=0,isProgrammaticEdit=false,
      dismissedSignature=null,undoneSignature=null,lastAutocorrect={old:true},autocorrectLogSeq=0;
    let logs=0, commits=0, edits=0, hidden=0;
    const settings={learningEnabled:true,showSuggestions:false,bigramSuggestions:false};
    const performance={now:()=>0}, canReplaceInput=()=>true,isTargetFocused=()=>true,
      isSensitiveField=()=>false,countChars=s=>s.length,recordSpeed=()=>{},excludeSpeedEdit=()=>{},
      recordSessionTopicWord=()=>{},debugLog=()=>{},hidePopup=()=>{hidden++},showAutocorrectToast=()=>{},
      recordLastAutocorrect=()=>{logs++},sendBackgroundMessage=()=>{commits++},updateForTarget=()=>{};
    class HTMLInputElement{};class HTMLTextAreaElement{};
    const inputHistory=new WeakMap;
    const el={tagName:'INPUT',value:initial,selectionStart:end,selectionEnd:end,selectionDirection:'none',
      setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}};
    const document={queryCommandSupported(){return true},execCommand(cmd,unused,replacement){
      edits++; const result=el.value.slice(0,el.selectionStart)+replacement+el.value.slice(el.selectionEnd);
      if(mode==='refused') return true; // selection deliberately still contains selected typo
      el.value=mode==='ordinary'?result:transformed;
      el.setSelectionRange(mode==='ordinary'?start+replacement.length:caret,mode==='ordinary'?start+replacement.length:caret);
      return true;
    }};
  `;
  const result = vm.runInNewContext(setup + helper + caller + `
    const applied=applyAutocorrectNow({kind:'input',el},{prefix:'првиет',start,end},'привет',' ',false,'typo');
    if(!applied) {
      // Model the original key's default action over the current selection.
      const offset=el.selectionStart+1;
      el.value=el.value.slice(0,el.selectionStart)+' '+el.value.slice(el.selectionEnd);
      el.setSelectionRange(offset,offset);
    }
    ({applied,value:el.value,caret:el.selectionStart,logs,commits,edits,hidden,history:inputHistory.has(el)})
  `, {mode,initial,start,end,transformed,caret}, {timeout:3000});
  assert.equal(result.value, expected, mode + ': final value');
  assert.equal(result.applied, consumed, mode + ': trigger consumption');
  assert.equal(result.logs, logged, mode + ': exact correction log');
  assert.equal(result.commits, logged, mode + ': learning commit');
  assert.equal(result.history, Boolean(logged), mode + ': exact input history only');
  assert.equal(result.edits, 1, mode + ': no second programmatic mutation');
  return result;
}
check('ordinary','првиет',0,6,null,null,'привет ',true,1);
check('uppercase','првиет',0,6,'ПРИВЕТ ',7,'ПРИВЕТ ',true,0);
check('wrap','првиет',0,6,'[привет] ',9,'[привет] ',true,0);
check('strip','првиет',0,6,'ПРИВЕТ',6,'ПРИВЕТ ',false,0);
check('refused','првиет',0,6,null,null,'првиет ',false,0);
check('surrounding','alpha првиет omega',6,12,'alpha ПРИВЕТ  omega',13,'alpha ПРИВЕТ  omega',true,0);
check('unrelated-existing-space','alpha првиет omega',6,12,'alpha ПРИВЕТ omega',6,'alpha  ПРИВЕТ omega',false,0);
console.log('✓ EDC-03 native trigger consumption, exact history/learning and refusal controls');
