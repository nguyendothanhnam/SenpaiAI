import { PlanPricing } from './PlanPricing'
import { planLabel } from '../aiPackageLabels'
import { Pencil, Plus } from 'lucide-react'
import { Badge } from './DashboardCards'
import { useState, type FormEvent } from 'react'
import { useQuery } from 'react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { limits, pageSize, read, root, write, type ComparedPlan, type Configuration, type Difference, type Operations, type Page, type Plan, type Task, type Version } from './api'
import { parseLocalTime, positiveInteger } from './logic'
import { Pager, Panel, State, Table, button, dateTime, field, primary, queryOptions, useAdminWrite } from './ui'

export function Comparison({ plans }: { plans: ComparedPlan[] }) {
  const { t, i18n } = useTranslation('adminAi')
  const number = new Intl.NumberFormat(i18n.language)
  const currency = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'VND' })
  const features = Array.from(new Set(plans.flatMap(plan => plan.features)))
  const extra = limits.filter(k => k === 'max_context_length' || k === 'max_tokens_per_request')
  const keys = ['daily_tokens', 'monthly_tokens', 'requests_per_minute', 'max_input_tokens', 'max_output_tokens',
    ...extra.filter(key => plans.some(plan => plan.limits[key] != null))] as const
  function price(plan: ComparedPlan) {
    if (!plan.offer) return plan.is_default ? t('settings:aiPlans.presets.default.name') : t('presets.notForSale')
    const offer = plan.offer
    return t(offer.term_unit === 'day' ? 'presets.period' : 'presets.months', {
      amount: currency.format(offer.price_vnd), days: offer.term_count, months: offer.term_count,
    })
  }
  function row(label: string, cell: (plan: ComparedPlan) => string) {
    return <tr key={label}><th scope="row">{label}</th>
      {plans.map(plan => <td key={plan.code}>{plan.active_version === null ? t('presets.inactive') : cell(plan)}</td>)}
    </tr>
  }
  return <div className="min-w-0 space-y-2 sm:col-span-full">
    <Panel title={t('presets.compare')}>
      <Table label={t('presets.compare')} columns={[t('package'), ...plans.map(p => planLabel(t, p.code, p.name))]}>
        {row(t('activeVersion'), p => [t('version', { number: p.active_version }),
          p.trial_price && t('pricing.trial')].filter(Boolean).join(' · '))}
        {row(t('userCount'), p => number.format(p.users_using))}
        {row(t('status'), p => t(p.enabled ? 'enabled' : 'disabled'))}
        {row(t('presets.price'), price)}
        {keys.map(key => row(t('limits.' + key), plan => {
          const amount = plan.limits[key]
          return amount == null ? t('unlimited') : number.format(amount)
        }))}
        {features.map(feature => row(t('features.' + feature), p =>
          t(p.features.includes(feature) ? 'presets.available' : 'presets.unavailable')))}
        {row(t('presets.model'), p => t(p.custom_models ? 'presets.custom' : 'presets.builtIn'))}
      </Table>
      <div className="mt-3 space-y-1 text-sm text-[color:var(--text-muted)]">
        <p>{t('presets.countNote')}</p>
        {plans.some(p => p.preserved > 0) && <p>{t('presets.note')}</p>}
        {plans.some(p => p.offer) && <p>{t('gateway.price')}</p>}
      </div>
    </Panel>
  </div>
}

export default function Packages({ userId }: { userId: number }) {
  const { t } = useTranslation('adminAi')
  const navigate = useNavigate()
  const [page, setPage] = useState(0)
  const query = useQuery(['admin-ai', userId, 'packages', page, 'comparison'], () =>
    read<Page<Plan> & { comparison?: ComparedPlan[] }>('/packages', {
      compare: true, offset: page * pageSize, limit: pageSize,
    }), queryOptions)
  const { busy, run, feedback } = useAdminWrite(userId)
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const body = { code: String(values.get('code')).trim(), name: String(values.get('name')).trim(),
      description: String(values.get('description')).trim() }
    if (!body.name) return
    void run(() => write('post', '/packages', body), undefined, () => navigate(`${root}/packages/${body.code}`))
  }
  return <div className="admin-plans grid items-start gap-4">
    <Panel title={t('packages')}>
      <State query={query} empty={query.data?.items.length === 0}>
      {page > 0 && <button type="button" className="admin-btn mt-2" onClick={() => { setPage(0) }}>{t('dashboard.firstPage')}</button>}
    </State>
      {!query.isError && !!query.data?.items.length && <Table label={t('packages')} columns={[t('package'), t('activeVersion'), t('userCount'), t('status'), t('dashboard.edit')]}>
        {query.data.items.map(plan => <tr key={plan.code}>
          <td><Link to={`${root}/packages/${plan.code}`} className="font-semibold underline">{planLabel(t, plan.code, plan.name)}</Link><br />{plan.code}</td>
          <td>{plan.active_version === null ? '—' : t('version', { number: plan.active_version })}</td><td>{plan.users_using}</td>
          <td><Badge tone={plan.enabled ? 'active' : 'neutral'}>{t(plan.enabled ? 'enabled' : 'disabled')}</Badge>
            {plan.is_default && <p className="mt-1 text-xs text-[color:var(--ink)]">{t('defaultPackage')}</p>}</td>
          <td><Link to={`${root}/packages/${plan.code}`} className="admin-icon" title={t('dashboard.edit')}
            aria-label={t('dashboard.editPlan', { name: planLabel(t, plan.code, plan.name) })}><Pencil size={16} aria-hidden /></Link></td>
        </tr>)}
      </Table>}
      {!query.isError && !!query.data?.items.length && <Pager page={page} next={query.data.has_more} onPage={setPage} />}
    </Panel>
    <Panel title={t('newPackage')}>
      <form onSubmit={create} className="admin-plan-form space-y-4">
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <label>{t('packageCode')}<input className={field} name="code" pattern="[a-z][a-z0-9-]{0,31}" maxLength={32} required /></label>
          <label>{t('packageName')}<input className={field} name="name" maxLength={100} pattern=".*\S.*" required /></label>
          <label className="sm:col-span-2">{t('description')}<textarea className={field} name="description" maxLength={1000} rows={2} /></label>
        </fieldset>
        <button disabled={busy} className={primary + ' w-full'}><Plus size={16} aria-hidden/>{t('create')}</button>
      </form>
      {feedback}
    </Panel>
    {!query.isError && !!query.data?.comparison?.length && <Comparison plans={query.data.comparison} />}
  </div>
}

type Editor = { mode: 'create' | 'copy' | 'edit'; version?: Version }
type VersionAction = { version: Version; kind: 'activate' | 'schedule' | 'retire' | 'rollback' }

export function PackageDetail({ userId, operations }: { userId: number; operations: Operations }) {
  const { t, i18n } = useTranslation('adminAi')
  const { code } = useParams()
  const path = `/packages/${code}`
  const [page, setPage] = useState(0)
  const [editor, setEditor] = useState<Editor>()
  const [action, setAction] = useState<VersionAction>()
  const [invalidDate, setInvalidDate] = useState(false)
  const query = useQuery(['admin-ai', userId, 'versions', code, page], () => read<Page<Version> & { package: Plan }>(
    path + '/versions', { offset: page * pageSize, limit: pageSize },
  ), queryOptions)
  const { busy, run, feedback } = useAdminWrite(userId)
  const data = query.data
  function submitAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || !data) return
    const value = new FormData(event.currentTarget).get('schedule')
    const timestamp = parseLocalTime(typeof value === 'string' ? value : '', operations.timezone)
    if (action.kind === 'schedule' && (!timestamp || Date.parse(timestamp) <= Date.now())) {
      setInvalidDate(true)
      return
    }
    setInvalidDate(false)
    const { version, kind } = action
    const versionPath = `${path}/versions/${version.number}`
    const isRetirement = kind === 'retire'
    const request = () => write('post', versionPath + (isRetirement ? '/retire' : '/activate'),
      isRetirement ? { confirm: true } : { confirm: true, effective_at: timestamp })
    const prompt = isRetirement ? t('confirmRetire', { version: version.number }) : async () => {
      const impact = await read<{ users_affected: number; at: string }>(versionPath + '/impact', { effective_at: timestamp || undefined })
      return t(`confirmVersion.${kind}`, { version: version.number, count: impact.users_affected,
        time: dateTime(impact.at, i18n.language, operations.timezone) })
    }
    void run(request, prompt, () => setAction(undefined))
  }
  function choose(version: Version, kind: VersionAction['kind']) {
    setEditor(undefined); setAction({ version, kind }); setInvalidDate(false)
  }
  return <div className="space-y-5">
    <Link to={`${root}/packages`} className="underline">{t('backPackages')}</Link>
    <State query={query} />
    {data && <>
      <Panel title={planLabel(t, data.package.code, data.package.name)}>
        {data.package.description && <p>{planLabel(t, data.package.code, data.package.description, 'description')}</p>}
        <p>{t('currentVersion', { version: data.package.active_version ?? '—' })} · {t('usersUsing', { count: data.package.users_using })}</p>
        {data.package.is_default && <p>{t('defaultPackage')}</p>}
        <button type="button" className={primary} disabled={busy} onClick={() => { setAction(undefined); setEditor({ mode: 'create' }) }}>{t('newVersion')}</button>
      </Panel>
      {!data.package.is_default && <PlanPricing code={data.package.code} userId={userId}/>}
      {editor && <VersionEditor key={`${editor.mode}:${editor.version?.number}`} userId={userId} operations={operations} editor={editor} path={path}
        close={() => setEditor(undefined)} saved={() => { setEditor(undefined); setPage(0) }} />}
      {action && <Panel title={t(`versionActions.${action.kind}`)}>
        <p>{t('version', { number: action.version.number })}</p>
        <form className="space-y-3" onSubmit={submitAction}>
          {action.kind === 'schedule' && <label className="block max-w-md">{t('scheduleTime', { zone: operations.timezone })}
            <input className={field} name="schedule" type="datetime-local" required disabled={busy} />
          </label>}
          {invalidDate && <p role="alert">{t('invalidSchedule')}</p>}
          <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy}>{t('review')}</button>
            <button type="button" className={button} disabled={busy} onClick={() => setAction(undefined)}>{t('cancel')}</button></div>
        </form>
      </Panel>}
      {feedback}
      <Panel title={t('versionHistory')}>
        {!data.items.length ? <p>{t('empty')}</p> : <Table label={t('versionHistory')} columns={[t('revision'), t('status'), t('effective'), t('userCount'), t('actionsColumn')]}>
          {data.items.map(version => {
            const draft = version.state === 'draft'
            const scheduled = draft && !!version.effective_at
            return <tr key={version.number}>
              <td><strong>{t('version', { number: version.number })}</strong>{version.trial_price ? <p className="mt-1 font-bold">{t('pricing.trial')}</p> : version.notes && <p className="max-w-xs whitespace-pre-wrap break-words">{version.notes}</p>}</td>
              <td>{t(scheduled ? 'states.scheduled' : `states.${version.state}`)}</td>
              <td>{dateTime(version.effective_at, i18n.language, operations.timezone)}</td><td>{version.users_using}</td>
              <td><div className="flex min-w-40 flex-wrap gap-2">
                <button className={button} type="button" disabled={busy} onClick={() => { setAction(undefined); setEditor({ mode: 'copy', version }) }}>{t('copyVersion')}</button>
                {draft && !scheduled && <button className={button} type="button" disabled={busy} onClick={() => { setAction(undefined); setEditor({ mode: 'edit', version }) }}>{t('edit')}</button>}
                {draft && <><button className={button} type="button" disabled={busy} onClick={() => choose(version, 'activate')}>{t('versionActions.activate')}</button>
                  <button className={button} type="button" disabled={busy} onClick={() => choose(version, 'schedule')}>{t('versionActions.schedule')}</button></>}
                {version.state === 'retired' && version.activated_at &&
                  <button className={button} type="button" disabled={busy} onClick={() => choose(version, 'rollback')}>{t('versionActions.rollback')}</button>}
                {!version.withdrawn_at && !(data.package.is_default && version.state === 'active') &&
                  <button className={button} type="button" disabled={busy} onClick={() => choose(version, 'retire')}>{t('versionActions.retire')}</button>}
              </div></td>
            </tr>
          })}
        </Table>}
        {!query.isError && data.items.length > 0 && <Pager page={page} next={data.has_more} onPage={setPage} />}
        {!query.isError && !data.items.length && page > 0 &&
          <button type="button" className="admin-btn" onClick={() => setPage(0)}>{t('dashboard.firstPage')}</button>}
      </Panel>
      <Compare path={path} userId={userId} />
    </>}
  </div>
}

function VersionEditor({ userId, operations, editor, path, close, saved }: {
  userId: number; operations: Operations; editor: Editor; path: string; close: () => void; saved: () => void
}) {
  const { t } = useTranslation('adminAi')
  const { busy, run, feedback } = useAdminWrite(userId)
  const [invalid, setInvalid] = useState(false)
  const config = editor.version?.configuration
  const tasks = ['simple', 'complex'] as const
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = limits.map(key => [key, positiveInteger(String(form.get(key)))] as const)
    const parsed: Configuration = {
      ...(Object.fromEntries(values) as Record<(typeof limits)[number], number | null>),
      allowed_features: form.getAll('features').map(String),
      models_by_feature: {}, models_by_task: {},
      on_quota_exhausted: form.get('quota') === 'reject' ? 'reject' : 'fallback',
      on_request_too_large: form.get('size') === 'truncate' ? 'truncate' : 'reject',
    }
    let bad = values.some(([, amount]) => amount === undefined)
    for (const feature of operations.features) {
      for (const task of ['default', ...tasks] as const) {
        const selection = String(form.get(`${feature}:${task}`) ?? '')
        if (!selection) continue
        const [provider, model] = selection.split('|')
        if (!operations.models[provider]?.includes(model)) { bad = true; continue }
        if (task === 'default') parsed.models_by_feature[feature] = { provider, model }
        else {
          const models = (parsed.models_by_task[feature] ??= {})
          models[task] = { provider, model }
        }
      }
    }
    setInvalid(bad)
    if (bad) return
    const body = { configuration: parsed, notes: String(form.get('notes')).trim() }
    void run(() => editor.mode === 'edit' ? write('patch', `${path}/versions/${editor.version?.number}`, body)
      : write('post', `${path}/versions`, { ...body, copy_from: editor.mode === 'copy' ? editor.version?.number : undefined }),
    undefined, saved)
  }
  function modelSelect(feature: string, task: Task | 'default') {
    const existing = task === 'default' ? config?.models_by_feature?.[feature] : config?.models_by_task?.[feature]?.[task]
    const options = Object.entries(operations.models).filter(([provider]) =>
      feature === 'speech_transcription' ? provider === 'whisper'
        : ['dictionary','library','internship'].includes(feature) ? provider === 'ollama' : provider !== 'whisper',
    )
    return <label key={task}>{t(`task.${task}`)}<select className={field} name={`${feature}:${task}`}
      defaultValue={existing ? `${existing.provider}|${existing.model}` : ''}>
      <option value="">{t('inheritModel')}</option>
      {existing && !operations.models[existing.provider]?.includes(existing.model) && <option value={`${existing.provider}|${existing.model}`}>{t('unavailableModel', { model: existing.model })}</option>}
      {options.map(([provider, models]) => <optgroup key={provider} label={provider}>{models.map(model =>
        <option key={model} value={`${provider}|${model}`}>{model}</option>)}</optgroup>)}
    </select></label>
  }
  return <Panel title={t(editor.mode === 'edit' ? 'editDraft' : editor.mode === 'copy' ? 'copyVersion' : 'newVersion')}>
    <form className="space-y-4" onSubmit={submit}>
      <fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {limits.map(key => <label key={key}>{t(`limits.${key}`)}<input className={field} type="number" name={key}
            min={1} max={2147483647} defaultValue={config?.[key] ?? ''} placeholder={t('unlimited')} /></label>)}
          <label>{t('quotaBehavior')}<select className={field} name="quota" defaultValue={config?.on_quota_exhausted ?? 'fallback'}>
            <option value="fallback">{t('fallback')}</option><option value="reject">{t('reject')}</option>
          </select></label>
          <label>{t('sizeBehavior')}<select className={field} name="size" defaultValue={config?.on_request_too_large ?? 'reject'}>
            <option value="reject">{t('reject')}</option><option value="truncate">{t('truncate')}</option>
          </select></label>
          <label>{t('notes')}<textarea className={field} name="notes" maxLength={1000} defaultValue={editor.version?.notes ?? ''} rows={2} /></label>
        </div>
        <fieldset className="space-y-2"><legend className="font-medium">{t('permittedFeatures')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">{operations.features.map(feature => <label key={feature} className="flex items-center gap-2">
            <input type="checkbox" name="features" value={feature} defaultChecked={config?.allowed_features?.includes(feature) ?? true} />
            {t(`features.${feature}`)}
          </label>)}</div>
        </fieldset>
        <details className="rounded-lg border border-[color:var(--border)] p-3">
          <summary className="cursor-pointer font-medium">{t('modelRouting')}</summary>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">{operations.features.map(feature => <fieldset key={feature} className="min-w-0 space-y-2 rounded-lg border border-[color:var(--border)] p-3">
            <legend>{t(`features.${feature}`)}</legend>
            {(['default', ...tasks] as const).map(task => modelSelect(feature, task))}
          </fieldset>)}</div>
        </details>
      </fieldset>
      {invalid && <p role="alert">{t('invalidForm')}</p>}
      <div className="flex flex-wrap gap-2"><button disabled={busy} className={primary}>{t('saveDraft')}</button>
        <button disabled={busy} type="button" className={button} onClick={close}>{t('cancel')}</button></div>
      {feedback}
    </form>
  </Panel>
}

function Compare({ path, userId }: { path: string; userId: number }) {
  const { t } = useTranslation('adminAi')
  const [selection, setSelection] = useState<{ left: number; right: number }>()
  const [invalid, setInvalid] = useState(false)
  const query = useQuery(['admin-ai', userId, 'compare', path, selection], () => read<{ differences: Difference[] }>(
    path + '/compare', selection,
  ), { ...queryOptions, enabled: !!selection })
  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const left = positiveInteger(String(values.get('left')))
    const right = positiveInteger(String(values.get('right')))
    setInvalid(!left || !right || left === right)
    if (left && right && left !== right) setSelection({ left, right })
  }
  return <Panel title={t('compare')}>
    <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={compare}>
      <label>{t('versionBefore')}<input className={field} name="left" type="number" min={1} max={2147483647} required /></label>
      <label>{t('versionAfter')}<input className={field} name="right" type="number" min={1} max={2147483647} required /></label>
      <button className={primary}>{t('compare')}</button>
    </form>
    {invalid && <p role="alert">{t('differentVersions')}</p>}
    {selection && <State query={query} empty={query.data?.differences.length === 0} />}
    {!!query.data?.differences.length && <Table label={t('compare')} columns={[t('field'), t('before'), t('after')]}>
      {query.data.differences.map(row => <tr key={row.field}><td>{row.field}</td>
        <td><pre className="max-w-xs whitespace-pre-wrap break-all">{JSON.stringify(row.before, null, 2)}</pre></td>
        <td><pre className="max-w-xs whitespace-pre-wrap break-all">{JSON.stringify(row.after, null, 2)}</pre></td></tr>)}
    </Table>}
  </Panel>
}
