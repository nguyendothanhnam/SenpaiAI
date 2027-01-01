import { useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useInfiniteQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { listeningAPI } from '../api/listening'
import { useAuth } from '../auth/AuthProvider'
import { KeyboardInput } from '../components/KeyboardLayout'
import { Button, Card, ErrorNotice, Loading, Muted, Screen, Title, styles } from '../components/ui'
import { getErrorMessage } from '../utils/getErrorMessage'
export function ListeningScreen() {
 const {user}=useAuth(),{t,i18n}=useTranslation('mobile')
 const [level,setLevel]=useState(user?.current_jlpt_level||'N5'),[search,setSearch]=useState(''),[draft,setDraft]=useState(''),[source,setSource]=useState(''),[topic,setTopic]=useState('')
 const query=useInfiniteQuery(['listening',user?.id,level,search,source,topic],({pageParam=0})=>listeningAPI.list(level,search,pageParam,source,topic),{getNextPageParam:(p,pages)=>{const count=pages.reduce((n,page)=>n+page.items.length,0);return count<p.total?count:undefined}})
 const items=query.data?.pages.flatMap(p=>p.items)||[]
 const total=query.data?.pages[0]?.total||0
 return <Screen onRefresh={()=>void query.refetch()} refreshing={query.isRefetching}><Title>{t('parity.listening')}</Title><Button title={t('parity.createListening')} onPress={()=>router.push('/listening-editor')}/><View style={styles.row}>{['N5','N4','N3','N2','N1'].map(value=><Button key={value} title={value} selected={value===level} secondary={value!==level} onPress={()=>setLevel(value)}/>)}</View><KeyboardInput value={draft} onChangeText={setDraft} placeholder={t('parity.search')} accessibilityLabel={t('parity.search')} style={styles.field}/><Button title={t('parity.search')} onPress={()=>setSearch(draft.trim())}/><View style={styles.row}><Button secondary title={t('parity.allSources')} onPress={()=>setSource('')}/>{query.data?.pages[0]?.facets.sources.map(value=><Button key={value.value} title={i18n.t(value.value==='library'?'listening.myLibraryLessons':value.value==='video'?'listening.ui.sources.video':'mediaFilters.systemSource',{ns:'common'})} secondary={source!==value.value} onPress={()=>setSource(value.value)}/>)}</View><View style={styles.row}><Button secondary title={t('parity.allTopics')} onPress={()=>setTopic('')}/>{query.data?.pages[0]?.facets.topics.map(value=><Button key={value.value} title={i18n.t(`listening.topics.${value.value}`,{ns:'common',defaultValue:value.value})} secondary={topic!==value.value} onPress={()=>setTopic(value.value)}/>)}</View>{query.isLoading&&<Loading/>}{query.isError&&<ErrorNotice message={getErrorMessage(query.error,i18n)} retry={()=>void query.refetch()}/>}{!query.isLoading&&!items.length&&<Muted>{t('parity.empty')}</Muted>}{items.map(item=><Card key={item.id}><Title>{item.title}</Title><Muted>{item.jlpt_level}</Muted><Muted>{item.description}</Muted><Button title={t('parity.open')} onPress={()=>router.push({pathname:'/listening/[id]',params:{id:item.id}})}/></Card>)}{items.length<total&&<Button title={t('phase2.loadMore')} disabled={query.isFetching} onPress={()=>void query.fetchNextPage({pageParam:items.length})}/>}</Screen>
}
