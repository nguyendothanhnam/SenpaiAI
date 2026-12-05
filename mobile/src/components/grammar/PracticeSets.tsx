import {useState} from 'react'
import {ScrollView} from 'react-native'
import {useTranslation} from 'react-i18next'
import {useQuery} from 'react-query'
import {KeyboardInput} from '../KeyboardLayout'
import {AppText,Button,Card,Muted} from '../ui'
import {grammarAPI} from '../../api/phase2'
import type {GeneratedSet,GenerationReport,SelectionReport} from '../../api/phase2Types'
import {useAuth} from '../../auth/AuthProvider'
import {useTheme} from '../../theme/ThemeProvider'

export function PracticeReport({selection,generation,fallback}:{selection?:SelectionReport;generation?:GenerationReport;fallback?:boolean}) {
 const {t}=useTranslation('common')
 if (!selection?.shortfall&&!generation?.rejections?.length&&!fallback)return null
 return <Card accessibilityLiveRegion="polite">
  {!!selection?.shortfall&&<><AppText>{t('practiceC.shortfall',{...selection})}</AppText>{selection.reasons.map(reason=><Muted key={reason}>{t(`practiceC.${reason}`)}</Muted>)}</>}
  {fallback&&<AppText>{t('practiceC.fallback')}</AppText>}
  {!!generation?.rejections?.length&&<><AppText>{t('practiceC.rejections')}</AppText><ScrollView nestedScrollEnabled style={{maxHeight:180}}>{generation.rejections.map((row,index)=><AppText key={index}>{t('practiceC.rejection',{index:row.index,reason:t(`practiceC.reasons.${row.code}`)})}{row.prompt?` · ${row.prompt}`:''}</AppText>)}</ScrollView></>}
 </Card>
}
export function SavedPracticeSets({onPlay,onResume}:{onPlay:(row:GeneratedSet)=>void;onResume:(id:number)=>void}) {
 const {t}=useTranslation('common'),{user}=useAuth(),{colors}=useTheme()
 const [offset,setOffset]=useState(0)
 const query=useQuery(['grammar-generated-sets',user?.id,offset],()=>grammarAPI.sets(offset))
 const [names,setNames]=useState<Record<number,string>>({}),[busy,setBusy]=useState(false),[error,setError]=useState(false)
 async function change(work:()=>Promise<unknown>){setBusy(true);setError(false);try{await work();await query.refetch()}catch{setError(true)}finally{setBusy(false)}}
 return <Card><AppText>{t('practiceC.saved')}</AppText>{(query.isError||error)&&<AppText accessibilityRole="alert">{t('practiceC.error')}</AppText>}
  <ScrollView nestedScrollEnabled style={{maxHeight:380}}>{query.data?.items.map(row=><Card key={row.id}>
   <KeyboardInput accessibilityLabel={t('practiceC.name')} maxLength={120} value={names[row.id]??row.title} onChangeText={value=>setNames({...names,[row.id]:value})} style={{color:colors.text,borderColor:colors.border,borderWidth:1,borderRadius:10,padding:12}}/>
   <Muted>{row.jlpt_level} · {row.count}</Muted>
   <Button title={t('practiceC.replay')} disabled={busy} onPress={()=>onPlay(row)}/>
   {row.resume_session_id&&<Button title={t('practiceC.resume')} disabled={busy} onPress={()=>onResume(row.resume_session_id!)}/>}
   <Button secondary title={t('practiceC.rename')} disabled={busy||!(names[row.id]??row.title).trim()} onPress={()=>void change(()=>grammarAPI.renameSet(row.id,names[row.id]??row.title))}/>
   <Button secondary title={t('practiceC.delete')} disabled={busy} onPress={()=>void change(()=>grammarAPI.deleteSet(row.id))}/>
   <PracticeReport generation={row.report}/>
  </Card>)}</ScrollView>
  {!!query.data && query.data.total>20 && <><Muted>{offset+1}–{Math.min(offset+20,query.data.total)}/{query.data.total}</Muted><Button secondary title={t('grammarLessons.ui.previous')} disabled={!offset} onPress={()=>setOffset(Math.max(0,offset-20))}/><Button secondary title={t('grammarLessons.ui.nextPage')} disabled={offset+20>=query.data.total} onPress={()=>setOffset(offset+20)}/></>}
 </Card>
}
