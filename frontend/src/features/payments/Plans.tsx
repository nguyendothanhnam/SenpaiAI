import { planLabel } from '../aiPackageLabels'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Calendar, Check, ChevronRight, ShieldCheck } from 'lucide-react'
import { Documents } from './SalesInfo'
import { languageOf, type Publication } from './logic'
import { Membership } from './Membership'
import { EmptyStateCard, Heading, Problem, Row, useCopy, Wait } from './ui'
import { comparePlans, isCurrent, type Listing, type FreeReturn, type Catalog as PlanCatalog, type Membership as Subscription, requestKey, type Offer, type Plan } from './logic'
import { isWallet, validCode } from './logic'
import { usePurchaseMode, confirmReturn, goToGateway, orderPath, paymentsPath, startOrder, useMembership, useOffers, useRefreshBilling } from './api'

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
    {plan.benefits && <p className="whitespace-pre-line text-sm">{planLabel(t, plan.package_code, plan.benefits, 'description')}</p>}
    <ul className="space-y-2">
      {plan.features.map(feature => <li className="flex items-start gap-2 text-sm" key={feature.code}>
        <Check size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>{s('aiPlans.features.' + feature.code, { defaultValue:t('otherFeature') })}
          {feature.mode !== 'standard' && <span className="pay-muted block text-xs">{feature.family || t('mode.' + feature.mode)}</span>}
        </span>
      </li>)}
    </ul>
  </div>
}

function FreeAction({ quote, uid }: { quote?: FreeReturn | null; uid: number }) {
  const { t, date } = useCopy()
  const refresh = useRefreshBilling(uid)
  const dialog = useRef<HTMLDialogElement>(null)
  const lock = useRef(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState(false)
  if (!quote) return <span className="pay-muted">{t('compare.managed')}</span>
  const at = date(quote.effective_at)
  if (saved || quote.confirmed) return <span role="status">{t('compare.scheduled', {date:at})}</span>
  async function accept(key: string) {
    if (lock.current) return
    lock.current = true
    setPending(true)
    try {
      const receipt = await confirmReturn(key)
      if (!receipt.confirmed || receipt.key !== key) throw Error()
      setSaved(true)
      void refresh()
    } catch {
      setFailed(true)
      void refresh()
    } finally { lock.current = false; setPending(false) }
  }
  return <>
    <button className="pay-btn" type="button" onClick={() => dialog.current?.showModal()}>{t('compare.switch')}</button>
    <dialog className="pay-return" ref={dialog} aria-labelledby="return-title" onCancel={e => { if (pending) e.preventDefault() }}>
      <h3 id="return-title" className="text-lg font-bold">{t('compare.switch')}</h3>
      <p>{t('compare.confirmText', {date:at})}</p>
      {failed && <p role="alert">{t('compare.retry')}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="pay-btn" disabled={pending} onClick={()=>dialog.current?.close()}>{t('compare.cancel')}</button>
        <button type="button" className="pay-btn pay-primary" disabled={pending}
          onClick={()=>void accept(quote.key)}>{t('compare.confirm')}</button>
      </div>
    </dialog>
  </>
}

export function Comparison({ catalog, membership, uid }: { catalog: PlanCatalog; membership: Subscription; uid: number }) {
  const {t, money, term, number} = useCopy()
  const {t: settings} = useTranslation('settings')
  const {rows, features, limits} = comparePlans(catalog)
  const [small, setSmall] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 819px)').matches)
  useEffect(() => {
    if (!window.matchMedia) return
    const media = window.matchMedia('(max-width: 819px)')
    function resize() { setSmall(media.matches) }
    resize()
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  const values = [
    ...limits.map(key => ({ key, label: t('compare.' + key), cell: (plan: Listing) =>
      plan[key] === undefined ? t('compare.unknown') : number(plan[key] ?? null) })),
    ...features.map(code => ({ key: code, label: settings('aiPlans.features.' + code, {defaultValue:t('otherFeature')}),
      cell: (plan: Listing) => {
        const item = plan.features.find(value => value.code === code)
        if (!item) return <span className="compare-absent">{t('compare.no')}</span>
        return <span className="compare-check"><Check size={16} aria-hidden />
          <span className="sr-only">{t('compare.yes')}</span>
          {item.mode !== 'standard' && (item.family || t('mode.' + item.mode))}</span>
      } })),
  ]
  function selected(plan: Listing) { return isCurrent(plan, membership.current) }
  function identity(plan: Listing) {
    return <div className="compare-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{planLabel(t, plan.package_code, plan.display_name)}</h2>
        {plan.trial_price && <span className="pay-tag">{t('trialPrice')}</span>}
        {plan.popular && <span className="plan-popular">{t('popular')}</span>}
        {selected(plan) && <span className="pay-tag">{t('currentPlan')}</span>}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <strong className="pay-price">{money(plan.price_vnd)}</strong>
        <span className="pay-muted text-sm">{plan.fallback ? t('compare.ongoing') : term(plan)}</span>
      </div>
    </div>
  }
  function action(plan: Listing) {
    if (!plan.fallback && plan.price_vnd && plan.checkout_allowed === false) {
      return <button className="pay-btn w-full" type="button" disabled>{t('openingSoon')}</button>
    }
    if (selected(plan)) return <>
      <button className="pay-btn" disabled>{t('compare.using')}</button>
      {!plan.fallback && plan.preview.action === 'renew' &&
        <Link className="pay-link mt-2 block text-sm" to={plan.preview.pending_code ? orderPath(plan.preview.pending_code) : paymentsPath + '/confirm/' + plan.package_code + '/' + plan.version}>
          {t('choose.renew')}
        </Link>}
    </>
    if (plan.fallback) {
      const quote = membership.return_to_free
      return <FreeAction key={quote?.key} quote={quote?.package_code === plan.package_code ? quote : null} uid={uid} />
    }
    const {pending_code: pending, action: kind} = plan.preview
    const path = pending ? orderPath(pending) : paymentsPath + '/confirm/' + plan.package_code + '/' + plan.version
    return <Link className="pay-btn pay-primary" to={path}>
      {pending ? t('pendingExists') : t('choose.' + kind)} <ChevronRight size={16} aria-hidden/>
    </Link>
  }
  if (small) return <div className="compare-cards">
    {rows.map(plan => <article className="plan-card pay-panel" key={plan.package_code}
      data-current={selected(plan)} data-popular={!!plan.popular}>
      {identity(plan)}
      <dl>{values.map(row => <div key={row.key}><dt>{row.label}</dt><dd>{row.cell(plan)}</dd></div>)}</dl>
      {action(plan)}
    </article>)}
  </div>
  return <div className="plan-card compare-scroll" role="region" aria-label={t('catalog')} tabIndex={0}>
    <table className="compare-table">
      <thead><tr><th scope="col">{t('planName')}</th>
        {rows.map(p => <th scope="col" data-current={selected(p)} data-popular={!!p.popular}
          key={p.package_code}>{identity(p)}</th>)}</tr></thead>
      <tbody>{values.map(row => <tr key={row.key}><th scope="row">{row.label}</th>
        {rows.map(p => <td key={p.package_code} data-current={selected(p)}>{row.cell(p)}</td>)}</tr>)}</tbody>
      <tfoot><tr><th scope="row">{t('actions')}</th>
        {rows.map(p => <td key={p.package_code}>{action(p)}</td>)}</tr></tfoot>
    </table>
  </div>
}

export function Catalog({ uid }: { uid: number }) {
  const query = useOffers(uid)
  const sub = useMembership(uid)
  const rows = query.data?.comparison ?? query.data?.items
  return <>
    <Membership uid={uid} compact />
    {(query.isLoading || sub.isLoading) && <Wait/>}
    {query.isError && <Problem retry={query.refetch} />}
    {sub.isError && <Problem retry={sub.refetch} />}
    {query.isSuccess && sub.isSuccess && <>
      {!rows?.length ? <EmptyStateCard /> :
        <Comparison catalog={query.data} membership={sub.data} uid={uid} />}
    </>}
  </>
}

export function Confirmation({ uid }: {uid: number}) {
  const { plan, version } = useParams()
  const { t, lang } = useCopy()
  const query = useOffers(uid)
  const sub = useMembership(uid)
  const eligibility = usePurchaseMode(uid, query.data?.payment_provider)
  if (query.isError || sub.isError) return <Problem retry={() => Promise.all([query.refetch(),sub.refetch()])}/>
  if (!query.data || !sub.data || !query.isFetchedAfterMount) return <Wait/>
  const offer = query.data.items.find(row => row.package_code === plan && String(row.version) === version)
  if (!offer) return <><Problem message="changed"/><Link className="pay-link" to={paymentsPath}>{t('catalog')}</Link></>
  if (offer.checkout_allowed === false && offer.price_vnd) return <p role="status">{t('openingSoon')}</p>
  if (offer.price_vnd > 0 && !offer.preview.pending_code && query.data.payment_provider === 'momo') {
    if (eligibility.isError) return <Problem retry={() => eligibility.refetch()}/>
    if (!eligibility.data) return <Wait/>
    if (!eligibility.data.can_checkout || eligibility.data.payment_mode !== query.data.payment_mode) {
      return <><p className="pay-note" role="status">{t('wallet.closed')}</p>
        <Link className="pay-link" to={paymentsPath}>{t('catalog')}</Link></>
    }
  }
  const current = sub.data.current
  // Reset consent when the terms change, while keeping the retry key across focus refetches.
  const identity = [uid, query.data.publication?.version, lang, query.data.payment_mode, plan, version, offer.price_vnd, offer.preview.action, current.package_code, current.version].join('/')
  return <ConfirmOffer publication={query.data.publication} environment={query.data.payment_mode} key={identity} offer={offer} uid={uid} currentName={planLabel(t, current.package_code, current.display_name)} />
}

function ConfirmOffer({offer, uid, currentName, publication, environment}: {publication?: Publication; environment?: PlanCatalog['payment_mode']; offer: Offer; uid: number; currentName: string}) {
  const { t, date, term, money, lang } = useCopy()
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
    if (lock.current || !accepted || !publication || preview.pending_code) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      // Reuse a key after an ambiguous timeout, including free instant grants.
      retryKey.current ||= requestKey()
      const order = await startOrder(offer.package_code, offer.version, retryKey.current, {
        accepted:true, language:languageOf(lang), version:publication.version,
      })
      if (!inPage.current) return
      if (!validCode(order.code)) throw Error('invalid_order')
      if (isWallet(order.provider) || order.amount !== offer.price_vnd || order.sandbox !== (environment !== "live")) {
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
        setAccepted(false)
        await refresh()
        const reason = (cause as {response?:{data?:{detail?:string}}}).response?.data?.detail
        setError(reason === 'agreement_changed' ? 'sales.changed' : 'changed')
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
          <h2 className="mt-1 text-xl font-bold">{planLabel(t, offer.package_code, offer.display_name)}</h2></div>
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
        {publication ? <Documents data={publication}/> : <Problem message="sales.changed"/>}
        <label className="flex min-h-11 cursor-pointer items-start gap-3">
          <input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={accepted} disabled={busy}
            onChange={e=>setAccepted(e.target.checked)} />
          <span>{t('sales.agree')} {environment === 'live' && offer.price_vnd > 0 && <strong>{t('liveConfirm')} </strong>}{t('agree', { plan:planLabel(t, offer.package_code, offer.display_name), amount:money(offer.price_vnd) })}</span>
        </label>
        {error && <Problem message={error}/>}
        <button type="button" data-action="checkout" className="pay-btn pay-primary w-full" disabled={busy || !publication || !accepted || environment === "disabled"}
          aria-busy={busy} onClick={() => void pay()}>
          <ShieldCheck size={18}/>{busy ? t('creating') : offer.price_vnd === 0 ? t('activate') : t('pay',{amount:money(offer.price_vnd)})}
        </button>
      </>}
    </article>
  </div>
}
