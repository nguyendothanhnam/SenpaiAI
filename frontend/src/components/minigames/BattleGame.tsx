import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Action, Round } from '../../../../shared-games'
import BattleArena, { type BattleImpact } from './BattleArena'

type Match = Extract<Action, { type: 'match' }>
type Reaction = {
  impact: BattleImpact
  match: Match | null
  previousBoard?: NonNullable<Round['battle']>
  previousAttackMs: number
}
const impactDuration = 560

export default function BattleGame({ round, onAction, highScore, controls, badge }: {
  round: Round
  onAction: (action: Action) => void
  highScore?: number
  controls?: ReactNode
  badge?: ReactNode
}) {
  const { t } = useTranslation('common')
  const { battle: board, session } = round
  const previous = useRef(round)
  const attackCycle = useRef(board?.attackInMs ?? 0)
  const pending = useRef<Match | null>(null)
  const [selection, setSelection] = useState<{ boardId: number; wordId: string } | null>(null)
  const [reaction, setReaction] = useState<Reaction | null>(null)

  // The reducer commits the match and timer immediately. Only the presentation holds the old board.
  useEffect(() => {
    const before = previous.current
    previous.current = round
    const match = pending.current
    pending.current = null
    if (!board || !before.battle) return
    const previousAttackMs = attackCycle.current
    if (board.stage !== before.battle.stage || board.attackInMs > before.battle.attackInMs) {
      attackCycle.current = board.attackInMs
    }
    const correct = session.correct > before.session.correct
    const livesLost = before.session.lives - session.lives
    if (!correct && livesLost <= 0) return
    setSelection(null)
    setReaction({
      impact: {
        id: `${session.correct}:${session.mistakes}`,
        target: correct ? 'monster' : 'player',
        amount: correct ? board.lastDamage : livesLost,
        combo: correct ? board.combo : 0,
        knockout: correct && (board.hp === 0 || board.stage > before.battle.stage),
      },
      match,
      previousAttackMs,
      previousBoard: correct && board.boardId !== before.battle.boardId ? {
        ...before.battle,
        hp: Math.max(0, before.battle.hp - board.lastDamage),
        combo: board.combo,
        matched: match ? [...before.battle.matched, match.wordId] : before.battle.matched,
      } : undefined,
    })
  }, [board, round, session])

  useEffect(() => {
    if (!reaction) return
    const timer = window.setTimeout(() => setReaction(null), impactDuration)
    return () => window.clearTimeout(timer)
  }, [reaction])

  if (!board) return null
  const visibleBoard = reaction?.previousBoard ?? board
  const selected = selection?.boardId === board.boardId ? selection.wordId : null
  const locked = session.status !== 'playing' || reaction !== null
  const attackMs = Math.max(1, visibleBoard.attackInMs, reaction?.previousBoard ? reaction.previousAttackMs : attackCycle.current)
  const pickMeaning = (meaningId: string) => {
    if (!selected || locked || pending.current) return
    const match: Match = { type: 'match', wordId: selected, meaningId, boardId: board.boardId }
    pending.current = match
    setSelection(null)
    onAction(match)
  }
  const feedback = (side: 'wordId' | 'meaningId', id: string) => {
    if (reaction?.match?.[side] === id && reaction.match.boardId === visibleBoard.boardId) {
      return reaction.impact.target === 'monster' ? 'correct' : 'wrong'
    }
    return visibleBoard.matched.includes(id) ? 'matched' : undefined
  }

  return <div className="battle-game" data-status={session.status}>
    <BattleArena session={session} board={visibleBoard} impact={reaction?.impact ?? null}
      attackMs={attackMs} highScore={highScore} controls={controls} badge={badge} />
    {(session.status !== 'finished' || reaction?.match) && <>
      <p className="mg-muted battle-match-help">{t('minigames2.battleControls')}</p>
      <div className="mg-match-columns battle-match-columns" key={visibleBoard.boardId}>
        <div>
          <h3>{t('minigames2.wordColumn')}</h3>
          {visibleBoard.pairs.map(pair => <button type="button" key={pair.id} lang="ja"
            className={`mg-btn mg-match ${selected === pair.id ? 'mg-selected' : ''}`}
            data-match={feedback('wordId', pair.id)} aria-pressed={selected === pair.id}
            disabled={locked || visibleBoard.matched.includes(pair.id)}
            onClick={() => { if (!locked && !pending.current) setSelection({ boardId: board.boardId, wordId: pair.id }) }}>
            {pair.word}
          </button>)}
        </div>
        <div>
          <h3>{t('minigames2.meaningColumn')}</h3>
          {visibleBoard.rightOrder.map(id => <button type="button" key={id} lang="vi" className="mg-btn mg-match"
            data-match={feedback('meaningId', id)} disabled={locked || !selected || visibleBoard.matched.includes(id)}
            onClick={() => pickMeaning(id)}>
            {visibleBoard.pairs.find(pair => pair.id === id)?.meaning}
          </button>)}
        </div>
      </div>
    </>}
  </div>
}
