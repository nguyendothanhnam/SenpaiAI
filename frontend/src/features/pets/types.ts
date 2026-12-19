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
