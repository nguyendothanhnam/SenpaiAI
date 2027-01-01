import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import i18next from 'i18next'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
function load(file, mocks = {}) {
  const exports = {}
  const source = read('features/payments/' + file)
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText
  vm.runInNewContext(js, { exports, URL, crypto:globalThis.crypto, require: name => mocks[name] ?? require(name) })
  return exports
}

const publication = {version:'draft-abc', draft:true, seller:{name:'Test Co',email:'desk@example.org',address:'Ha Noi',included:true},
  documents:Object.fromEntries(['vi','en'].map(l=>[l,{terms:[['A','Terms '+l]],refund:[['B','Refund '+l]],privacy:[['C','Privacy '+l]]}]))}
const agreement = {accepted:true, language:'vi', version:publication.version}
const logic = load('logic.ts')
const code = 'a'.repeat(32)
const start = '2026-12-01T00:00:00+07:00'
const end = '2027-01-01T00:00:00+07:00'
const plan = {
  package_code:'plus', display_name:'Plus', version:1, price_vnd:49000,
  daily_tokens:5000, monthly_tokens:25000, term_count:1, term_unit:'month',
  features:[{ code:'chat', mode:'standard' }],
  preview:{ starts_at:start, ends_at:end, action:'renew', pending_code:null },
}
const current = { ...plan, source:'paid', state:'active', starts_at:start, ends_at:end, expires_to_default:true }
const sub = { current, upcoming:[], as_of:'2026-12-25T00:00:00+07:00', last_expired:null }
const order = {
  ...plan, code, amount:49000, state:'pending', currency:'VND', sandbox:true, needs_review:false,
  created_at:start, expires_at:end, subscription:null, refunded:0, refunds:[],
}
const langFile = (lang, ns) => JSON.parse(read('i18n/locales/' + lang + '/' + ns + '.json'))

test('VND has no fractional units and invalid prices cannot reach checkout', () => {
  assert.match(logic.money(49000,'vi'), /49\.000\s*₫/)
  assert.match(logic.money(49000,'en'), /49,000$/)
  for (const amount of [-1, 2.5, Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>logic.money(amount,'vi'))
})

test('only the matching test transaction or the internal result route is allowed', () => {
  const dest = (redirect, changes = {}) => logic.safeDestination({ ...order, redirect, ...changes },
    'http://localhost:8000/api', 'http://localhost:3000/payments')
  const mock = '/api/payments/mock/' + code + '.' + 'a'.repeat(128)
  const vnp = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=' + code
  assert.equal(dest(mock), 'http://localhost:8000' + mock)
  assert.equal(dest(vnp), vnp)
  const testUrl = 'https://test-payment.momo.vn/v2/gateway/pay?t=checkout'
  const liveUrl = testUrl.replace('test-', '')
  const live = {sandbox:false,mode:'live',provider:'momo_live'}
  const sandbox = {sandbox:true,mode:'sandbox',provider:'momo'}
  assert.equal(dest(testUrl, sandbox),testUrl)
  assert.equal(dest(liveUrl,live),liveUrl)
  for (const url of [mock, vnp, testUrl, liveUrl.replace('.vn/', '.vn.attacker.org/'), liveUrl+'#pwd']) {
    assert.throws(()=>dest(url,live))
  }
  assert.throws(()=>dest(liveUrl,sandbox))
  assert.throws(()=>dest(testUrl,{sandbox:true,mode:'live',provider:'momo'}))
  assert.equal(dest(null,{state:'paid'}), '/payments/result/' + code)
  assert.throws(()=>dest(mock,{sandbox:false}))
  assert.throws(()=>dest(mock,{currency:'USD'}))
  for (const url of ['https://example.org'+mock, mock+'?success=1', vnp+'1', 'javascript:void(0)', '/login']) {
    assert.throws(()=>dest(url))
  }
})

test('expiry uses server time, accounts for queued terms and grace, and reports fallback', () => {
  assert.equal(logic.dueNotice(sub),'soon')
  assert.equal(logic.dueNotice({...sub, as_of:start}),null)
  assert.equal(logic.dueNotice({...sub, upcoming:[current]}),null)
  assert.equal(logic.dueNotice({...sub, current:{...current, expires_to_default:false}}),null)
  assert.equal(logic.dueNotice({...sub, current:{...current, state:'grace'}}),'grace')
  assert.equal(logic.dueNotice({...sub, current:{source:'default'}, last_expired:current}),'expired')
})

test('checkout sends only the plan version and retry key and checks order ownership responses', async () => {
  const calls = []
  const api = load('api.ts', {
    './logic':logic, '../../../../shared-games/ai-plans':{}, '../../services/api':{api:{
      post:async (path,body) => { calls.push({path,body}); return {data:order} },
      get:async () => ({data:order}),
    }},
  })
  const key = 'b'.repeat(32)
  await api.startOrder('plus',1,key,agreement)
  await api.startOrder('plus',1,key,agreement)
  assert.deepEqual(calls[0],calls[1])
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body)),{package_code:'plus',version:1,request_key:key,agreement})
  await assert.rejects(api.readOrder('../other'))
  await assert.rejects(api.readOrder('c'.repeat(32)))
  assert.equal(await api.readOrder(code),order)
  await api.cancelOrder(code,'Duplicate')
  assert.equal(calls[2].body.confirm,true)
  assert.equal(calls[2].body.reason,'Duplicate')
})

for (const lang of ['vi','en']) {
  const payments = langFile(lang,'payments')
  const i18n = i18next.createInstance()
  await i18n.init({lng:lang, resources:{[lang]:{ payments, settings:langFile(lang,'settings') }}})
  const route = { plan:'plus', version:'1' }
  let response = order
  let resultOptions
  let offer = plan
  let catalogItems
  let comparison
  let historyItems
  const modules = {
    '../aiPackageLabels': load('../aiPackageLabels.ts'),
    './logic':logic, './payments.css':{},
    'react-i18next':{useTranslation: ns=>({t:i18n.getFixedT(lang,ns),i18n})},
    'react-router-dom':{
      Link:({to,children,...props})=>React.createElement('a',{href:to,...props},children),
      useParams:()=>route, useNavigate:()=>()=>{}, useLocation:()=>({pathname:'/payments'}),
    },
    'react-query':{
      useQuery:(_key,_fetch,options)=>{
        resultOptions = options
        return {data:response}
      },
      useQueryClient:()=>({}),
    },
    './api':{
      keys:{detail:()=>[code]}, paymentsPath:'/payments', orderPath:id=>'/payments/orders/'+id,
      useRefreshBilling:()=>()=>{}, useMembership:()=>({data:sub,isSuccess:true}),
      usePurchaseMode:()=>({}),
      useOffers:()=>({data:{publication,items:catalogItems ?? [offer],comparison},isSuccess:true,isFetchedAfterMount:true}),
      useUsage:()=>({data:{usage:{month_tokens:350},limits:{monthly_tokens:25000}}}),
      useHistory:()=>({data:{items:historyItems ?? [order],has_more:false}}),
    },
  }
  modules['./ui'] = load('ui.tsx',modules)
  modules['./SalesInfo'] = load('SalesInfo.tsx',modules)
  modules['./Membership'] = load('Membership.tsx',modules)
  modules['./MoMoCheckout'] = load('MoMoCheckout.tsx',modules)
  const plans = load('Plans.tsx',modules)
  const orders = load('Orders.tsx',modules)
  const render = Component=>renderToStaticMarkup(React.createElement(Component,{uid:1,result:true,code}))

  test(lang+' comparison includes the non-purchasable free plan, disabled current action and server highlight', () => {
    const base = { ...plan, fallback:true, package_code:'default', display_name:'Default', price_vnd:0,
      term_count:null, term_unit:null, preview:undefined, max_input_tokens:3000, max_output_tokens:600, requests_per_minute:6 }
    const top = { ...plan, package_code:'top', popular:true, features:[...plan.features,
      {code:'chatExtra', mode:'specialized',family:'Qwen'}] }
    comparison = [base,plan,top]
    sub.return_to_free = { key:'test-reference', effective_at:end, package_code:'default', confirmed:false }
    try {
      const html = render(plans.Catalog)
      assert.match(html, /<table/)
      assert.match(html, /<button[^>]*disabled/)
      assert.ok(html.includes(payments.compare.switch))
      assert.ok(html.includes(payments.compare.max_input_tokens))
      assert.ok(html.includes(payments.compare.requests_per_minute))
      assert.ok(html.includes(payments.compare.no))
      assert.ok(html.includes('Qwen'))
      assert.ok(html.includes(logic.dateTime(end,lang)))
      assert.doesNotMatch(html,/confirm\/default|compare\.|aiPlans\.|mode\.|undefined/)
      assert.ok(!html.includes(payments.mode.standard))
      assert.equal((html.match(/data-popular="true"/g) || []).length,1)
      sub.current=base
      const free = render(plans.Catalog)
      assert.ok(free.includes(payments.compare.using))
      assert.ok(!free.includes(payments.compare.switch))
      assert.equal(logic.comparePlans({items:[],comparison}).rows.length,3)
      assert.deepEqual(Array.from(logic.comparePlans({items:[],comparison}).features), ['chat','chatExtra'])
    } finally {
      comparison=undefined
      sub.current=current
      delete sub.return_to_free
    }
  })

  test(lang+' catalog, agreement and existing pending checkout', () => {
    const catalog = render(plans.Catalog)
    assert.ok(catalog.includes(logic.money(49000,lang)))
    assert.match(catalog,/350/)
    assert.ok(catalog.includes('/payments/confirm/plus/1'))
    try {
      offer = {...plan,price_vnd:2000,trial_price:true,checkout_allowed:false}
      const blocked = render(plans.Catalog)
      assert.ok(blocked.includes(payments.openingSoon) && blocked.includes(payments.trialPrice))
      assert.ok(blocked.includes(logic.money(2000,lang)))
      assert.ok(!blocked.includes('/confirm/plus/1'))
      assert.ok(render(plans.Confirmation).includes(payments.openingSoon))
    } finally {
      offer = plan
    }
    const initial = render(plans.Confirmation)
    assert.match(initial,/type="checkbox"/)
    assert.ok(initial.includes(payments.sales.agree))
    assert.ok(initial.includes('Privacy '+lang))
    assert.ok(initial.includes(publication.version))
    const doc = { ...order, consent:{publication,at:end,version:publication.version,language:lang},
      state:'paid', receipt:{seller:publication.seller,number:'BN-'+code,buyer:{account:'Learner'},
        issued_at:end,words:{vi:'Bốn mươi chín nghìn đồng',en:'Forty-nine thousand dong'}} }
    const proof = renderToStaticMarkup(React.createElement(orders.Receipt,{order:doc}))
    assert.ok(proof.includes(doc.receipt.words[lang]))
    assert.ok(proof.includes('BN-'+code) && proof.includes(payments.sales.notInvoice))
    assert.match(initial,/disabled=""/)
    assert.ok(initial.includes(payments.effect.renew))
    offer = {...plan,preview:{...plan.preview,pending_code:code}}
    const existing = render(plans.Confirmation)
    assert.ok(existing.includes('/payments/orders/'+code))
    assert.doesNotMatch(existing,/type="checkbox"/)
    offer = plan
  })

  test(lang+' shared navigation, empty states, pricing tiers and order table use the existing routes', () => {
    for (const active of ['overview','catalog','history']) {
      const header = renderToStaticMarkup(React.createElement(modules['./ui'].PlanHeaderTabs, {active}))
      assert.equal((header.match(/aria-current="page"/g) || []).length,1)
      assert.ok(header.includes(payments.modeLabel.loading))
      const badge = mode=>renderToStaticMarkup(React.createElement(modules['./ui'].Sandbox,{mode}))
      for (const value of ['mock','sandbox','live','disabled']) assert.ok(badge(value).includes(payments.modeLabel[value]))
      for (const href of ['/ai-plan','/payments','/payments/history']) assert.ok(header.includes('href="'+href+'"'))
    }
    catalogItems = []
    historyItems = []
    try {
      const empty = render(plans.Catalog)
      assert.ok(empty.includes(payments.emptyCatalog))
      assert.ok(empty.includes('href="/ai-plan"'))
      assert.doesNotMatch(empty, /pay-offer|data-popular|href="\/payments\/history"/)
      const blank = render(orders.OrderList)
      assert.ok(blank.includes(payments.empty))
      assert.ok(blank.includes('href="/payments"'))
      catalogItems = ['default','plus','pro'].map((package_code,index)=>({
        ...plan, package_code, display_name:package_code, price_vnd:index*49000,
      }))
      assert.ok(!render(plans.Catalog).includes(payments.popular))
      comparison = catalogItems.map((item,index) => ({...item, popular:index === 2}))
      const grid = render(plans.Catalog)
      comparison = undefined
      assert.equal((grid.match(/data-popular="true"/g) ?? []).length,1)
      assert.ok(grid.includes(payments.popular))
      assert.ok(grid.includes('/payments/confirm/pro/1'))
      historyItems = ['pending','paid','failed'].map((state,i)=>({...order,state,code:String(i).repeat(32)}))
      const table = render(orders.OrderList)
      assert.equal((table.match(/<th scope=/g) ?? []).length,6)
      for (const row of historyItems) {
        assert.ok(table.includes('/payments/orders/'+row.code))
        assert.ok(table.includes(payments.states[row.state]))
      }
      assert.doesNotMatch(table, /undefined|\{\{|states\./)
    } finally {
      catalogItems = undefined
      historyItems = undefined
    }
  })

  test(lang+' history, return states and printable receipt use the server response', () => {
    assert.ok(render(orders.OrderList).includes('/payments/orders/'+code))
    for (const state of ['pending','failed','cancelled','expired','paid','partially_refunded','refunded','review']) {
      response = {...order,state:state==='review'?'pending':state,needs_review:state==='review'}
      const html = render(orders.OrderPage)
      assert.equal(resultOptions.refetchInterval(response), state === 'pending' ? 2000 : false)
      assert.ok(html.includes(payments.states[state]),state)
      assert.ok(html.includes(payments.outcome[state]),state)
      assert.equal(html.includes(payments.receipt),logic.isSettled(state))
      assert.doesNotMatch(html,/\{\{|undefined|states\.|outcome\./)
    }
  })
}


test('admin sees MoMo mode, alerts and discrepancies with localized VND, including orphan payments', async () => {
  for (const lang of ['vi','en']) {
    const alerts = langFile(lang, 'admin-ai')
    const i18n = i18next.createInstance()
    await i18n.init({lng:lang, resources:{[lang]:{adminAi:alerts}}})
    const card = ({children, title})=>React.createElement('div',null,title,children)
    const data = {
      gateway:{ payment_mode:'sandbox',payment_provider:'momo',calls:10,error_percent:20,
        stuck:6,discrepancies:1,rejected:0,alerts:['discrepancies'] },
      reconciliation:{items:[{order:code,amount:null,gateway_amount:49000,result:'paid',
        checked:start,issue:'missing_local_payment'}],more:false},
    }
    const Monitor = load('../adminAi/PaymentMonitor.tsx',{
      './PaymentControls':{PaymentControls:()=>null},
      react:React, 'react-query':{useQuery:([name])=>({data:data[name]})},
      'react-i18next':{useTranslation:()=>({t:i18n.getFixedT(lang,'adminAi'),i18n})},
      './api':{},'./ui':{Panel:card,Table:props=>React.createElement('table',null,
        React.createElement('tbody',null,props.children)),Pager:()=>null,State:()=>null},
    }).default
    const html=renderToStaticMarkup(React.createElement(Monitor,{uid:1}))
    assert.ok(html.includes(alerts.gateway.alert))
    assert.ok(html.includes(alerts.gateway.missing_local_payment))
    assert.ok(html.includes(alerts.gateway.sandbox))
    assert.ok(html.includes(code))
    assert.doesNotMatch(html,/gateway[.]|undefined|NaN/)
  }
})

test('wallet capabilities are scoped to pending MoMo orders and verified hosts',()=>{
  const pending = {code,state:'pending',sandbox:true,amount:50000,currency:'VND',provider:'momo',
    expires_at:'2028-12-01T00:00:00Z',payment_mode:'sandbox',payment_provider:'momo',
    redirect:'https://test-payment.momo.vn/v2/gateway/pay?t=test',
    deeplink:'momo://app?action=payWithApp&sid=test',qr_png:'data:image/png;base64,iVBORw0KGgoAAA='}
  const stamp = Date.parse(pending.expires_at)
  const read = changes=>logic.walletSession({...pending,...changes},stamp-1500)
  assert.equal(read({}).fallback,pending.redirect)
  assert.equal(read({}).link,pending.deeplink)
  assert.equal(read({}).qr,pending.qr_png)
  assert.equal(logic.timeLeft(pending.expires_at,stamp-1500),'00:02')
  assert.equal(logic.walletSession(pending,stamp),null)
  assert.equal(logic.timeLeft('invalid',stamp),null)
  assert.equal(logic.walletPolling(pending, stamp-150000, stamp-149000),2000)
  assert.equal(logic.walletPolling(pending, stamp-150000, stamp-118000),5000)
  assert.equal(logic.walletPolling(pending, stamp-150000, stamp-25000),15000)
  assert.equal(logic.walletPolling(pending, stamp-150000, stamp),false)
  assert.equal(logic.walletPolling({...pending,state:'paid'}, stamp-25000, stamp-12000),false)
  for (const change of [{provider:'mock'},{state:'failed'},{state:'paid'},{needs_review:true},
      {payment_mode:'live'},{payment_mode:'disabled'}, {payment_paused:true},{expires_at:'invalid'},
      {amount:0},{amount:1000.3},{code:'fake'},{currency:'USD'},
      {redirect:'https://test-payment.momo.vn.example.org/v2/gateway/pay?t=evil'}]) {
    assert.equal(read(change),null)
  }
  assert.equal(read({qr_png:'data:image/svg+xml,<svg/>'}).qr,null)
  assert.equal(read({deeplink:'momo://app.example.org?sid=t'}).link,null)
  const live = {sandbox:false,provider:'momo_live',payment_mode:'live'}
  assert.equal(read(live),null)
  assert.equal(read({...live,redirect:pending.redirect.replace('test-','')}).fallback,pending.redirect.replace('test-',''))
})
