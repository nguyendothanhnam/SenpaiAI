export type PetSpecies = 'cat' | 'dog'

export interface PetProfile {
  species: PetSpecies
  name: string | null
  enabled: boolean
  level: number
  exp: number
  max_exp: number
  level_start_exp: number
  next_level_exp: number | null
  satiety: number
  max_satiety: number
  happiness: number
  max_happiness: number
  mood: 'normal' | 'happy' | 'hungry' | 'sleeping'
  adopted_at: string | null
  state_updated_at: string | null
  food_price: number
  food_satiety: number
  food_happiness: number
  points_balance: number
  can_feed: boolean
  fed_today: boolean
  study_ready: boolean
  studied_today: boolean
  buff_active: boolean
  buff_satiety: number
  buff_happiness: number
  daily_exp: number
  buff_exp: number
}

export interface PetState {
  day: string
  server_now: string
  pet: PetProfile | null
}

export type PetAction =
  | { action: 'adopt'; species: PetSpecies; name?: string }
  | { action: 'rename'; name: string }
  | { action: 'set_enabled'; enabled: boolean }
  | { action: 'feed' | 'claim_study'; day: string }

export type PetSlot = 'hat' | 'shirt' | 'glasses' | 'charm' | 'timer'
export type PetEquipment = Partial<Record<PetSlot, string>>
export const petEffectKeys = ['satiety', 'happiness', 'next_study_exp', 'pet_exp_percent', 'minigame_gold', 'minigame_seconds'] as const

export interface PetItem {
  for_sale?: boolean
  template?: string
  translations?: Record<'vi' | 'en', { name: string; description: string }>
  image_key?: string
  id: string
  name_vi: string
  name_ja: string
  kind: 'food' | 'outfit' | 'buff'
  slot: PetSlot | null
  price: number
  enabled: boolean
  unlocked: boolean
  min_level: number
  min_study_days: number
  effects: Record<typeof petEffectKeys[number], number>
  owned: boolean
  quantity: number
  max_stock: number
  equipped: boolean
  missing_gold: number
  can_purchase: boolean
}

export interface PetShopData {
  day: string
  points_balance: number
  pet_enabled: boolean
  study_days: number
  orders_remaining: number
  equipped: PetEquipment
  items: PetItem[]
  buffs: {
    pet_exp_percent: number
    minigame_gold: number
    next_study_exp: number
    duration_bonus_seconds: number
  }
  limits: { meals_per_day: number }
}
