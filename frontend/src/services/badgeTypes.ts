export type BadgeTier = 'bronze' | 'silver' | 'gold'

export interface BadgeRef {
  code: string
  tier: BadgeTier
}

export interface LearningBadge extends BadgeRef {
  group: string
  rarity: 'common' | 'uncommon' | 'rare'
  name_key: string
  description_key: string
  icon: string
  threshold: number
  progress: number
  hidden: boolean
  reward_coins: number
  coins_granted: number
  earned_at: string | null
  seen_at: string | null
  pin_slot: number | null
}

export interface BadgeCollection {
  items: LearningBadge[]
  pin_limit: number
  lifetime_coin_cap: number
}

export const badgeKey = (badge: BadgeRef) => `${badge.code}:${badge.tier}`
