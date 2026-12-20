import type { AxiosInstance } from 'axios'
import type { BadgeCollection, BadgeRef, LearningBadge } from '../../../frontend/src/services/badgeTypes'

export function createBadgesAPI(api: Pick<AxiosInstance, 'get' | 'post' | 'put' | 'delete'>) {
  return {
    evaluate: (signal?: AbortSignal) => api.post<BadgeCollection>('/badges/evaluate', undefined, { signal }).then(result => result.data),
    unseen: (signal?: AbortSignal) => api.get<LearningBadge[]>('/badges/unseen', { signal }).then(result => result.data),
    markSeen: (signal?: AbortSignal) => api.post<{ updated: number }>('/badges/seen', undefined, { signal }).then(result => result.data),
    setPin: async (badge: BadgeRef, pinned: boolean, signal?: AbortSignal) => {
      const path = `/badges/${encodeURIComponent(badge.code)}/${encodeURIComponent(badge.tier)}/pin`
      const response = pinned ? await api.put<LearningBadge>(path, undefined, { signal }) : await api.delete<LearningBadge>(path, { signal })
      return response.data
    },
  }
}
