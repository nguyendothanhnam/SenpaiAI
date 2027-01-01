import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { paymentsPath, useMembership } from './api'
import { ArrowLeft, ArrowRight, Box, Columns, LayoutDashboard, Receipt, AlertTriangle, RotateCw, ShieldCheck } from 'lucide-react'
import { dateTime, money, resultKind, type Order, type Term } from './logic'

export function useCopy() {
  const { t, i18n } = useTranslation('payments')
  const lang = i18n.language || 'vi'
  return {
    t, lang,
    money: (amount: number) => money(amount, lang),
    number: (tokens: number | null) => tokens == null ? t('unlimited') : tokens.toLocaleString(lang),
    date: (at?: string | null) => at ? dateTime(at, lang) : t('noEnd'),
    term: (term: Term) => term.term_count && term.term_unit
      ? t('term.' + term.term_unit, { count: term.term_count }) : t('noEnd'),
  }
}

export function Sandbox({mode}: {mode?: string}) {
  const { t } = useCopy()
  return <div className="pay-sandbox"><ShieldCheck size={18} aria-hidden="true" />{t('modeLabel.' + (mode ?? 'loading'))}</div>
}

export function PlanHeaderTabs({ active, uid }: { uid: number; active: 'overview' | 'catalog' | 'history' }) {
  const { t } = useCopy()
  const {data} = useMembership(uid)
  const tabs = [
    { key: 'overview', to: '/ai-plan', icon: LayoutDashboard },
    { key: 'catalog', to: paymentsPath, icon: Columns },
    { key: 'history', to: '/payments/history', icon: Receipt },
  ] as const
  return <header className="plan-header pay-no-print rounded-2xl border border-slate-100 p-4 dark:border-slate-700">
    <div className="pay-heading">
      <h1 className="font-heading text-2xl font-bold tracking-tight">{t('title')}</h1>
      <Sandbox mode={data?.payment_mode ?? (data?.sandbox ? 'sandbox' : 'loading')} />
      {data?.payment_mode === 'disabled' && data.configured_mode && <Sandbox mode={data.configured_mode}/>}
    </div>
    <nav aria-label={t('title')} className="pay-tabs">
      {tabs.map(({ key, to, icon: Icon }) => <Link key={key} to={to}
        aria-current={key === active ? 'page' : undefined}>
        <Icon size={17} aria-hidden />{t(key)}
      </Link>)}
    </nav>
  </header>
}

export function EmptyStateCard({ history = false }: { history?: boolean }) {
  const { t } = useCopy()
  const Icon = history ? Receipt : Box
  const Arrow = history ? ArrowRight : ArrowLeft
  return <section className="plan-card plan-empty">
    <span className="plan-icon"><Icon size={29} aria-hidden /></span>
    <h2 className="text-xl font-bold">{t(history ? 'empty' : 'emptyCatalog')}</h2>
    <p className="pay-muted max-w-md text-sm leading-relaxed">{t(history ? 'emptyHistoryHelp' : 'emptyCatalogHelp')}</p>
    <Link className="pay-btn pay-primary mt-3" to={history ? paymentsPath : '/ai-plan'}>
      {!history && <Arrow size={16} aria-hidden />}
      {t(history ? 'seePlans' : 'backToOverview')}
      {history && <Arrow size={16} aria-hidden />}
    </Link>
  </section>
}

export function Wait() {
  const { t } = useCopy()
  return <p role="status" className="pay-inline p-4"><RotateCw className="animate-spin motion-reduce:animate-none" size={16} />{t('loading')}</p>
}

export function Problem({ retry, message = 'unavailable' }: {retry?: () => unknown; message?: string}) {
  const { t } = useCopy()
  return <div role="alert" className="pay-inline pay-note">
    <AlertTriangle aria-hidden="true" size={18} /><span>{t(message)}</span>
    {retry && <button className="pay-link" type="button" onClick={() => void retry()}>{t('retry')}</button>}
  </div>
}

export function Heading({ title, children }: {title: string; children?: ReactNode}) {
  return <header className="pay-heading"><h1 className="font-heading text-2xl font-bold sm:text-3xl">{title}</h1>{children}</header>
}

export function Row({ label, children }: {label: string; children: ReactNode}) {
  return <div className="pay-row"><dt>{label}</dt><dd>{children}</dd></div>
}

export function Status({ order }: { order: Order }) {
  const { t } = useCopy()
  const kind = resultKind(order)
  return <span className="pay-state" data-state={kind}>{t('states.' + kind)}</span>
}

export function HistoryLink() {
  const { t } = useCopy()
  return <Link className="pay-btn pay-no-print" to="/payments/history">{t('history')}</Link>
}
