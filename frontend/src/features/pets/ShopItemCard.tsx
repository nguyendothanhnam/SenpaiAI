import { shopCopy, shopImage } from '../../services/api'
import { ProductPreview } from '../../components/ShopPreview'
import { Eye, Glasses, GraduationCap, Shirt, Sparkles, Timer, Utensils } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { petEffectKeys, type PetItem, type PetShopData } from './shop'

const icons = { hat: GraduationCap, shirt: Shirt, glasses: Glasses, charm: Sparkles, timer: Timer }
const rarity: Record<string, 'common' | 'rare' | 'epic'> = {
  pumpkin_bites: 'rare', ribbon_hat: 'rare', study_vest: 'rare', round_glasses: 'epic',
  lucky_charm: 'rare', time_ticket: 'epic',
}

export function usePetItemName() {
  const { t, i18n } = useTranslation('pets')
  return (item: PetItem) => shopCopy(item, i18n.language)?.name ?? t(`shop.items.${item.id}.name`, { defaultValue: item.name_vi })
}

export type ShopItemAction = 'purchase' | 'feed' | 'equip'
export type ShopItemControls = {
  blocked: boolean
  focusedItem: string
  busy: boolean
  previewIds: string[]
  onPreview: (item: PetItem) => void
  onAction: (item: PetItem, action: ShopItemAction) => void
}

export function ShopItemCard({ item, data, controls, inventory, canFeed }: {
  item: PetItem
  data: PetShopData
  controls: ShopItemControls
  inventory?: boolean
  canFeed?: boolean
}) {
  const { t, i18n } = useTranslation('pets')
  const { t: common } = useTranslation('common')
  const itemName = usePetItemName()
  const name = itemName(item)
  const copy = shopCopy(item, i18n.language)
  const Icon = item.slot ? icons[item.slot] : Utensils
  const gold = (amount: number) => common('currency.amount', { amount })
  const effects = petEffectKeys.filter(key => item.effects[key] > 0)
  const outfit = item.kind === 'outfit'
  const canOrderAnother = !inventory && item.for_sale !== false && !(outfit && item.owned)
  const level = rarity[item.id] || 'common'
  const availability = [
    ...(item.for_sale === false ? [t('shop.outOfSale')] : []),
    ...(!item.enabled ? [t('shop.disabled')] : []),
    ...(item.enabled && !item.unlocked ? [
      t('shop.requiresLevel', { level: item.min_level }),
      ...(item.min_study_days > data.study_days ? [t('shop.requiresDays', { count: item.min_study_days })] : []),
    ] : []),
    ...(canOrderAnother && item.enabled && item.unlocked && item.missing_gold > 0 ? [t('shop.missing', { gold: gold(item.missing_gold) })] : []),
    ...(canOrderAnother && item.quantity >= item.max_stock ? [t('shop.stockFull')] : []),
    ...(canOrderAnother && item.enabled && item.unlocked && data.orders_remaining === 0 ? [t('shop.orderLimit')] : []),
  ]

  return <li className="pet-glass pet-shop-item overflow-hidden rounded-2xl" aria-busy={controls.busy && controls.focusedItem === item.id}>
    {copy && <ProductPreview image={shopImage(item.image_key)} copy={copy} dark={false} pet price={item.price} />}
    <div className="pet-item-plate px-4 py-3">
      {!copy && <span className="pet-shop-icon"><Icon size={24} aria-hidden="true" /></span>}
      <span className="pet-rarity" data-rarity={level}>{t(`shop.rarity.${level}`)}</span>
    </div>
    <div className="flex min-w-0 flex-1 flex-col gap-2.5 px-4 pb-4">
      <div className="min-w-0">
        {!copy && <h3 className="break-words text-base font-bold">{name}</h3>}
        <p className="pet-shop-muted">{item.name_ja && <span lang="ja">{item.name_ja} </span>}{t(item.slot && outfit ? `shop.slots.${item.slot}` : `shop.kinds.${item.kind}`)}</p>
      </div>
      {!copy && <p className="pet-shop-muted">{t(`shop.items.${item.id}.description`, { defaultValue: t(`shop.descriptions.${item.kind}`) })}</p>}
      {effects.length > 0 && <ul className="flex flex-wrap gap-1.5">
        {effects.map(key => <li key={key} className="pet-effect">{t(`shop.effects.${key}`, { amount: item.effects[key] })}</li>)}
      </ul>}
      {item.owned && <p className="pet-shop-muted">{outfit ? t('shop.owned') : t('shop.quantity', { amount: item.quantity })}
        {item.equipped && ` · ${t(item.kind === 'buff' ? 'shop.armed' : 'shop.equipped')}`}
      </p>}
      {availability.length > 0 && <ul className="space-y-1 pet-shop-muted">{availability.map(label => <li key={label}>{label}</li>)}</ul>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {outfit && <button type="button" className="pet-shop-button inline-flex items-center gap-1.5" aria-pressed={controls.previewIds.includes(item.id)}
          aria-label={t('shop.previewItem', { name })} onClick={() => controls.onPreview(item)}><Eye size={16} aria-hidden="true" />{t('shop.preview')}</button>}
        {canOrderAnother && <button type="button" className="pet-shop-button pet-shop-primary" aria-label={t('shop.buyItem', { name, gold: gold(item.price) })}
          disabled={controls.blocked || !item.can_purchase} onClick={() => controls.onAction(item, 'purchase')}>{t('shop.buy', { gold: gold(item.price) })}</button>}
        {inventory && (item.kind === 'food'
          ? <button type="button" className="pet-shop-button pet-shop-primary" aria-label={t('shop.feedItem', { name })}
              disabled={controls.blocked || !data.pet_enabled || !item.enabled || !canFeed} onClick={() => controls.onAction(item, 'feed')}>{t('shop.useFood')}</button>
          : <button type="button" className="pet-shop-button pet-shop-primary" aria-label={t(item.kind === 'buff' && !item.equipped ? 'shop.armItem' : item.equipped ? 'shop.removeItem' : 'shop.equipItem', { name })}
              disabled={controls.blocked || !data.pet_enabled || (!item.equipped && !item.enabled)}
              onClick={() => controls.onAction(item, 'equip')}>{t(item.kind === 'buff' ? item.equipped ? 'shop.disarm' : 'shop.arm' : item.equipped ? 'shop.remove' : 'shop.wear')}</button>)}
      </div>
    </div>
  </li>
}
