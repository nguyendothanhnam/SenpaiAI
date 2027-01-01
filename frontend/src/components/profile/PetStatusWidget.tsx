import { useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, PawPrint, RotateCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { getPetStage, stageNameKey } from '../../features/pets/evolution'
import { PetPortrait } from '../../features/pets/PetCard'
import { usePet } from '../../features/pets/usePet'

export default function PetStatusWidget({ account }: { account: number }) {
  const { t } = useTranslation('profile')
  const { t: petText } = useTranslation('pets')
  const query = usePet(account)
  const [retrying, setRetrying] = useState(false)
  const retryLock = useRef(false)
  const pet = query.data?.pet
  if (pet && !pet.enabled) return null
  const failed = query.isError || retrying
  async function retry() {
    if (retryLock.current) return
    retryLock.current = true
    setRetrying(true)
    try { await query.refetch() }
    finally { retryLock.current = false; setRetrying(false) }
  }

  return <section className="theme-card grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-2xl p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-5" aria-labelledby="profile-pet-title">
    <div className={pet ? 'grid size-16 place-content-center [&>div]:scale-[.67] sm:size-24 sm:[&>div]:scale-100' : undefined}>
      {pet ? <PetPortrait species={pet.species} level={pet.level} compact /> : <span className="grid size-11 place-items-center rounded-xl bg-[color:var(--accent)] text-[color:var(--primary)]"><PawPrint size={20} aria-hidden="true" /></span>}
    </div>
    <div className="min-w-0">
      <h2 id="profile-pet-title" className="font-bold">{petText('title')}</h2>
      {failed && <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 text-xs font-medium text-[color:var(--text)] sm:text-sm">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
        <p role="alert">{t('redesign.petUnavailable')}</p>
      </div>}
      {query.isLoading && !retrying && <p role="status" className="mt-1 text-sm text-[color:var(--text-muted)]">{petText('loading')}</p>}
      {query.isSuccess && !pet && <p className="mt-1 text-sm text-[color:var(--text-muted)]">{petText('intro')}</p>}
      {pet && <>
        <p className="mt-0.5 break-words text-sm font-semibold">{pet.name || petText(`species.${pet.species}`)} <span className="text-xs text-[color:var(--text-muted)]">{t('redesign.petLevel', { level: pet.level })} · {petText(stageNameKey(pet.species, getPetStage(pet.level)))}</span></p>
        <div className="mt-2 grid max-w-xl grid-cols-2 gap-3">
          <Meter label={t('redesign.fullness')} value={pet.satiety} max={pet.max_satiety} />
          <Meter label={t('redesign.energy')} value={pet.happiness} max={pet.max_happiness} />
        </div>
      </>}
    </div>
    <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:justify-end">
      {failed && <button type="button" className="btn btn-outline min-h-11 gap-2 rounded-xl px-3" disabled={query.isFetching || retrying} onClick={() => void retry()}>
        <RotateCw size={15} aria-hidden="true" className={retrying ? 'motion-safe:animate-spin' : undefined} />
        {t(retrying ? 'redesign.petRetrying' : 'redesign.retry')}
      </button>}
      <Link to="/pets" className="btn btn-outline min-h-11 gap-2 rounded-xl px-3 text-[color:var(--text)]">
        {petText(query.isSuccess && !pet ? 'chooseCompanion' : 'open')}<ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  </section>
}

function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  return <div className="min-w-0">
    <div className="flex flex-wrap justify-between gap-x-1 text-xs text-[color:var(--text-muted)]"><span>{label}</span><span className="tabular-nums">{value}/{max}</span></div>
    <progress className="mt-1 block h-2 w-full appearance-none overflow-hidden rounded-full bg-[color:var(--border)] [&::-moz-progress-bar]:bg-[color:var(--primary)] [&::-webkit-progress-bar]:bg-[color:var(--border)] [&::-webkit-progress-value]:bg-[color:var(--primary)]" value={value} max={max} aria-label={label} />
  </div>
}
