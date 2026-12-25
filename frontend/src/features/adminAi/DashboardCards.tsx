import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronDown, Inbox, RefreshCw, WifiOff, type LucideIcon } from 'lucide-react'
import type { Audit } from './api'

export function KpiCard({ label, value, icon: Icon, tint }: {
  label: string; value: string; icon: LucideIcon; tint: string
}) {
  return <div className="admin-card flex flex-col gap-2 p-3 sm:p-4">
    <div className="flex items-center gap-2.5 text-[color:var(--text-muted)]">
      <span className={'grid h-8 w-8 shrink-0 place-items-center rounded-[10px] ' + tint}><Icon size={17} aria-hidden /></span>
      <span className="text-[13px] font-medium leading-snug">{label}</span>
    </div>
    <p className="mt-auto text-2xl font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] xl:text-[26px]">{value}</p>
  </div>
}

export function Badge({ tone = 'neutral', children }: {
  tone?: 'neutral' | 'active' | 'orange' | 'red'; children: ReactNode
}) {
  const colors = {
    neutral: 'bg-[color:var(--subtle)] text-[color:var(--text-muted)]',
    active: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
    orange: 'bg-[color:var(--accent)] text-[color:var(--ink)]',
    red: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300',
  }
  return <span className={'inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold [overflow-wrap:anywhere] ' + colors[tone]}>
    {children}
  </span>
}

export function ErrorStateCard({ retry, message }: { retry: () => unknown; message: string }) {
  const { t } = useTranslation('adminAi')
  return <div role="alert" className="admin-card flex flex-col items-center gap-2 px-4 py-7 text-center">
    <WifiOff aria-hidden className="mb-1 text-[color:var(--danger)]" />
    <h3 className="font-semibold">{t('dashboard.fetchError')}</h3>
    <p className="max-w-lg break-words text-[color:var(--text-muted)]">{message}</p>
    <button type="button" className="admin-btn admin-primary mt-2" onClick={() => void retry()}>
      <RefreshCw size={15} aria-hidden />{t('retry')}
    </button>
  </div>
}

export function EmptyStateCard({ children }: { children?: ReactNode }) {
  const { t } = useTranslation('adminAi')
  return <div role="status" className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[color:var(--subtle)] p-5 text-center">
    <Inbox className="mb-1 text-[color:var(--text-muted)]" size={22} aria-hidden />
    <p className="font-medium">{t('empty')}</p>
    {children}
  </div>
}

export function DangerZoneCard({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-3 rounded-xl border border-red-200 bg-red-50/40 p-5 dark:border-red-900 dark:bg-red-950/25">
    <h2 className="flex items-center gap-2 text-base font-bold text-[color:var(--danger)]">
      <AlertTriangle size={19} aria-hidden />{title}
    </h2>
    {children}
  </section>
}

export function LogDiffRow({ row, when, action }: { row: Audit; when: string; action: string }) {
  const { t } = useTranslation('adminAi')
  const [open, setOpen] = useState(false)
  const account = (id: number) => t('accountNumber', { id })
  return <>
    <tr>
      <td><time dateTime={row.created_at}>{when}</time></td>
      <td>{row.actor_id === null ? t('systemActor') : account(row.actor_id)}</td>
      <td><Badge tone="orange">{action}</Badge></td>
      <td>{row.target_id === null ? '—' : account(row.target_id)}</td>
      <td><button type="button" className="flex items-center gap-1.5 text-left text-[color:var(--ink)] hover:underline"
        aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <ChevronDown size={16} aria-hidden className={open ? 'shrink-0 rotate-180' : 'shrink-0'} />
        {t('showChanges')}
      </button></td>
    </tr>
    {open && <tr><td colSpan={5}>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['before', 'after'] as const).map(key => <section key={key} className={'min-w-0 rounded-lg border p-3 ' +
          (key === 'before' ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
            : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200')}>
          <h3 className="mb-2 text-xs font-bold">{t(key)}</h3>
          <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-all text-xs leading-relaxed" tabIndex={0}>
            {JSON.stringify(row[key], null, 2)}
          </pre>
        </section>)}
      </div>
    </td></tr>}
  </>
}
