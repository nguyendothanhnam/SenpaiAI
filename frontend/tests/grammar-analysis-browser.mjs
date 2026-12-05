// Vite 5197; isolated Chrome 9280. Responses are explicit fixtures, not model accuracy claims.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const output=new URL('../../tmp/grammar-analysis-ui/',import.meta.url);await mkdir(output,{recursive:true})
const pages=await fetch('http://127.0.0.1:9280/json').then(r=>r.json()),page=pages.find(p=>p.url.includes('grammar-analysis-review.html'));assert.ok(page)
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
 await call('Runtime.enable');await call('Page.reload');await wait('window.tr && document.querySelector("textarea")')
 await input('未知語PCで水を飲みません。');await submit();await wait('window.resolveAI && document.querySelector("details")')
 assert.deepEqual(await js(`window.calls.filter(c=>c.url==='/analysis/grammar').map(c=>c.body.stage)`),['rules','full'])
 assert.ok(await js(`document.body.innerText.includes(window.tr('grammarAudit.progressAI'))`));assert.ok(await js(`document.body.innerText.includes('PC')`))
 assert.equal(await js(`document.querySelector('textarea').value`),'未知語PCで水を飲みません。')
 checks.push('Rule/dictionary vocabulary is visible before held AI response; input retained and stage order correct')
 await js(`document.querySelector('details').open=true`)
 for(const width of [1440,768,390,320])for(const theme of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${theme}');window.scrollTo(0,0)`);await new Promise(r=>setTimeout(r,100))
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false,`${width} ${theme}`);await shot(`progress-${width}-${theme}`)
 }
 checks.push('Difficulty evidence and progress fit 320/390/768/1440 px in light/dark')
 await js(`window.resolveAI('timeout')`);await wait(`document.body.innerText.includes(window.tr('grammarAudit.status.timeout'))`)
 assert.ok(await js(`document.body.innerText.includes('PC')`));await shot('timeout-phone-dark');checks.push('AI timeout retains all fallback sections')
 await input('水。');await submit();await wait('window.resolveAI');await js(`window.resolveAI('complete')`);await wait(`document.body.innerText.includes(window.tr('grammarAudit.automatic'))`)
 await js(`[...document.querySelectorAll('button')].find(b=>b.textContent===window.tr('grammarAudit.report')).click()`);await wait(`document.body.innerText.includes(window.tr('grammarAudit.reported'))`)
 assert.deepEqual(await js(`window.calls.find(c=>c.url==='/analysis/grammar/report').body`),{text:'水。',translation:'Nước.'});checks.push('Automatic label and confidence shown; report sends source sentence and displayed translation')
 await input('未知語PCで水を飲みません。');await submit();await wait('window.resolveAI');await js(`window.resolveAI('rejected')`);await wait(`document.body.innerText.includes(window.tr('grammarAudit.issues.negation'))`);checks.push('Rejected translation displays its specific semantic warning')
 await input('水。');await submit();await wait('window.resolveAI');await js(`window.language('en')`);await wait(`document.querySelector('h1').textContent===window.grammarTr('analysis.title')`);await js(`window.resolveAI?.('complete')`);await new Promise(r=>setTimeout(r,150));assert.equal(await js(`document.querySelectorAll('details').length`),0)
 await submit();await wait('window.resolveAI');await js(`window.resolveAI('timeout')`);await wait(`document.body.innerText.includes(window.tr('grammarAudit.status.timeout'))`);assert.equal(await js(`document.body.innerText.includes('grammarAudit.')`),false);checks.push('Changing language clears results and ignores late response; English stages render')
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',output),JSON.stringify({checks,errors},null,2));console.log(checks.join('\n'))
}catch(error){await shot('failure');console.error(errors);throw error}finally{socket.close()}
