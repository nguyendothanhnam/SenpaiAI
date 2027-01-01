import { QueryClient, setLogger } from 'react-query'
import { createApiClient } from './client'
import { createBadgesAPI } from './badges'
import { apiConfiguration } from '../config/env'
import { secureToken } from '../storage/secureToken'
import { Session } from '../auth/session'
import { libraryRequestParams } from '../features/library/logic'
import { localReminderLifecycle } from '../features/reminders/LocalReminderController'
import type { DailyAnswerResult, DailyCompletion, DailyHistory, DailyOverview, DocumentPayload, Language, LibraryCategories, LibraryDocument, LibraryFilters, LibraryPage, LibraryStats, Rewards, User } from './types'
import { avatarImagePath, type AvatarCatalog, type AvatarSelection, type UserAvatar } from '../../../frontend/src/services/avatarTypes'

// React Query's default logger dumps Axios config, which may contain a bearer token.
setLogger({ log: () => undefined, warn: () => console.warn('SenpaiAI: query warning.'), error: () => console.warn('SenpaiAI: API request failed; see the translated message in the app.') })

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (attempt, error) => {
        const status = (error as { response?: { status?: number } })?.response?.status
        return status !== 401 && status !== 403 && attempt < 1
      },
      staleTime: 30000,
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
})

export const api = createApiClient({
  baseURL: apiConfiguration.url,
  storage: secureToken,
  onUnauthorized: (token) => session.expire(token),
  onSessionWarning: () => session.warnRenewal(),
  onSessionRenewed: () => session.renewed(),
})

export const session = new Session(api, secureToken, async () => {
  await localReminderLifecycle.clear()
  await queryClient.cancelQueries()
  queryClient.clear()
})

export const badgesAPI = createBadgesAPI(api)

export const authAPI = {
  me: () => api.get<User>('/auth/me').then(({ data }) => data),
  language: (ui_language: Language) => api.put<User>('/auth/me', { ui_language }).then(({ data }) => data),
  avatarCatalog: () => api.get<AvatarCatalog>('/auth/me/avatar/catalog').then(({ data }) => data),
  saveAvatar: (selection: AvatarSelection) => (
    selection.type === 'initials' && !selection.color
      ? api.delete<UserAvatar>('/auth/me/avatar')
      : api.put<UserAvatar>('/auth/me/avatar', selection)
  ).then(({ data }) => data),
  uploadAvatar: (bytes: ArrayBuffer) => api.post<UserAvatar>('/auth/me/avatar/upload', bytes, {
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 30000,
  }).then(({ data }) => data),
  avatarImage: async (path: string) => {
    const safePath = avatarImagePath(path)
    if (!safePath) throw new Error('Invalid avatar image path')
    const { data } = await api.get<{ content: string }>(safePath, { params: { representation: 'base64' } })
    return `data:image/webp;base64,${data.content}`
  },
}
export const rewardsAPI = { me: () => api.get<Rewards>('/rewards/me').then(({ data }) => data) }
export const dailyAPI = {
  today: async () => {
    const response = await api.get<DailyOverview>('/daily/today',{params:{supports_listening:true}})
    const serverTime = Date.parse(String(response.headers.date ?? ''))
    return { ...response.data, server_now_ms: Number.isFinite(serverTime) ? serverTime : undefined, received_at_ms: performance.now() }
  },
  answer: (itemId: number, answer: unknown, time_spent_ms: number) => api.post<DailyAnswerResult>(`/daily/items/${itemId}/answer`, { answer, time_spent_ms }).then(({ data }) => data),
  complete: async () => {
    const userId = session.getSnapshot().user?.id
    const { data } = await api.post<DailyCompletion>('/daily/complete')
    // The task is already complete on the server: a local OS failure must never
    // turn it into a failed submission or invite a duplicate completion POST.
    if (userId) await localReminderLifecycle.complete(userId, data.streak).catch(() => undefined)
    return data
  },
  history: (days = 7) => api.get<DailyHistory[]>('/daily/history', { params: { days } }).then(({ data }) => data),
}

export const libraryAPI = {
  list: async (filters: LibraryFilters, offset = 0, limit = 12): Promise<LibraryPage> => {
    const params = libraryRequestParams(filters, offset, limit)
    if (filters.query.trim()) {
      const { data } = await api.post<{ results: LibraryDocument[]; total?: number; fallback_used?: boolean }>('/library/search', { ...params, query: filters.query.trim() }, { params: { language: filters.language } })
      return { items: data.results, total: data.total, fallback_used: data.fallback_used, limit, offset }
    }
    return api.get<LibraryPage>('/library/documents', { params: { ...params, language: filters.language } }).then(({ data }) => data)
  },
  document: (id: number, language?: Language) => api.get<LibraryDocument>(`/library/documents/${id}`, { params: { language } }).then(({ data }) => data),
  stats: (scope = 'all') => api.get<LibraryStats>('/library/stats', { params: { scope } }).then(({ data }) => data),
  categories: (scope = 'all') => api.get<LibraryCategories>('/library/categories', { params: { scope } }).then(({ data }) => data),
  create: (payload: DocumentPayload) => api.post<LibraryDocument>('/library/documents', payload).then(({ data }) => data),
  update: (id: number, payload: DocumentPayload) => api.put<LibraryDocument>(`/library/documents/${id}`, payload).then(({ data }) => data),
  remove: (id: number) => api.delete(`/library/documents/${id}`),
  grammarSuggestions: (query: string, patterns: string[], offset: number, language: string) => api.post<LibraryPage>('/library/grammar-suggestions', { query: query.slice(0, 5000), patterns: patterns.slice(0, 30), offset, limit: 24 }, { params: { language } }).then(({ data }) => data),
  fetchUrl: (url: string, document_type = 'lesson', extraction_mode: 'full' | 'selected' = 'full') => api.post<{ title: string; content: string; source_url: string; warnings?: string[] }>('/library/fetch-url', { url, document_type, extraction_mode }, { timeout: 20000 }).then(({ data }) => data),
}

export async function checkBackend() {
  if (!apiConfiguration.valid) throw new Error('Invalid API configuration')
  const { data } = await api.get<{ status: string }>('/health', { baseURL: apiConfiguration.origin, timeout: 6000 })
  if (data.status !== 'healthy') throw new Error('Unexpected health response')
  return data
}
