import { ShoppingBag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PetItem, PetShopData } from './shop'
import type { PetProfile } from './types'
import { ShopItemCard, type ShopItemControls } from './ShopItemCard'

export function InventoryTab({ items, data, pet, controls }: {
  items: PetItem[]
  data: PetShopData
  pet: PetProfile
  controls: ShopItemControls
}) {
  const { t } = useTranslation('pets')
  if (!items.length) return <div className="pet-glass flex items-center gap-3 rounded-2xl p-5">
    <ShoppingBag size={23} className="text-[color:var(--primary)]" aria-hidden="true" />
    <p className="pet-shop-muted">{t('shop.empty')}</p>
  </div>
  return <>
    {data.pet_enabled && items.some(item => item.kind === 'food') && <div className="pet-glass rounded-2xl p-4 text-sm">
      <p>{t('mealLimit', { amount: data.limits.meals_per_day })}</p>
      {pet.fed_today && <p className="mt-1 font-semibold">{t('mealUsed')}</p>}
      {!pet.can_feed && !pet.fed_today && <p className="mt-1">{t('full')}</p>}
    </div>}
    <ul className="pet-shop-items">
      {items.map(item => <ShopItemCard key={item.id} item={item} data={data} controls={controls} inventory canFeed={pet.can_feed} />)}
    </ul>
  </>
}
