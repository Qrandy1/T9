'use strict';
const assert=require('node:assert/strict');
const {resolveAcknowledgedPrivateText:resolve}=require('./e2e/acknowledged_private_text');
const view={revision:'50',ready:true,open:true,visible:true,parts:[{slot:'1',hiddenPrefix:true},{slot:'2',hiddenPrefix:false}]};
const labels={__revision:'50',__announcement:'программу','2':'амму'};
assert.equal(resolve(view,labels,view),'программу');
const phrase={...view,parts:[{slot:'3'},{slot:'4'}]};
const phraseLabels={__revision:'50','3':'времени','4':' суток'};
assert.equal(resolve(phrase,phraseLabels,phrase),'времени суток');
for(const patch of [{ready:false},{open:false},{visible:false},{revision:''}]){
  assert.equal(resolve({...view,...patch},labels,view),null);
  assert.equal(resolve(view,labels,{...view,...patch}),null);
}
assert.equal(resolve(view,{...labels,__revision:'49'},view),null);
assert.equal(resolve(view,labels,{...view,revision:'51'}),null);
assert.equal(resolve(view,labels,{...view,parts:[{slot:'5'}]}),null);
assert.equal(resolve(view,{...labels,'2':''},view),null);
assert.equal(resolve(view,{__revision:'50',__announcement:'программу'},view),null);
assert.equal(resolve(phrase,{__revision:'50','3':'времени'},phrase),null);
assert.equal(resolve(view,{...labels,__announcement:'wrong'},view),null);
assert.equal(resolve(null,labels,view),null);
console.log('PASS acknowledged private display read (18 positive/negative controls)');
