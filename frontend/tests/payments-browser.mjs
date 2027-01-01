// Run with node tests/payments-browser.mjs. Uses a fresh headless Chrome and a local mock API.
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
const output = await mkdtemp(scratch + 'plans-web-')
const chrome = process.env.PLANS_CHROME_BIN || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find(existsSync)
assert.ok(chrome, 'Set PLANS_CHROME_BIN to a Chrome or Chromium executable')

const apiRequests = []
const source = `
import React from 'react'
import PaymentMonitor from '/src/features/adminAi/PaymentMonitor.tsx'
import DialogHost from '/src/components/feedback/AppDialogHost.tsx'
import '/src/features/adminAi/admin.css'
import {createRoot} from 'react-dom/client'
import {QueryClientProvider,QueryClient} from 'react-query'
import {MemoryRouter, Routes, Route} from 'react-router-dom'
import i18n from '/src/i18n/index.ts'
import '/src/index.css'
import {api} from '/src/services/api.ts'
import PaymentPage from '/src/features/payments/PaymentPage.tsx'
import {Catalog} from '/src/features/payments/Plans.tsx'
import Overview from '/src/pages/AiPlan.tsx'
const features = ["chat", "analysis_grammar", "grammar_practice", "listening", "voice", "internship"]
const plans = [
  ["default", 0, 20000, 300000, 6, 3000, 600, 2],
  ["standard", 49000, 80000, 1500000, 15, 6000, 1200, 4],
  ["pro", 99000, 250000, 5000000, 30, 12000, 2000, 6],
].map(([package_code,price_vnd,daily_tokens,monthly_tokens,requests_per_minute,max_input_tokens,max_output_tokens,count]) => ({
  package_code, price_vnd, version:1, daily_tokens, monthly_tokens, requests_per_minute, max_input_tokens, max_output_tokens,
  display_name:i18n.getFixedT('vi','settings')('aiPlans.presets.'+package_code+'.name'),
  term_count:price_vnd ? 30 : null, term_unit:price_vnd ? 'day' : null, popular:package_code==='standard',
  features:features.slice(0,count).map(code=>({code,mode:'standard'})),
  ...(price_vnd ? {preview:{action:package_code==='standard'?'renew':'start',pending_code:null}} : {fallback:true})
}))
const user = location.search.includes('paid') ? 1 : 0
const active = plans[user]
const period = {...active,source:user?'paid':'default',state:'active'}
const expiry = '2028-10-27T12:00:00+07:00'
const quota = {limits:user ? active : {...active,daily_tokens:null,monthly_tokens:null},
  published_limits:active,legacy_policy:!user,package:{code:period.package_code,name:period.display_name},version:1,enforcement_mode:'observe',
  usage:{today_tokens:3521,month_tokens:119000},allowed_features:active.features.map(x=>x.code),
  reset_at:{day:expiry,month:expiry},timezone:'Asia/Ho_Chi_Minh'}
const pages = Object.fromEntries(['en','vi'].map(lang=>[lang,
  Object.fromEntries(['terms','privacy','refund'].map(item=>[item,[['Title','Fixture '+item+' '+lang]]]))]))
const publication = {version:'draft-1-fixture', draft:true, days:30, documents:pages,
  seller:{name:'Demo seller', address:'District 1', email:'help@example.org', included:true}}
const code = '1'.repeat(32)
const detail = {...active, code, state:'paid', amount:49000, subscription:null, needs_review:false,
  currency:'VND',sandbox:true, provider:'mock',created_at:expiry,paid_at:expiry,refunded:0,refunds:[],
  consent:{version:publication.version,at:expiry,language:'vi',publication},
  receipt:{number:'BN-'+code,buyer:{account:'sample'},seller:publication.seller,draft:true,
    words:{vi:'Bốn mươi chín nghìn đồng',en:'Forty-nine thousand dong'}}}
const wallet = location.search.includes('wallet')
const paused = location.search.includes('paused')
if(wallet) {
  Object.assign(detail, {provider:'momo',payment_mode:'sandbox',payment_provider:'momo',state:'pending',
    expires_at:new Date(Date.now()+123000).toISOString(),paid_at:null,receipt:null,refunds:[],
    redirect:'https://test-payment.momo.vn/v2/gateway/pay?t=offline',
    deeplink:'momo://app?action=payWithApp&sid=fixture',qr_png:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAAEICAAAAACGnTUjAAACQElEQVR42u3cS27DMAwFQN//0i3QZTcRf7IVj3YJYlma1QNJ5Pqx/taFAAQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgHgtxJVc/59ffc+n76vnAQECBAgQIEDsh1gOJosQWcjqeUCAAAECBAgQ90FkD54NTN3nAQECBAgQIECcCxENTN37gwABAgQIECDOgfgUlLL7gAABAgQIECDOg+iGizaIju90gQABAgQIEC+E6Bo4nSrEHDd5CwIECBAgQLwAontFg1U0QKXPBQIECBAgQIBoh1gdAO0uvGT32ZYsQYAAAQIECBDhRsnqi7JBqFqoGWvwgAABAgQIECDGIaIDp12/qxZwQIAAAQIECBD7GjxdANUB1S4gECBAgAABAsR+iGrAWi2gTAU4ECBAgAABAsQcRPYiUaju97Q3eECAAAECBAgQ5UB1JVc0IHU/BwIECBAgQIC4HyIcVJJBJwu9LVCBAAECBAgQIMp/yFVurCwGpOw52gIVCBAgQIAAAaItUGULOVPB67ZkCQIECBAgQIAYb+hUG0jdFwcBAgQIECBA7IPINn6mL9Y1MAICBAgQIECAmIfIXiy6TzTQlQtIIECAAAECBIjHQURBqu/NQoEAAQIECBAgng8R/RwdXE0XlECAAAECBAgQj23wdAejaHADAQIECBAgQNwHkR04XT1YVzBLBzIQIECAAAECRDvEWxYIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAAB4mvXL5RtDGN0yVTEAAAAAElFTkSuQmCC'})
  if(paused) Object.assign(detail,{payment_paused:true,payment_mode:'disabled',configured_mode:'sandbox'})
  window.endOffline=()=>Object.assign(detail,{expires_at:new Date(Date.now()-5000).toISOString()})
  window.finishOffline = ()=>Object.assign(detail,{state:'paid',qr_png:null,redirect:null,subscription:null})
}
api.defaults.adapter = async config => {
 const data = config.url.endsWith('/mode') ? {payment_mode:'sandbox',payment_provider:'momo',sandbox:true,can_checkout:true} :
   config.url.endsWith('/orders') && config.method==='post' && wallet ? {...detail,mode:'sandbox'} :
   config.url.endsWith('/publication') ? publication :
   config.url.endsWith('/orders/'+code) ? detail :
   config.url.endsWith('/packages') ? {publication,...(wallet ? {payment_provider:'momo',payment_mode:'sandbox'} : {}),items:plans.slice(1),comparison:plans,sandbox:true} :
   config.url.endsWith('/subscription') ? {current:period,upcoming:[],as_of:'2028-10-25T01:00:00Z',sandbox:true,
    return_to_free:user?{package_code:plans[0].package_code,effective_at:expiry,key:'fixture-expiry'}:null} :
   config.url.endsWith('/subscription/return-to-free') ? {key:'fixture-expiry',confirmed:true} : quota
 return {data,status:200,headers:{},config}
}
await i18n.changeLanguage(location.search.includes('en=1')?'en':'vi')
const client = new QueryClient({defaultOptions:{queries:{retry:false}}})
const Page = location.search.includes('summary') ? Overview : Catalog
const target = new URLSearchParams(location.search).get('purchase')
const path = target==='confirm' || target==='wallet-start' ? '/payments/confirm/standard/1' : target==='wallet' || target==='wallet-paused' || target==='proof' ? '/payments/orders/'+code : '/payments/'+target
const inside = target==='monitor' ? React.createElement('section',{className:'ai-dashboard'},
 React.createElement('div',{className:'min-w-0 w-full',style:{gridColumn:'1/-1'}},
  React.createElement(PaymentMonitor,{uid:100}),React.createElement(DialogHost)))
 : target ? React.createElement(Routes,null,React.createElement(Route,{path:'/payments/*',element:React.createElement(PaymentPage,{uid:1})})) : React.createElement(Page,{uid:1})
createRoot(document.getElementById('app')).render(React.createElement(QueryClientProvider,{client},
 React.createElement(MemoryRouter,{initialEntries:target?[path]:['/']},inside)))
`
const server=await createServer({root,server:{host:'127.0.0.1',port:0,hmr:false},
  plugins:[{name:'catalog-fixture',configureServer(vite) {
    vite.middlewares.use('/test-plans',(_,res)=>{
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><main id="app" class="pay-page space-y-4 px-3 mx-auto max-w-6xl"></main><script type="module" src="/plans-check.mjs"></script>')
    })
  },enforce:'pre',
  resolveId(id, importer){
    if(id==='./api' && importer?.includes('/features/adminAi/'))return 'virtual:pay-admin'
    if(id==='/plans-check.mjs')return id
  },load(id){
    if(id==='/plans-check.mjs')return source
    if(id==='virtual:pay-admin')return `
      const policy={provider:'momo_live',trial:true,paused:false,version:1,allowed:[31],
        order_limit:10000,user_daily_limit:50000,global_daily_limit:150000}
      export const root='/admin/ai'
      export const adminSessionEvent='admin-event'
      export function adminToken(){return null}
      export const exportAccount=()=>{throw Error('unplanned account export')}
      export const exportAudit=exportAccount
      window.changes=[]
      export function read(url){
        if(url.endsWith('/monitor'))return {payment_provider:'momo',payment_mode:policy.paused?'disabled':'live',
          configured_mode:'live', calls:99,stuck:1,discrepancies:1,error_percent:1,rejected:1,alerts:['discrepancies']}
        if(url.endsWith('/controls'))return {...policy}
        return {items:[{order:'a'.repeat(32),amount:50000,gateway_amount:49000,
            checked:'2026-10-01T00:00:00Z',issue:'missing_local_payment',result:'paid'}],more:false}
      }
      export async function write(method,url,body){
        if(url==='/payments/controls/lookup' && body.account==='learner27')return {id:27,username:'learner27',active:true}
        if(method!=='put'||url!=='/payments/controls'||body.version!==policy.version)throw Error('wrong update')
        window.changes.push(body)
        Object.assign(policy,{version:policy.version+1,paused:body.paused,allowed:body.allowed})
        return {version:policy.version}
      }
      export async function reconciliationFile(){}
    `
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
    console.log(exceptions.slice(0,1))
    throw new Error(`Timed out: ${expression}\n${await evaluate('document.body.innerText.slice(0, 1800)')}\nAPI: ${apiRequests.join(', ')}`)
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
  for(const [width,dark,lang] of [[1280,false,'vi'],[1024,true,'en'],[375,false,'en'],[320,true,'vi']]){
    await viewport(width, 858)
    await media(dark?'dark':'light','reduce')
    await call('Page.navigate',{url:base+'/test-plans?en='+Number(lang==='en')+'&paid'})
    const selector=width>819?'thead th[data-current]':'article[data-current]'
    await wait("document.querySelectorAll('"+selector+"').length===3")
    await wait("document.querySelectorAll('progress').length>=2")
    await evaluate("document.documentElement.classList.toggle('dark',"+dark+")")
    await verifyWidth(width)
    assert.equal(await evaluate("document.querySelectorAll('[data-popular=true]').length"),1)
    assert.ok(await evaluate("document.querySelector('button[disabled]') && !document.body.innerText.includes('compare.')"))
    assert.ok(await evaluate("[...document.querySelectorAll('article, th, td')].every(el=>el.scrollWidth<=el.clientWidth+1)"))
    await screenshot('plans-'+width+'-'+lang)
    await evaluate("document.querySelector('button:has(+dialog)').click()")
    await wait("document.querySelector('dialog[open]')?.innerText.includes('2028')")
    await screenshot('consent-'+width)
    await evaluate("document.querySelector('dialog[open] button').click()")
    await wait("!document.querySelector('dialog[open]')")
    await call('Page.navigate',{url:base+'/test-plans?summary&en='+Number(lang==='en')})
    await wait("location.search.includes('summary') && document.querySelectorAll('progress').length>=2")
    await evaluate("document.documentElement.classList.toggle('dark',"+dark+")")
    await verifyWidth(width)
    await wait("document.querySelector('progress')?.max===20000")
    await screenshot('overview-'+width)
    const openPage = async (key, condition) => {
      await call('Page.navigate',{url:base+'/test-plans?paid&purchase='+key+'&en='+Number(lang==='en')})
      await wait(condition)
      await evaluate("document.documentElement.classList.toggle('dark',"+dark+")")
      await verifyWidth(width)
    }
    await openPage('confirm', "document.querySelector('[data-action=checkout]')?.disabled")
    assert.equal(await evaluate("document.querySelector('input[type=checkbox]').checked"),false)
    await evaluate("document.querySelectorAll('details summary').forEach(node=>node.click())")
    await wait("document.body.innerText.includes('Fixture privacy "+lang+"')")
    await verifyWidth(width)
    await screenshot('policy-'+width)
    await evaluate("document.querySelector('input[type=checkbox]').click()")
    await wait("document.querySelector('[data-action=checkout]')?.disabled===false")
    await openPage('proof',"document.querySelector('.pay-receipt')?.innerText.includes('BN-')")
    await wait("document.querySelector('.pay-receipt').innerText.includes('Demo seller')")
    await screenshot('receipt-'+width)
    await call('Emulation.setEmulatedMedia',{media:'print'})
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.pay-receipt')).display!=='none' && getComputedStyle(document.querySelector('.pay-receipt button')).display==='none'"),true)
    await call('Emulation.setEmulatedMedia',{media:'screen'})
    await openPage('wallet-start',"document.querySelector('[data-action=checkout]')?.disabled")
    await evaluate("document.querySelector('input[type=checkbox]').click()")
    await wait("document.querySelector('[data-action=checkout]')?.disabled===false")
    await evaluate("document.querySelector('[data-action=checkout]').click()")
    await wait("document.querySelector('.wallet-code img')?.naturalWidth>0")
    await verifyWidth(width)
    await screenshot('momo-'+width)
    assert.equal(await evaluate("document.querySelector('.wallet-checkout a').hostname"),'test-payment.momo.vn')
    if(width===375) {
      await evaluate('window.endOffline()')
      await wait("!document.querySelector('.wallet-checkout img') && document.querySelector('[data-outcome=pending]')")
      await openPage('wallet-paused',"document.querySelector('[data-outcome=pending]')")
      assert.equal(await evaluate("document.querySelector('.wallet-checkout')"),null)
      await openPage('wallet',"document.querySelector('.wallet-code img')?.naturalWidth>0")
    }
    await evaluate("window.finishOffline()")
    await wait("document.querySelector('[data-outcome=paid]') && !document.querySelector('.wallet-checkout')")
    await openPage('monitor',"document.querySelector('textarea') && document.querySelector('[data-control=members]')")
    const press = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
    const input = (selector,value) => evaluate('(()=>{const el=document.querySelector('+JSON.stringify(selector)+');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,'+JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}))})()')
    assert.ok(await evaluate("document.querySelector('[data-control=emergency]').disabled"))
    await input("form input[type=text]","learner27")
    await press("form button")
    await wait("document.querySelectorAll('li button').length===2")
    await input('textarea','Verify wallet rollout')
    await screenshot('controls-'+width)
    await verifyWidth(width)
    await press('[data-control=members]')
    await wait("document.querySelector('[role=alertdialog]')?.innerText.includes('27')")
    assert.equal(await evaluate('window.changes.length'),0)
    await press('[role=alertdialog] [data-autofocus]')
    await wait("!document.querySelector('[role=alertdialog]') && !document.querySelector('[data-control=members]').disabled")
    assert.equal(await evaluate('window.changes.length'),0)
    await press('[data-control=members]')
    await wait("document.querySelector('[role=alertdialog]')")
    await press('[role=alertdialog] > div:last-child button:last-child')
    await wait("window.changes.length===1 && document.querySelector('textarea').value===''")
    const saved=await evaluate("window.changes[0]")
    assert.deepEqual(saved.allowed,[27,31])
    assert.equal(saved.confirm,true)
    assert.equal(saved.reason,'Verify wallet rollout')
    assert.ok(saved.request_id)
    await input('textarea','Pause test')
    await press('[data-control=emergency]')
    await wait("document.querySelector('[role=alertdialog]')")
    await press('[role=alertdialog] > div:last-child button:last-child')
    await wait("window.changes[1]?.paused && document.querySelector('[data-rollout=paused]')")
    assert.notEqual(saved.request_id,await evaluate("window.changes[1].request_id"))
    assert.ok(await evaluate("document.querySelector('[data-control=emergency]').disabled"))
    await input('textarea','Resume reviewed trial')
    await press('[data-control=emergency]')
    await wait("document.querySelector('[role=alertdialog]')")
    await press('[role=alertdialog] > div:last-child button:last-child')
    await wait("window.changes[2]?.paused===false && document.querySelector('[data-rollout=ready]')")
    assert.deepEqual(await evaluate("window.changes[2].allowed"),[27,31])
    assert.equal(await evaluate("window.changes[1].version"),2)
    console.log('Verified QR checkout, server-backed state and admin rollout',width,lang)
    await openPage('support',"document.querySelector('form input')?.maxLength===32")
    await wait("document.querySelector('form button[type=submit]').disabled")
    console.log('Verified documents, required checkbox, receipt print controls and support',width,lang)
    console.log('Verified comparison, consent and overview',width,lang,dark?'dark':'light')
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
