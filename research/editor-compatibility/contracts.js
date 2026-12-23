'use strict';
// Isolated regression probes: execute production functions from the checked-out
// source, with deterministic mock DOM/event transport. NOT a real browser run.
// Exit 1 = at least one safety contract violation, 2 = harness error.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..', '..');
const editingPath = 'src/content/04_caret_and_editing.js';
const eventPath = 'src/content/08_autocorrect_and_events.js';

function getSource(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}
function extract(source, start, end) {
  const offset = source.indexOf('  function ' + start + '(');
  const stop = end ? source.indexOf('  function ' + end + '(', offset + 1) : source.length;
  if (offset < 0 || stop < offset) throw new Error('Production function not found: ' + start);
  return source.slice(offset, stop);
}
function run(body, source, check) {
  const result = vm.runInNewContext(body + '\n' + source + '\n' + check, {}, {timeout: 3000});
  return JSON.parse(JSON.stringify(result));
}
const results = [];
function probe(id, severity, source, expected, actual, rationale) {
  const passed = JSON.stringify(expected) === JSON.stringify(actual);
  results.push({id, severity, evidence: 'production function / mock DOM or transport (not browser)',
    source, status: passed ? 'PASS' : 'VIOLATION', expected, actual, rationale});
}
try {
  const editing = getSource(editingPath);
  const events = getSource(eventPath);
  const replaceCE = extract(editing, 'replaceContentEditableText');
  const nativeInput = extract(editing, 'replaceInputFieldText', 'replaceContentEditableText');
  const asyncCorrection = extract(events, 'tryAsyncAutocorrectAfterTrigger', 'tryUndoLastAcceptedSuggestion');

  // Handler can legitimately cancel a synthetic edit without mutating: the
  // fallback interprets cancellation as success. The keydown caller would
  // preventDefault on Space/Backspace/Tab when this helper returns true.
  const ceCancelActual = run(`
    let isProgrammaticEdit = false;
    const canReplaceRange = () => true, isTargetFocused = () => true;
    const sel = {rangeCount:0, removeAllRanges(){}, addRange(){}};
    const getSelectionForNode = () => sel;
    const document = {execCommand(){return false;}};
    const InputEvent = class {constructor(type, opts){Object.assign(this,opts,{type});}};
    const root = {textContent:'првиет',classList:{contains:()=>false},
      dispatchEvent(event){return false;}};
    const range = {toString(){return 'првиет';}};
  `, replaceCE, `
    ({applied:replaceContentEditableText(root,range,'привет '), text:root.textContent})
  `);
  probe('EDC-01-cancelled-beforeinput', 'P1 candidate',
    [editingPath + ':865-891,927-931', eventPath + ':141-196,1381-1391'],
    {applied:false,text:'првиет'}, ceCancelActual,
    'No successful edit if a canceled beforeinput caused no DOM change; otherwise original native trigger may be swallowed.');

  // A positive control: a managed editor that really handled the operation
  // via beforeinput must be recognized as successful, not inserted twice.
  const ceHandledActual = run(`
    let isProgrammaticEdit = false;
    const canReplaceRange = () => true, isTargetFocused = () => true;
    const sel = {rangeCount:0,removeAllRanges(){},addRange(){}};
    const getSelectionForNode = () => sel;
    const document = {execCommand(){return false;}};
    const InputEvent = class {constructor(type,opts){Object.assign(this,opts,{type});}};
    const root = {textContent:'првиет',classList:{contains:()=>false},
      dispatchEvent(event){this.textContent=event.data; return false;}};
    const range = {toString(){return 'првиет';}};
  `, replaceCE, `
    ({applied:replaceContentEditableText(root,range,'привет '),text:root.textContent})
  `);
  probe('EDC-control-handled-beforeinput', 'control', [editingPath + ':865-891'],
    {applied:true,text:'привет '}, ceHandledActual,
    'A genuine canceled-and-handled beforeinput is not a failure.');

  // Delayed typo correction is initiated in one paragraph; the caret moves
  // to a separate paragraph while the editor remains focused. The transport
  // callback then sees the same suffix but must never edit this other node.
  // We hook the replacement helper to observe a proposed mutation, not
  // pretend that a real DOM was changed.
  function delayedProbe(move) {
    return run(`
      const performance={now:()=>1000};
      const settings={autocorrectTypos:true,autocorrectLayout:false,yoMode:'auto',learningEnabled:false};
      let latestAutocorrectRequestId=0,layoutEpoch=0,pendingAutoTrigger=null,composing=false,undoneSignature=null;
      const getFieldSignature=()=> 'first';
      const FALLBACK_EN_TO_RU={},FAST_TYPING_ASYNC_MAX_AFTER=64,WORD_CHAR_RE=/[a-zа-я]/i,ignoredWordsSet=new Set;
      const getRelevantSessionWords=()=>[],collectTopicWords=()=>[],reportClientLatency=()=>{},
        isExtensionActiveOnSite=()=>true,isTargetFocused=()=>true,applyCase=x=>x;
      let cb,attempt=null;
      const sendBackgroundMessage=(p,c)=>{cb=c};
      const first={id:'first'},second={id:'second'};
      const target={kind:'contenteditable',el:{contains:()=>true}};
      let currentNode=first;
      const getSelectionForNode=()=>({rangeCount:1,isCollapsed:true,getRangeAt:()=>({startContainer:currentNode})});
      const collectBackwardSegments=()=>[{text:currentNode===first?'один првиет ':'два првиет '}];
      const buildRangeForSuffix=()=>({toString:()=> 'првиет ',node:currentNode.id});
      const replaceContentEditableText=(el,r,txt)=>{attempt={node:r.node,text:txt};return false;};
    `, asyncCorrection, `
      tryAsyncAutocorrectAfterTrigger(target,{prefix:'првиет',start:5,end:11,
        prevWord:'один',blockSignatureText:'один првиет'},' ');
      ${move ? 'currentNode=second;' : ''}
      cb({ok:true,autocorrect:'привет',autocorrectReason:'typo'});
      attempt
    `);
  }
  probe('EDC-control-async-same-node', 'control', [eventPath + ':407-473'],
    {node:'first', text:'привет '}, delayedProbe(false),
    'Normal delayed typo result should reach original node.');
  probe('EDC-02-async-caret-moved', 'P1 candidate',
    [eventPath + ':199-205,407-473,1642-1728,1916-1928'],
    null, delayedProbe(true),
    'Never retarget a delayed correction to another matching suffix in a different paragraph of the same editor.');

  // Controlled input formatter changes the semantic representation but keeps
  // the delimiter. execCommand reports a handled edit. The helper returns
  // false on transformed value; its keydown caller may let native Space run
  // afterwards. This models only the helper/caller contract, not browser
  // framework event order or duplicate insertion evidence.
  const controlledActual = run(`
    let isProgrammaticEdit=false;
    const canReplaceInput=()=>true,isTargetFocused=()=>true;
    class HTMLInputElement{};class HTMLTextAreaElement{};
    const inputHistory=new WeakMap;
    const el={tagName:'INPUT',value:'првиет',selectionStart:6,selectionEnd:6,
      selectionDirection:'none',setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}};
    const document={queryCommandSupported(){return true},
      execCommand(cmd,unused,replacement){el.value=replacement.toUpperCase();
        el.selectionStart=el.selectionEnd=el.value.length;return true}};
  `, nativeInput, `
    const applied=replaceInputFieldText(el,'привет ',0,6);
    ({triggerSuppressionRequested:applied,textAfterHelper:el.value})
  `);
  probe('EDC-03-controlled-formatter-contract', 'P1 candidate',
    [editingPath + ':742-768',eventPath + ':1381-1391'],
    {triggerSuppressionRequested:true,textAfterHelper:'ПРИВЕТ '}, controlledActual,
    'A managed input can reformat the successful edit; do not allow native trigger a second time when the delimiter is already present.');

  const violations=results.filter(r=>r.status==='VIOLATION').length;
  console.log(JSON.stringify({kind:'mock-contract-regressions',browserExecuted:false,
    summary:{total:results.length,passed:results.length-violations,violations},results},null,2));
  process.exitCode = violations ? 1 : 0;
} catch (error) {
  console.error(JSON.stringify({kind:'mock-contract-regressions',status:'HARNESS_ERROR',message:error.message},null,2));
  process.exitCode = 2;
}
