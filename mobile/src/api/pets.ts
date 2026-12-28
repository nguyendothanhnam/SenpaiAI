import type { AxiosInstance } from 'axios'
import type { PetAction, PetItem, PetShopData, PetState } from '../../../frontend/src/features/pets/types'

export type InventoryMeal = { itemId: string; day: string; key: string }

export function newInventoryMeal(itemId: string, day: string): InventoryMeal {
  const bytes = new Uint8Array(16)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else bytes.set(Array.from(bytes, () => Math.floor(Math.random() * 256)))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  const key = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
  return { itemId, day, key }
}

export function availableFood(inventory: PetShopData | undefined): PetItem[] {
  return inventory?.items.filter(item => item.kind === 'food' && item.quantity > 0) ?? []
}

export function canUseFood(state: PetState | undefined, inventory: PetShopData | undefined, item: PetItem) {
  return !!(state?.pet?.enabled && state.pet.can_feed && inventory?.pet_enabled
    && state.day === inventory.day && item.enabled && item.quantity > 0 && item.kind === 'food')
}

export function createPetsAPI(api: AxiosInstance) {
  const path = (account: number) => `/pets/${account}`
  return {
    state: (account: number, signal?: AbortSignal) =>
      api.get<PetState>(path(account), { signal }).then(({ data }) => data),
    action: (account: number, action: PetAction) =>
      api.post<PetState>(`${path(account)}/actions`, action).then(({ data }) => data),
    catalog: (account: number, signal?: AbortSignal) =>
      api.get<PetShopData>(path(account) + '/shop', { signal }).then(({ data }) => data),
    buy: (account: number, item: PetItem, request: InventoryMeal) =>
      api.post(path(account) + '/purchases', { item_id: item.id, day: request.day, expected_price: item.price }, {
        headers: { 'Idempotency-Key': request.key },
      }),
    equip: (account: number, item: PetItem) =>
      api.put(path(account) + '/equipment/' + item.slot, { item_id: item.equipped ? null : item.id }),
    inventory: (account: number, signal?: AbortSignal) =>
      api.get<PetShopData>(`${path(account)}/inventory`, { signal }).then(({ data }) => data),
    feed: (account: number, meal: InventoryMeal) =>
      api.post<PetState>(`${path(account)}/feed`, { item_id: meal.itemId, day: meal.day }, {
        headers: { 'Idempotency-Key': meal.key },
      }).then(({ data }) => data),
  }
}
