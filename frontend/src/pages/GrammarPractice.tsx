import { confirmDialog } from '../features/dialogs/queue'
import i18n from '../i18n'
import { readLevel } from '../features/gameHub/catalog'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpenCheck, Brain, Check, ChevronRight, HelpCircle, Clock3, Loader2, Sparkles } from 'lucide-react'
import { useMutation, useQuery } from 'react-query'
import toast from 'react-hot-toast'
import PracticeReport from '../components/grammar/PracticeReport'
import SavedPracticeSets from '../components/grammar/SavedPracticeSets'
import type { GrammarPracticeSession, GenerationReport } from '../services/api'
import SessionSetup from '../components/grammar/SessionSetup'
import QuestionFillBlank from '../components/grammar/QuestionFillBlank'
import QuestionReorder from '../components/grammar/QuestionReorder'
import QuestionTrueFalse from '../components/grammar/QuestionTrueFalse'
import QuestionConjugation from '../components/grammar/QuestionConjugation'
import FeedbackPanel from '../components/grammar/FeedbackPanel'
import SessionResult from '../components/grammar/SessionResult'
import GrammarTabs from '../components/layout/GrammarTabs'
import { useAuth } from '../services/auth'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { grammarPracticeAPI, libraryAPI } from '../services/api'
import ExerciseSelectionNotice from '../components/ExerciseSelectionNotice'
import type {
  GrammarAnswerResult, GrammarPattern, GrammarPracticeMode,
  GrammarPracticeQuestion, GrammarQuestionType, GrammarSessionResult, JlptLevel,
} from '../services/api'

type Screen = 'setup' | 'session' | 'result'
type Count = number

interface SessionConfig {
  jlpt_level: JlptLevel
  grammar_rule_id?: number
  question_types: GrammarQuestionType[]
  count: Count
  mode: GrammarPracticeMode
}

function errorMessage(error: any, fallback: string) {
  const detail = error?.response?.data?.detail
  return typeof detail === 'string' ? detail : fallback
}

export default function GrammarPractice() {
  const {t: tc} = useTranslation('common')
  const [answers, setAnswers] = useState<Record<number, GrammarAnswerResult>>({})
  const [failedReport,setFailedReport]=useState<Pick<GrammarPracticeSession,'selection_report'|'generation'>>()
  const [sessionReport, setSessionReport] = useState<GrammarPracticeSession>()
  const [screen, setScreen] = useState<Screen>('setup')
  const location = useLocation()
  const requestedLevel = readLevel(location.search)
  const navigate = useNavigate()
  const startedLibraryPractice = useRef(false)
  const { user } = useAuth()
  const { t: tGrammar } = useTranslation('grammarStatus')
  const [level, setLevel] = useState<JlptLevel>(requestedLevel || (user?.current_jlpt_level as JlptLevel) || 'N5')
  const [isAutomaticFallback, setIsAutomaticFallback] = useState(false)
  const [ruleId, setRuleId] = useState<number | null>(() => { const value = Number(new URLSearchParams(location.search).get('rule')); return Number.isSafeInteger(value) && value > 0 ? value : null })
  const [questionTypes, setQuestionTypes] = useState<GrammarQuestionType[]>(['fill_blank', 'reorder', 'true_false', 'conjugation'])
  const [count, setCount] = useState<Count>(5)
  const [mode, setMode] = useState<GrammarPracticeMode>('bank')
  const [librarySearch, setLibrarySearch] = useState('')
  const [libraryDocumentId, setLibraryDocumentId] = useState<number | ''>('')
  const [libraryKind, setLibraryKind] = useState<GrammarQuestionType>('fill_blank')
  const [libraryCount, setLibraryCount] = useState(5)
  const [libraryResult, setLibraryResult] = useState<GenerationReport | null>(null)
  const [config, setConfig] = useState<SessionConfig | null>(null)
  const [sessionId, setSessionId] = useState<number | null>(null)
  const [questions, setQuestions] = useState<GrammarPracticeQuestion[]>([])
  const [questionIndex, setQuestionIndex] = useState(0)
  const [feedback, setFeedback] = useState<GrammarAnswerResult | null>(null)
  const [result, setResult] = useState<GrammarSessionResult | null>(null)
  const [selectedIndexes, setSelectedIndexes] = useState<number[]>([])
  const [typedAnswer, setTypedAnswer] = useState('')
  const [answerError, setAnswerError] = useState(false)
  const [answerConflict, setAnswerConflict] = useState(false)
  const [retryAnswer, setRetryAnswer] = useState<{ question_id: number; answer: string | string[] | boolean; time_spent_ms: number } | null>(null)
  const questionStartedAt = useRef(Date.now())
  const activeSession = screen === 'session' && Boolean(sessionId)
  const activeSessionRef = useRef(activeSession)
  activeSessionRef.current = activeSession

  const levels = ['N5', 'N4', 'N3', 'N2', 'N1'] as JlptLevel[]
  const patternsQuery = useQuery(['grammarPracticePatterns', 'all-levels'], async () => Object.fromEntries(await Promise.all(
    levels.map(async (itemLevel) => [itemLevel, (await grammarPracticeAPI.getPatterns(itemLevel)).data.patterns as GrammarPattern[]]),
  )) as Record<JlptLevel, GrammarPattern[]>)
  const libraryDocumentsQuery = useQuery(['grammarLibraryDocuments', level, librarySearch], () => libraryAPI.getDocuments({
    jlpt_level: level, sort: 'alphabetical', limit: 50,
  }).then(({ data }) => data), { enabled: screen === 'setup' })
  const libraryDocuments = (libraryDocumentsQuery.data?.items || []).filter((document: any) =>
    !librarySearch.trim() || document.title.toLocaleLowerCase().includes(librarySearch.trim().toLocaleLowerCase()))
  const libraryGenerateMutation = useMutation(
    () => grammarPracticeAPI.generateFromLibrary({ document_id: Number(libraryDocumentId), jlpt_level: level, question_type: libraryKind, count: libraryCount }),
    { onSuccess: ({ data }) => setLibraryResult(data), onError: (error: any) => { toast.error(errorMessage(error, tGrammar('libraryGenerateError'))) } },
  )
  const patternsByLevel = useMemo(() => patternsQuery.data || {} as Record<JlptLevel, GrammarPattern[]>, [patternsQuery.data])
  const availableLevels = levels.filter((itemLevel) => (patternsByLevel[itemLevel] || []).length > 0)
  const fallbackLevel = [level, ...levels.filter((itemLevel) => levels.indexOf(itemLevel) < levels.indexOf(level)).reverse(), ...levels.filter((itemLevel) => levels.indexOf(itemLevel) > levels.indexOf(level))]
    .find((itemLevel) => availableLevels.includes(itemLevel))
  const effectiveLevel = fallbackLevel || level
  const patterns = useMemo(() => patternsByLevel[effectiveLevel] || [], [patternsByLevel, effectiveLevel])

  useEffect(() => {
    if (patternsQuery.isSuccess && ruleId !== null && !patterns.some((pattern) => pattern.id === ruleId)) setRuleId(null)
  }, [patterns, ruleId, patternsQuery.isSuccess])

  useEffect(() => {
    if (patternsQuery.isError) toast.error(i18n.t('practiceC.text9', {ns:'common'}))
  }, [patternsQuery.isError])

  useEffect(() => {
    if (!patternsQuery.isLoading && fallbackLevel && fallbackLevel !== level) {
      setIsAutomaticFallback(level === user?.current_jlpt_level)
      setLevel(fallbackLevel)
    }
  }, [patternsQuery.isLoading, fallbackLevel, level, user?.current_jlpt_level])

  useEffect(() => {
    if (!requestedLevel && user?.current_jlpt_level) {
      setLevel(user.current_jlpt_level as JlptLevel)
      setIsAutomaticFallback(false)
    }
  }, [user?.current_jlpt_level, requestedLevel])

  const startMutation = useMutation(
    (payload: SessionConfig & { question_ids?: number[]; generated_set_id?: number }) => grammarPracticeAPI.createSession(payload).then((response) => response.data),
    {
      onSuccess: (data, variables) => {
        setFailedReport(undefined)
        setSessionReport(data)
        setAnswers({})
        setSessionId(data.session_id)
        setQuestions(data.questions)
        setQuestionIndex(0)
        setFeedback(null)
        setResult(null)
        setSelectedIndexes([])
        setTypedAnswer('')
        setRetryAnswer(null)
        setAnswerConflict(false)
        setConfig(variables)
        setScreen('session')
        questionStartedAt.current = Date.now()
        if (data.message) toast(data.message, { icon: 'ℹ️', duration: 6000 })
      },
      onError: (error: any) => { setFailedReport(error?.response?.data?.detail);toast.error(errorMessage(error, i18n.t('practiceC.text7', {ns:'common'}))) },
    },
  )

  useEffect(() => {
    const lessonPractice = (location.state as any)?.lessonPractice
    if (!startedLibraryPractice.current && lessonPractice?.question_ids?.length) {
      startedLibraryPractice.current = true
      startMutation.mutate({ jlpt_level: lessonPractice.jlpt_level, grammar_rule_id: lessonPractice.grammar_rule_id,
        question_types: lessonPractice.question_types, count: Math.min(50, lessonPractice.question_ids.length), mode: 'bank', question_ids: lessonPractice.question_ids })
      navigate(location.pathname, { replace: true, state: null })
      return
    }
    const libraryPractice = (location.state as any)?.libraryPractice
    if (startedLibraryPractice.current || !libraryPractice?.question_ids?.length) return
    startedLibraryPractice.current = true
    const sessionLevel = (libraryPractice.jlpt_level || level) as JlptLevel
    const questionType = libraryPractice.question_type as GrammarQuestionType
    const ids = libraryPractice.question_ids as number[]
    startMutation.mutate({
      jlpt_level: sessionLevel,
      question_types: [questionType],
      count: Math.max(1, Math.min(50, ids.length)) as Count,
      mode: 'bank',
      question_ids: ids,
    })
    navigate(location.pathname, { replace: true, state: null })
  }, [location.pathname, location.state, level, navigate, startMutation])

  const answerMutation = useMutation(
    (payload: { question_id: number; answer: string | string[] | boolean; time_spent_ms: number }) => {
      if (!sessionId) throw new Error(i18n.t('practiceC.text8', {ns:'common'}))
      return grammarPracticeAPI.answer(sessionId, payload).then((response) => response.data)
    },
    {
      onSuccess: (data, variables) => { setAnswers(old => ({...old, [variables.question_id]:data})); setFeedback(data); setAnswerError(false); setAnswerConflict(false); setRetryAnswer(null) },
      onError: (error: any) => {
        setAnswerError(true)
        const duplicate = error?.response?.status === 409
        setAnswerConflict(duplicate)
        toast.error(duplicate ? i18n.t('practiceC.text27', {ns:'common'}) : errorMessage(error, i18n.t('practiceC.text15', {ns:'common'})))
      },
    },
  )

  const finishMutation = useMutation(
    () => {
      if (!sessionId) throw new Error(i18n.t('practiceC.text8', {ns:'common'}))
      return grammarPracticeAPI.finish(sessionId).then((response) => response.data)
    },
    {
      onSuccess: (data) => { setResult(data); setScreen('result') },
      onError: (error: any) => { toast.error(errorMessage(error, i18n.t('practiceC.text6', {ns:'common'}))) },
    },
  )

  const currentQuestion = questions[questionIndex]
  const progress = questions.length ? Math.round(((feedback ? questionIndex + 1 : questionIndex) / questions.length) * 100) : 0

  const submitAnswer = useCallback((answer: string | string[] | boolean) => {
    if (!currentQuestion || feedback || answerMutation.isLoading || !sessionId) return
    const payload = {
      question_id: currentQuestion.id,
      answer,
      time_spent_ms: Math.max(0, Date.now() - questionStartedAt.current),
    }
    setRetryAnswer(payload)
    answerMutation.mutate(payload)
  }, [answerMutation, currentQuestion, feedback, sessionId])

  const goNext = useCallback(() => {
    if (!feedback || finishMutation.isLoading) return
    if (questionIndex < questions.length - 1) {
      setQuestionIndex((index) => index + 1)
      setFeedback(answers[questions[questionIndex+1]?.id] || null)
      setSelectedIndexes([])
      setTypedAnswer('')
      setAnswerError(false)
      setAnswerConflict(false)
      setRetryAnswer(null)
    } else {
      finishMutation.mutate()
    }
  }, [feedback, finishMutation, questionIndex, questions, answers])

  const skipUnconfirmed = useCallback(() => {
    if (questionIndex < questions.length - 1) {
      setQuestionIndex((index) => index + 1)
      setFeedback(answers[questions[questionIndex+1]?.id] || null)
      setSelectedIndexes([])
      setTypedAnswer('')
      setAnswerError(false)
      setAnswerConflict(false)
      setRetryAnswer(null)
    } else {
      finishMutation.mutate()
    }
  }, [finishMutation, questionIndex, questions, answers])

  useEffect(() => {
    if (screen === 'session' && !feedback) questionStartedAt.current = Date.now()
  }, [questionIndex, screen, feedback])

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!activeSessionRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const confirmInternalNavigation = (event: MouseEvent) => {
      if (!activeSessionRef.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target instanceof Element ? event.target.closest('a[href]') as HTMLAnchorElement | null : null
      if (!target || target.target === '_blank' || target.hasAttribute('download')) return
      const destination = new URL(target.href, window.location.href)
      if (destination.origin === window.location.origin && destination.pathname === window.location.pathname) return
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation()
      void confirmDialog(i18n.t('dialogs.exitGrammar', { ns: 'common' }), { tone: 'warning' }).then(confirmed => {
        if (!confirmed) return
        activeSessionRef.current = false
        if (destination.origin === window.location.origin) navigate(destination.pathname + destination.search + destination.hash)
        else window.location.assign(destination.href)
      })

    }
    window.addEventListener('beforeunload', beforeUnload)
    document.addEventListener('click', confirmInternalNavigation, true)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      document.removeEventListener('click', confirmInternalNavigation, true)
    }
  }, [navigate])

  useEffect(() => {
    if (!currentQuestion || screen !== 'session') return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      if (event.key === 'Enter' && feedback) {
        event.preventDefault()
        goNext()
        return
      }
      if (typing || feedback || answerMutation.isLoading || currentQuestion.question_type !== 'fill_blank') return
      const index = Number(event.key) - 1
      const option = currentQuestion.options?.[index]
      if (Number.isInteger(index) && option !== undefined) submitAnswer(option)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [answerMutation.isLoading, currentQuestion, feedback, goNext, screen, submitAnswer])

  const handleStart = () => {
    if (!questionTypes.length) { toast.error(i18n.t('practiceC.text4', {ns:'common'})); return }
    const nextConfig: SessionConfig = { jlpt_level: level, ...(ruleId ? { grammar_rule_id: ruleId } : {}), question_types: questionTypes, count, mode }
    setConfig(nextConfig)
    startMutation.mutate(nextConfig)
  }

  const handleRedoWrong = () => {
    if (!result || !config || !result.wrong_question_ids.length) return
    const redoConfig = { ...config, count: Math.max(1, Math.min(50, result.wrong_question_ids.length)) as Count, question_ids: result.wrong_question_ids, mode: 'bank' as const }
    startMutation.mutate(redoConfig)
  }

  const toggleReorderToken = (index: number) => setSelectedIndexes((current) => current.includes(index) ? current.filter((item) => item !== index) : [...current, index])

  const title = useMemo(() => screen === 'session' ? i18n.t('practiceC.text30', {ns:'common'}) : screen === 'result' ? i18n.t('practiceC.text10', {ns:'common'}) : i18n.t('practiceC.text12', {ns:'common'}), [screen])

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <GrammarTabs />
      <header className="theme-card flex flex-col gap-4 rounded-3xl p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[color:var(--accent)] text-[color:var(--primary)]"><Brain className="h-6 w-6" /></div>
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[color:var(--primary)]">{i18n.t('practiceC.text20', {ns:'common'})}</p><h1 className="mt-1 text-2xl font-black text-[color:var(--text)] sm:text-3xl">{title}</h1><p className="mt-1 text-sm text-[color:var(--text-muted)]">{i18n.t('practiceC.text14', {ns:'common'})}</p></div>
        </div>
        {screen === 'session' && currentQuestion && <div className="inline-flex w-fit items-center gap-2 rounded-xl bg-[color:var(--accent)] px-3 py-2 text-sm font-bold text-[color:var(--primary)]"><Clock3 className="h-4 w-4" />{i18n.t('practiceC.text34',{ns:'common',current:questionIndex+1,total:questions.length})}</div>}
      </header>

      {screen === 'setup' && <>
        <PracticeReport selection={failedReport?.selection_report} generation={failedReport?.generation}/>
        <SavedPracticeSets onPlay={row => startMutation.mutate({jlpt_level: row.jlpt_level,question_types:row.question_types,count: Math.min(50,row.count),mode:'bank',generated_set_id:row.id})} onResume={id => {
          void grammarPracticeAPI.resume(id).then(({data})=>{
            setSessionId(data.session_id);setQuestions(data.questions);setSessionReport(data);setAnswers(data.answers || {});
            const next = Math.max(0,data.questions.findIndex(q=>!data.answers?.[q.id]));setQuestionIndex(next);setFeedback(data.answers?.[data.questions[next]?.id] || null);
            setConfig({jlpt_level:data.questions[0]?.jlpt_level || level,question_types:[...new Set(data.questions.map(q=>q.question_type))],count:data.questions.length,mode:'bank'});
            setResult(null);setSelectedIndexes([]);setTypedAnswer('');setAnswerError(false);setAnswerConflict(false);setRetryAnswer(null);setScreen('session');
          }).catch(()=>toast.error(tc('practiceC.error')))
        }}/>

        <section className="theme-card space-y-4 rounded-2xl p-4 sm:p-5">
          <div><h2 className="text-lg font-bold">{tGrammar('libraryTitle')}</h2><p className="mt-1 text-sm text-[color:var(--text-muted)]">{tGrammar('libraryDescription')}</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-semibold">{tGrammar('librarySearch')}<input className="input w-full" value={librarySearch} onChange={(event) => setLibrarySearch(event.target.value)} placeholder={tGrammar('librarySearchPlaceholder')} /></label>
            <label className="space-y-1 text-sm font-semibold">{tGrammar('libraryDocument')}<select className="input w-full" value={libraryDocumentId} onChange={(event) => { setLibraryDocumentId(event.target.value ? Number(event.target.value) : ''); setLibraryResult(null) }}><option value="">{tGrammar('libraryChooseDocument')}</option>{libraryDocuments.map((document: any) => <option key={document.id} value={document.id}>{document.title} · {document.jlpt_level || level}</option>)}</select></label>
            <label className="space-y-1 text-sm font-semibold">{tGrammar('libraryQuestionType')}<select className="input w-full" value={libraryKind} onChange={(event) => setLibraryKind(event.target.value as GrammarQuestionType)}>{(['fill_blank', 'reorder', 'true_false', 'conjugation'] as GrammarQuestionType[]).map((kind) => <option key={kind} value={kind}>{tGrammar(`libraryType${({ fill_blank: 'FillBlank', reorder: 'Reorder', true_false: 'TrueFalse', conjugation: 'Conjugation' } as Record<GrammarQuestionType, string>)[kind]}`)}</option>)}</select></label>
            <label className="space-y-1 text-sm font-semibold">{tGrammar('libraryCount')}<input className="input w-full" type="number" min={1} max={50} value={Number.isNaN(libraryCount)?'':libraryCount} onChange={e=>setLibraryCount(e.target.valueAsNumber)}/></label>
          </div>
          {libraryDocumentsQuery.isError && <p className="text-sm text-red-600">{tGrammar('libraryLoadError')}</p>}
          <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={!libraryDocumentId || libraryGenerateMutation.isLoading || !Number.isInteger(libraryCount) || libraryCount<1 || libraryCount>50} onClick={() => { setLibraryResult(null); libraryGenerateMutation.mutate() }} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[color:var(--primary)] px-4 py-2 text-sm font-bold text-[color:var(--primary-contrast)] disabled:opacity-50 disabled:opacity-50">{libraryGenerateMutation.isLoading ? tGrammar('libraryGenerating') : tGrammar('libraryGenerate')}</button>
            {libraryResult && <><span className="text-sm text-[color:var(--text-muted)]">{tGrammar('libraryGeneratedResult', { saved: libraryResult.saved, rejected: libraryResult.rejected })}</span>{libraryResult.question_ids.length > 0 && <button type="button" onClick={() => startMutation.mutate({ jlpt_level: level, question_types: [libraryKind], count: Math.max(1, Math.min(50, libraryResult.question_ids.length)) as Count, mode: 'bank', question_ids: libraryResult.question_ids })} disabled={startMutation.isLoading} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50">{tGrammar('libraryStart')}</button>}</>}
          </div>
          <PracticeReport generation={libraryResult}/>
        </section>
        {!patternsQuery.isLoading && availableLevels.length > 0 && isAutomaticFallback && <p className="theme-card rounded-xl px-4 py-3 text-sm text-[color:var(--text-muted)]">{tGrammar('fallbackNotice', { requested: user?.current_jlpt_level, selected: level })}</p>}
        {!patternsQuery.isLoading && !patternsQuery.isError && patterns.length === 0 && <div className="theme-card flex gap-3 rounded-2xl p-4 text-sm text-[color:var(--text-muted)]"><HelpCircle className="h-5 w-5 shrink-0 text-[color:var(--primary)]" /><p>{tGrammar('emptyLevel', { level })}</p></div>}
        <SessionSetup
          level={level} onLevelChange={(nextLevel) => { setLevel(nextLevel); setIsAutomaticFallback(false) }} patterns={patterns} jlptLevels={availableLevels} patternsLoading={patternsQuery.isLoading} patternsError={patternsQuery.isError}
          ruleId={ruleId} onRuleChange={setRuleId} questionTypes={questionTypes} onQuestionTypesChange={setQuestionTypes}
          count={count} onCountChange={setCount} mode={mode} onModeChange={setMode} loading={startMutation.isLoading} onStart={handleStart}
        />
      </>}

      {screen === 'session' && currentQuestion && <>
        <ExerciseSelectionNotice selections={questions.map(question => question.selection)} />
        <PracticeReport selection={sessionReport?.selection_report} generation={sessionReport?.generation} fallback={sessionReport?.fallback_to_bank}/>
        <p className="text-sm text-[color:var(--text-muted)]">{tc('practiceC.review')}</p>
        <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50" disabled={questionIndex===0 || answerMutation.isLoading || finishMutation.isLoading} onClick={()=>{
          const previous=questionIndex-1;setQuestionIndex(previous);setFeedback(answers[questions[previous].id] || null);setSelectedIndexes([]);setTypedAnswer('');setAnswerError(false);setAnswerConflict(false);setRetryAnswer(null)
        }}>{tc('practiceC.previous')}</button>
        <section className="theme-card rounded-3xl p-4 shadow-[var(--shadow-card)] sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[color:var(--accent)] px-3 py-1 text-xs font-bold text-[color:var(--primary)]">{currentQuestion.jlpt_level}</span><span className="text-sm font-semibold text-[color:var(--text-muted)]">{currentQuestion.grammar_rule?.rule_name || i18n.t('practiceC.text13', {ns:'common'})}</span></div><p className="mt-2 text-xs text-[color:var(--text-muted)]">{currentQuestion.question_type === 'fill_blank' ? i18n.t('practiceC.text31', {ns:'common'}) : currentQuestion.question_type === 'reorder' ? i18n.t('practiceC.text21', {ns:'common'}) : currentQuestion.question_type === 'true_false' ? i18n.t('practiceC.text32', {ns:'common'}) : i18n.t('practiceC.text1', {ns:'common'})}</p></div>
            <span className="shrink-0 text-sm font-bold text-[color:var(--text-muted)]">{questionIndex + 1} / {questions.length}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[color:var(--accent)]" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={i18n.t('practiceC.text33', {ns:'common'})}><div className="h-full rounded-full bg-[color:var(--primary)] transition-all duration-300" style={{ width: `${progress}%` }} /></div>

          <div className="mt-6">
            {currentQuestion.question_type === 'fill_blank' && <QuestionFillBlank question={currentQuestion} disabled={answerMutation.isLoading || Boolean(feedback)} onAnswer={submitAnswer} />}
            {currentQuestion.question_type === 'reorder' && <QuestionReorder question={currentQuestion} selectedIndexes={selectedIndexes} disabled={answerMutation.isLoading || Boolean(feedback)} onToggle={toggleReorderToken} onSubmit={() => submitAnswer(selectedIndexes.map((index) => currentQuestion.tokens?.[index] || ''))} />}
            {currentQuestion.question_type === 'true_false' && <QuestionTrueFalse question={currentQuestion} disabled={answerMutation.isLoading || Boolean(feedback)} onAnswer={submitAnswer} />}
            {currentQuestion.question_type === 'conjugation' && <QuestionConjugation question={currentQuestion} value={typedAnswer} disabled={answerMutation.isLoading || Boolean(feedback)} onChange={setTypedAnswer} onSubmit={() => submitAnswer(typedAnswer.trim())} />}
          </div>

          {answerMutation.isLoading && <p className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[color:var(--text-muted)]"><Loader2 className="h-4 w-4 animate-spin" />{i18n.t('practiceC.text29', {ns:'common'})}</p>}
          {answerError && !feedback && <div className="mt-5 flex flex-col gap-3 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-3 text-sm text-[color:var(--text-muted)] sm:flex-row sm:items-center sm:justify-between"><span>{answerConflict ? i18n.t('practiceC.text3', {ns:'common'}) : i18n.t('practiceC.text2', {ns:'common'})}</span><div className="flex gap-3">{!answerConflict && retryAnswer && <button type="button" disabled={answerMutation.isLoading} onClick={() => answerMutation.mutate(retryAnswer)} className="font-bold text-[color:var(--primary)]">{i18n.t('practiceC.text23', {ns:'common'})}</button>}{answerConflict && <button type="button" disabled={finishMutation.isLoading} onClick={skipUnconfirmed} className="font-bold text-[color:var(--primary)]">{questionIndex === questions.length - 1 ? i18n.t('practiceC.text11', {ns:'common'}) : i18n.t('practiceC.text0', {ns:'common'})}</button>}</div></div>}
          {feedback && <FeedbackPanel result={feedback} />}

          {feedback && <div className="mt-5 flex justify-end"><button type="button" disabled={finishMutation.isLoading} onClick={goNext} className="inline-flex min-h-12 min-w-40 items-center justify-center gap-2 rounded-xl bg-[color:var(--primary)] px-5 font-bold text-[color:var(--primary-contrast)] transition hover:brightness-95 disabled:opacity-50">{finishMutation.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{questionIndex === questions.length - 1 ? i18n.t('practiceC.text25', {ns:'common'}) : i18n.t('practiceC.text24', {ns:'common'})}<ChevronRight className="h-4 w-4" /></button></div>}
        </section>
        <div className="flex items-center justify-between gap-2 text-xs text-[color:var(--text-muted)]"><span className="inline-flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5 text-[color:var(--primary)]" />{i18n.t('practiceC.text17', {ns:'common'})}</span><span className="hidden sm:inline">{i18n.t('practiceC.text22', {ns:'common'})}</span></div>
      </>}

      {screen === 'session' && !currentQuestion && <section className="theme-card rounded-3xl p-8 text-center"><p className="font-semibold text-[color:var(--text)]">{i18n.t('practiceC.text16', {ns:'common'})}</p><button type="button" onClick={() => setScreen('setup')} className="mt-4 font-bold text-[color:var(--primary)]">{i18n.t('practiceC.text19', {ns:'common'})}</button></section>}

      {screen === 'result' && result && <SessionResult result={result} loading={startMutation.isLoading} onRedoWrong={handleRedoWrong} onContinue={() => { setScreen('setup'); setSessionId(null); setResult(null) }} />}

      {screen === 'setup' && <div className="grid gap-3 sm:grid-cols-2"><div className="theme-card flex items-center gap-3 rounded-2xl p-4"><BookOpenCheck className="h-5 w-5 text-[color:var(--primary)]" /><div><p className="text-sm font-bold text-[color:var(--text)]">{i18n.t('practiceC.text5', {ns:'common'})}</p><p className="text-xs text-[color:var(--text-muted)]">{i18n.t('practiceC.text28', {ns:'common'})}</p></div></div><div className="theme-card flex items-center gap-3 rounded-2xl p-4"><Check className="h-5 w-5 text-[color:var(--primary)]" /><div><p className="text-sm font-bold text-[color:var(--text)]">{i18n.t('practiceC.text18', {ns:'common'})}</p><p className="text-xs text-[color:var(--text-muted)]">{i18n.t('practiceC.text26', {ns:'common'})}</p></div></div></div>}
    </div>
  )
}
