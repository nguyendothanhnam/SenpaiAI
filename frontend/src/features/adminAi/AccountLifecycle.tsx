import { planLabel } from '../aiPackageLabels'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from 'react-query'
import { DangerZoneCard } from './DashboardCards'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight, FileArchive, KeyRound, Lock, Unlock, LogOut, ShieldCheck, Trash2, UserMinus, UserPlus } from 'lucide-react'
import { exportAccount, read, root, write, type Account, type Page, type Plan } from './api'
import { accountOperations, accountRequestKey, purgeTag, adminEmail, parseLocalTime, type AccountOperation } from './logic'
import { button, dateTime, field, primary, queryOptions, State } from './ui'

const operations = {
  create: ['lifeCreate', 'createImpact'], lock: ['lifeLock', 'lockImpact'], unlock: ['lifeUnlock', 'unlockImpact'],
  'reset-password': ['lifeReset', 'resetImpact'], 'logout-all': ['lifeRevoke', 'revokeImpact'],
  export: ['lifeExport', 'exportImpact'], 'soft-delete': ['lifeSoft', 'softImpact'], purge: ['lifePurge', 'purgeImpact'],
} as const
const statusLabels = { active: 'stateActive', locked: 'stateLocked', deleted: 'stateDeleted' } as const
const messages: Record<string, string> = {
  account_duplicate: 'accountDuplicate', invalid_lock: 'invalidExpiry', account_state_changed: 'accountUnavailable',
  account_tag_mismatch: 'purgeMismatch', admin_account_restricted: 'restrictedAdmin', lock_before_delete: 'purgeRule',
  operation_already_processed: 'confirmChanged', protected_account: 'accountUnavailable',
}
type Context = { userId: number; timezone: string }
type Temporary = { temporary_password: string; expires_at: string }

export function AccountStatusBadge({account:a}: {account:Account}) {
  const { t } = useTranslation('adminAi')
  const Icon = { active: ShieldCheck, deleted: UserMinus, locked: Lock }[a.status]
  return <span className="user-status" data-status={a.status}>
    <Icon size={14} aria-hidden/>{t(statusLabels[a.status])}
  </span>
}

export function AccountSummary({account}: {account:Account}) {
  const { t } = useTranslation('adminAi')
  return <div className="my-2 space-y-1">
    <AccountStatusBadge account={account}/>
    {account.must_change && <p>{t('temporaryPending')}</p>}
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
        <option key={plan.code} value={plan.code}>{planLabel(t, plan.code, plan.name)}</option>)}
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
  const expected = action === 'purge' ? purgeTag(accounts[0]) : ''
  const [typed, setTyped] = useState('')
  const mismatch = action === 'purge' && typed.trim() !== expected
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
    if (mismatch) return setError('purgeMismatch')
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
      ...(action === 'purge' && { account_tag: typed.trim() }),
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
      {action === 'purge' && <label className="grid min-w-0 gap-2">
        <span>{t('purgeTag')}</span>
        <bdi dir="ltr" className="select-all break-all rounded-lg bg-[color:var(--bg)] px-3 py-2 font-mono font-bold">{expected}</bdi>
        <input className={field} name="account_tag" type="text" dir="ltr" required autoCapitalize="none"
          autoCorrect="off" spellCheck={false} value={typed}
          onChange={event => { setTyped(event.target.value); setError('') }}
          aria-invalid={!!typed && mismatch} />
        {!!typed && mismatch && <span className="text-sm">{t('purgeMismatch')}</span>}
      </label>}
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
        <button className={deleting || action === 'lock' ? 'admin-btn admin-danger' : primary}
          disabled={busy || mismatch} aria-busy={busy}>{t(busy ? 'accountBusy' : title)}</button>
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

const actionIcons = {
  'reset-password': KeyRound, 'logout-all': LogOut, export: FileArchive, lock: Lock, unlock: Unlock,
  'soft-delete': UserMinus, purge: Trash2, create: UserPlus,
}

export function AccountActionsCard({ account, userId, timezone }: Context & { account: Account }) {
  const { t } = useTranslation('adminAi')
  const [action, open] = useState<AccountOperation>()
  const [done, setDone] = useState(false)
  const choices = accountOperations(account.status, account.id === userId)
  const danger = (name: AccountOperation) => name === 'lock' || name === 'soft-delete' || name === 'purge'
  const normal = choices.filter(name => !danger(name))

  function control(name: AccountOperation) {
    const Icon = actionIcons[name]
    return <button type="button" key={name} data-operation={name}
      className={danger(name) ? 'admin-btn user-warning' : button + ' user-neutral'}
      aria-haspopup="dialog" onClick={() => { setDone(false); open(name) }}>
      <Icon size={17} aria-hidden/>{t(operations[name][0])}
      {!danger(name) && <ChevronRight size={16} className="ml-auto" aria-hidden/>}
    </button>
  }

  return <section className="admin-card user-access">
    <h2 className="user-heading"><ShieldCheck size={18} aria-hidden/>{t('accessTitle')}</h2>
    {done && <p role="status" className="text-sm">{t('accountDone')}</p>}
    {!!normal.length && <div className="user-neutral-actions">{normal.map(control)}</div>}
    {!choices.length && <p className="text-[color:var(--text-muted)]">{t('userDetail.self')}</p>}
    {choices.some(danger) && <DangerZoneCard title={t('userDetail.danger')}>
      {account.status !== 'deleted' && <p className="text-sm leading-relaxed">
        {account.status === 'active' && <>{t('purgeRule')} </>}{t('beforeDelete')}
      </p>}
      <div className="user-warning-actions">{choices.filter(danger).map(control)}</div>
    </DangerZoneCard>}
    {action && <AccountDialog action={action} userId={userId} timezone={timezone} accounts={[account]}
      close={success => { open(undefined); setDone(success) }}/>}
  </section>
}
