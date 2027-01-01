import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import type { DailyTaskItem } from '../../services/api'
import { KanjiText } from '../kanji/KanjiText'
import { AnswerExplanation } from '../questions/AnswerExplanation'
import { DailyAudio } from './DailyAudio'

export default function DailyReview({ item, index, total, onPrevious, onNext, onClose }: {
  item: DailyTaskItem; index: number; total: number; onPrevious: () => void; onNext: () => void; onClose: () => void
}) {
  const { t } = useTranslation('common'), payload = item.payload || {}
  const answer = (value: unknown): string => Array.isArray(value) ? value.join('') : typeof value === 'boolean' ? t(item.item_type === 'flashcard' ? (value ? 'daily.remembered' : 'daily.notRemembered') : (value ? 'shared.correct' : 'shared.incorrect')) : String(value ?? '—')
  return <article className="theme-card mx-auto max-w-3xl space-y-5 rounded-3xl p-5 shadow-[var(--shadow-card)] sm:p-8" aria-label={t('dailyReview.title')}>
    <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="font-semibold text-[color:var(--primary)]">{(item.question_type === 'reading_comprehension' ? t('daily.types.reading') : t(`daily.types.${item.item_type}`))} · {payload.level || payload.jlpt_level}</span><span>{t('daily.questionProgress', { current: index+1, total })}</span></div>
    {payload.kanji && <p lang="ja" className="text-center text-5xl"><KanjiText text={payload.kanji} /></p>}
    {payload.word && <p lang="ja" className="text-center text-3xl"><KanjiText text={payload.word} /></p>}
    {payload.reading && <p lang="ja" className="text-center text-[color:var(--text-muted)]">{payload.reading}</p>}
    {item.item_type === 'listening' && payload.audio_lesson_id && <DailyAudio id={payload.audio_lesson_id} itemId={item.id} />}
    <p className="text-lg font-semibold"><KanjiText text={payload.prompt || ''} /></p>
    {payload.statement && <p lang="ja"><KanjiText text={payload.statement} /></p>}
    {payload.base_form && <p lang="ja"><KanjiText text={`${payload.base_form} → ${payload.target_form || ''}`} /></p>}
    {!!payload.options?.length && <ul className="grid gap-2 sm:grid-cols-2">{payload.options.map((option: string, optionIndex: number) => <li key={optionIndex} className="rounded-xl border border-[color:var(--border)] p-3"><KanjiText text={option} /></li>)}</ul>}
    <section className="space-y-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-4">
      <h2 className="font-bold">{t(item.item_type === 'flashcard' ? (item.is_correct ? 'daily.rememberedFeedback' : 'daily.reviewFeedback') : (item.is_correct ? 'shared.correct' : 'shared.incorrect'))}</h2>
      <p>{t('dailyReview.yourAnswer')}: <strong><KanjiText text={answer(item.user_answer)} /></strong></p>
      {item.item_type !== 'flashcard' && <p>{t('daily.answer')}: <strong><KanjiText text={answer(item.correct_answer)} /></strong></p>}
      {item.explanation_details ? <AnswerExplanation details={item.explanation_details} incorrect={!item.is_correct} /> : <>
        <p><KanjiText text={item.explanation || ''} /></p>
        {item.examples?.map((example, exampleIndex) => <p key={exampleIndex}><KanjiText text={`${example.ja} · ${example.vi || ''}`} /></p>)}
      </>}
    </section>
    <nav className="flex flex-wrap justify-between gap-3" aria-label={t('dailyReview.navigation')}>
      <button type="button" disabled={index===0} onClick={onPrevious} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[color:var(--border)] px-4 font-semibold disabled:opacity-40"><ArrowLeft size={16}/>{t('dailyReview.previous')}</button>
      <button type="button" onClick={index+1===total ? onClose : onNext} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[color:var(--primary)] px-4 font-semibold text-[color:var(--primary-contrast)]">{t(index+1===total ? 'dailyReview.backSummary' : 'daily.nextQuestion')}<ArrowRight size={16}/></button>
    </nav>
  </article>
}
