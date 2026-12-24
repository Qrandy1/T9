'use strict';
const assert=require('node:assert/strict');
const {ceGeometryError,rendererError,withinGeometryTolerance:within}=require('./e2e/ghost_geometry_oracle');
const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height,midY:top+height/2});
const p={field:rect(52,149.4375,288.046875,96),glyph:rect(61,215.4375,48.015625,18),
  caret:rect(109,215.4375,0,18),word:rect(109,212.4375,36,24),frame:rect(0,0,1000,700),
  visible:true,ready:true,revision:'11',mode:'inline',overflow:162,slots:[{slot:'1',box:rect(109,212.4375,36,24)}]};
const r={revision:'11',boxes:[{slot:'1',box:rect(109,212.4375,36,24),glyph:rect(109,215.4375,38.40625,18),visible:true}]};
assert.equal(within(ceGeometryError(p)),true);
assert.equal(within(rendererError(p,r)),true);
for(const shift of [3.1,-3.1,4.015625]){
  assert.equal(within(ceGeometryError({...p,word:rect(109+shift,212.4375,36,24)})),false);
  assert.equal(within(ceGeometryError({...p,word:rect(109,212.4375+shift,36,24)})),false);
  assert.equal(within(rendererError(p,{...r,boxes:[{...r.boxes[0],glyph:rect(109+shift,215.4375,38,18)}]})),false);
}
for(const patch of [{ready:false},{visible:false},{mode:'chip'},{overflow:100},{slots:[]},{glyph:rect(61,215.4375,0,18)}])
  assert.equal(within(ceGeometryError({...p,...patch})),false);
assert.equal(within(rendererError(p,{...r,revision:'10'})),false);
assert.equal(within(rendererError(p,{...r,boxes:[]})),false);
assert.equal(within(rendererError(p,{...r,boxes:[...r.boxes,...r.boxes]})),false);
assert.equal(within(rendererError(p,{...r,boxes:[{...r.boxes[0],visible:false}]})),false);
assert.equal(within({dx:3,dy:0}),false);
assert.equal(within({dx:NaN,dy:0}),false);
console.log('PASS native CE + protected renderer geometry (23 positive/negative controls)');
