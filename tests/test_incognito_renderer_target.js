'use strict';
const assert = require('node:assert/strict');
const {selectOwnedRendererTarget: select} = require('./e2e/incognito_renderer_target');
const expectedURL = 'chrome-extension://' + 'a'.repeat(32) + '/privacy-display.html';
const identity = {expectedURL, browserContextId:'private', parentFrameId:'parent'};
const valid = {targetId:'renderer',type:'iframe',url:expectedURL,browserContextId:'private',parentFrameId:'parent'};
assert.equal(select([valid],identity),valid);
for (const replacement of [
  {type:'page'}, {url:'https://example.invalid/privacy-display.html'},
  {url:expectedURL+'?changed'}, {browserContextId:'ordinary'},
  {browserContextId:undefined}, {parentFrameId:'another-tab'},
  {parentFrameId:undefined}, {targetId:''}
]) assert.equal(select([{...valid,...replacement}],identity),null);
const other = {...valid,targetId:'other',parentFrameId:'other'};
assert.equal(select([other,valid],identity),valid);
assert.equal(select([valid,{...valid,targetId:'duplicate'}],identity),null);
assert.equal(select([valid],{...identity,browserContextId:undefined}),null);
assert.equal(select([valid],{...identity,parentFrameId:undefined}),null);
assert.equal(select([valid],{...identity,expectedURL:'https://example.invalid'}),null);
console.log('PASS trusted Chromium renderer target selection (14 positive/negative controls)');
