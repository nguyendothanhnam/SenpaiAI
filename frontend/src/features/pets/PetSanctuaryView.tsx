import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, Cat, Coins, Dog, Heart, Moon, Pencil, ShoppingBag, Utensils } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useRewardsMe } from '../../services/rewards'
import { PetBuffs, PetStats } from './PetCard'
import type { PetSpecies } from './types'
import { usePet, usePetActions } from './usePet'
import { usePetItemName } from './ShopItemCard'
import { usePetShop } from './shop'
import { getPetStage, stageLevels, stageNameKey, type PetStage as EvolutionStage } from './evolution'
import { PetStage } from './PetStage'

const button = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-[color:var(--primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--card)] disabled:cursor-not-allowed disabled:opacity-60'
const primary = `${button} pet-shop-primary`
const secondary = `${button} border border-[color:var(--border)] bg-[color:var(--bg-elevated)] text-[color:var(--text)]`
const input = 'min-h-12 w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-[color:var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]'
const muted = 'text-sm text-[color:var(--text-muted)]'

export function PetSanctuaryView({ account }: { account: number }) {
  const { t, i18n } = useTranslation('pets')
  const { t: common } = useTranslation('common')
  const query = usePet(account)
  const actions = usePetActions(account)
  const [species, setSpecies] = useState<PetSpecies>('cat')
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState('')
  const [sample, setSample] = useState<PetSpecies>()
  const [stagePreview, setStagePreview] = useState<EvolutionStage>()
  const [rest, setRest] = useState<boolean>()
  const [gesture, setGesture] = useState<{ kind: 'idle' | 'happy' | 'eating'; sequence: number }>({ kind: 'idle', sequence: 0 })
  const state = query.data
  const pet = state?.pet
  const itemName = usePetItemName()
  const shop = usePetShop(account, Boolean(pet))
  const wallet = useRewardsMe(account)
  const balance = pet?.points_balance ?? wallet.data?.points_balance
  const busy = actions.isLoading || query.isFetching
  const error = (actions.error || query.error) as { response?: { data?: { detail?: { code?: string } } } } | undefined
  const errorKey = `error.${error?.response?.data?.detail?.code}`
  const resting = !pet?.enabled || (rest ?? pet.mood === 'sleeping')
  const animation = pet?.enabled && gesture.kind !== 'idle' ? gesture.kind : resting ? 'sleeping' : 'idle'

  useEffect(() => {
    if (gesture.kind === 'idle') return
    const timer = window.setTimeout(() => setGesture(current => ({ ...current, kind: 'idle' })), gesture.kind === 'happy' ? 1800 : 1450)
    return () => window.clearTimeout(timer)
  }, [gesture])

  function react(kind: 'happy' | 'eating') {
    setGesture(current => ({ kind, sequence: current.sequence + 1 }))
  }

  async function apply(action: Parameters<typeof actions.run>[0], message: string) {
    setNotice('')
    const result = await actions.run(action)
    if (result) {
      setNotice(message)
      if (action.action === 'rename') setEditing(false)
      if (action.action === 'feed' || action.action === 'inventory_feed') {
        setSample(undefined)
        setStagePreview(undefined)
        setRest(undefined)
        react('eating')
      }
      if (action.action === 'set_enabled') {
        setRest(undefined)
        setGesture(current => ({ ...current, kind: 'idle' }))
      }
    }
  }

  function submitAdoption(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void apply({ action: 'adopt', species, name: name.trim() || undefined }, 'notice.adopted')
  }

  function submitName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (name.trim()) void apply({ action: 'rename', name }, 'notice.renamed')
  }

  function refresh() {
    actions.reset()
    setNotice('')
    void query.refetch()
    if (pet) void shop.refetch()
  }

  const tooLittleGold = pet ? pet.points_balance < pet.food_price : false
  const food = shop.data?.items.filter(item => item.kind === 'food' && item.quantity > 0) ?? []
  const foodCount = shop.data && food.reduce((total, item) => total + item.quantity, 0)
  const mealLimit = shop.data?.limits.meals_per_day
  const stage = getPetStage(pet?.level ?? 1)
  const mood = pet?.enabled ? t(stage === 'elder' && pet.mood === 'normal' ? 'evolution.calm' : `mood.${pet.mood}`) : t('pausedLabel')
  const gold = (amount: number) => common('currency.amount', { amount })
  const canFeed = Boolean(pet?.enabled && pet.can_feed && !tooLittleGold && !busy && !query.isError)
  const feed = () => { if (state && canFeed) void apply({ action: 'feed', day: state.day }, 'notice.fed') }
  const petHead = () => {
    if (!pet?.enabled) return
    if (rest) setRest(false)
    react('happy')
  }

  return (
    <section aria-labelledby="pet-page-title" className="mx-auto max-w-6xl space-y-5 text-[color:var(--text)] sm:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/profile" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[color:var(--primary)] hover:underline">
            <ArrowLeft aria-hidden="true" size={16} />{t('backToProfile')}
          </Link>
          <h1 id="pet-page-title" className="font-heading text-3xl font-bold sm:text-4xl">{t('pageTitle')}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/pets/shop" className={secondary}><ShoppingBag size={18} aria-hidden="true" />{t('shop.title')}</Link>
          {balance !== undefined && <p className="inline-flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[color:var(--accent)] px-4 py-2 font-semibold">
            <Coins aria-hidden="true" size={18} className="text-[color:var(--primary)]" />
            {t('wallet', { gold: gold(balance) })}
          </p>}
        </div>
      </header>

      {error && <div className="theme-card flex flex-wrap items-center justify-between gap-2 p-4">
        <p role="alert" className="text-sm">{t(i18n.exists(errorKey, { ns: 'pets' }) ? errorKey : 'error.fallback')}</p>
        <button type="button" className={secondary} disabled={busy} onClick={refresh}>{t('refresh')}</button>
      </div>}
      <div role="status" className={notice || actions.isLoading || query.isLoading ? 'rounded-xl bg-[color:var(--accent)] px-4 py-3 text-sm' : 'sr-only'}>
        {actions.isLoading ? t('saving') : query.isLoading ? t('loading') : notice ? t(notice) : ''}
      </div>

      {state && !pet && <section className="pet-glass grid gap-5 rounded-3xl p-4 sm:p-6 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)] lg:items-center lg:gap-8">
        <PetStage species={species} changeScene />
        <form className="min-w-0 space-y-4" onSubmit={submitAdoption}>
          <h2 className="text-xl font-bold">{t('chooseCompanion')}</h2>
          <p className={muted}>{t('intro')}</p>
          <fieldset disabled={busy} className="grid grid-cols-2 gap-2">
            <legend className="mb-2 text-sm font-semibold">{t('speciesLabel')}</legend>
            {([{ id: 'cat', Icon: Cat }, { id: 'dog', Icon: Dog }] as const).map(({ id, Icon }) =>
              <label key={id} className="flex min-h-12 cursor-pointer flex-wrap items-center gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-2 py-2 font-semibold has-[:checked]:border-[color:var(--primary)] has-[:checked]:bg-[color:var(--accent)] sm:px-3">
                <input type="radio" name="species" value={id} checked={species === id} onChange={() => setSpecies(id)} className="accent-[color:var(--primary)]" />
                <Icon aria-hidden="true" size={18} />{t(`species.${id}`)}
              </label>,
            )}
          </fieldset>
          <label htmlFor="pet-adopt-name" className="block text-sm font-semibold">{t('optionalName')}</label>
          <input id="pet-adopt-name" value={name} onChange={event => setName(event.target.value)} disabled={busy}
            maxLength={96} autoComplete="off" aria-describedby="pet-adopt-help" className={input} />
          <p id="pet-adopt-help" className={muted}>{t('nameHelp')}</p>
          <button type="submit" className={primary} disabled={busy || query.isError}>{t(species === 'cat' ? 'adoptCat' : 'adoptDog')}</button>
        </form>
      </section>}

      {pet && state && <>
        <section className="pet-glass grid gap-5 rounded-3xl p-4 sm:p-6 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)] lg:gap-8">
          <div className="min-w-0">
            <PetStage species={sample || pet.species} stage={stagePreview ?? stage} equipment={shop.data?.equipped} animation={animation} reaction={gesture.sequence} onPet={pet.enabled ? petHead : undefined} changeScene />
            <div className="pet-preview-controls mt-3" role="group" aria-label={t('stage.previewSpecies')}>
              <span className={muted}>{t('stage.previewSpecies')}</span>
              {(['cat', 'dog'] as const).map(value => <button key={value} type="button" className="pet-shop-button pet-pill" aria-pressed={(sample || pet.species) === value} onClick={() => setSample(value === pet.species ? undefined : value)}>
                {t(`stage.species.${value}`)}
              </button>)}
            </div>
            <div className="pet-preview-controls pet-preview-stages mt-2" role="group" aria-label={t('evolution.preview')}>
              <span className={muted}>{t('evolution.preview')}</span>
              {(Object.keys(stageLevels) as EvolutionStage[]).map(value => <button key={value} type="button"
                className="pet-shop-button pet-pill" data-preview-stage={value} aria-pressed={(stagePreview ?? stage) === value}
                aria-label={t('evolution.pill', { level: stageLevels[value], name: t(`evolution.labels.${value}`) })}
                onClick={() => setStagePreview(value === stage ? undefined : value)}>
                <span>{t('level', { level: stageLevels[value] })}</span>
                <span className="pet-preview-name">{t(`evolution.labels.${value}`)}</span>
              </button>)}
            </div>
            {(sample || stagePreview) && <button type="button" className="mt-1 min-h-11 text-sm font-semibold text-[color:var(--primary)] underline underline-offset-4"
              onClick={() => { setSample(undefined); setStagePreview(undefined) }}>{t('evolution.reset')}</button>}
          </div>
          <div className="min-w-0 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="break-words text-2xl font-extrabold">{pet.name || t(`species.${pet.species}`)}</h2>
                <p className={muted}>{t('level', { level: pet.level })} · {t(stageNameKey(pet.species, stage))} · {mood}</p>
              </div>
              {pet.enabled && !editing && <button type="button" className={secondary} disabled={busy}
                onClick={() => { setName(pet.name || ''); setEditing(true) }}>
                <Pencil aria-hidden="true" size={16} />{t('rename')}
              </button>}
            </div>
            {pet.enabled && editing && <form onSubmit={submitName} className="space-y-3 rounded-xl bg-[color:var(--accent)] p-3">
              <label htmlFor="pet-edit-name" className="block text-sm font-semibold">{t('name')}</label>
              <input id="pet-edit-name" value={name} onChange={event => setName(event.target.value)} disabled={busy} required
                autoFocus maxLength={96} autoComplete="off" aria-describedby="pet-edit-help" className={input} />
              <p id="pet-edit-help" className={muted}>{t('nameHelp')}</p>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={primary} disabled={busy || !name.trim() || query.isError}>{t('saveName')}</button>
                <button type="button" className={secondary} disabled={actions.isLoading} onClick={() => setEditing(false)}>{t('cancel')}</button>
              </div>
            </form>}
            <PetStats pet={pet} />
            {pet.enabled && <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} onClick={petHead}><Heart size={17} aria-hidden="true" />{t('stage.pet')}</button>
              <a href="#pet-meal" className={secondary}><Utensils size={17} aria-hidden="true" />{t('mealOptions')}</a>
              <button type="button" className={secondary} aria-pressed={resting} onClick={() => {
                setRest(!resting)
                setGesture(current => ({ ...current, kind: 'idle' }))
              }}><Moon size={17} aria-hidden="true" />{t(resting ? 'stage.wake' : 'stage.sleep')}</button>
            </div>}
            {!pet.enabled && <p className={muted}>{t('pausedDetail')}</p>}
            {pet.enabled && pet.mood === 'sleeping' && <p className={muted}>{t('sleepingHelp')}</p>}
          </div>
        </section>

        <PetBuffs data={shop.data} unavailable={shop.isError} loading={shop.isLoading} />
        {pet.enabled && <div className="grid gap-4 lg:grid-cols-2">
          <section id="pet-meal" className="pet-glass scroll-mt-24 space-y-3 rounded-3xl p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-lg font-bold"><Utensils aria-hidden="true" size={19} className="text-[color:var(--primary)]" />{t('mealOptions')}</h2>
            {mealLimit !== undefined && <p className={muted}>{t('mealLimit', { amount: mealLimit })}</p>}
            {pet.fed_today && <p className="text-sm font-medium">{t('mealUsed')}</p>}
            {foodCount !== undefined && <p className={muted}>{t('mealInventory', { amount: foodCount })}</p>}
            {shop.isError && <p role="alert">{t('mealInventoryError')}</p>}
            {food.map(item => <button key={item.id} type="button" data-feed-item={item.id}
              className={primary + ' w-full flex-wrap justify-between'}
              disabled={busy || query.isError || shop.isError || shop.isFetching || !pet.enabled ||
                !pet.can_feed || !item.enabled || !shop.data?.pet_enabled || state.day !== shop.data?.day}
              onClick={() => void apply({ action: 'inventory_feed', item, day: state.day }, "notice.fed")}>
              <span>{t('shop.feedItem', {name:itemName(item)})}</span>
              <span className="tabular-nums">{t('shop.quantity', { amount: item.quantity })}</span>
            </button>)}
            <Link to="/pets/shop?tab=inventory" className={secondary}><ShoppingBag size={17} aria-hidden="true" />{t('shop.inventory')}</Link>
            <h3 className="font-semibold">{t('meal')}</h3>
            <p className="text-sm">{t('goldMealHint')}</p>
            <p className={muted}>{t('mealHelp', { satiety: pet.food_satiety, happiness: pet.food_happiness })}</p>
            {pet.can_feed && tooLittleGold && errorKey !== 'error.insufficient_points' && <p className="text-sm font-medium">{t('error.notEnoughGold')}</p>}
            <button type="button" className={food.length ? secondary : primary} disabled={!canFeed || shop.isLoading} onClick={feed}>
              {pet.fed_today ? t('fed') : !pet.can_feed ? t('full') : t('feedGold', { gold: gold(pet.food_price) })}
            </button>
          </section>
          <section className="pet-glass space-y-3 rounded-3xl p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-lg font-bold"><BookOpen aria-hidden="true" size={19} className="text-[color:var(--primary)]" />{t('learnTitle')}</h2>
            <p className={muted}>{t('learnHelp')}</p>
            {pet.studied_today && <p className="text-sm font-medium">{t('studyDone')}</p>}
            {pet.study_ready && <button type="button" className={secondary} disabled={busy || query.isError}
              onClick={() => void apply({ action: 'claim_study', day: state.day }, 'notice.claimed')}>{t('claim')}</button>}
            <div className="flex flex-wrap gap-x-4">
              <Link to="/daily" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[color:var(--primary)] hover:underline">
                {t('dailyLink')}<ArrowUpRight aria-hidden="true" size={15} />
              </Link>
              <Link to="/games" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[color:var(--primary)] hover:underline">
                {t('gamesLink')}<ArrowUpRight aria-hidden="true" size={15} />
              </Link>
            </div>
          </section>
        </div>}

        <section className="pet-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-4 sm:p-5">
          <div className="min-w-0">
            <h2 className="text-lg font-bold">{t('careTitle')}</h2>
            <p className={muted}>{t('careHelp')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!error && <button type="button" className={secondary} disabled={busy} onClick={refresh}>{t('refresh')}</button>}
            <button type="button" className={pet.enabled ? secondary : primary} disabled={busy || query.isError}
              onClick={() => {
                setEditing(false)
                void apply({ action: 'set_enabled', enabled: !pet.enabled }, pet.enabled ? 'notice.paused' : 'notice.resumed')
              }}>{t(pet.enabled ? 'pause' : 'resume')}</button>
          </div>
        </section>
      </>}
    </section>
  )
}
