// Run Vite on 5193; open fixtures/practice-review.html in an isolated Chrome
// profile with --remote-debugging-port=9277. Uses fake data and never a live account.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const artifacts=new URL('../../tmp/practice-ui-review/',import.meta.url);await mkdir(artifacts,{recursive:true})
const pages=await fetch('http://127.0.0.1:9277/json').then(r=>r.json());const page=pages.find(p=>p.url.includes('practice-review.html'));assert.ok(page)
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
 await call('Runtime.enable');await js(`localStorage.removeItem('grammar-lessons-view:99982');window.go=null;window.theme=null`);await call('Page.reload');await new Promise(resolve=>setTimeout(resolve,500));await wait('window.go && window.theme && document.querySelectorAll("input[type=number]").length===2')
 for(const [width,mode] of [[390,'light'],[390,'dark'],[1280,'light'],[1280,'dark']]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});await js(`window.theme('classic',${JSON.stringify(mode)});window.scrollTo(0,0)`)
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);await shot(`setup-${width}-${mode}`)
 }checks.push('Setup: 390/1280 light/dark without horizontal overflow')
 const tr=key=>js(`window.tr(${JSON.stringify('practiceC.'+key)})`)
 await input('section input[type=number]:last-of-type','7').catch(()=>{})
 await js(`(()=>{const n=[...document.querySelectorAll('input[type=number]')].at(-1);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,'7');n.dispatchEvent(new Event('input',{bubbles:true}))})()`)
 await tap(await tr('start'));await wait(`document.body.innerText.includes('1/7')`)
 assert.equal(await js(`window.fixtureCalls.filter(c=>c.url==='/grammar-practice/sessions').at(-1).body.count`),7)
 await js(`(()=>{[...document.querySelectorAll('button')].find(n=>n.textContent.trim().endsWith('が')).click()})()`);await wait(`document.querySelector('[aria-live=polite]')?.textContent.includes('は')`)
 await tap(await tr('text24'));await wait(`document.body.innerText.includes('2/7')`)
 await js(`(()=>{[...document.querySelectorAll('button')].find(n=>n.textContent.trim().endsWith('が')).click()})()`);await wait(`window.fixtureCalls.filter(c=>c.url.endsWith('/answer')).length===2`)
 await wait(`[...document.querySelectorAll('button')].some(n=>n.textContent.trim()===window.tr('practiceC.text24'))`)
 await tap(await tr('previous'));await wait(`document.body.innerText.includes('1/7')`)
 assert.equal(await js(`document.querySelector('a[href="/grammar/lessons/1"]')!==null`),true)
 assert.equal(await js(`[...document.querySelectorAll('button')].filter(n=>/^[1-4]\s/.test(n.textContent.trim())).every(n=>n.disabled)`),true)
 await tap(await tr('text24'));assert.equal(await js(`window.fixtureCalls.filter(c=>c.url.endsWith('/answer')).length`),2)
 await shot('review-previous');checks.push('Custom count7, previous question keeps explanation and exact lesson link; no additional grading')
 await js(`window.go('/grammar/lessons')`);await wait('document.querySelectorAll("article").length===15');await shot('lessons-15')
 await js(`document.querySelector('button[aria-label="'+window.tr('grammarLessons.ui.nextPage')+'"]').click()`)
 await wait('document.querySelectorAll("article").length===3')
 await js(`window.go('/grammar/practice')`);await wait('document.querySelectorAll("input[type=number]").length===2')
 await js(`window.go('/grammar/lessons')`);await wait('document.querySelector("button[aria-current=page]")?.textContent==="2"')
 await input('footer select','10');await wait('document.querySelectorAll("article").length===10')
 await js(`window.go('/grammar/practice')`);await wait('document.querySelectorAll("input[type=number]").length===2')
 await js(`window.go('/grammar/lessons')`);await wait('document.querySelector("footer select")?.value==="10"');checks.push('Lesson pagination15/10, page2 and page size survive navigation')
 await js(`window.go('/grammar/practice',{state:{lessonPractice:{jlpt_level:'N5',grammar_rule_id:100,question_types:['fill_blank'],question_ids:[901,902,903]}}})`);await wait(`window.fixtureCalls.filter(c=>c.url==='/grammar-practice/sessions').at(-1)?.body.count===3`)
 await wait(`document.body.innerText.includes('1/3')`);checks.push('Lesson quick practice requests actual3, never advertises5')
 await js(`window.go('/grammar/lessons')`);await wait('document.querySelector("footer select")');await js(`window.fixturePartial=true;window.fixtureAI=true;window.go('/grammar/practice')`);await wait('document.querySelectorAll("input[type=number]").length===2')
 await tap(await tr('start'));await wait(`document.body.innerText.includes('3/5')`);await shot('shortfall-fallback')
 assert.equal(await js(`document.body.innerText.includes(window.tr('practiceC.fallback'))`),true);checks.push('Actual shortfall and AI timeout fallback are visible')
 await js(`window.language('en')`);await wait(`document.body.innerText.includes('matching questions')`);await shot('shortfall-english');checks.push('English practice report renders')
 console.log(JSON.stringify({checks,errors},null,2));await writeFile(new URL('browser-checks.json',artifacts),JSON.stringify({checks,errors},null,2))
}finally{socket.close()}
