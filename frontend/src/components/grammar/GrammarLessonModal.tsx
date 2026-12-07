import { useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Volume2, X, ArrowRight } from 'lucide-react'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { KanjiText } from '../kanji/KanjiText'
import { grammarStatuses, romanization, type GrammarDetail, type GrammarItem, type GrammarStatus } from '../../utils/grammarLessons'

interface Props {
  item?: GrammarDetail; next?: GrammarItem | null; loading: boolean; error: boolean; saving: boolean; saveError: boolean
  close: () => void; retry: () => void; save: (status: GrammarStatus) => void; open: (id: number) => void
  speak: (text: string) => void; voice: boolean
}
export default function GrammarLessonModal({ item, next, loading, error, saving, saveError, close, retry, save, open, speak, voice }: Props) {
  const { t, i18n } = useTranslation('common')
  const ref = useRef<HTMLElement>(null)
  const dismiss = useCallback(() => { if (!saving) close() }, [close, saving])
  useDialogFocus(ref, true, dismiss)
  const language = i18n.resolvedLanguage?.startsWith('en') ? 'en' : 'vi'
  return createPortal(<div className="grammar-module grammar-overlay" onClick={event => { if (event.target === event.currentTarget) dismiss() }}>
    <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="grammar-detail-title" aria-busy={loading || saving} className="grammar-modal grammar-glass">
      <header className="grammar-modal-heading"><div><p className="grammar-eyebrow">{item?.jlpt_level || t('grammarLessons.title')}</p><h2 id="grammar-detail-title" className="grammar-japanese text-2xl font-bold">{item ? <KanjiText text={item.pattern} /> : t('grammarLessons.loading')}</h2>{item && <p className="grammar-muted text-sm">{romanization(item.title) || item.title}</p>}</div><button type="button" className="grammar-icon" aria-label={t('grammarLessons.ui.close')} onClick={close} disabled={saving}><X size={20} /></button></header>
      <div className="grammar-modal-body">
        {loading && <p role="status">{t('grammarLessons.loading')}</p>}
        {error && <p role="alert">{t('grammarLessons.error')} <button className="grammar-link" onClick={retry}>{t('grammarLessons.retry')}</button></p>}
        {item && <>
          {item.translation_method === 'offline_machine' && <p className="grammar-muted text-xs">{t('grammarReview.machineTranslation')}</p>}
          <section className="grammar-definition space-y-3"><h3 className="font-bold">{t('grammarLessons.ui.meaningStructure')}</h3>{([['meaning', item.meaning], ['formation', item.formation], ['usage', item.usage_notes]] as const).map(([key, value]) => value && <div key={key}><h4 className="grammar-muted text-xs font-semibold mb-1">{t(`grammarLessons.${key}`)}</h4><p className={key === 'formation' ? 'grammar-structure' : 'whitespace-pre-wrap'}><KanjiText text={value} /></p></div>)}</section>
          <section className="space-y-3"><h3 className="font-bold">{t('grammarLessons.examples')}</h3>{item.examples.length ? item.examples.map((example, index) => <div key={index} className="grammar-example space-y-2"><div className="flex items-start justify-between gap-3"><p lang="ja" className="grammar-japanese leading-8">{example.tokens?.length ? example.tokens.map((token, n) => token.reading ? <ruby key={n}><KanjiText text={token.text} /><rt>{token.reading}</rt></ruby> : <KanjiText key={n} text={token.text} />) : <KanjiText text={example.ja} />}</p><button className="grammar-icon shrink-0" disabled={!voice} title={!voice ? t('grammarLessons.ui.noVoice') : undefined} aria-label={t('grammarLessons.ui.listen')} onClick={() => speak(example.ja)}><Volume2 size={18} /></button></div>{example.romaji && <p lang="ja-Latn" className="grammar-muted text-sm">{example.romaji}</p>}<p className="text-sm">{language === 'en' ? example.en || example.vi : example.vi || example.en}</p></div>) : <p className="grammar-muted">{t('grammarLessons.noContent')}</p>}{!voice && <p className="grammar-muted text-xs">{t('grammarLessons.ui.noVoice')}</p>}</section>
          {([['errors', item.common_errors], ['comparisons', item.comparisons]] as const).map(([key, values]) => <section key={key}><h3 className="font-bold mb-2">{t(`grammarLessons.${key}`)}</h3>{values.length ? <ul className="list-disc pl-5 space-y-1">{values.map((value, n) => <li key={n}><KanjiText text={value} /></li>)}</ul> : <p className="grammar-muted text-sm">{t('grammarLessons.noContent')}</p>}</section>)}
          <section><h3 className="font-bold mb-2">{t('grammarLessons.quick')}</h3>{item.quick_questions.length ? <><ul className="list-disc pl-5">{item.quick_questions.map(q => <li key={q.id}><KanjiText text={q.prompt} /></li>)}</ul><Link className="grammar-link inline-flex py-3" to="/grammar/practice" state={{ lessonPractice: { jlpt_level: item.jlpt_level, grammar_rule_id: item.grammar_rule_id, question_ids: item.quick_questions.map(q => q.id), question_types: [...new Set(item.quick_questions.map(q => q.question_type))] } }}>{t('grammarLessons.startQuick')}</Link></> : <p className="grammar-muted text-sm">{t('grammarLessons.noQuestions')}</p>}</section>
          <div className="flex flex-wrap items-center justify-between gap-3"><Link className="grammar-primary" to={`/grammar/practice?level=${encodeURIComponent(item.jlpt_level)}&rule=${item.grammar_rule_id}`}>{t('grammarLessons.practice')} <ArrowRight size={16} /></Link>{next && next.id !== item.id && <button className="grammar-link" disabled={saving} onClick={() => open(next.id)}>{t('grammarLessons.next')}: {next.pattern}</button>}</div>
          {(item.content_language === 'en' || !!item.sources?.length) && <details className="grammar-source"><summary>{t('grammarLessons.sources')}</summary>{item.content_language === 'en' && <p className="my-3">{t('grammarLessons.englishSourceNote')}</p>}<ul className="space-y-2">{item.sources?.map(source => <li key={`${source.name}:${source.url}`} className="flex flex-wrap gap-x-3 gap-y-1"><a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a><a href={source.license_url} target="_blank" rel="noopener noreferrer">{t('grammarLessons.sourceLicense', { license: source.license })}</a><a href={source.notice_url} target="_blank" rel="noopener noreferrer">{t('grammarLessons.sourceNotice')}</a></li>)}</ul></details>}
        </>}
      </div>
      {item && <footer className="grammar-modal-footer"><p className="grammar-muted text-xs mb-3">{t('grammarLessons.ui.updateProgress')}</p><div className="grid grid-cols-3 gap-2">{grammarStatuses.map(status => <button key={status} disabled={saving} aria-pressed={item.status === status} className={`grammar-status-choice ${item.status === status ? 'is-active' : ''}`} onClick={() => save(status)}><span className={`grammar-dot status-${status}`} />{t(`grammarLessons.${status}`)}</button>)}</div>{saveError && <p role="alert" className="mt-3 text-sm">{t('grammarLessons.error')}</p>}</footer>}
    </section>
  </div>, document.body)
}
