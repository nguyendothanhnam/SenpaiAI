import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio'
import * as Speech from 'expo-speech'
import * as FileSystem from 'expo-file-system/legacy'
import { useTranslation } from 'react-i18next'
import { aiPolicyNotice } from '../../../shared-games/ai-plans'
import { api } from '../api/services'
import { useAuth } from '../auth/AuthProvider'
import { KeyboardInput } from '../components/KeyboardLayout'
import { AppText, Button, Card, ErrorNotice, Muted, Screen, Title, styles } from '../components/ui'
import { getErrorMessage } from '../utils/getErrorMessage'
interface Turn { chat_id:number; reply:string; question:string }
interface Feedback { corrected_sentence:string; issues:{original:string;suggestion:string;explanation_vi:string}[];better_phrases:string[] }
export function VoiceScreen(){
 const {id}=useLocalSearchParams<{id?:string}>(),{user}=useAuth(),{t,i18n}=useTranslation('mobile'),cache=useQueryClient()
 const [scenario,setScenario]=useState(''),[level,setLevel]=useState('N5'),[text,setText]=useState(''),[turns,setTurns]=useState<Turn[]>([]),[feedback,setFeedback]=useState<Record<number,Feedback>>({}),[ended,setEnded]=useState(false),[summary,setSummary]=useState(''),[opening,setOpening]=useState(''),[error,setError]=useState<unknown>(),[uncertain,setUncertain]=useState(false),[recordingAvailable,setRecordingAvailable]=useState(false)
 const recorder=useAudioRecorder(RecordingPresets.HIGH_QUALITY),state=useAudioRecorderState(recorder),lock=useRef(false),pendingFile=useRef<string|null>(null),recordLock=useRef(false),alive=useRef(true)
 const scenarios=useQuery(['voice-scenarios'],()=>api.get<{id:string;name:string;opening:string}[]>('/voice/scenarios').then(r=>r.data))
 const saved=useQuery(['voice-history',user?.id,id],()=>api.get<{items:{id:number;question:string;answer:string}[]}>(`/chat/conversations/${id}/messages`,{params:{limit:100}}).then(r=>r.data),{enabled:!!id})
 const create=useMutation(()=>api.post<{id:string;opening_text:string}>('/voice/conversations',{scenario_id:scenario,jlpt_level:level}).then(r=>r.data),{retry:false,onSuccess:value=>{setTurns([]);setEnded(false);setSummary('');setOpening(value.opening_text);router.replace({pathname:'/voice',params:{id:value.id}});void cache.invalidateQueries(['chat-list',user?.id])}})
 const send=useMutation(()=>api.post<{chat_id:number;reply:string}>(`/voice/conversations/${id}/turn`,{text:text.trim()},{timeout:120000}).then(r=>r.data),{
  retry:false,
  onSuccess:value=>{setTurns(rows=>[...rows,{...value,question:text}]);setText('');void cache.invalidateQueries(['chat-list',user?.id])},
  onError:(err:unknown)=>{
   const response=(err as {response?:{data?:{detail?:unknown}}})?.response
   if(response?.data?.detail==='conversation_ended')setEnded(true)
   else if (!aiPolicyNotice(response)) setUncertain(true)
  },
  onSettled:()=>{lock.current=false},
 })
 const end=useMutation(()=>api.post<{summary:{summary_vi:string}}>(`/voice/conversations/${id}/end`).then(r=>r.data),{retry:false,onSuccess:value=>{setEnded(true);setSummary(value.summary.summary_vi);void cache.invalidateQueries(['learning',user?.id]);void cache.invalidateQueries(['chat-list',user?.id])}})
 const assessment=useMutation((chatId:number)=>api.post<Feedback>(`/voice/turns/${chatId}/feedback`).then(r=>r.data),{onSuccess:(value,chatId)=>setFeedback(rows=>({...rows,[chatId]:value}))})
 const transcribe=useMutation(async()=>{
  if(recorder.isRecording)await recorder.stop();await setAudioModeAsync({allowsRecording:false,playsInSilentMode:true})
  const uri=recorder.uri;if(!uri)throw new Error('recording unavailable')
  pendingFile.current=uri
  const form=new FormData();form.append('audio',{uri,name:'speech.m4a',type:'audio/mp4'} as unknown as Blob)
  try{return (await api.post<{text:string}>('/voice/transcribe',form,{timeout:120000,headers:{'Content-Type':'multipart/form-data'}})).data}
  finally{await setAudioModeAsync({allowsRecording:false,playsInSilentMode:true})}
 },{retry:false,onSuccess:value=>{setText(value.text);setRecordingAvailable(false);if(pendingFile.current)void FileSystem.deleteAsync(pendingFile.current,{idempotent:true}).catch(()=>undefined);pendingFile.current=null}})
 useEffect(()=>{alive.current=true;const sub=AppState.addEventListener('change',status=>{if(status!=='active'){if(recorder.isRecording)void recorder.stop().catch(()=>undefined).finally(()=>setAudioModeAsync({allowsRecording:false}));void Speech.stop()}});return()=>{alive.current=false;sub.remove();if(recorder.isRecording)void recorder.stop().catch(()=>undefined).finally(()=>setAudioModeAsync({allowsRecording:false}));void Speech.stop();if(pendingFile.current)void FileSystem.deleteAsync(pendingFile.current,{idempotent:true}).catch(()=>undefined)}},[recorder])
 async function record(){if(recordLock.current)return;recordLock.current=true;try{setError(undefined);if(!(await requestRecordingPermissionsAsync()).granted)throw new Error(t('parity.microphoneDenied'));if(!alive.current)return;await setAudioModeAsync({allowsRecording:true,playsInSilentMode:true});await recorder.prepareToRecordAsync();if(!alive.current)return;setRecordingAvailable(true);recorder.record({forDuration:55})}catch(err){if(alive.current)setError(err)}finally{recordLock.current=false}}
 const busy=create.isLoading||send.isLoading||end.isLoading||transcribe.isLoading
 const history=[...(saved.data?.items||[]).map(row=>({chat_id:row.id,reply:row.answer,question:row.question})),...turns].filter((row,index,all)=>all.findIndex(other=>other.chat_id===row.chat_id)===index)
 return <Screen><Title>{t('parity.voice')}</Title>{[error,scenarios.error,create.error,send.error,end.error,assessment.error,transcribe.error,saved.error].filter(Boolean).map((err,i)=><ErrorNotice key={i} message={getErrorMessage(err,i18n)}/>)}{!id?<><Muted>{t('parity.voiceLevel')}</Muted>{['N5','N4','N3'].map(value=><Button key={value} title={value} secondary={value!==level} onPress={()=>setLevel(value)}/>)}{scenarios.data?.map(row=><Button key={row.id} title={row.name} secondary={scenario!==row.id} onPress={()=>setScenario(row.id)}/>)}<Button title={t('parity.open')} disabled={!scenario||busy} onPress={()=>create.mutate()}/></>:<><AppText>{opening}</AppText>{history.map(row=><Card key={row.chat_id}><AppText>{row.question}</AppText><AppText>{row.reply}</AppText><Button secondary title={t('parity.speak')} onPress={()=>{void Speech.stop();Speech.speak(row.reply,{language:'ja-JP'})}}/><Button secondary title={t('parity.feedback')} disabled={assessment.isLoading} onPress={()=>assessment.mutate(row.chat_id)}/>{feedback[row.chat_id]&&<><AppText>{feedback[row.chat_id].corrected_sentence}</AppText>{feedback[row.chat_id].issues.map((issue,i)=><AppText key={i}>{issue.original} → {issue.suggestion} · {issue.explanation_vi}</AppText>)}{feedback[row.chat_id].better_phrases.map((phrase,i)=><Muted key={i}>{phrase}</Muted>)}</>}</Card>)}{uncertain&&<Card><Muted>{t('parity.uncertain')}</Muted><Button title={t('refresh')} onPress={()=>void saved.refetch().then(value=>{if(!value.isError){setTurns([]);setUncertain(false);setText('')}})}/></Card>}{!ended&&<><KeyboardInput value={text} onChangeText={setText} editable={!busy&&!state.isRecording} multiline accessibilityLabel={t('parity.voiceDraft')} style={styles.field}/><Button title={t(state.isRecording?'parity.stopRecording':'parity.record')} disabled={busy||uncertain} onPress={()=>{if(state.isRecording)transcribe.mutate();else void record()}}/>{!state.isRecording&&recordingAvailable&&!transcribe.isLoading&&<Button secondary title={t('parity.useRecording')} onPress={()=>transcribe.mutate()}/>}<Button title={t('parity.send')} disabled={busy||state.isRecording||uncertain||!text.trim()} onPress={()=>{if(!lock.current){lock.current=true;send.mutate()}}}/><Button secondary title={t('parity.endVoice')} disabled={busy||state.isRecording||uncertain} onPress={()=>end.mutate()}/></>}<AppText>{summary}</AppText></>}</Screen>
}
