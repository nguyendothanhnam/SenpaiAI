import { useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { confirmDialog } from '../dialogs/queue'
import { getErrorMessage } from '../../utils/getErrorMessage'
import { barWidths, dailyValues } from './logic'

export const field = 'min-h-11 w-full rounded-lg border border-[color:var(--border)] bg-[color:var(--bg)] px-3 py-2 text-[color:var(--text)]'
export const button = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-[color:var(--border)] px-3 py-2 text-sm font-medium hover:bg-[color:var(--accent)] disabled:opacity-50'
export const primary = button + ' bg-[color:var(--primary)] text-[color:var(--primary-contrast)] hover:bg-[color:var(--primary)] hover:opacity-90'
export const queryOptions = { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 }

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="theme-card min-w-0 space-y-4 p-4 sm:p-6">
    <h2 className="text-lg font-semibold">{title}</h2>
    {children}
  </section>
}

export function Table({ label, columns, children }: { label: string; columns: string[]; children: ReactNode }) {
  return <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto rounded-lg border border-[color:var(--border)]">
    <table aria-label={label} className="w-full min-w-[36rem] text-left text-sm">
      <thead className="bg-[color:var(--accent)]"><tr>{columns.map(value =>
        <th key={value} scope="col" className="px-3 py-3 font-semibold">{value}</th>)}</tr></thead>
      <tbody className="divide-y divide-[color:var(--border)] [&_td]:px-3 [&_td]:py-2 [&_td]:align-top">{children}</tbody>
    </table>
  </div>
}

export function State({ query, empty }: { query: { isLoading: boolean; isError: boolean; error?: unknown; refetch: () => unknown }; empty?: boolean }) {
  const { t } = useTranslation('adminAi')
  if (query.isLoading) return <p role="status">{t('loading')}</p>
  if (query.isError) return <div role="alert" className="space-y-2">
    <p>{getErrorMessage(query.error)}</p>
    <button type="button" className={button} onClick={() => void query.refetch()}>{t('retry')}</button>
  </div>
  return empty ? <p className="text-[color:var(--text-muted)]">{t('empty')}</p> : null
}

export function Pager({ page, next, onPage }: { page: number; next?: boolean; onPage: (value: number) => void }) {
  const { t } = useTranslation('adminAi')
  return <nav aria-label={t('pagination')} className="flex flex-wrap items-center gap-3">
    <button type="button" className={button} disabled={!page} onClick={() => onPage(page - 1)}>{t('previous')}</button>
    <span aria-live="polite">{t('page', { page: page + 1 })}</span>
    <button type="button" className={button} disabled={!next} onClick={() => onPage(page + 1)}>{t('next')}</button>
  </nav>
}

export function Bars({ title, data }: { title: string; data: { label: string; value: number }[] }) {
  const { t, i18n } = useTranslation('adminAi')
  const widths = barWidths(data.map(row => row.value))
  return <Panel title={title}>{!data.length ? <p>{t('empty')}</p> :
    <ul className="space-y-3">{data.map(({ label, value }, index) => <li key={label} className="space-y-1">
      <div className="flex min-w-0 justify-between gap-3 text-sm">
        <span className="break-all">{label}</span><span className="shrink-0 tabular-nums">{value.toLocaleString(i18n.language)}</span>
      </div>
      <svg aria-hidden="true" viewBox="0 0 100 5" preserveAspectRatio="none" className="h-2 w-full">
        <rect width="100" height="5" rx="1" fill="var(--accent)" />
        <rect width={widths[index]} height="5" rx="1" fill="var(--primary)" />
      </svg>
    </li>)}</ul>}
  </Panel>
}

export function Timeline({ title, start, end, rows }: {
  title: string; start: string; end: string; rows: { day?: string; total_tokens: number }[]
}) {
  const { t, i18n } = useTranslation('adminAi')
  const data = dailyValues(start, end, rows)
  const max = Math.max(1, ...data.map(row => row.value))
  const coordinates = data.map((row, index) => [5 + (data.length === 1 ? 155 : index / (data.length - 1) * 310), 95 - row.value / max * 86])
  const date = (value: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value))
  return <Panel title={title}>{!data.length ? <p>{t('empty')}</p> : <>
    <svg role="img" aria-label={title} viewBox="0 0 320 104" className="h-36 w-full sm:h-52" preserveAspectRatio="none">
      {[9, 52, 95].map(y => <line key={y} x1={5} x2={315} y1={y} y2={y} stroke="var(--border)" vectorEffect="non-scaling-stroke" />)}
      <polyline points={coordinates.map(point => point.join(',')).join(' ')} fill="none" stroke="var(--primary)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      {coordinates.length === 1 && <circle cx={coordinates[0][0]} cy={coordinates[0][1]} r={3} fill="var(--primary)" />}
    </svg>
    <div className="flex justify-between gap-2 text-xs text-[color:var(--text-muted)]"><span>{date(start)}</span><span>{date(end)}</span></div>
    <details><summary className="cursor-pointer text-sm">{t('showDailyValues')}</summary>
      <dl className="max-h-60 space-y-1 overflow-y-auto pt-2 text-sm">{data.map(row => <div key={row.day} className="flex justify-between">
        <dt>{date(row.day)}</dt><dd>{row.value.toLocaleString(i18n.language)}</dd>
      </div>)}</dl>
    </details>
  </>}</Panel>
}

export function dateTime(value: string | null, language: string, zone: string) {
  return value ? new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone }).format(new Date(value)) : '—'
}

export function useAdminWrite(userId: number) {
  const { t, i18n } = useTranslation('adminAi')
  const client = useQueryClient()
  const guard = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string }>()
  async function run(action: () => Promise<unknown>, confirmation?: string | (() => Promise<string>), onSuccess?: () => void) {
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setMessage(undefined)
    try {
      const prompt = typeof confirmation === 'function' ? await confirmation() : confirmation
      if (prompt && !await confirmDialog(prompt, {
        title: t('confirmTitle'), confirmLabel: t('confirm'), cancelLabel: t('cancel'), tone: 'warning',
      })) return
      await action()
      await client.invalidateQueries(['admin-ai', userId])
      setMessage({ error: false, text: t('saved') })
      onSuccess?.()
    } catch (error) {
      const problem = error as { response?: { data?: { detail?: unknown } } }
      const code = problem.response?.data?.detail
      const key = typeof code === 'string' ? `failures.${code}` : ''
      setMessage({ error: true, text: key && i18n.exists(key, { ns: 'adminAi' }) ? t(key) : getErrorMessage(error) })
    } finally {
      setBusy(false)
      guard.current = false
    }
  }
  return { busy, run, feedback: message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p> }
}
