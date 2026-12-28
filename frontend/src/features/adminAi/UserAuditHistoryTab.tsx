import { useState } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { ClipboardList } from 'lucide-react'
import { pageSize, read, type Audit, type Page } from './api'
import { AuditLogTable } from './AuditLog'
import { Pager, State, queryOptions } from './ui'
import { EmptyStateCard } from './DashboardCards'

export function UserAuditHistoryTab({ target, userId, timezone }: { userId: number; timezone: string; target: number }) {
  const { t } = useTranslation('adminAi')
  const [page, setPage] = useState(0)
  const query = useQuery(['admin-ai', userId, 'audit', 'user', target, page], () => read<Page<Audit>>('/audit', {
    target_id: target, limit: pageSize, offset: page * pageSize,
  }), queryOptions)
  const [search, setSearch] = useState('')
  const rows = query.data?.items
  return <section className="admin-card audit-log user-audit">
    <div className="user-history-title">
      <h2 className="user-heading"><ClipboardList size={18} aria-hidden/>{t('userDetail.history')}</h2>
      {!!rows?.length && <input type="search" value={search} maxLength={500}
        className="admin-field" aria-label={t('auditLog.search')} placeholder={t('auditLog.placeholder')}
        onChange={event => setSearch(event.target.value)}/>}
    </div>
    <State query={query}/>
    {!query.isError && rows && (rows.length ? <>
      <AuditLogTable rows={rows} timezone={timezone} search={search} clear={() => setSearch('')}/>
      <div className="audit-pager"><Pager page={page} next={query.data?.has_more} onPage={setPage}/></div>
    </> : <EmptyStateCard>
      <p className="text-sm text-[color:var(--text-muted)]">{t('userDetail.emptyHistory')}</p>
      {page > 0 && <button className="admin-btn" type="button" onClick={() => setPage(0)}>{t('dashboard.firstPage')}</button>}
    </EmptyStateCard>)}
  </section>
}
