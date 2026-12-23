'use strict';
/* Minimal native Firefox WebDriver BiDi adapter for this audit only. No mocked
 * extension APIs. insertText maps to consecutive *trusted keyboard* actions,
 * not OS paste/IME or Playwright's insertText; native CDP IME is unsupported. */
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const KEY={Backspace:'\uE003',Tab:'\uE004',Enter:'\uE007',Shift:'\uE008',Control:'\uE009',Alt:'\uE00A',Escape:'\uE00C',Space:' ',End:'\uE010',Home:'\uE011',ArrowLeft:'\uE012',ArrowUp:'\uE013',ArrowRight:'\uE014',ArrowDown:'\uE015',Delete:'\uE017',Meta:'\uE03D'};
async function openPort(){const s=net.createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
function deepFind(sel){
  // Playwright's CSS locators pierce open shadow roots. This suite uses one
  // specific cross-root ancestor chain (the T9 extension host), and ordinary
  // #id selectors within the native shadow input.
  const prefix='#ru-t9-extension-host ';
  if(sel.startsWith(prefix))return document.getElementById('ru-t9-extension-host')?.shadowRoot?.querySelector(sel.slice(prefix.length))||null;
  const find=root=>root.querySelector(sel)||Array.from(root.querySelectorAll('*')).map(el=>el.shadowRoot&&find(el.shadowRoot)).find(Boolean)||null;
  return find(document);
}
class Protocol {
  constructor(ws){this.ws=ws;this.seq=0;this.pending=new Map();this.listeners=[];ws.addEventListener('message',({data})=>{const r=JSON.parse(data);if(r.id&&this.pending.has(r.id)){const {resolve,reject,timer}=this.pending.get(r.id);this.pending.delete(r.id);clearTimeout(timer);r.type==='success'?resolve(r.result):reject(new Error(r.error+': '+r.message));} else if(r.type==='event'){for(const cb of this.listeners)cb(r.method,r.params);}});}
  send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('BiDi timeout '+method));},40000);this.pending.set(id,{resolve,reject,timer});this.ws.send(JSON.stringify({id,method,params}));});}
}
class Locator {
  constructor(scope,sel){this.scope=scope;this.sel=sel;}
  expr(){return '('+deepFind.toString()+')('+JSON.stringify(this.sel)+')';}
  async evaluate(fn,arg){return this.scope.evalExpression(`(async()=>{const el=${this.expr()};if(!el)throw new Error('locator not found: '+${JSON.stringify(this.sel)});return await (${fn.toString()})(el,${JSON.stringify(arg)??'undefined'});})()`);}
  async waitFor({state='visible',timeout=12000}={}){const deadline=Date.now()+timeout;while(Date.now()<deadline){const ok=await this.scope.evalExpression(`(()=>{const el=${this.expr()};const visible=el&&el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0&&getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none'&&Number(getComputedStyle(el).opacity)!==0; return ${state==='attached'?'!!el':state==='hidden'?'!visible':state==='detached'?'!el':'!!visible'};})()`);if(ok)return;await wait(100);}throw Error('locator '+this.sel+' not '+state+' in '+timeout+'ms');}
  async click(){await this.waitFor();const context=await this.scope.id();await this.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));const r=await this.scope.protocol.send('script.evaluate',{expression:this.expr(),target:{context},awaitPromise:false});if(r.type!=='success'||!r.result?.sharedId)throw Error('No BiDi element reference for '+this.sel);const sharedId=r.result.sharedId;await this.scope.protocol.send('input.performActions',{context,actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',x:0,y:0,duration:0,origin:{type:'element',element:{sharedId}}},{type:'pointerDown',button:0},{type:'pointerUp',button:0}]}]});this.scope.top.activeScope=this.scope;}
  async focus(){await this.evaluate(el=>el.focus());this.scope.top.activeScope=this.scope;}
  async textContent(){return this.evaluate(el=>el.textContent);}
  async inputValue(){return this.evaluate(el=>el.value);}
  async elementHandle(){return this;}
  async contentFrame(){return this.scope.frameLocator(this.sel);}
}
class Scope {
  constructor(protocol,top,idProvider){this.protocol=protocol;this.top=top;this.idProvider=idProvider;}
  id(){return this.idProvider();}
  locator(sel){return new Locator(this,sel);}
  async evalExpression(expression){const r=await this.protocol.send('script.evaluate',{expression:`(async()=>JSON.stringify({value:await (${expression})}))()`,target:{context:await this.id()},awaitPromise:true});if(r.type!=='success')throw new Error('page evaluate: '+(r.exceptionDetails?.text??JSON.stringify(r)));return JSON.parse(r.result.value).value;}
  async evaluate(fn,arg){return this.evalExpression(`(${fn.toString()})(${JSON.stringify(arg)??'undefined'})`);}
  frameLocator(sel){return new Scope(this.protocol,this.top,async()=>{const id=await this.id();const frameSrc=await this.locator(sel).evaluate(el=>el.src);const deadline=Date.now()+8000;while(Date.now()<deadline){const tree=await this.protocol.send('browsingContext.getTree',{root:id,maxDepth:1});const match=tree.contexts[0]?.children?.find(c=>c.url===frameSrc);if(match)return match.context;await wait(100);}throw Error('iframe context not found for '+sel);});}
}
class Page extends Scope {
  constructor(protocol,ctx,owner){super(protocol,null,async()=>ctx);this.top=this;this.activeScope=this;this.owner=owner;this.ctx=ctx;this.lastUrl='about:blank';this.pageErrors=[];this.handlers=[];this.keyboard={type:(text,opts)=>this.type(text,opts),insertText:text=>this.type(text,{delay:0}),press:key=>this.press(key)};}
  async goto(url,opts={}){if(!['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname))throw Error('Only local synthetic fixtures may be navigated');await this.protocol.send('browsingContext.navigate',{context:this.ctx,url,wait:opts.waitUntil==='domcontentloaded'?'interactive':'complete'});this.lastUrl=url;this.activeScope=this;}
  url(){return this.lastUrl;}
  context(){return this.owner;}
  on(name,cb){if(name==='pageerror')this.handlers.push(cb);}
  onLog(entry){if(entry.type==='javascript'&&entry.level==='error'){const e=new Error(entry.text);for(const cb of this.handlers)cb(e);}}
  async bringToFront(){await this.protocol.send('browsingContext.activate',{context:this.ctx});}
  async click(sel){return this.locator(sel).click();}
  async waitForFunction(fn,arg,opts={}){const timeout=opts.timeout??12000;const deadline=Date.now()+timeout;while(Date.now()<deadline){const value=await this.evalExpression(`Boolean((${fn.toString()})(${JSON.stringify(arg)??'undefined'}))`);if(value)return;await wait(100);}throw Error('waitForFunction timeout '+timeout+'ms');}
  waitForTimeout(ms){return wait(ms);}
  async close(){this.owner.pages.delete(this.ctx);await this.protocol.send('browsingContext.close',{context:this.ctx}).catch(()=>{});}
  async actions(actions){await this.protocol.send('input.performActions',{context:await this.activeScope.id(),actions:[{type:'key',id:'keyboard',actions}]});}
  async type(text,{delay=0}={}){const actions=[];for(const value of text){actions.push({type:'keyDown',value},{type:'keyUp',value});if(delay>0)actions.push({type:'pause',duration:delay});}if(actions.length)await this.actions(actions);}
  async press(key){const parts=key.split('+').map(x=>KEY[x]??x);const actions=[...parts.map(value=>({type:'keyDown',value})),...parts.slice().reverse().map(value=>({type:'keyUp',value}))];await this.actions(actions);}
}
class BrowserContext {
  constructor(protocol){this.protocol=protocol;this.pages=new Map();protocol.listeners.push((method,p)=>{if(method==='log.entryAdded'){const page=this.pages.get(p.source?.context);if(page)page.onLog(p);}});}
  async newPage(){const r=await this.protocol.send('browsingContext.create',{type:'tab'});const p=new Page(this.protocol,r.context,this);this.pages.set(r.context,p);return p;}
  async grantPermissions(){throw Error('Firefox BiDi clipboard permission override unsupported; use native activation');}
  async clearPermissions(){}
  async newCDPSession(){throw Error('Firefox native WebDriver BiDi does not expose Chromium CDP IME');}
}
async function launchFirefoxBiDi({executable,extensionDir,settings}){
  const bin=path.resolve(executable), binDir=path.dirname(bin), profile=await fs.mkdtemp(path.join(os.tmpdir(),'t9-bidi-profile-')), addon=await fs.mkdtemp(path.join(os.tmpdir(),'t9-bidi-addon-'));
  let child,ws,protocol,seedServer,readbackPromise; const token=randomUUID();
  async function cleanup(){if(seedServer)seedServer.close();if(ws)ws.close();if(child&&!child.killed){child.kill();await Promise.race([once(child,'exit').catch(()=>{}),wait(1000)]);}for(const dir of [profile,addon])await fs.rm(dir,{recursive:true,force:true}).catch(()=>{});}
  try{
    if(extensionDir) await fs.cp(extensionDir,addon,{recursive:true});
    if(extensionDir){
      // Give onInstalled time to finish, then seed the real storage API from
      // the disposable background copy and read it back after another delay.
      // Report only the explicit synthetic setting keys to a nonce-scoped
      // loopback listener. No production settings or user data are accessed.
      seedServer=http.createServer();
      readbackPromise=new Promise((resolve,reject)=>{
        seedServer.on('request',(req,res)=>{if(req.method!=='POST'||req.url!=='/'+token){res.writeHead(404);return res.end();}let data='';req.on('data',c=>{data+=c;if(data.length>10000)req.destroy();});req.on('end',()=>{try{const parsed=JSON.parse(data);res.writeHead(204);res.end();resolve(parsed);}catch(e){res.writeHead(400);res.end();reject(e);}});});
        seedServer.once('error',reject);
      });
      await new Promise(r=>seedServer.listen(0,'127.0.0.1',r));
      const target=`http://127.0.0.1:${seedServer.address().port}/${token}`;
      await fs.appendFile(path.join(addon,'background.js'),`\n;setTimeout(async()=>{const patch=${JSON.stringify(settings)};let result;try{ await browser.storage.local.set(patch); await new Promise(r=>setTimeout(r,1400)); const idx=await ensureReady(); if(idx.symSpellPromise) await idx.symSpellPromise; result={actual:await browser.storage.local.get(Object.keys(patch)),active:Object.fromEntries(Object.keys(patch).map(k=>[k,bgSettings[k]])),totalWords:idx.totalWords}; }catch(e){result={error:String(e)};} await fetch(${JSON.stringify(target)},{method:'POST',body:JSON.stringify(result)}).catch(()=>{});},2300);\n`);
    }
    const userPrefs=['app.update.enabled','browser.safebrowsing.downloads.enabled','browser.safebrowsing.malware.enabled','browser.safebrowsing.phishing.enabled','datareporting.healthreport.uploadEnabled','toolkit.telemetry.enabled'].map(k=>`user_pref(${JSON.stringify(k)}, false);`);
    await fs.writeFile(path.join(profile,'user.js'),userPrefs.join('\n'));
    const port=await openPort();child=spawn(bin,['--headless','--profile',profile,`--remote-debugging-port=${port}`,'about:blank'],{env:{...process.env,LD_LIBRARY_PATH:binDir+(process.env.LD_LIBRARY_PATH?':'+process.env.LD_LIBRARY_PATH:'')},stdio:['ignore','ignore','pipe']});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Firefox no BiDi listening message after 20s')),20000);child.stderr.on('data',data=>{if(data.toString().includes('WebDriver BiDi listening')){clearTimeout(timer);resolve();}});child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',(c,s)=>{clearTimeout(timer);reject(Error('Firefox exited '+c+' '+s));});});
    ws=new WebSocket(`ws://127.0.0.1:${port}/session`);await once(ws,'open');protocol=new Protocol(ws);
    const session=await protocol.send('session.new',{capabilities:{}});
    await protocol.send('session.subscribe',{events:['log.entryAdded']});
    protocol.listeners.push((method,p)=>{if(method==='network.beforeRequestSent'&&p.isBlocked){const u=new URL(p.request.url);protocol.send(['127.0.0.1','localhost','[::1]'].includes(u.hostname)?'network.continueRequest':'network.failRequest',{request:p.request.request}).catch(()=>{});}});
    // Block external HTTP(S) network loads, including browser fixture assets.
    await protocol.send('session.subscribe',{events:['network.beforeRequestSent']});
    await protocol.send('network.addIntercept',{phases:['beforeRequestSent'],urlPatterns:[{type:'pattern',protocol:'http'},{type:'pattern',protocol:'https'}]});
    const installed=extensionDir?await protocol.send('webExtension.install',{extensionData:{type:'path',path:addon}}):{extension:null};
    if(extensionDir&&installed.extension!=='ru-t9@dev.local')throw Error('Unexpected temporary extension ID '+installed.extension);
    let readback=null,active=null,totalWords=null;
    if(extensionDir){
      const timeout=new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Temporary extension settings/dictionary readiness timed out')),120000);t.unref();});
      const value=await Promise.race([readbackPromise,timeout]);
      if(value.error)throw Error('Settings seed: '+value.error);
      readback=value.actual;active=value.active;totalWords=value.totalWords;
      if(!readback||!active||Object.keys(settings).some(k=>readback[k]!==settings[k]||active[k]!==settings[k]))throw Error('Temporary extension settings readback mismatch: '+JSON.stringify({readback,active}));
      if(!(totalWords>100000))throw Error('Extension dictionary not ready: '+totalWords);
      seedServer.close();seedServer=null;
    }
    return {context:new BrowserContext(protocol),metadata:{browser:session.capabilities.browserName,version:session.capabilities.browserVersion,headless:session.capabilities['moz:headless'],extension:installed.extension,settingsReadback:readback,activeBackgroundSettings:active,dictionaryWordCount:totalWords,input:'native WebDriver BiDi key/pointer actions; insertText modeled by consecutive keystrokes, not native paste/IME'},close:async()=>{await protocol.send('session.end',{}).catch(()=>{});await cleanup();}};
  }catch(e){await cleanup();throw e;}
}
module.exports={launchFirefoxBiDi};
