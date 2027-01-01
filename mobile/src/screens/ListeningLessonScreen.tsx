import { useCallback, useRef, useState } from 'react'
import { Linking } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { listeningAPI, type ListeningMode, type ListeningResult } from '../api/listening'
import { useAuth } from '../auth/AuthProvider'
import { PlacementAudio } from '../components/placement/PlacementAudio'
import { KeyboardInput } from '../components/KeyboardLayout'
import { SegmentedTabs } from '../components/SelectionBar'
import { AppText, Button, Card, ErrorNotice, Loading, Muted, Screen, Title, styles } from '../components/ui'
import { getErrorMessage } from '../utils/getErrorMessage'
export function ListeningLessonScreen() {
 const {id:raw}=useLocalSearchParams<{id:string}>(),id=Number(raw),{user}=useAuth(),{t,i18n}=useTranslation('mobile'),cache=useQueryClient()
 const [mode,setMode]=useState<ListeningMode>('comprehension'),[answers,setAnswers]=useState<Record<string,string>>({}),[result,setResult]=useState<ListeningResult>(),[transcript,setTranscript]=useState(false)
 const lock=useRef(false),started=useRef(Date.now())
 const lesson=useQuery(['listening-lesson',user?.id,id],()=>listeningAPI.lesson(id),{enabled:Number.isInteger(id)&&id>0})
 const exercises=useQuery(['listening-exercises',user?.id,id],()=>listeningAPI.exercises(id),{enabled:!!lesson.data})
 const history=useQuery(['listening-history',user?.id,id],()=>listeningAPI.history(id),{enabled:!!lesson.data})
 const submit=useMutation(()=>listeningAPI.submit(id,mode,exercises.data!.revision,answers,Math.min(86400000,Date.now()-started.current)),{retry:false,onSuccess:value=>{setResult(value);void history.refetch();void cache.invalidateQueries(['learning',user?.id])},onSettled:()=>{lock.current=false}})
 const refreshLesson=lesson.refetch
 const onAudioReady=useCallback((ready:boolean)=>{if(ready&&lesson.data?.duration_ms===0)void refreshLesson()},[lesson.data?.duration_ms,refreshLesson])
 const questions=exercises.data?.questions.filter(q=>q.mode===mode)||[]
 if(lesson.isLoading)return <Loading/>
 if(!lesson.data)return <Screen><ErrorNotice message={getErrorMessage(lesson.error,i18n)} retry={()=>void lesson.refetch()}/></Screen>
 const modes = ['transcript', 'comprehension', 'dictation', 'cloze'] as const
 const selectMode = (value: typeof modes[number]) => {
  if (value === 'transcript') {
   setTranscript(visible => !visible)
   return
  }
  if (transcript) {
   setTranscript(false)
   if (value === mode) return
  }
  setMode(value)
  setAnswers({})
  setResult(undefined)
  submit.reset()
  started.current = Date.now()
 }
 return <Screen>
  <Title>{lesson.data.title}</Title>
  <Muted>{lesson.data.description}</Muted>
  {lesson.data.subtitles_unreviewed && <Muted>{t('parity.unreviewed')}</Muted>}
  {lesson.data.video_url && <Button title={t('parity.video')} onPress={() => void Linking.openURL(lesson.data!.video_url!).catch(() => undefined)} />}
  <SegmentedTabs label={t('parity.listening')} value={transcript ? 'transcript' : mode} onSelect={selectMode}
    options={modes.map(value => ({
      value, label: t(`parity.listeningTabs.${value}`), accessibilityLabel: t(`parity.${value}`), disabled: submit.isLoading,
    }))} />
  {transcript && lesson.data.segments.map((segment, index) => <Card key={index}><AppText>{segment.ja}</AppText><Muted>{segment.vi}</Muted></Card>)}
  {exercises.isLoading && <Loading />}
  {exercises.isError && <ErrorNotice message={getErrorMessage(exercises.error, i18n)} retry={() => void exercises.refetch()} />}
  {submit.isError && <ErrorNotice message={getErrorMessage(submit.error, i18n)} />}
  {questions.map((question, index) => {
    const segment = lesson.data!.segments[question.segment_index]
    const expected = result?.results.find(answer => answer.question_id === question.id)
    return <Card key={question.id}>
      <AppText>{index + 1}</AppText>
      {segment && lesson.data!.source !== 'video' && <PlacementAudio compact attemptId={id} audioPath={`/listening/lessons/${id}/audio`}
        onReady={onAudioReady} disabled={false} question={{ key: question.id, skill: 'listening', level: lesson.data!.jlpt_level,
          question_type: 'mcq', prompt: '', start_ms: segment.start_ms, end_ms: segment.end_ms }} />}
      {question.prefix !== undefined && <AppText>{question.prefix} ____ {question.suffix}</AppText>}
      {question.options?.map(option => <Button key={option.id} title={option.text} selected={answers[question.id] === option.id}
        secondary={answers[question.id] !== option.id} disabled={!!result || submit.isLoading}
        onPress={() => setAnswers(current => ({ ...current, [question.id]: option.id }))} />)}
      {!question.options && <KeyboardInput value={answers[question.id] || ''} onChangeText={value => setAnswers(current => ({ ...current, [question.id]: value }))}
        editable={!result && !submit.isLoading} accessibilityLabel={t(`parity.${mode}`)} style={styles.field} />}
      {expected && <AppText>{expected.expected}</AppText>}
    </Card>
  })}
  {questions.length > 0 && !result && <Button variant="primary" title={t('parity.submit')} disabled={submit.isLoading || questions.some(question => !answers[question.id]?.trim())}
    onPress={() => { if (!lock.current) { lock.current = true; submit.mutate() } }} />}
  {result && <Title>{result.score}%</Title>}
  <Title>{t('parity.history')}</Title>
  {history.isError && <ErrorNotice message={getErrorMessage(history.error, i18n)} retry={() => void history.refetch()} />}
  {history.data?.map(item => <AppText key={item.id}>{t(`parity.${item.mode}`)} ? {item.score}% ? {new Date(item.created_at).toLocaleDateString(i18n.language)}</AppText>)}
 </Screen>
}
