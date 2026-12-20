import { Coins, Flame, Pencil, Target } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RewardsMe, UserAvatar } from '../../services/api'
import Avatar from '../Avatar'
import { badgeKey, type LearningBadge } from '../../services/badges'
import { AchievementBadgeSymbol } from './AchievementBadgeSymbol'

export default function ProfileHeroCard({ user, rewards, goalCount, pinnedBadges, onBadges, onEditAvatar }: {
  user: UserAvatar & { username: string; email: string; current_jlpt_level: string; created_at: string }
  rewards?: RewardsMe
  goalCount: number
  pinnedBadges: LearningBadge[]
  onBadges: () => void
  onEditAvatar: () => void
}) {
  const { t, i18n } = useTranslation('profile')
  const { t: common } = useTranslation('common')
  const date = new Date(user.created_at)
  const memberSince = Number.isFinite(date.getTime())
    ? date.toLocaleDateString(i18n.resolvedLanguage, { day: 'numeric', month: 'long', year: 'numeric' })
    : common('notAvailable')
  const stats = [
    { label: t('pointsBalance'), value: rewards ? common('currency.amount', { amount: rewards.points_balance }) : '—', icon: Coins },
    { label: t('currentStreak'), value: t('redesign.streakDays', { count: rewards?.current_streak ?? 0 }), icon: Flame },
    { label: t('learningGoals'), value: goalCount.toLocaleString(i18n.resolvedLanguage), icon: Target },
  ]

  return <header className="grid min-w-0 gap-5 rounded-3xl border border-[color:var(--border)] bg-[color:var(--card-glass)] p-4 shadow-[var(--shadow-card)] backdrop-blur-md sm:p-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] xl:items-center">
    <div className="flex min-w-0 items-center gap-3 sm:gap-5">
      <Avatar user={user} size="card" />
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="break-all font-heading text-2xl font-bold leading-tight sm:text-3xl">{user.username || t('title')}</h1>
          {user.current_jlpt_level && <span aria-label={`${t('currentLevel')}: ${user.current_jlpt_level}`} className="rounded-full bg-[color:var(--accent)] px-2.5 py-0.5 text-xs font-bold text-[color:var(--text)]">{user.current_jlpt_level}</span>}
        </div>
        <p className="break-all text-sm text-[color:var(--text-muted)]">{user.email}</p>
        <p className="text-xs text-[color:var(--text-muted)]">{t('redesign.memberFrom', { date: memberSince })}</p>
        <button type="button" onClick={onEditAvatar} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[color:var(--primary)] hover:bg-[color:var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]">
          <Pencil size={14} aria-hidden="true" />
          {t('avatar.edit')}
        </button>
        {!!pinnedBadges.length && <ul aria-label={t('badges.pinnedList')} className="flex flex-wrap gap-1.5 pt-1">
          {pinnedBadges.map(badge => {
            const label = t('badges.openPinned', { name: t(badge.name_key), tier: t(`badges.tiers.${badge.tier}`) })
            return <li key={badgeKey(badge)}><button type="button" aria-label={label} title={label} onClick={onBadges}
              className="rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]">
              <AchievementBadgeSymbol badge={badge} size={40} />
            </button></li>
          })}
        </ul>}
      </div>
    </div>
    <dl className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
      {stats.map(({ label, value, icon: Icon }) => <div key={label} className="flex min-w-0 flex-col items-start gap-1 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-2 py-2.5 sm:px-3">
        <Icon aria-hidden="true" className="text-[color:var(--primary)]" size={17} />
        <dt className="text-[0.6875rem] font-medium leading-tight text-[color:var(--text-muted)] sm:text-xs">{label}</dt>
        <dd className="mt-auto break-words text-sm font-bold tabular-nums leading-tight sm:text-lg">{value}</dd>
      </div>)}
    </dl>
  </header>
}
