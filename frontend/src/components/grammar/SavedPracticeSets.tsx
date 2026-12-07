import { useState } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { grammarPracticeAPI, type GeneratedSet } from '../../services/api'
import { useAuth } from '../../services/auth'
import PracticeReport from './PracticeReport'

export default function SavedPracticeSets({ onPlay, onResume }: { onPlay: (set: GeneratedSet) => void; onResume: (id: number) => void }) {
  const { t } = useTranslation('common')
  const { user } = useAuth()
  const [offset,setOffset] = useState(0)
  const query = useQuery(['grammarGeneratedSets', user?.id,offset], () => grammarPracticeAPI.sets(offset).then(r => r.data))
  const [names, setNames] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const mutate = async (work: () => Promise<unknown>) => { setBusy(true); setError(false); try { await work(); await query.refetch() } catch { setError(true) } finally { setBusy(false) } }
  return <section className="theme-card space-y-3 rounded-2xl p-4"><h2 className="font-bold">{t('practiceC.saved')}</h2>
    {(query.isError || error) && <p role="alert">{t('practiceC.error')}</p>}
    <div className="max-h-96 space-y-3 overflow-y-auto">{query.data?.items.map(row => <article className="space-y-2 rounded-xl border border-[color:var(--border)] p-3" key={row.id}>
      <label className="block text-sm">{t('practiceC.name')}<input maxLength={120} className="input w-full" value={names[row.id] ?? row.title} onChange={e => setNames({ ...names, [row.id]: e.target.value })} /></label>
      <p>{row.jlpt_level} · {row.count}</p><div className="flex flex-wrap gap-2">
        <button className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50" disabled={busy || !(names[row.id] ?? row.title).trim()} onClick={() => void mutate(() => grammarPracticeAPI.renameSet(row.id, names[row.id] ?? row.title))}>{t('practiceC.rename')}</button>
        <button className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[color:var(--primary)] px-4 py-2 text-sm font-bold text-[color:var(--primary-contrast)] disabled:opacity-50" disabled={busy} onClick={() => onPlay(row)}>{t('practiceC.replay')}</button>
        {row.resume_session_id && <button className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50" disabled={busy} onClick={() => onResume(row.resume_session_id!)}>{t('practiceC.resume')}</button>}
        <button className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50" disabled={busy} onClick={() => void mutate(() => grammarPracticeAPI.deleteSet(row.id))}>{t('practiceC.delete')}</button>
      </div><PracticeReport generation={row.report} /></article>)}</div>
    {!!query.data && query.data.total>20 && <div className="flex flex-wrap items-center gap-3"><button className="min-h-11 rounded-xl border border-[color:var(--border)] px-3" disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-20))}>{t('grammarLessons.ui.previous')}</button><span>{offset+1}–{Math.min(offset+20,query.data.total)}/{query.data.total}</span><button className="min-h-11 rounded-xl border border-[color:var(--border)] px-3" disabled={offset+20>=query.data.total} onClick={()=>setOffset(offset+20)}>{t('grammarLessons.ui.nextPage')}</button></div>}
  </section>
}
