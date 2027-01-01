import { useTranslation } from 'react-i18next'
import type { PetEquipment } from './shop'
import { stageNameKey, type PetStage } from './evolution'
import type { PetSpecies } from './types'

export type PetAnimation = 'idle' | 'happy' | 'eating' | 'sleeping'

export function PetAvatar2D({ species, stage, animation = 'idle', equipment, reaction = 0 }: {
  species: PetSpecies
  stage: PetStage
  animation?: PetAnimation
  equipment?: PetEquipment
  reaction?: number
}) {
  const { t } = useTranslation('pets')
  const cat = species === 'cat'
  const baby = stage === 'baby'
  const elder = stage === 'elder'
  const fur = cat ? '#ffc46f' : '#eaa15f'
  const shade = cat ? '#e99249' : '#c97846'
  const cream = '#fff2d6'
  const outline = '#663d39'

  return <svg className="pet-avatar" data-species={species} data-stage={stage} data-animation={animation} viewBox="0 0 320 250" role="img" aria-label={t('evolution.avatar', { species: t(`stage.species.${species}`), stage: t(stageNameKey(species, stage)) })}>
    <g transform={baby ? 'translate(160 225) scale(.88) translate(-160 -225)' : undefined}>
      <ellipse cx="164" cy="224" rx="93" ry="12" fill="#2c1d34" opacity=".19" />
      <g key={reaction} className="pet-motion">
        <g className="pet-character" stroke={outline} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <g className="pet-tail" fill="none">
            {cat ? <>
              <path d="M203 201c29 8 54-11 52-36-2-12-13-17-18-9" strokeWidth="21" />
              <path d="M203 201c29 8 54-11 52-36-2-12-13-17-18-9" stroke={shade} strokeWidth="14" />
              <path d="m251 180 8 1m-10-19 7-3" stroke="#bc623e" strokeWidth="3" />
            </> : <>
              <path d="M201 197c46 15 62-19 48-40-10-15-34-8-31 8 1 7 8 9 14 6" strokeWidth="30" />
              <path d="M201 197c46 15 62-19 48-40-10-15-34-8-31 8 1 7 8 9 14 6" stroke={fur} strokeWidth="23" />
              <path d="M235 181c-10 4-21-1-23-11-2-5 0-11 3-16" stroke={cream} strokeWidth="7" />
            </>}
          </g>
          <path d="M101 204c1-34 19-55 57-55 39 0 61 21 62 56 0 16-9 20-26 20h-71c-14 0-22-6-22-21Z" fill={fur} />
          <ellipse cx="161" cy="197" rx="35" ry="24" fill={cream} stroke="none" />
          {equipment?.shirt && <g data-accessory="shirt" data-item={equipment.shirt}>
            <path d="M116 166c-8 10-13 24-15 38 35 18 84 18 119-1-2-16-9-28-16-36l-26-9-18 19-18-20Z" fill="#517b74" />
            <path d="m142 159 18 18 18-18m-18 20v35" fill="none" stroke="#f4dfaf" strokeWidth="4" />
            <path d="M188 185h15v8c0 7-15 7-15 0Z" stroke="#cee4cd" strokeWidth="2" fill="#305b59" />
          </g>}
          <path d="M105 208c0-12 24-15 36-2 4 6 4 14 0 19h-20c-9 0-16-6-16-17Zm74 17c-4-6-4-14 0-19 11-13 36-10 36 2s-6 17-16 17Z" fill={cream} />
          <path d="m121 216 2 7m15-7 1 7m43-7-1 7m17-7-2 7" stroke="#ca917a" strokeWidth="2.4" />
          {stage === 'adult' && <g data-evolution="collar" strokeWidth="2.5">
            <path d="M110 160q50 23 100 0l-3 13q-47 22-94 0Z" fill="#d94c3c" />
            <path d="M121 168q38 14 78 0" fill="none" stroke="#ff9780" strokeWidth="2" />
            <circle cx="160" cy="184" r="9.5" fill="#ffc34b" />
            <path d="M154 181q2-4 5-4" fill="none" stroke="#fff4bd" strokeWidth="2.5" />
            <path d="M160 187v6" strokeWidth="2" />
            <circle cx="160" cy="186" r="2" fill={outline} stroke="none" />
          </g>}
          <g className="pet-head" transform={baby ? undefined : 'translate(12.8 0) scale(.92)'}>
            <g transform={stage === 'adult' ? 'translate(0 -18) scale(1 1.18)' : undefined}>
              <g className="pet-ears" fill={fur}>
                <path d={cat ? 'M92 105 83 43c-1-8 5-10 12-6 20 9 33 19 44 35Zm91-33c13-17 28-27 44-35 7-3 12 0 11 7l-9 61Z' : 'M95 107c-4-14-11-33-10-57 1-13 8-16 18-9 16 10 25 22 32 39Zm89-27c8-17 17-28 31-38 11-8 19-4 20 9 1 24-7 43-10 56Z'} />
                <path d="m98 51 8 35 22-11c-8-9-19-17-30-24Zm124 0-8 35-22-11c8-9 19-17 30-24Z" fill="#ee9f96" stroke="none" />
              </g>
            </g>
            <path d="M77 127c0-39 32-65 83-65s83 27 83 65c0 31-25 51-83 51-56 0-83-20-83-51Z" fill={fur} />
            <path d={cat
              ? 'M89 139c13-9 22-10 37-4 10 4 14 2 23-4 6-4 15-4 21 0 9 6 14 8 24 4 15-6 24-5 37 4-6 23-32 34-71 34s-65-11-71-34Z'
              : 'M84 129c13 11 21 12 31 6 12-7 18-12 30-8 10 3 20 3 30 0 12-4 18 1 30 8 10 6 19 5 31-6-2 25-26 44-76 44s-74-19-76-44Z'} fill={cream} stroke="none" />
            {cat ? <path d="m145 67 5 15m11-16v18m14-17-5 15m-87 39 12 3m-10 10 11 1m141-14-12 3m10 10-11 1" stroke="#d78549" strokeWidth="4" />
              : !elder && <path d="M109 106c8-6 17-7 23-2m56 0c6-5 15-4 23 2" stroke={cream} strokeWidth="6" />}
            {elder && <g data-evolution="silver" stroke="none">
              <path d="M87 127q8 10 23 13l-8 3 13 6-10 1 10 8q-19-4-28-19l6 1Z" fill="#ded9ce" />
              <path d="M233 127q-8 10-23 13l8 3-13 6 10 1-10 8q19-4 28-19l-6 1Z" fill="#ded9ce" />
              <path d="M93 138l11 5m-6 3 9 5m120-13-11 5m6 3-9 5" stroke="#fffdf3" strokeWidth="3" />
              <path d="M108 103q7-14 20-10l-2-4q10 2 11 11-15-3-29 3Zm104 0q-7-14-20-10l2-4q-10 2-11 11 15-3 29 3Z"
                fill="#fffdf3" stroke="#c8aa8a" strokeWidth="1.4" />
            </g>}
            <g fill="#f38d7a" stroke="none" opacity={baby ? .95 : elder ? .28 : .55}>
              <ellipse cx="104" cy="139" rx={baby ? 12 : 9} ry={baby ? 6 : 4} />
              <ellipse cx="216" cy="139" rx={baby ? 12 : 9} ry={baby ? 6 : 4} />
            </g>
            <g className="pet-eyes" fill="#35272c" stroke="none">
              <ellipse cx="126" cy="121" rx="7" ry="9" /><ellipse cx="194" cy="121" rx="7" ry="9" />
              <circle cx="128" cy="118" r="2.4" fill="white" /><circle cx="196" cy="118" r="2.4" fill="white" />
            </g>
            <g className="pet-eyes-closed" fill="none"><path d="M118 122q8 6 16 0m52 0q8 6 16 0" /></g>
            <g className="pet-eyes-happy" fill="none"><path d="M118 123q8-9 16 0m52 0q8-9 16 0" /></g>
            <path d="M153 136q7-4 14 0-1 5-7 6-6-1-7-6Z" fill={cat ? '#bb6570' : '#4d3335'} strokeWidth="2" />
            <path className="pet-smile" d="M147 146q5 7 13 0 8 7 13 0" fill="none" strokeWidth="2.8" />
            <ellipse className="pet-chew" cx="160" cy="148" rx="7" ry="5" fill="#bc6974" strokeWidth="2" />
            {cat && <path d="m102 148-13 4m15 2-10 7m124-13 13 4m-15 2 10 7" stroke="#8d5953" strokeWidth="2.3" />}
            {elder && !equipment?.glasses && <g data-evolution="spectacles" stroke="#98602e" strokeWidth="2.3" fill="none">
              <path d="M106 119l-16-6m140 0-16 6m-68 2q14-10 28 0" />
              <circle cx="126" cy="122" r="20" /><circle cx="194" cy="122" r="20" />
              <path d="M110 120q1-8 10-12m58 12q1-8 10-12" stroke="#fff3c1" strokeWidth="2" />
              <path d="M126 142a20 20 0 0 0 20-20m48 20a20 20 0 0 0 20-20" stroke="#e5ab50" strokeWidth="1.1" />
            </g>}
            {equipment?.glasses && <g data-accessory="glasses" data-item={equipment.glasses} fill="#faf9ff" fillOpacity=".17" stroke="#593f67" strokeWidth="3">
              <circle cx="126" cy="122" r="16" /><circle cx="194" cy="122" r="16" /><path d="M142 122q18-13 36 0m-68 0-17-6m117 6 17-6" fill="none" />
            </g>}
            {equipment?.hat && <g data-accessory="hat" data-item={equipment.hat}>
              <path d="M124 68c-3-27 14-44 32-45 19-1 37 14 39 36l6 10c-21 13-55 14-77-1Z" fill="#786490" />
              <path d="M113 72q35-11 84-12 14 0 12 7-4 10-41 14-48 5-55-9Z" fill="#65537e" />
              <path d="M174 60c-13-16-25-11-21-1 2 5 9 7 19 5-1 7-1 11-7 15l9 1 5-10 9 7 7-5c-7 0-11-3-13-9 11 1 19-1 17-7-3-10-13-7-20 4Z" fill="#f19b9a" strokeWidth="2.4" />
            </g>}
          </g>
        </g>
        {animation === 'happy' && <g className="pet-hearts" aria-hidden="true" fill="#f57b91" stroke="#ffe1cb" strokeWidth="2">
          <path d="M65 110C49 99 53 86 62 91l3 4 4-4c9-5 13 8-4 19Z" />
          <path d="M258 91c-17-11-12-24-4-20l4 4 4-4c8-4 12 9-4 20Z" />
          <path d="m67 137 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill="#ffe0a0" />
        </g>}
        {animation === 'sleeping' && <text className="pet-zzz" x="232" y="74" fill="#ffecff" stroke="#58466c" strokeWidth="2" paintOrder="stroke" fontSize="23" fontWeight="800" aria-hidden="true">{t('stage.sleepSound')}</text>}
        {animation === 'eating' && <g className="pet-bowl" aria-hidden="true">
          <ellipse cx="160" cy="210" rx="26" ry="6" fill="#fff2cd" />
          <path d="M133 209q2 19 13 21h28q11-2 13-21-27 9-54 0Z" fill="#bc6657" stroke="#663d39" strokeWidth="3" />
          <circle cx="156" cy="201" r="3" fill="#f2c982" /><circle cx="166" cy="194" r="2" fill="#f2c982" />
        </g>}
      </g>
    </g>
  </svg>
}
