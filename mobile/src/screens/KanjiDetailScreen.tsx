import { FlatList, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { kanjiAPI } from '../api/phase3'
import { SkeletonList } from '../components/SkeletonList'
import { AppText, Button, Card, ErrorNotice, Muted, Title, styles } from '../components/ui'
import { useTheme } from '../theme/ThemeProvider'
import { getErrorMessage } from '../utils/getErrorMessage'
import { useAuth } from '../auth/AuthProvider'
import { kanjiStudyAPI, type KanjiStudyProgress } from '../api/kanjiStudy'
export function KanjiDetailScreen() {
  const { character } = useLocalSearchParams<{ character: string }>(); const { t, i18n } = useTranslation('mobile'); const { colors } = useTheme(); const insets = useSafeAreaInsets()
  const detail = useQuery(['kanji-detail', character], () => kanjiAPI.detail(character))
  const {user}=useAuth(),cache=useQueryClient(),key=['kanjiStudyProgress',user?.id]
  const {t:tc}=useTranslation('common')
  const progress=useQuery(key,kanjiStudyAPI.get,{enabled:!!user})
  const reviewed=progress.data?.items.some(item=>item.character===character)
  const save=useMutation(async()=>{await cache.cancelQueries(key);return kanjiStudyAPI.review(character,'review')},{onSuccess:record=>{
    cache.setQueryData<KanjiStudyProgress>(key,old=>{const items=[...(old?.items||[]).filter(item=>item.character!==record.character),record];return{items,total:items.length}})
    void cache.invalidateQueries(key)
  }})
  const current = detail.data
  return <FlatList style={{ backgroundColor: colors.screen }} contentContainerStyle={[styles.screen, { paddingBottom: insets.bottom + 24 }]} data={current?.examples || []} keyExtractor={(e, n) => `${n}:${e.word}`} ListHeaderComponent={<View style={{ gap: 18 }}>
    {detail.isLoading && <SkeletonList />}{detail.isError && <ErrorNotice message={getErrorMessage(detail.error, i18n)} retry={() => void detail.refetch()} />}
    {current && <Card><AppText selectable style={{ fontSize: 84, lineHeight: 100, textAlign: 'center', color: colors.primary }}>{current.kanji}</AppText><Title>{current.meaning_vi || current.meaning}</Title><Muted>{current.jlpt} · {t('phase3.strokeCount', { count: current.stroke_count || current.strokes })}</Muted><AppText selectable>{t('phase3.onReading')}: {current.onyomi.join('、')}</AppText><AppText selectable>{t('phase3.kunReading')}: {current.kunyomi.join('、')}</AppText></Card>}
    {progress.isError&&<ErrorNotice message={tc('kanjiStudy.progressError')} retry={()=>void progress.refetch()}/>}
    {save.isError&&<ErrorNotice message={tc('kanjiStudy.saveError')} retry={()=>save.mutate()}/>}
    {current&&<Button title={tc(save.isLoading?'kanjiStudy.saving':reviewed?'kanjiStudy.reviewedBadge':'kanjiStudy.markReviewed')} disabled={save.isLoading||!!reviewed} onPress={()=>save.mutate()}/>}
    <Button title={t('writing.practice')} onPress={() => router.push({ pathname: '/kanji-write', params: { character } })} /><Title>{t('phase3.examples')}</Title>
  </View>} renderItem={({ item }) => <Card style={{ marginTop: 10 }}><AppText selectable>{item.word}</AppText><AppText selectable>{item.reading}</AppText><Muted>{item.meaning}</Muted></Card>} />
}
