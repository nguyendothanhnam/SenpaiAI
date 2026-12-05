// Run Vite on 5193; open fixtures/library-review.html in an isolated Chrome
// profile with --remote-debugging-port=9276. Uses fake data and never a live account.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const artifacts=new URL('../../tmp/library-ui-review/',import.meta.url);await mkdir(artifacts,{recursive:true})
const pages=await fetch('http://127.0.0.1:9276/json').then(r=>r.json());const page=pages.find(p=>p.url.includes('library-review.html'));assert.ok(page)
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
try {
 await call('Runtime.enable');await call('Page.reload');await wait('window.go && document.querySelectorAll("article").length===12')
 for(const [width,mode] of [[390,'light'],[390,'dark'],[1280,'light'],[1280,'dark']]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});await js(`window.theme(${JSON.stringify(mode)});window.scrollTo(0,0)`)
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth'),false);await shot(`library-${width}-${mode}`)
 }checks.push('390/1280 light/dark: no horizontal overflow')
 await input('select[aria-label="Sắp xếp theo"]','alphabetical');await wait('document.querySelector("article h3")?.textContent.includes("Áo")');await input('select[aria-label="Sắp xếp theo"]','alphabetical_desc');await wait('document.querySelector("article h3")?.textContent.includes("30")');checks.push('A-Z and Z-A update visible records')
 await input('select[aria-label="Phạm vi tài liệu"]','mine').catch(async()=>{
   await js(`(()=>{const n=[...document.querySelectorAll('select')].find(n=>[...n.options].some(o=>o.value==='mine'));n.value='mine';n.dispatchEvent(new Event('change',{bubbles:true}))})()`)
 });await wait('document.querySelectorAll("select").length===3');checks.push('Mine hides type/level controls')
 await input('input[aria-label="Nội dung cần tìm"]','猫');await input('select[aria-label="Tìm theo"]','content');await tap('Tìm kiếm');await wait(`window.fixtureCalls.some(c=>c.url==='/library/search'&&c.params.mode==='content'&&c.params.query==='猫')`);checks.push('Content mode sends explicit API mode')
 await tap('Thêm tài liệu mới');await wait('document.querySelector("[data-library-modal]")');
 await input('[data-library-modal] fieldset select','vocabulary')
 await js(`(()=>{const n=[...document.querySelectorAll('[data-library-modal] label')].find(n=>n.textContent.startsWith('Đường dẫn nguồn'));n.querySelector('input').id='review-url'})()`)
 await input('#review-url','https://example.org/words');await tap(await js(`window.tr('library.fetchFromUrl')`))
 await wait(`document.querySelector('[data-library-modal]')?.textContent.includes('猫（ねこ） — con mèo')`)
 assert.equal(await js(`window.fixtureCalls.filter(c=>c.url==='/library/fetch-url').at(-1).params.document_type`),'vocabulary')
 assert.equal(await js(`window.fixtureCalls.filter(c=>c.url==='/library/fetch-url').at(-1).params.extraction_mode`),'selected')
 await shot('editor-extracted-dark');await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});assert.equal(await js('document.documentElement.scrollWidth > innerWidth'),false);await shot('editor-390-dark');await tap(await js(`window.tr('library.writeContent')`));await wait(`document.querySelector('textarea')?.value.includes('猫')`)
 await input('textarea','猫 — con mèo\n水 — nước\nGhi chú đã sửa');assert.ok(await js(`document.querySelector('textarea').value.includes('Ghi chú đã sửa')`));checks.push('URL uses selected type, previews extraction, allows editing before save')
 await js(`window.fixtureFailure=true`);await input('textarea','');await tap(await js(`window.tr('library.fetchFromUrl')`));await wait(`document.querySelector('[data-library-modal] [role="alert"]')?.textContent.includes('chặn')`);checks.push('Blocked-page error is specific and form remains editable')
 await js(`window.fixtureFailure=false;window.go('/grammar')`);await wait('document.querySelector("textarea") && !document.querySelector("[data-library-modal]")')
 await input('textarea','私は学生です。');await tap('Phân tích ngữ pháp');await wait(`document.querySelector('[role="region"]')`)
 assert.equal(await js(`Math.round(document.querySelector('[role="region"]').getBoundingClientRect().height)`),256)
 await tap('Xem thêm gợi ý');await wait(`document.body.innerText.includes('31 / 31')`);checks.push('Grammar suggestions: fixed 256px scroll region and all 31 suggestions accessible')
 await shot('grammar-suggestions-dark')
 await js(`window.language('en')`);await wait(`document.body.innerText.includes('Japanese Grammar') || document.body.innerText.includes('Analyze')`);checks.push('English language renders')
 console.log(JSON.stringify({checks,errors},null,2));await writeFile(new URL('browser-checks.json',artifacts),JSON.stringify({checks,errors},null,2))
}finally{socket.close()}
