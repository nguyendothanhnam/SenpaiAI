import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const output=new URL('../../tmp/game-levels-ui/',import.meta.url);await mkdir(output,{recursive:true})
const pages=await fetch('http://127.0.0.1:9286/json').then(r=>r.json()),page=pages.find(p=>p.type==='page');assert.ok(page)
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map(),errors=[]
socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){pending.get(data.id)?.(data);pending.delete(data.id)}if(data.method==='Runtime.executionContextsCleared')errors.length=0;if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text)})
const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,data=>data.error?reject(data.error):resolve(data.result));socket.send(JSON.stringify({id:n,method,params}))})
const js=async expression=>{const data=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description);return data.result.value}
const wait=expression=>js(`(async()=>{for(let n=0;n<120;n++){if(${expression})return;await new Promise(r=>setTimeout(r,60))}throw Error('Timeout: '+${JSON.stringify(expression)})})()`)
const shot=async name=>{const{data}=await call('Page.captureScreenshot',{format:'png'});await writeFile(new URL(name+'.png',output),Buffer.from(data,'base64'))}
const games=['falling','shiritori','cipher','memory','battle','workshop','wordsearch','ninja','missing'],levels=['N5','N4','N3','N2','N1'];const checks=[]
try{
 await call('Page.enable');await call('Runtime.enable');await call('Page.navigate',{url:'http://localhost:3000/tests/fixtures/game-levels-review.html'});await wait('window.fixtureReady && document.querySelector("[role=dialog]")')
 for(const game of games)for(const current of levels){
  await js(`window.show('${game}','${current}')`);await wait(`document.querySelectorAll('[role=dialog] [role=group] button').length===5`)
  const options=await js(`Array.from(document.querySelectorAll('[role=dialog] [role=group] button')).map(b=>({level:b.textContent,disabled:b.disabled}))`)
  assert.deepEqual(options,levels.map((level,index)=>({level,disabled:index>levels.indexOf(current)})),game+' '+current)
 }
 checks.push('All nine game dialogs show N5–N1 for all five learner levels; only harder levels are locked')
 for(const level of ['N5','N4'])for(const game of games){
  await js(`window.show('${game}','N3')`);await wait('document.querySelector("[role=dialog]")')
  await js(`Array.from(document.querySelectorAll('[role=dialog] [role=group] button')).find(b=>b.textContent==='${level}').click()`)
  await js(`Array.from(document.querySelectorAll('[role=dialog] button')).find(b=>b.textContent.includes(window.tr('arcade.continueGame',{level:'${level}'}))).click()`)
  await wait(`document.querySelector('select')?.value==='${level}'`)
  const options=await js(`Array.from(document.querySelector('select').options).map(o=>({level:o.value,disabled:o.disabled}))`)
  assert.deepEqual(options,levels.map((level,index)=>({level,disabled:index>2})))
  await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===window.tr('minigames.start')).click()`)
  await wait(`document.querySelector('.play-progress span, .mg-hud .mg-pill, .battle-arena-actions .mg-pill')?.textContent.includes('${level}')`)
 }
 checks.push('All 18 N5/N4 web game setups start actual engine boards at the selected level (wallet API is a fixture)')
 for (const game of ['fishing','race','sushi','ninja']) {
  await js(`window.show('${game}','N3','N5')`)
  await wait(`document.querySelector('select')?.value==='N5'`)
  await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===window.tr('minigames.start')).click()`)
  await wait(`document.querySelector('.play-hud') && document.querySelector('.play-progress')`)
  for (const width of [1440,390,320]) for(const mode of ['light','dark']) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:width<500})
    await js(`window.theme('${mode}')`)
  await new Promise(resolve=>setTimeout(resolve,280))
    assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false,game+' '+width)
    assert.equal(await js(`document.querySelector('.play-hud').scrollWidth>document.querySelector('.play-hud').clientWidth`),false,game+' HUD '+width)
    await shot(`${game}-${width}-${mode}`)
  }
  if (game==='ninja') {
    assert.equal(await js(`document.querySelector('canvas').width>150`),true)
    await js(`(() => {
      const canvas=document.querySelector('.play-shell canvas')
      const ctx=canvas.getContext('2d')
      window.inked=false
      window.framesPainted=0
      const clear=ctx.clearRect.bind(ctx)
      ctx.clearRect=(...args)=>{ window.framesPainted++;return clear(...args) }
      const stroke=ctx.stroke.bind(ctx)
      ctx.stroke=(...args)=>{window.inked=true;return stroke(...args)}
    })()`)
    for(const type of ['mouse','touch']) {
      const rect=await js(`document.querySelector('.play-shell canvas').getBoundingClientRect().toJSON()`)
      const send=(phase,percent)=>{
        const x=rect.left+rect.width*percent, y=rect.top+rect.height*.46
        if(type==='touch') return call('Input.dispatchTouchEvent',{type:['touchStart','touchMove','touchEnd'][phase],touchPoints:phase===2?[]:[{x,y}]})
        return call('Input.dispatchMouseEvent',{type:['mousePressed','mouseMoved','mouseReleased'][phase],x,y,button:'left',buttons:phase===2?0:1,clickCount:1})
      }
      await js('window.inked=false')
      await send(0,.13)
      await send(1,.69)
      await send(2,.85)
      await wait('window.inked')
    }

  } else {
    await js(`document.querySelector('.play-fish, .play-options button').click()`)
    await wait(`document.querySelector('.play-result')?.innerText.trim()`)
  }
  await js(`document.querySelector('.play-controls button').click()`)
  await wait(`document.querySelector('.mg-paused')`)
 }
 const frames=await js('window.framesPainted')
 await js('new Promise(resolve=>setTimeout(resolve,180))')
 assert.equal(await js('window.framesPainted'),frames,'pausing Ninja stops canvas')
 await js("window.show('cipher','N3')")
 await wait('document.querySelector("[role=dialog]")')
 await js('new Promise(resolve=>setTimeout(resolve,180))')
 assert.equal(await js('window.framesPainted'),frames,'leaving Ninja stops canvas')
 checks.push('Desktop and phone HUD, pause, canvas and practice controls in light and dark')
 await js(`window.show('cipher','N3')`);await wait('document.querySelector("[role=dialog]")')
 for(const width of [1440,768,390,320])for(const mode of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});await js(`window.theme('${mode}')`)
  await new Promise(resolve=>setTimeout(resolve,280))
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false)
  assert.equal(await js(`Array.from(document.querySelectorAll('[role=dialog] [role=group] button')).filter(b=>b.disabled).map(b=>b.textContent).join(',')`),'N2,N1')
  await shot(`cipher-${width}-${mode}`)
 }
 await js(`window.language('en')`);await wait(`document.body.innerText.includes(window.tr('arcade.chooseLevel'))`)
 assert.equal(await js(`document.body.innerText.includes('arcade.')`),false)
 await js('window.showHub()')
 await wait(`document.querySelectorAll('.gh-game-card').length>=14`)
 for (const width of [1440,390,320]) for(const mode of ['light','dark']) {
  await call('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<500})
  await js(`window.theme('${mode}')`)
  await new Promise(resolve=>setTimeout(resolve,280))
  assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false,'Hub '+width)
  await shot(`library-${width}-${mode}`)
 }
 checks.push('Game Hub renders a searchable catalog on phones and desktop')
 assert.deepEqual(errors,[]);await writeFile(new URL('results.json',output),JSON.stringify({checks,layouts:8,errors},null,2));console.log(checks.join('\n'))
}catch(error){await shot('failure');console.error(errors);throw error}finally{socket.close()}
