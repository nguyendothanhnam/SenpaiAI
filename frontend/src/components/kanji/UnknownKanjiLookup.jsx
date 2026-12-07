import { useEffect, useRef, useState } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { api, kanjiRecognitionAPI } from '../../services/api'
import KanjiCanvas from './KanjiCanvas'
import KanjiLookupDialog from './KanjiLookupDialog'

export default function UnknownKanjiLookup({ onSelect } = {}) {
  const { t } = useTranslation('common')
  const canvas = useRef(null), pending = useRef(null)
  const [selected, setSelected] = useState(null)
  const [result, setResult] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const model = useQuery('kanji-cnn-model', () => api.get('/kanji/model-info').then(r => r.data), { staleTime: 60000 })
  useEffect(() => () => pending.current?.abort(), [])
  const invalidate = () => {
    pending.current?.abort(); pending.current = null
    setBusy(false); setResult(null); setSelected(null); setError('')
  }
  const recognize = async () => {
    if (canvas.current?.isEmpty() || pending.current) return
    const request = new AbortController(); pending.current = request
    setBusy(true); setError(''); setResult(null)
    try {
      const { data } = await kanjiRecognitionAPI.recognize({ image_data: canvas.current.getImage(), cnn_only: true }, request.signal)
      if (request.signal.aborted) return
      // Older servers can ignore unknown fields. Never mislabel their ranking.
      if (data.score_kind !== 'cnn_score' || data.engine !== 'kanji-cnn-v1') {
        setError(t('kanjiCnn.unavailable')); return
      }
      if (!data.success || !data.predictions?.length) { setError(t('kanjiCnn.failed')); return }
      setResult(data)
    } catch { if (!request.signal.aborted) setError(t('kanjiCnn.failed')) }
    finally { if (pending.current === request) { pending.current = null; setBusy(false) } }
  }
  return <section className="space-y-4" aria-label={t('kanjiCnn.title')}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">{t('kanjiCnn.title')}</h2><span className="rounded-full bg-[color:var(--accent)] px-3 py-1 text-xs font-semibold text-[color:var(--text)]">{t('kanjiCnn.badge')}</span></div>
    <ol className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[color:var(--text-muted)]">{['writeStep','recognizeStep','chooseStep'].map((key,index)=><li key={key} className="flex items-center gap-2"><span className="grid h-6 w-6 place-items-center rounded-full bg-[color:var(--accent)] font-bold text-[color:var(--text)]">{index+1}</span>{t(`kanjiCnn.${key}`)}</li>)}</ol>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,.9fr)]">
      <KanjiCanvas ref={canvas} mode="free" compact processing={busy} disabled={busy || !model.data?.available} onRecognize={recognize} onStrokeChange={invalidate} />
      <div className="min-w-0 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-4 text-[color:var(--text)] sm:p-5" aria-busy={busy}>
        <h3 className="font-bold">{t('kanjiCnn.candidates')}</h3>
        <p className="mt-1 text-sm text-[color:var(--text-muted)]">{onSelect ? t('kanjiCnn.insertHint') : t('kanjiCnn.chooseHint')}</p>
        {model.isLoading && <p className="mt-3" role="status">{t('kanjiCnn.modelLoading')}</p>}
        {(model.isError || (model.data && !model.data.available)) && <div className="mt-3" role="alert"><p>{t('kanjiCnn.unavailable')}</p><button type="button" className="mt-2 min-h-[44px] underline" onClick={() => model.refetch()}>{t('kanjiCnn.retry')}</button></div>}
        <div className="mt-4 space-y-2" aria-live="polite">
          {busy && <p role="status">{t('kanjiSearch.loading')}</p>}
          {error && <p role="alert">{error}</p>}
          {!busy && !error && !result && <div className="grid min-h-[220px] place-content-center gap-3 rounded-xl border border-dashed border-[color:var(--border)] p-5 text-center text-[color:var(--text-muted)]"><span aria-hidden="true" className="text-5xl opacity-30">字</span><p className="max-w-xs text-sm">{t('kanjiCnn.empty')}</p></div>}
          {result?.low_confidence && <p className="rounded-xl bg-[color:var(--accent)] p-3 text-sm">{t('kanjiCnn.lowShort')}</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{result?.predictions.map((row, index) => <button className="group flex min-h-[136px] min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg)] p-3 text-center transition hover:border-[color:var(--primary)] hover:bg-[color:var(--accent)] focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]" type="button" key={row.kanji} aria-label={t('kanjiCnn.candidateLabel',{character:row.kanji,rank:index+1})} onClick={() => onSelect ? onSelect(row.kanji) : setSelected(row.kanji)}>
            <span className="text-[48px] leading-none">{row.kanji}</span>
            <span className="max-w-full text-xs text-[color:var(--text-muted)]">{t('kanjiCnn.score', { score: Math.round(row.confidence * 100) })}</span>
            <span className="text-xs font-semibold text-[color:var(--primary)]">{t(onSelect ? 'kanjiCnn.insert' : 'kanjiCnn.view')}</span>
          </button>)}</div>
        </div>
        <details className="mt-4 border-t border-[color:var(--border)] pt-3 text-xs text-[color:var(--text-muted)]"><summary className="cursor-pointer py-2 font-semibold">{t('kanjiCnn.about')}</summary><p className="mt-2">{t('kanjiCnn.hint')}</p>{model.data?.available && <p className="mt-2">{t('kanjiCnn.coverage', { count: model.data.classes_count, levels: model.data.supported_jlpt.join(', ') })}</p>}<p className="mt-2">{t('kanjiCnn.privacy')}</p></details>
      </div>
    </div>
    {selected && <KanjiLookupDialog kanji={selected} onClose={() => setSelected(null)} />}
  </section>
}
