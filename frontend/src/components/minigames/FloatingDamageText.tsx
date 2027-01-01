import { useTranslation } from 'react-i18next'

export default function FloatingDamageText({ damage, combo = 0, target }: {
  damage: number
  combo?: number
  target: 'player' | 'monster'
}) {
  const { t } = useTranslation('common')
  return <div className="battle-damage" data-target={target} aria-hidden="true">
    <strong>{t(target === 'player' ? 'minigames2.battleLifeLost' : 'minigames2.battleDamage', { count: damage })}</strong>
    {combo > 1 && <span>{t('minigames2.combo', { count: combo })}!</span>}
  </div>
}
