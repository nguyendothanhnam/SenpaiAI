import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ClipboardList } from 'lucide-react'
import { useState } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { learningAPI, mistakeSkills, type MistakeSkill } from '../services/learning'
import { appCalendarDate } from '../utils/profileCalendar'

const pageSize = 12
const control = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] hover:bg-[color:var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)] disabled:opacity-50'
const pill = `${control} rounded-full aria-pressed:border-[color:var(--primary)] aria-pressed:bg-[color:var(--accent)]`
const muted = 'text-sm leading-relaxed text-[color:var(--text-muted)]'

export default function MistakeNotebook() {
  const { user } = useAuth()
  const { t, i18n } = useTranslation('studyHome')
  const { t: common } = useTranslation('common')
  const [params, setParams] = useSearchParams()
  const pending = params.get('pending') === '1'
  const skill = mistakeSkills.find(value => value === params.get('skill'))
  const [offset, setOffset] = useState(0)
  const account = user?.id
  const query = useQuery(['learning', account, 'mistakes', skill, pending, offset, pageSize],
    () => learningAPI.mistakes(skill, pending, offset, pageSize), { enabled: Boolean(account), retry: false })
  const data = query.data
  const skills = [undefined, ...mistakeSkills]
  const skillName = (value: string) => common(`learning.skills.${value}`)

  function filter(nextSkill: MistakeSkill | undefined, nextPending: boolean) {
    setOffset(0)
    const next = new URLSearchParams()
    if (nextSkill) next.set('skill', nextSkill)
    if (nextPending) next.set('pending', '1')
    setParams(next, { replace: true })
  }

  function formatDate(value: string) {
    const day = appCalendarDate(new Date(value))
    return day
      ? new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
      : '—'
  }

  return <section className="mx-auto max-w-5xl space-y-5 pb-6 text-[color:var(--text)] sm:space-y-6">
    <header className="theme-card space-y-3 rounded-3xl p-5 sm:p-7">
      <Link to="/today" className={control}><ArrowLeft size={16} aria-hidden="true" />{t('title')}</Link>
      <h1 className="flex flex-wrap items-center gap-2 font-heading text-3xl font-extrabold tracking-tight">
        <ClipboardList size={25} className="text-[color:var(--primary)]" aria-hidden="true" />{t('notebook.title')}
      </h1>
      <p className={muted}>{t('notebook.intro')}</p>
    </header>

    <div className="theme-card space-y-3 rounded-2xl p-4">
      <div role="group" aria-label={t('notebook.skillFilter')} className="flex flex-wrap gap-2">
        {skills.map(value => <button type="button" key={value || 'all'} className={pill} aria-pressed={skill === value}
          onClick={() => filter(value, pending)}>{value ? skillName(value) : t('notebook.allSkills')}</button>)}
      </div>
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={pending} onChange={event => filter(skill, event.target.checked)} className="size-4 accent-[color:var(--primary)]" />
        {t('notebook.pendingOnly')}
      </label>
    </div>

    {query.isLoading && <p role="status" className={muted}>{t('loading')}</p>}
    {query.isError && <div className="theme-card flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4">
      <p role="alert" className={muted}>{t('notebook.error')}</p>
      <button type="button" className={control} disabled={query.isFetching} onClick={() => void query.refetch()}>{t('retry')}</button>
    </div>}
    {data && <>
      <p role="status" className={muted}>{t('notebook.total', { count: data.total })}</p>
      {data.coverage.partial && <p className={muted}>{common('learning.partialData')}</p>}
      {!data.total ? <div className="theme-card space-y-3 rounded-2xl p-5">
        <BookOpen size={22} className="text-[color:var(--primary)]" aria-hidden="true" />
        <p>{t(pending || skill ? 'notebook.emptyFilter' : 'notebook.empty')}</p>
        {pending || skill
          ? <button type="button" className={control} onClick={() => filter(undefined, false)}>{t('notebook.clearFilters')}</button>
          : <Link to="/daily" className={control}>{t('steps.daily.title')}<ArrowRight size={16} aria-hidden="true" /></Link>}
      </div> : <ul className="theme-card divide-y divide-[color:var(--border)] rounded-2xl px-4 sm:px-5">
        {data.items.map(item => <li key={item.id} className="grid min-w-0 items-center gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-[color:var(--accent)] px-2 py-1">{skillName(item.skill)}</span>
              {item.level && <span>{item.level}</span>}
              <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--border)] px-2 py-1">
                {!item.needs_review && <CheckCircle2 size={13} aria-hidden="true" />}{t(item.needs_review ? 'notebook.needsReview' : 'notebook.corrected')}
              </span>
            </div>
            <h2 className="mt-1.5 break-words font-bold">{item.label || skillName(item.skill)}</h2>
            <p className={muted}>{t('notebook.wrong', { count: item.wrong_count })} · {t('notebook.lastWrong', { date: formatDate(item.last_wrong_at) })}</p>
          </div>
          <Link to={item.href} className={`${control} justify-self-start`} aria-label={t('actionFor', { action: t('review'), title: item.label || skillName(item.skill) })}>
            {t('review')}<ArrowRight size={16} aria-hidden="true" />
          </Link>
        </li>)}
      </ul>}
      {(offset > 0 || data.has_more) && <nav className="flex flex-wrap items-center gap-2" aria-label={t('notebook.pagination')}>
        <button type="button" className={control} disabled={offset === 0 || query.isFetching} onClick={() => setOffset(current => Math.max(0, current - pageSize))}>{t('notebook.previous')}</button>
        <span className={muted}>{t('notebook.page', { page: offset / pageSize + 1 })}</span>
        <button type="button" className={control} disabled={!data.has_more || query.isFetching} onClick={() => setOffset(current => current + pageSize)}>{t('notebook.next')}</button>
      </nav>}
    </>}
  </section>
}
