import { useQuery, useQueryClient } from 'react-query'
import { api } from './api'
import type { BadgeCollection, LearningBadge } from './badgeTypes'
export { badgeKey } from './badgeTypes'
export type { BadgeCollection, LearningBadge } from './badgeTypes'

export const badgeCollectionKey = (userId: number) => ['badges', 'collection', userId]
export const unseenBadgesKey = (userId?: number) => ['badges', 'unseen', userId]

export const badgesAPI = {
  evaluate: () => api.post<BadgeCollection>('/badges/evaluate').then(response => response.data),
  unseen: () => api.get<LearningBadge[]>('/badges/unseen').then(response => response.data),
  markSeen: () => api.post('/badges/seen'),
  pin: (badge: LearningBadge) => {
    const path = `/badges/${encodeURIComponent(badge.code)}/${badge.tier}/pin`
    return badge.pin_slot === null ? api.put(path) : api.delete(path)
  },
}

export function useBadgeCollection(userId: number) {
  const queryClient = useQueryClient()
  return useQuery(badgeCollectionKey(userId), badgesAPI.evaluate, {
    staleTime: 30_000,
    retry: false,
    onSuccess: () => { void queryClient.invalidateQueries(unseenBadgesKey(userId)) },
  })
}
