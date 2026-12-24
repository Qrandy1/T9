#!/usr/bin/env node
'use strict';
// Independently isolate the existing 18-D scenarios so one geometry failure
// cannot mask the rest of the matrix. Assertions/timeouts are unchanged.
// Run after node build.js all. Each group uses a clean temporary profile.
const assert=require('node:assert/strict');
const path=require('node:path');
const {startStaticServer,readEditorState,waitForVisibleT9Ui}=require('./run_e2e');
const {buildFixtures}=require('./build_fixtures');
const {withFirefoxSettings,launchFirefox}=require('./firefox');
const {geometry,layoutBurst,readPlainEditor}=require('./ghost');
const {typingCases}=require('./ghost_typing');
const {shadowKeys}=require('./frames');
const {runReliability}=require('./reliability');
const dist=path.resolve(__dirname,'../../dist/firefox');
const settings={popupLayout:'ghost',ghostDisplay:'inline',learningEnabled:false,autoCapitalize:false};
async function main(){
  await buildFixtures();
  const {server,baseUrl}=await startStaticServer();
  const failures=[];
  async function attempt(name,run){
    try{await run();console.log('[C2 PASS]',name);}
    catch(e){failures.push(name);console.error('[C2 FAIL]',name,e.stack);}
  }
  async function fresh(run){
    return withFirefoxSettings(dist,settings,async context=>{
      const page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      try{await run(page);assert.deepEqual(errors,[]);}
      finally{await page.close();}
    });
  }
  try{
    for(const kind of ['textarea','contenteditable']){
      await attempt('geometry '+kind,()=>fresh(page=>geometry(page,baseUrl,kind,false)));
      await attempt('layout burst '+kind,()=>fresh(page=>layoutBurst(page,baseUrl,kind)));
      await attempt('typing '+kind,()=>fresh(page=>typingCases(page,baseUrl,kind,readPlainEditor)));
    }
    await attempt('geometry open shadow',()=>fresh(page=>geometry(page,baseUrl,'textarea',true)));
    await attempt('shadow editor keys',()=>fresh(page=>shadowKeys(page,baseUrl)));
    const fixtures=['textarea','contenteditable','prosemirror'].map(kind=>({kind}));
    for(const command of ['Control+ArrowRight','Alt+ArrowRight','Alt+2']){
      await attempt('reliability '+command,async()=>{
        const context=await launchFirefox(dist);
        try{await runReliability({context,baseUrl,fixtures:command.startsWith('Control')?fixtures:[],readEditorState,waitForVisibleT9Ui,commands:[command]});}
        finally{await context.close();}
      });
    }
  }finally{server.close();}
  assert.deepEqual(failures,[],'Remaining 18-D grouped checks');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
