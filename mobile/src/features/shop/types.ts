import type { Rewards } from '../../api/types'
export type ShopItemType = 'theme' | 'background'
export type StoreCopy = Record<'en' | 'vi', { name: string; description: string }>
export interface ShopItem {
  image_key?: string
  translations?: StoreCopy
  base_price?: number; for_sale?: boolean; name_key?: string; description_key?: string
  id: string; name: string; price: number; item_type: ShopItemType
  image?: string; owned: boolean; equipped: boolean
}
export interface ShopCatalog { themes: ShopItem[]; backgrounds: ShopItem[] }
export interface ShopProfile extends Rewards {
  active_image_key?: string | null
  active_theme_id: string; active_background_id: string | null
  unlocked: { themes: string[]; backgrounds: string[] }
}
export interface ShopSnapshot { catalog: ShopCatalog; profile: ShopProfile }
export interface PurchaseResult {
  points_balance: number
  purchased: { item_type: ShopItemType; item_id: string; price_paid: number; equipped: boolean }
}
export interface Equipped { active_theme_id: string; active_background_id: string | null }
export interface EquipPayload { theme_id?: string; background_id?: string | null }
