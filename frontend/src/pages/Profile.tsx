import { useRef, useState, type KeyboardEvent } from 'react'
import { Award, ClipboardList, LayoutGrid, Settings2 } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { useMutation, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import AccountSettingsTab, { goalCompletionKey, type ProfileFormData } from '../components/profile/AccountSettingsTab'
import AvatarPickerDialog from '../components/profile/AvatarPickerDialog'
import BadgesTab from '../components/profile/BadgesTab'
import OverviewTab from '../components/profile/OverviewTab'
import ProfileHeroCard from '../components/profile/ProfileHeroCard'
import TestHistoryTab from '../components/profile/TestHistoryTab'
import { authAPI } from '../services/api'
import { useAuth } from '../services/auth'
import { useRewardsMe } from '../services/rewards'
import { useBadgeCollection } from '../services/badges'
import { getErrorMessage } from '../utils/getErrorMessage'

const tabs = [
  { id: 'overview', icon: LayoutGrid },
  { id: 'badges', icon: Award },
  { id: 'account', icon: Settings2 },
  { id: 'history', icon: ClipboardList },
] as const
type Tab = typeof tabs[number]['id']
type User = NonNullable<ReturnType<typeof useAuth>['user']>

export default function Profile() {
  const { user } = useAuth()
  return user ? <ProfileContent key={user.id} user={user} /> : null
}

function ProfileContent({ user }: { user: User }) {
  const { t } = useTranslation('profile')
  const { refreshUser, saveAvatar } = useAuth()
  const queryClient = useQueryClient()
  const { data: rewards } = useRewardsMe(user.id)
  const [params, setParams] = useSearchParams()
  const tab = tabs.find(item => item.id === params.get('tab'))?.id || 'overview'
  const badgeGroup = params.get('group')
  const badges = useBadgeCollection(user.id)
  const pinnedBadges = (badges.data?.items || []).filter(item => item.pin_slot !== null)
    .sort((a, b) => (a.pin_slot ?? 0) - (b.pin_slot ?? 0))
  const [avatarOpen, setAvatarOpen] = useState(false)
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const panels = useRef<Partial<Record<Tab, HTMLElement | null>>>({})
  const saving = useRef(false)
  const completionKey = goalCompletionKey(user.id)
  const [completed, setCompleted] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(completionKey) || '[]')
      return Array.isArray(saved) ? saved.filter((goal): goal is string => typeof goal === 'string' && user.learning_goals?.includes(goal)) : []
    } catch { return [] }
  })
  const form = useForm<ProfileFormData>({
    defaultValues: { username: user.username, learning_goals: user.learning_goals || [] },
  })
  const goals = useWatch({ control: form.control, name: 'learning_goals' })

  function saveCompletion(value: string[]) {
    try { localStorage.setItem(completionKey, JSON.stringify(value)); return true }
    catch { return false }
  }

  const update = useMutation((data: ProfileFormData) => authAPI.updateMe(data).then(res => res.data as User), {
    onSuccess: async (saved, submitted) => {
      const values = { username: saved.username ?? submitted.username, learning_goals: saved.learning_goals ?? submitted.learning_goals }
      form.reset(values)
      const retained = completed.filter(goal => values.learning_goals.includes(goal))
      setCompleted(retained)
      saveCompletion(retained)
      await Promise.all([queryClient.invalidateQueries(['auth']), refreshUser()])
      toast.success(t('profileUpdated'))
    },
    onError: error => { toast.error(getErrorMessage(error)) },
  })

  async function save(data: ProfileFormData) {
    if (saving.current) return
    saving.current = true
    try { await update.mutateAsync(data) }
    catch { /* The mutation reports the error and keeps the form values. */ }
    finally { saving.current = false }
  }

  function toggleGoal(goal: string) {
    const value = completed.includes(goal) ? completed.filter(item => item !== goal) : [...completed, goal]
    setCompleted(value)
    const synced = saveCompletion(value.filter(item => user.learning_goals?.includes(item)))
    if (!synced) toast.error(t('redesign.completionStorageError'))
  }

  function setTab(next: Tab) {
    if (tab === next) return
    setParams(current => {
      const updated = new URLSearchParams(current)
      if (next === 'overview') updated.delete('tab')
      else updated.set('tab', next)
      if (next !== 'badges') updated.delete('group')
      return updated
    }, { replace: true })
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const target = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key]
    if (target === undefined) return
    event.preventDefault()
    setTab(tabs[target].id)
    tabRefs.current[tabs[target].id]?.focus()
  }

  function openTab(next: Tab, field?: string) {
    setTab(next)
    requestAnimationFrame(() => {
      const panel = panels.current[next]
      if (panel?.hidden) return
      const focus = field ? panel?.querySelector<HTMLElement>(`#${field}`) : panel
      focus?.focus()
    })
  }

  return <div className="mx-auto max-w-6xl space-y-5 text-[color:var(--text)] sm:space-y-6">
    <ProfileHeroCard user={user} rewards={rewards} goalCount={goals.length} pinnedBadges={pinnedBadges}
      onBadges={() => openTab('badges')} onEditAvatar={() => setAvatarOpen(true)} />
    {avatarOpen && <AvatarPickerDialog user={user} onClose={() => setAvatarOpen(false)} onSave={async selection => {
      await saveAvatar(selection)
      toast.success(t('avatar.saved'))
    }} />}
    <div role="tablist" aria-label={t('title')} className="grid grid-cols-4 gap-1 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card-glass)] p-1 backdrop-blur-md sm:inline-grid sm:min-w-[32rem]">
      {tabs.map(({ id, icon: Icon }, index) => <button
        key={id} id={`profile-tab-${id}`} role="tab" type="button" aria-selected={tab === id} aria-controls={`profile-panel-${id}`}
        ref={element => { tabRefs.current[id] = element }} tabIndex={tab === id ? 0 : -1}
        onClick={() => setTab(id)} onKeyDown={event => handleTabKey(event, index)}
        className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center text-xs font-semibold leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)] sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${tab === id ? 'bg-[color:var(--accent)] text-[color:var(--text)] ring-1 ring-inset ring-[color:var(--border)]' : 'text-[color:var(--text-muted)] hover:bg-[color:var(--bg-elevated)]'}`}>
        <Icon className={tab === id ? 'text-[color:var(--primary)]' : undefined} size={17} aria-hidden="true" />
        <span>{t(`redesign.tabs.${id}`)}</span>
      </button>)}
    </div>
    {tabs.map(({ id }) => <section
      key={id} id={`profile-panel-${id}`} role="tabpanel" aria-labelledby={`profile-tab-${id}`} hidden={tab !== id} tabIndex={0}
      ref={element => { panels.current[id] = element }}
      className="rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]"
    >
      {tab === id && (id === 'overview'
        ? <OverviewTab account={user.id} level={user.current_jlpt_level} rewards={rewards}
            onLevel={() => openTab('history')} onGoals={() => openTab('account', 'profile-new-goal')} />
        : id === 'badges'
          ? <BadgesTab key={badgeGroup} userId={user.id} collection={badges} initialGroup={badgeGroup} />
        : id === 'account'
          ? <AccountSettingsTab account={user.id} email={user.email} level={user.current_jlpt_level} form={form}
              goals={goals} completed={completed} onToggleGoal={toggleGoal} onSave={save} saving={update.isLoading} />
          : <TestHistoryTab account={user.id} level={user.current_jlpt_level} />)}
    </section>)}
  </div>
}
