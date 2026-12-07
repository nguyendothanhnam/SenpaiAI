// Uses the running local application and real API, without fixture adapters.
// Supply a short-lived local test token through SENPAI_TEST_ACCESS_TOKEN (never logged).
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const base=new URL(process.env.SENPAI_WEB_URL||'http://localhost:3000')
assert.ok(['localhost','127.0.0.1'].includes(base.hostname),'This check only supports the local development app')
const token=process.env.SENPAI_TEST_ACCESS_TOKEN;assert.ok(token,'Provide a local test token')
const backend='http://localhost:8000/api'
const headers={Authorization:`Bearer ${token}`}
const userResponse=await fetch(backend+'/auth/me',{headers});assert.equal(userResponse.status,200)
const user=await userResponse.json();assert.equal(user.ui_language,'vi','Use an account already configured for Vietnamese; this test never edits the account')
const schema=await fetch('http://localhost:8000/openapi.json').then(r=>r.json())
assert.ok(schema.paths['/grammar-lessons'].get.parameters.some(p=>p.name==='language'),'The running backend is stale: language parameter is missing')
const catalog=await fetch(backend+'/grammar-lessons?level=N3&language=vi',{headers}).then(r=>r.json())
assert.equal(catalog.items.length,139);assert.ok(catalog.items.every(item=>item.content_language==='vi'))
const pages=await fetch(`http://127.0.0.1:${process.env.GRAMMAR_CDP_PORT||9285}/json`).then(r=>r.json())
const page=pages.find(p=>p.type==='page');assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}))
let id=0;const pending=new Map(),errors=[],requests=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text);if(data.method==='Network.requestWillBeSent'){const req=data.params.request;requests.push({method:req.method,url:req.url})}})
const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:n,method,params}))})
const js=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<150;n++){if(${expression})return;await new Promise(r=>setTimeout(r,100))}throw Error('Local UI did not become ready')})()`)
const input=async(value,selector='.grammar-page-jump input')=>js(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,${JSON.stringify(value)});node.dispatchEvent(new Event('input',{bubbles:true}))})()`)
const output=new URL('../../tmp/grammar-live-ui/',import.meta.url);await mkdir(output,{recursive:true})
let preload
try{
 await call('Page.enable');await call('Runtime.enable');await call('Network.enable')
 preload=await call('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin===${JSON.stringify(base.origin)}){localStorage.setItem('access_token',${JSON.stringify(token)});localStorage.setItem('senpai-ai-language','vi');localStorage.setItem('grammar-lessons-view:${user.id}',JSON.stringify({version:2,level:'N3',page:1,pageSize:10}));}`})
 await call('Page.navigate',{url:new URL('/grammar/lessons',base).href})
 await wait(`document.querySelectorAll('.grammar-card').length===20 && document.documentElement.lang==='vi'`)
 assert.equal(await js(`document.querySelectorAll('.grammar-pagination select,.grammar-pagination>p,.grammar-pagination>form').length`),0)
 const shown=await js(`Array.from(document.querySelectorAll('.grammar-card-meaning')).map(n=>n.textContent)`)
 assert.deepEqual(shown,catalog.items.slice(0,20).map(item=>item.meaning))
 assert.ok(await js(`document.querySelector('.grammar-pagination nav .grammar-page-jump input')?.placeholder==='…'`))
 for(const width of [1440,768,390,320]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500})
  await js(`document.querySelector('.grammar-pagination').scrollIntoView({block:'end'})`)
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false)
  const{data}=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL(`real-n3-${width}.png`,output),Buffer.from(data,'base64'))
 }
 await input('7');await js(`document.querySelector('.grammar-page-jump').requestSubmit()`);await wait(`document.querySelector('.grammar-pagination [aria-current=page]')?.textContent==='7'`)
 assert.equal(await js(`document.querySelectorAll('.grammar-card').length`),19)
 await input('999');await js(`document.querySelector('.grammar-page-jump').requestSubmit()`);assert.equal(await js(`document.querySelector('.grammar-pagination [aria-current=page]').textContent`),'7')
 await input('4');await js(`document.querySelector('.grammar-page-jump').requestSubmit()`);await wait(`document.querySelector('.grammar-pagination [aria-current=page]')?.textContent==='4'`)
 assert.equal(await js(`document.querySelectorAll('.grammar-page-jump input').length`),2)
 await input('1','.grammar-page-jump:last-of-type input');await js(`document.querySelector('.grammar-page-jump:last-of-type').requestSubmit()`);await wait(`document.querySelector('.grammar-pagination [aria-current=page]')?.textContent==='1'`)
 await js(`document.querySelector('.grammar-card-open').click()`);await wait(`document.querySelector('[role=dialog] .grammar-definition')`)
 const first=catalog.items[0]
 assert.ok(await js(`document.querySelector('[role=dialog]').textContent.includes(${JSON.stringify(first.meaning)})`))
 const details=await fetch(backend+`/grammar-lessons/${first.id}?language=vi`,{headers}).then(r=>r.json())
 assert.ok(details.examples[0].vi);assert.ok(await js(`document.querySelector('[role=dialog]').textContent.includes(${JSON.stringify(details.examples[0].vi)})`))
 assert.ok(requests.some(r=>r.url.includes('/grammar-lessons?')&&r.url.includes('language=vi')))
 assert.deepEqual(requests.filter(r=>new URL(r.url).pathname.includes('grammar-lessons')&&!['GET','OPTIONS'].includes(r.method)),[])
 assert.deepEqual(errors,[])
 const checks=['Real localhost:3000 UI displays 20 N3 lessons despite a stored size of 10','All 139 N3 API meanings are Vietnamese; first 20 DOM meanings match the real API','Ellipsis is the page field: page 7 has 19 items; 999 is rejected; page 1 restores 20','Real detail displays the API Vietnamese explanation and example','320/390/768/1440 px fit without horizontal overflow; no lesson progress writes']
 await writeFile(new URL('results.json',output),JSON.stringify({checks,errors},null,2));console.log(checks.join('\n'))
}catch(error){
 const state=await js(`({path:location.pathname,language:document.documentElement.lang,cards:document.querySelectorAll('.grammar-card').length,hasToken:!!localStorage.getItem('access_token')})`)
 console.error({state,errors,apiRequests:requests.filter(r=>r.url.includes(':8000/')).map(r=>({method:r.method,path:new URL(r.url).pathname}))})
 throw error
}finally{
 if(preload)await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:preload.identifier})
 await js(`localStorage.removeItem('access_token');localStorage.removeItem('refresh_token')`).catch(()=>undefined)
 socket.close()
}
