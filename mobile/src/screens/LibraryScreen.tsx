import { KeyboardFlatList as FlatList, KeyboardLayout } from '../components/KeyboardLayout'
import { useState } from 'react'
import { Alert, RefreshControl, View } from 'react-native'
import { router } from 'expo-router'
import { useInfiniteQuery, useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { libraryAPI } from '../api/services'
import { useAuth } from '../auth/AuthProvider'
import { useLanguage } from '../i18n/LanguageProvider'
import { useTheme } from '../theme/ThemeProvider'
import { DOCUMENT_TYPES, JLPT_LEVELS, nextPageOffset, uniqueDocuments } from '../features/library/logic'
import type { DocumentScope, LibraryPage, LibrarySort } from '../api/types'
import { getErrorMessage } from '../utils/getErrorMessage'
import { AppText, Badge, Button, Card, ErrorNotice, Muted, Title, styles } from '../components/ui'
import { ChoiceSheet } from '../components/ChoiceSheet'
import { DocumentCard } from '../components/library/DocumentCard'
import { SkeletonList } from '../components/SkeletonList'

export function LibraryScreen() {
  const { user } = useAuth()
  const { language } = useLanguage()
  const { colors } = useTheme()

  const { t, i18n } = useTranslation('common')
  const { t: mobile } = useTranslation('mobile')
  const [type, setType] = useState('')
  const [level, setLevel] = useState('')
  const [scope, setScope] = useState<DocumentScope>('all')
  const [sort, setSort] = useState<LibrarySort>('newest')
  const [picker, setPicker] = useState<'type' | 'level' | 'scope' | 'sort' | null>(null)
  const filters = { query: '', document_type: type, jlpt_level: level, scope, language, sort }
  const documents = useInfiniteQuery(['library', user?.id, 'documents', filters], ({ pageParam = 0 }) => libraryAPI.list(filters, Number(pageParam)), { enabled: !!user, getNextPageParam: (page: LibraryPage) => nextPageOffset(page) })
  const stats = useQuery(['library', user?.id, 'stats', scope], () => libraryAPI.stats(scope), { enabled: !!user })
  const categories = useQuery(['library', user?.id, 'categories', scope], () => libraryAPI.categories(scope), { enabled: !!user })
  const items = uniqueDocuments(documents.data?.pages ?? [])
  const hasScope = items.every((item) => item.scope === 'system' || item.scope === 'personal')
  const refresh = () => { void documents.refetch(); void stats.refetch(); void categories.refetch() }
  const typeOptions = [{ value: '', label: t('library.allTypes') }, ...([...new Set([...DOCUMENT_TYPES, ...(categories.data?.document_types || []), ...(type ? [type] : [])])]).map((value) => ({ value, label: t(`library.documentTypes.${value}`, { defaultValue: value }) }))]
  const levelOptions = [{ value: '', label: t('library.allLevels') }, ...JLPT_LEVELS.map((value) => ({ value, label: value }))]
  const scopeOptions = (['all', 'mine', 'system'] as const).map((value) => ({ value, label: t(`library.scope.${value}`), disabled: false }))
  const sortOptions = (['newest', 'oldest', 'alphabetical', 'alphabetical_desc'] as const).map(value => ({ value, label: t(value === 'newest' ? 'library.sortOptions.newest' : value === 'oldest' ? 'library.workspace.sortOldest' : value === 'alphabetical' ? 'library.workspace.sortAZ' : 'library.workspace.sortZA') }))
  const pickerTitle = picker === 'sort' ? t('library.workspace.sortLabel') : t(picker === 'type' ? 'library.fields.documentType' : picker === 'level' ? 'library.fields.jlptLevel' : 'library.scope.label')
  return <KeyboardLayout style={{ backgroundColor: colors.screen }}>
    <FlatList
      data={items} keyExtractor={(item) => String(item.id)} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={{ padding: 20, paddingBottom: 30, maxWidth: 720, width: '100%', alignSelf: 'center', flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={documents.isRefetching || stats.isRefetching} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
      ListHeaderComponent={<View style={{ gap: 14, marginBottom: 18 }}>
        <Title>{t('library.pageTitle')}</Title><Muted>{t('library.pageSubtitle')}</Muted>
        <View style={styles.row}>{stats.data && <><Badge>{t('library.stats.totalDocuments')}: {stats.data.total_documents}</Badge><Badge>{t('library.stats.vectorChunks')}: {stats.data.vector_chunks}</Badge></>}</View>
        {stats.isError && <ErrorNotice message={getErrorMessage(stats.error, i18n)} retry={() => void stats.refetch()} />}
        <Button secondary title={t('library.workspace.explainStats')} onPress={() => Alert.alert(t('library.workspace.explainStats'), t('library.workspace.statsHelp.totalDocuments') + '\n\n' + t('library.workspace.statsHelp.vectorChunks'))} />
        <Button title={t('library.addNewDocument')} onPress={() => router.push('/library-editor')} />
        <View style={styles.row}>
          <Button secondary title={level || t('library.allLevels')} onPress={() => setPicker('level')} />
          <Button secondary title={sortOptions.find(option => option.value === sort)!.label} onPress={() => setPicker('sort')} />
          <Button secondary title={type ? t(`library.documentTypes.${type}`, { defaultValue: type }) : t('library.allTypes')} onPress={() => setPicker('type')} />
          <Button secondary title={t(`library.scope.${scope}`)} onPress={() => setPicker('scope')} />
        </View>
        {!hasScope && !documents.isLoading && <Muted>{mobile('phase1.library.scopeUnavailable')}</Muted>}
        {categories.isError && <ErrorNotice message={getErrorMessage(categories.error, i18n)} retry={() => void categories.refetch()} />}
        {documents.isError && <ErrorNotice message={getErrorMessage(documents.error, i18n)} retry={() => void documents.refetch()} />}
      </View>}
      renderItem={({ item }) => <DocumentCard document={item} showMatch={false} onOpen={() => router.push({ pathname: '/library-document/[id]', params: { id: String(item.id) } })} />}
      ListEmptyComponent={documents.isLoading ? <SkeletonList /> : <Card><AppText>{t('library.noDocuments')}</AppText><Muted>{t('library.emptyHint')}</Muted></Card>}
      ListFooterComponent={items.length ? <View style={{ gap: 12, paddingVertical: 16 }}>
        {documents.isError && <ErrorNotice message={getErrorMessage(documents.error, i18n)} />}
        {documents.hasNextPage ? <Button secondary disabled={documents.isFetching} title={mobile(documents.isFetchingNextPage ? 'phase1.library.loadingMore' : 'phase1.library.loadMore')} onPress={() => void documents.fetchNextPage()} /> : <Muted>{mobile('phase1.library.endOfList')}</Muted>}
      </View> : undefined}
      onEndReachedThreshold={0.3} onEndReached={() => { if (documents.hasNextPage && !documents.isFetching) void documents.fetchNextPage() }}
    />
    <ChoiceSheet title={pickerTitle} visible={picker !== null} value={picker === 'type' ? type : picker === 'level' ? level : picker === 'sort' ? sort : scope} options={picker === 'type' ? typeOptions : picker === 'level' ? levelOptions : picker === 'sort' ? sortOptions : scopeOptions} onClose={() => setPicker(null)} onSelect={(value) => { if (picker === 'type') setType(value); else if (picker === 'level') setLevel(value); else if (picker === 'sort') setSort(value as LibrarySort); else if (['all', 'mine', 'system'].includes(value)) setScope(value as DocumentScope) }} />
  </KeyboardLayout>
}
