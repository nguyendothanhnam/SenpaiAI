import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PetAvatar2D, type PetAnimation } from './PetAvatar2D'
import type { PetEquipment } from './shop'
import type { PetStage as EvolutionStage } from './evolution'
import type { PetSpecies } from './types'

const scenes = ['tatami', 'bamboo', 'sakura'] as const
type Scene = typeof scenes[number]

function usePetScene() {
  const [scene, set] = useState<Scene>(() => {
    try {
      const value = localStorage.getItem('senpai-pet-scene')
      return scenes.find(scene => scene === value) || 'tatami'
    } catch { return 'tatami' }
  })
  const setScene = (scene: Scene) => {
    set(scene)
    try { localStorage.setItem('senpai-pet-scene', scene) } catch { /* optional preference */ }
  }
  return { scene, setScene }
}

function StageBackdrop({ scene }: { scene: Scene }) {
  const id = useId()
  const palette = {
    tatami: ['#ffeace', '#efba8c', '#8e946a'],
    bamboo: ['#eff6c6', '#a2c2a7', '#689185'],
    sakura: ['#6c628a', '#c77e9c', '#585671'],
  }[scene]

  return <svg className="pet-scene" viewBox="0 0 520 318" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id={id} x2="0" y2="1">
      <stop stopColor={palette[0]} /><stop offset="1" stopColor={palette[1]} />
    </linearGradient></defs>
    <path d="M0 0h520v318H0Z" fill={`url(#${id})`} />
    {scene === 'tatami' ? <>
      <path d="M0 206h520v112H0Z" fill="#c9bd86" />
      <path d="M0 205h520M0 264h520M92 318l64-112m291 112-77-112m-110 112V206" stroke="#7e795c" strokeOpacity=".65" strokeWidth="4" />
      <path d="M0 219h520m-520 13h520m-520 21h520m-520 24h520m-520 14h520m-520 15h520" stroke="#eee3aa" strokeOpacity=".65" />
      <g transform="translate(49 36)">
        <rect x="0" y="0" width="172" height="132" rx="8" fill="#9b6555" />
        <rect x="8" y="8" width="156" height="116" rx="3" fill="#fff4d9" />
        <circle cx="118" cy="38" r="24" fill="#f4b38c" />
        <path d="m8 108 50-45 32 25 27-18 47 34v20H8Z" fill="#d7beab" />
        <path d="M62 8v116m50-116v116M8 43h156M8 83h156" fill="none" stroke="#9b6555" strokeWidth="3" />
        <path d="M-9 132h190" stroke="#ad7b63" strokeLinecap="round" strokeWidth="8" />
      </g>
      <path d="M389 31h69v151h-69Z" fill="#986353" />
      <path d="M395 38h57v124h-57Z" fill="#fff0cc" />
      <path d="M404 59q32-16 38 2t-16 41q-16 17 8 41m-30-61q15 3 18 13" fill="none" stroke="#c58367" strokeWidth="4" strokeLinecap="round" />
      <path d="M412 187q-2-29 14-45m-3 31q14-21 26-15m-31 25q-11-21-24-19" fill="none" stroke="#777f5b" strokeWidth="3" />
      <path d="M400 184h41l-6 22h-29Z" fill="#af7358" />
      <ellipse cx="262" cy="266" rx="131" ry="26" fill="#b08068" opacity=".48" />
      <ellipse cx="262" cy="262" rx="126" ry="20" fill="#e3ab83" />
    </> : <>
      <circle cx="345" cy="79" r={scene === 'bamboo' ? 35 : 27} fill={scene === 'bamboo' ? '#fff7cd' : '#ffe7d4'} />
      <path d="M0 177Q83 111 167 177t187-16 166 14v143H0Z" fill={palette[2]} opacity=".58" />
      <path d="M0 207q120-54 249-15t271-10v136H0Z" fill={palette[2]} />
      <path d="M0 247q107-23 200-3t320-5v79H0Z" fill={scene === 'bamboo' ? '#88a38b' : '#796480'} />
      <ellipse cx="257" cy="265" rx="145" ry="20" fill={scene === 'bamboo' ? '#a8be9a' : '#a28191'} opacity=".68" />
      {scene === 'bamboo' ? <g fill="none" strokeLinecap="round">
        <path d="M25 0 55 238M96 0 93 155m351-155-29 187M502 0l-24 231" stroke="#577f67" strokeWidth="12" />
        <path d="M28 53l11-2m0 62 10-2m-5 54 10-2m34-114h14m-15 62h14m332-56 13 2m-23 55 12 1m61-44 12 1m-19 61 11 1m-22 56 15 1" stroke="#d2daaa" strokeWidth="3" />
        <path d="M38 80Q64 51 101 62M52 158q45-40 82-18M420 126q-37-45-76-39m144 67q-52-13-79 11M100 44q22-21 41-15" stroke="#577f67" strokeWidth="4" />
        <path d="M63 64q6-28 29-29-5 22-29 29Zm24 71q26-18 41-2-19 14-41 2Zm-22 18q25-8 38 10-21 8-38-10Zm333-48q-26-6-33-27 25 1 33 27Zm40 52q-23-22-38-9 18 17 38 9Zm24 1q-4 23-31 27 8-20 31-27Z" fill="#699178" />
      </g> : <>
        <path d="M514 171Q496 88 432 42 400 22 360 9m86 45q13-37 4-54m30 89q-45-11-74-5m-32-53-21 25" fill="none" stroke="#62475d" strokeWidth="8" strokeLinecap="round" />
        <g fill="#f5b0bb" opacity=".88">
          <circle cx="453" cy="20" r="27" /><circle cx="413" cy="29" r="20" /><circle cx="392" cy="9" r="20" /><circle cx="370" cy="25" r="19" />
          <circle cx="482" cy="57" r="24" /><circle cx="511" cy="64" r="24" /><circle cx="422" cy="71" r="21" /><circle cx="453" cy="68" r="17" />
          <circle cx="493" cy="100" r="13" /><circle cx="511" cy="111" r="20" />
          <path d="M45 82q-13-12-1-13 9 3 1 13Zm37 68q-17-3-9-11 9-1 9 11Zm25-96q-12-4-7-11 9-2 7 11Zm244 92q-13-8-4-12 9-1 4 12Zm57 41q-17-3-8-11 9-1 8 11Z" />
        </g>
        <path d="M40 237v-28h14v28m-21-28 14-10 14 10Z" fill="#b98381" /><path d="M43 211h8v13h-8Z" fill="#ffe5a8" />
      </>}
    </>}
    <path d="M0 275q85-14 136 43H0Zm520 0q-85-14-136 43h136Z" fill="#453446" opacity=".12" />
  </svg>
}

export function PetStage({ species, stage = 'baby', equipment, animation = 'idle', reaction, onPet, changeScene = false, preview = false }: {
  species: PetSpecies
  stage?: EvolutionStage
  equipment?: PetEquipment
  animation?: PetAnimation
  reaction?: number
  onPet?: () => void
  changeScene?: boolean
  preview?: boolean
}) {
  const { t } = useTranslation('pets')
  const { scene, setScene } = usePetScene()
  const id = useId()
  const avatar = <PetAvatar2D species={species} stage={stage} equipment={equipment} animation={animation} reaction={reaction} />

  return <div className="min-w-0">
    <div className={`pet-stage ${preview ? 'pet-stage-preview' : ''}`} data-scene={scene} data-sleeping={animation === 'sleeping'}>
      <StageBackdrop scene={scene} />
      <span className="pet-stage-caption">{t(`stage.scenes.${scene}`)}</span>
      <div className="pet-stage-dim" aria-hidden="true" />
      {onPet ? <button type="button" className="pet-stage-figure pet-pet-target" onClick={onPet} aria-label={t('stage.pet')}>{avatar}</button>
        : <div className="pet-stage-figure">{avatar}</div>}
      {animation === 'happy' && <p className="pet-stage-speech" role="status"><b lang="ja">{t('stage.greeting')}</b><span>{t('stage.greetingMeaning')}</span></p>}
    </div>
    {changeScene && <div className="mt-3 flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="pet-shop-muted">{t('stage.scene')}</label>
      <select id={id} className="pet-shop-button" value={scene} onChange={event => setScene(event.target.value as Scene)}>
        {scenes.map(value => <option key={value} value={value}>{t(`stage.scenes.${value}`)}</option>)}
      </select>
    </div>}
  </div>
}
