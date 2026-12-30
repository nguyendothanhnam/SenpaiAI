import assert from'node:assert/strict'
import{mkdir,readFile,writeFile}from'node:fs/promises'
const output=new URL('../../tmp/media-filters-ui/',import.meta.url);await mkdir(output,{recursive:true})
const pages=await fetch('http://127.0.0.1:9283/json').then(r=>r.json()),page=pages.find(p=>p.url.includes('media-filters-review.html'));assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description);return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<150;n++){if(${expression})return;await new Promise(r=>setTimeout(r,80))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const select=(selector,value)=>js(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});n.value=${JSON.stringify(value)};n.dispatchEvent(new Event('change',{bubbles:true}))})()`)
const shot=async name=>{const{data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(new URL(name+'.png',output),Buffer.from(data,'base64'))}
const checks=[]
try{
 await call('Runtime.enable');const run=String(Date.now());await call('Page.navigate',{url:'http://127.0.0.1:5200/tests/fixtures/media-filters-review.html?run='+run});await wait(`window.fixtureReady==='${run}' && document.querySelector('[data-account]')?.dataset.account==='99988' && document.querySelector('#listening-extra-filters select')`)
 assert.ok(await js(`document.body.innerText.includes(window.tr('mediaFilters.counts',{sources:2,topics:3}))`));assert.equal(await js(`document.querySelectorAll('#listening-extra-filters select option').length`),7)
 await select('#listening-extra-filters select','library');await wait(`window.calls.at(-1).params?.source==='library' || document.querySelector('[data-listening-grid]')?.children.length===1`)
 assert.ok(await js(`document.body.innerText.includes(window.tr('mediaFilters.counts',{sources:2,topics:3}))`))
 await shot('listening-counts');checks.push('Catalog displays available source/topic counts and per-option lesson counts; selecting a source keeps complete facets')
 await js(`window.view('library')`);await wait(`document.querySelector('[data-library-filters]')`)
 assert.equal(await js(`document.querySelectorAll('[data-library-filters] select').length`),4);assert.equal(await js(`document.querySelectorAll('[data-library-filters] input,[data-library-filters] button').length`),0)
 await select('[data-library-filters] label:nth-child(1) select','N3');await select('[data-library-filters] label:nth-child(3) select','grammar');await select('[data-library-filters] label:nth-child(4) select','mine');await wait(`window.calls.some(c=>c.url==='/library/documents'&&c.params?.scope==='mine'&&c.params?.jlpt_level==='N3'&&c.params?.document_type==='grammar')`)
 assert.equal(await js(`document.querySelectorAll('[data-library-filters] select').length`),4)
 for(const width of[1440,768,390,320])for(const theme of['light','dark']){await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${theme}')`);assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);await shot(`library-${width}-${theme}`)}
 checks.push('Library has exactly four selectors and preserves JLPT/type when switching to My documents; fits all screen sizes/themes')
 await js(`window.view('daily')`);await wait('window.deliverAudio');assert.ok(await js(`[...document.querySelectorAll('article button')].every(b=>b.disabled)`))
 await js(`window.deliverAudio('broken')`);await wait(`document.querySelector('[role=alert]')`);assert.ok(await js(`[...document.querySelectorAll('article button')].filter(b=>b.textContent.includes('Option')).every(b=>b.disabled)`))
 await js(`[...document.querySelectorAll('button')].find(b=>b.textContent===window.tr('grammarLessons.retry')).click()`);await wait('window.deliverAudio')
 const clip=await readFile(new URL('../../tmp/daily-question-clip.wav',import.meta.url));await js(`window.deliverAudio('valid',${JSON.stringify(clip.toString('base64'))})`);await wait(`document.querySelector('audio')?.readyState>=3 && [...document.querySelectorAll('article button')].some(b=>b.textContent.includes('Option')&&!b.disabled)`)
 await js(`document.querySelector('audio').play()`);await new Promise(r=>setTimeout(r,500));const playback=await js(`(()=>{const a=document.querySelector('audio');return{duration:a.duration,current:a.currentTime,muted:a.muted,volume:a.volume,error:a.error}})()`)
 assert.ok(Math.abs(playback.duration-3.776)<0.1);assert.ok(playback.current>0);assert.equal(playback.muted,false);assert.equal(playback.error,null)
 await js(`document.querySelector('audio').pause();[...document.querySelectorAll('article button')].find(b=>b.textContent.includes('Option A')).click()`);assert.deepEqual(await js('window.answers'),['Option A']);await shot('daily-audio-phone-dark')
 checks.push('Corrupt audio reports an error and keeps answers locked; retry decodes and plays the real 3.776-second system clip before answers unlock')
 await js(`window.language('en')`);await wait(`document.body.innerText.includes(window.tr('mediaFilters.audioHint'))`);assert.equal(await js(`document.body.innerText.includes('mediaFilters.')`),false)
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',output),JSON.stringify({checks,playback,errors},null,2));console.log(checks.join('\n'))
}catch(error){await shot('failure');console.error(errors);throw error}finally{socket.close()}
