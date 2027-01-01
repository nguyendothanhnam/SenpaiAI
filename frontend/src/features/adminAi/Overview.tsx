import { Activity, CalendarDays, AlertCircle, Coins, Timer, Trophy } from 'lucide-react'
import { KpiCard, EmptyStateCard } from './DashboardCards'
import { useState, type FormEvent } from 'react'
import { useQuery } from 'react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { read, root, type Operations, type Overview as Data } from './api'
import { dateRange, reportPeriod } from './logic'
import { Bars, Panel, State, Table, Timeline, field, primary, queryOptions } from './ui'

export default function Overview({ userId, operations }: { userId: number; operations: Operations }) {
  const { t, i18n } = useTranslation('adminAi')
  const [range, setRange] = useState<{ start: string; end: string }>()
  const [draft, setDraft] = useState<{ start: string; end: string }>()
  const [invalid, setInvalid] = useState(false)
  const query = useQuery(['admin-ai', userId, 'overview', range], () => read<Data>('/overview', range), queryOptions)
  const data = query.data
  const dates = draft ?? data
  const number = (value: number) => value.toLocaleString(i18n.language)
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const next = { start: String(fields.get('start')), end: String(fields.get('end')) }
    const valid = dateRange(next.start, next.end, operations.today)
    setInvalid(!valid)
    if (valid) setRange(next)
  }
  return <div className="space-y-4">
    {operations.controls.disabled && <p role="status" className="theme-card p-4">{t('emergencyActive')}</p>}
    {data && <div className="admin-kpis">
      <KpiCard icon={Coins} tint="bg-orange-50 text-orange-600 dark:bg-orange-950 dark:text-orange-300"
        label={t('tokensToday')} value={number(data.today_tokens)} />
      <KpiCard icon={CalendarDays} tint="bg-violet-50 text-violet-600 dark:bg-violet-950 dark:text-violet-300"
        label={t('tokensMonth')} value={number(data.month_tokens)} />
      <KpiCard icon={Activity} tint="bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300"
        label={t('calls')} value={number(data.totals.calls)} />
      <KpiCard icon={AlertCircle} tint="bg-rose-50 text-rose-600 dark:bg-rose-950 dark:text-rose-300"
        label={t('errorRate')} value={data.error_rate === null ? '—' : new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 }).format(data.error_rate)} />
      <KpiCard icon={Timer} tint="bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300"
        label={t('latency')} value={data.median_latency_ms === null ? '—' : t('milliseconds', { amount: number(Math.round(data.median_latency_ms)) })} />
    </div>}
    <section className="admin-card p-3" aria-label={t('dateRange')}>
      {data && dates && <form className="admin-range" onSubmit={apply}>
        <div className="admin-periods">
          {(['week','month','current'] as const).map(key => {
            const interval = reportPeriod(key, operations.today)
            return <button key={key} type="button" aria-pressed={dates.start === interval.start && dates.end === interval.end}
              onClick={() => setDraft(interval)}>{t('dashboard.' + key)}</button>
          })}
        </div>
        {(['start','end'] as const).map(name => <label key={name} className="admin-date">
          {t(name === 'start' ? 'from' : 'to')}
          <input className={field} name={name} type="date" value={dates[name]} max={operations.today}
            onChange={event => setDraft({ start:dates.start, end:dates.end, [name]:event.target.value })} required />
        </label>)}
        <button type="submit" className={primary}>{t('apply')}</button>
      </form>}
      {invalid && <p role="alert">{t('invalidRange')}</p>}
      <State query={query} />
    </section>
    {data && <>
      <div className="admin-report">
        <Timeline title={t('byDay')} start={data.start} end={data.end} rows={data.by_day} />
        <div className="grid min-w-0 grid-rows-2 gap-4">
          <Bars title={t('byFeature')} data={data.by_feature.items.map(row => ({ label: t(`features.${row.feature}`, { defaultValue: row.feature }), value: row.total_tokens }))} />
          <Bars model title={t('byModel')} data={data.by_model.items.map(row => ({ label: `${row.provider} / ${row.model}`, value: row.total_tokens }))} />
        </div>
      </div>
      <Panel title={t('topUsers')} action={<Trophy aria-hidden size={18} className="text-[color:var(--primary)]"/>}>
        {!data.top_users.items.length ? <EmptyStateCard/> :
          <Table label={t('topUsers')} columns={[t('account'), t('tokens'), t('calls')]}>
            {data.top_users.items.map(row => <tr key={row.user_id}>
              <td><Link className="underline" to={`${root}/users/${row.user_id}`}>{t('accountNumber', { id: row.user_id })}</Link></td>
              <td>{number(row.total_tokens)}</td><td>{number(row.calls)}</td>
            </tr>)}
          </Table>}
      </Panel>
    </>}
  </div>
}
