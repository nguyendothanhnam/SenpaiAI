import type { ReactNode } from 'react'
import { Clock3, Heart, Swords, Trophy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DIFFICULTY, type Round } from '../../../../shared-games'
import PlayerAvatar2D from './PlayerAvatar2D'
import MonsterAvatar2D from './MonsterAvatar2D'
import FloatingDamageText from './FloatingDamageText'
import './battle-arena.css'

export type BattleImpact = {
  id: string
  target: 'player' | 'monster'
  amount: number
  combo: number
  knockout: boolean
}

export default function BattleArena({ session, board, attackMs, impact, highScore, controls, badge }: {
  session: Round['session']
  board: NonNullable<Round['battle']>
  attackMs: number
  impact: BattleImpact | null
  highScore?: number
  controls?: ReactNode
  badge?: ReactNode
}) {
  const { t } = useTranslation('common')
  const maxLives = DIFFICULTY[session.difficulty].lives
  const attacking = impact?.target === 'monster'
  const countering = impact?.target === 'player'
  const monsterName = t(board.boss ? 'minigames2.boss' : 'minigames2.monster')
  const seconds = Math.ceil(board.attackInMs / 1000)
  const urgent = seconds <= 3
  const phase = session.status === 'finished' && session.reason === 'completed' ? 'victory' : 'idle'

  return <section className="battle-arena" aria-label={t('minigames2.battleArena')} data-status={session.status}>
    <header className="battle-arena-hud">
      <div className="battle-arena-stats">
        <div><Swords aria-hidden="true" /><span>{t('minigames.score')}</span><strong>{session.score}</strong></div>
        <div><span className="sr-only">{t('minigames2.battleLives', { lives: session.lives, max: maxLives })}</span>
          <span aria-hidden="true">{t('minigames.lives')}</span>
          <span className="battle-arena-hearts" aria-hidden="true">
            {Array.from({ length: maxLives }, (_, index) => <Heart key={index} data-full={index < session.lives} />)}
          </span>
        </div>
        {highScore !== undefined && <div><Trophy aria-hidden="true" /><span>{t('minigames.best')}</span><strong>{Math.max(highScore, session.score)}</strong></div>}
        <div data-combo={board.combo > 1}><strong>{t('minigames2.combo', { count: board.combo })}</strong></div>
      </div>
      <div className="battle-arena-actions">
        <span className="mg-pill" aria-label={t('minigames2.battleLevel', { level: session.level, difficulty: t(`minigames.difficulties.${session.difficulty}`) })}>
          {session.level} · {t(`minigames.difficulties.${session.difficulty}`)}
        </span>
        {badge}
        {controls}
      </div>
    </header>
    <div className="battle-arena-progress">
      <div>
        <strong id="battle-stage-label">{t('minigames2.stage', { stage: board.stage, total: 5 })}</strong>
        <div className="battle-stage-track" role="progressbar" aria-labelledby="battle-stage-label" aria-valuemin={0} aria-valuemax={5} aria-valuenow={board.stage}>
          {Array.from({ length: 5 }, (_, index) => <span key={index} data-step={index + 1 === board.stage ? 'current' : index < board.stage ? 'done' : undefined} />)}
        </div>
      </div>
      <div data-urgent={urgent}>
        <strong id="battle-attack-label" role="timer"><Clock3 size={15} aria-hidden="true" />{t('minigames2.attackIn', { seconds })}</strong>
        <div className="battle-track battle-attack-track" role="progressbar" aria-labelledby="battle-attack-label" aria-valuemin={0} aria-valuemax={Math.ceil(attackMs / 1000)} aria-valuenow={seconds}>
          <div style={{ transform: `scaleX(${Math.min(1, board.attackInMs / attackMs)})` }} />
        </div>
      </div>
    </div>
    <div className="battle-scene">
      <div className="battle-monster-label">
        <h2>{monsterName}</h2>
        <div className="battle-track battle-hp-track" role="progressbar" aria-label={t('minigames2.hp')} aria-valuemin={0} aria-valuemax={board.maxHp} aria-valuenow={board.hp}>
          <div style={{ transform: `scaleX(${board.hp / board.maxHp})` }} />
        </div>
        <span>{t('minigames2.monsterHp', { hp: board.hp, max: board.maxHp })}</span>
      </div>
      <div className="battle-fighters" data-impact={impact?.target} key={impact?.id ?? 'rest'}>
        <div className="battle-fighter battle-fighter-player">
          <div className="battle-shadow" />
          <PlayerAvatar2D state={attacking ? 'attack' : countering ? 'hurt' : !session.lives ? 'defeated' : phase}
            hit={countering} celebrate={attacking && impact.knockout} />
        </div>
        <div className="battle-fighter battle-fighter-monster">
          <div className="battle-shadow" />
          <MonsterAvatar2D state={attacking ? 'hurt' : countering ? 'attack' : !board.hp ? 'defeated' : 'idle'}
            boss={board.boss} fall={attacking && impact.knockout} />
        </div>
        {attacking && <svg className="battle-slash" viewBox="0 0 120 110" aria-hidden="true">
          <path d="M8 87Q62 62 105 9 82 70 33 89Z" fill="#fb923c" />
          <path d="M19 85Q70 60 106 10" fill="none" stroke="#fff7ed" strokeWidth="4" strokeLinecap="round" />
          <path className="battle-sparks" d="m75 43 10 6m-3-18 8 5m-32 29 8 4m34-48 5 7m-9 22 9 2" fill="none" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
        </svg>}
        {impact && <FloatingDamageText target={impact.target} damage={impact.amount} combo={impact.combo} />}
      </div>
    </div>
  </section>
}
