import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Calendar, Check, ChevronRight, ShieldCheck } from 'lucide-react'
import { Membership } from './Membership'
import { Heading, Problem, Row, useCopy, Wait } from './ui'
import { requestKey, type Offer, type Plan } from './logic'
import { goToGateway, orderPath, paymentsPath, startOrder, useMembership, useOffers, useRefreshBilling } from './api'

function Limits({ plan }: {plan: Plan}) {
  const {t, number} = useCopy()
  return <dl className="pay-limits">
    <Row label={t('monthly')}>{number(plan.monthly_tokens)}</Row>
    <Row label={t('daily')}>{number(plan.daily_tokens)}</Row>
  </dl>
}

function Benefits({ plan }: {plan: Plan}) {
  const {t} = useCopy()
  const {t: s} = useTranslation('settings')
  return <div className="space-y-3">
    {plan.benefits && <p className="whitespace-pre-line text-sm">{plan.benefits}</p>}
    <ul className="space-y-2">
      {plan.features.map(feature => <li className="flex items-start gap-2 text-sm" key={feature.code}>
        <Check size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>{s('aiPlans.features.' + feature.code, { defaultValue:t('otherFeature') })}
          <span className="pay-muted block text-xs">{t('mode.' + feature.mode, {defaultValue:t('mode.standard')})}</span>
        </span>
      </li>)}
    </ul>
  </div>
}

function OfferCard({ offer, current }: {offer: Offer; current: boolean}) {
  const {t, money, term} = useCopy()
  const {pending_code: pending, action} = offer.preview
  const path = pending ? orderPath(pending) :
    paymentsPath + '/confirm/' + offer.package_code + '/' + offer.version
  return <article className="theme-card pay-panel pay-offer" data-current={current}>
    <div className="space-y-2">
      <div className="pay-heading"><h2 className="text-xl font-bold">{offer.display_name}</h2>
        {current && <span className="pay-tag">{t('activePlan')}</span>}</div>
      <div className="flex flex-wrap items-end gap-2">
        <strong className="pay-price">{money(offer.price_vnd)}</strong>
        <span className="pay-muted text-sm">{term(offer)}</span>
      </div>
    </div>
    <Limits plan={offer}/>
    <Link className={'pay-btn ' + (current || pending ? '' : 'pay-primary')} to={path}>
      {pending ? t('pendingExists') : t('choose.' + action)} <ChevronRight size={17}/>
    </Link>
    <Benefits plan={offer} />
  </article>
}

export function Catalog({ uid }: { uid: number }) {
  const query = useOffers(uid)
  const sub = useMembership(uid)
  const { t } = useCopy()
  return <>
    <Heading title={t('catalog')} />
    <Membership uid={uid}/>
    <p className="pay-muted max-w-3xl">{t('tokens')}</p>
    {(query.isLoading || sub.isLoading) && <Wait/>}
    {query.isError && <Problem retry={query.refetch} />}
    {query.isSuccess && sub.isSuccess && <>
      {!query.data.items.length ? <div className="theme-card pay-panel">{t('emptyCatalog')}</div> :
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {query.data.items.map(item => <OfferCard key={item.package_code} offer={item}
            current={item.package_code === sub.data.current.package_code && item.version === sub.data.current.version} />)}
        </div>}
      <p className="pay-muted text-sm">{t('models')}</p>
    </>}
  </>
}

export function Confirmation({ uid }: {uid: number}) {
  const { plan, version } = useParams()
  const { t } = useCopy()
  const query = useOffers(uid)
  const sub = useMembership(uid)
  if (query.isError || sub.isError) return <Problem retry={() => Promise.all([query.refetch(),sub.refetch()])}/>
  if (!query.data || !sub.data || !query.isFetchedAfterMount) return <Wait/>
  const offer = query.data.items.find(row => row.package_code === plan && String(row.version) === version)
  if (!offer) return <><Problem message="changed"/><Link className="pay-link" to={paymentsPath}>{t('catalog')}</Link></>
  const current = sub.data.current
  // Reset consent when the terms change, while keeping the retry key across focus refetches.
  const identity = [uid, plan, version, offer.price_vnd, offer.preview.action, current.package_code, current.version].join('/')
  return <ConfirmOffer key={identity} offer={offer} uid={uid} currentName={current.display_name || current.package_code} />
}

function ConfirmOffer({offer, uid, currentName}: {offer: Offer; uid: number; currentName: string}) {
  const { t, date, term, money } = useCopy()
  const refresh = useRefreshBilling(uid)
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [accepted, setAccepted] = useState(false)
  const lock = useRef(false)
  const inPage = useRef(true)
  const retryKey = useRef('')
  const preview = offer.preview
  useEffect(() => {
    inPage.current = true
    const resume = () => { lock.current = false; setBusy(false); void refresh() }
    window.addEventListener('pageshow', resume)
    return () => { inPage.current = false; window.removeEventListener('pageshow', resume) }
  }, [refresh])

  const pay = async () => {
    if (lock.current || !accepted || preview.pending_code) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      // Reuse a key after an ambiguous timeout, including free instant grants.
      retryKey.current ||= requestKey()
      const order = await startOrder(offer.package_code, offer.version, retryKey.current)
      if (!inPage.current) return
      if (order.amount !== offer.price_vnd || order.sandbox !== true) {
        void refresh()
        navigate(orderPath(order.code), {replace:true})
        return
      }
      void refresh()
      goToGateway(order)
    } catch (cause) {
      if (!inPage.current) return
      const status = (cause as {response?: {status?: number}})?.response?.status
      if (status === 409) {
        await refresh()
        setError('changed')
      } else setError(status === 429 ? 'rate' : 'checkoutError')
      lock.current = false
      setBusy(false)
    }
  }

  return <div className="mx-auto max-w-3xl space-y-4">
    <Heading title={t('confirmTitle')}><Link to={paymentsPath} className="pay-link">{t('change')}</Link></Heading>
    <article className="theme-card pay-panel space-y-5">
      <div className="pay-heading">
        <div><span className="pay-muted">{t('version',{version:offer.version})}</span>
          <h2 className="mt-1 text-xl font-bold">{offer.display_name}</h2></div>
        <strong className="pay-price">{money(offer.price_vnd)}</strong>
      </div>
      <dl>
        <Row label={t('termLabel')}>{term(offer)}</Row>
        <Row label={t('activePlan')}>{currentName}</Row>
        <Row label={t('starts')}>{date(preview.starts_at)}</Row>
        <Row label={t('ends')}>{date(preview.ends_at)}</Row>
      </dl>
      <div className="pay-note space-y-2">
        <div className="pay-inline font-semibold"><Calendar size={17}/>{t('choose.' + preview.action)}</div>
        <p>{t('effect.' + preview.action)}</p>
        <p className="text-sm">{t('estimate')}</p>
      </div>
      <Limits plan={offer} />
      <details><summary className="pay-link">{t('benefits')}</summary><Benefits plan={offer}/></details>
      {preview.pending_code ? <div className="space-y-3">
        <p role="status">{t('pendingHelp')}</p>
        <Link to={orderPath(preview.pending_code)} className="pay-btn pay-primary">{t('pendingExists')}</Link>
      </div> : <>
        <p>{t('terms')}</p>
        <label className="flex min-h-11 cursor-pointer items-start gap-3">
          <input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={accepted} disabled={busy}
            onChange={e=>setAccepted(e.target.checked)} />
          <span>{t('agree', { plan:offer.display_name, amount:money(offer.price_vnd) })}</span>
        </label>
        {error && <Problem message={error}/>}
        <button type="button" data-action="checkout" className="pay-btn pay-primary w-full" disabled={busy || !accepted}
          aria-busy={busy} onClick={() => void pay()}>
          <ShieldCheck size={18}/>{busy ? t('creating') : offer.price_vnd === 0 ? t('activate') : t('pay',{amount:money(offer.price_vnd)})}
        </button>
      </>}
    </article>
  </div>
}
