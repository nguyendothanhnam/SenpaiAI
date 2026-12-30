// Vite 5193 + isolated headless Chrome 9276; fixture data, no writes to live accounts.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const artifacts=new URL('../../tmp/library-recovery-ui/',import.meta.url);await mkdir(artifacts,{recursive:true})
const pages=await fetch('http://127.0.0.1:9276/json').then(r=>r.json());const page=pages.find(p=>p.url.includes('library-review.html'));assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description);return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<100;n++){if(${expression})return;await new Promise(r=>setTimeout(r,80))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const checks=[]
try{
 await call('Runtime.enable');await call('Page.reload');await wait('document.querySelector("[data-library-stats]") && document.querySelectorAll("article").length===12')
 for(const language of ['vi','en']){
  await js(`window.language('${language}')`);await wait(`document.querySelector('[data-library-stats]').textContent.includes(window.tr('library.stats.totalDocuments'))`)
  const labels=await js(`[...document.querySelectorAll('[data-library-stats] p')].map(p=>p.textContent)`)
  assert.equal(labels.length,6);assert.ok(labels.includes('31'))
  assert.equal(await js(`document.querySelector('[data-library-stats]').textContent.includes(window.tr('library.stats.vectorChunks'))`),false)
  for(const key of ['totalDocuments','documentTypes','jlptLevels','vectorChunks'])assert.equal(await js(`document.querySelector('[data-library-stats]').textContent.includes(window.tr('library.workspace.statsHelp.${key}'))`),false)
  for(const width of [1440,768,390,320])for(const theme of ['light','dark']){
   await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${theme}');window.scrollTo(0,0)`);await new Promise(r=>setTimeout(r,80))
   assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false)
   assert.equal(await js(`getComputedStyle(document.querySelector('[data-library-stats]')).gridTemplateColumns.split(' ').length`),width<640?1:3)
   if(language==='vi'){const screenshot=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL(`stats-${width}-${theme}.png`,artifacts),Buffer.from(screenshot.data,'base64'))}
  }
  checks.push(`${language}: 3 compact statistics, no descriptions/index statistic; 320/390/768/1440 px light/dark without overflow`)
 }
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',artifacts),JSON.stringify({checks,errors},null,2));console.log(checks.join('\n'))
}finally{socket.close()}
