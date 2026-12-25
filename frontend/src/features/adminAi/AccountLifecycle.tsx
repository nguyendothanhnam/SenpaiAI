import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from 'react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Clock, Lock, ShieldCheck, UserMinus } from 'lucide-react'
import { exportAccount, pageSize, read, root, write, type Account, type Audit, type Page, type Plan } from './api'
import { accountOperations, accountRequestKey, adminEmail, parseLocalTime, type AccountOperation } from './logic'
import { button, dateTime, field, Pager, Panel, primary, queryOptions, State } from './ui'

const operations = {
  create: ['lifeCreate', 'createImpact'], lock: ['lifeLock', 'lockImpact'], unlock: ['lifeUnlock', 'unlockImpact'],
  'reset-password': ['lifeReset', 'resetImpact'], 'logout-all': ['lifeRevoke', 'revokeImpact'],
  export: ['lifeExport', 'exportImpact'], 'soft-delete': ['lifeSoft', 'softImpact'], purge: ['lifePurge', 'purgeImpact'],
} as const
const statusLabels = { active: 'stateActive', locked: 'stateLocked', deleted: 'stateDeleted' } as const
const messages: Record<string, string> = {
  account_duplicate: 'accountDuplicate', invalid_lock: 'invalidExpiry', account_state_changed: 'accountUnavailable',
  email_mismatch: 'emailMismatch', admin_account_restricted: 'restrictedAdmin', lock_before_delete: 'purgeRule',
  operation_already_processed: 'confirmChanged', protected_account: 'accountUnavailable',
}
type Context = { userId: number; timezone: string }
type Temporary = { temporary_password: string; expires_at: string }

export function AccountSummary({ account: a, timezone }: { account: Account; timezone?: string }) {
  const { t, i18n } = useTranslation('adminAi')
  const Icon = { active: ShieldCheck, deleted: UserMinus, locked: Lock }[a.status]
  const when = (value: string | null) => dateTime(value, i18n.language, timezone || 'UTC')
  return <div className="my-2 space-y-1">
    <span className="inline-flex items-center gap-2 rounded-lg bg-[color:var(--accent)] px-2 py-1 text-sm">
      <Icon aria-hidden size={16}/>{t(statusLabels[a.status])}
    </span>
    {a.must_change && <p>{t('temporaryPending')}</p>}
    {timezone && <>
      <p>{t('signedInAt')} · {when(a.last_login_at)}</p>
      {a.status === 'locked' && <div className="space-y-1 break-words">
        <p>{t('lockOwner')} · {a.locked_by} · {t('lockDate')} · {when(a.locked_at)}</p>
        <p>{t('lockUntil')} · {when(a.locked_until)} · {timezone}</p>
        <p>{t('reason')} · {a.lock_reason}</p>
        <p>{t(a.lock_public ? 'accountPublic' : 'accountHidden')}</p>
      </div>}
    </>}
  </div>
}

function CreationFields({ userId }: {userId: number}) {
  const { t } = useTranslation('adminAi')
  const [role, setRole] = useState('user')
  const plans = useQuery(['admin-ai', userId, 'package-options'], () => read<Page<Plan>>('/packages', { limit: 100 }), queryOptions)
  return <>
    <label>{t('role')}<select className={field} name="role" value={role} onChange={e => setRole(e.target.value)}>
      <option value="user">{t('roles.user')}</option><option value="admin">{t('roles.admin')}</option>
    </select></label>
    {role === 'admin' && <p>{t('restrictedAdmin')}</p>}
    <label>{t('emailLabel')}<input key={role} className={field} name="email" type="email" required
      readOnly={role === 'admin'} defaultValue={role === 'admin' ? adminEmail : ''} /></label>
    <label>{t('usernameLabel')}<input className={field} name="username" pattern="[a-zA-Z0-9_]{3,20}" required /></label>
    <State query={plans} />
    <label>{t('package')}<select className={field} name="package_code" required defaultValue="">
      <option value="">{t('selectPackage')}</option>
      {plans.data?.items.filter(p => p.enabled && p.active_version !== null).map(plan =>
        <option key={plan.code} value={plan.code}>{plan.name}</option>)}
    </select></label>
  </>
}

function AccountDialog({ userId, timezone, action, accounts, close }: Context & {
  action: AccountOperation; accounts: Account[]; close: (success: boolean) => void
}) {
  const { t, i18n } = useTranslation('adminAi')
  const dialog = useRef<HTMLDialogElement>(null)
  const client = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const key = useRef('')
  const [error, setError] = useState('')
  const [secret, setSecret] = useState<Temporary>()
  const [title, impact] = operations[action]
  const deleting = action === 'purge' || action === 'soft-delete'
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  function dismiss() {
    if (lock.current) return
    setSecret(undefined)
    close(!!secret)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current) return
    const values = new FormData(event.currentTarget)
    const pick = (name: string) => String(values.get(name) ?? '').trim()
    const reason = pick('reason')
    if (!reason || !values.has('confirmed')) return setError('invalidForm')
    const until = parseLocalTime(pick('until'), timezone)
    if (until === undefined || (until && Date.parse(until) <= Date.now())) return setError('invalidExpiry')
    lock.current = true
    setBusy(true)
    setError('')
    const id = accounts[0]?.id
    const path = action === 'create' ? '/users' : action === 'lock' ? '/users/lock' : '/users/' + id + '/' + action
    const body = {
      confirm: true, reason, request_key: key.current ||= accountRequestKey(),
      ...(action === 'create' && { email: pick('email'), username: pick('username'), role: pick('role'), package_code: pick('package_code') }),
      ...(action === 'lock' && { ids: accounts.map(a => a.id), until, public: values.has('public') }),
      ...(action === 'purge' && { email: pick('email') }),
    }
    try {
      const result = action === 'export' ? await exportAccount(id, body) : await write<Temporary>('post', path, body)
      if (result?.temporary_password) setSecret(result)
      else {
        close(true)
        if (action === 'purge') navigate(root + '/users', { replace: true })
      }
      void client.invalidateQueries(['admin-ai', userId])
    } catch (failure) {
      const detail = (failure as { response?: {data?: {detail?: string}} })?.response?.data?.detail
      setError(detail && messages[detail] || 'accountFailure')
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  return <dialog ref={dialog} aria-labelledby="access-operation" onCancel={e => { e.preventDefault(); dismiss() }}
    className="m-auto max-h-[90dvh] w-[min(94vw,32rem)] overflow-y-auto rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-5 text-[color:var(--text)] shadow-xl backdrop:bg-black/60">
    <h2 id="access-operation" className="mb-3 text-xl font-bold">{t(secret ? 'temporaryTitle' : title)}</h2>
    {secret ? <div className="space-y-4">
      <p>{t('temporaryInfo', { time: dateTime(secret.expires_at, i18n.language, timezone) })}</p>
      <code dir="ltr" className="block select-all break-all rounded-xl bg-[color:var(--bg)] p-4 text-xl">{secret.temporary_password}</code>
      <button className={primary} onClick={dismiss}>{t('acknowledge')}</button>
    </div> : <form className="grid gap-3" autoComplete="off" onSubmit={submit}>
      <p>{t(impact)}</p>
      <ul className="max-h-36 overflow-auto break-all font-semibold">{accounts.map(a =>
        <li key={a.id}>{a.username || t('deletedUser', { id:a.id })} {a.email}</li>)}</ul>
      {action === 'create' && <CreationFields userId={userId} />}
      {action === 'purge' && <label>{t('purgeEmail')}<input className={field} type="email" name="email" required /></label>}
      {deleting && accounts[0].status !== 'deleted' && <p>{t('beforeDelete')}</p>}
      {action === 'lock' && <>
        <label>{t('lockEnd')} · {timezone}<input className={field} name="until" type="datetime-local" /></label>
        <label><input type="checkbox" name="public" /> {t('shareLock')}</label>
      </>}
      <label>{t('reason')}<textarea className={field} name="reason" required maxLength={500} rows={3} /></label>
      <p className="text-sm text-[color:var(--text-muted)]">{t('reasonPrivate')}</p>
      <label><input type="checkbox" name="confirmed" required /> {t('acceptImpact')}</label>
      {error && <p role="alert" className="font-semibold">{t(error)}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={button} disabled={busy} onClick={dismiss}>{t('cancel')}</button>
        <button className={primary} disabled={busy} aria-busy={busy}>{t(busy ? 'accountBusy' : title)}</button>
      </div>
    </form>}
  </dialog>
}

export function ListTools({ userId, timezone, accounts, selected, clear }: Context & {
  accounts: Account[]; selected: number[]; clear: () => void
}) {
  const { t } = useTranslation('adminAi')
  const [action, open] = useState<'create' | 'lock'>()
  const [done, setDone] = useState(false)
  const targets = accounts.filter(a => selected.includes(a.id))
  function show(value: 'create' | 'lock') {
    setDone(false)
    open(value)
  }
  return <div className="flex flex-wrap items-center gap-3">
    <button type="button" className={primary} onClick={() => show('create')}>{t('lifeCreate')}</button>
    <button type="button" className={button} disabled={!targets.length || targets.length !== selected.length}
      onClick={() => show('lock')}>{t('lockMany', { count: targets.length })}</button>
    {done && <span role="status">{t('accountDone')}</span>}
    {action && <AccountDialog action={action} userId={userId} timezone={timezone}
      accounts={action === 'lock' ? targets : []} close={success => { open(undefined); setDone(success); if (success) clear() }} />}
  </div>
}

export function LifeActions({ account, userId, timezone }: Context & { account: Account }) {
  const { t } = useTranslation('adminAi')
  const [action, open] = useState<AccountOperation>()
  const [done, setDone] = useState(false)
  const choices = accountOperations(account.status, account.id === userId)
  return <Panel title={t('accessTitle')}>
    {account.status === 'active' && <p>{t('purgeRule')}</p>}
    {account.status !== 'deleted' && <p>{t('beforeDelete')}</p>}
    <div className="flex flex-wrap gap-2">
      {choices.map(name => <button type="button" key={name} className={button} onClick={() => { setDone(false); open(name) }}>
        {t(operations[name][0])}
      </button>)}
    </div>
    {done && <p role="status">{t('accountDone')}</p>}
    {action && <AccountDialog action={action} userId={userId} timezone={timezone} accounts={[account]}
      close={success => { open(undefined); setDone(success) }} />}
  </Panel>
}

export function AccountHistory({ target, userId, timezone }: Context & { target: number }) {
  const { t, i18n } = useTranslation('adminAi')
  const [page, setPage] = useState(0)
  const query = useQuery(['admin-ai', userId, 'audit', 'user', target, page], () => read<Page<Audit>>('/audit', {
    target_id: target, limit: pageSize, offset: page * pageSize,
  }), queryOptions)
  return <Panel title={t('accountAudit')}>
    <State query={query} empty={query.data?.items.length === 0} />
    <ol className="divide-y divide-[color:var(--border)]">{query.data?.items.map(item => {
      const reason = (item.after as {reason?: unknown} | null)?.reason
      return <li key={item.id} className="space-y-1 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Clock size={16} aria-hidden /><strong>{t('auditEvents.' + item.action, { defaultValue: t('accountActions') })}</strong>
          <span>{dateTime(item.created_at, i18n.language, timezone)}</span>
          {item.actor_id && <span>{t('actor')} #{item.actor_id}</span>}
        </div>
        {typeof reason === 'string' && reason !== 'lock_expired' && reason !== 'first_login' && <p className="break-words">{reason}</p>}
      </li>
    })}</ol>
    <Pager page={page} next={query.data?.has_more} onPage={setPage} />
  </Panel>
}
