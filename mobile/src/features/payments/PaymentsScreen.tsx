import { useTheme } from '../../theme/ThemeProvider'
import { planLabel } from '../../../../frontend/src/features/aiPackageLabels'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MoMoCheckout } from './MoMoCheckout'
import { AppState, Linking, Pressable, TextInput, View } from 'react-native'
import { uuid } from 'expo'
import { useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { aiPlanQueryKey } from '../../../../shared-games/ai-plans'
import {
  dateTime, money, resultKind, isSettled, pollTimeout, isWallet, validCode, walletSession, walletPolling,
  policies, languageOf, supportLabels, type OrderDetail, type Seller, type Publication, type Policy,
  comparePlans, isCurrent, matrixFeatures, type Listing, type LimitKey, type FreeReturn,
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
    t, lang,
    amount: (value: number) => money(value, lang),
    date: (value: string | null) => value ? dateTime(value, lang) : t('noEnd'),
    duration: (plan: Term) => plan.term_count && plan.term_unit
      ? t('term.' + plan.term_unit, { count: plan.term_count }) : t('noEnd'),
    tokens: (value: number | null) => value == null ? t('unlimited') : value.toLocaleString(lang),
  }
}

function ReturnControl({quote,refresh}: {quote?: FreeReturn | null; refresh: () => void}) {
  const {t,date} = useCopy()
  const busy = useRef(false)
  const [visible,setVisible] = useState(false)
  const [pending,setPending] = useState(false)
  const [failed,setFailed] = useState(false)
  const [saved,setSaved] = useState(false)
  if (!quote) return <Muted>{t('compare.managed')}</Muted>
  const at = date(quote.effective_at)
  if (quote.confirmed || saved) return <AppText accessibilityLiveRegion="polite">{t('compare.scheduled',{date:at})}</AppText>
  async function accept(key: string) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    try {
      const result = await payments.confirmReturn(key)
      if (!result.confirmed || result.key !== key) throw Error()
      setSaved(true)
    } catch { setFailed(true) }
    finally { busy.current = false; setPending(false); refresh() }
  }
  if (!visible) return <Button title={t('compare.switch')} onPress={()=>setVisible(true)}/>
  return <View style={{gap:10}} accessibilityViewIsModal>
    <AppText accessibilityRole="header" style={{fontWeight:'700'}}>{t('compare.switch')}</AppText>
    <AppText>{t('compare.confirmText',{date:at})}</AppText>
    {failed && <AppText accessibilityRole="alert">{t('compare.retry')}</AppText>}
    <Button variant="primary" title={t('compare.confirm')} disabled={pending} onPress={()=>void accept(quote.key)}/>
    <Button title={t('compare.cancel')} disabled={pending} onPress={()=>setVisible(false)}/>
  </View>
}

function PlanCard({ offer, current, select, view, quote, limits, features, refresh }: {
  offer: Listing; current: boolean; select: (offer: Offer) => void; view: SelectOrder
  quote?: FreeReturn | null; limits: readonly LimitKey[]; features: string[]; refresh: () => void
}) {
  const {t,tokens,amount,duration} = useCopy()
  const {t: settings} = useTranslation('settings')
  const pending = offer.fallback ? null : offer.preview.pending_code
  const name = planLabel(t, offer.package_code, offer.display_name)
  return <Card>
    <Title>{name}</Title>
    {offer.popular && <AppText style={{fontWeight:'700'}}>{t('popular')}</AppText>}
    {offer.trial_price && <AppText style={{fontWeight:'700'}}>{t('trialPrice')}</AppText>}
    {current && <AppText>{t('activePlan')}</AppText>}
    <AppText style={{fontWeight:'700',fontSize:20}}>{amount(offer.price_vnd)}</AppText>
    <Muted>{offer.fallback ? t('compare.ongoing') : duration(offer)}</Muted>
    {limits.map(k => <View key={k} style={{flexDirection:'row',gap:8,flexWrap:'wrap',justifyContent:'space-between'}}>
      <AppText style={{flexShrink:1}}>{t('compare.' + k)}</AppText>
      <AppText style={{fontWeight:'600'}}>{offer[k] === undefined ? t('compare.unknown') : tokens(offer[k] ?? null)}</AppText>
    </View>)}
    <AppText style={{fontWeight:'700'}}>{t('compare.features')}</AppText>
    {matrixFeatures(offer,features).map(({code,value})=><View key={code}
      style={{flexDirection:'row',gap:8,flexWrap:'wrap',justifyContent:'space-between'}}>
      {value ? <AppText style={{flexShrink:1}}>{settings('aiPlans.features.' + code,{defaultValue:t('otherFeature')})}</AppText>
        : <Muted>{settings('aiPlans.features.' + code,{defaultValue:t('otherFeature')})}</Muted>}
      {!value ? <Muted>{t('compare.no')}</Muted> : <AppText>{value.mode === 'standard'
        ? t('compare.yes') : value.family || t('mode.' + value.mode)}</AppText>}
    </View>)}
    {offer.checkout_allowed === false && offer.price_vnd > 0 ?
      <Button title={t('openingSoon')} disabled onPress={()=>undefined}/> : current ? <>
      <Button disabled title={t('compare.using')} onPress={()=>{}} />
      {!offer.fallback && offer.preview.action === 'renew' &&
        <Button title={pending ? t('pendingExists') : t('choose.renew')}
          onPress={()=>pending ? view(pending) : select(offer)} />}
    </> : offer.fallback
      ? <ReturnControl key={quote?.key} quote={quote?.package_code === offer.package_code ? quote : null} refresh={refresh}/>
      : <Button variant="primary" title={pending ? t('pendingExists') : t('choose.' + offer.preview.action)}
          onPress={()=>pending ? view(pending) : select(offer)} />}
  </Card>
}

export function Current({uid,compact=false}: {uid:number; compact?: boolean}) {
  const {t,date,amount,duration} = useCopy()
  const query = useQuery([...billingKey(uid),'subscription'], ({signal}) => payments.membership(signal),
    {retry:1, refetchInterval:60_000})
  const membership = query.data
  return <>
    {query.isError && <ErrorNotice message={t('unavailable')} retry={()=>void query.refetch()} />}
    {membership && <Card>
      <Title>{t('activePlan')}</Title>
      <AppText>{planLabel(t, membership.current.package_code, membership.current.display_name)}</AppText>
      {membership.current.price_vnd != null && <Muted>{amount(membership.current.price_vnd)}
        {membership.current.term_count && membership.current.term_unit ? ' · ' + duration({
          term_count:membership.current.term_count,term_unit:membership.current.term_unit}) : ''}</Muted>}
      <Muted>{membership.current.ends_at ? t('expires',{date:date(membership.current.ends_at)}) : t('noEnd')}</Muted>
      {membership.current.state === 'grace' && <Muted>{t('grace',{date:date(membership.current.grace_until)})}</Muted>}
      {membership.upcoming.map(row => <Muted key={row.order_code || row.starts_at}>
        {t('next',{plan:row.package_code,date:date(row.starts_at)})}
      </Muted>)}
    </Card>}
    <AiPlansPanel userId={uid} compact={compact}/>
  </>
}

function CheckoutButton({ send, price, label, view, refresh, wallet = false }: {
  send: () => Promise<Checkout>; price: number; label: string; view: SelectOrder; refresh: () => void; wallet?: boolean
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
      if (!validCode(order.code) || order.amount !== price) throw Error('invalid_checkout')
      const url = isWallet(order.provider) ? null : browserUrl(order, price, apiConfiguration.url)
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
    {price > 0 && <Muted>{wallet ? t('wallet.onDevice') : mobile('checkoutBrowser')}</Muted>}
    {!!error && <ErrorNotice message={t(error)} />}
    <Button variant="primary" title={busy ? t('creating') : label} disabled={busy} onPress={()=>void start()} />
  </>
}

function Business({seller}: {seller: Seller}) {
  const {t} = useCopy()
  return <>
    <Title>{t('sales.seller')}</Title>
    <AppText>{seller.name || t('sales.missing')}</AppText>
    {!!seller.tax_id && <Muted>{t('sales.taxId')} · {seller.tax_id}</Muted>}
    <Muted>{t('sales.address')} · {seller.address || t('sales.missing')}</Muted>
    <AppText selectable>{t('sales.contact')} · {seller.email || t('sales.missing')}</AppText>
    <Muted>{t(seller.included == null ? 'sales.unknown' : seller.included ? 'sales.included' : 'sales.excluded')}</Muted>
  </>
}

function Policies({data}: {data:Publication}) {
  const {t,lang} = useCopy()
  const [page,setPage] = useState<Policy>()
  return <>
    {data.draft && <AppText>{t('sales.draft')}</AppText>}
    <Muted>{t('sales.revision')} {data.version}</Muted>
    {policies.map(item=><View key={item} style={{gap:8}}>
      <Button title={t('sales.'+item)} selected={item===page}
        onPress={()=>setPage(item===page ? undefined : item)}/>
      {item===page && data.documents[languageOf(lang)][item].map(([header,body])=>
        <View key={header}><Title>{header}</Title><AppText>{body}</AppText></View>)}
      {item===page && item==='privacy' && <Muted>{t('sales.retain')} · {data.days ? data.days.toLocaleString(lang)+' '+t('sales.days') : t('sales.unset')}</Muted>}
    </View>)}
    <Business seller={data.seller}/>
  </>
}

function Help({initial=''}: {initial?:string}) {
  const [code,setCode] = useState(initial)
  const {colors} = useTheme()
  const {t} = useCopy()
  const [confirmed,setConfirmed] = useState(false)
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const [remote,setRemote] = useState('')
  const lock = useRef(false)
  const key = useRef('')
  async function submit() {
    if (lock.current || !confirmed) return
    lock.current = true
    setBusy(true)
    setRemote('')
    setStatus('')
    try {
      key.current ||= uuid.v4()
      const result = await payments.support(code,key.current)
      setStatus(supportLabels[result.status] || 'hold')
      setRemote(result.gateway || '')
      key.current = ''
    } catch {
      setStatus('hold')
    } finally {
      setBusy(false)
      setConfirmed(false)
      lock.current = false
    }
  }
  return <Card>
    <Title>{t('sales.supportQuestion')}</Title>
    <Muted>{t('sales.supportHint')}</Muted>
    <AppText>{t('sales.lookup')}</AppText>
    {initial ? <AppText selectable>{code}</AppText> :
      <TextInput accessibilityLabel={t('sales.lookup')} value={code} editable={!busy}
        style={{color:colors.text,borderColor:colors.border,borderWidth:1,borderRadius:10,padding:12}}
        autoCapitalize="none" autoCorrect={false} maxLength={32} onChangeText={next=>{
          setConfirmed(false)
          setStatus('')
          setRemote('')
          key.current = ''
          setCode(next.trim().toLowerCase())
        }}/>}
    <Button title={t('sales.writeConfirm')} disabled={busy} selected={confirmed}
      onPress={()=>setConfirmed(!confirmed)}/>
    <Button title={t(busy?'sales.wait':'sales.check')} disabled={!confirmed || busy} onPress={()=>void submit()}/>
    {!!status && <AppText>{t('sales.'+status)}</AppText>}
    {!!remote && <Muted>{t('sales.supportResult')} · {t('sales.remote_'+remote,{defaultValue:t('sales.unknownGateway')})}</Muted>}
  </Card>
}

function RecordInfo({row}: {row:OrderDetail}) {
  const {t,date,lang} = useCopy()
  const {receipt, consent} = row
  const [expanded,setExpanded] = useState(false)
  return <>
    {receipt && <>
      <Title>{t('sales.receipt')}</Title>
      {row.sandbox && <AppText>{t('sales.sandbox')}</AppText>}
      {receipt.draft && <AppText>{t('sales.draft')}</AppText>}
      {receipt.legacy && <Muted>{t('sales.legacy')}</Muted>}
      <AppText selectable>{t('sales.number')} · {receipt.number}</AppText>
      <Business seller={receipt.seller}/>
      <AppText>{t('sales.identity')} · {receipt.buyer?.account ?? t('sales.private')} {receipt.buyer?.email}</AppText>
      <AppText>{t('sales.value')} · {receipt.words[languageOf(lang)]}</AppText>
      <Muted>{t('sales.notInvoice')}</Muted>
    </>}
    {consent && <>
      <Muted>{t('sales.accepted')} · {date(consent.at)}</Muted>
      <Button title={t('sales.linkLabel')} selected={expanded} onPress={()=>setExpanded(!expanded)}/>
      {expanded && <Policies data={consent.publication}/>}
    </>}
    {row.support_status && <AppText>{t('sales.'+supportLabels[row.support_status])}</AppText>}
  </>
}

function Contact({uid,view}: {uid:number;view:()=>void}) {
  const {t} = useCopy()
  const [show,setShow] = useState(false)
  const offers = useQuery([...billingKey(uid),'offers'], ({signal})=>payments.offers(signal), {retry:1})
  return <Card>
    <Button title={t('sales.support')} selected={show} onPress={()=>setShow(!show)}/>
    {show && <>
      <Help/>
      <Button title={t('history')} onPress={view}/>
    </>}
    {offers.data?.publication && <Policies data={offers.data.publication}/>}
  </Card>
}

function Confirmation({ offer, close, view, refresh, live, publication, wallet }: {
  publication: Publication
  live: boolean
  wallet: boolean
  offer: Offer; close: () => void; view: SelectOrder; refresh: () => void
}) {
  const {t,date,amount,duration} = useCopy()
  const {lang} = useCopy()
  const [accepted,setAccepted] = useState(false)
  const {preview} = offer
  const {package_code,version} = offer
  const send = useMemo(() => purchaseAttempt(async key => {
    const order = await payments.create({package_code,version},key,{accepted:true,language:languageOf(lang),version:publication.version})
    if (order.sandbox === live) throw Error('environment_changed')
    return order
  }, uuid.v4()),
    [package_code,version,live,lang,publication.version])
  return <Card>
    <Title>{t('confirmTitle')}</Title>
    <AppText>{planLabel(t, offer.package_code, offer.display_name)} · {t('version',{version:offer.version})}</AppText>
    <AppText>{amount(offer.price_vnd)} · {duration(offer)}</AppText>
    <Muted>{t('starts')} · {date(preview.starts_at)}</Muted>
    <Muted>{t('ends')} · {date(preview.ends_at)}</Muted>
    <AppText>{t('effect.'+preview.action)}</AppText>
    <Muted>{t('estimate')}</Muted>
    <AppText>{t('terms')}</AppText>
    {preview.pending_code ? <Button title={t('pendingExists')} onPress={()=>view(preview.pending_code!)} /> : <>
      {live && offer.price_vnd > 0 && <Title>{t('liveConfirm')}</Title>}
      <AppText>{t('agree',{plan:planLabel(t, offer.package_code, offer.display_name),amount:amount(offer.price_vnd)})}</AppText>
      <Policies data={publication}/>
      <Pressable accessibilityRole="checkbox" accessibilityState={{checked:accepted}}
        onPress={()=>setAccepted(!accepted)} style={{flexDirection:'row',gap:10,alignItems:'center',paddingVertical:10}}>
        <AppText>{accepted ? '☑' : '☐'}</AppText>
        <View style={{flex:1}}><AppText>{t('sales.agree')}</AppText></View>
      </Pressable>
      {accepted && <CheckoutButton wallet={wallet} send={send} price={offer.price_vnd} view={view} refresh={refresh}
        label={offer.price_vnd ? t('pay',{amount:amount(offer.price_vnd)}) : t('activate')} />}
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
      <Title>{planLabel(t, row.package_code, row.display_name)}</Title>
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

function CancelPending({row,done}: {row:OrderDetail; done:(value:OrderDetail)=>void}) {
  const {t,amount} = useCopy()
  const {colors} = useTheme()
  const [open,setOpen] = useState(false)
  const [reason,setReason] = useState('')
  const [error,setError] = useState(false)
  const [busy,setBusy] = useState(false)
  const lock = useRef(false)
  async function confirm() {
    if (lock.current || !reason.trim()) return
    lock.current = true
    setBusy(true)
    try { done(await payments.cancel(row.code,reason)) }
    catch { setError(true) }
    finally { setBusy(false); lock.current=false }
  }
  if (!open) return <Button title={t('cancel')} onPress={()=>setOpen(true)}/>
  return <Card>
    <Title>{t('cancelTitle')}</Title>
    <AppText>{t('cancelOrder',{name:planLabel(t,row.package_code,row.display_name),amount:amount(row.amount)})}</AppText>
    <AppText selectable>{row.code}</AppText>
    <AppText>{t('reason')}</AppText>
    <TextInput accessibilityLabel={t('reason')} value={reason} onChangeText={setReason}
      editable={!busy} multiline maxLength={500}
      style={{color:colors.text,borderColor:colors.border,borderWidth:1,borderRadius:12,padding:10,minHeight:74}}/>
    {error && <AppText accessibilityRole="alert">{t('cancelError')}</AppText>}
    <Button disabled={busy} title={t('keep')} onPress={()=>{setOpen(false);setError(false)}}/>
    <Button disabled={busy || !reason.trim()} title={t('cancelConfirm')} onPress={()=>void confirm()}/>
  </Card>
}

function Detail({uid,code,refresh}: {uid:number;code:string;refresh:()=>void}) {
  const {t,date,amount,duration} = useCopy()
  const client = useQueryClient()
  const started = useRef(Date.now())
  const [stopped,setStopped] = useState(false)
  const [round,setRound] = useState(0)
  const query = useQuery([...billingKey(uid),'order',code], ({signal})=>payments.detail(code,signal), {
    cacheTime:0, retry:false, refetchOnMount:'always', refetchOnWindowFocus:false,
    refetchInterval: row => row && isWallet(row.provider) ? walletPolling(row,started.current)
      : pollInterval(row,stopped),
  })
  const row = query.data
  const kind = row && resultKind(row)
  const pending = kind === 'pending'
  const wallet = pending && isWallet(row?.provider)
  const {refetch} = query
  const check = useCallback(() => {
    started.current = Date.now()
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
      {pending && <Muted>{wallet ? t('wallet.autoCheck') : stopped ? t('waitEnded') : t('polling')}</Muted>}
      <AppText>{planLabel(t, row.package_code, row.display_name)} · {t('version',{version:row.version})}</AppText>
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
      {((pending && !walletSession(row)) || kind === 'review') && <Button disabled={query.isFetching} onPress={check}
        title={query.isFetching ? t('checking') : t('checkAgain')}/>}
      {pending && !row.sandbox && <Title>{t('liveConfirm')}</Title>}
      <RecordInfo row={row}/>
      {pending && row.consent === null && <Muted>{t('sales.legacyPending')}</Muted>}
      {pending && row.consent !== null && row.state === 'pending' && !walletSession(row) &&
        row.payment_mode !== 'disabled' && !row.payment_paused && <CheckoutButton wallet={wallet} label={t('resume')} price={row.amount}
        send={()=>payments.resume(code)} view={()=>{}} refresh={check}/>}
    </Card>
    {wallet && <MoMoCheckout order={row} recheck={check} checking={query.isFetching}/>}
    {pending && <CancelPending row={row} done={value=>{
      client.setQueryData([...billingKey(uid),'order',code],value)
      void query.refetch()
    }}/>}
    {row.amount > 0 && <Help key={row.code} initial={row.code}/>}
    {isSettled(row.state) && <Current uid={uid}/>}
  </>
}

function CatalogView({uid,view,refresh}: {uid:number;view:SelectOrder;refresh:()=>void}) {
  const {t,lang} = useCopy()
  const [selected,setSelected] = useState<Offer>()
  const offers = useQuery([...billingKey(uid),'offers'], ({signal})=>payments.offers(signal), {retry:1})
  const membership = useQuery([...billingKey(uid),'subscription'], ({signal})=>payments.membership(signal), {retry:1})
  const eligibility = useQuery([...billingKey(uid),'eligibility',offers.data?.payment_provider],
    ({signal})=>payments.mode(signal), {
      enabled:offers.data?.payment_provider==='momo',retry:false,cacheTime:0,refetchInterval:30000,
    })
  const matrix = offers.data && comparePlans(offers.data)
  const current = membership.data?.current
  if (selected && offers.data?.items.find(row=>row.package_code===selected.package_code)?.checkout_allowed === false)
    return <Button title={t('openingSoon')} onPress={()=>setSelected(undefined)}/>
  if (selected && !offers.data?.publication) return <ErrorNotice message={t('sales.changed')} retry={()=>{setSelected(undefined);void offers.refetch()}}/>
  if (selected?.price_vnd && offers.data?.payment_provider === 'momo' &&
      (!eligibility.data?.can_checkout || eligibility.isError || eligibility.data.payment_mode !== offers.data.payment_mode)) {
    return <Card>
      <AppText>{t(eligibility.isLoading ? 'loading' : 'wallet.closed')}</AppText>
      <Button title={t('change')} onPress={()=>setSelected(undefined)}/>
    </Card>
  }
  if (selected && offers.data?.publication && offers.data.payment_mode !== 'disabled') return <Confirmation
    key={[offers.data.payment_mode,lang,offers.data.publication.version].join('/')} publication={offers.data.publication} wallet={offers.data.payment_provider==='momo'} live={offers.data?.payment_mode === 'live'} offer={selected} close={()=>setSelected(undefined)} view={view} refresh={refresh} />
  return <>
    <Current uid={uid} compact />
    <Title>{t('catalog')}</Title>

    {offers.isLoading && <Muted>{t('loading')}</Muted>}
    {offers.isError && <ErrorNotice message={t('unavailable')} retry={()=>void offers.refetch()}/>}
    {membership.isError && <ErrorNotice message={t('unavailable')} retry={()=>void membership.refetch()}/>}
    {matrix && !matrix.rows.length && <Muted>{t('emptyCatalog')}</Muted>}
    {matrix && current && membership.data && matrix.rows.map(plan => <PlanCard key={plan.package_code}
      offer={plan} current={isCurrent(plan,current)} refresh={refresh}
      quote={membership.data.return_to_free} features={matrix.features} limits={matrix.limits}
      select={p=>{ if (offers.data?.payment_mode !== 'disabled') setSelected(p) }} view={view} />)}
  </>
}

export function PaymentsScreen({uid,initialCode,history}: Props) {
  const {t} = useCopy()
  const environment = useQuery([...billingKey(uid),'subscription'], ({signal})=>payments.membership(signal),
    {retry:1, refetchInterval:60000})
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
      <AppText style={{fontWeight:'700'}}>{t('modeLabel.' + (environment.data?.payment_mode ?? (environment.data?.sandbox ? 'sandbox' : 'loading')))}</AppText>
      {environment.data?.payment_mode==='disabled' && environment.data.configured_mode &&
        <Muted>{t('modeLabel.'+environment.data.configured_mode)}</Muted>}
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
        <Button title={t('catalog')} selected={tab==='catalog'} onPress={()=>setTab('catalog')} />
        <Button title={t('history')} selected={tab==='history'} onPress={()=>setTab('history')} />
      </View>
    </Card>
    {tab==='catalog' && <CatalogView uid={uid} view={view} refresh={refresh} />}
    {tab==='history' && <History uid={uid} view={view}/>}
    {tab==='detail' && code && <Detail key={code} uid={uid} code={code} refresh={refresh}/>}
    <Contact uid={uid} view={()=>setTab('history')}/>
  </Screen>
}
