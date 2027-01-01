import './audit-log.css'
import { AuditFilterBar, AuditLogTable } from './AuditLog'
import { Badge, DangerZoneCard } from './DashboardCards'
import { Layers, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { exportAudit, pageSize, read, write, type Audit, type Mode, type Operations, type Page, type Plan } from './api'
import { rememberedFilters } from './audit'
import { Pager, Panel, State, field, primary, queryOptions, useAdminWrite } from './ui'

export function SystemSettings({ userId, operations }: { userId: number; operations: Operations }) {
  const { t } = useTranslation('adminAi')
  const [mode, setMode] = useState<Mode>(operations.quota_mode)
  const [selected, setSelected] = useState(operations.default_package)
  const [packagePage, setPackagePage] = useState(0)
  const plans = useQuery(['admin-ai', userId, 'settings-packages', packagePage],
    () => read<Page<Plan>>('/packages', { limit: pageSize, offset: pageSize * packagePage }), queryOptions)
  const { busy, run, feedback } = useAdminWrite(userId)
  const displayed = plans.data?.items.filter(plan => plan.enabled && plan.active_version !== null) ?? []
  return <div className="grid gap-4 lg:grid-cols-2">
    <Panel title={t('defaultPackage')} action={<Layers aria-hidden size={19} className="text-[color:var(--ink)]"/>}>
      <Badge tone="active">{t('defaultHelp', { code: operations.default_package })}</Badge>
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault()
        void run(() => write('put', `/packages/${selected}/default`, { confirm: true }), t('confirmDefault', { code: selected }))
      }}>
        <label className="admin-label">{t('package')}<select className={field} value={selected}
          disabled={busy} onChange={event => setSelected(event.target.value)}>
          {!displayed.some(plan => plan.code === selected) && <option value={selected}>{selected}</option>}
          {displayed.map(plan => <option key={plan.code} value={plan.code}>{plan.name}</option>)}
        </select></label>
        <button className={primary} disabled={busy || selected === operations.default_package}>{t('review')}</button>
      </form>
      <State query={plans} />
      {!plans.isError && !plans.isLoading && (packagePage > 0 || plans.data?.has_more) &&
        <Pager page={packagePage} next={plans.data?.has_more} onPage={setPackagePage} />}
    </Panel>
    <Panel title={t('enforcement')} action={<SlidersHorizontal size={19} aria-hidden className="text-[color:var(--ink)]"/>}>
      <Badge tone="active">{t('currentMode', { mode: t(`modes.${operations.quota_mode}`) })}</Badge>
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault()
        void run(() => write('put', '/operations/quota-mode', { confirm: true, mode }), t(`modeWarnings.${mode}`))
      }}>
        <label className="admin-label">{t('mode')}<select className={field} value={mode} disabled={busy}
          onChange={event => setMode(event.target.value as Mode)}>
          {(['off','observe','enforce'] as const).map(value => <option value={value} key={value}>{t(`modes.${value}`)}</option>)}
        </select></label>
        <p className="text-sm">{t(`modeWarnings.${mode}`)}</p>
        <button className={primary} disabled={busy || mode === operations.quota_mode}>{t('review')}</button>
      </form>
    </Panel>
    <div className="lg:col-span-2">
  <DangerZoneCard title={t('emergency')}>
        <p>{t(operations.controls.disabled ? 'emergencyActive' : 'emergencyHelp')}</p>
        <button type="button" className="admin-btn admin-danger" disabled={busy} onClick={() => {
          const disabled = !operations.controls.disabled
          void run(() => write('put', '/operations/emergency', { confirm: true, disabled, disabled_features: operations.controls.disabled_features }),
            t(disabled ? 'confirmEmergencyOff' : 'confirmEmergencyOn'))
        }}>{t(operations.controls.disabled ? 'emergencyOn' : 'emergencyOff')}</button>
      </DangerZoneCard>
    </div>
    {feedback && <div className="lg:col-span-2">{feedback}</div>}
  </div>
}

export function AuditHistory({ userId, operations }: { userId: number; operations: Operations }) {
  const { t } = useTranslation('adminAi')
  const [page, setPage] = useState(0)
  const [quick, setQuick] = useState('')
  const [exporting, setExporting] = useState(false)
  const storageKey = 'admin-audit:' + userId
  const [filters, setFilters] = useState(() => rememberedFilters(storageKey))
  const { busy, run, feedback } = useAdminWrite(userId)
  const [catalog, setCatalog] = useState<Record<string, string>>({})
  const query = useQuery(['admin-ai', userId, 'audit', filters, page],
    () => read<Page<Audit> & { actions: string[]; groups: Record<string, string> }>('/audit',
      { ...filters, limit: pageSize, offset: pageSize * page }), { ...queryOptions, onSuccess: data => setCatalog(data.groups) })
  function apply(values: Record<string, string>) {
    setExporting(false)
    setFilters(values)
    setPage(0)
    try { sessionStorage.setItem(storageKey, JSON.stringify(values)) } catch { /* Private browsing */ }
  }
  const groups = query.data?.groups ?? catalog
  const kinds = Array.from(new Set(Object.values(groups)))
  return <section className="admin-card audit-log" aria-label={t('audit')}>
    <AuditFilterBar filters={filters} groups={groups} quick={quick} onSearch={setQuick}
      onApply={apply} onRefresh={() => void query.refetch()} refreshing={query.isFetching}
      canExport={!busy && !!query.data?.items.length} exporting={exporting}
      onExport={() => setExporting(!exporting)}/>
    {exporting && <form className="audit-advanced flex flex-wrap items-end gap-3" onSubmit={event => {
      event.preventDefault()
      const reason = String(new FormData(event.currentTarget).get('exportReason') || '').trim()
      if (!reason) return
      const labels: Record<string, string> = {
        UTC: t('when') + ' (UTC)', Action: t('action'), Type: t('history.kind'),
        Actor: t('actor'), Target: t('target'), Reason: t('reason'),
      }
      for (const kind of kinds) labels[kind] = t('history.groups.' + kind)
      for (const action of Object.keys(groups)) {
        labels[action] = t('auditEvents.' + action, { defaultValue: t('history.unknown') })
      }
      void run(() => exportAudit(filters, reason, labels), t('history.confirm'), () => setExporting(false))
    }}>
      {quick.trim() && <p className="w-full text-sm">{t('auditLog.exportScope')}</p>}
      <label className="admin-label min-w-0 flex-1">{t('history.exportReason')}
        <input name="exportReason" className={field} maxLength={500} required pattern=".*\S.*" />
      </label>
      <button className={primary} disabled={busy || !query.data?.items.length}>{t('confirm')}</button>
    </form>}
    {feedback}
    <State query={query} empty={query.data?.items.length === 0}>
      {page > 0 && <button type="button" className="admin-btn mt-2" onClick={() => setPage(0)}>{t('dashboard.firstPage')}</button>}
    </State>
    {!query.isError && !!query.data?.items.length && <>
      <AuditLogTable rows={query.data.items} timezone={operations.timezone} search={quick} clear={() => setQuick('')}/>
      <div className="audit-pager"><Pager page={page} next={query.data.has_more} onPage={setPage} /></div>
    </>}
  </section>
}
