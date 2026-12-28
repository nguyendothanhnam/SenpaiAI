import { useAuditText } from './useAuditText'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronDown, Copy, Inbox, RefreshCw, WifiOff, type LucideIcon } from 'lucide-react'
import type { Audit } from './api'
import { auditChanges, auditExplanation } from './audit'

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


export function LogDiffRow({ row, when, timezone }: { row: Audit; when: string; timezone?: string }) {
  const { t } = useTranslation('adminAi')
  const [open, setOpen] = useState(false)
  const describe = useAuditText()
  const { data, reason, reasonText, person, verb, target } = describe(row, timezone)
  return <li className="min-w-0 space-y-3 py-4 [overflow-wrap:anywhere]">
    <time className="text-xs tabular-nums text-[color:var(--text-muted)]" dateTime={row.created_at}>{when}</time>
    <p>{person(row.actor)} {verb} {target()}.</p>
    {reason && <p className="rounded-lg bg-[color:var(--subtle)] p-3">
      <strong>{t('reason')}</strong> {reasonText}</p>}
    {typeof data.count === 'number' && <p>{t(row.action === 'account_locked' ? 'history.batch' : 'history.rows', { total: data.count })}</p>}
    <DiffTable row={row} timezone={timezone}/>
    <button type="button" className="flex items-center gap-1 text-sm text-[color:var(--text-muted)] hover:underline"
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <ChevronDown size={16} aria-hidden className={open ? 'rotate-180' : ''}/>{t('history.technical')}
    </button>
    {open && <div className="rounded-lg bg-[color:var(--subtle)] p-3 text-xs">
      <p>{t('history.operation')} {String(data.operation_id || row.id)}</p>
      <JsonViewer row={row}/>
    </div>}
  </li>
}

export function DiffTable({row, timezone}: {row: Audit; timezone?: string}) {
  const { t } = useTranslation('adminAi')
  const describe = useAuditText()
  const { label, value } = describe(row, timezone)
  const changes = auditChanges(row)
  const explanation = auditExplanation(row)
  return <div className="audit-diff space-y-3 [overflow-wrap:anywhere]">
    {explanation && <p className="text-sm text-[color:var(--text-muted)]">{t('history.help.' + explanation)}</p>}
    {!changes.length && !explanation && <p>{t('history.help.nochange')}</p>}
    {!!changes.length && <table className="w-full table-fixed text-left text-sm">
      <caption className="pb-2 text-left font-semibold">{t('changes')}</caption>
      <thead><tr>{['field', 'before', 'after'].map(key => <th className="p-2" key={key} scope="col">{t(key)}</th>)}</tr></thead>
      <tbody>{changes.map(({ key, old, next }) => <tr key={key} className="border-t border-[color:var(--border)] align-top">
        <th className="p-2 text-left font-medium" scope="row">{key.split('.').map(label).filter(Boolean).join(' / ')}</th>
        <td className="p-2 text-[color:var(--text-muted)]">{old == null ? <span className="audit-absent">{t('auditLog.absent')}</span>
          : next == null ? value(old, key) : <del>{value(old, key)}</del>}</td>
        <td className="audit-next p-2 font-semibold">{value(next, key)}</td>
      </tr>)}</tbody>
    </table>}
  </div>
}

export function JsonViewer({row}: {row: Audit}) {
  const { t } = useTranslation('adminAi')
  const json = JSON.stringify({
    id: row.id, action: row.action, source: row.source, before: row.before, after: row.after,
  }, null, 2)
  return <div className="audit-json">
    <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
      <span className="text-sm font-medium">{t('history.technical')}</span>
      <CopyButton text={json}/>
    </div>
    <pre tabIndex={0} className="max-h-80 overflow-auto whitespace-pre-wrap break-all font-mono text-xs">{json}</pre>
  </div>
}

export function CopyButton({text, operation=false}: {text:string; operation?:boolean}) {
  const { t } = useTranslation('adminAi')
  const [result, setResult] = useState<'copied' | 'manual' | null>(null)
  const title = t(operation ? 'auditLog.copyCode' : 'auditLog.copy')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch { setResult('manual') }
  }
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" className={operation ? 'admin-icon' : 'admin-btn'} aria-label={title}
      title={title} onClick={() => void copy()}>
      <Copy size={15} aria-hidden/>{!operation && title}
    </button>
    <span role="status" className="text-xs text-[color:var(--ink)]">{result && t('auditLog.'+result)}</span>
  </div>
}
