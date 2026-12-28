import { ArrowRight, PawPrint, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { usePet } from './usePet'
import type { PetProfile, PetSpecies } from './types'
import type { PetEquipment, PetShopData } from './shop'
import { getPetStage, nextPetStage, stageNameKey } from './evolution'
import { PetAvatar2D } from './PetAvatar2D'
import './pet.css'

export function PetPortrait({ species, level, compact = false, equipment }: {
  species: PetSpecies; level: number; compact?: boolean; equipment?: PetEquipment
}) {
  return (
    <div className={`pet-portrait grid shrink-0 place-items-center rounded-3xl border border-[color:var(--border)] ${compact ? 'size-24' : 'aspect-square w-full max-w-[240px]'}`}>
      <PetAvatar2D species={species} stage={getPetStage(level)} equipment={equipment} />
    </div>
  )
}

export function PetBuffs({ data, unavailable, loading }: { data?: PetShopData; unavailable?: boolean; loading?: boolean }) {
  const { t } = useTranslation('pets')
  const effects = data ? [
    ['pet_exp_percent', data.buffs.pet_exp_percent, 'equipped'],
    ['next_study_exp', data.buffs.next_study_exp, 'today'],
    ['minigame_gold', data.buffs.minigame_gold, 'round'],
    ['minigame_seconds', data.buffs.duration_bonus_seconds, 'round'],
  ] as const : []
  const active = effects.filter(([, amount]) => amount > 0)
  return <section className="pet-glass space-y-3 rounded-3xl p-4 sm:p-5">
    <h2 className="flex items-center gap-2 text-lg font-bold"><Sparkles size={19} aria-hidden="true" className="text-[color:var(--primary)]" />{t('shop.buffs')}</h2>
    {active.length > 0
      ? <ul className="flex flex-wrap gap-2">{active.map(([key, amount, duration]) => <li key={key} className="pet-effect flex flex-wrap items-center gap-2">
        {t(`shop.effects.${key}`, { amount })}<span className="rounded-full border border-[color:var(--border)] bg-[color:var(--card)] px-2 py-0.5 text-xs">{t(`stage.duration.${duration}`)}</span>
      </li>)}</ul>
      : <p className="pet-shop-muted">{t(loading ? 'loading' : unavailable ? 'stage.buffsUnavailable' : data && !data.pet_enabled ? 'pausedDetail' : 'shop.noBuff')}</p>}
  </section>
}

function PetMeter({ label, value, max }: { label: string; value: number; max: number }) {
  const ratio = Math.min(100, Math.max(0, max > 0 ? value / max * 100 : 0))
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-semibold">
        <span>{label}</span><span className="tabular-nums text-[color:var(--text-muted)]">{value} / {max}</span>
      </div>
      <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}
        className="h-2.5 overflow-hidden rounded-full border border-[color:var(--border)] bg-[color:var(--accent)]">
        <div className="h-full rounded-full bg-[color:var(--primary)] motion-safe:transition-[width] motion-safe:duration-500"
          style={{ width: `${ratio}%` }} />
      </div>
    </div>
  )
}

export function PetStats({ pet }: { pet: PetProfile }) {
  const { t } = useTranslation('pets')
  const evolution = nextPetStage(pet.level)
  return (
    <div className="grid gap-3">
      <div className="space-y-1.5">
        {pet.next_level_exp !== null && <PetMeter
          label={t('stage.meters.exp')}
          value={pet.exp - pet.level_start_exp} max={pet.next_level_exp - pet.level_start_exp}
        />}
        <p className="text-sm font-medium text-[color:var(--text-muted)]">
          {evolution ? t('evolution.hint', { count: evolution.remaining, name: t(stageNameKey(pet.species, evolution.next)) })
            : t('evolution.max')}
        </p>
      </div>
      <PetMeter label={t('stage.meters.satiety')} value={pet.satiety} max={pet.max_satiety} />
      <PetMeter label={t('stage.meters.happiness')} value={pet.happiness} max={pet.max_happiness} />
    </div>
  )
}

export function PetCard({ account }: { account: number }) {
  const { t } = useTranslation('pets')
  const query = usePet(account)
  const pet = query.data?.pet
  if (pet && !pet.enabled) return null
  const stage = getPetStage(pet?.level ?? 1)

  return (
    <section className="theme-card space-y-4 rounded-3xl p-4 sm:p-6" aria-labelledby="profile-pet-title">
      <div className="flex flex-wrap items-center gap-4">
        {pet
          ? <PetPortrait species={pet.species} level={pet.level} compact />
          : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[color:var(--accent)] text-[color:var(--primary)]"><PawPrint aria-hidden="true" size={22} /></span>}
        <div className="min-w-0 flex-1">
          <h2 id="profile-pet-title" className="text-lg font-semibold">{t('title')}</h2>
          {pet && <>
            <p className="break-words text-xl font-bold">{pet.name || t(`species.${pet.species}`)}</p>
            <p className="text-sm text-[color:var(--text-muted)]">
              {t('level', { level: pet.level })} · {t(stageNameKey(pet.species, stage))} · {t(stage === 'elder' && pet.mood === 'normal' ? 'evolution.calm' : `mood.${pet.mood}`)}
            </p>
          </>}
          {query.isLoading && <p role="status">{t('loading')}</p>}
          {query.isError && !pet && <p role="alert">{t('error.fallback')}</p>}
          {query.data && !pet && <p className="text-sm text-[color:var(--text-muted)]">{t('intro')}</p>}
        </div>
        <Link to="/pets" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[color:var(--border)] px-3 font-semibold focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]">
          {t(query.data && !pet ? 'chooseCompanion' : 'open')}<ArrowRight aria-hidden="true" size={16} />
        </Link>
      </div>
      {pet && <PetStats pet={pet} />}
    </section>
  )
}
