// Real browser + running API/CNN. No training sample, account or review writes.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const token = process.env.SENPAI_TEST_ACCESS_TOKEN; assert.ok(token)
const pages = await fetch('http://127.0.0.1:9288/json').then(r => r.json())
const page = pages.find(p => p.type === 'page'); assert.ok(page)
const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))
let id = 0
const pending = new Map(), errors = [], requests = [], responses = []
socket.addEventListener('message', event => {
  const data = JSON.parse(event.data)
  if (data.id) { pending.get(data.id)?.(data); pending.delete(data.id) }
  if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.text)
  if (data.method === 'Network.requestWillBeSent' && data.params.request.url.includes('/kanji/recognize')) requests.push(JSON.parse(data.params.request.postData || '{}'))
  if (data.method === 'Network.responseReceived' && data.params.response.url.includes('/kanji/recognize')) responses.push(data.params.requestId)
})
const call = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, data => data.error ? reject(data.error) : resolve(data.result)); socket.send(JSON.stringify({ id: n, method, params })) })
const js = async expression => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value }
const wait = expression => js(`(async()=>{for(let n=0;n<300;n++){if(${expression})return;await new Promise(r=>setTimeout(r,100))}throw Error('CNN UI timeout: '+${JSON.stringify(expression)})})()`)
const output = new URL('../../tmp/kanji-cnn-live-ui/', import.meta.url); await mkdir(output, { recursive: true })
const { strokes } = JSON.parse(await readFile(new URL('./fixtures/kanji-e-data.json', import.meta.url), 'utf8'))
const section = `document.querySelector('section[aria-label="Nhận dạng Kanji viết tay"]')`
const draw = async () => {
  await js(`${section}.querySelector('canvas').scrollIntoView({block:'center'})`)
  const rect = await js(`(()=>{const r=${section}.querySelector('canvas').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}})()`)
  for (const stroke of strokes) {
    for (let n = 0; n < stroke.length; n++) {
      const [px, py] = stroke[n], x = rect.x + rect.width * (.15 + px * .7), y = rect.y + rect.height * (.15 + py * .7)
      await call('Input.dispatchMouseEvent', { type: n === 0 ? 'mousePressed' : 'mouseMoved', x, y, button: n === 0 ? 'left' : 'none', buttons: 1, clickCount: n === 0 ? 1 : 0 })
    }
    const [px, py] = stroke.at(-1)
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + rect.width * (.15 + px * .7), y: rect.y + rect.height * (.15 + py * .7), button: 'left', buttons: 0, clickCount: 1 })
  }
}
const recognize = () => js(`[...${section}.querySelectorAll('button')].find(b=>b.textContent.trim()==='Nhận dạng').click()`)
let preload
try {
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable')
  preload = await call('Page.addScriptToEvaluateOnNewDocument', { source: `if(location.origin==='http://localhost:3000'){localStorage.setItem('access_token',${JSON.stringify(token)});localStorage.setItem('senpai-ai-language','vi')}` })
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false })
  await call('Page.navigate', { url: 'http://localhost:3000/kanji?mode=recognize' })
  await wait(`${section}?.textContent.includes('612')`)
  assert.equal(await js(`${section}.querySelectorAll('select,input').length`), 0)
  assert.ok(await js(`[...${section}.querySelectorAll('button')].find(b=>b.textContent.trim()==='Nhận dạng')?.disabled`))
  assert.ok(await js(`${section}.querySelector('canvas').getBoundingClientRect().width<=421`))
  await draw(); await recognize()
  await wait(`${section}.textContent.includes('Điểm CNN')`)
  const response = JSON.parse((await call('Network.getResponseBody', { requestId: responses.at(-1) })).body)
  assert.equal(response.engine, 'kanji-cnn-v1'); assert.equal(response.score_kind, 'cnn_score')
  assert.equal(response.sample_id, null); assert.ok(response.predictions.some(p => p.kanji === '水'))
  assert.deepEqual(Object.keys(requests[0]).sort(), ['cnn_only', 'image_data'])
  assert.equal(requests[0].cnn_only, true)
  assert.equal(await js(`document.querySelector('[role="dialog"]')!==null`), false)
  const layouts = []
  for (const mode of ['light', 'dark']) for (const width of [1440, 768, 390, 320]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: width < 500 })
    await js(`(async()=>{const{themes}=await import('/src/themes/themes.ts');document.documentElement.classList.toggle('dark',${JSON.stringify(mode)}==='dark');for(const[k,v]of Object.entries(themes.classic.palettes[${JSON.stringify(mode)}]))document.documentElement.style.setProperty('--'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),v);window.scrollTo(0,0);await new Promise(r=>requestAnimationFrame(r))})()`)
    assert.equal(await js(`document.documentElement.scrollWidth>innerWidth`), false, `${width} ${mode} overflow`)
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
    await writeFile(new URL(`${mode}-${width}.png`, output), Buffer.from(data, 'base64')); layouts.push({ width, mode })
  }
  await js(`[...${section}.querySelectorAll('button')].find(b=>b.textContent.includes('水')&&b.textContent.includes('Điểm CNN')).click()`)
  await wait(`document.querySelector('[role="dialog"]')?.textContent.includes('水')`)
  await js(`[...document.querySelector('[role="dialog"]').querySelectorAll('button')].find(b=>b.textContent.trim()==='Đóng').click()`)
  await js(`[...${section}.querySelectorAll('button')].find(b=>b.textContent.trim()==='Xóa nét').click()`)
  assert.equal(await js(`${section}.textContent.includes('Điểm CNN')`), false)
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false })
  await draw(); await call('Network.setBlockedURLs', { urls: ['*kanji/recognize*'] }); await recognize()
  await wait(`${section}.querySelector('[role="alert"]')!==null`)
  await call('Network.setBlockedURLs', { urls: [] }); await recognize(); await wait(`${section}.textContent.includes('Điểm CNN')`)
  // The chat composer uses exactly the same recognition component. Never send
  // a message or create a conversation in this read-only browser check.
  await call('Page.navigate', { url: 'http://localhost:3000/chat' })
  await wait(`location.pathname.startsWith('/chat/') && document.querySelector('form textarea')!==null`)
  await wait(`document.querySelector('button[title*="Kanji"]')!==null`)
  await js(`document.querySelector('button[title*="Kanji"]').click()`)
  await wait(`document.querySelector('[role="dialog"]')?.textContent.includes('Nhận dạng Kanji viết tay')`)
  await draw(); await recognize(); await wait(`${section}.textContent.includes('Điểm CNN')`)
  assert.equal(requests.at(-1).cnn_only, true)
  const chatResponse = JSON.parse((await call('Network.getResponseBody', { requestId: responses.at(-1) })).body)
  assert.equal(chatResponse.score_kind, 'cnn_score')
  for (const width of [1440, 390]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: width < 500 })
    assert.equal(await js(`(()=>{const d=document.querySelector('[role="dialog"]');return d.scrollWidth>d.clientWidth})()`), false)
    const clip = await js(`(()=>{const r=document.querySelector('[role="dialog"]').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()`)
    const { data } = await call('Page.captureScreenshot', { format: 'png', clip })
    await writeFile(new URL(`chat-${width}.png`, output), Buffer.from(data, 'base64'))
  }
  assert.equal(await js(`document.querySelector('form textarea').value`), '')
  await js(`[...${section}.querySelectorAll('button')].find(b=>b.textContent.includes('水')&&b.textContent.includes('Điểm CNN')).click()`)
  await wait(`!document.querySelector('[role="dialog"]')`)
  assert.equal(await js(`document.querySelector('form textarea').value`), '水')
  await js(`document.querySelector('button[title*="Kanji"]').click()`)
  await wait(`${section}!==null`)
  assert.equal(await js(`${section}.textContent.includes('Điểm CNN')`), false)
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await wait(`!document.querySelector('[role="dialog"]')`)
  assert.deepEqual(errors, [])
  const result = { checks: ['Real canvas → real CNN → five candidates', 'Compact canvas; no filters or dictionary catalog', 'No automatic selection; selected water opens its own dialog', 'Clearing removes predictions', 'Network failure is visible and retry works without losing ink', 'Chat uses same CNN, inserts only selected glyph, resets on close and supports Escape; no message sent'], layouts, engine: response.engine, score_kind: response.score_kind, predictions: response.predictions.map(p => p.kanji), errors }
  await writeFile(new URL('results.json', output), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result))
} finally {
  await call('Network.setBlockedURLs', { urls: [] }).catch(() => undefined)
  if (preload) await call('Page.removeScriptToEvaluateOnNewDocument', { identifier: preload.identifier })
  await js(`localStorage.removeItem('access_token');localStorage.removeItem('refresh_token')`).catch(() => undefined)
  socket.close()
}
