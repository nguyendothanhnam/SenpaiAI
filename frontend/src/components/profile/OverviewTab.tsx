import { ArrowRight, BookOpen, CalendarDays, Coins, Flame, GraduationCap, MessageCircle, Target } from 'lucide-react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { dailyAPI, type RewardsMe } from '../../services/api'
import { appCalendarDate } from '../../utils/profileCalendar'
import ActivityCalendar from './ActivityCalendar'
import PetStatusWidget from './PetStatusWidget'

const shortcutClass = 'flex min-w-0 items-start gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-3 text-left text-sm font-semibold hover:bg-[color:var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]'

export default function OverviewTab({ account, level, rewards, onLevel, onGoals }: {
  account: number; level: string; rewards?: RewardsMe; onLevel: () => void; onGoals: () => void
}) {
  const { t } = useTranslation('profile')
  const { t: common } = useTranslation('common')
  const history = useQuery(['daily', 'history', account, 30], async () => {
    const response = await dailyAPI.getHistory(30)
    return { entries: response.data, serverDate: response.headers.date ? appCalendarDate(new Date(response.headers.date)) : undefined }
  }, { retry: 1 })
  const stats = [
    { label: t('pointsBalance'), value: rewards ? common('currency.amount', { amount: rewards.points_balance }) : '—', icon: Coins },
    { label: t('currentStreak'), value: t('redesign.streakDays', { count: rewards?.current_streak ?? 0 }), icon: Flame },
    { label: t('longestStreak'), value: t('redesign.streakDays', { count: rewards?.longest_streak ?? 0 }), icon: CalendarDays },
  ]

  return <div className="space-y-4">
    <PetStatusWidget account={account} />
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <section className="theme-card min-w-0 rounded-2xl p-4 sm:p-5" aria-labelledby="profile-rewards-title">
        <h2 id="profile-rewards-title" className="text-lg font-bold">{t('rewards')}</h2>
        <dl className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
          {stats.map(({ label, value, icon: Icon }) => <div key={label} className="min-w-0 rounded-xl bg-[color:var(--accent)] px-2 py-2 sm:p-2.5">
            <Icon size={16} className="mb-1 text-[color:var(--primary)]" aria-hidden="true" />
            <dt className="text-[0.6875rem] font-medium leading-tight text-[color:var(--text-muted)] sm:text-xs">{label}</dt>
            <dd className="mt-1 break-words text-sm font-bold tabular-nums leading-tight sm:text-base">{value}</dd>
          </div>)}
        </dl>
        <h3 className="mb-2 mt-4 text-sm font-bold">{t('calendar')}</h3>
        {history.isLoading ? <p role="status" className="text-sm text-[color:var(--text-muted)]">{t('calendarLoading')}</p>
          : history.isError ? <div className="text-sm text-[color:var(--text-muted)]">
            <p role="alert">{t('calendarError')}</p>
            <button type="button" className="min-h-11 font-semibold text-[color:var(--text)] underline" disabled={history.isFetching} onClick={() => void history.refetch()}>{t('calendarRetry')}</button>
          </div> : <ActivityCalendar endDate={history.data?.serverDate || appCalendarDate()} history={history.data?.entries || []} />}
      </section>
      <section className="theme-card min-w-0 rounded-2xl p-4 sm:p-5" aria-labelledby="profile-progress-title">
        <h2 id="profile-progress-title" className="text-lg font-bold">{t('progress')}</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className={shortcutClass} onClick={onLevel}>
            <GraduationCap size={17} aria-hidden="true" className="shrink-0 text-[color:var(--primary)]" />
            <span className="min-w-0">{t('currentLevel')}<span className="mt-1 block text-xs font-normal text-[color:var(--text-muted)]">{level || common('notAvailable')}</span></span>
          </button>
          <button type="button" className={shortcutClass} onClick={onGoals}>
            <Target size={17} aria-hidden="true" className="shrink-0 text-[color:var(--primary)]" /><span>{t('learningGoals')}</span>
          </button>
          <Link to="/chat" className={shortcutClass}><MessageCircle size={17} aria-hidden="true" className="shrink-0 text-[color:var(--primary)]" /><span>{t('chatSessions')}</span></Link>
          <Link to="/library" className={shortcutClass}><BookOpen size={17} aria-hidden="true" className="shrink-0 text-[color:var(--primary)]" /><span>{t('studyMaterials')}</span></Link>
        </div>
        <Link to="/analytics" className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-[color:var(--text)] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]">
          {common('learning.title')}<ArrowRight aria-hidden="true" size={17} className="shrink-0 text-[color:var(--primary)]" />
        </Link>
      </section>
    </div>
  </div>
}
