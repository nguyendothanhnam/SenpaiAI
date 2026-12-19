import { ArrowRight, ClipboardList, GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { placementAPI } from '../../services/placement'
import { getErrorMessage } from '../../utils/getErrorMessage'
import { comparableAttempts } from '../../utils/placementDefaults'
import { SkillBars } from '../placement/PlacementResults'

export default function TestHistoryTab({ account, level }: { account: number; level: string }) {
  const { t, i18n } = useTranslation('placement')
  const { t: profile } = useTranslation('profile')
  const summary = useQuery(['placement', 'summary', account], () => placementAPI.summary().then(res => res.data))
  const data = summary.data
  const attempts = data?.history || []
  const trend = comparableAttempts(attempts)
  const scores = data?.skill_scores || {}
  const hasSkills = Object.keys(scores).length > 0
  const displayedLevel = data ? data.manual_level || data.current_estimated_level || t('unassessed') : level || '—'
  const format = (value: string, withTime = false) => {
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return '—'
    return withTime ? date.toLocaleString(i18n.resolvedLanguage) : date.toLocaleDateString(i18n.resolvedLanguage)
  }

  return <div className="space-y-4">
    <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--accent)] p-4 sm:p-5" aria-labelledby="profile-retake-title">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[color:var(--card)] text-[color:var(--primary)]"><ClipboardList size={22} aria-hidden="true" /></span>
      <div className="min-w-[10rem] flex-1">
        <h2 id="profile-retake-title" className="font-bold">{t('title')}</h2>
        <p className="mt-0.5 text-sm text-[color:var(--text-muted)]">{t('entry')}</p>
      </div>
      <Link to="/placement" className="btn min-h-11 gap-2 rounded-xl bg-[color:color-mix(in_srgb,var(--primary)_76%,var(--text))] px-4 text-[color:var(--primary-contrast)] hover:bg-[color:color-mix(in_srgb,var(--primary)_66%,var(--text))]">{t('profileRetake')}<ArrowRight size={16} aria-hidden="true" /></Link>
    </section>

    {summary.isLoading && <p role="status" className="px-2 text-sm text-[color:var(--text-muted)]">{t('loading')}</p>}
    {summary.isError && <div className="theme-card rounded-2xl p-4 text-sm">
      <p role="alert">{getErrorMessage(summary.error)}</p>
      <button type="button" className="btn btn-outline mt-2 min-h-11" disabled={summary.isFetching} onClick={() => void summary.refetch()}>{t('retry')}</button>
    </div>}

    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section className="theme-card min-w-0 rounded-2xl p-4 sm:p-5" aria-labelledby="profile-level-title">
        <div className="flex items-center gap-2">
          <GraduationCap size={18} className="shrink-0 text-[color:var(--primary)]" aria-hidden="true" />
          <h2 id="profile-level-title" className="font-bold">{t('profileTitle')}</h2>
        </div>
        <p className="mt-2 font-heading text-4xl font-bold leading-tight">{displayedLevel}</p>
        {data?.source && <p className="mt-2 text-sm text-[color:var(--text-muted)]">{t('profileSource', { source: t(`sources.${data.source}`, { defaultValue: '—' }) })}</p>}
        {data && <p className="mt-1 text-sm text-[color:var(--text-muted)]">{t('lastAssessment', { date: data.last_assessed_at ? format(data.last_assessed_at, true) : '—' })}</p>}
        <p className="mt-3 border-t border-[color:var(--border)] pt-3 text-xs leading-relaxed text-[color:var(--text-muted)]">{t('disclaimer')}</p>
        {(hasSkills || trend.length > 1) && <details className="mt-2">
          <summary className="cursor-pointer rounded-lg py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]">{profile('redesign.assessmentDetail')}</summary>
          {hasSkills && <SkillBars scores={scores} />}
          {trend.length > 1 && <figure className="mt-3 space-y-2 text-xs">
            <figcaption className="font-semibold">{t('trendTitle', { level: trend[0].selected_level })}</figcaption>
            {trend.map(row => <div key={row.id} className="grid grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-2">
              <span>{format(row.completed_at)}</span><progress aria-label={format(row.completed_at)} className="h-2 w-full accent-[color:var(--primary)]" value={row.total_score || 0} max={100} /><span>{row.total_score}/100</span>
            </div>)}
            <p className="text-[color:var(--text-muted)]">{t('trendNote')}</p>
          </figure>}
        </details>}
      </section>
      <section className="theme-card min-w-0 rounded-2xl p-4 sm:p-5" aria-labelledby="profile-recent-title">
        <h2 id="profile-recent-title" className="font-bold">{t('history')}</h2>
        {data && !attempts.length && <p className="mt-2 text-sm text-[color:var(--text-muted)]">{t('noAssessments')}</p>}
        {attempts.length > 0 && <ol className="mt-2 divide-y divide-[color:var(--border)]">
          {attempts.map(row => <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2.5 sm:gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{t(row.mode === 'confirmation' ? 'modeConfirmationShort' : row.mode === 'legacy' ? 'legacySession' : 'modeAdaptiveShort')}{row.selected_level && ` · ${row.selected_level}`}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[color:var(--text-muted)]">
                <time dateTime={row.completed_at}>{format(row.completed_at)}</time>
                <span className={`rounded-full px-2 py-0.5 ${row.confirmed_at ? 'bg-[color:var(--accent)] font-medium text-[color:var(--text)]' : 'border border-[color:var(--border)]'}`}>{row.confirmed_at ? t('confirmed') : profile('redesign.unconfirmed')}</span>
                {(row.is_demo || !row.estimated_level || row.estimated_level !== row.selected_level) && <span>{row.is_demo ? t('insufficientEvidence') : row.estimated_level || t('insufficientEvidence')}</span>}
              </div>
            </div>
            <span className="rounded-lg bg-[color:var(--bg-elevated)] px-2.5 py-1.5 text-sm font-bold tabular-nums">{row.total_score == null ? '—' : `${row.total_score}/100`}</span>
          </li>)}
        </ol>}
      </section>
    </div>
  </div>
}
