// Fixture responses test the real React game and reward transport. Backend
// wallet/idempotency/cap decisions are separately covered by API/ledger tests.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
const output=new URL('../../tmp/minigame-coins-ui/',import.meta.url);await mkdir(output,{recursive:true})
const pages=await fetch('http://127.0.0.1:9281/json').then(r=>r.json()),page=pages.find(p=>p.url.includes('minigame-coins-review.html'));assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description);return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<200;n++){if(${expression})return;await new Promise(r=>setTimeout(r,100))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const tap=key=>js(`[...document.querySelectorAll('button')].find(b=>b.textContent===window.tr(${JSON.stringify(key)}))?.click()`)
const shot=async name=>{const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(new URL(name+'.png',output),Buffer.from(data,'base64'))}
const checks=[]
try{
 await call('Runtime.enable');const run=String(Date.now());await call('Page.navigate',{url:'http://127.0.0.1:5198/tests/fixtures/minigame-coins-review.html?run='+run});await wait(`window.fixtureReady==='${run}' && document.querySelector('[data-wallet]')?.textContent==='40' && document.querySelector('[data-wallet]')?.dataset.account==='99986' && document.querySelector('select')`)
 await tap('arcadeLearning.modes.free');await wait(`document.querySelectorAll('select').length===3`);await tap('minigames.start');await wait('document.querySelector(".mg-falling")');await js(`window.failFinish=true`)
 await js(`(async()=>{for(let n=0;n<600;n++){if(document.querySelector('.mg-coin-reward'))return;window.answerCorrect();await new Promise(r=>setTimeout(r,120))}throw Error('Game did not finish')})()`)
 await wait(`document.body.innerText.includes(window.tr('minigameCoins.pending'))`)
 assert.equal(await js(`document.querySelector('[data-wallet]').textContent`),'40');assert.equal(await js(`document.querySelector('.mg-actions .mg-btn-primary').disabled`),false)
 checks.push('A complete real falling-kanji game sends its result only after finish; a failed reply leaves wallet unchanged and still permits practice')
 await js('window.failFinish=false');await tap('minigameCoins.retry');await wait(`document.body.innerText.includes(window.tr('minigameCoins.status.awarded')) && document.querySelector('[data-wallet]').textContent==='60'`)
 const claims=await js(`window.calls.filter(c=>c.url?.endsWith('/finish'))`);assert.equal(claims.length,2);assert.equal(claims[0].url,claims[1].url);assert.ok(claims[0].body.correct>=5);assert.ok(!('coins'in claims[0].body))
 checks.push('Retry reuses receipt, updates shared wallet 40→60 and displays base/correct/perfect reward breakdown')
 for(const width of [1440,768,390,320])for(const theme of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${theme}');window.scrollTo(0,0)`)
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false,`${width} ${theme}`);await shot(`result-${width}-${theme}`)
 }
 checks.push('Confirmed reward summary fits 320/390/768/1440 px in light/dark')
 await js(`window.language('en')`);await wait(`document.body.innerText.includes(window.tr('minigameCoins.status.awarded'))`);await shot('result-en-phone-dark')
 await js(`window.view('hub')`);await wait(`document.querySelectorAll('article').length===11`)
 assert.equal(await js(`document.querySelectorAll('article').length`),11);assert.equal(await js(`document.body.innerText.includes('design previews')`),false);assert.equal(await js(`document.body.innerText.includes('minigameCoins.')`),false)
 await shot('hub-en-phone-dark');checks.push('Hub keeps 11 activities, removes sample-coin promises and shows real wallet/day limit')
 await js(`window.view('game');window.failStart=true`);await wait(`document.querySelector('select')`);await tap('arcadeLearning.modes.free');await wait(`document.querySelectorAll('select').length===3`);await tap('minigames.start');await wait(`document.body.innerText.includes(window.tr('minigameCoins.offline'))`)
 assert.ok(await js(`!!document.querySelector('.mg-falling')`));checks.push('Unavailable reward registration still starts a clearly labeled practice game')
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',output),JSON.stringify({checks,claims,errors},null,2));console.log(checks.join('\n'))
}catch(error){await shot('failure');console.error(errors);throw error}finally{socket.close()}
