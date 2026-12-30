import { ScrollView } from 'react-native'
import { useInfiniteQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { router } from 'expo-router'
import { libraryAPI } from '../../api/services'
import { useAuth } from '../../auth/AuthProvider'
import { AppText, Button, Card, ErrorNotice, Muted } from '../ui'
import { getErrorMessage } from '../../utils/getErrorMessage'
import { nextPageOffset, uniqueDocuments } from '../../features/library/logic'

export function GrammarLibrarySuggestions({ text, patterns, language }: { text: string; patterns: string[]; language: string }) {
  const { t, i18n } = useTranslation('common')
  const { user } = useAuth()
  const documents = useInfiniteQuery(['library', user?.id, 'grammar-suggestions', text, patterns, language],
    ({ pageParam = 0 }) => libraryAPI.grammarSuggestions(text, patterns, Number(pageParam), language),
    { enabled: !!user, getNextPageParam: nextPageOffset })
  const items = uniqueDocuments(documents.data?.pages || [])
  return <Card><AppText accessibilityRole="header">{t('library.workspace.grammarSuggestions')}</AppText><Muted>{t('library.workspace.grammarSuggestionsHelp')}</Muted>
    <ScrollView style={{ height: 256 }} nestedScrollEnabled contentContainerStyle={{ gap: 10 }}>
      {documents.isLoading && <Muted>{t('library.loadingDocument')}</Muted>}
      {documents.isError && <ErrorNotice message={getErrorMessage(documents.error, i18n)} retry={() => void documents.refetch()} />}
      {!documents.isLoading && !documents.isError && !items.length && <Muted>{t('library.workspace.noGrammarSuggestions')}</Muted>}
      {items.map(document => <Button key={document.id} secondary title={document.title} onPress={() => router.push({ pathname: '/library-document/[id]', params: { id: String(document.id) } })} />)}
      {documents.hasNextPage && <Button secondary disabled={documents.isFetchingNextPage} title={t('library.workspace.moreSuggestions')} onPress={() => void documents.fetchNextPage()} />}
    </ScrollView>
    <Muted>{t('library.workspace.suggestionCount', { loaded: items.length, total: documents.data?.pages[0]?.total || 0 })}</Muted>
  </Card>
}
