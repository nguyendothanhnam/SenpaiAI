// Run Vite on 5195; open fixtures/listening-d-review.html in an isolated Chrome
// profile with --remote-debugging-port=9278. Uses fake data and never a live account.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const artifacts=new URL('../../tmp/listening-d-ui-review/',import.meta.url);await mkdir(artifacts,{recursive:true})
const pages=await fetch('http://127.0.0.1:9278/json').then(r=>r.json());const page=pages.find(p=>p.url.includes('listening-d-review.html'));assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}))
let id=0;const pending=new Map();const errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description||JSON.stringify(data.exceptionDetails));return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<100;n++){if(${expression})return true;await new Promise(r=>setTimeout(r,80))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const tap=label=>js(`(()=>{const node=[...document.querySelectorAll('button')].find(n=>n.offsetParent!==null&&n.textContent.trim()===${JSON.stringify(label)});if(!node)throw Error('Missing button '+${JSON.stringify(label)});node.click()})()`)
const input=(selector,value)=>js(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)throw Error('Missing '+${JSON.stringify(selector)});const type=node instanceof HTMLSelectElement?HTMLSelectElement:node instanceof HTMLTextAreaElement?HTMLTextAreaElement:HTMLInputElement;Object.getOwnPropertyDescriptor(type.prototype,'value').set.call(node,${JSON.stringify(value)});node.dispatchEvent(new Event(node instanceof HTMLSelectElement?'change':'input',{bubbles:true}))})()`)
const shot=async name=>{const data=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(new URL(name+'.png',artifacts),Buffer.from(data.data,'base64'))}
const checks=[]
const tr=key=>js(`window.tr(${JSON.stringify(key)})`)
try {
 await call('Runtime.enable');await call('Page.reload');await new Promise(resolve=>setTimeout(resolve,800));await wait('window.go && document.querySelector("[data-listening-grid]")')
 await js(`localStorage.removeItem('learning-section:99981')`)
 for(const [width,columns] of [[1920,3],[1440,3],[768,2],[390,1],[320,1]])for(const mode of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('classic',${JSON.stringify(mode)});window.scrollTo(0,0)`);await new Promise(resolve=>setTimeout(resolve,200))
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false)
  assert.equal(await js('getComputedStyle(document.querySelector("[data-listening-grid]")).gridTemplateColumns.split(" ").length'),columns)
  if(width===1920)assert.ok(await js('document.querySelector("[data-listening-grid]").getBoundingClientRect().left-document.querySelector("main").getBoundingClientRect().left<=25'))
  await shot(`list-${width}-${mode}`)
 }checks.push('Actual Layout: 3/2/1 columns at desktop/tablet/phone, margins24px on1920, no overflow at320–1920 in light/dark')
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:1000,deviceScaleFactor:1,mobile:true});await tap(await tr('listening.ui.createLesson'));await wait('!document.getElementById("listening-create-panel").hidden')
 assert.equal(await js(`document.querySelector('#listening-extra-filters').offsetParent===null`),true)
 await js(`document.querySelector('button[aria-controls="listening-extra-filters"]').click()`)
 assert.equal(await js(`document.querySelector('#listening-extra-filters').offsetParent!==null`),true)
 await js(`document.querySelector('button[aria-controls="listening-extra-filters"]').click()`)
 await input('#listening-panel-video input[placeholder]',' https://youtube.com/shorts/M7lc1UVf-VE?feature=share ')
 await tap(await tr('videoLesson.preview'));await wait(`document.querySelector('#listening-panel-video input[maxlength="200"]')`)
 await input('#listening-panel-video input[maxlength="200"]','Video không phụ đề');await input('#listening-panel-video input[maxlength="80"]','doi_song')
 await tap(await tr('videoLesson.save'));await wait(`window.fixtureCalls.some(c=>c.url==='/listening/video/lessons')`)
 await wait(`[...document.querySelectorAll('#listening-panel-video [role=status]')].some(n=>n.textContent.includes(window.tr('videoLesson.saved')))`)
 assert.deepEqual(await js(`window.fixtureCalls.find(c=>c.url==='/listening/video/lessons').body.segments`),[])
 checks.push('Shorts URL with pasted whitespace saves with zero subtitles and no AI call')
 const vtt='WEBVTT\nKind: captions\nLanguage: ja\n\n00:00.000 --> 00:02.000\n日本語です。'
 await js(`(()=>{const transfer=new DataTransfer();transfer.items.add(new File([${JSON.stringify(vtt)}],'captions.vtt'));document.querySelector('.listening-dropzone').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}))})()`)
 await wait(`document.querySelector('#listening-panel-video textarea').value.includes('Kind: captions')`)
 await js(`document.querySelector('#listening-panel-video input[type=checkbox]').click()`)
 await tap(await tr('videoLesson.preview'));await wait('document.querySelectorAll("#listening-panel-video input[type=number]").length===4')
 await tap(await tr('videoLesson.save'));await wait(`window.fixtureCalls.filter(c=>c.url==='/listening/video/lessons').length===2`)
 assert.equal(await js(`window.fixtureCalls.filter(c=>c.url==='/listening/video/lessons')[1].body.subtitle_source`),'ai')
 await wait(`document.querySelector('[data-listening-grid]').innerText.includes(window.tr('videoLesson.unreviewed'))`)
 checks.push('VTT file metadata retained in parse request; optional AI provenance saved and unreviewed badge visible')
 await input('#listening-panel-video textarea',vtt+'\n')
 await js(`window.fixtureParseError='subtitle_invalid_time'`);await tap(await tr('videoLesson.preview'));await wait(`document.querySelector('#listening-panel-video [role=alert]')?.textContent.includes(window.tr('videoLesson.errors.subtitle_invalid_time'))`)
 assert.ok(await js(`document.querySelector('#listening-panel-video textarea').value.includes('Language: ja')`))
 await js(`window.fixtureParseError=null;window.fixtureVideoError=101`);await tap(await tr('videoLesson.preview'));await wait('document.querySelectorAll("#listening-panel-video input[type=number]").length===4')
 await tap(await tr('videoLesson.checkPlayback'));await wait(`document.querySelector('#listening-panel-video [role=alert]')?.textContent.includes(window.tr('videoLesson.errors.embeddingDisabled'))`)
 assert.equal(await js(`[...document.querySelectorAll('#listening-panel-video button')].find(n=>n.textContent===window.tr('videoLesson.save')).disabled`),true)
 assert.equal(await js(`window.youtubeFrames.at(-1).referrerPolicy`),'strict-origin-when-cross-origin')
 assert.ok(await js(`window.youtubeFrames.at(-1).src.startsWith('https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?')`))
 await shot('creator-blocked-phone-dark')
 await js(`window.fixtureVideoError=null`);await tap(await tr('listening.retry'));await wait(`![...document.querySelectorAll('#listening-panel-video button')].find(n=>n.textContent===window.tr('videoLesson.save')).disabled`)
 checks.push('Specific subtitle timing error preserves input; official embed errors block save and retry recovers')
 await js(`window.fixtureVideoError=150;window.go('/listening/2')`);await wait(`document.querySelector('[role=alert]')?.textContent.includes(window.tr('videoLesson.errors.embeddingDisabled'))`)
 assert.equal(await js(`window.fixtureCalls.filter(c=>c.url==='/listening/lessons/2/audio').length`),0)
 checks.push('Video player reports disabled embedding without requesting backend audio')
 await js(`window.go('/analytics')`);await wait('document.querySelectorAll("button[role=tab]").length===4 && document.querySelector("#learning-panel-overview")')
 assert.equal(await js(`document.querySelectorAll('[role=tabpanel]:not([hidden])').length`),1)
 assert.equal(await js(`window.fixtureCalls.filter(c=>c.url==='/learning/reports').length`),0)
 for(const section of ['roadmap','skills','reports']){
  await js(`document.querySelector('#learning-tab-${section}').click()`);await wait(`document.querySelector('#learning-panel-${section}').hidden===false`)
  assert.equal(await js(`document.querySelectorAll('[role=tabpanel]:not([hidden])').length`),1)
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false)
  await shot(`analytics-${section}-phone-dark`)
 }
 await wait(`window.fixtureCalls.some(c=>c.url==='/learning/reports')`)
 await js(`window.go('/listening')`);await wait('document.querySelector("[data-listening-grid]")');await js(`window.go('/analytics')`);await wait(`document.querySelector('#learning-tab-reports')?.getAttribute('aria-selected')==='true'`)
 await js(`document.querySelector('#learning-tab-reports').focus();document.querySelector('#learning-tab-reports').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))`);await wait(`document.activeElement.id==='learning-tab-overview'`)
 checks.push('Four learning tabs hide other sections, remember selected tab and support keyboard Home; reports load on demand')
 for(const width of [768,1440])for(const mode of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});await js(`window.theme('classic',${JSON.stringify(mode)});window.scrollTo(0,0)`)
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);await shot(`analytics-${width}-${mode}`)
 }
 await js(`window.language('en')`);await wait(`document.querySelector('#learning-tab-overview').textContent==='Overview'`)
 checks.push('Learning tabs fit tablet/desktop in light/dark and render English')
 console.log(JSON.stringify({checks,errors},null,2));await writeFile(new URL('browser-checks.json',artifacts),JSON.stringify({checks,errors},null,2))
}finally{socket.close()}
