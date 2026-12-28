import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronRight, Download, Filter, RefreshCw, Search, X } from 'lucide-react'
import type { Audit } from './api'
import { auditTone, matchesAudit } from './audit'
import { CopyButton, DiffTable, JsonViewer } from './DashboardCards'
import { useAuditText } from './useAuditText'
import { dateTime, field, primary } from './ui'

type Filters = Record<string, string>
type FilterProps = {
  filters: Filters
  groups: Record<string, string>
  quick: string
  onSearch: (term: string) => void
  onApply: (next: Filters) => void
  onRefresh: () => void
  onExport: () => void
  refreshing: boolean
  canExport: boolean
  exporting: boolean
}

export function AuditFilterBar({
  filters, groups, quick, onSearch, onApply, onRefresh, onExport, refreshing, canExport, exporting,
}: FilterProps) {
  const { t } = useTranslation('adminAi')
  const [expanded, setExpanded] = useState(false)
  const formId = useId()
  const kinds = Array.from(new Set(Object.values(groups)))
  const roleAction = 'account_role_changed'
  const chips = [
    { key: 'all', active: !filters.kind && !filters.action },
    { key: 'package', active: filters.kind === 'package' && !filters.action },
    { key: 'user', active: filters.kind === 'user' && !filters.action },
    { key: 'permissions', active: filters.action === roleAction },
  ]
  function choose(key: string) {
    const next = { ...filters }
    delete next.kind
    delete next.action
    if (key === 'permissions') next.action = roleAction
    else if (key !== 'all') next.kind = key
    onApply(next)
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next: Filters = {}
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (String(value).trim()) next[name] = String(value).trim()
    }
    onApply(next)
    setExpanded(false)
  }
  function reset() {
    onSearch('')
    onApply({})
  }
  const applied = Object.keys(filters)
  const hasExtra = applied.some(key => key !== 'kind' && key !== 'action') || !chips.some(chip => chip.active)
  return <>
    <div className="audit-tools">
      <label className="audit-search">
        <Search size={17} aria-hidden/>
        <input className={field} type="search" value={quick} maxLength={500} autoComplete="off"
          aria-label={t('auditLog.search')} title={t('auditLog.search')} placeholder={t('auditLog.placeholder')}
          onChange={event => onSearch(event.target.value)}/>
      </label>
      <div className="audit-chips" role="group" aria-label={t('auditLog.groups')}>
        {chips.map(({ key, active }) => <button type="button" key={key} aria-pressed={active}
          onClick={() => choose(key)}>{key === 'all' ? t('all') : key === 'permissions'
            ? t('auditLog.permissions') : t('history.groups.' + key)}</button>)}
      </div>
      <div className="audit-actions">
        <button type="button" className="admin-btn" aria-expanded={expanded} aria-controls={formId}
          onClick={() => setExpanded(!expanded)} title={t('auditLog.filters')}>
          <Filter size={16} aria-hidden/><span>{t('auditLog.filters')}</span>
          {!!applied.length && <b>{applied.length}</b>}
        </button>
        <button type="button" className="admin-btn" onClick={onRefresh} aria-label={t('auditLog.refresh')}
          title={t('auditLog.refresh')} disabled={refreshing}>
          <RefreshCw size={16} aria-hidden className={refreshing ? 'motion-safe:animate-spin' : ''}/>
        </button>
        <button type="button" className="admin-btn" onClick={onExport} aria-expanded={exporting}
          disabled={!canExport} title={t('history.export')} aria-label={t('history.export')}>
          <Download size={16} aria-hidden/><span>{t('history.export')}</span>
        </button>
      </div>
    </div>
    {(quick.trim() || hasExtra) && <div className="audit-applied">
      {quick.trim() && <span>{t('auditLog.scope')}</span>}
      {applied.map(key => {
        const value = filters[key]
        const label = key === 'kind' ? t('history.groups.'+value) :
          key === 'action' ? t('auditEvents.'+value, {defaultValue:t('history.unknown')}) :
          t('history.'+key) + ' · ' + value
        return <span key={key} title={label}>{label}</span>
      })}
      <button className="audit-reset" type="button" onClick={reset}>{t('history.reset')}</button>
    </div>}
    <form hidden={!expanded} key={JSON.stringify(filters) + String(expanded)} id={formId}
      className="admin-filter audit-advanced sm:grid-cols-2 xl:grid-cols-3" onSubmit={submit}>
      <label>{t('history.actor')}<input name="actor" className={field} maxLength={150} defaultValue={filters.actor}/></label>
      <label>{t('action')}<select name="action" className={field} defaultValue={filters.action}>
        <option value="">{t('all')}</option>
        {kinds.map(kind=><optgroup key={kind} label={t('history.groups.' + kind)}>
          {Object.keys(groups).filter(key=>groups[key] === kind).map(key=>
            <option value={key} key={key}>{t('auditEvents.' + key, {defaultValue: t('history.unknown')})}</option>)}
        </optgroup>)}
      </select></label>
      <label>{t('history.kind')}<select name="kind" className={field} defaultValue={filters.kind}>
        <option value="">{t('all')}</option>
        {kinds.map(kind=><option key={kind} value={kind}>{t('history.groups.'+kind)}</option>)}
      </select></label>
      {(['start','end','reason'] as const).map(name=>
        <label key={name}>{t('history.'+name)}
          <input className={field} maxLength={500} name={name} defaultValue={filters[name]}
            type={name === 'reason' ? 'search' : 'date'}/>
        </label>)}
      <div className="col-span-full flex flex-wrap justify-end gap-2">
        <button type="button" className="admin-btn" onClick={reset}>{t('history.reset')}</button>
        <button className={primary}><Check size={16} aria-hidden/>{t('apply')}</button>
      </div>
    </form>
  </>
}

export function AuditActionBadge({row}: {row: Audit}) {
  const { t } = useTranslation('adminAi')
  const name = row.kind === 'shop' && typeof row.after?.operation === 'string'
    ? t('catalog.' + row.after.operation, {defaultValue:t('auditEvents.' + row.action)})
    : row.action === 'account_ai_lock_changed'
      ? t(row.after?.ai_locked ? 'auditEvents.account_locked' : 'auditEvents.account_unlocked')
      : t('auditEvents.' + row.action, {defaultValue:t('history.unknown')})
  return <span className="audit-badge" data-tone={auditTone(row)} title={name}>
    <span>{name}</span>
  </span>
}

export function AuditLogTable({rows, timezone, search, clear}: {
  rows: Audit[]; timezone: string; search: string; clear: () => void
}) {
  const { t, i18n } = useTranslation('adminAi')
  const describe = useAuditText()
  const [selected, setSelected] = useState<Audit>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  function show(row: Audit, source: HTMLTableRowElement) {
    trigger.current = source.querySelector('button')
    setSelected(row)
  }
  function dismiss() {
    setSelected(undefined)
    requestAnimationFrame(() => trigger.current?.focus({preventScroll:true}))
  }
  const day = new Intl.DateTimeFormat(i18n.language, {timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit'})
  const hour = new Intl.DateTimeFormat(i18n.language, {timeZone: timezone, hourCycle:'h23', hour:'2-digit', minute:'2-digit'})
  const events = rows.map(row => {
    const summary = describe(row, timezone)
    const actor = summary.personName(row.actor)
    const target = summary.targetName()
    const reason = summary.reason ? summary.reasonText : ''
    const instant = new Date(row.created_at)
    const valid = Number.isFinite(instant.valueOf())
    const date = valid ? day.format(instant) : '—'
    const clock = valid ? hour.format(instant) : '—'
    const when = clock + ' · ' + date
    const action = t('auditEvents.' + row.action, {defaultValue:t('history.unknown')})
    return {row, actor, target, reason, when, clock, date, action, verb:summary.verb}
  }).filter(({row, actor, target, reason, action, verb}) => matchesAudit(row, search, [actor, target, reason, action, verb]))

  if (!events.length) return <div className="audit-none" role="status">
    <p>{t('auditLog.noMatch')}</p>
    <button type="button" className="admin-btn" onClick={clear}>{t('auditLog.clear')}</button>
  </div>
  return <>
    <div className="audit-scroll" role="region" aria-label={t('audit')} tabIndex={0}>
      <table className="audit-list">
        <thead><tr>{['when', 'actor', 'action', 'target', 'reason', 'detail'].map(key =>
          <th key={key} scope="col" data-hour={key === 'when' ? t('auditLog.hour') : undefined}>
            {t('auditLog.' + key)}
          </th>)}</tr></thead>
        <tbody>{events.map(({row, actor, target, reason, when, clock, date, verb}, index) => {
          const summary = actor+' '+verb+' '+target
          const identity = [actor, row.actor?.username && row.actor?.email].filter(Boolean).join(' · ')
          return <Fragment key={row.id}>
            {date !== events[index-1]?.date && <tr className="audit-day">
              <th colSpan={6} scope="rowgroup">{date}</th>
            </tr>}
            <tr className="audit-event" onClick={event => show(row, event.currentTarget)}>
              <td><time dateTime={row.created_at} title={when}>{clock}<span> · {date}</span></time></td>
              <td><div className="audit-actor" title={identity}>
                <span className="audit-avatar" aria-hidden>{Array.from(actor)[0]?.toUpperCase()}</span>
                <span className="truncate">{actor}
                  {row.actor?.email && row.actor.username && <span className="audit-email"> ({row.actor.email})</span>}
                </span>
              </div></td>
              <td><AuditActionBadge row={row}/></td>
              <td><span className="block truncate font-medium" title={target}>{target}</span></td>
              <td><span className="block truncate" title={reason || undefined}>{reason || '—'}</span></td>
              <td><button className="audit-detail" aria-haspopup="dialog" aria-label={t('auditLog.open',{summary,when})}
                type="button">
                <span>{t('auditLog.view')}</span><ChevronRight size={15} aria-hidden/>
              </button></td>
            </tr>
          </Fragment>
        })}</tbody>
      </table>
    </div>
    {selected && <AuditDetailDrawer row={selected} timezone={timezone} dismiss={dismiss}/>}
  </>
}

export function AuditDetailDrawer({row, timezone, dismiss}: {
  row: Audit; timezone: string; dismiss: () => void
}) {
  const { t, i18n } = useTranslation('adminAi')
  const describe = useAuditText()
  const {person,verb,target,reason,reasonText,operation,data} = describe(row, timezone)
  const [json,setJson] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    const element = drawer.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className="audit-drawer" ref={drawer} aria-labelledby={heading}
    onCancel={e=>{e.preventDefault();dismiss()}}
    onClick={event=>{
      if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) dismiss()
    }}>
    <header className="audit-title">
      <h2 id={heading}>{t('auditLog.heading')}</h2>
      <button type="button" className="admin-icon" onClick={dismiss} aria-label={t('auditLog.close')} title={t('auditLog.close')}>
        <X aria-hidden/>
      </button>
    </header>
    <div className="audit-body" onClick={e=>{if ((e.target as Element).closest('a')) dismiss()}}>
      <AuditActionBadge row={row}/>
      <p className="audit-description">{person(row.actor)} {verb} {target()}.</p>
      <dl className="audit-info">
        <div><dt>{t('auditLog.when')}</dt><dd><time dateTime={row.created_at}>{dateTime(row.created_at, i18n.language, timezone)}</time></dd></div>
        <div><dt>{t('auditLog.actor')}</dt><dd>{person(row.actor)}</dd></div>
        <div><dt>{t('auditLog.target')}</dt><dd>{target()}</dd></div>
        <div><dt>{t('history.operation')}</dt><dd className="flex flex-wrap items-center gap-x-2"><code>{operation}</code><CopyButton text={operation} operation/></dd></div>
      </dl>
      {reason && <section className="audit-reason"><h3>{t('auditLog.reason')}</h3>
        <p className="whitespace-pre-wrap">{reasonText}</p>
      </section>}
      {typeof data.count === 'number' && <p>{t(row.action === 'account_locked' ? 'history.batch' : 'history.rows',{total:data.count})}</p>}
      <div role="tablist" className="audit-tabs" aria-label={t('auditLog.heading')}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const next = event.key === 'End' || (event.key !== 'Home' && !json)
          setJson(next)
          event.currentTarget.querySelectorAll('button')[Number(next)].focus()
        }}>
        {(['diff', 'technical'] as const).map(tab => {
          const active = (tab === 'technical') === json
          return <button type="button" role="tab" id={heading + tab} key={tab}
            aria-selected={active} tabIndex={active ? 0 : -1} aria-controls={heading + '-content'}
            onClick={() => setJson(tab === 'technical')}>{t('auditLog.' + tab)}</button>
        })}
      </div>
      <div role="tabpanel" tabIndex={0} id={heading + '-content'} aria-labelledby={heading + (json ? 'technical' : 'diff')}>
        {json ? <JsonViewer row={row}/> : <DiffTable row={row} timezone={timezone}/>}
      </div>
    </div>
  </dialog>
}
