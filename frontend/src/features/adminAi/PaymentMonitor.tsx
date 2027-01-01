import { PaymentControls } from './PaymentControls'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from 'react-query'
import { read, reconciliationFile } from './api'
import { Pager, Panel, State, Table, button } from './ui'

type Metric = 'rejected' | 'stuck' | 'discrepancies' | 'error_percent' | 'calls'
type Monitor = Record<Metric,number> & {
  payment_mode: string
  configured_mode?: string
  payment_paused?: boolean
  payment_provider: string
  alerts: Metric[]
}
type Entry = {
  order: string
  amount: number | null
  gateway_amount: number | null
  checked: string | null
  result: string | null
  issue: string | null
}
type Report = {items: Entry[]; more: boolean}
const cards: Metric[] = ['rejected','stuck','discrepancies','error_percent','calls']
const issues = new Set(['late_payment','unexpected_payment','amount_or_currency_mismatch','missing_local_payment',
  'missing_gateway_payment','transaction_conflict','gateway_review','refund_uncertain','payment_support'])

export default function PaymentMonitor({uid}: {uid: number}) {
  const {t,i18n} = useTranslation('adminAi')
  const [page,setPage] = useState(0)
  const [error,setError] = useState(false)
  const [onlyIssues,setOnlyIssues] = useState(false)
  const stats = useQuery(['gateway',uid], () => read<Monitor>('/payments/monitor'), {refetchInterval:30000,retry:1})
  const report = useQuery(['reconciliation',uid,page,stats.data?.payment_mode],
    () => read<Report>('/payments/reconciliation',{limit:25,offset:page*25}), {refetchInterval:60000,retry:1})
  const money = new Intl.NumberFormat(i18n.language,{style:'currency',currency:'VND'})
  const date = new Intl.DateTimeFormat(i18n.language,{dateStyle:'short',timeStyle:'short'})
  const data = stats.data
  const rows = report.data?.items.filter(item => !onlyIssues || item.issue) ?? []
  async function download() {
    setError(false)
    try { await reconciliationFile() } catch { setError(true) }
  }
  return <div className="min-w-0 space-y-4">
    <Panel title={t('gateway.title')}>
      <State query={stats} />
      {data && <>
        <p className="font-bold" aria-live="polite">
          {data.payment_provider === 'momo' ? 'MoMo' : data.payment_provider.toUpperCase()} · {t('gateway.'+data.payment_mode)}
        </p>
        {data.configured_mode && data.payment_mode !== data.configured_mode &&
          <p className="text-sm">{t('rollout.configured')} · {t('gateway.'+data.configured_mode)}</p>}
        {data.alerts.length>0 && <p className="font-semibold text-red-700 dark:text-red-300" role="alert">
          {t('gateway.alert')} · {cards.filter(k=>data.alerts.includes(k)).map(k=>t('gateway.'+k)).join(' · ')}
        </p>}
        <dl className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-5">
          {cards.map(key=><div key={key} className="min-w-0 rounded-xl border border-[color:var(--border)] p-2 sm:p-3">
            <dt className="text-sm text-[color:var(--text-muted)]">{t('gateway.'+key)}</dt>
            <dd className="text-xl font-semibold tabular-nums">{data[key].toLocaleString(i18n.language)}
              {key==='error_percent' && '%'}
            </dd>
            {data.alerts.includes(key) && <span className="text-sm font-bold">{t('gateway.alert')}</span>}
          </div>)}
        </dl>
      </>}
    </Panel>
    <PaymentControls uid={uid}/>
    <Panel title={t('gateway.recon')} action={<button className={button} type="button"
      onClick={()=>void download()}>{t('gateway.report')}</button>}>
      {error && <p role="alert">{t('gateway.unavailable')}</p>}
      <label className="flex min-h-10 items-center gap-2">
        <input type="checkbox" checked={onlyIssues} onChange={e=>setOnlyIssues(e.target.checked)}/>
        {t('rollout.issues')}
      </label>
      <State query={report}/>
      {report.data && (rows.length ? <Table label={t('gateway.recon')}
        columns={['order','amount','gateway','issue','check'].map(k=>t('gateway.'+k))}>
        {rows.map(item=><tr key={item.order}>
          <td className="break-all"><code>{item.order}</code></td>
          <td>{item.amount == null ? t('gateway.unknown') : money.format(item.amount)}</td>
          <td>{item.gateway_amount == null ? t('gateway.unknown') : money.format(item.gateway_amount)}</td>
          <td className={item.issue ? 'font-semibold text-red-700 dark:text-red-300' : undefined}>{item.issue ? t('gateway.'+(issues.has(item.issue)?item.issue:'other'))
            : item.result === 'unavailable' ? t('gateway.unavailableGateway')
            : t(item.checked ? 'gateway.normal' : 'gateway.unverified')}</td>
          <td>{item.checked ? date.format(new Date(item.checked)) : t('gateway.unverified')}</td>
        </tr>)}
      </Table> : <p>{t(onlyIssues ? 'rollout.none' : 'gateway.empty')}</p>)}
      <Pager page={page} next={report.data?.more} onPage={setPage}/>
    </Panel>
  </div>
}
