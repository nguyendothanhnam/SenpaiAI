import { planLabel } from '../aiPackageLabels'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, Clock, Layers, X } from 'lucide-react'
import { paymentsPath, useMembership, useRefreshBilling, useUsage } from './api'
import { dueNotice, type Membership as Subscription } from './logic'
import { Problem, useCopy, Wait } from './ui'
import './payments.css'

function Usage({ uid }: {uid: number}) {
  const { t } = useTranslation('settings')
  const { number } = useCopy()
  const usage = useUsage(uid)
  if (usage.isError) return <Problem retry={usage.refetch} />
  if (!usage.data) return <Wait />
  const plan = usage.data
  const periods = [
    ['aiPlans.todayUsage',plan.limits.daily_tokens,plan.published_limits?.daily_tokens,plan.quota_usage?.today_tokens ?? plan.usage.today_tokens],
    ['aiPlans.monthUsage',plan.limits.monthly_tokens,plan.published_limits?.monthly_tokens,plan.quota_usage?.month_tokens ?? plan.usage.month_tokens],
  ] as const
  return <div className="pay-usage space-y-2">
    {periods.map(([label, actual, published, used]) => {
      if (used == null) return null
      const limit = actual ?? published
      return <div key={label}>
        <div className="flex flex-wrap justify-between gap-1 text-sm">
          <span>{t(label)}{actual == null && published != null && ' · ' + t('aiPlans.reference')}</span>
          <strong>{limit == null ? t('aiPlans.usedUnlimited',{used:number(used)})
            : t('aiPlans.usedOfLimit',{used:number(used),limit:number(limit)})}</strong>
        </div>
        {limit != null && <progress aria-label={t(label)} max={limit} value={Math.min(limit,used)} />}
      </div>
    })}
    {plan.legacy_policy && <p className="pay-muted text-xs">{t('aiPlans.legacy')}</p>}
    {plan.enforcement_mode === 'observe' && <p className="pay-muted text-xs">{t('aiPlans.modeObserve')}</p>}
  </div>
}

function Timing({ data, compact }: {data: Subscription; compact: boolean}) {
  const { t, date } = useCopy()
  const current = data.current
  return <div className="pay-muted space-y-1 text-sm">
    <p className={compact ? 'sr-only' : 'pay-inline'}><Clock size={15} aria-hidden/>{current.ends_at ? t('expires', { date: date(current.ends_at) }) : t('noEnd')}</p>
    {current.state === 'grace' && <p>{t('grace', {date: date(current.grace_until)})}</p>}
    {data.upcoming.map(row => <p key={row.order_code || row.starts_at}>
      {t('next', { plan: row.package_code, date: date(row.starts_at) })}
    </p>)}
    {data.has_more && <Link className="pay-btn pay-no-print" to="/payments/history">{t('morePeriods')}</Link>}
  </div>
}

export function Membership({ uid, standalone = false, compact = false }: { uid: number; standalone?: boolean; compact?: boolean }) {
  const { t, money, term } = useCopy()
  const query = useMembership(uid)
  const sub = query.data
  const current = sub?.current
  return <section className={'plan-card pay-panel space-y-3 ' + (standalone ? 'plan-hero' : compact ? 'plan-brief' : '')}
    aria-label={t('currentPlan')}>
    {query.isLoading && <Wait />}
    {query.isError && <Problem retry={query.refetch} />}
    {sub && current && <>
      <div className="plan-current">
        <div className="plan-identity">
          <span className="plan-icon"><Layers aria-hidden size={standalone ? 28 : 20} /></span>
          <div className="min-w-0 space-y-1">
            <p className="pay-muted text-sm font-medium">{t('currentPlan')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={standalone ? 'text-2xl font-bold tracking-tight sm:text-3xl' : 'text-lg font-bold'}>
                {planLabel(t, current.package_code, current.display_name)}
              </h2>
              {current.version && <span className="pay-tag">{t('version', {version:current.version})}</span>}
            </div>
            {current.price_vnd != null && <p className="pay-muted text-sm">
              {money(current.price_vnd)}
              {current.term_count && current.term_unit ? ' · ' + term({
                term_count:current.term_count, term_unit:current.term_unit}) : null}
            </p>}
            <Timing data={sub} compact={compact} />
          </div>
        </div>
        {standalone ? <Link to={paymentsPath} className="pay-btn pay-primary">{t('catalog')} <ArrowRight size={17} aria-hidden/></Link>
          : <Usage uid={uid} />}
      </div>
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
      <strong>{t('notice.' + kind, { date: date(expires), name: planLabel(t, data.current.package_code, data.current.display_name) })}</strong>
      <p className="mt-1 text-sm">{t('manualRenew')}</p>
    </div>
    {!pathname.startsWith('/payments') && <Link className="pay-link" to={paymentsPath}>{t('renew')}</Link>}
    <button className="pay-button-icon" aria-label={t('dismiss')} onClick={() => setHidden(id)}><X size={17}/></button>
  </aside>
}
