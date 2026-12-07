import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, BookOpen, Search, Volume2 } from 'lucide-react'
import { api } from '../services/api'
import { useAuth } from '../services/auth'
import GrammarTabs from '../components/layout/GrammarTabs'
import GrammarLessonModal from '../components/grammar/GrammarLessonModal'
import GrammarPageJump from '../components/grammar/GrammarPageJump'
import { filterGrammar, grammarLevels, grammarPage, grammarStatuses, pageNumbers, romanization, type GrammarDetail, type GrammarItem, type GrammarStatus } from '../utils/grammarLessons'
import './grammarLessons.css'

export default function GrammarLessons() {
  const { t, i18n } = useTranslation('common')
  const { user } = useAuth()
  const language = i18n.resolvedLanguage?.startsWith('en') ? 'en' : 'vi'
  const { lessonId } = useParams()
  const navigate = useNavigate()
  const storageKey = `grammar-lessons-view:${user?.id || 'guest'}`
  const [stored] = useState(() => { try {return JSON.parse(localStorage.getItem(storageKey)||'{}')} catch {return {}} })
  const [level, setLevel] = useState(stored.level ?? user?.current_jlpt_level ?? 'N5')
  const [status, setStatus] = useState(stored.status || '')
  const [search, setSearch] = useState(stored.search || '')
  const [page, setPage] = useState(Number.isInteger(stored.page)&&stored.page>0?stored.page:1)
  const [loadedKey,setLoadedKey] = useState(storageKey)
  useEffect(()=>{
    let saved: typeof stored = {}
    try {saved=JSON.parse(localStorage.getItem(storageKey)||'{}')} catch { /* Use defaults if storage is unavailable. */ }
    setLevel(saved.level ?? user?.current_jlpt_level ?? 'N5');setStatus(saved.status || '');setSearch(saved.search || '')
    setPage(Number.isInteger(saved.page)&&saved.page>0?saved.page:1)
    setLoadedKey(storageKey)
  },[storageKey,user?.current_jlpt_level])
  useEffect(()=>{if(loadedKey!==storageKey)return;try {localStorage.setItem(storageKey,JSON.stringify({version:3,level,status,search,page}))} catch { /* Storage may be disabled; pagination remains available. */ }},[loadedKey,storageKey,level,status,search,page])
  const [selected, setSelected] = useState<number | null>(null)
  const id = lessonId ? Number(lessonId) : selected
  const cache = useQueryClient()
  const locked = useRef(false)
  const [voice, setVoice] = useState(false)
  useEffect(() => {
    const speech = window.speechSynthesis
    if (!speech) return
    const update = () => setVoice(speech.getVoices().some(value => /^ja(?:-|$)/i.test(value.lang)))
    update(); speech.addEventListener('voiceschanged', update)
    return () => { speech.removeEventListener('voiceschanged', update); speech.cancel() }
  }, [])
  useEffect(() => { window.speechSynthesis?.cancel() }, [id])
  const speak = (text: string) => {
    const speech = window.speechSynthesis
    const japanese = speech?.getVoices().find(value => /^ja(?:-|$)/i.test(value.lang))
    if (!japanese || !text) return
    speech.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'ja-JP'; utterance.voice = japanese
    speech.speak(utterance)
  }
  const list = useQuery(['grammarLessons', user?.id, 'catalog', 'localized-v1', language], async () => {
    const groups = await Promise.all(grammarLevels.map(value => api.get<{ items: GrammarItem[] }>('/grammar-lessons', { params: { level: value, language } })))
    return groups.flatMap(response => response.data.items)
  }, { staleTime: 60000 })
  const detail = useQuery(['grammarLesson', user?.id, id, 'localized-v1', language], () => api.get<GrammarDetail>(`/grammar-lessons/${id}`, {params:{language}}).then(response => response.data), { enabled: id !== null && Number.isInteger(id) && id > 0 })
  const next = useQuery(['grammarLessonNext', user?.id, detail.data?.jlpt_level, 'localized-v1', language], () => api.get<{ lesson: GrammarItem | null }>('/grammar-lessons/next', { params: { level: detail.data!.jlpt_level, language } }).then(response => response.data.lesson), { enabled: !!detail.data })
  const close = useCallback(() => {
    if (locked.current) return
    window.speechSynthesis?.cancel()
    if (lessonId) navigate('/grammar/lessons', { replace: true })
    else setSelected(null)
  }, [lessonId, navigate])
  const save = useMutation(({ id, status }: { id: number; status: GrammarStatus }) => api.put<{ status: GrammarStatus }>(`/grammar-lessons/${id}/progress`, { status }), {
    onSuccess: (response, variables) => {
      cache.setQueryData<GrammarItem[]>(['grammarLessons', user?.id, 'catalog', 'localized-v1', language], old => (old || []).map(item => item.id === variables.id ? { ...item, status: response.data.status } : item))
      const detailKey = ['grammarLesson', user?.id, variables.id, 'localized-v1', language]
      const previous = cache.getQueryData<GrammarDetail>(detailKey)
      if (previous) cache.setQueryData(detailKey, { ...previous, status: response.data.status })
      void cache.invalidateQueries(['grammarLesson']); void cache.invalidateQueries(['grammarLessons']); void cache.invalidateQueries(['grammarLessonNext'])
      locked.current = false; close()
    },
    onSettled: () => { locked.current = false },
  })
  const open = (value: number) => { if (locked.current) return; save.reset(); if (lessonId) navigate(`/grammar/lessons/${value}`, { replace: true }); else setSelected(value) }
  const update = (value: GrammarStatus) => {
    if (locked.current || !id || !detail.data) return
    locked.current = true; save.mutate({ id, status: value })
  }
  const items = list.data || []
  const matching = filterGrammar(items, level, status, search)
  const current = grammarPage(matching, page, 20)
  const levelItems = items.filter(item => !level || item.jlpt_level === level)
  const mastered = levelItems.filter(item => item.status === 'mastered').length
  const percent = levelItems.length ? Math.round(mastered / levelItems.length * 100) : 0
  return <main className="grammar-module mx-auto max-w-5xl space-y-5 px-4 py-6">
    <div className="grammar-top grammar-glass"><GrammarTabs /><div className="grammar-mastery"><div className="flex items-center justify-between gap-4"><strong>{level || t('grammarLessons.all')}</strong><span>{t('grammarLessons.ui.mastery', { mastered, total: levelItems.length })}</span></div><div className="grammar-meter" role="progressbar" aria-label={t('grammarLessons.progress')} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percent}%` }} /></div></div></div>
    <section className="grammar-glass p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap justify-between items-start gap-5"><div><div className="grammar-eyebrow flex items-center gap-2 mb-2"><BookOpen size={15} />{t('grammarLessons.ui.eyebrow')}</div><h1 className="text-xl font-bold">{t('grammarLessons.title')}</h1><p className="grammar-muted mt-2 text-sm max-w-lg">{t('grammarLessons.ui.subtitle')}</p></div></div>
      <div className="grammar-filters"><label className="grammar-search"><span className="sr-only">{t('grammarLessons.ui.search')}</span><Search size={18} aria-hidden="true" /><input type="search" value={search} placeholder={t('grammarLessons.ui.search')} onChange={event => { setSearch(event.target.value); setPage(1) }} /></label><label><span className="sr-only">{t('grammarLessons.level')}</span><select aria-label={t('grammarLessons.level')} value={level} onChange={event => { setLevel(event.target.value); setPage(1) }}><option value="">{t('grammarLessons.all')} ({items.length})</option>{grammarLevels.map(value => <option key={value} value={value}>{value} ({items.filter(item => item.jlpt_level === value).length})</option>)}</select></label><label><span className="sr-only">{t('grammarLessons.progress')}</span><select aria-label={t('grammarLessons.progress')} value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}><option value="">{t('grammarLessons.ui.allProgress')}</option>{grammarStatuses.map(value => <option key={value} value={value}>{t(`grammarLessons.${value}`)}</option>)}</select></label></div>
    </section>
    {list.isLoading && <div className="grammar-glass p-8" role="status">{t('grammarLessons.loading')}</div>}
    {list.isError && <div className="grammar-glass p-6" role="alert">{t('grammarLessons.error')} <button className="grammar-link" onClick={() => void list.refetch()}>{t('grammarLessons.retry')}</button></div>}
    {!list.isLoading && !list.isError && !matching.length && <div className="grammar-glass grammar-empty"><Search size={28} /><h2 className="font-semibold">{t('grammarLessons.empty')}</h2><p className="grammar-muted text-sm">{t('grammarLessons.ui.emptyHint')}</p>{(search || status) && <button className="grammar-link" onClick={() => { setSearch(''); setStatus(''); setPage(1) }}>{t('grammarLessons.ui.clear')}</button>}</div>}
    {!list.isError && <div className="grammar-cards is-grid">{current.items.map(item => <article key={item.id} className={`grammar-card grammar-glass status-${item.status}`}>
      <div className="grammar-card-content">
        <div className="mb-3 flex flex-wrap items-center gap-2"><span className="grammar-level">{item.jlpt_level}</span><span className="grammar-muted flex-1 text-xs">{romanization(item.title)}</span><span className={`grammar-status status-${item.status}`}><span className="grammar-dot"/>{t(`grammarLessons.${item.status}`)}</span></div>
        <h2 className="grammar-japanese text-lg font-bold"><button className="grammar-card-open" onClick={()=>open(item.id)}><span lang="ja">{item.pattern}</span></button></h2>
        <p className="grammar-card-meaning mt-2 text-sm">{item.meaning || item.title}</p>
        {item.formation && <p className="grammar-structure mt-3 text-xs">{item.formation}</p>}
        <div className="grammar-card-bottom"><button className="grammar-speech" aria-label={t('grammarLessons.ui.listen')} title={!voice?t('grammarLessons.ui.noVoice'):t('grammarLessons.ui.listen')} disabled={!voice} onClick={()=>speak(item.example?.ja || item.pattern)}><Volume2 size={16}/></button><div className="grammar-preview min-w-0 flex-1"><p lang="ja" className="grammar-japanese truncate">{item.example?.ja || item.pattern}</p></div><button type="button" className="grammar-detail-link" onClick={()=>open(item.id)}>{t('grammarLessons.ui.details')}<ArrowRight size={14}/></button></div>
      </div>
    </article>)}</div>}
    {!list.isLoading && !list.isError && !!matching.length && <footer className="grammar-pagination grammar-glass">
      <nav aria-label={t('grammarLessons.ui.pagination')} className="flex items-center gap-1">
        <button aria-label={t('grammarLessons.ui.previous')} disabled={current.page===1} onClick={()=>setPage(current.page-1)}><ArrowLeft size={16}/></button>
        {pageNumbers(current.page,current.pages).map((number,index,numbers)=><Fragment key={number}>
          {index>0&&number-numbers[index-1]>1&&<GrammarPageJump page={current.page} pages={current.pages} onPage={setPage}/>}
          <button aria-current={number===current.page?'page':undefined} onClick={()=>setPage(number)}>{number}</button>
        </Fragment>)}
        <button aria-label={t('grammarLessons.ui.nextPage')} disabled={current.page===current.pages} onClick={()=>setPage(current.page+1)}><ArrowRight size={16}/></button>
      </nav>
    </footer>}

    <p className="sr-only" aria-live="polite">{list.isFetching ? t('grammarLessons.loading') : ''}</p>
    {id !== null && <GrammarLessonModal key={id} item={detail.data} next={next.data} loading={detail.isLoading} error={detail.isError || !Number.isInteger(id) || id <= 0} saving={save.isLoading} saveError={save.isError} close={close} retry={() => void detail.refetch()} save={update} open={open} speak={speak} voice={voice} />}
  </main>
}
