import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, Clock, X } from 'lucide-react'
import { paymentsPath, useMembership, useRefreshBilling, useUsage } from './api'
import { dueNotice, type Membership as Subscription } from './logic'
import { HistoryLink, Problem, useCopy, Wait } from './ui'
import './payments.css'

function Usage({ uid }: {uid: number}) {
  const { t } = useTranslation('settings')
  const { number } = useCopy()
  const usage = useUsage(uid)
  if (usage.isError) return <Problem retry={usage.refetch} />
  if (!usage.data) return <Wait />
  const plan = usage.data
  const used = plan.quota_usage?.month_tokens ?? plan.usage.month_tokens
  const limit = plan.limits.monthly_tokens
  return <div className="pay-usage">
    <div className="flex flex-wrap justify-between gap-2 text-sm">
      <span>{t('aiPlans.monthUsage')}</span>
      <strong>{limit == null ? t('aiPlans.usedUnlimited', {used: number(used)})
        : t('aiPlans.usedOfLimit', {used: number(used), limit: number(limit)})}</strong>
    </div>
    {limit != null && <progress aria-label={t('aiPlans.monthUsage')} max={limit} value={Math.min(limit, used)} />}
  </div>
}

function Timing({ data }: {data: Subscription}) {
  const { t, date } = useCopy()
  const current = data.current
  return <div className="pay-muted space-y-1 text-sm">
    <p>{current.ends_at ? t('expires', { date: date(current.ends_at) }) : t('noEnd')}</p>
    {current.state === 'grace' && <p>{t('grace', {date: date(current.grace_until)})}</p>}
    {data.upcoming.map(row => <p key={row.order_code || row.starts_at}>
      {t('next', { plan: row.package_code, date: date(row.starts_at) })}
    </p>)}
    {data.has_more && <HistoryLink />}
  </div>
}

export function Membership({ uid, standalone = false }: { uid: number; standalone?: boolean }) {
  const Heading = standalone ? 'h1' : 'h2'
  const { t } = useCopy()
  const query = useMembership(uid)
  const sub = query.data
  const current = sub?.current
  return <section className="theme-card pay-panel space-y-4" aria-label={t('title')}>
    <header className="pay-heading">
      <Heading className={standalone ? 'font-heading text-2xl font-bold sm:text-3xl' : 'text-xl font-bold'}>{t('title')}</Heading>
      <HistoryLink />
    </header>
    {query.isLoading && <Wait />}
    {query.isError && <Problem retry={query.refetch} />}
    {sub && current && <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-lg">{current.display_name || current.package_code}</strong>
            {current.version && <span className="pay-tag">{t('version', {version:current.version})}</span>}
          </div>
          <Timing data={sub} />
        </div>
        {standalone && <Link to={paymentsPath} className="pay-btn pay-primary">{t('upgrade')} <ArrowRight size={17}/></Link>}
      </div>
      {!standalone && <Usage uid={uid} />}
      {standalone && <p className="pay-muted text-sm">{t('sandbox')}</p>}
    </>}
  </section>
}

export function RenewalNotice({ uid }: {uid: number}) {
  const { pathname } = useLocation()
  const query = useMembership(uid)
  const refresh = useRefreshBilling(uid)
  const { t, date } = useCopy()
  const [hidden, setHidden] = useState('')
  const data = query.data
  const period = data?.current
  const deadline = period?.state === 'grace' ? period.grace_until : period?.ends_at
  useEffect(() => {
    if (!deadline || !data) return
    const delay = Date.parse(deadline) - Date.parse(data.as_of)
    if (delay <= 0 || delay > 86400000) return
    const timer = window.setTimeout(() => void refresh(), delay + 500)
    return () => window.clearTimeout(timer)
  }, [deadline, data, refresh])
  const kind = data && dueNotice(data)
  if (!data || !kind || query.isError || pathname.startsWith('/payments/result/')) return null
  const expires = kind === 'expired' ? data.last_expired?.ends_at : deadline
  const id = [uid, kind, expires].join('/')
  if (hidden === id) return null
  return <aside className="pay-reminder mx-auto mb-5 max-w-4xl" role="status">
    <Clock size={19} aria-hidden="true"/>
    <div className="min-w-0 flex-1">
      <strong>{t('notice.' + kind, { date: date(expires), name: data.current.display_name || data.current.package_code })}</strong>
      <p className="mt-1 text-sm">{t('manualRenew')}</p>
    </div>
    {!pathname.startsWith('/payments') && <Link className="pay-link" to={paymentsPath}>{t('renew')}</Link>}
    <button className="pay-button-icon" aria-label={t('dismiss')} onClick={() => setHidden(id)}><X size={17}/></button>
  </aside>
}
