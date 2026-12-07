import assert from 'node:assert/strict'
import{mkdir,writeFile}from'node:fs/promises'
const output=new URL('../../tmp/kanji-study-progress-ui/',import.meta.url);await mkdir(output,{recursive:true})
const pages=await fetch('http://127.0.0.1:9287/json').then(r=>r.json()),page=pages.find(p=>p.type==='page');assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:n,method,params}))})
const js=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<120;n++){if(${expression})return;await new Promise(r=>setTimeout(r,70))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const tap=key=>js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===window.tr('${key}')).click()`)
const glyph=()=>js(`document.querySelector('.study-glyph')?.textContent`)
const count=value=>wait(`document.querySelector('.study-progress-ring')?.getAttribute('aria-label')===window.tr('kanjiStudy.reviewed',{count:${value},total:window.entries.filter(r=>r.jlpt==='N3').length})`)
const checks=[]
try{
 await call('Page.enable');await call('Runtime.enable');await call('Page.navigate',{url:'http://localhost:3000/tests/fixtures/kanji-study-progress.html'});await wait('window.fixtureReady && document.querySelector(".study-glyph")')
 await js(`window.resetProgress();window.mount(99962);window.mount(99961)`);await count(0)
 await tap('kanjiStudy.revealDetails');await count(0);assert.equal(await js(`window.calls.filter(c=>c.method==='put').length`),0)
 const first=await glyph();await tap('kanjiStudy.next');await count(1);assert.notEqual(await glyph(),first)
 await call('Page.reload');await wait('window.fixtureReady && document.querySelector(".study-glyph")');await count(1);assert.notEqual(await glyph(),first)
 checks.push('Confirmed review persists across a full page reload and resumes at an unreviewed character; reveal alone never saves')
 await js(`window.mount(99962)`);await count(0);await js(`window.mount(99961)`);await count(1)
 await js(`window.failSave=true`);const before=await glyph();await tap('kanjiStudy.next');await wait(`document.body.innerText.includes(window.tr('kanjiStudy.saveError'))`);await count(1);assert.equal(await glyph(),before)
 await js(`window.failSave=false`);await tap('kanjiStudy.retry');await count(2)
 checks.push('Second account has independent progress; failed saves preserve count and character and can be retried')
 await tap('kanjiStudy.meaningQuiz')
 await js(`(()=>{const character=document.querySelector('.study-glyph').textContent;const correct=window.entries.find(row=>row.kanji===character).meaning_vi;Array.from(document.querySelectorAll('.study-option')).find(b=>b.textContent!==correct).click()})()`);await count(2)
 await tap('kanjiStudy.meaningQuiz')
 await js(`(()=>{const character=document.querySelector('.study-glyph').textContent;const correct=window.entries.find(row=>row.kanji===character).meaning_vi;Array.from(document.querySelectorAll('.study-option')).find(b=>b.textContent===correct).click()})()`);await count(3)
 checks.push('Wrong quick-quiz answers do not mark progress; a correct answer saves the exact character')
 for(const character of ['倒','葉','日']){
  await js(`window.go('/daily')`);await wait(`document.querySelector('[data-character="${character}"] a')`)
  await js(`document.querySelector('[data-character="${character}"] a').click()`);await wait(`document.querySelector('.study-glyph')?.textContent==='${character}'`)
  assert.equal(await js(`document.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded')`),'true')
 }
 await js(`window.go('/kanji?mode=study&character='+encodeURIComponent('倒')+'&level=N5')`);await wait(`document.querySelector('.study-glyph')?.textContent==='倒'`);assert.equal(await js(`document.querySelector('.study-header select').value`),'N3')
 await js(`window.go('/kanji?mode=study&character='+encodeURIComponent('葉')+'&level=N3')`);await wait(`document.querySelector('.study-glyph')?.textContent==='葉'`)
 checks.push('Real explanation link component opens each exact legacy target; canonical links, wrong level hints and consecutive SPA targets work')
 for(const width of [1440,768,390,320])for(const mode of ['light','dark']){await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${mode}')`);assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);const{data}=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL(`target-${width}-${mode}.png`,output),Buffer.from(data,'base64'))}
 await js(`window.go('/kanji?mode=study&character='+encodeURIComponent('龍')+'&level=N3')`);await wait(`document.body.innerText.includes(window.tr('kanjiStudy.targetNotFound'))`);assert.equal(await glyph(),undefined)
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',output),JSON.stringify({checks,errors},null,2));console.log(checks.join('\n'))
}finally{socket.close()}
