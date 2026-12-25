import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Linking, View } from 'react-native'
import { uuid } from 'expo'
import { useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { aiPlanQueryKey } from '../../../../shared-games/ai-plans'
import {
  dateTime, money, resultKind, isSettled, pollTimeout,
  type Offer, type Term, type Checkout,
} from '../../../../frontend/src/features/payments/logic'
import { api } from '../../api/services'
import { apiConfiguration } from '../../config/env'
import { AiPlansPanel } from '../../components/AiPlansPanel'
import { AppText, Card, Button, Muted, Screen, ErrorNotice, Title } from '../../components/ui'
import { paymentClient, purchaseAttempt, browserUrl, billingKey, pageSize, pollInterval } from './client'

const payments = paymentClient(api)
type Props = { uid: number; initialCode: string | null; history: boolean }
type SelectOrder = (code: string) => void

function useCopy() {
  const { t, i18n } = useTranslation('payments')
  const lang = i18n.language
  return {
    t,
    amount: (value: number) => money(value, lang),
    date: (value: string | null) => value ? dateTime(value, lang) : t('noEnd'),
    duration: (plan: Term) => plan.term_count && plan.term_unit
      ? t('term.' + plan.term_unit, { count: plan.term_count }) : t('noEnd'),
    tokens: (value: number | null) => value == null ? t('unlimited') : value.toLocaleString(lang),
  }
}

function PlanCard({ offer, current, select, view }: {
  offer: Offer; current: boolean; select: () => void; view: SelectOrder
}) {
  const { t, tokens, amount, duration } = useCopy()
  const { t: settings } = useTranslation('settings')
  const pending = offer.preview.pending_code
  return <Card>
    <Title>{offer.display_name}</Title>
    {current && <AppText>{t('activePlan')}</AppText>}
    <AppText style={{fontWeight:'700',fontSize:20}}>{amount(offer.price_vnd)}</AppText>
    <Muted>{duration(offer)}</Muted>
    <AppText>{t('monthly')} · {tokens(offer.monthly_tokens)}</AppText>
    <AppText>{t('daily')} · {tokens(offer.daily_tokens)}</AppText>
    {!!offer.benefits && <AppText>{offer.benefits}</AppText>}
    {offer.features.map(feature => <View key={feature.code}>
      <AppText>{settings('aiPlans.features.' + feature.code, {defaultValue:t('otherFeature')})}</AppText>
      <Muted>{t('mode.' + feature.mode)}</Muted>
    </View>)}
    <Button variant="primary" title={pending ? t('pendingExists') : t('choose.' + offer.preview.action)}
      onPress={() => pending ? view(pending) : select()} />
  </Card>
}

function Current({uid}: {uid:number}) {
  const {t,date} = useCopy()
  const query = useQuery([...billingKey(uid),'subscription'], ({signal}) => payments.membership(signal),
    {retry:1, refetchInterval:60_000})
  const membership = query.data
  return <>
    {query.isError && <ErrorNotice message={t('unavailable')} retry={()=>void query.refetch()} />}
    {membership && <Card>
      <Title>{t('activePlan')}</Title>
      <AppText>{membership.current.display_name || membership.current.package_code}</AppText>
      <Muted>{membership.current.ends_at ? t('expires',{date:date(membership.current.ends_at)}) : t('noEnd')}</Muted>
      {membership.current.state === 'grace' && <Muted>{t('grace',{date:date(membership.current.grace_until)})}</Muted>}
      {membership.upcoming.map(row => <Muted key={row.order_code || row.starts_at}>
        {t('next',{plan:row.package_code,date:date(row.starts_at)})}
      </Muted>)}
    </Card>}
    <AiPlansPanel userId={uid}/>
  </>
}

function CheckoutButton({ send, price, label, view, refresh }: {
  send: () => Promise<Checkout>; price: number; label: string; view: SelectOrder; refresh: () => void
}) {
  const { t } = useCopy()
  const { t: mobile } = useTranslation('mobile')
  const lock = useRef(false)
  const mounted = useRef(true)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  async function start() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const order = await send()
      if (!mounted.current) return
      const url = browserUrl(order, price, apiConfiguration.url)
      view(order.code)
      refresh()
      if (url) await Linking.openURL(url)
    } catch (error) {
      if (!mounted.current) return
      const status = (error as { response?: { status?: number } })?.response?.status
      setError(status === 429 ? 'rate' : status === 409 ? 'changed' : 'checkoutError')
      refresh()
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return <>
    {price > 0 && <Muted>{mobile('checkoutBrowser')}</Muted>}
    {!!error && <ErrorNotice message={t(error)} />}
    <Button variant="primary" title={busy ? t('creating') : label} disabled={busy} onPress={()=>void start()} />
  </>
}

function Confirmation({ offer, close, view, refresh }: {
  offer: Offer; close: () => void; view: SelectOrder; refresh: () => void
}) {
  const {t,date,amount,duration} = useCopy()
  const {preview} = offer
  const send = useMemo(() => purchaseAttempt(key=>payments.create(offer,key),uuid.v4()),
    [offer])
  return <Card>
    <Title>{t('confirmTitle')}</Title>
    <AppText>{offer.display_name} · {t('version',{version:offer.version})}</AppText>
    <AppText>{amount(offer.price_vnd)} · {duration(offer)}</AppText>
    <Muted>{t('starts')} · {date(preview.starts_at)}</Muted>
    <Muted>{t('ends')} · {date(preview.ends_at)}</Muted>
    <AppText>{t('effect.'+preview.action)}</AppText>
    <Muted>{t('estimate')}</Muted>
    <AppText>{t('terms')}</AppText>
    {preview.pending_code ? <Button title={t('pendingExists')} onPress={()=>view(preview.pending_code!)} /> : <>
      <AppText>{t('agree',{plan:offer.display_name,amount:amount(offer.price_vnd)})}</AppText>
      <CheckoutButton send={send} price={offer.price_vnd} view={view} refresh={refresh}
        label={offer.price_vnd ? t('pay',{amount:amount(offer.price_vnd)}) : t('activate')} />
    </>}
    <Button title={t('change')} onPress={close}/>
  </Card>
}

type Section = 'catalog' | 'history' | 'detail'

function History({uid,view}: {uid:number;view:SelectOrder}) {
  const [offset,setOffset] = useState(0)
  const {t,amount,date} = useCopy()
  const query = useQuery([...billingKey(uid),'orders',offset], ({signal})=>payments.history(offset,signal), {retry:1})
  if (query.isError) return <ErrorNotice message={t('unavailable')} retry={()=>void query.refetch()} />
  if (!query.data) return <Muted>{t('loading')}</Muted>
  const {items,has_more} = query.data
  return <>
    {!items.length && <Card><Muted>{t('empty')}</Muted></Card>}
    {items.map(row=><Card key={row.code}>
      <Title>{row.display_name || row.package_code}</Title>
      <AppText>{amount(row.amount)}</AppText>
      <AppText>{t('states.'+resultKind(row))}</AppText>
      <Muted>{date(row.created_at)}</Muted>
      <AppText selectable>{row.code}</AppText>
      <Button title={t('detail')} onPress={()=>view(row.code)} />
    </Card>)}
    {(offset > 0 || has_more) && <Card>
      <Muted>{t('page',{page:offset/pageSize+1})}</Muted>
      <Button disabled={!offset} title={t('previous')} onPress={()=>setOffset(offset-pageSize)} />
      <Button disabled={!has_more} title={t('nextPage')} onPress={()=>setOffset(offset+pageSize)} />
    </Card>}
  </>
}

function Detail({uid,code,refresh}: {uid:number;code:string;refresh:()=>void}) {
  const {t,date,amount,duration} = useCopy()
  const [stopped,setStopped] = useState(false)
  const [round,setRound] = useState(0)
  const query = useQuery([...billingKey(uid),'order',code], ({signal})=>payments.detail(code,signal), {
    cacheTime:0, retry:false, refetchOnMount:'always', refetchOnWindowFocus:false,
    refetchInterval: row => pollInterval(row,stopped),
  })
  const row = query.data
  const kind = row && resultKind(row)
  const pending = kind === 'pending'
  const {refetch} = query
  const check = useCallback(() => {
    setStopped(false)
    setRound(v=>v+1)
    void refetch()
  },[refetch])
  useEffect(()=>{
    if (!pending) return
    const timer = setTimeout(()=>setStopped(true),pollTimeout)
    return ()=>clearTimeout(timer)
  },[pending,round])
  useEffect(()=>{
    if (kind && !pending) refresh()
  },[kind,pending,refresh])
  useEffect(()=>{
    const listener = AppState.addEventListener('change', state=>{
      if (state === 'active') check()
    })
    return ()=>listener.remove()
  },[check])
  if (query.isError) return <ErrorNotice message={t('statusError')} retry={check}/>
  if (!row) return <Muted>{t('loading')}</Muted>
  return <>
    <Card>
      <View accessibilityLiveRegion="polite"><Title>{t('states.'+kind)}</Title></View>
      <AppText>{t('outcome.'+kind)}</AppText>
      {pending && <Muted>{stopped ? t('waitEnded') : t('polling')}</Muted>}
      <AppText>{row.display_name || row.package_code} · {t('version',{version:row.version})}</AppText>
      <AppText>{t('total')} · {amount(row.amount)}</AppText>
      {row.refunded > 0 && <AppText>{t('refundTotal')} · {amount(row.refunded)}</AppText>}
      <Muted>{t('reference')}</Muted>
      <AppText selectable>{row.code}</AppText>
      <Muted>{t('createdAt')} · {date(row.created_at)}</Muted>
      <Muted>{t('termLabel')} · {duration(row)}</Muted>
      {pending && <Muted>{t('payBefore')} · {date(row.expires_at)}</Muted>}
      {row.paid_at && <Muted>{t('paidAt')} · {date(row.paid_at)}</Muted>}
      {row.subscription && <>
        <Muted>{t('validFrom')} · {date(row.subscription.starts_at)}</Muted>
        <Muted>{t('validTo')} · {date(row.subscription.ends_at)}</Muted>
      </>}
      {(pending || kind === 'review') && <Button disabled={query.isFetching} onPress={check}
        title={query.isFetching ? t('checking') : t('checkAgain')}/>}
      {pending && row.state === 'pending' && <CheckoutButton label={t('resume')} price={row.amount}
        send={()=>payments.resume(code)} view={()=>{}} refresh={check}/>}
    </Card>
    {isSettled(row.state) && <Current uid={uid}/>}
  </>
}

function CatalogView({uid,view,refresh}: {uid:number;view:SelectOrder;refresh:()=>void}) {
  const {t} = useCopy()
  const [selected,setSelected] = useState<Offer>()
  const offers = useQuery([...billingKey(uid),'offers'], ({signal})=>payments.offers(signal), {retry:1})
  const membership = useQuery([...billingKey(uid),'subscription'], ({signal})=>payments.membership(signal), {retry:1})
  const current = membership.data?.current
  if (selected) return <Confirmation offer={selected} close={()=>setSelected(undefined)} view={view} refresh={refresh} />
  return <>
    <Current uid={uid}/>
    <Title>{t('catalog')}</Title>
    <Muted>{t('tokens')}</Muted>
    {offers.isLoading && <Muted>{t('loading')}</Muted>}
    {offers.isError && <ErrorNotice message={t('unavailable')} retry={()=>void offers.refetch()}/>}
    {offers.data?.items.length === 0 && <Muted>{t('emptyCatalog')}</Muted>}
    {offers.data?.items.map(offer=><PlanCard key={offer.package_code} offer={offer}
      current={current?.package_code === offer.package_code && current.version === offer.version}
      select={()=>setSelected(offer)} view={view} />)}
  </>
}

export function PaymentsScreen({uid,initialCode,history}: Props) {
  const {t} = useCopy()
  const [tab,setTab] = useState<Section>(initialCode ? 'detail' : history ? 'history' : 'catalog')
  const [code,setCode] = useState(initialCode)
  const client = useQueryClient()
  const refresh = useCallback(()=>{
    void client.invalidateQueries(billingKey(uid),{refetchActive:true})
    void client.invalidateQueries(aiPlanQueryKey(uid))
  },[client,uid])

  function view(value:string) {
    setCode(value)
    setTab('detail')
  }
  return <Screen key={tab + (code || '')}>
    <Card>
      <AppText style={{fontWeight:'700'}}>{t('sandbox')}</AppText>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
        <Button title={t('catalog')} selected={tab==='catalog'} onPress={()=>setTab('catalog')} />
        <Button title={t('history')} selected={tab==='history'} onPress={()=>setTab('history')} />
      </View>
    </Card>
    {tab==='catalog' && <CatalogView uid={uid} view={view} refresh={refresh} />}
    {tab==='history' && <History uid={uid} view={view}/>}
    {tab==='detail' && code && <Detail key={code} uid={uid} code={code} refresh={refresh}/>}
  </Screen>
}
