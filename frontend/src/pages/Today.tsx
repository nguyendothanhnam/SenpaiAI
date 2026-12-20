import { ArrowRight, BookOpen, CalendarCheck, CheckCircle2, ClipboardList, Layers, Target } from 'lucide-react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { dailyContentUnavailable, readDailyTask, todayKey, todaySteps } from '../features/learning/today'
import { useAuth } from '../services/auth'
import { flashcardsAPI } from '../services/flashcards'
import { learningAPI } from '../services/learning'
import { appCalendarDate } from '../utils/profileCalendar'

const icons = { daily: CalendarCheck, flashcards: Layers, mistakes: ClipboardList, practice: BookOpen }
const link = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 text-sm font-bold text-[color:var(--text)] hover:bg-[color:var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]'
const muted = 'text-sm leading-relaxed text-[color:var(--text-muted)]'

export default function Today() {
  const { user } = useAuth()
  const { t, i18n } = useTranslation('studyHome')
  const { t: common } = useTranslation('common')
  const account = user?.id
  const daily = useQuery(todayKey(account), readDailyTask, { enabled: !!account, retry: false, refetchOnMount: 'always' })
  const flashcards = useQuery(['flashcards', account, 'stats'], flashcardsAPI.stats, { enabled: !!account, retry: false, refetchOnMount: 'always' })
  const overview = useQuery(['learning', account, 'overview'], learningAPI.overview, { enabled: !!account, retry: false })
  const mistakes = useQuery(['learning', account, 'mistakes', undefined, true, 0, 1], () => learningAPI.mistakes(undefined, true, 0, 1), { enabled: !!account, retry: false })
  const unavailable = dailyContentUnavailable(daily.error)
  const failed = [flashcards, overview, mistakes].filter(query => query.isError)
  const dailyFailed = daily.isError && !unavailable
  const waiting = [daily, flashcards, overview, mistakes].some(query => query.isLoading)
  const fetching = [daily, flashcards, overview, mistakes].some(query => query.isFetching)
  const steps = todaySteps(daily.isError ? undefined : daily.data, flashcards.data?.due_today, mistakes.data, overview.data?.actions)
  const goal = overview.data?.weekly_goal
  const date = daily.data?.date || appCalendarDate()
  const dateLabel = date && new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'full', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`))
  const reviewLink = mistakes.data?.total ? '/mistakes?pending=1' : '/mistakes'
  const skillLabel = (skill: string) => common(`learning.skills.${skill}`)

  return <section className="mx-auto max-w-6xl space-y-5 pb-6 text-[color:var(--text)] sm:space-y-6">
    <header className="theme-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-5 sm:p-7">
      <div>
        {dateLabel && <p className={muted}><time dateTime={date}>{dateLabel}</time></p>}
        <h1 className="mt-1 font-heading text-3xl font-extrabold tracking-tight sm:text-4xl">{t('title')}</h1>
        <p className="mt-2 max-w-xl text-[color:var(--text-muted)]">{t('intro')}</p>
      </div>
      <Link to={reviewLink} className={link}><ClipboardList size={17} aria-hidden="true" />{t('notebook.title')}</Link>
    </header>

    {(dailyFailed || failed.length > 0) && <div className="theme-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
      <p role="alert" className={muted}>{t('partialError')}</p>
      <button type="button" className={link} disabled={fetching} onClick={() => {
        if (dailyFailed) void daily.refetch()
        failed.forEach(query => { void query.refetch() })
      }}>{t(fetching ? 'loading' : 'retry')}</button>
    </div>}
    {unavailable && <p className={muted}>{t('dailyUnavailable')}</p>}
    {waiting && <p role="status" className={muted}>{t('loading')}</p>}

    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      {!waiting && <section aria-labelledby="today-plan" className="space-y-3">
        <h2 id="today-plan" className="text-xl font-bold">{t('plan')}</h2>
        <ul className="space-y-3">{steps.map(step => {
          const Icon = icons[step.id]
          const completed = step.id === 'daily' && step.completed
          const title = step.id === 'practice' && step.skill
            ? t('steps.skill', { skill: skillLabel(step.skill) }) : t(`steps.${step.id}.title`)
          let description: string
          let action = t('open')
          if (step.id === 'daily') {
            description = t('steps.daily.progress', { answered: step.answered, total: step.total })
            action = t(completed ? 'steps.daily.result' : step.started ? 'steps.daily.resume' : step.readyToSubmit ? 'steps.daily.finish' : 'steps.daily.start')
          } else if (step.id === 'flashcards') {
            description = t('steps.flashcards.due', { count: step.count })
            action = t('review')
          } else if (step.id === 'mistakes') {
            description = t('steps.mistakes.pending', { count: step.count, skill: skillLabel(step.item.skill) })
            action = t('review')
          } else {
            description = t(step.reason === 'weakest_skill' ? 'steps.practice.weakest' : 'steps.practice.build')
          }
          return <li key={step.id} className="theme-card grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-2xl p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:p-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[color:var(--accent)] text-[color:var(--text)]">{completed ? <CheckCircle2 size={20} aria-hidden="true" /> : <Icon size={20} aria-hidden="true" />}</span>
            <div className="min-w-0">
              <h3 className="font-bold">{title}{completed && <span className="ml-2 inline-block rounded-full bg-[color:var(--accent)] px-2 py-0.5 align-middle text-xs">{t('completed')}</span>}</h3>
              <p className={muted}>{description}</p>
            </div>
            <Link to={step.href} className={`${link} col-start-2 justify-self-start sm:col-start-3`} aria-label={t('actionFor', { action, title })}>
              {action}<ArrowRight size={16} aria-hidden="true" />
            </Link>
          </li>
        })}</ul>
      </section>}

      <aside className="space-y-3">
        <h2 className="text-xl font-bold">{t('week.title')}</h2>
        <div className="theme-card space-y-4 rounded-2xl p-4 sm:p-5">
          {goal && <dl className="space-y-3">
            {[
              { label: t('week.days'), current: goal.completed_days, target: goal.study_days },
              { label: t('week.lessons'), current: goal.completed_lessons, target: goal.lessons },
            ].map(row => <div key={row.label}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><dt>{row.label}</dt><dd className="font-bold tabular-nums">{row.current}/{row.target}</dd></div>
              <progress value={Math.min(row.current, row.target)} max={row.target} aria-label={row.label}
                className="mt-1 block h-2 w-full appearance-none overflow-hidden rounded-full bg-[color:var(--accent)] [&::-moz-progress-bar]:bg-[color:var(--primary)] [&::-webkit-progress-bar]:bg-[color:var(--accent)] [&::-webkit-progress-value]:bg-[color:var(--primary)]" />
            </div>)}
          </dl>}
          <Link to="/analytics" className={link}><Target size={16} aria-hidden="true" />{t('week.open')}</Link>
        </div>
      </aside>
    </div>
  </section>
}
