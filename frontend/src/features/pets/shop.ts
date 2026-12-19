import { useQuery, type QueryClient } from 'react-query'
import { api } from '../../services/api'
import { rewardsMeKey } from '../../services/rewards'
import type { PetState } from './types'

export type PetSlot = 'hat' | 'shirt' | 'glasses' | 'charm' | 'timer'
export type PetEquipment = Partial<Record<PetSlot, string>>
export const petEffectKeys = ['satiety', 'happiness', 'next_study_exp', 'pet_exp_percent', 'minigame_gold', 'minigame_seconds'] as const
export interface PetItem {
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

type ItemRequest = { key: string; item_id: string; day: string }
export type PetOrder = ItemRequest & ({ kind: 'purchase'; expected_price: number } | { kind: 'feed' })

export const petShopKey = (account: number) => ['pet-shop', account] as const
export function usePetShop(account: number, enabled = true) {
  return useQuery(petShopKey(account), ({ signal }) =>
    api.get<PetShopData>(`/pets/${account}/shop`, { signal, timeout: 10000 }).then(reply => reply.data), {
    enabled, retry: false, refetchOnMount: 'always', refetchOnWindowFocus: 'always',
  })
}

export function refreshPetShop(client: QueryClient, account: number) {
  return Promise.all([
    client.invalidateQueries(petShopKey(account)),
    client.invalidateQueries(['pet', account]),
    client.invalidateQueries(rewardsMeKey(account)),
  ])
}

export function createOrder(item: PetItem, day: string, kind: PetOrder['kind']): PetOrder {
  // getRandomValues also works on local HTTP development origins.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  const key = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
  const body = { key, item_id: item.id, day }
  return kind === 'purchase' ? { ...body, kind, expected_price: item.price } : { ...body, kind }
}

const storageKey = (account: number) => `senpai-pet-order:${account}`
export function pendingPetOrder(account: number): PetOrder | null {
  try {
    const entry = JSON.parse(sessionStorage.getItem(storageKey(account)) || 'null') as PetOrder | null
    if (!entry || !/^[0-9a-f-]{36}$/i.test(entry.key) || !/^[a-z0-9_-]{1,40}$/.test(entry.item_id)
      || !/^\d{4}-\d{2}-\d{2}$/.test(entry.day)) return null
    if (entry.kind === 'feed' || (entry.kind === 'purchase' && Number.isSafeInteger(entry.expected_price) && entry.expected_price > 0)) {
      return entry
    }
  } catch { /* optional storage */ }
  return null
}

export function savePetOrder(account: number, order: PetOrder) {
  try { sessionStorage.setItem(storageKey(account), JSON.stringify(order)) } catch { /* current page still keeps the order and its key */ }
}

export function clearPetOrder(account: number, order: PetOrder) {
  try {
    if (pendingPetOrder(account)?.key === order.key) sessionStorage.removeItem(storageKey(account))
  } catch { /* optional storage */ }
}

export function sendPetOrder(account: number, order: PetOrder) {
  const path = `/pets/${account}/${order.kind === 'purchase' ? 'purchases' : 'feed'}`
  const body = { item_id: order.item_id, day: order.day,
    ...(order.kind === 'purchase' ? { expected_price: order.expected_price } : {}) }
  return api.post<PetState | { points_balance: number }>(path, body, {
    headers: { 'Idempotency-Key': order.key }, timeout: 15000,
  }).then(reply => reply.data)
}

export function updatePetEquipment(account: number, slot: PetSlot, itemId: string | null) {
  return api.put<PetShopData>(`/pets/${account}/equipment/${slot}`, { item_id: itemId }, { timeout: 15000 })
}
