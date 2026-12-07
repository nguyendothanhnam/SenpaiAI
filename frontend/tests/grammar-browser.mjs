// Run Vite on 5201 and a separate headless Chrome with --remote-debugging-port=9284
// at /tests/fixtures/grammar-review.html, then: node tests/grammar-browser.mjs
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const artifacts=new URL('../../tmp/grammar-ui-review/',import.meta.url);await mkdir(artifacts,{recursive:true})
const pages=await fetch(`http://127.0.0.1:${process.env.GRAMMAR_CDP_PORT||9284}/json`).then(response=>response.json())
const page=pages.find(item=>item.type==='page')
assert.ok(page,'Open the grammar review fixture in the isolated Chrome profile first')
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}))
let id=0;const waiting=new Map()
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){waiting.get(data.id)?.(data);waiting.delete(data.id)}})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;waiting.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description||JSON.stringify(data.exceptionDetails));return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<100;n++){if(${expression})return true;await new Promise(r=>setTimeout(r,80))}throw Error('Timed out: '+${JSON.stringify(expression)})})()`)
const tap=label=>js(`(()=>{const node=[...document.querySelectorAll('button')].find(n=>n.offsetParent!==null&&n.textContent.trim()===${JSON.stringify(label)});if(!node)throw Error('Button missing: '+${JSON.stringify(label)});if(node.disabled)throw Error('Button disabled: '+${JSON.stringify(label)});node.click()})()`)
const input=(selector,value)=>js(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)throw Error('Missing field: '+${JSON.stringify(selector)});const prototype=node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:node instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(node,${JSON.stringify(value)});node.dispatchEvent(new Event(node instanceof HTMLSelectElement?'change':'input',{bubbles:true}))})()`)
const shot=async name=>{const capture=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(new URL(name+'.png',artifacts),Buffer.from(capture.data,'base64'))}
const click=selector=>js(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)throw Error('Missing '+${JSON.stringify(selector)});node.focus();node.click()})()`)
const checks=[]
try {
 await call('Page.enable');await call('Page.navigate',{url:`http://127.0.0.1:${process.env.GRAMMAR_VITE_PORT||5201}/tests/fixtures/grammar-review.html`})
 await wait(`document.querySelectorAll('.grammar-card').length===20`)
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
 for(const theme of ['classic','than-khe','sakura'])for(const mode of ['light','dark'])for(const width of [1440,768,320]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<500})
  const language=width===768?'en':'vi'
  const result=await js(`(async()=>{
   window.theme('${theme}','${mode}');await window.language('${language}');await new Promise(r=>setTimeout(r,100));
   if(document.documentElement.scrollWidth>innerWidth)throw Error('Horizontal overflow at ${width}');
   const grid=document.querySelector('.grammar-cards');if(getComputedStyle(grid).gridTemplateColumns.split(' ').length!==(${width}>=768?2:1))throw Error('Wrong grid columns');
   if(document.querySelector('h1').textContent!=='${language==='vi'?'Học ngữ pháp':'Learn Grammar'}' && !document.querySelector('h1').textContent.toLowerCase().includes('grammar'))throw Error('Title translation');
   if(document.querySelector('main').innerText.includes('OpenJLPT'))throw Error('Header has data-source note');
   if(document.body.innerText.includes('grammarLessons.ui.'))throw Error('Missing translations');
   if(!window.fixtureCalls.some(call=>call.url==='/grammar-lessons'&&call.params.language==='${language}'))throw Error('Content language not requested');
   if('${language}'==='vi'&&[...document.querySelectorAll('.grammar-card-meaning')].some(node=>node.textContent.includes('recommendation')))throw Error('English content leaked into Vietnamese catalog');
   if(!getComputedStyle(document.querySelector('main')).fontFamily.includes('Be Vietnam Pro'))throw Error('Wrong UI font');
   return {theme:'${theme}',mode:'${mode}',width:${width},language:'${language}'};
  })()`)
  checks.push(result)
  if(theme==='classic'&&[1440,320].includes(width))await shot(`${theme}-${mode}-${width}-grid`)
 }
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false})
 await js(`window.theme('classic','light');window.language('vi')`)
 assert.equal(await js(`document.querySelectorAll('.grammar-view').length`),0)
 assert.equal(await js(`document.querySelectorAll('.grammar-pagination select,.grammar-pagination>p,.grammar-pagination>form').length`),0)
 await input('.grammar-page-jump input','7');await js(`document.querySelector('.grammar-page-jump').requestSubmit()`)
 await wait(`document.querySelector('.grammar-pagination [aria-current=page]').textContent==='7'`)
 assert.equal(await js(`document.querySelectorAll('.grammar-card').length`),19)
 await input('.grammar-page-jump input','999');await js(`document.querySelector('.grammar-page-jump').requestSubmit()`)
 assert.equal(await js(`document.querySelector('.grammar-page-jump input').getAttribute('aria-invalid')`),'true')
 assert.equal(await js(`document.querySelector('.grammar-pagination [aria-current=page]').textContent`),'7')
 await input('.grammar-page-jump input','1');await js(`document.querySelector('.grammar-page-jump').requestSubmit()`)
 await wait(`document.querySelectorAll('.grammar-card').length===20`)
 await input('input[type=search]','nen on tap');await wait(`document.querySelectorAll('.grammar-card').length===1`)
 assert.equal(await js(`document.querySelector('.grammar-pagination [aria-current=page]').textContent`),'1')
 await click('.grammar-speech')
 assert.equal(await js(`window.speechCalls.filter(call=>call.text).at(-1).lang`),'ja-JP')
 assert.equal(await js(`window.speechCalls.filter(call=>call.text).at(-1).voice`),'ja-JP')
 await click('.grammar-card-open');await wait(`document.querySelector('[role=dialog] ruby')`)
 assert.ok(await js(`document.querySelector('[role=dialog]').contains(document.activeElement)`))
 assert.ok(await js(`document.querySelector('[role=dialog] a[href*="rule=100"]')!==null`))
 assert.ok(await js(`document.querySelector('[role=dialog] a[href*="NOTICE.md"]')!==null`))
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',modifiers:8})
 assert.ok(await js(`document.querySelector('[role=dialog]').contains(document.activeElement)`))
 await shot('classic-light-detail')
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'})
 await wait(`!document.querySelector('[role=dialog]')`)
 assert.ok(await js(`document.activeElement.classList.contains('grammar-card-open')`))
 await click('.grammar-card-open');await wait(`document.querySelectorAll('.grammar-status-choice').length===3`)
 await js(`window.saveDelay=300;document.querySelectorAll('.grammar-status-choice')[2].click();document.querySelectorAll('.grammar-status-choice')[2].click()`)
 await wait(`!document.querySelector('[role=dialog]')`)
 assert.equal(await js(`window.fixtureCalls.filter(call=>call.method==='put').length`),1)
 assert.ok(await js(`document.querySelector('.grammar-mastery').textContent.includes('2/139')`))
 await click('.grammar-card-open');await wait(`document.querySelectorAll('.grammar-status-choice')[2]?.getAttribute('aria-pressed')==='true'`)
 await click('.grammar-status-choice:nth-child(2)');await wait(`!document.querySelector('[role=dialog]')`)
 assert.ok(await js(`document.querySelector('.grammar-card').classList.contains('status-studied')`))
 await click('.grammar-card-open');await wait(`document.querySelectorAll('.grammar-status-choice').length===3`)
 await js(`window.fixtureFailures['/grammar-lessons/1/progress']=true`)
 await click('.grammar-status-choice:first-child');await wait(`document.querySelector('.grammar-modal-footer [role=alert]')`)
 assert.ok(await js(`document.querySelector('[role=dialog]')!==null`))
 assert.ok(await js(`document.querySelector('.grammar-card').classList.contains('status-studied')`))
 await click('.grammar-status-choice:first-child');await wait(`!document.querySelector('[role=dialog]')`)
 assert.ok(await js(`document.querySelector('.grammar-card').classList.contains('status-not_started')`))
 await input('input[type=search]','not a grammar lesson');await wait(`document.querySelector('.grammar-empty')`)
 await tap('Xóa bộ lọc');await wait(`document.querySelectorAll('.grammar-card').length===20`)
 await input('.grammar-filters select','');await wait(`document.querySelector('.grammar-mastery').textContent.includes('/149')`)
 await js(`window.go('/grammar/lessons/1')`);await wait(`document.querySelector('[role=dialog] ruby')`)
 await click('.grammar-modal-heading button');await wait(`!document.querySelector('[role=dialog]')`)
 await js(`window.noJapaneseVoice();window.go('/grammar/practice')`)
 await wait(`document.body.textContent.includes('Practice fixture')`)
 await js(`window.go('/grammar/lessons')`);await wait(`document.querySelector('.grammar-speech')`)
 assert.ok(await js(`document.querySelector('.grammar-speech').disabled`))
 await writeFile(new URL('checks.json',artifacts),JSON.stringify({layouts:checks,flows:['grid only, default 20, page jump and validation','accent-insensitive search','server progress and mastery','mastered to learning to reset','duplicate save suppression','save failure retains modal and progress','Japanese-only speech','missing Japanese voice','deep link','focus restoration and Escape','licenses and practice link']},null,2))
 console.log(JSON.stringify({layouts:checks.length,flows:11,artifacts:artifacts.pathname}))
} finally {socket.close()}
