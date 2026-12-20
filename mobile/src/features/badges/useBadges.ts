import { useQuery, useQueryClient } from 'react-query'
import { badgesAPI } from '../../api/services'

export const badgeCollectionKey = (userId?: number) => ['learning-badges', userId, 'collection'] as const
export const unseenBadgesKey = (userId?: number) => ['learning-badges', userId, 'unseen'] as const

export function useBadgeCollection(userId?: number) {
  const client = useQueryClient()
  return useQuery(badgeCollectionKey(userId), ({ signal }) => badgesAPI.evaluate(signal), {
    enabled: userId !== undefined,
    staleTime: 30_000,
    retry: false,
    onSuccess: () => { void client.invalidateQueries(unseenBadgesKey(userId)) },
  })
}
