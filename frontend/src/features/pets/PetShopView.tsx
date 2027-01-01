import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Coins, ShoppingBag } from 'lucide-react'
import { useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { isAxiosError } from 'axios'
import { confirmDialog } from '../dialogs/queue'
import { useRewardsMe } from '../../services/rewards'
import { PetBuffs } from './PetCard'
import { clearPetOrder, createOrder, pendingPetOrder, refreshPetShop, savePetOrder, sendPetOrder, updatePetEquipment, usePetShop, type PetEquipment, type PetItem } from './shop'
import { usePet } from './usePet'
import { getPetStage } from './evolution'
import { PetStage } from './PetStage'
import { ShopItemCard, usePetItemName, type ShopItemAction } from './ShopItemCard'
import { InventoryTab } from './InventoryTab'

const filters = ['all', 'food', 'outfit', 'buff'] as const

export function PetShopView({ account }: { account: number }) {
  const { t } = useTranslation('pets')
  const { t: common } = useTranslation('common')
  const client = useQueryClient()
  const petQuery = usePet(account)
  const pet = petQuery.data?.pet
  const shop = usePetShop(account, Boolean(pet))
  const data = shop.data
  const wallet = useRewardsMe(account)
  const balance = data?.points_balance ?? wallet.data?.points_balance
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'inventory' ? 'inventory' : 'catalog'
  const [filter, setFilter] = useState<typeof filters[number]>('all')
  const [preview, setPreview] = useState<PetEquipment>({})
  const [eating, setEating] = useState(false)
  const [pending, setPending] = useState(() => pendingPetOrder(account))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [focusedItem, setFocusedItem] = useState('')
  const lock = useRef(false)
  const stageRef = useRef<HTMLElement>(null)
  const epoch = useRef(0)
  useEffect(() => () => { epoch.current++ }, [])
  useEffect(() => {
    if (!eating) return
    const timer = window.setTimeout(() => setEating(false), 1450)
    return () => window.clearTimeout(timer)
  }, [eating])
  const gold = (amount: number) => common('currency.amount', { amount })
  const itemName = usePetItemName()

  async function act(item?: PetItem, action?: ShopItemAction) {
    if (lock.current || !data) return
    lock.current = true
    setBusy(true)
    setError('')
    setNotice('')
    setFocusedItem(item?.id || pending?.item_id || '')
    const started = epoch.current
    let request = pending
    try {
      if (!request && item && action === 'purchase') {
        const confirmed = await confirmDialog(t('shop.confirmText', { name: itemName(item), gold: gold(item.price) }),
          { title: t('shop.confirmTitle'), confirmLabel: t('shop.confirmButton'), cancelLabel: t('cancel') })
        if (!confirmed || started !== epoch.current) return
      }
      if (!request && item && (action === 'purchase' || action === 'feed')) {
        request = createOrder(item, data.day, action)
        savePetOrder(account, request)
        setPending(request)
      }
      if (request) {
        await sendPetOrder(account, request)
        clearPetOrder(account, request)
        if (started === epoch.current) {
          setPending(null)
          setNotice(request.kind === 'purchase' ? 'shop.purchased' : 'notice.fed')
          if (request.kind === 'feed') setEating(true)
        }
      } else if (item?.slot && action === 'equip') {
        await updatePetEquipment(account, item.slot, item.equipped ? null : item.id)
        if (started === epoch.current) {
          const slot = item.slot
          setPreview(current => {
            const next = { ...current }
            delete next[slot]
            return next
          })
          setNotice(item.kind === 'buff' ? item.equipped ? 'shop.disarmDone' : 'shop.armDone' : item.equipped ? 'shop.removed' : 'shop.equipped')
        }
      }
      await refreshPetShop(client, account)
    } catch (failure) {
      const response = isAxiosError<{ detail?: { code?: string } }>(failure) ? failure.response : undefined
      const definitive = response && [400, 403, 404, 409, 422].includes(response.status)
      if (definitive && request) clearPetOrder(account, request)
      if (started === epoch.current) {
        if (definitive && request) setPending(null)
        setError(definitive ? response.data?.detail?.code || 'rejected' : 'network')
      }
      await refreshPetShop(client, account)
    } finally {
      lock.current = false
      if (started === epoch.current) setBusy(false)
    }
  }

  function tryOn(item: PetItem) {
    if (!item.slot) return
    const slot = item.slot
    const adding = preview[slot] !== item.id
    setPreview(current => {
      const next = { ...current }
      if (adding) next[slot] = item.id
      else delete next[slot]
      return next
    })
    const panel = stageRef.current
    if (adding && panel && panel.getBoundingClientRect().bottom < 96) {
      panel.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
  }

  const equipment = { ...data?.equipped, ...preview }
  const items = data?.items.filter(item => filter === 'all' || item.kind === filter) || []
  const inventory = data?.items.filter(item => item.owned) || []
  const previewIds = Object.values(preview)
  const shown = data?.items.filter(item => previewIds.includes(item.id)) || []
  const wearing = data?.items.filter(item => item.kind === 'outfit' && item.equipped) || []
  const pendingItem = data?.items.find(item => item.id === pending?.item_id)
  const blocked = busy || Boolean(pending) || Boolean(shop.isError)
  const controls = { blocked, focusedItem, busy, previewIds, onPreview: tryOn, onAction: (item: PetItem, action: ShopItemAction) => void act(item, action) }
  return <section className="pet-shop mx-auto max-w-6xl space-y-5 text-[color:var(--text)]" aria-labelledby="pet-shop-title">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <Link to="/pets" className="pet-shop-button inline-flex items-center gap-2"><ArrowLeft size={16} aria-hidden="true" />{t('shop.back')}</Link>
        <h1 id="pet-shop-title" className="mt-2 font-heading text-3xl font-bold sm:text-4xl">{t('shop.title')}</h1>
      </div>
      {balance !== undefined && <p className="pet-effect inline-flex items-center gap-2"><Coins size={18} aria-hidden="true" />{t('wallet', { gold: gold(balance) })}</p>}
    </header>
    {(petQuery.isError || shop.isError) && <div className="theme-card rounded-2xl p-4">
      <p role="alert">{t('shop.errors.network')}</p>
      <button type="button" className="pet-shop-button mt-2" onClick={() => { void petQuery.refetch(); if (pet) void shop.refetch() }}>{t('refresh')}</button>
    </div>}
    {(petQuery.isLoading || shop.isLoading) && <p role="status">{t('loading')}</p>}
    {petQuery.data && !pet && <p>{t('error.pet_not_adopted')} <Link className="underline" to="/pets">{t('chooseCompanion')}</Link></p>}
    {data && pet && <>
      {!data.pet_enabled && <p className="pet-shop-muted">{t('pausedDetail')}</p>}
      {pending && !busy && <div className="theme-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <p>{t('shop.pending', { name: pendingItem ? itemName(pendingItem) : pending.item_id })}</p>
        <button type="button" className="pet-shop-button" onClick={() => void act()}>{t('shop.retry')}</button>
      </div>}
      {error && <p role="alert" className="theme-card rounded-xl p-3">{t(`shop.errors.${error}`, { defaultValue: t('shop.errors.rejected') })}</p>}
      <p role="status" className={busy || notice ? 'pet-shop-muted' : 'sr-only'}>{busy ? t('saving') : notice ? t(notice) : ''}</p>
      <div className="pet-shop-layout">
        <aside ref={stageRef} className="pet-glass pet-shop-preview min-w-0 space-y-3 rounded-3xl p-4">
          <h2 className="text-lg font-bold">{t('shop.previewTitle')}</h2>
          <PetStage species={pet.species} stage={getPetStage(pet.level)} equipment={equipment}
            animation={eating ? 'eating' : !shown.length && (pet.mood === 'sleeping' || !pet.enabled) ? 'sleeping' : 'idle'} preview />
          <div className="flex flex-wrap items-center gap-2">
            <p className="pet-shop-muted">{t(shown.length ? 'shop.trying' : 'shop.wearing')}</p>
            {(shown.length ? shown : wearing).map(item => <span key={item.id} className="pet-effect">{itemName(item)}</span>)}
            {!shown.length && !wearing.length && <p className="pet-shop-muted">{t('shop.noOutfit')}</p>}
          </div>
          {shown.length > 0 && <button type="button" className="pet-shop-button" onClick={() => setPreview({})}>{t('shop.clearPreview')}</button>}
        </aside>
        <div className="min-w-0 space-y-4">
          <div className="pet-glass flex flex-wrap gap-2 rounded-2xl p-2" role="group" aria-label={t('shop.title')}>
            <button type="button" className="pet-shop-button pet-pill" aria-pressed={tab === 'catalog'} onClick={() => setParams({})}>{t('shop.catalog')}</button>
            <button type="button" className="pet-shop-button pet-pill inline-flex items-center gap-2" aria-pressed={tab === 'inventory'}
              aria-label={t('shop.inventoryCount', { amount: inventory.length })} onClick={() => setParams({ tab: 'inventory' })}>
              <ShoppingBag size={16} aria-hidden="true" />{t('shop.inventory')}<span className="rounded-full bg-[color:var(--card)] px-2 py-0.5 text-xs tabular-nums">{inventory.length}</span>
            </button>
          </div>
          {tab === 'catalog' ? <>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('shop.categories')}>
              {filters.map(value => <button key={value} type="button" className="pet-shop-button pet-pill" aria-pressed={filter === value} onClick={() => setFilter(value)}>{t(`shop.filters.${value}`)}</button>)}
            </div>
            {items.length ? <ul className="pet-shop-items">{items.map(item => <ShopItemCard key={item.id} item={item} data={data} controls={controls} />)}</ul>
              : <p className="pet-shop-muted">{t('shop.emptyCategory')}</p>}
            <p className="pet-shop-muted">{t('shop.sharedOutfits')}</p>
          </> : <InventoryTab items={inventory} data={data} pet={pet} controls={controls} />}
        </div>
      </div>
      <PetBuffs data={data} />
    </>}
  </section>
}
