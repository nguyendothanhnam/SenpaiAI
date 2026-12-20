import { router } from 'expo-router'
import { nativeLearningRoute } from '../features/learning/routes'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { learningAPI, type LearningSkill } from '../api/learning'
import { dailyAPI } from '../api/services'
import { useTheme } from '../theme/ThemeProvider'
import { appDateFromTimestamp, formatServerDate, recentServerDates } from '../utils/date'
import { useAuth } from '../auth/AuthProvider'
import { InfoBottomSheet } from '../components/InfoBottomSheet'
import { HorizontalFilterChips, SegmentedTabs } from '../components/SelectionBar'
import { KeyboardInput } from '../components/KeyboardLayout'
import { AppText, Button, Card, ErrorNotice, Loading, Muted, Progress, Screen, Title, styles } from '../components/ui'
import { getErrorMessage } from '../utils/getErrorMessage'
const skills:LearningSkill[]=['vocab','grammar','kanji','listening','conversation']
export function LearningScreen(){
 const {user}=useAuth(),{t,i18n}=useTranslation('common'),cache=useQueryClient(),l=(key:string,params?:Record<string,unknown>)=>t(`learning.${key}`,params)
 const [section,setSection]=useState('overview'),[level,setLevel]=useState(user?.current_jlpt_level||'N5'),[period,setPeriod]=useState<'week'|'month'>('week'),[offset,setOffset]=useState(0),[skill,setSkill]=useState<LearningSkill>('grammar'),[detailOffset,setDetailOffset]=useState(0),[days,setDays]=useState('4'),[lessons,setLessons]=useState('10')
 const {colors}=useTheme()
 const activity=useQuery(['daily-history',user?.id,7],()=>dailyAPI.history(7),{enabled:!!user&&section==='overview'})
 const overview=useQuery(['learning',user?.id,'overview'],learningAPI.overview)
 const reports=useQuery(['learning',user?.id,'reports',period,offset],()=>learningAPI.reports(period,offset),{enabled:section==='reports'})
 const detail=useQuery(['learning',user?.id,'mastery',skill,detailOffset],()=>learningAPI.mastery(skill,detailOffset),{enabled:section==='skills'})
 const goals=useMutation(()=>learningAPI.saveGoals({study_days:Number(days),lessons:Number(lessons)}),{onSuccess:()=>void cache.invalidateQueries(['learning',user?.id])})
 const data=overview.data,report=reports.data?.items[0],route=data?.roadmap.levels.find(r=>r.level===level)
 useEffect(()=>{if(data){setDays(String(data.weekly_goal.study_days));setLessons(String(data.weekly_goal.lessons))}},[data])
 const today=data ? appDateFromTimestamp(data.as_of) : null
 const history=activity.data
 const valid=/^\d+$/.test(days)&&Number(days)>=1&&Number(days)<=7&&/^\d+$/.test(lessons)&&Number(lessons)>=1&&Number(lessons)<=100
 if(overview.isLoading)return <Loading/>
 return <Screen onRefresh={()=>{void overview.refetch();if(section==='overview'&&user)void activity.refetch();if(section==='reports')void reports.refetch();if(section==='skills')void detail.refetch()}}><View style={styles.row}><Title>{l('title')}</Title><InfoBottomSheet title={l('title')}><AppText>{l('methodNote')}</AppText><AppText>{l('catalogNote')}</AppText></InfoBottomSheet></View><SegmentedTabs label={l('title')} value={section} options={['overview','roadmap','skills','reports'].map(value=>({value,label:l(`sections.${value}`)}))} onSelect={setSection}/>{overview.isError&&<ErrorNotice message={getErrorMessage(overview.error,i18n)} retry={()=>void overview.refetch()}/>}{data&&section==='overview'&&<><Card><Title>{l('weeklyGoals')}</Title><AppText>{l('studyDays')}: {data.weekly_goal.completed_days}/{data.weekly_goal.study_days}</AppText><Progress current={data.weekly_goal.completed_days} total={data.weekly_goal.study_days}/><AppText>{l('lessons')}: {data.weekly_goal.completed_lessons}/{data.weekly_goal.lessons}</AppText><Progress current={data.weekly_goal.completed_lessons} total={data.weekly_goal.lessons}/><KeyboardInput value={days} onChangeText={setDays} keyboardType="number-pad" accessibilityLabel={l('studyDays')} style={styles.field}/><KeyboardInput value={lessons} onChangeText={setLessons} keyboardType="number-pad" accessibilityLabel={l('lessons')} style={styles.field}/><Button variant="primary" title={l('save')} disabled={!valid||goals.isLoading} onPress={()=>goals.mutate()}/>{goals.isError&&<ErrorNotice message={getErrorMessage(goals.error,i18n)}/>}</Card>{data.coverage.partial&&<Muted>{l('partialData')}</Muted>}{data.actions.filter(action=>nativeLearningRoute(action.href)).map(action=><Button key={action.id} title={l(`actions.${action.reason}`,{...action.params,skill:action.skill?l(`skills.${action.skill}`):''})} onPress={()=>{const target=nativeLearningRoute(action.href);if(target)router.push(target)}}/>)}{!data.has_activity&&<Muted>{l('notEnoughData')}</Muted>}
      <Card style={activityStyles.card}>
        <View style={activityStyles.heading}>
          <AppText accessibilityRole="header" style={activityStyles.title}>{t('mobile:learningActivity.title')}</AppText>
          <Muted>{t('daily.title')}</Muted>
        </View>
        {activity.isLoading && <Muted>{t('mobile:loading')}</Muted>}
        {activity.isError && <ErrorNotice message={getErrorMessage(activity.error,i18n)} retry={()=>void activity.refetch()}/>}
        {today && history && recentServerDates(today,7).reverse().map(date=>{
          const entry=history.find(item=>item.date===date)
          const status=entry ? t('mobile:learningActivity.completed',{count:entry.correct_count,total:entry.total_items}) : t('mobile:learningActivity.notCompleted')
          const day=formatServerDate(date,i18n.language,{weekday:'short',day:'numeric',month:'numeric'})
          return <View key={date} accessible accessibilityLabel={`${day} · ${status}`} style={[activityStyles.row,{borderColor:colors.border}]}>
            <AppText style={activityStyles.date}>{day}</AppText>
            <AppText numberOfLines={1} style={[activityStyles.status,{color:entry?colors.text:colors.textMuted}]}>{status}</AppText>
          </View>
        })}
      </Card>
      {!!data.trend.length && <Card style={activityStyles.card}>
        <AppText accessibilityRole="header" style={[activityStyles.heading,activityStyles.title]}>{l('trendTitle')}</AppText>
        {data.trend.map(point=><View key={point.start} style={[activityStyles.row,{borderColor:colors.border}]}>
          <AppText style={activityStyles.date}>{formatServerDate(point.start,i18n.language)}</AppText>
          <AppText numberOfLines={1} style={[activityStyles.status,{color:colors.textMuted}]}>{l('lessons')}: {point.lessons} · {l('accuracy')}: {point.accuracy===null?l('noScore'):point.accuracy+'%'}</AppText>
        </View>)}
      </Card>}
    </>}
    {data&&section==='roadmap'&&<><HorizontalFilterChips label={l('sections.roadmap')} value={level} options={data.roadmap.levels.map(row=>({value:row.level,label:row.level}))} onSelect={setLevel}/>{route&&<><Title>{l('roadmapProgress',{level,percent:route.completion_percent})}</Title><Progress current={route.completion_percent} total={100}/>{route.milestones.filter(m=>m.id!=='interview').map(m=><Card key={m.id}><Title>{l(`milestones.${m.id}`)}</Title><AppText>{m.current===null?l('notEnoughData'):`${m.current}/${m.target}`}</AppText><Muted>{l(m.complete?'complete':!m.available?'notEnoughData':'developing')}</Muted></Card>)}</>}</>}{section==='skills'&&<><HorizontalFilterChips label={l('sections.skills')} value={skill} options={skills.map(value=>({value,label:l(`skills.${value}`)}))} onSelect={value=>{setSkill(value);setDetailOffset(0)}}/>{data&&skills.map(value=><Card key={value}><Title>{l(`skills.${value}`)}</Title><AppText>{data.skills[value].score===null?l('noScore'):`${data.skills[value].score}%`}</AppText><Muted>{l('evidenceCount',{count:data.skills[value].samples,days:data.skills[value].sample_days})}</Muted></Card>)}{detail.isLoading&&<Loading/>}{detail.isError&&<ErrorNotice message={getErrorMessage(detail.error,i18n)} retry={()=>void detail.refetch()}/>}{detail.data?.items.map(item=><Card key={item.item_id}><AppText>{item.label}</AppText><AppText>{item.accuracy===null?l('noScore'):`${item.accuracy}%`}</AppText><Muted>{l('wrongCount',{count:item.wrong_count})}</Muted></Card>)}<Button title={l('previousPage')} disabled={detailOffset===0||detail.isFetching} onPress={()=>setDetailOffset(v=>Math.max(0,v-10))}/><Button title={t('mobile:phase2.loadMore')} disabled={!detail.data?.has_more||detail.isFetching} onPress={()=>setDetailOffset(v=>v+10)}/></>}{section==='reports'&&<><SegmentedTabs label={l('sections.reports')} value={period} options={(['week','month'] as const).map(value=>({value,label:l(value)}))} onSelect={value=>{setPeriod(value);setOffset(0)}}/>{reports.isLoading&&<Loading/>}{reports.isError&&<ErrorNotice message={getErrorMessage(reports.error,i18n)} retry={()=>void reports.refetch()}/>}{report&&<Card><Title>{report.start}</Title><AppText>{t(report.narrative.key,report.narrative.params)}</AppText><AppText>{l('studyDays')}: {report.study_days}</AppText><AppText>{l('lessons')}: {report.lessons}</AppText><AppText>{l('recordedMinutes')}: {report.recorded_minutes}</AppText><AppText>{l('accuracy')}: {report.accuracy===null?l('noScore'):`${report.accuracy}%`}</AppText>{report.contains_estimated_time&&<Muted>{l('estimatedTime')}</Muted>}<Muted>{report.comparison.accuracy_delta===null?l('noComparison'):l('comparison',{value:report.comparison.accuracy_delta})}</Muted>{report.common_errors.map(item=><Muted key={item.code}>{l(`errorLabels.${item.code}`)} · {item.count}</Muted>)}{report.coverage.partial&&<Muted>{l('partialData')}</Muted>}{skills.map(value=><AppText key={value}>{l(`skills.${value}`)}: {report.skills[value].score===null?l('noScore'):`${report.skills[value].score}%`}</AppText>)}{report.frequent_wrong_items.filter(item=>item.skill!=='interview').map(item=><AppText key={`${item.skill}:${item.item_id}`}>{item.label} · {l('wrongCount',{count:item.wrong_count})}</AppText>)}</Card>}<Button title={t('mobile:parity.older')} disabled={!reports.data?.has_more||reports.isFetching} onPress={()=>setOffset(v=>v+1)}/><Button title={t('mobile:parity.newer')} disabled={offset===0||reports.isFetching} onPress={()=>setOffset(v=>Math.max(0,v-1))}/></>}</Screen>
}

const activityStyles=StyleSheet.create({
  card:{gap:0},
  heading:{paddingBottom:7},
  title:{fontSize:17,lineHeight:24,fontWeight:'700'},
  row:{flexDirection:'row',alignItems:'center',gap:8,minHeight:36,borderTopWidth:StyleSheet.hairlineWidth},
  date:{flexShrink:0,fontSize:13,lineHeight:19},
  status:{flex:1,textAlign:'right',fontSize:13,lineHeight:19},
})
