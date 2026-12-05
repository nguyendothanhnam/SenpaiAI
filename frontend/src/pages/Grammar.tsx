import { useCallback, useEffect, useRef, useState } from 'react'
import { KanjiText } from '../components/kanji/KanjiText'
import { useForm } from 'react-hook-form'
import { useMutation } from 'react-query'
import { useTranslation } from 'react-i18next'
import { BookOpen, Loader2, Languages, Star, Lightbulb } from 'lucide-react'
import { analysisAPI } from '../services/api'
import toast from 'react-hot-toast'
import GrammarTabs from '../components/layout/GrammarTabs'
import AnalysisEvidence, { type AnalysisEvidenceData } from '../components/grammar/AnalysisEvidence'
import GrammarLibrarySuggestions from '../components/library/GrammarLibrarySuggestions'
import { getErrorMessage } from '../utils/getErrorMessage'

interface GrammarFormData {
  text: string
}

interface GrammarAnalysis extends AnalysisEvidenceData {
  text: string
  analysis_status?: 'complete' | 'partial'
  analysis_note?: string
  jlpt_level: string
  sentence_meaning?: string
  vocabulary: Array<{
    term: string
    meaning: string
    reading?: string
    reading_source?: string
    part_of_speech?: string
    dictionary_found?: boolean
    source?: string
    jlpt_level?: string
  }>
  grammar_patterns: Array<{
    pattern: string
    source?: string
    explanation: string
    example: string
  }>
  grammar_points: Array<{
    pattern: string
    source?: string
    explanation: string
    example: string
  }>
  translation?: string
  difficulty_score: number
  suggestions: string[]
}

export default function Grammar() {
  const { t, i18n } = useTranslation('grammar')
  const {t:tc}=useTranslation('common')
  const [vocabLimit,setVocabLimit]=useState(40)
  const [phase,setPhase]=useState('idle')
  const sequence=useRef(0)
  const pendingAnalysis=useRef<AbortController|null>(null)
  const [analysis, setAnalysis] = useState<GrammarAnalysis | null>(null)
  const language = i18n.resolvedLanguage === 'en' ? 'en' : 'vi'
  const currentLanguage = useRef(language)
  currentLanguage.current = language
  
  const form = useForm<GrammarFormData>({
    defaultValues: { text: '' }
  })

  const cancelAnalysis=useCallback(()=>{sequence.current++;pendingAnalysis.current?.abort()},[])
  useEffect(() => {
    cancelAnalysis();setAnalysis(null)
    return cancelAnalysis
  }, [language,cancelAnalysis])

  const analyzeMutation = useMutation(
    (data: { text: string; language: 'vi' | 'en'; id:number;signal:AbortSignal }) =>
      (async()=>{const id=data.id;setPhase('rules');const base=(await analysisAPI.analyzeGrammar(data.text,data.language,'rules',data.signal)).data;
        if(data.language!==currentLanguage.current||id!==sequence.current)return base;setAnalysis(base);if(base.ai_status==='rules_timeout')return base;setPhase('ai');
        try{return (await analysisAPI.analyzeGrammar(data.text,data.language,'full',data.signal)).data}catch{if(id===sequence.current&&!data.signal.aborted)setPhase('fallback');return {...base,ai_status:'unavailable'}}})(),
    {
      onSuccess: (data, request) => {
        if (request.signal.aborted||request.language !== currentLanguage.current||request.id!==sequence.current) return
        setAnalysis(data);setPhase('done')
        if (data.analysis_status !== 'partial') toast.success(t('analysis.success'))
      },
      onError: (error,request) => {
        if(request.id!==sequence.current||request.signal.aborted)return
        setPhase('error')
        toast.error(getErrorMessage(error))
      },
    }
  )

  const handleSubmit = (data: GrammarFormData) => {
    if (!data.text.trim()) return
    setAnalysis(null);setVocabLimit(40)
    pendingAnalysis.current?.abort();const controller=new AbortController();pendingAnalysis.current=controller
    analyzeMutation.mutate({ text: data.text.trim(), language,id:++sequence.current,signal:controller.signal })
  }

  return (
    <div className="space-y-6">
      <GrammarTabs />
      {/* Header */}
      <div className="flex items-center space-x-4">
        <div className="h-12 w-12 shrink-0 rounded-2xl bg-[color:var(--primary)] flex items-center justify-center shadow-lg">
          <BookOpen className="h-6 w-6 text-[color:var(--primary-contrast)]" />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-[color:var(--text)]">{t('analysis.title')}</h1>
          <p className="text-sm text-[color:var(--text-muted)] mt-1">
            {t('analysis.subtitle')}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start lg:grid-cols-2 gap-6">
        {/* Input Form */}
        <div className="card bg-[color:var(--card)] border border-[color:var(--border)] rounded-2xl shadow-md hover:shadow-lg transition-shadow">
          <div className="card-header border-b border-[color:var(--border)]">
            <h2 className="card-title text-[color:var(--primary)]">{t('analysis.formTitle')}</h2>
            <p className="card-description text-[color:var(--text-muted)]">
              {t('analysis.formDescription')}
            </p>
          </div>
          <div className="card-content pt-5">
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
              <div>
                <label htmlFor="text" className="block text-sm font-semibold text-[color:var(--text)] mb-2">
                  {t('analysis.japaneseText')}
                </label>
                <textarea
                  {...form.register('text', { required: t('analysis.textRequired') })}
                  rows={6}
                  id="text"
                  className="input !h-auto min-h-[180px] w-full resize-y border-[color:var(--border)] focus:ring-[color:var(--primary)] bg-[color:var(--bg-elevated)] text-[color:var(--text)] leading-7"
                  placeholder={t('analysis.inputPlaceholder')}
                  disabled={analyzeMutation.isLoading}
                />
                {form.formState.errors.text && (
                  <p className="mt-1 text-sm text-red-600 font-medium">
                    {form.formState.errors.text.message}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={analyzeMutation.isLoading || !form.watch('text')?.trim()}
                className="btn btn-primary btn-lg w-full text-[color:var(--primary-contrast)] font-semibold shadow-md hover:shadow-lg transition-all"
              >
                {analyzeMutation.isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t('analysis.analyzing')}
                  </>
                ) : (
                  <>
                    <BookOpen className="mr-2 h-4 w-4" />
                    {t('analysis.analyze')}
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Analysis Results */}
        <div className="space-y-6">
          {analyzeMutation.isLoading&&<p role="status">{tc(phase==='rules'?'grammarAudit.progressRules':'grammarAudit.progressAI')}</p>}
          {analysis ? (
            <>
                <AnalysisEvidence key={`${analysis.text}:${language}`} analysis={analysis} />
                {analysis.analysis_note && <div role="status" className="rounded-2xl border border-[color:var(--border)] bg-[color:var(--accent)] p-4 text-sm leading-7 text-[color:var(--text)]">{analysis.analysis_note}</div>}
              {/* Basic Info */}
              <div className="card bg-[color:var(--card)] border border-[color:var(--border)] rounded-2xl shadow-md">
                <div className="card-header border-b border-[color:var(--border)]">
                  <h3 className="card-title text-[color:var(--primary)]">{t('analysis.jlptLevel')}</h3>
                </div>
                <div className="card-content space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[color:var(--text)]">{t('analysis.level')}</span>
                    <span className={`jlpt-badge bg-[color:var(--accent)] text-[color:var(--primary)]`}>
                      {analysis.jlpt_level==='unknown'?tc('grammarAudit.unknown'):analysis.jlpt_level}
                    </span>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[color:var(--text)]">{t('analysis.difficulty')}</span>
                    <div className="flex items-center space-x-2">
                      <div className="flex">
                        {[...Array(10)].map((_, i) => (
                          <Star
                            key={i}
                            className={`h-4 w-4 ${
                              i < Math.round(analysis.difficulty_score)
                                ? 'text-amber-400 fill-current'
                                : 'text-[color:var(--text-muted)]'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-sm font-medium text-[color:var(--text-muted)]">
                        {analysis.jlpt_level==='unknown'?tc('grammarAudit.unknown'):`${analysis.difficulty_score.toFixed(1)}/10`}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Sentence Meaning */}
              {(analysis.sentence_meaning || analysis.translation) && (
                <div className="card bg-[color:var(--card)] border border-[color:var(--border)] rounded-2xl shadow-md">
                  <div className="card-header border-b border-[color:var(--border)]">
                    <h3 className="card-title text-[color:var(--primary)]">{t('analysis.sentenceMeaning')}</h3>
                  </div>
                  <div className="card-content">
                    <div className="flex items-start space-x-2 p-3 bg-[color:var(--accent)] rounded-xl border-l-4 border-[color:var(--border)]">
                      <Languages className="h-4 w-4 text-[color:var(--primary)] mt-0.5 flex-shrink-0" />
                      <p className="text-sm leading-7 text-[color:var(--text)]">{analysis.sentence_meaning || analysis.translation}</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Vocabulary */}
              {analysis.vocabulary?.length > 0 && (
                <div className="card bg-[color:var(--card)] border border-[color:var(--border)] rounded-2xl shadow-md">
                  <div className="card-header border-b border-[color:var(--border)]">
                    <h3 className="card-title text-[color:var(--primary)]">{t('analysis.vocabulary')}</h3>
                  </div>
                  <div className="card-content">
                    <div className="space-y-3">
                      <p>{tc('grammarAudit.vocabCount',{shown:Math.min(vocabLimit,analysis.vocabulary.length),total:analysis.vocabulary.length})}</p>
                      {analysis.vocabulary.slice(0,vocabLimit).map((item, index) => (
                        <div key={`${item.term}-${index}`} className="border border-[color:var(--border)] rounded-xl p-4 bg-[color:var(--accent)]">
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="text-sm font-semibold text-[color:var(--primary)] japanese-text break-all">
                              {item.term}
                            </h4>
                            {item.jlpt_level && (
                              <span className="jlpt-badge bg-[color:var(--accent)] text-[color:var(--primary)]">{item.jlpt_level}</span>
                            )}
                          </div>
                          <p className="mt-2 text-sm text-[color:var(--text)]">{item.reading||tc('grammarAudit.unknown')} {item.reading_source==='estimated'&&tc('grammarAudit.readingEstimated')} · {tc('grammarAudit.pos')}: {item.part_of_speech?tc(`grammarAudit.posNames.${item.part_of_speech}`,{defaultValue:item.part_of_speech}):tc('grammarAudit.unknown')}</p>
                          <p className="mt-2 text-sm text-[color:var(--text)]">{item.meaning||tc(item.source==='rule'?'grammarAudit.functionWord':'grammarAudit.unknownWord')}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {analysis.vocabulary.length>vocabLimit&&<button type="button" className="btn btn-outline" onClick={()=>setVocabLimit(n=>n+40)}>{tc('grammarAudit.moreWords')}</button>}
              {/* Grammar Patterns */}
              {(analysis.grammar_patterns?.length || analysis.grammar_points.length) > 0 && (
                <div className="card bg-[color:var(--card)] border border-[color:var(--border)] rounded-2xl shadow-md">
                  <div className="card-header border-b border-[color:var(--border)]">
                    <h3 className="card-title text-[color:var(--primary)]">{t('analysis.patterns')}</h3>
                  </div>
                  <div className="card-content">
                    <div className="space-y-3">
                      {(analysis.grammar_patterns?.length ? analysis.grammar_patterns : analysis.grammar_points).map((point, index) => (
                        <div key={index} className="border border-[color:var(--border)] rounded-xl p-4 bg-[color:var(--accent)] hover:shadow-md transition-shadow">
                          <div className="flex items-start space-x-3">
                            <div className="flex-shrink-0">
                              <div className="h-6 w-6 rounded-full bg-[color:var(--primary)] flex items-center justify-center shadow-md">
                                <span className="text-xs font-bold text-[color:var(--primary-contrast)]">
                                  {index + 1}
                                </span>
                              </div>
                            </div>
                            <div className="flex-1">
                              <h4 className="text-sm font-semibold text-[color:var(--primary)] mb-1">
                                <KanjiText text={point.pattern} />{point.source==='ai_unreviewed'&&<span className="ml-2 text-xs">{tc('grammarAudit.aiPattern')}</span>}
                              </h4>
                              <p className="text-sm text-[color:var(--text)] mb-2">
                                <KanjiText text={point.explanation} />
                              </p>
                              {point.example && (
                                <div className="p-2 bg-[color:var(--card)] border border-[color:var(--border)] rounded-lg text-sm japanese-text text-[color:var(--text)]">
                                  <KanjiText text={point.example} />
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Learning Suggestions */}
              <GrammarLibrarySuggestions text={analysis.text} patterns={(analysis.grammar_patterns?.length ? analysis.grammar_patterns : analysis.grammar_points).map(point => point.pattern)} language={language} />
              {analysis.suggestions.length > 0 && (
                <div className="card bg-[color:var(--card)] border border-[color:var(--border)] rounded-2xl shadow-md">
                  <div className="card-header border-b border-[color:var(--border)]">
                    <h3 className="card-title text-[color:var(--primary)]">{t('analysis.suggestions')}</h3>
                  </div>
                  <div className="card-content">
                    <div className="space-y-3">
                      {analysis.suggestions.map((suggestion, index) => (
                        <div key={index} className="flex items-start space-x-3 p-3 bg-[color:var(--accent)] rounded-lg border border-[color:var(--border)]">
                          <Lightbulb className="h-4 w-4 text-[color:var(--primary)] mt-0.5 flex-shrink-0" />
                          <p className="text-sm text-[color:var(--text)] font-medium">{suggestion}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="card bg-[color:var(--card)] border border-[color:var(--border)] rounded-2xl shadow-md">
              <div className="card-content">
                <div className="text-center py-12 text-[color:var(--text-muted)]">
                  <div className="h-16 w-16 rounded-full bg-[color:var(--accent)] flex items-center justify-center mx-auto mb-4">
                    <BookOpen className="h-8 w-8 text-[color:var(--primary)]" />
                  </div>
                  <p className="text-lg font-semibold text-[color:var(--text)]">{t('analysis.emptyTitle')}</p>
                  <p className="text-sm text-[color:var(--text-muted)] mt-1">{t('analysis.emptyDescription')}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

