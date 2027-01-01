import * as labels from '../../frontend/src/features/aiPackageLabels'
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
const publication = {version:'draft-abc', draft:true, seller:{name:'Test Co',email:'desk@example.org',address:'Ha Noi',included:true},
  documents:Object.fromEntries(['vi','en'].map(l=>[l,{terms:[['A','Terms '+l]],refund:[['B','Refund '+l]],privacy:[['C','Privacy '+l]]}]))}
const agreement = {accepted:true as const, language:'vi' as const, version:publication.version}
const offer = {package_code:'plus',version:2,price_vnd:49000} as Offer
const detail = {...checkout,needs_review:false} as unknown as OrderDetail

test('the app only opens the signed test checkout for this order on a supported host',()=>{
  const dest = (changes:Partial<Checkout>)=>browserUrl({...checkout,...changes},49000,api)
  assert.equal(dest({}),new URL(mock,api).href)
  const sandbox = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef='+code
  assert.equal(dest({redirect:sandbox}),sandbox)
  const redirect = 'https://test-payment.momo.vn/v2/gateway/pay?s=fixture'
  const live = redirect.replace('test-', '')
  assert.equal(dest({provider:'momo',mode:'sandbox',redirect}),redirect)
  assert.throws(()=>dest({provider:'momo',mode:'sandbox',redirect:live}))
  assert.equal(dest({provider:'momo_live',mode:'live',sandbox:false,redirect:live}),live)
  assert.throws(()=>dest({provider:'momo_live',mode:'live',sandbox:false,redirect}))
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
  const submit = purchaseAttempt(key=>payments.create(offer,key,agreement),'mobile-request-123')
  const first = await Promise.allSettled(Array.from({length:20},()=>submit()))
  assert.ok(first.every(result=>result.status==='rejected'))
  assert.equal(writes.length,1)
  const results = await Promise.all(Array.from({length:20},()=>submit()))
  assert.ok(results.every(result=>result.code===code))
  assert.equal(writes.length,2)
  assert.deepEqual(writes[0],writes[1])
  assert.deepEqual(writes[0],{path:'/payments/orders',body:{
    package_code:'plus',version:2,request_key:'mobile-request-123',agreement,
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
  let wallet = false
  const checkoutUrl = 'https://test-payment.momo.vn/v2/gateway/pay?t=fixture'
  const walletUrl = 'momo://app?action=payWithApp&sid=fixture'
  const now = '2026-12-24T00:00:00Z'
  const plan = {...offer,trial_price:true,display_name:'Plus',term_count:1,term_unit:'month',features:[],
    preview:{starts_at:now,ends_at:checkout.expires_at,action:'start',pending_code:null}}
  let returns = 0
  const quote = {key:'server-window-2026',effective_at:checkout.expires_at,confirmed:false,package_code:'fallback'}
  const free = {...plan,package_code:quote.package_code,display_name:'Free',fallback:true,price_vnd:0,
    term_count:null,term_unit:null,requests_per_minute:6,max_input_tokens:3000,max_output_tokens:600}
  const active = {...plan,package_code:'other'}
  const mocks:Record<string,unknown> = {
    '../../../../frontend/src/features/aiPackageLabels': labels,
    'react-native':{
      Image:'Image', View:'View', Pressable:'Pressable', Linking:{canOpenURL:async()=>true,openURL:async (url:string)=>{launched.push(url)}},
      AppState:{addEventListener:(_event:string,notify:(state:string)=>void)=>{
        listener=notify
        return {remove:()=>{listener=undefined}}
      }},
    },
    expo:{uuid:{v4:()=> 'test-order-request'}},
    'react-i18next':{useTranslation:(ns:string)=>({t:translator.getFixedT('en',ns),i18n:translator})},
    '../../../../shared-games/ai-plans':{aiPlanQueryKey:(uid:number)=>['effective',uid]},
    '../../../../frontend/src/features/payments/logic':logic,
    '../../theme/ThemeProvider': {useTheme:()=>({colors:{}})},
    '../../components/ui':Object.fromEntries(['View','Card','Screen','Title','AppText','ErrorNotice','Muted','Button'].map(k=>[k,k])),
    '../../components/AiPlansPanel':{AiPlansPanel:'Quota'},
    '../../config/env':{apiConfiguration:{url:api}},
    './client':client,
    '../../api/services':{api:{
      get:async(path:string)=>{
        if (path==='/payments/packages') return {data:{sandbox:true,publication,items:[plan],comparison:[free,{...plan,popular:true},active]}}
        if (path==='/payments/subscription') return {data:{sandbox:true,current:active,return_to_free:quote,upcoming:[]}}
        assert.equal(path,'/payments/orders/'+code)
        reads++
        return {data:{...detail,created_at:now,state:paid?'paid':'pending',...(wallet ? {
          payment_mode:'sandbox',payment_provider:'momo',provider:'momo',redirect:checkoutUrl,
          deeplink:walletUrl,qr_png:'data:image/png;base64,iVBORw0KGgoAAA=',expires_at:new Date(Date.now()+120000).toISOString(),
        }:{})}}
      },
      post:async(path:string,body:unknown)=>{
        if (path==='/payments/subscription/return-to-free') {
          returns++
          assert.deepEqual(body,{key:quote.key,confirm:true})
          return {data:{...quote,confirmed:true}}
        }
        assert.deepEqual((body as {agreement:unknown}).agreement,{...agreement, language:'en'})
        writes++
        return {data:checkout}
      },
    }},
  }
  const walletSource = readFileSync(new URL('../src/features/payments/MoMoCheckout.tsx',import.meta.url),'utf8')
  const walletModule = {exports:{}}
  const walletJS = ts.transpileModule(walletSource,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,
  }}).outputText
  new Function('require','module','exports',walletJS)((name:string)=>mocks[name]??require(name),walletModule,walletModule.exports)
  mocks['./MoMoCheckout'] = walletModule.exports
  const source = readFileSync(new URL('../src/features/payments/PaymentsScreen.tsx',import.meta.url),'utf8')
  const js = ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,
  }}).outputText
  const mod = {exports:{} as typeof import('../src/features/payments/PaymentsScreen')}
  new Function('require','module','exports',js)((name:string)=>mocks[name]??require(name),mod,mod.exports)
  let tree: ReactTestRenderer
  const settle = async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20))})}
  function press(title:string) {
    const button = tree!.root.findAll(node=>String(node.type)==='Button' && node.props.title===title)[0]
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
    const screen = () => JSON.stringify(tree.toJSON())
    assert.ok(screen().includes(labels.compare.max_input_tokens))
    assert.ok(screen().includes(labels.popular))
    assert.ok(screen().includes(labels.trialPrice))
    assert.ok(screen().includes(labels.compare.using))
    assert.ok(!screen().includes(labels.mode.standard))
    await act(async()=>press(labels.compare.switch))
    assert.ok(screen().includes(logic.dateTime(quote.effective_at,'en')))
    await act(async()=>press(labels.compare.cancel))
    assert.equal(returns,0)
    await act(async()=>press(labels.compare.switch))
    await act(async()=>{ press(labels.compare.confirm); press(labels.compare.confirm) })
    assert.equal(returns,1)
    assert.equal(writes,0)
    await act(async()=>press(labels.choose.start))
    assert.equal(writes,0)
    const label=translator.t('pay',{ns:'payments',amount:logic.money(checkout.amount,'en')})
    assert.ok(!tree!.root.findAll(node=>String(node.type)==='Button' && node.props.title===label).length)
    const checkbox=tree!.root.findAll(node=>node.props.accessibilityRole==='checkbox')[0]
    assert.ok(checkbox && !checkbox.props.accessibilityState.checked)
    await act(async()=>checkbox.props.onPress())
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

    await act(async()=>tree.unmount())
    query.clear()
    paid=false
    wallet=true
    launched.length=0
    await act(async()=>{
      tree=create(React.createElement(QueryClientProvider,{client:query},
        React.createElement(mod.exports.PaymentsScreen,{uid:43,initialCode:code,history:false})))
    })
    await settle()
    assert.ok(screen().includes(labels.wallet.title))
    assert.ok(screen().includes(labels.wallet.image))
    assert.deepEqual(launched,[])
    await act(async()=>{press(labels.wallet.launch);press(labels.wallet.launch)})
    assert.deepEqual(launched,[walletUrl])
    await act(async()=>listener!('active'))
    await settle()
    assert.ok(screen().includes(labels.states.pending))
    paid=true
    await act(async()=>listener!('active'))
    await settle()
    assert.ok(screen().includes(labels.states.paid))
    assert.ok(!screen().includes(labels.wallet.image))
    assert.ok(!screen().includes(walletUrl))
  } finally {
    await act(async()=>tree?.unmount())
    query.clear()
  }
  assert.equal(listener,undefined)
})

test('MoMo tries the app first, falls back safely and ignores a stale foreground result',async()=>{
  const code = 'd'.repeat(32)
  const order = {code,state:'pending',sandbox:true,amount:50000,currency:'VND',provider:'momo',
    expires_at:new Date(Date.now()+65000).toISOString(),payment_mode:'sandbox',payment_provider:'momo',
    redirect:'https://test-payment.momo.vn/v2/gateway/pay?t=demo',
    deeplink:'momo://app?action=payWithApp&sid=demo'} as OrderDetail
  const {openWallet} = await import('../src/features/payments/client')
  const launched:string[]=[]
  const opener = {canOpenURL:async()=>true,openURL:async(url:string)=>{launched.push(url)}}
  assert.ok(await openWallet(order,opener,()=>true))
  assert.deepEqual(launched,[order.deeplink])
  launched.length=0
  await openWallet(order,{...opener,canOpenURL:async()=>false},()=>true)
  assert.deepEqual(launched,[order.redirect])
  launched.length=0
  await openWallet(order,{...opener,openURL:async url=>{
    if(url===order.deeplink) throw Error('no_handler')
    launched.push(url)
  }},()=>true)
  assert.deepEqual(launched,[order.redirect])
  launched.length=0
  let active=true
  await openWallet(order,{...opener,canOpenURL:async()=>{active=false;return true}},()=>active)
  for (const state of ['failed','expired','paid','cancelled'] as const) {
    assert.equal(await openWallet({...order,state},opener,()=>true),false)
  }
  assert.deepEqual(launched,[])
})
