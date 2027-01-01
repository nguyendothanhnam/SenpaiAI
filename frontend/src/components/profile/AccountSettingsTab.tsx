import { useCallback, useRef, useState } from 'react'
import { Loader2, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { useQueryClient } from 'react-query'
import type { UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { api } from '../../services/api'
import { useAuth } from '../../services/auth'
import { getErrorMessage } from '../../utils/getErrorMessage'
import ConfirmActionModal, { type ProfileAction } from './ConfirmActionModal'
import PersonalExport from './PersonalExport'

export interface ProfileFormData { username: string; learning_goals: string[] }
export const goalCompletionKey = (account: number) => `senpai-profile-goals:${account}`

const inputClass = 'input h-11 min-w-0 rounded-xl border-[color:var(--border)] bg-[color:var(--bg-elevated)] text-[color:var(--text)]'
const hintClass = 'mt-1 text-xs text-[color:var(--text-muted)]'

export default function AccountSettingsTab({ account, email, level, form, goals, completed, onToggleGoal, onSave, saving }: {
  account: number; email: string; level: string; form: UseFormReturn<ProfileFormData>; goals: string[]; completed: string[]
  onToggleGoal: (goal: string) => void; onSave: (data: ProfileFormData) => Promise<void>; saving: boolean
}) {
  const { t } = useTranslation('profile')
  const { t: common } = useTranslation('common')
  const { logout } = useAuth()
  const client = useQueryClient()
  const [newGoal, setNewGoal] = useState('')
  const [action, setAction] = useState<ProfileAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const usernameError = form.formState.errors.username?.message

  function addGoal() {
    const goal = newGoal.trim()
    if (!goal || saving) return
    const current = form.getValues('learning_goals')
    if (current.includes(goal)) {
      toast.error(t('duplicateGoal'))
      return
    }
    form.setValue('learning_goals', [...current, goal], { shouldDirty: true })
    setNewGoal('')
  }

  function request(next: ProfileAction) {
    setError('')
    setAction(next)
  }

  const cancel = useCallback(() => {
    if (!locked.current) setAction(null)
  }, [])

  async function perform() {
    if (!action || locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      if (action === 'delete') {
        await api.delete('/auth/me')
        try { localStorage.removeItem(goalCompletionKey(account)) } catch { /* storage may be blocked */ }
        logout()
        return
      }
      await api.post('/auth/me/reset-progress')
      void client.invalidateQueries()
      setAction(null)
      toast.success(t('redesign.resetDone'))
    } catch (failure) {
      setError(getErrorMessage(failure))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)]">
    <section className="theme-card min-w-0 rounded-2xl p-4 sm:p-6" aria-labelledby="profile-account-title">
      <h2 id="profile-account-title" className="text-lg font-bold">{t('accountInformation')}</h2>
      <form className="mt-4 space-y-4" onSubmit={form.handleSubmit(onSave)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor="profile-email" className="mb-1.5 block text-sm font-semibold">{t('email')}</label>
            <input id="profile-email" type="email" value={email} readOnly aria-describedby="profile-email-note" className={inputClass} />
            <p id="profile-email-note" className={hintClass}>{t('emailImmutable')}</p>
          </div>
          <div className="min-w-0">
            <label htmlFor="profile-username" className="mb-1.5 block text-sm font-semibold">{t('username')}</label>
            <input id="profile-username" type="text" autoComplete="username" disabled={saving} className={inputClass} placeholder={t('usernamePlaceholder')}
              aria-invalid={Boolean(usernameError)} aria-describedby={usernameError ? 'profile-username-error' : undefined}
              {...form.register('username', {
                required: 'usernameRequired',
                minLength: { value: 3, message: 'usernameMin' },
                maxLength: { value: 20, message: 'usernameMax' },
                pattern: { value: /^[a-zA-Z0-9_]+$/, message: 'usernamePattern' },
              })} />
            {usernameError && <p id="profile-username-error" role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">{t(usernameError)}</p>}
          </div>
        </div>
        <div>
          <label htmlFor="profile-jlpt" className="mb-1.5 block text-sm font-semibold">{t('currentLevel')}</label>
          <input id="profile-jlpt" value={level || common('notAvailable')} readOnly aria-describedby="profile-jlpt-note" className={`${inputClass} max-w-[12rem]`} />
          <p id="profile-jlpt-note" className={hintClass}>{t('levelFromPlacement')}</p>
        </div>
        <fieldset className="min-w-0 border-t border-[color:var(--border)] pt-3" disabled={saving}>
          <legend className="pr-2 text-sm font-semibold">{t('learningGoals')}</legend>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="profile-new-goal">{t('goalPlaceholder')}</label>
            <input id="profile-new-goal" type="text" value={newGoal} onChange={e => setNewGoal(e.target.value)} placeholder={t('goalPlaceholder')} className={inputClass}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addGoal() } }} />
            <button type="button" className="btn btn-outline min-h-11 shrink-0 gap-1 rounded-xl px-3" disabled={!newGoal.trim()} onClick={addGoal}><Plus size={16} aria-hidden="true" />{t('add')}</button>
          </div>
          {goals.length > 0 && <ul className="mt-3 space-y-1.5">
            {goals.map((goal, index) => {
              const done = completed.includes(goal)
              return <li key={`${index}:${goal}`} className="flex min-h-11 items-center gap-1 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-2">
                <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 p-1.5 text-sm">
                  <input type="checkbox" checked={done} onChange={() => onToggleGoal(goal)} className="size-4 shrink-0 accent-[color:var(--primary)]" />
                  <span className={`min-w-0 [overflow-wrap:anywhere] ${done ? 'text-[color:var(--text-muted)] line-through' : ''}`}>{goal}</span>
                </label>
                <button type="button" aria-label={t('redesign.removeNamedGoal', { goal })} className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-[color:var(--text-muted)] hover:bg-[color:var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]"
                  onClick={() => form.setValue('learning_goals', form.getValues('learning_goals').filter((_, i) => i !== index), { shouldDirty: true })}><X size={17} aria-hidden="true" /></button>
              </li>
            })}
          </ul>}
          {goals.length > 0 && <p className={hintClass}>{t('redesign.localCompletion')}</p>}
        </fieldset>
        <button type="submit" className="btn min-h-11 gap-2 rounded-xl bg-[color:color-mix(in_srgb,var(--primary)_76%,var(--text))] px-4 text-[color:var(--primary-contrast)] hover:bg-[color:color-mix(in_srgb,var(--primary)_66%,var(--text))]" disabled={saving || busy}>
          {saving ? <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
          {saving ? common('saving') : t('redesign.saveChanges')}
        </button>
      </form>
    </section>
    <section className="theme-card min-w-0 rounded-2xl p-4 sm:p-5" aria-labelledby="profile-actions-title">
      <h2 id="profile-actions-title" className="text-lg font-bold">{t('quickActions')}</h2>
      <div className="mt-3 grid gap-2">
        <PersonalExport />
        <button type="button" className="btn btn-outline min-h-11 justify-start gap-2.5 rounded-xl px-3 text-left" disabled={saving || busy} onClick={() => request('reset')}>
          <RotateCcw size={17} className="shrink-0 text-[color:var(--primary)]" aria-hidden="true" />{t('reset')}
        </button>
        <button type="button" className="btn min-h-11 justify-start gap-2.5 rounded-xl border border-red-400/30 bg-red-500/10 px-3 text-left text-red-700 hover:bg-red-500/15 focus-visible:ring-red-600 dark:text-red-300" disabled={saving || busy} onClick={() => request('delete')}>
          <Trash2 size={17} className="shrink-0" aria-hidden="true" />{t('delete')}
        </button>
      </div>
    </section>
    <ConfirmActionModal action={action} busy={busy} error={error} onCancel={cancel} onConfirm={() => void perform()} />
  </div>
}
