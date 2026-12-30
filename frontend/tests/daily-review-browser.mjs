// Real React interaction; API responses here are fixtures. Backend ownership,
// level selection and no-repeat rewards are checked separately with pytest.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const output=new URL('../../tmp/daily-review-ui/',import.meta.url);await mkdir(output,{recursive:true})
const pages=await fetch('http://127.0.0.1:9282/json').then(r=>r.json()),page=pages.find(p=>p.url.includes('daily-review.html'));assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:key,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description);return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<150;n++){if(${expression})return;await new Promise(r=>setTimeout(r,80))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const tap=key=>js(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===window.tr(${JSON.stringify(key)}));if(!b)throw Error('Missing button '+${JSON.stringify(key)});b.click()})()`)
const shot=async name=>{const{data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(new URL(name+'.png',output),Buffer.from(data,'base64'))}
const checks=[]
try{
 await call('Runtime.enable');const run=String(Date.now());await call('Page.navigate',{url:'http://127.0.0.1:5199/tests/fixtures/daily-review.html?run='+run});await wait(`window.fixtureReady==='${run}' && document.querySelector('[data-account]')?.dataset.account==='99987' && document.querySelector('button')`)
 assert.equal(await js(`document.body.innerText.includes(window.tr('daily.serverDate'))`),false);assert.equal(await js(`document.body.innerText.includes(window.tr('daily.serverTaskNote'))`),false);assert.equal(await js(`document.querySelector('[role=note]')!==null`),false)
 await tap('daily.continue');await wait(`document.querySelector('article')`)
 const answer=async tokens=>{for(const token of tokens)await js(`[...document.querySelectorAll('article button')].find(b=>!b.disabled&&b.textContent.trim()===${JSON.stringify(token)}).click()`);await js(`[...document.querySelectorAll('article button')].find(b=>b.textContent.includes('Kiểm tra câu')).click()`);await wait(`document.body.innerText.includes(window.tr('daily.nextQuestion'))||document.body.innerText.includes(window.tr('daily.viewSummary'))`)}
 await answer(['週末に','映画を','見る','ことがあります。']);await wait(`document.body.innerText.includes('9/10')`);await tap('daily.nextQuestion');await wait(`document.querySelector('article').innerText.includes('明日は')`)
 assert.equal(await js(`window.calls.filter(c=>c.url==='/daily/complete').length`),0);assert.equal(await js(`document.querySelector('article button').textContent.trim()`),'明日は')
 checks.push('9/10 does not complete early; next question receives a fresh reorder form')
 await answer(['明日は','学校へ','行きます。']);await tap('daily.viewSummary');await wait(`document.body.innerText.includes(window.tr('daily.retryComplete'))`)
 assert.equal(await js(`document.querySelector('[data-daily-summary-actions] a svg')===null`),true)
 const gap=await js(`(()=>{const n=document.querySelector('[data-daily-summary-actions]');return parseFloat(getComputedStyle(n).gap)})()`);assert.ok(gap>=12)
 assert.ok(await js(`document.body.innerText.includes('10:59:')||document.body.innerText.includes('11:00:')`));await shot('retry-spacing-desktop')
 checks.push('Failure summary separates retry/shop by a real gap, removes shop icon and counts down under 24 hours')
 await js('window.failCompletion=false');await tap('daily.retryComplete');await wait(`document.body.innerText.includes(window.tr('dailyReview.open'))`);await tap('dailyReview.open');await wait(`document.querySelector('article').getAttribute('aria-label')===window.tr('dailyReview.title')`)
 const writes=await js(`window.calls.filter(c=>c.method==='post').length`)
 assert.equal(await js(`document.querySelectorAll('article input,article form,article textarea').length`),0);assert.ok(await js(`document.querySelector('article').innerText.includes('見る映画を')`))
 await tap('daily.nextQuestion');await tap('dailyReview.previous');assert.equal(await js(`window.calls.filter(c=>c.method==='post').length`),writes)
 const point=await js(`(()=>{const n=[...document.querySelectorAll('article span[role=button]')].find(n=>n.textContent==='映');n.scrollIntoView({block:'center'});const b=n.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})()`)
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...point});assert.equal(await js(`getComputedStyle([...document.querySelectorAll('article span[role=button]')].find(n=>n.textContent==='映')).fontWeight`),'900')
 await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});await wait(`document.querySelector('[role=dialog]')`);await js(`document.querySelector('[role=dialog] button[aria-label="'+window.tr('kanjiLookup.close')+'"]').click()`)
 checks.push('Review shows saved answers and explanations, supports previous/next without POSTs, and bold kanji still opens its lookup')
 for(const width of [1440,768,390,320])for(const theme of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${theme}');scrollTo(0,0)`);assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false,`${width}/${theme}`);await shot(`review-${width}-${theme}`)
 }
 await js(`window.language('en')`);await wait(`document.querySelector('article').getAttribute('aria-label')===window.tr('dailyReview.title')`);assert.equal(await js(`document.body.innerText.includes('dailyReview.')`),false);await shot('review-en-phone-dark')
 await tap('dailyReview.backSummary');await wait(`document.body.innerText.includes(window.tr('dailyReview.open'))`);await shot('completed-en-phone-dark')
 await js('window.tomorrow()');await wait(`document.body.innerText.includes(window.tr('daily.start'))`);assert.equal(await js(`document.body.innerText.includes(window.tr('dailyReview.open'))`),false)
 checks.push('Review fits 320/390/768/1440 light/dark and vi/en; a new server day resets summary/review state')
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',output),JSON.stringify({checks,errors},null,2));console.log(checks.join('\n'))
}catch(error){await shot('failure');console.error(errors);throw error}finally{socket.close()}
