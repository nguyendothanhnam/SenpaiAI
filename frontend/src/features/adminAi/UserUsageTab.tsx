import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarRange, ListChecks } from 'lucide-react'
import type { AccountUsage } from './api'
import { EmptyStateCard } from './DashboardCards'
import { dateRange, reportPeriod } from './logic'
import { Bars, Pager, Table, Timeline, dateTime, field, primary } from './ui'

type Interval = { start: string; end: string }
type UsageProps = {
  data: AccountUsage
  today: string
  timezone: string
  page: number
  onPage: (page: number) => void
  onApply: (range: Interval) => void
  loading: boolean
  failed: boolean
}

export function UserUsageTab({ data, today, timezone, page, onPage, onApply, loading, failed }: UsageProps) {
  const { t, i18n } = useTranslation('adminAi')
  const [draft, setDraft] = useState<Interval>()
  const [invalid, setInvalid] = useState(false)
  const dates = draft ?? data

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const valid = dateRange(dates.start, dates.end, today)
    setInvalid(!valid)
    if (valid) onApply({ start: dates.start, end: dates.end })
  }

  return <div className="user-usage">
    <section className="admin-card user-filter">
      <form className="admin-range" onSubmit={apply} aria-label={t('dateRange')}>
        <div className="admin-periods">
          <CalendarRange size={17} aria-hidden/>
          {(['week','month','current'] as const).map(period => {
            const range = reportPeriod(period, today)
            return <button key={period} type="button"
              aria-pressed={dates.start === range.start && dates.end === range.end}
              onClick={() => { setDraft(range); setInvalid(false) }}>
              {t('dashboard.' + period)}
            </button>
          })}
        </div>
        {(['start','end'] as const).map(key => <label className="admin-date" key={key}>
          {t(key === 'start' ? 'from' : 'to')}
          <input className={field} name={key} type="date" required value={dates[key]} max={today}
            onChange={event => {
              setDraft({ start: dates.start, end: dates.end, [key]:event.currentTarget.value })
              setInvalid(false)
            }}/>
        </label>)}
        <button className={primary} disabled={loading} type="submit">{t('apply')}</button>
      </form>
      {invalid && <p role="alert">{t('invalidRange')}</p>}
    </section>
    {loading ? <p className="p-5 text-center" role="status">{t('loading')}</p> : !failed && <>
      <div className="user-charts">
        <Timeline key={data.start + data.end} title={t('byDay')} start={data.start} end={data.end} rows={data.by_day}/>
        <Bars title={t('byFeature')} empty={<EmptyStateCard><p>{t('userDetail.noFeatures')}</p></EmptyStateCard>}
          data={data.by_feature.map(row => ({
            label: t(`features.${row.feature}`, { defaultValue: row.feature }), value: row.total_tokens,
          }))}/>
      </div>
      <section className="admin-card user-requests">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="user-heading"><ListChecks size={18} aria-hidden/>{t('usageHistory')}</h2>
          {!!data.items.length && <Pager page={page} next={data.has_more} onPage={onPage}/>}
        </div>
        {!data.items.length ? <EmptyStateCard>
          {page === 0 && <p className="text-sm text-[color:var(--text-muted)]">{t('userDetail.noUsage')}</p>}
          {page > 0 && <button type="button" className="admin-btn mt-2" onClick={() => onPage(0)}>{t('dashboard.firstPage')}</button>}
        </EmptyStateCard> :
        <Table label={t('usageHistory')} columns={[t('when'), t('feature'), t('model'), t('tokens'), t('status')]}>
          {data.items.map(row => <tr key={row.id}>
            <td>{dateTime(row.started_at, i18n.language, timezone)}</td>
            <td>{t(`features.${row.feature}`, { defaultValue: row.feature })}</td><td>{row.provider} / {row.model}</td>
            <td>{(row.input_tokens + row.output_tokens).toLocaleString(i18n.language)}</td><td>{t(`outcome.${row.outcome}`)}</td>
          </tr>)}
        </Table>}
      </section>
    </>}
  </div>
}
