import { Loader2, LineChart, List } from 'lucide-react'
import { EmptyStateCard, ErrorStateCard } from './DashboardCards'
import { useId, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { confirmDialog } from '../dialogs/queue'
import { getErrorMessage } from '../../utils/getErrorMessage'
import { barWidths, dailyValues } from './logic'

export const field = 'admin-field'
export const button = 'admin-btn'
export const primary = 'admin-btn admin-primary'
export const queryOptions = { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 }

export function Panel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="admin-card space-y-4 p-4 lg:p-[18px]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-bold tracking-tight">{title}</h2>
      {action}
    </div>
    {children}
  </section>
}

export function Table({ label, columns, children }: { label: string; columns: string[]; children: ReactNode }) {
  return <div role="region" aria-label={label} tabIndex={0} className="max-w-full overflow-x-auto rounded-xl border border-[color:var(--border)]">
    <table aria-label={label} className="admin-table min-w-[36rem]">
      <thead><tr>{columns.map(value => <th key={value} scope="col">{value}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>
}

type QueryState = { isLoading: boolean; isError: boolean; error?: unknown; refetch: () => unknown }

export function State({ query, empty, children }: { query: QueryState; empty?: boolean; children?: ReactNode }) {
  const { t } = useTranslation('adminAi')
  if (query.isLoading) return <p className="flex items-center justify-center gap-2 p-5" role="status">
    <Loader2 className="motion-safe:animate-spin" aria-hidden size={17}/>{t('loading')}
  </p>
  if (query.isError) return <ErrorStateCard message={getErrorMessage(query.error)} retry={query.refetch} />
  return empty ? <EmptyStateCard>
    <p className="text-sm text-[color:var(--text-muted)]">{t('dashboard.emptyHelp')}</p>
    {children}
  </EmptyStateCard> : null
}

export function Pager({ page, next, onPage }: { page: number; next?: boolean; onPage: (value: number) => void }) {
  const { t } = useTranslation('adminAi')
  if (next === undefined || (!page && !next)) return null
  return <nav aria-label={t('pagination')} className="flex flex-wrap items-center gap-3">
    <button type="button" className={button} disabled={!page} onClick={() => onPage(page - 1)}>{t('previous')}</button>
    <span aria-live="polite">{t('page', { page: page + 1 })}</span>
    <button type="button" className={button} disabled={!next} onClick={() => onPage(page + 1)}>{t('next')}</button>
  </nav>
}

export function Bars({ title, data, model = false, empty }: {
  title: string; data: { label: string; value: number }[]; model?: boolean; empty?: ReactNode
}) {
  const { t, i18n } = useTranslation('adminAi')
  const widths = barWidths(data.map(row => row.value))
  return <Panel title={title}>{!data.length ? empty ?? (<p className="text-sm text-[color:var(--text-muted)]">{t('empty')}</p>) :
    <ul className="max-h-36 space-y-3 overflow-y-auto pr-1">{data.map(({ label, value }, index) => <li key={label} className="space-y-1.5">
      <div className="flex min-w-0 justify-between gap-3 text-[13px]">
        <span className="truncate" title={label}>{label}</span>
        <strong className="shrink-0 tabular-nums">{value.toLocaleString(i18n.language)}</strong>
      </div>
      <div className="h-1.5 rounded-full bg-[color:var(--subtle)]">
        <div className={'h-full rounded-full ' + (model ? 'bg-violet-500' : 'bg-[color:var(--primary)]')}
          style={{width: widths[index] + '%'}} />
      </div>
    </li>)}</ul>}
  </Panel>
}

export function Timeline({ title, start, end, rows }: {
  title: string; start: string; end: string; rows: { day?: string; total_tokens: number }[]
}) {
  const { t, i18n } = useTranslation('adminAi')
  const data = dailyValues(start, end, rows)
  const [list, setList] = useState(false)
  const [point, setPoint] = useState<number>()
  const id = useId()
  const max = Math.max(1, ...data.map(row => row.value))
  const top = max < 4 ? 4 : Math.ceil(max / 4) * 4
  const chart = data.map((row, index) => ({
    ...row, x: data.length === 1 ? 50 : index / (data.length - 1) * 100, y: 100 - row.value / top * 100,
  }))
  const path = chart.map(({ x, y }) => x + ',' + y).join(' ')
  const date = new Intl.DateTimeFormat(i18n.language, { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
  const full = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' })
  const compact = new Intl.NumberFormat(i18n.language, { notation: 'compact', maximumFractionDigits: 1 })
  const hovered = point === undefined ? undefined : chart[point]
  const ticks = new Set(Array.from({length: Math.min(5, chart.length)}, (_, i) =>
    Math.round(i * (chart.length - 1) / Math.max(1, Math.min(5, chart.length) - 1))))
  const toggle = <button type="button" className="inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-[color:var(--ink)]"
    aria-pressed={list} onClick={() => setList(value => !value)}>
    {list ? <LineChart size={15}/> : <List size={15}/>}{t(list ? 'dashboard.chart' : 'showDailyValues')}
  </button>
  return <Panel title={title} action={toggle}>
    {!chart.length ? <p>{t('empty')}</p> : list ?
      <dl className="max-h-72 divide-y divide-[color:var(--border)] overflow-y-auto pr-2">
        {chart.map(row => <div key={row.day} className="flex justify-between py-2">
          <dt>{full.format(new Date(row.day))}</dt><dd className="font-semibold tabular-nums">{row.value.toLocaleString(i18n.language)}</dd>
        </div>)}
      </dl> :
      <div className="admin-timeline relative mb-2 ml-10 mr-4 h-52 pb-7 pt-4 text-xs text-[color:var(--text-muted)] sm:h-64">
        <div className="relative h-full" onPointerLeave={() => setPoint(undefined)}>
          {[0,1,2,3,4].map(step => <div key={step} className="absolute w-full border-t border-dashed border-[color:var(--border)]" style={{bottom: step * 25 + '%'}}>
            <span className="absolute right-full mr-2 -translate-y-1/2">{compact.format(step * top / 4)}</span>
          </div>)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={title}>
            <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="var(--primary)" stopOpacity=".22" />
              <stop offset="1" stopColor="var(--primary)" stopOpacity=".015" />
            </linearGradient></defs>
            <polygon points={'0,100 ' + path + ' 100,100'} fill={'url(#' + id + ')'} />
            <polyline points={path} fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {chart.map(({ day, value, x, y }, index) => <div key={day}>
            {(chart.length <= 31 || index === point) && <span className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[color:var(--primary)] bg-[color:var(--card)]"
              style={{left:x+'%',top:y+'%'}} />}
            {ticks.has(index) && <span className="absolute top-full mt-3 -translate-x-1/2 whitespace-nowrap"
              style={{left:x+'%'}}>{date.format(new Date(day))}</span>}
            <button type="button" tabIndex={chart.length <= 31 || ticks.has(index) ? 0 : -1}
              className="absolute inset-y-0 -translate-x-1/2 hover:bg-orange-500/5"
              aria-label={full.format(new Date(day)) + ' · ' + value.toLocaleString(i18n.language)}
              style={{left:x+'%', width:Math.min(15,100 / Math.max(1,chart.length-1))+'%'}}
              onFocus={() => setPoint(index)} onBlur={() => setPoint(undefined)}
              onPointerEnter={() => setPoint(index)} onClick={() => setPoint(index)} />
          </div>)}
          {hovered && <div role="tooltip" className="pointer-events-none absolute z-10 w-max rounded-lg bg-slate-900 px-3 py-2 text-white shadow-md"
            style={{left:'clamp(58px,'+hovered.x+'%,100% - 58px)',top:hovered.y+'%',transform:'translate(-50%,'+(hovered.y<32?'12px':'calc(-100% - 12px)')+')'}}>
            <p>{full.format(new Date(hovered.day))}</p>
            <strong>{hovered.value.toLocaleString(i18n.language)} {t('tokens')}</strong>
          </div>}
        </div>
      </div>}
  </Panel>
}

export function dateTime(value: string | null, language: string, zone: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return '\u2014'
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone }).format(new Date(value))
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
