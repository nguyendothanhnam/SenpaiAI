import { badgeKey, type BadgeTier, type LearningBadge } from '../../../../frontend/src/services/badgeTypes'

export const badgeStatuses = ['all', 'earned', 'locked', 'pinned'] as const
export type BadgeStatus = typeof badgeStatuses[number]

export const badgeTones: Record<'light' | 'dark', Record<BadgeTier, string>> = {
  light: { bronze: '#875136', silver: '#526b83', gold: '#89640c' },
  dark: { bronze: '#f6ac80', silver: '#a9c9e9', gold: '#f7d479' },
}

export function getPinnedBadges(items: readonly LearningBadge[]) {
  return items.filter(item => item.pin_slot !== null)
    .sort((first, second) => (first.pin_slot ?? 0) - (second.pin_slot ?? 0))
}

export function groupBadges(items: readonly LearningBadge[], group: string, status: BadgeStatus) {
  const sections = new Map<string, LearningBadge[]>()
  for (const item of items) {
    if (group !== 'all' && item.group !== group) continue
    if (status === 'earned' && !item.earned_at || status === 'locked' && item.earned_at ||
        status === 'pinned' && item.pin_slot === null) continue
    const section = sections.get(item.group)
    if (section) section.push(item)
    else sections.set(item.group, [item])
  }
  return [...sections.entries()]
}

export function countNewBadgeNotices(items: readonly LearningBadge[], announced: Set<string>) {
  let count = 0
  for (const item of items) {
    const key = badgeKey(item)
    if (item.earned_at && !item.seen_at && !announced.has(key)) {
      announced.add(key)
      count++
    }
  }
  return count
}
