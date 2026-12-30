// Read-only check of real dictionary, saved progress and legacy/canonical lesson URLs.
import assert from 'node:assert/strict'
import{mkdir,writeFile}from'node:fs/promises'
const token=process.env.SENPAI_TEST_ACCESS_TOKEN;assert.ok(token)
const headers={Authorization:`Bearer ${token}`},api='http://localhost:8000/api'
const beforeResponse=await fetch(api+'/kanji-study/progress',{headers});assert.equal(beforeResponse.status,200,'The running backend/migration must include Kanji study progress')
const before=await beforeResponse.json()
const pages=await fetch('http://127.0.0.1:9287/json').then(r=>r.json()),page=pages.find(p=>p.type==='page');assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[],writes=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text);if(data.method==='Network.requestWillBeSent'){const req=data.params.request;if(req.url.includes('kanji-study/progress')&&!['GET','OPTIONS'].includes(req.method))writes.push(new URL(req.url).pathname)}})
const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:n,method,params}))})
const js=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<150;n++){if(${expression})return;await new Promise(r=>setTimeout(r,80))}throw Error('Real Kanji UI did not become ready')})()`)
const output=new URL('../../tmp/kanji-study-live-ui/',import.meta.url);await mkdir(output,{recursive:true});let preload
try{
 await call('Page.enable');await call('Runtime.enable');await call('Network.enable')
 preload=await call('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin==='http://localhost:3000'){localStorage.setItem('access_token',${JSON.stringify(token)});localStorage.setItem('senpai-ai-language','vi')}`})
 for(const [character,parameter,hint]of [['倒','character','N3'],['葉','search','N3'],['日','search','N3']]){
  const detail=await fetch(api+'/kanji/'+encodeURIComponent(character)).then(r=>r.json())
  await call('Page.navigate',{url:`http://localhost:3000/kanji?mode=study&${parameter}=${encodeURIComponent(character)}&level=${hint}`})
  await wait(`document.querySelector('.study-glyph')?.textContent===${JSON.stringify(character)}`)
  assert.equal(await js(`document.querySelector('.study-header select').value`),detail.jlpt)
  await wait(`document.querySelector('.study-memory button[aria-expanded]')?.getAttribute('aria-expanded')==='true'`)
  const list=await fetch(api+`/kanji/list?jlpt=${detail.jlpt}&limit=500`).then(r=>r.json())
  const expected=before.items.filter(record=>list.items.some(row=>row.kanji===record.character)).length
  await wait(`document.querySelector('.study-progress-ring')?.getAttribute('aria-label')?.includes('${expected} / ${list.total}')`)
  if(character==='倒')for(const width of [1440,390]){
   await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false)
   const{data}=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL(`real-dao-${width}.png`,output),Buffer.from(data,'base64'))
  }
 }
 assert.deepEqual(await fetch(api+'/kanji-study/progress',{headers}).then(r=>r.json()),before)
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
 const checks=['Actual localhost:3000 opens 倒 and 葉 rather than the first N3 card','Legacy search and canonical character links both work; 日 resolves to N5 despite an N3 hint','Real saved progress API matches UI counts; opening lessons does not write or change reviews']
 await writeFile(new URL('results.json',output),JSON.stringify({checks,errors,writes},null,2));console.log(checks.join('\n'))
}finally{
 if(preload)await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:preload.identifier})
 await js(`localStorage.removeItem('access_token');localStorage.removeItem('refresh_token')`).catch(()=>undefined);socket.close()
}
