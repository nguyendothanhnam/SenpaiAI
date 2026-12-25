import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import React from 'react'
import {act, create, type ReactTestRenderer} from 'react-test-renderer'
import {createInstance} from 'i18next'
import ts from 'typescript'
import { QueryClient, QueryClientProvider } from 'react-query'
import { resources } from '../src/i18n/resources'
import * as logic from '../../frontend/src/features/payments/logic'
import * as client from '../src/features/payments/client'
import assert from 'node:assert/strict'
import { billingKey, browserUrl, paymentClient, pollInterval, purchaseAttempt, returnCode } from '../src/features/payments/client'
import { resultKind, type Checkout, type Offer, type OrderDetail } from '../../frontend/src/features/payments/logic'

const api = 'http://192.168.1.8:8000/api'
const code = 'a'.repeat(32)
const mock = '/api/payments/mock/' + code + '.' + 'b'.repeat(128)
const checkout: Checkout = {
  code, amount:49000, state:'pending', currency:'VND', sandbox:true, redirect:mock,
  expires_at:'2026-12-25T00:00:00Z',
}
const offer = {package_code:'plus',version:2,price_vnd:49000} as Offer
const detail = {...checkout,needs_review:false} as unknown as OrderDetail

test('the app only opens the signed test checkout for this order on a supported host',()=>{
  const dest = (changes:Partial<Checkout>)=>browserUrl({...checkout,...changes},49000,api)
  assert.equal(dest({}),new URL(mock,api).href)
  const sandbox = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef='+code
  assert.equal(dest({redirect:sandbox}),sandbox)
  assert.equal(dest({state:'paid',redirect:null}),null)
  assert.throws(()=>dest({sandbox:false}))
  assert.throws(()=>dest({amount:1}))
  for (const redirect of [mock+'?token=1', 'https://untrusted.invalid'+mock, 'senpaiai://payments', 'file:///tmp/file',
    'https://vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef='+code, sandbox+'1', mock.replace(code,'f'.repeat(32))]) {
    assert.throws(()=>dest({redirect}))
  }
})

test('a return link never supplies a payment result or an arbitrary request path',async ()=>{
  assert.equal(returnCode(code),code)
  for (const value of [null,undefined, [code,code], '../me', code+'?state=paid', 'paid', code+'\n']) {
    assert.equal(returnCode(value),null)
  }
  const calls:string[]=[]
  let data:OrderDetail = detail
  const payments = paymentClient({
    async get<T>(path:string){calls.push(path);return {data:data as T}},
    async post<T>() {throw Error('unexpected write') as Error & {data:T}},
  })
  await assert.rejects(payments.detail('../me'))
  assert.equal(calls.length,0)
  assert.equal(resultKind(await payments.detail(code)),'pending')
  assert.equal(calls[0],'/payments/orders/'+code)
  data = {...detail,code:'c'.repeat(32)}
  await assert.rejects(payments.detail(code))
  data = {...detail,sandbox:false}
  await assert.rejects(payments.detail(code))
  assert.notDeepEqual(billingKey(1),billingKey(2))
})

test('rechecking delayed notifications stops on timeout, review and terminal states',()=>{
  assert.equal(pollInterval(detail,false),2000)
  assert.equal(pollInterval(detail,true),false)
  assert.equal(pollInterval(undefined,false),false)
  assert.equal(pollInterval({...detail,needs_review:true},false),false)
  for (const state of ['paid','failed','expired','cancelled','partially_refunded','refunded'] as const) {
    assert.equal(pollInterval({...detail,state},false),false)
  }
})

test('concurrent presses share one order and ambiguous retries reuse the same key without a price',async ()=>{
  const writes: {path:string;body:object}[]=[]
  const payments = paymentClient({
    async get<T>() {throw Error('unexpected read') as Error & {data:T}},
    async post<T>(path:string,body:object) {
      writes.push({path,body})
      if (writes.length===1) throw Error('timeout')
      return {data:checkout as T}
    },
  })
  const submit = purchaseAttempt(key=>payments.create(offer,key),'mobile-request-123')
  const first = await Promise.allSettled(Array.from({length:20},()=>submit()))
  assert.ok(first.every(result=>result.status==='rejected'))
  assert.equal(writes.length,1)
  const results = await Promise.all(Array.from({length:20},()=>submit()))
  assert.ok(results.every(result=>result.code===code))
  assert.equal(writes.length,2)
  assert.deepEqual(writes[0],writes[1])
  assert.deepEqual(writes[0],{path:'/payments/orders',body:{
    package_code:'plus',version:2,request_key:'mobile-request-123',
  }})
  await payments.resume(code)
  assert.equal(writes[2].path,'/payments/orders/'+code+'/resume')
})

test('Expo opens the external gateway once and fetches the signed-in order on foreground', async () => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT:true})
  const require = createRequire(import.meta.url)
  const translator = createInstance()
  await translator.init({resources,lng:'en'})
  const query = new QueryClient({defaultOptions:{queries:{retry:false,cacheTime:0}}})
  const launched:string[]=[]
  let listener: ((state:string)=>void) | undefined
  let writes = 0
  let reads = 0
  let paid = false
  const now = '2026-12-24T00:00:00Z'
  const plan = {...offer,display_name:'Plus',term_count:1,term_unit:'month',features:[],
    preview:{starts_at:now,ends_at:checkout.expires_at,action:'start',pending_code:null}}
  const mocks:Record<string,unknown> = {
    'react-native':{
      View:'View', Linking:{openURL:async (url:string)=>{launched.push(url)}},
      AppState:{addEventListener:(_event:string,notify:(state:string)=>void)=>{
        listener=notify
        return {remove:()=>{listener=undefined}}
      }},
    },
    expo:{uuid:{v4:()=> 'test-order-request'}},
    'react-i18next':{useTranslation:(ns:string)=>({t:translator.getFixedT('en',ns),i18n:translator})},
    '../../../../shared-games/ai-plans':{aiPlanQueryKey:(uid:number)=>['effective',uid]},
    '../../../../frontend/src/features/payments/logic':logic,
    '../../components/ui':Object.fromEntries(['View','Card','Screen','Title','AppText','ErrorNotice','Muted','Button'].map(k=>[k,k])),
    '../../components/AiPlansPanel':{AiPlansPanel:'Quota'},
    '../../config/env':{apiConfiguration:{url:api}},
    './client':client,
    '../../api/services':{api:{
      get:async(path:string)=>{
        if (path==='/payments/packages') return {data:{sandbox:true,items:[plan]}}
        if (path==='/payments/subscription') return {data:{sandbox:true,current:plan,upcoming:[]}}
        assert.equal(path,'/payments/orders/'+code)
        reads++
        return {data:{...detail,created_at:now,state:paid?'paid':'pending'}}
      },
      post:async()=>{writes++;return {data:checkout}},
    }},
  }
  const source = readFileSync(new URL('../src/features/payments/PaymentsScreen.tsx',import.meta.url),'utf8')
  const js = ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,
  }}).outputText
  const mod = {exports:{} as typeof import('../src/features/payments/PaymentsScreen')}
  new Function('require','module','exports',js)((name:string)=>mocks[name]??require(name),mod,mod.exports)
  let tree: ReactTestRenderer
  const settle = async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20))})}
  function press(title:string) {
    const button = tree.root.findAll(node=>String(node.type)==='Button' && node.props.title===title)[0]
    assert.ok(button,title)
    button.props.onPress()
  }
  try {
    await act(async()=>{
      tree=create(React.createElement(QueryClientProvider,{client:query},
        React.createElement(mod.exports.PaymentsScreen,{uid:43,initialCode:null,history:false})))
    })
    await settle()
    const labels = resources.en.payments
    await act(async()=>press(labels.choose.start))
    assert.equal(writes,0)
    const label=translator.t('pay',{ns:'payments',amount:logic.money(checkout.amount,'en')})
    await act(async()=>{press(label);press(label)})
    await settle()
    assert.equal(writes,1)
    assert.deepEqual(launched,[new URL(mock,api).href])
    assert.ok(JSON.stringify(tree!.toJSON()).includes(labels.states.pending))
    const before = reads
    paid=true
    await act(async()=>listener!('active'))
    await settle()
    assert.ok(reads>before)
    assert.ok(JSON.stringify(tree!.toJSON()).includes(labels.states.paid))
    assert.equal(tree!.root.findAll(n=>String(n.type)==='Quota').length,1)
  } finally {
    await act(async()=>tree?.unmount())
    query.clear()
  }
  assert.equal(listener,undefined)
})
