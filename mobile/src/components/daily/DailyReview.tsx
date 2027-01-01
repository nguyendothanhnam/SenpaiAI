import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { DailyItem } from '../../api/types'
import { AppText, Button, Card, Muted, Title, styles } from '../ui'
import { KanjiText } from '../KanjiLookup'
import { AnswerExplanation } from '../questions/AnswerExplanation'
import { PlacementAudio } from '../placement/PlacementAudio'

export function DailyReview({ item, index, total, onPrevious, onNext, onClose }: {
  item: DailyItem; index: number; total: number; onPrevious: () => void; onNext: () => void; onClose: () => void
}) {
  const { t, i18n } = useTranslation('common')
  const payload = item.payload
  const answer = (value: unknown): string => Array.isArray(value) ? value.join('') : typeof value === 'boolean' ? t(item.item_type === 'flashcard' ? (value ? 'daily.remembered' : 'daily.notRemembered') : (value ? 'shared.correct' : 'shared.incorrect')) : String(value ?? '—')
  return <Card>
    <Title>{t('dailyReview.title')}</Title>
    <AppText>{(item.question_type === 'reading_comprehension' ? t('daily.types.reading') : t(`daily.types.${item.item_type}`))} · {payload.level || payload.jlpt_level} · {t('daily.questionProgress', { current: index+1, total })}</AppText>
    {(payload.kanji || payload.word) && <AppText selectable style={{ fontSize: 32, textAlign: 'center' }}><KanjiText text={payload.kanji || payload.word || ''}/></AppText>}
    {payload.reading && <Muted>{payload.reading}</Muted>}
    {item.item_type === 'listening' && payload.audio_lesson_id && <PlacementAudio disabled={false} attemptId={payload.audio_lesson_id} question={{} as import('../../features/placement/model').PlacementQuestion} audioPath={`/daily/items/${item.id}/audio`}/>}
    <AppText><KanjiText text={payload.prompt || ''}/></AppText>
    {payload.statement && <AppText><KanjiText text={payload.statement}/></AppText>}
    {payload.base_form && <AppText><KanjiText text={`${payload.base_form} → ${payload.target_form || ''}`}/></AppText>}
    {payload.options?.map((option, optionIndex) => <AppText key={optionIndex}><KanjiText text={`${optionIndex+1}. ${option}`}/></AppText>)}
    <Title>{t(item.item_type === 'flashcard' ? (item.is_correct ? 'daily.rememberedFeedback' : 'daily.reviewFeedback') : (item.is_correct ? 'shared.correct' : 'shared.incorrect'))}</Title>
    <AppText>{t('dailyReview.yourAnswer')}: <KanjiText text={answer(item.user_answer)}/></AppText>
    {item.item_type !== 'flashcard' && <AppText>{t('daily.answer')}: <KanjiText text={answer(item.correct_answer)}/></AppText>}
    {item.explanation_details ? <AnswerExplanation details={item.explanation_details} incorrect={!item.is_correct}/> : <>
      <AppText><KanjiText text={item.explanation || ''}/></AppText>
      {item.examples?.map((example, exampleIndex) => <AppText key={exampleIndex}><KanjiText text={`${example.ja} · ${(i18n.language === 'en' ? example.en || example.vi : example.vi || example.en) || ''}`}/></AppText>)}
    </>}
    <View style={styles.row}>
      <Button secondary title={t('dailyReview.previous')} disabled={index===0} onPress={onPrevious}/>
      <Button title={t(index+1===total ? 'dailyReview.backSummary' : 'daily.nextQuestion')} onPress={index+1===total ? onClose : onNext}/>
    </View>
  </Card>
}
