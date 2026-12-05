import { useEffect, useRef, useState } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { api, kanjiRecognitionAPI } from '../../services/api'
import KanjiCanvas from './KanjiCanvas'
import KanjiLookupDialog from './KanjiLookupDialog'

export default function UnknownKanjiLookup() {
  const { t } = useTranslation('common')
  const canvas = useRef(null)
  const pending = useRef(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  const [mode,setMode] = useState('meaning'), [search,setSearch] = useState(''), [level,setLevel] = useState('all')
  const [count,setCount] = useState(''), [component,setComponent] = useState(''), [selected,setSelected] = useState(null)
  const [predictions,setPredictions] = useState([]), [busy,setBusy] = useState(false), [error,setError] = useState('')
  const params = { jlpt:level, search, search_mode:mode, stroke_count:count || undefined, component:component || undefined, limit:80 }
  const results = useQuery(['kanji-unknown',params], () => api.get('/kanji/list',{params}).then(r=>r.data), { keepPreviousData:true })
  const filters = useQuery('kanji-lookup-filters',()=>api.get('/kanji/lookup-filters').then(r=>r.data))
  const recognize = async () => {
    if (canvas.current?.isEmpty() || busy) return
    const request = new AbortController(); pending.current=request
    setBusy(true);setError('');setPredictions([])
    try {
      const { data } = await kanjiRecognitionAPI.recognize({ image_data:canvas.current.getImage(),strokes:canvas.current.getStrokes(),lookup_mode:true,
        jlpt_level:level==='all'?undefined:level, expected_strokes:count?Number(count):undefined },request.signal)
      if (request.signal.aborted) return
      setPredictions(data.predictions || [])
      if (!data.predictions?.length)setError(t('kanjiSearch.empty'))
    } catch { if(!request.signal.aborted)setError(t('kanjiSearch.error')) }
    finally { if(pending.current===request){pending.current=null;setBusy(false)} }
  }
  const invalidate = () => { pending.current?.abort();pending.current=null;setBusy(false);setPredictions([]);setError('') }
  const field = 'min-h-[44px] min-w-0 rounded-xl border border-[color:var(--border)] bg-[color:var(--card)] px-3 py-2 text-[color:var(--text)]'
  return <section className="space-y-4">
    <h2 className="text-xl font-bold">{t('kanjiSearch.title')}</h2><p className="text-sm text-[color:var(--text-muted)]">{t('kanjiSearch.help')}</p>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1">{t('kanjiSearch.mode')}<select className={field} value={mode} onChange={e=>setMode(e.target.value)}>{['meaning','reading','all'].map(value=><option key={value} value={value}>{t(`kanjiSearch.${value}`)}</option>)}</select></label>
      <label className="grid gap-1">{t('kanjiSearch.level')}<select className={field} value={level} onChange={e=>{invalidate();setLevel(e.target.value)}}>{['all','N5','N4','N3','N2','N1'].map(value=><option key={value} value={value}>{value==='all'?t('kanjiSearch.any'):value}</option>)}</select></label>
      <label className="grid gap-1">{t('kanjiSearch.strokes')}<input className={field} type="number" min="1" max="50" value={count} onChange={e=>{invalidate();setCount(e.target.value?String(Math.min(50,Math.max(1,Math.floor(Number(e.target.value))))):'')}} /></label>
    </div>
    <label className="grid gap-1">{t('kanjiSearch.query')}<input className={field} value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('kanjiSearch.queryHint')} /></label>
    <details><summary className="cursor-pointer py-2">{t('kanjiSearch.components')}</summary><p className="text-sm text-[color:var(--text-muted)]">{t('kanjiSearch.componentHint')}</p>
      {filters.isError&&<p role="alert">{t('kanjiSearch.error')}</p>}
      <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-y-auto"><button type="button" className={field} onClick={()=>setComponent('')}>{t('kanjiSearch.any')}</button>{filters.data?.components.map(row=><button type="button" key={row.value} aria-pressed={component===row.value} className={`${field} ${component===row.value?'ring-2 ring-[color:var(--primary)]':''}`} onClick={()=>setComponent(component===row.value?'':row.value)}>{row.value} · {row.count}</button>)}</div>
      <a className="text-xs underline" href="https://kanjivg.tagaini.net/" target="_blank" rel="noreferrer">KanjiVG · CC BY-SA 3.0</a>
    </details>
    <div className="grid gap-4 lg:grid-cols-2"><div><KanjiCanvas ref={canvas} mode="free" disabled={busy} onRecognize={recognize} onStrokeChange={invalidate} /><p className="mt-3 text-sm text-[color:var(--text-muted)]">{t('kanjiSearch.limits')}</p></div>
      <div className="space-y-3"><h3 className="font-bold">{t('kanjiSearch.candidates')}</h3><p className="text-sm">{t('kanjiSearch.scoreHint')}</p>{busy&&<p role="status">{t('kanjiSearch.loading')}</p>}{error&&<p role="alert">{error}</p>}
      {predictions.map(row=><button className={`${field} flex w-full items-center gap-4 text-left`} type="button" key={row.kanji} onClick={()=>setSelected(row.kanji)}><span className="text-4xl">{row.kanji}</span><span>{row.meaning}<br/>{t('kanjiSearch.score',{score:Math.round(row.confidence*100)})} · {row.jlpt}</span></button>)}
      <h3 className="font-bold">{t('kanjiSearch.matches',{count:results.data?.total||0})}</h3>{results.isError&&<p role="alert">{t('kanjiSearch.error')}</p>}<div className="grid max-h-96 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">{results.data?.items.map(row=><button className={`${field} text-center`} type="button" key={row.kanji} onClick={()=>setSelected(row.kanji)}><span className="block text-4xl">{row.kanji}</span><span className="text-sm">{row.meaning_vi||row.meaning} · {row.stroke_count} · {row.jlpt}</span></button>)}</div>
      {!results.isLoading&&!results.data?.items.length&&<p>{t('kanjiSearch.empty')}</p>}<p className="text-xs text-[color:var(--text-muted)]">{t('kanjiSearch.refine')}</p></div></div>
    {selected&&<KanjiLookupDialog kanji={selected} onClose={()=>setSelected(null)} />}
  </section>
}
