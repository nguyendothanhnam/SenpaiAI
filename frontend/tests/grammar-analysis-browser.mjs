// Vite 5201; isolated Chrome 9284. Explicit fixtures exercise UI behavior, not model accuracy.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const output=new URL('../../tmp/grammar-analysis-ui/',import.meta.url);await mkdir(output,{recursive:true})
const pages=await fetch('http://127.0.0.1:9284/json').then(r=>r.json()),page=pages.find(p=>p.type==='page');assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description);return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<100;n++){if(${expression})return;await new Promise(r=>setTimeout(r,80))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const input=value=>js(`(()=>{const n=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(n,${JSON.stringify(value)});n.dispatchEvent(new Event('input',{bubbles:true}))})()`)
const submit=()=>js(`document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`)
const shot=async name=>{const {data}=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL(name+'.png',output),Buffer.from(data,'base64'))}
const checks=[]
try{
 await call('Runtime.enable');await call('Page.navigate',{url:'http://127.0.0.1:5201/tests/fixtures/grammar-analysis-review.html'});await wait('window.tr && document.querySelector("textarea")')
 await input('\u672a\u77e5\u8a9ePC\u3067\u6c34\u3092\u98f2\u307f\u307e\u305b\u3093\u3002');await submit();await wait('window.resolveAI && document.body.innerText.includes("PC")')
 assert.deepEqual(await js(`window.calls.filter(c=>c.url==='/analysis/grammar').map(c=>c.body.stage)`),['rules','full'])
 assert.ok(await js(`document.body.innerText.includes(window.tr('grammarAudit.progressAI'))`))
 assert.equal(await js(`document.querySelectorAll('details').length`),0)
 assert.equal(await js(`document.body.innerText.includes(window.tr('grammarAudit.report'))`),false)
 checks.push('Rule/dictionary results and AI progress remain; difficulty evidence and translation feedback panel removed')
 for(const width of [1440,768,390,320])for(const theme of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${theme}');window.scrollTo(0,0)`);await new Promise(r=>setTimeout(r,80))
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false,`${width} ${theme}`);await shot(`simplified-${width}-${theme}`)
 }
 await js(`window.resolveAI('complete')`);await wait(`document.body.innerText.includes('N\\u01b0\\u1edbc.')`)
 assert.equal(await js(`document.querySelectorAll('details').length`),0);checks.push('Sentence translation and vocabulary remain after completion')
 await js(`window.language('en')`);await wait(`document.querySelector('h1').textContent===window.grammarTr('analysis.title')`);await submit();await wait('window.resolveAI');await js(`window.resolveAI('timeout')`);await wait(`!document.body.innerText.includes(window.tr('grammarAudit.progressAI'))`)
 assert.ok(await js(`document.body.innerText.includes('PC')`));assert.equal(await js(`document.body.innerText.includes('grammarAudit.')`),false);checks.push('Language change and AI timeout retain the ordinary analysis flow')
 await call('Page.navigate',{url:'http://127.0.0.1:5201/tests/fixtures/grammar-practice-review.html'});await wait(`window.fixtureReady && window.calls.filter(c=>c.url==='/grammar-practice/patterns').length>=5`)
 await wait(`document.querySelector('main') || document.querySelector('h1')`)
 assert.equal(await js(`window.calls.some(c=>c.url.includes('/library/')||c.url.includes('generated-sets'))`),false)
 assert.equal(await js(`document.body.innerText.includes(window.tr('practiceC.saved'))`),false)
 assert.equal(await js(`document.body.innerText.includes(window.grammarTr('libraryTitle'))`),false)
 for(const width of [1440,768,390,320]){await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);await shot(`practice-${width}`)}
 checks.push('Practice setup still loads its question bank; saved AI sets and Library question generation controls removed')
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',output),JSON.stringify({checks,errors},null,2));console.log(checks.join('\n'))
}catch(error){await shot('failure');console.error(errors);throw error}finally{socket.close()}
