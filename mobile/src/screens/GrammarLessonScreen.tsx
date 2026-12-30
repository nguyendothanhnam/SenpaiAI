import {useLocalSearchParams} from 'expo-router'
import {useQuery} from 'react-query'
import {useTranslation} from 'react-i18next'
import {api} from '../api/services'
import {AppText,Card,ErrorNotice,Muted,Screen,Title} from '../components/ui'
import {SkeletonList} from '../components/SkeletonList'
import {getErrorMessage} from '../utils/getErrorMessage'

interface Lesson {translation_method?:string;title:string;pattern:string;formation:string;meaning:string;usage_notes:string;jlpt_level:string;examples:{ja:string;vi?:string;en?:string}[];common_errors:string[];comparisons:string[]}
export function GrammarLessonScreen() {
 const {id}=useLocalSearchParams<{id:string}>(),{t,i18n}=useTranslation('common')
 const language=i18n.language.startsWith('en')?'en':'vi'
 const query=useQuery(['grammar-lesson',id,language],()=>api.get<Lesson>(`/grammar-lessons/${id}`,{params:{language}}).then(r=>r.data))
 const row=query.data
 return <Screen>{query.isLoading&&<SkeletonList/>}{query.isError&&<ErrorNotice message={getErrorMessage(query.error,i18n)} retry={()=>void query.refetch()}/>}
  {row&&<><Title>{row.title}</Title><Muted>{row.jlpt_level}</Muted>{row.translation_method==='offline_machine'&&<Muted>{t('grammarReview.machineTranslation')}</Muted>}<Card><AppText selectable>{row.pattern}</AppText><AppText selectable>{row.formation}</AppText><AppText selectable>{row.meaning}</AppText><AppText selectable>{row.usage_notes}</AppText></Card>
  {row.examples?.map((example,index)=><Card key={index}><AppText selectable>{example.ja}</AppText><Muted>{i18n.language==='en'?example.en||example.vi:example.vi||example.en}</Muted></Card>)}
  {[...(row.common_errors||[]),...(row.comparisons||[])].map((text,index)=><Card key={`note-${index}`}><AppText selectable>{text}</AppText></Card>)}</>}
 </Screen>
}
