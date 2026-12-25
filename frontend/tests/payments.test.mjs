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
  await api.startOrder('plus',1,key)
  await api.startOrder('plus',1,key)
  assert.deepEqual(calls[0],calls[1])
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body)),{package_code:'plus',version:1,request_key:key})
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
  const modules = {
    './logic':logic, './payments.css':{},
    'react-i18next':{useTranslation: ns=>({t:i18n.getFixedT(lang,ns),i18n})},
    'react-router-dom':{
      Link:({to,children})=>React.createElement('a',{href:to},children),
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
      useOffers:()=>({data:{items:[offer]},isSuccess:true,isFetchedAfterMount:true}),
      useUsage:()=>({data:{usage:{month_tokens:350},limits:{monthly_tokens:25000}}}),
      useHistory:()=>({data:{items:[order],has_more:false}}),
    },
  }
  modules['./ui'] = load('ui.tsx',modules)
  modules['./Membership'] = load('Membership.tsx',modules)
  const plans = load('Plans.tsx',modules)
  const orders = load('Orders.tsx',modules)
  const render = Component=>renderToStaticMarkup(React.createElement(Component,{uid:1,result:true,code}))

  test(lang+' catalog, agreement and existing pending checkout', () => {
    const catalog = render(plans.Catalog)
    assert.ok(catalog.includes(logic.money(49000,lang)))
    assert.match(catalog,/350/)
    assert.ok(catalog.includes('/payments/confirm/plus/1'))
    const initial = render(plans.Confirmation)
    assert.match(initial,/type="checkbox"/)
    assert.match(initial,/disabled=""/)
    assert.ok(initial.includes(payments.effect.renew))
    offer = {...plan,preview:{...plan.preview,pending_code:code}}
    const existing = render(plans.Confirmation)
    assert.ok(existing.includes('/payments/orders/'+code))
    assert.doesNotMatch(existing,/type="checkbox"/)
    offer = plan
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
