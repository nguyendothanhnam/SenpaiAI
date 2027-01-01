// Run with node tests/audit-browser.mjs. Uses a fresh headless Chrome and a local mock API.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const scratch = fileURLToPath(new URL('../../tmp/', import.meta.url))
await mkdir(scratch, { recursive: true })
const output = await mkdtemp(scratch + 'audit-web-')
const chrome = process.env.AUDIT_CHROME_BIN || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find(existsSync)
assert.ok(chrome, 'Set AUDIT_CHROME_BIN to a Chrome or Chromium executable')

const fixture = `export const root = '/admin/ai'
export const pageSize = 20
const groups = {
  account_locked:'user', account_created:'user', account_sessions_revoked:'user', account_role_changed:'user',
  ai_package_created:'package', ai_package_changed:'package', account_unlocked:'user',
  ai_version_activated:'package', account_soft_delete:'user', account_exported:'user'
}
const actor = {id:1,username:'Minh',email:'m***@a***'}
const items = Array.from({length:45}, (_,index)=>{
  const action = Object.keys(groups)[index % 10]
  const kind = groups[action]
  const create = action.endsWith('_created')
  const name = ['Bao Nguyen','Minh','Hanh','An','Ken','Hiro'][index%6]
  return {
    id:String(index),action,kind,actor: index===9 ? null : actor, actor_id:1,
    target:kind==='user'?{id:index+2,username:name,email:'a***@e***'}:null,
    package_code: kind==='package'?'lab':null,package_name:kind==='package'?'Nâng cao':null,
    created_at:new Date(Date.UTC(2026,11,26,12,52-index)).toISOString(),
    source:'admin',before:create ? null : {status:'active'},
    after:{status:'locked',reason:index===0 ? 'Kiểm tra đăng nhập '.repeat(25) : 'Duplicate account',
     operation_id:'op-42-'+index}
  }
})
export const limits=['monthly_tokens']
window.writes=[]
window.usage=[]
window.requests=[]
export async function read(path,params) {
  if (path==='/packages') return {items:[{code:'standard',name:'Standard',enabled:true,active_version:1}]}
  if (path==='/users/42/usage') {
    window.usage.push(params)
    const status=new URLSearchParams(location.search).get('status')??'active'
    const deleted=status==='deleted'
    return {
      account:{id:42,username:deleted?null:'Bao Nguyen',email:deleted?null:'b***@s***',role:'user',status,
        locked_at:'2026-12-12T02:00:00Z',locked_by:1,locked_until:null,lock_reason:'Review access',
        package:{code:'default',name:'Default'},version:1,monthly_limit:null,quota_month_tokens:530,
        last_login_at:'2026-12-25T09:48:00Z',ai_locked:false},
      start:params.start??'2026-12-01',end:params.end??'2026-12-18',overrides:[],
      by_day:[{day:'2026-12-18',total_tokens:530}],by_feature:[{feature:'chat',total_tokens:530}],
      items:[{id:1,started_at:'2026-12-18T01:00:00Z',feature:'chat',provider:'Lab',model:'Test',
        input_tokens:500,output_tokens:30,outcome:'success'}],has_more:true,
    }
  }
  if(path!=='/audit')throw Error('Unexpected path '+path)
  window.requests.push(params)
  const rows=items.filter(item=>(!params.kind || params.kind===item.kind) && (!params.action || params.action===item.action))
  const page=rows.slice(params.offset,params.offset+params.limit)
  const result=params.target_id ? page.map(event=>({...event,kind:'user',action:'account_locked',
    target_id:params.target_id,target:{id:params.target_id,username:'Bao Nguyen',email:'b***@s***'}})) : page
  return {items:result,groups,actions:Object.keys(groups),
   has_more:rows.length>params.offset+params.limit}
}
export async function write(method,path,body) {
  if(!location.search.includes('detail'))throw Error('Unexpected write')
  window.writes.push({method,path,body})
}
export const exportAccount = write
export const exportAudit = write
`
const source = `import React from 'react'
import {createRoot} from 'react-dom/client'
import {QueryClient,QueryClientProvider} from 'react-query'
import {AccountDetail} from '/src/features/adminAi/Users.tsx'
import AppDialogHost from '/src/components/feedback/AppDialogHost.tsx'
import {MemoryRouter,Routes,Route} from 'react-router-dom'
import i18n from '/src/i18n/index.ts'
import '/src/index.css'
import DashboardShell from '/src/features/adminAi/DashboardShell.tsx'
import {ThemeProvider} from '/src/themes/ThemeProvider.tsx'
import {AuditHistory} from '/src/features/adminAi/SettingsAudit.tsx'
// Intercept copying without touching the tester's clipboard.
Object.defineProperty(navigator, 'clipboard', {value:{writeText: async value=>{window.copied=value}}})
const h = React.createElement
const params = new URLSearchParams(location.search)
await i18n.changeLanguage(params.get('lang'))
const queryClient = new QueryClient({defaultOptions:{queries:{retry:false}}})
const detail=params.has('detail')
const props={userId:params.has('self')?42:1,operations:{today:'2026-12-18',timezone:'Asia/Ho_Chi_Minh'}}
const page=detail ? h(Routes,null,h(Route,{path:'/admin/ai/users/:id',element:h(AccountDetail,props)}))
  : h(AuditHistory,props)
createRoot(document.getElementById('app')).render(h(React.StrictMode,null,h(QueryClientProvider,{client:queryClient},
 h(MemoryRouter,{initialEntries:[detail?'/admin/ai/users/42':'/admin/ai/audit']},h(ThemeProvider,null,
  h(DashboardShell,null,page,h(AppDialogHost)))))))
`
const server=await createServer({root,server:{host:'127.0.0.1',port:0,hmr:false},
  plugins:[{name:'catalog-fixture',configureServer(vite) {
    vite.middlewares.use('/test-audit',(_,res)=>{
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><main id="app"></main><script type="module" src="/audit-check.mjs"></script>')
    })
  },
  enforce:'pre',
  resolveId(id, importer){
    if(id==='/audit-check.mjs')return id
    if(id.endsWith('/hooks/useLanguage'))return 'virtual:language'
    if(id.endsWith('/services/auth')) return 'virtual:audit-session'
    if(id==='./api' && importer?.includes('/features/adminAi/'))return 'virtual:audit-api'
  },
  load(id){
    if(id==='/audit-check.mjs')return source
    if(id==='virtual:language')return "export function useLanguage(){return {language:new URLSearchParams(location.search).get('lang'),setLanguage:()=>{}}}"
    if(id==='virtual:audit-session')return 'export function useAuth(){return {user:null}}'
    if(id==='virtual:audit-api')return fixture
  }}]})
let browser, socket, call
try {
  await server.listen()
  const base = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-port=0', `--user-data-dir=${output}/chrome`, 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
  let browserLog = ''
  browser.stderr.on('data', chunk => { browserLog = (browserLog + chunk).slice(-4000) })

  let debugPort
  for (let attempt = 0; attempt < 100 && !debugPort; attempt += 1) {
    assert.equal(browser.exitCode, null, 'Chrome exited before remote debugging was available')
    debugPort = await readFile(output + '/chrome/DevToolsActivePort', 'utf8').then(text => text.split(/\r?\n/)[0], () => null)
    if (!debugPort) await delay(100)
  }
  assert.ok(debugPort, 'Headless Chrome did not open its debug port')
  let debugPage
  let connectionError
  for (let attempt = 0; attempt < 30 && !debugPage; attempt += 1) {
    try {
      const pages = await fetch(`http://127.0.0.1:${debugPort}/json`).then(response => response.json())
      debugPage = pages.find(target => target.type === 'page')
    } catch (error) { connectionError = error.cause || error }
    if (!debugPage) await delay(100)
  }
  assert.ok(debugPage, `Chrome debugging endpoint unavailable (${connectionError || 'no tab'}).\n${browserLog}`)
  socket = new WebSocket(debugPage.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let sequence = 0
  const waiting = new Map()
  socket.addEventListener('close', () => {
    for (const request of waiting.values()) request.reject(new Error('Chrome closed'))
  })
  const exceptions = []
  socket.addEventListener('message', event => {
    const result = JSON.parse(event.data)
    if (result.method === 'Runtime.exceptionThrown') exceptions.push(result.params.exceptionDetails.exception?.description || result.params.exceptionDetails.text)
    if (result.id) {
      const promise = waiting.get(result.id)
      waiting.delete(result.id)
      if (result.error) promise.reject(new Error(result.error.message))
      else promise.resolve(result.result)
    }
  })
  call = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++sequence
    waiting.set(key, { resolve, reject })
    socket.send(JSON.stringify({ id: key, method, params }))
    setTimeout(()=>{if(waiting.delete(key))reject(new Error('Timeout: '+method+' '+browserLog.slice(-300)))},16000).unref()
  })
  const evaluate = async expression => {
    const response = await call('Runtime.evaluate', { expression, returnByValue: true })
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text)
    return response.result.value
  }
  const wait = async expression => {
    for (let i = 0; i < 180; i += 1) {
      if (await evaluate(`Boolean(${expression})`)) return
      await delay(50)
    }
    console.log(exceptions[0]?.slice(0,340))
    throw new Error(`Timed out: ${expression}\n${await evaluate('document.body.innerText.slice(0, 1800)')}`)
  }
  const media = (scheme, motion) => call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: motion }],
  })
  const viewport = (width, height) => call('Emulation.setDeviceMetricsOverride', {
    width, height, mobile: width < 600, deviceScaleFactor: 1,
  })
  const verifyWidth = async width => {
    await wait(`innerWidth === ${width}`)
    assert.ok(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth && Math.abs(visualViewport.scale - 1) < 0.01"))
  }
  const screenshot = async name => {
    const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(`${output}/${name}.png`, Buffer.from(result.data, 'base64'))
  }

  await call('Runtime.enable')
  await call('Page.enable')
  for (const [width,dark,lang] of [[1440,false,'vi'],[1024,true,'en'],[375,false,'en'],[320,true,'vi']]) {
    await viewport(width,820)
    await media(dark?'dark':'light','reduce')
    await call('Page.navigate',{url:base+'/test-audit?lang='+lang})
    await wait("document.querySelectorAll('.audit-list tbody tr.audit-event').length===20 && location.search.includes('lang="+lang+"')")
    await evaluate("document.documentElement.classList.toggle('dark',"+dark+")")
    await verifyWidth(width)
    const click = selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
    assert.equal(await evaluate("document.querySelectorAll('.audit-list :is(pre,table),.audit-drawer').length"),0)
    assert.ok(await evaluate("document.querySelector('.admin-logout').title && !document.querySelector('.admin-logout').innerText.trim()"))
    assert.ok(await evaluate("[...document.querySelectorAll('.audit-list tbody tr.audit-event')].every(node=>node.clientHeight<=54 && node.children.length===6)"))
    assert.ok(await evaluate("document.querySelector('.audit-list time').textContent.includes('19:52')"))
    assert.ok(await evaluate("document.querySelector('.audit-list td:nth-child(5) span').title.length>200"))
    assert.ok(await evaluate("document.querySelector('.audit-scroll').scrollWidth<=document.querySelector('.audit-scroll').clientWidth"))
    assert.ok(await evaluate("Math.abs(document.querySelector('.audit-list tbody tr.audit-event td:last-child').getBoundingClientRect().right-document.querySelector('.audit-scroll').getBoundingClientRect().right)<2"))
    await screenshot('audit-'+width)
    await click('.audit-list tbody tr.audit-event td:nth-child(4)')
    await wait("document.querySelector('.audit-drawer[open] .audit-diff del')")
    assert.equal(await evaluate("document.querySelector('.audit-drawer pre')"),null)
    assert.equal(await evaluate("document.querySelector('.audit-drawer code').textContent"),'op-42-0')
    assert.equal(await evaluate("document.querySelector('.audit-reason p').textContent.length>200"),true)
    assert.equal(await evaluate("document.querySelector('.audit-drawer').scrollWidth<=innerWidth"),true)
    await screenshot('drawer-'+width)
    await click('.audit-info button')
    await wait("window.copied==='op-42-0'")
    await evaluate("document.querySelector('.audit-tabs button').focus()")
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39})
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39})
    await wait("document.querySelector('.audit-json pre')")
    await click('.audit-json button')
    await wait("document.querySelector('.audit-json [role=status]').textContent.length>0")
    const copied = await evaluate('window.copied')
    assert.equal(copied, await evaluate("document.querySelector('.audit-json pre').textContent"))
    assert.equal(JSON.parse(copied).action,'account_locked')
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await wait("!document.querySelector('.audit-drawer')")
    await wait("document.activeElement.classList.contains('audit-detail')")
    await click('.audit-list tbody tr.audit-event:nth-child(3) .audit-detail')
    await wait("document.querySelector('.audit-drawer .audit-absent')")
    if (width>600) {
      const point={x:30,y:60,button:'left',clickCount:1}
      await call('Input.dispatchMouseEvent',{type:'mousePressed',...point})
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point})
    } else await click('.audit-title button')
    await wait("!document.querySelector('.audit-drawer')")
    await click('.audit-pager nav button:last-child')
    await wait("window.requests.at(-1).offset===20 && document.querySelector('.audit-list tbody tr.audit-event')")
    await click('.audit-chips button:nth-child(2)')
    await wait("window.requests.at(-1).kind==='package' && window.requests.at(-1).offset===0 && document.querySelector('.audit-list tbody tr.audit-event')")
    await click('.audit-chips button:last-child')
    await wait("window.requests.at(-1).action==='account_role_changed' && document.querySelector('.audit-list tbody tr.audit-event')")
    await click('.audit-chips button:first-child')
    await wait("document.querySelectorAll('.audit-list tbody tr.audit-event').length===20")
    await evaluate("(()=>{const el=document.querySelector('.audit-search input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'op-42-11');el.dispatchEvent(new Event('input',{bubbles:true}))})()")
    await wait("document.querySelectorAll('.audit-list tbody tr.audit-event').length===1")
    await click('.audit-actions button:first-child')
    await wait("document.querySelector('form.admin-filter:not([hidden])')")
    await verifyWidth(width)
    await evaluate("(()=>{const actor=document.querySelector('.audit-advanced input[name=actor]');actor.value='Minh';actor.form.requestSubmit()})()")
    await wait("window.requests.at(-1).actor==='Minh' && document.querySelector('.audit-list tbody tr.audit-event')")
    await click('.audit-actions button:last-child')
    await wait("document.querySelector('input[name=exportReason]')?.required")
    assert.ok(await evaluate("document.querySelector('input[name=exportReason]').form.checkValidity()===false"))
    assert.ok(await evaluate("window.requests.every(query=>query.limit===20 && !query.search)"))
    await evaluate("sessionStorage.clear()")
    console.log('Verified rows, drawer, clipboard, keyboard, scope and paging:',width,lang,dark?'dark':'light')
  }
  const click = selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  for (const [width,dark,lang] of [[1440,false,'vi'],[1024,true,'en'],[375,false,'en'],[320,true,'vi']]) {
    await viewport(width,870)
    await media(dark?'dark':'light','reduce')
    await call('Page.navigate',{url:base+'/test-audit?detail=1&lang='+lang})
    await wait("document.querySelectorAll('.user-profile dd').length===3 && document.querySelectorAll('select[name=package] option').length===2")
    await evaluate("document.documentElement.classList.toggle('dark',"+dark+")")
    await verifyWidth(width)
    assert.equal(await evaluate("document.querySelectorAll('.user-detail [role=tabpanel]:not([hidden])').length"),1)
    assert.ok(await evaluate("document.querySelector('.user-profile time').textContent.includes('16:48')"))
    await screenshot('profile-'+width)
    for (const op of ['lock','soft-delete','reset-password','logout-all','export']) {
      await click('[data-operation='+op+']')
      await wait("document.querySelector('dialog[open] textarea[required]')")
      assert.ok(await evaluate("!document.querySelector('dialog form').checkValidity()"))
      await click('dialog form button[type=button]')
      await wait("!document.querySelector('dialog[open]')")
    }
    await evaluate("document.querySelector('[name=package]').value='standard'")
    await evaluate("document.querySelector('.user-assignment textarea').value='Review access'")
    await click('#user-tab-usage')
    await click('.user-filter .admin-periods button')
    await click('.user-filter button[type=submit]')
    await wait("window.usage.at(-1).start==='2026-12-12' && document.querySelectorAll('.user-charts button[aria-label]').length===7")
    await verifyWidth(width)
    await screenshot('usage-'+width)
    await click('.user-charts button[aria-label]')
    await wait("document.querySelector('.user-charts [role=tooltip]')")
    await click('.user-charts button[aria-pressed]')
    await wait("document.querySelectorAll('.user-charts dl dt').length===7")
    await click('.user-requests nav button:last-child')
    await wait("window.usage.at(-1).offset===20 && document.querySelector('.user-requests nav button:first-child:not(:disabled)')")
    await click('#user-tab-history')
    await wait("window.requests.at(-1).target_id===42 && document.querySelector('.user-audit .audit-event')")
    await verifyWidth(width)
    await click('.user-audit nav button:last-child')
    await wait("window.requests.at(-1).offset===20 && document.querySelector('.user-audit .audit-detail')")
    await click('.user-audit .audit-detail')
    await wait("document.querySelector('.audit-drawer[open]')")
    await click('.audit-title button')
    await wait("!document.querySelector('.audit-drawer')")
    await click('#user-tab-overview')
    assert.equal(await evaluate("document.querySelector('.user-assignment textarea').value"),'Review access')
    await click('.user-review')
    await wait("document.querySelector('[role=alertdialog]')?.innerText.includes('Review access')")
    assert.equal(await evaluate('window.writes.length'),0)
    await click('[role=alertdialog] button[data-autofocus]')
    await wait("!document.querySelector('[role=alertdialog]') && !document.querySelector('.user-review').disabled")
    assert.equal(await evaluate('window.writes.length'),0)
    await click('.user-review')
    await wait("document.querySelector('[role=alertdialog]')")
    await click('[role=alertdialog] > div:last-child button:last-child')
    await wait('window.writes.length===1')
    assert.deepEqual(await evaluate('window.writes[0]'),{method:'post',path:'/package-assignments',
      body:{reason:'Review access',confirm:true,user_ids:[42],package_code:'standard',pinned_version:null,starts_at:null,ends_at:null}})
    await wait("!document.querySelector('[role=alertdialog]')")
    await click('[data-operation=lock]')
    await wait("document.querySelector('dialog[open] textarea')")
    await evaluate("document.querySelector('dialog textarea').value='Review access'")
    assert.equal(await evaluate("document.querySelector('dialog form').checkValidity()"),false)
    await click('dialog input[name=confirmed]')
    await evaluate("document.querySelector('dialog form').requestSubmit()")
    await wait('window.writes.length===2')
    const lock=await evaluate('window.writes[1]')
    assert.equal(lock.path,'/users/lock')
    assert.deepEqual(lock.body.ids,[42])
    assert.equal(lock.body.reason,'Review access')
    assert.equal(lock.body.confirm,true)
    assert.ok(lock.body.request_key)
    console.log('Verified profile, tabs, chart, history and confirmation:',width,lang)
  }
  for (const [variant,allowed] of [
    ['status=locked',['unlock','reset-password','logout-all','export','soft-delete','purge']],
    ['status=deleted',['purge']],
    ['self=1',[]],
  ]) {
    await call('Page.navigate',{url:base+'/test-audit?detail=1&lang=vi&'+variant})
    await wait("location.search.includes('"+variant+"') && document.querySelector('.user-access')")
    await verifyWidth(320)
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('[data-operation]'),node=>node.dataset.operation)"),allowed)
    assert.equal(await evaluate("!!document.querySelector('.user-assignment')"),variant!=='status=deleted')
  }
  assert.deepEqual(exceptions,[])
  console.log('Screenshots:',output)
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    await Promise.race([call('Browser.close').catch(() => undefined), delay(800)])
    socket.close()
  }
  if (browser && browser.exitCode === null) browser.kill()
  await server.close()
}
