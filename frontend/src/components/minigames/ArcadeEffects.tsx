import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Round } from '../../../../shared-games'

/** Only the committed session can trigger a hit. Capture the old prompt before its replacement. */
export function useImpact(session: Round['session'], artwork: ReactNode) {
  const last = useRef({ id: session.id, score: session.score, lives: session.lives, artwork })
  const [effect,setEffect] = useState<ReactNode>(null)
  useLayoutEffect(() => {
    const previous = last.current
    last.current = { id:session.id, score:session.score, lives:session.lives, artwork }
    if (session.id !== previous.id || session.status !== 'playing') return
    const points = session.score-previous.score, lost = previous.lives-session.lives
    if (points <= 0 && !lost) return
    setEffect(<div key={session.score+':'+session.lives} className="arc-impact" aria-hidden="true"
      onAnimationEnd={event=>{if (event.target===event.currentTarget) setEffect(null)}}>
      {points > 0 && previous.artwork}
      <b className={lost ? 'arc-loss' : ''}>{points>0 ? '+'+points : '−'+lost+' ♥'}</b>
    </div>)
  },[artwork,session])
  return effect
}
