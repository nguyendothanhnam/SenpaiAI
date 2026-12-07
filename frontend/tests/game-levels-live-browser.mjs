// Read-only smoke against the actual local app. No reward round is started.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const token=process.env.SENPAI_TEST_ACCESS_TOKEN;assert.ok(token,'Supply a short-lived local test token')
const user=await fetch('http://localhost:8000/api/auth/me',{headers:{Authorization:`Bearer ${token}`}}).then(r=>r.json())
const levels=['N5','N4','N3','N2','N1'],games=['falling','shiritori','cipher','memory','battle','workshop','wordsearch','ninja','missing'];assert.ok(levels.includes(user.current_jlpt_level))
const pages=await fetch('http://127.0.0.1:9286/json').then(r=>r.json()),page=pages.find(p=>p.type==='page');assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[],writes=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text);if(data.method==='Network.requestWillBeSent'){const req=data.params.request;if(req.url.includes(':8000/api/minigames/rewards')&&req.method==='POST')writes.push(new URL(req.url).pathname)}})
const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:n,method,params}))})
const js=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<150;n++){if(${expression})return;await new Promise(r=>setTimeout(r,80))}throw Error('Local game UI did not become ready')})()`)
const output=new URL('../../tmp/game-levels-live-ui/',import.meta.url);await mkdir(output,{recursive:true});let preload
try{
 await call('Page.enable');await call('Runtime.enable');await call('Network.enable')
 preload=await call('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin==='http://localhost:3000'){localStorage.setItem('access_token',${JSON.stringify(token)});localStorage.setItem('senpai-ai-language','vi')}`})
 await call('Page.navigate',{url:'http://localhost:3000/games'});await wait(`document.querySelectorAll('.gh-game-card').length===11`)
 for(const game of games){
  await js(`document.querySelector('.gh-game-card a[href="/games/${game}"]').click()`);await wait(`document.querySelectorAll('[role=dialog] [role=group] button').length===5`)
  const options=await js(`Array.from(document.querySelectorAll('[role=dialog] [role=group] button')).map(b=>({level:b.textContent,disabled:b.disabled}))`)
  assert.deepEqual(options,levels.map((level,index)=>({level,disabled:index>levels.indexOf(user.current_jlpt_level)})))
  if(game==='cipher'){
   const{data}=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL('real-cipher-levels.png',output),Buffer.from(data,'base64'))
  }
  await js(`document.querySelector('[role=dialog] button[aria-label]').click()`);await wait(`!document.querySelector('[role=dialog]')`)
 }
 for(const level of ['N5','N4']){
  if(levels.indexOf(level)>levels.indexOf(user.current_jlpt_level))continue
  await call('Page.navigate',{url:`http://localhost:3000/games/cipher?level=${level}`})
  await wait(`document.querySelector('.mg-field select')?.value==='${level}'`)
  assert.ok(await js(`Array.from(document.querySelectorAll('button')).some(b=>b.textContent.includes('Bắt đầu')&&!b.disabled)`))
 }
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
 const checks=['Actual localhost:3000 game hub shows five levels for all nine games with profile-based locks','Actual cipher N5/N4 URLs open playable setups at the requested level','No reward rounds or wallet writes during smoke test']
 await writeFile(new URL('results.json',output),JSON.stringify({checks,errors,writes},null,2));console.log(checks.join('\n'))
}finally{
 if(preload)await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:preload.identifier})
 await js(`localStorage.removeItem('access_token');localStorage.removeItem('refresh_token')`).catch(()=>undefined);socket.close()
}
