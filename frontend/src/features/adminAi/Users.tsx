import { Filter, Search } from 'lucide-react'
import { Badge } from './DashboardCards'
import { AccountHistory, AccountSummary, ListTools, LifeActions } from './AccountLifecycle'
import { useState, type FormEvent } from 'react'
import { useQuery } from 'react-query'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { limits, pageSize, read, root, write, type Account, type AccountUsage, type Operations, type Override, type Page, type Plan } from './api'
import { dateRange, localInput, parseLocalTime, positiveInteger, progress } from './logic'
import { Bars, Pager, Panel, State, Table, Timeline, dateTime, field, primary, queryOptions, useAdminWrite } from './ui'

export function UsageProgress({ account }: { account: Account }) {
  const { t, i18n } = useTranslation('adminAi')
  const { quota_month_tokens: used, monthly_limit: limit } = account
  const percentage = progress(used, limit)
  const format = (value: number) => value.toLocaleString(i18n.language)
  return <div className="min-w-28 space-y-1">
    <span>{limit === null ? t('usedUnlimited', { used: format(used) }) : t('usedLimit', { used: format(used), limit: format(limit) })}</span>
    {percentage !== null && <progress aria-label={t('monthProgress')} className="block h-2 w-full accent-[color:var(--primary)]" max={100} value={percentage} />}
  </div>
}

export default function Users({ userId, timezone }: { userId: number; timezone: string }) {
  const { t } = useTranslation('adminAi')
  const [selected, setSelected] = useState<number[]>([])
  const [filters, setFilters] = useState({ q: '', role: '', status: '', ai_locked: '' })
  const [page, setPage] = useState(0)
  const query = useQuery(['admin-ai', userId, 'users', filters, page], () => read<Page<Account>>('/users', {
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
    offset: page * pageSize, limit: pageSize,
  }), queryOptions)
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    setSelected([])
    setFilters({ q: String(values.get('q')), role: String(values.get('role')), status: String(values.get('status')), ai_locked: String(values.get('ai_locked')) })
    setPage(0)
  }
  return <Panel title={t('users')}>
    <form onSubmit={search} className="admin-filter admin-users">
      <label>{t('search')}<span className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" aria-hidden/>
        <input className={field + ' pl-9'} name="q" type="search" maxLength={120} /></span></label>
      <label>{t('role')}<select className={field} name="role"><option value="">{t('all')}</option><option value="user">{t('roles.user')}</option><option value="admin">{t('roles.admin')}</option></select></label>
      <label>{t('accountStatus')}<select className={field} name="status"><option value="">{t('all')}</option>
        <option value="active">{t('stateActive')}</option><option value="locked">{t('stateLocked')}</option>
        <option value="deleted">{t('stateDeleted')}</option></select></label>
      <label>{t('aiStatus')}<select className={field} name="ai_locked"><option value="">{t('all')}</option><option value="false">{t('unlocked')}</option><option value="true">{t('locked')}</option></select></label>
      <button className={primary}><Filter size={15} aria-hidden/>{t('apply')}</button>
    </form>
    <ListTools userId={userId} timezone={timezone} accounts={query.data?.items ?? []} selected={selected} clear={() => setSelected([])} />
    <State query={query} empty={query.data?.items.length === 0}>
      {page > 0 && <button type="button" className="admin-btn mt-2" onClick={() => { setSelected([]); setPage(0) }}>{t('dashboard.firstPage')}</button>}
    </State>
    {!query.isError && !!query.data?.items.length && <Table label={t('users')} columns={[t('pickAccounts'), t('account'), t('role'), t('package'), t('tokensMonth'), t('aiStatus')]}>
      {query.data.items.map(account => <tr key={account.id}>
        <td><input type="checkbox" className="h-5 w-5" aria-label={t('pickUser', { name: account.username })}
          checked={selected.includes(account.id)} disabled={account.status !== 'active' || account.id === userId || (selected.length >= 25 && !selected.includes(account.id))}
          onChange={e => setSelected(e.target.checked ? [...selected, account.id] : selected.filter(id => id !== account.id))} /></td>
        <td><Link to={`${root}/users/${account.id}`} className="font-semibold">{account.username || t('deletedUser', { id: account.id })}</Link><br /><span className="text-[color:var(--text-muted)]">{account.email}</span></td>
        <td>{t(`roles.${account.role}`)}<AccountSummary account={account} /></td>
        <td>{account.package.name}<br />{account.version === null ? '—' : t('version', { number: account.version })}</td>
        <td><UsageProgress account={account} /></td><td><Badge tone={account.ai_locked ? 'red' : 'active'}>{t(account.ai_locked ? 'locked' : 'unlocked')}</Badge></td>
      </tr>)}
    </Table>}
    {!query.isError && !!query.data?.items.length && <Pager page={page} next={query.data.has_more} onPage={value => { setSelected([]); setPage(value) }} />}
  </Panel>
}

export function AccountDetail({ userId, operations }: { userId: number; operations: Operations }) {
  const { t, i18n } = useTranslation('adminAi')
  const { id } = useParams()
  const [range, setRange] = useState<{ start: string; end: string }>()
  const [page, setPage] = useState(0)
  const [invalid, setInvalid] = useState(false)
  const query = useQuery(['admin-ai', userId, 'account', id, range, page], () => read<AccountUsage>(
    `/users/${id}/usage`, { ...range, offset: page * pageSize, limit: pageSize },
  ), queryOptions)
  const plans = useQuery(['admin-ai', userId, 'package-options'], () => read<Page<Plan>>('/packages', { limit: 100 }), queryOptions)
  const data = query.data
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const next = { start: String(values.get('start')), end: String(values.get('end')) }
    const valid = dateRange(next.start, next.end, operations.today)
    setInvalid(!valid)
    if (valid) { setRange(next); setPage(0) }
  }
  return <div className="space-y-5">
    <Link to={`${root}/users`} className="underline">{t('backUsers')}</Link>
    <State query={query} />
    {data && <>
      <Panel title={data.account.username || t('deletedUser', { id: data.account.id })}>
        <AccountSummary account={data.account} timezone={operations.timezone} />
        <p>{data.account.email} · {t(`roles.${data.account.role}`)} · {t(data.account.ai_locked ? 'locked' : 'unlocked')}</p>
        <p>{data.account.package.name}{data.account.version !== null && ` · ${t('version', { number: data.account.version })}`}</p>
        <UsageProgress account={data.account} />
      </Panel>
      <LifeActions key={id} account={data.account} userId={userId} timezone={operations.timezone} />
      <AccountHistory key={'log-' + id} target={data.account.id} userId={userId} timezone={operations.timezone} />
      {data.account.status !== 'deleted' && <AccountActions key={id} userId={userId} account={data.account} options={plans.data?.items ?? []} overrides={data.overrides} timezone={operations.timezone} />}
      <State query={plans} />
      <Panel title={t('usageHistory')}>
        <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={apply}>
          <label>{t('from')}<input className={field} name="start" type="date" defaultValue={data.start} max={operations.today} required /></label>
          <label>{t('to')}<input className={field} name="end" type="date" defaultValue={data.end} max={operations.today} required /></label>
          <button className={primary}>{t('apply')}</button>
        </form>
        {invalid && <p role="alert">{t('invalidRange')}</p>}
        {!data.items.length ? <p>{t('empty')}</p> : <Table label={t('usageHistory')} columns={[t('when'), t('feature'), t('model'), t('tokens'), t('status')]}>
          {data.items.map(row => <tr key={row.id}>
            <td>{dateTime(row.started_at, i18n.language, operations.timezone)}</td>
            <td>{t(`features.${row.feature}`, { defaultValue: row.feature })}</td><td>{row.provider} / {row.model}</td>
            <td>{(row.input_tokens + row.output_tokens).toLocaleString(i18n.language)}</td><td>{t(`outcome.${row.outcome}`)}</td>
          </tr>)}
        </Table>}
        {!query.isError && data.items.length > 0 && <Pager page={page} next={data.has_more} onPage={setPage} />}
        {!query.isError && !data.items.length && page > 0 &&
          <button type="button" className="admin-btn" onClick={() => setPage(0)}>{t('dashboard.firstPage')}</button>}
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Timeline title={t('byDay')} start={data.start} end={data.end} rows={data.by_day} />
        <Bars title={t('byFeature')} data={data.by_feature.map(row => ({ label: t(`features.${row.feature}`, { defaultValue: row.feature }), value: row.total_tokens }))} />
      </div>
    </>}
  </div>
}

type Action = 'assign' | 'override' | 'remove' | 'lock'
function AccountActions({ account, overrides, options, timezone, userId }: {
  account: Account; overrides: Override[]; options: Plan[]; timezone: string; userId: number
}) {
  const { t, i18n } = useTranslation('adminAi')
  const { busy, run, feedback } = useAdminWrite(userId)
  const [action, setAction] = useState<Action>('assign')
  const [invalid, setInvalid] = useState(false)
  const path = `/users/${account.id}`
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const string = (name: string) => String(fields.get(name) ?? '').trim()
    const reason = string('reason')
    const starts = parseLocalTime(string('starts'), timezone)
    const ends = parseLocalTime(string('ends'), timezone)
    const expiry = parseLocalTime(string('expiry'), timezone)
    const pinned = positiveInteger(string('pinned'))
    const amount = positiveInteger(string('value'))
    const kind = string('limit')
    const invalid = !reason || [starts, ends, expiry, pinned, amount].includes(undefined)
      || (starts && ends && starts >= ends) || (action === 'override' && amount === null)
    setInvalid(Boolean(invalid))
    if (invalid) return
    const body = { confirm: true, reason }
    const request = () => {
      if (action === 'assign') return write('post', '/package-assignments', {
        ...body, user_ids: [account.id], package_code: string('package'), pinned_version: pinned, starts_at: starts, ends_at: ends,
      })
      if (action === 'override') return write('put', `${path}/ai-overrides/${kind}`, { ...body, value: amount, expires_at: expiry })
      if (action === 'remove') return write('post', `${path}/ai-overrides/${kind}/remove`, body)
      return write('put', `${path}/ai-lock`, { ...body, locked: !account.ai_locked })
    }
    const warning = action === 'lock' ? (account.ai_locked ? 'confirmUnlock' : 'confirmLock') : `confirmAction.${action}`
    void run(request, t(warning, { user: account.username }))
  }
  return <Panel title={t('accountActions')}>
    {!!overrides.length && <Table label={t('overrides')} columns={[t('limitType'), t('value'), t('expires'), t('reason')]}>
      {overrides.map(row => <tr key={row.kind}><td>{t(`limits.${row.kind}`)}</td><td>{row.value}</td>
        <td>{dateTime(row.expires_at, i18n.language, timezone)}</td><td className="max-w-xs break-words">{row.reason}</td></tr>)}
    </Table>}
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label>{t('action')}<select className={field} value={action} onChange={event => { setAction(event.target.value as Action); setInvalid(false) }}>
          {(['assign','override','remove','lock'] as const).map(value => <option key={value} value={value}>{t(`actions.${value}`)}</option>)}
        </select></label>
        {action === 'assign' && <>
          <label>{t('package')}<select className={field} name="package" required defaultValue="">
            <option value="">{t('selectPackage')}</option>{options.filter(plan => plan.enabled && plan.active_version !== null).map(plan => <option key={plan.code} value={plan.code}>{plan.name}</option>)}
          </select></label>
          <label>{t('pinnedVersion')}<input className={field} name="pinned" type="number" min={1} max={2147483647} /></label>
          <span className="self-end text-sm">{t('appTimezone', { zone: timezone })}</span>
          <label>{t('starts')}<input className={field} name="starts" type="datetime-local" /></label>
          <label>{t('ends')}<input className={field} name="ends" type="datetime-local" /></label>
        </>}
        {(action === 'override' || action === 'remove') && <label>{t('limitType')}<select className={field} name="limit" key={action} required defaultValue="">
          <option value="">{t('selectLimit')}</option>
          {(action === 'remove' ? overrides.map(row => row.kind) : limits).map(kind => <option key={kind} value={kind}>{t(`limits.${kind}`)}</option>)}
        </select></label>}
        {action === 'override' && <><label>{t('value')}<input className={field} name="value" type="number" min={1} max={2147483647} required /></label>
          <label>{t('expires')}<input className={field} name="expiry" type="datetime-local" min={localInput(new Date().toISOString(), timezone)} /></label>
          <span className="text-sm">{t('appTimezone', { zone: timezone })}</span></>}
        <label className="sm:col-span-2">{t('reason')}<textarea className={field} name="reason" required maxLength={500} rows={2} /></label>
      </fieldset>
      {invalid && <p role="alert">{t('invalidForm')}</p>}
      <button disabled={busy} className={primary}>{t('review')}</button>
      {feedback}
    </form>
  </Panel>
}
