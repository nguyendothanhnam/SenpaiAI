import { Badge, DangerZoneCard, LogDiffRow } from './DashboardCards'
import { ListFilter, Layers, SlidersHorizontal } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { pageSize, read, write, type Audit, type Mode, type Operations, type Page, type Plan } from './api'
import { positiveInteger } from './logic'
import { Pager, Panel, State, Table, dateTime, field, primary, queryOptions, useAdminWrite } from './ui'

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
  const { t, i18n } = useTranslation('adminAi')
  const [page, setPage] = useState(0)
  const [filters, setFilters] = useState<{ actor_id?: number; action?: string }>({})
  const query = useQuery(['admin-ai', userId, 'audit', filters, page],
    () => read<Page<Audit> & { actions: string[] }>('/audit', { ...filters, limit: pageSize, offset: pageSize * page }), queryOptions)
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const actor = positiveInteger(String(form.get('actor')))
    setFilters({ actor_id: actor ?? undefined, action: String(form.get('action')) || undefined })
    setPage(0)
  }
  const title = (value: string) => t(`auditEvents.${value}`, { defaultValue: value })
  return <Panel title={t('audit')}>
    <form onSubmit={search} className="admin-filter admin-audit">
      <label>{t('actorId')}<input className={field} name="actor" type="number" min={1} max={2147483647} /></label>
      <label>{t('action')}<select className={field} name="action">
        <option value="">{t('all')}</option>{query.data?.actions.map(value => <option value={value} key={value}>{title(value)}</option>)}
      </select></label>
      <button className={primary}><ListFilter size={16} aria-hidden/>{t('apply')}</button>
    </form>
    <State query={query} empty={query.data?.items.length === 0}>
      {page > 0 && <button type="button" className="admin-btn mt-2" onClick={() => { setPage(0) }}>{t('dashboard.firstPage')}</button>}
    </State>
    {!query.isError && !!query.data?.items.length && <Table label={t('audit')} columns={[t('when'), t('actor'), t('action'), t('target'), t('changes')]}>
      {query.data.items.map(row => <LogDiffRow key={row.id} row={row}
        when={dateTime(row.created_at, i18n.language, operations.timezone)} action={title(row.action)} />)}
    </Table>}
    {!query.isError && !!query.data?.items.length && <Pager page={page} next={query.data.has_more} onPage={setPage} />}
  </Panel>
}
