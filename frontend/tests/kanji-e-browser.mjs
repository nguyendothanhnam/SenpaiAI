import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const artifacts=new URL('../../tmp/kanji-e-ui-review/',import.meta.url);await mkdir(artifacts,{recursive:true})
const pages=await fetch('http://127.0.0.1:9279/json').then(r=>r.json());const page=pages.find(p=>p.url.includes('kanji-e-review.html'));assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description||JSON.stringify(data.exceptionDetails));return data.result.value}
const wait=expression=>js(`(async()=>{for(let i=0;i<100;i++){if(${expression})return;await new Promise(r=>setTimeout(r,80))}throw Error('Timeout '+${JSON.stringify(expression)})})()`)
const input=(selector,value)=>js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}))})()`)
const shot=async name=>{const {data}=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL(name+'.png',artifacts),Buffer.from(data,'base64'))}
const checks=[]
try{
 await call('Runtime.enable');await call('Page.reload');await wait('window.go && document.querySelectorAll("select").length===2 && document.querySelectorAll("main button").length>10')
 for(const width of [1440,768,390,320])for(const theme of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${theme}')`);await new Promise(r=>setTimeout(r,150));assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);await shot(`lookup-${width}-${theme}`)
 }
 checks.push('No horizontal overflow at 1440/768/390/320, light and dark')
 await input('input:not([type=number])','nước');await wait(`window.calls.at(-1).params?.search==='nước'`);await wait('document.querySelectorAll("main button").length<15')
 await js(`document.querySelectorAll('select')[0].value='reading';document.querySelectorAll('select')[0].dispatchEvent(new Event('change',{bubbles:true}))`);await input('input:not([type=number])','みず');await wait(`window.calls.at(-1).params?.search_mode==='reading'&&window.calls.at(-1).params?.search==='みず'`)
 assert.ok(await js(`document.querySelector('main').innerText.includes('水')`))
 await input('input[type=number]','4');await wait(`window.calls.at(-1).params?.stroke_count==='4'`)
 await input('select:nth-of-type(1)','meaning') // first select; reset query below
 await input('input:not([type=number])','');await input('input[type=number]','')
 await js(`document.querySelector('details').open=true;[...document.querySelectorAll('details button')].find(b=>b.textContent.includes('氵')).click()`);await wait(`window.calls.at(-1).params?.component==='氵'`)
 checks.push('Meaning/reading modes and stroke/component filters send explicit API parameters')
 await js(`document.querySelector('details button').click();document.querySelector('details').open=false`)
 await js(`document.querySelector('canvas').scrollIntoView({block:'center'})`)
 const drawing=await js(`(()=>{const rect=document.querySelector('canvas').getBoundingClientRect();return window.waterStrokes.map(s=>s.filter((_,i)=>i%4===0||i===s.length-1).map(([x,y])=>({x:rect.left+rect.width*(.15+x*.7),y:rect.top+rect.height*(.15+y*.7)})))})()`)
 for(const stroke of drawing){await call('Input.dispatchMouseEvent',{type:'mouseMoved',...stroke[0]});await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...stroke[0]});for(const point of stroke.slice(1))await call('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,...point});await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...stroke.at(-1)})}
 await js(`document.querySelector('canvas').parentElement.parentElement.scrollIntoView();[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Nhận dạng')).click()`)
 await wait(`window.calls.some(c=>c.url==='/kanji/recognize')`)
 assert.equal(await js(`window.calls.find(c=>c.url==='/kanji/recognize').body.lookup_mode`),true)
 assert.equal(await js(`window.calls.find(c=>c.url==='/kanji/recognize').body.target_kanji`),undefined)
 await wait(`document.querySelector('main').innerText.includes('84/100')`);assert.equal(await js(`document.querySelectorAll('[role=dialog]').length`),0)
 await js(`[...document.querySelectorAll('main button')].find(b=>b.textContent.includes('84/100')).click()`);await wait(`document.querySelector('[role=dialog]')?.innerText.includes('THỦY')`);await shot('selected-annotation-phone-dark')
 checks.push('Real canvas pointer strokes submit no target; ranking shown without automatic selection; tap opens full annotation')
 await js(`[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent===window.tr('kanjiLookup.close')).click();window.go('/games/falling?level=N3')`)
 await wait(`document.querySelector('.mg-setup select')`)
 assert.deepEqual(await js(`[...document.querySelector('.mg-setup select').options].map(o=>o.value)`),['N5']);assert.equal(await js(`document.querySelector('.mg-setup select').value`),'N5')
 await shot('game-level-phone-dark');checks.push('N5 learner cannot select N3 through URL or level options')
 await js(`window.language('en');window.go('/lookup')`);await wait(`document.querySelector('h2')?.textContent===window.tr('kanjiSearch.title')`)
 assert.ok(await js(`document.querySelector('main').innerText.includes('Match scores rank candidates')`));assert.equal(await js(`document.querySelector('main').innerText.includes('kanjiSearch.')`),false)
 await shot('lookup-phone-en');checks.push('English lookup labels and model limitations render through shared translations')
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',artifacts),JSON.stringify({checks,errors},null,2));console.log(checks.join('\n'))
}catch(error){console.error('Browser exceptions:',errors);await shot('failure');throw error}finally{socket.close()}
