import { useInfiniteQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../services/auth'
import { libraryAPI } from '../../services/api'

export default function GrammarLibrarySuggestions({ text, patterns, language }: { text: string; patterns: string[]; language: string }) {
  const { t } = useTranslation('common')
  const { user } = useAuth()
  const navigate = useNavigate()
  const documents = useInfiniteQuery(['grammar-library-suggestions', user?.id, text, patterns, language],
    ({ pageParam = 0 }) => libraryAPI.grammarSuggestions(text.slice(0, 5000), patterns.slice(0, 30), Number(pageParam), language).then(response => response.data),
    { enabled: !!user, getNextPageParam: page => page.offset + page.items.length < page.total ? page.offset + page.items.length : undefined })
  const items = documents.data?.pages.flatMap(page => page.items) || []
  return <section className="rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-5">
    <h3 className="font-bold">{t('library.workspace.grammarSuggestions')}</h3>
    <p className="mt-1 text-sm text-[color:var(--text-muted)]">{t('library.workspace.grammarSuggestionsHelp')}</p>
    <div role="region" aria-label={t('library.workspace.grammarSuggestions')} tabIndex={0} className="mt-3 h-64 space-y-3 overflow-y-auto overscroll-contain pr-2">
      {documents.isLoading && <p role="status">{t('library.loadingDocument')}</p>}
      {documents.isError && <div role="alert"><p>{t('library.documentsLoadError')}</p><button type="button" className="btn btn-outline" onClick={() => void documents.refetch()}>{t('library.workspace.retry')}</button></div>}
      {!documents.isLoading && !documents.isError && !items.length && <p>{t('library.workspace.noGrammarSuggestions')}</p>}
      {items.map(document => <button key={document.id} type="button" className="block w-full rounded-xl border border-[color:var(--border)] p-3 text-left hover:bg-[color:var(--accent)]" onClick={() => navigate(`/library?doc_id=${document.id}`)}><span className="font-semibold">{document.title}</span><span className="mt-1 block text-xs text-[color:var(--text-muted)]">{t(document.scope === 'personal' ? 'library.badge.personal' : 'library.badge.system')}</span></button>)}
      {documents.hasNextPage && <button type="button" className="btn btn-outline" disabled={documents.isFetchingNextPage} onClick={() => void documents.fetchNextPage()}>{t('library.workspace.moreSuggestions')}</button>}
    </div>
    <p className="mt-2 text-xs text-[color:var(--text-muted)]">{t('library.workspace.suggestionCount', { loaded: items.length, total: documents.data?.pages[0]?.total || 0 })}</p>
  </section>
}
