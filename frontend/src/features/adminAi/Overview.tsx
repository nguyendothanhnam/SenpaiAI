import { useState, type FormEvent } from 'react'
import { useQuery } from 'react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { read, root, type Operations, type Overview as Data } from './api'
import { dateRange } from './logic'
import { Bars, Panel, State, Table, Timeline, field, primary, queryOptions } from './ui'

export default function Overview({ userId, operations }: { userId: number; operations: Operations }) {
  const { t, i18n } = useTranslation('adminAi')
  const [range, setRange] = useState<{ start: string; end: string }>()
  const [invalid, setInvalid] = useState(false)
  const query = useQuery(['admin-ai', userId, 'overview', range], () => read<Data>('/overview', range), queryOptions)
  const data = query.data
  const number = (value: number) => value.toLocaleString(i18n.language)
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const next = { start: String(fields.get('start')), end: String(fields.get('end')) }
    const valid = dateRange(next.start, next.end, operations.today)
    setInvalid(!valid)
    if (valid) setRange(next)
  }
  return <div className="space-y-5">
    {operations.controls.disabled && <p role="status" className="theme-card p-4">{t('emergencyActive')}</p>}
    {data && <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {([
        ['tokensToday', number(data.today_tokens)],
        ['tokensMonth', number(data.month_tokens)],
        ['calls', number(data.totals.calls)],
        ['errorRate', data.error_rate === null ? '—' : new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 }).format(data.error_rate)],
        ['latency', data.median_latency_ms === null ? '—' : t('milliseconds', { amount: number(Math.round(data.median_latency_ms)) })],
      ]).map(([label, value]) => <div key={label} className="theme-card min-w-0 p-4">
        <p className="text-sm text-[color:var(--text-muted)]">{t(label)}</p>
        <p className="break-words text-xl font-semibold tabular-nums">{value}</p>
      </div>)}
    </div>}
    <Panel title={t('dateRange')}>
      {data && <form className="grid items-end gap-3 md:grid-cols-[1fr_1fr_auto]" onSubmit={apply}>
        <label>{t('from')}<input className={field} name="start" type="date" defaultValue={data.start} max={operations.today} required /></label>
        <label>{t('to')}<input className={field} name="end" type="date" defaultValue={data.end} max={operations.today} required /></label>
        <button className={primary}>{t('apply')}</button>
      </form>}
      {invalid && <p role="alert">{t('invalidRange')}</p>}
      <State query={query} />
    </Panel>
    {data && <>
      <div className="grid gap-5 lg:grid-cols-2">
        <Timeline title={t('byDay')} start={data.start} end={data.end} rows={data.by_day} />
        <div className="min-w-0 space-y-5">
          <Bars title={t('byFeature')} data={data.by_feature.items.map(row => ({ label: t(`features.${row.feature}`, { defaultValue: row.feature }), value: row.total_tokens }))} />
          <Bars title={t('byModel')} data={data.by_model.items.map(row => ({ label: `${row.provider} / ${row.model}`, value: row.total_tokens }))} />
        </div>
      </div>
      <Panel title={t('topUsers')}>
        {!data.top_users.items.length ? <p>{t('empty')}</p> :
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
