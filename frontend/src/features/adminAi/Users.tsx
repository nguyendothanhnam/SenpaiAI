import { planLabel } from '../aiPackageLabels'
import { ArrowLeft, BarChart3, Filter, History, LayoutGrid, Search } from 'lucide-react'
import { Badge } from './DashboardCards'
import { AccountSummary, ListTools, AccountActionsCard } from './AccountLifecycle'
import { useState, type FormEvent } from 'react'
import { useQuery } from 'react-query'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { pageSize, read, root, type Account, type AccountUsage, type Operations, type Page, type Plan } from './api'
import { Pager, Panel, State, Table, field, primary, queryOptions } from './ui'
import { UsageProgress, UserProfileHeader } from './UserProfileHeader'
import { AssignPlanForm } from './AssignPlanForm'
import { UserUsageTab } from './UserUsageTab'
import { UserAuditHistoryTab } from './UserAuditHistoryTab'
import './user-detail.css'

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
        <td>{planLabel(t, account.package.code, account.package.name)}<br />{account.version === null ? '—' : t('version', { number: account.version })}</td>
        <td><UsageProgress account={account} /></td><td><Badge tone={account.ai_locked ? 'red' : 'active'}>{t(account.ai_locked ? 'locked' : 'unlocked')}</Badge></td>
      </tr>)}
    </Table>}
    {!query.isError && !!query.data?.items.length && <Pager page={page} next={query.data.has_more} onPage={value => { setSelected([]); setPage(value) }} />}
  </Panel>
}

export function AccountDetail({ userId, operations }: { userId: number; operations: Operations }) {
  const { t } = useTranslation('adminAi')
  const { id } = useParams()
  const [tab, setTab] = useState<DetailTab>('overview')
  const [range, setRange] = useState<{ start: string; end: string }>()
  const [page, setPage] = useState(0)
  const query = useQuery(['admin-ai', userId, 'account', id, range, page], () => read<AccountUsage>(
    `/users/${id}/usage`, { ...range, offset: page * pageSize, limit: pageSize },
  ), { ...queryOptions, keepPreviousData: true })
  const plans = useQuery(['admin-ai', userId, 'package-options'], () => read<Page<Plan>>('/packages', { limit: 100 }), queryOptions)
  const data = query.data
  const timezone = operations.timezone

  return <div className="user-detail">
    <Link to={root + '/users'} className="user-back">
      <ArrowLeft size={16} aria-hidden/>{t('userDetail.back')}
    </Link>
    <State query={query}/>
    {data && <>
      <UserProfileHeader account={data.account} timezone={timezone}/>
      <DetailTabs active={tab} change={setTab}/>
      <div role="tabpanel" tabIndex={0} id="user-panel-overview" aria-labelledby="user-tab-overview" hidden={tab !== 'overview'}>
        <div className="user-overview">
          {data.account.status !== 'deleted' && <div className="min-w-0 space-y-3">
            <State query={plans}/>
            <AssignPlanForm userId={userId} account={data.account} options={plans.data?.items ?? []}
              overrides={data.overrides} timezone={timezone}/>
          </div>}
          <AccountActionsCard account={data.account} userId={userId} timezone={timezone}/>
        </div>
      </div>
      <div role="tabpanel" tabIndex={0} id="user-panel-usage" aria-labelledby="user-tab-usage" hidden={tab !== 'usage'}>
        <UserUsageTab data={data} today={operations.today} timezone={timezone} page={page}
          onPage={setPage} loading={query.isPreviousData} failed={query.isError}
          onApply={next => { setRange(next); setPage(0) }}/>
      </div>
      <div role="tabpanel" tabIndex={0} id="user-panel-history" aria-labelledby="user-tab-history" hidden={tab !== 'history'}>
        <UserAuditHistoryTab target={data.account.id} userId={userId} timezone={timezone}/>
      </div>
    </>}
  </div>
}

const tabs = [
  {key: 'overview', icon: LayoutGrid},
  {key: 'usage', icon: BarChart3},
  {key: 'history', icon: History},
] as const
type DetailTab = typeof tabs[number]['key']

function DetailTabs({active, change}: {active: DetailTab; change: (key: DetailTab) => void}) {
  const { t } = useTranslation('adminAi')
  return <div className="user-tabs" role="tablist" aria-label={t('userDetail.navigation')}>
    {tabs.map(({key, icon: Icon}, index) => <button key={key} type="button" id={'user-tab-' + key} role="tab"
      aria-selected={active === key} aria-controls={'user-panel-' + key} tabIndex={active === key ? 0 : -1}
      onClick={() => change(key)}
      onKeyDown={event => {
        let next = index
        switch (event.key) {
          case 'ArrowRight': next = (index + 1) % tabs.length; break
          case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
          case 'Home': next = 0; break
          case 'End': next = tabs.length - 1; break
          default: return
        }
        event.preventDefault()
        change(tabs[next].key)
        document.getElementById('user-tab-' + tabs[next].key)?.focus()
      }}>
      <Icon size={17} aria-hidden/>{t('userDetail.' + key)}
    </button>)}
  </div>
}
