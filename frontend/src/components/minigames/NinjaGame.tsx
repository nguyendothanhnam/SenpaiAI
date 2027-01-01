import { KatanaCanvas } from './KatanaCanvas'
import { useLayoutEffect, useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { distance, ninjaValue, slashNinja, type Action, type Round, type SwipePoint } from '../../../../shared-games'

export default function NinjaGame({ round, onAction }: { round: Round; onAction: (action: Action) => void }) {
  const { t } = useTranslation('common'), board = round.ninja
  const root = useRef<HTMLDivElement>(null), pointer = useRef<number | null>(null), pending = useRef<SwipePoint[]>([]), current = useRef(board)
  const gestureHit = useRef(false)
  const previous = useRef({ score: round.session.score, lives: round.session.lives })
  const paper = useRef<HTMLCanvasElement>(null)
  const [scene] = useState(() => new KatanaCanvas())
  const [reduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useLayoutEffect(() => {
    const surface = paper.current
    if (!surface) return
    const resize = () => scene.resize(surface)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(surface)
    return () => observer.disconnect()
  }, [scene])
  useLayoutEffect(() => {
    if (paper.current && board && round.session.status === 'playing') {
      scene.draw(paper.current, board, reduced, round.session.chain > 1 ? t('playroom.combo',{count:round.session.chain}) : '')
    }
  }, [board, round.session, reduced, scene, t])
  const [feedback, setFeedback] = useState<{ gain: number; lost: number; empty?: boolean } | null>(null)
  current.current = board
  useEffect(() => {
    const gain = round.session.score - previous.current.score, lost = previous.current.lives - round.session.lives
    previous.current = { score: round.session.score, lives: round.session.lives }
    if (gain || lost) setFeedback({ gain, lost })
  }, [round.session.score, round.session.lives])
  useEffect(() => { if (!feedback) return; const timer = window.setTimeout(() => setFeedback(null), 1500); return () => window.clearTimeout(timer) }, [feedback])
  useEffect(() => { if (round.session.status !== 'playing') { pointer.current = null; pending.current = []; scene.trail.length = 0 } }, [round.session.status, scene])
  if (!board) return null
  const pointAt = (event: PointerEvent | globalThis.PointerEvent): SwipePoint | null => {
    const rect = root.current?.getBoundingClientRect()
    if (!rect?.width || !rect.height) return null
    return { x: (event.clientX - rect.left) * 100 / rect.width, y: (event.clientY - rect.top) * 100 / rect.height, atMs: current.current?.timeMs || 0 }
  }
  const slash = (points: SwipePoint[]) => {
    if (current.current) {
      const result = slashNinja(current.current, points, round.mode)
      const remaining = new Set(result.board.entities.map(card => card.id))
      for (const card of current.current.entities) {
        if (!remaining.has(card.id)) scene.hit(card, current.current.timeMs, points,
          ninjaValue(card.item, round.mode) === ninjaValue(current.current.request, round.mode) ? result.points : 0)
      }
      current.current = result.board
      if (result.correct || result.wrong) gestureHit.current = true
    }
    onAction({ type: 'slash', points })
  }
  const addPoint = (event: globalThis.PointerEvent) => {
    if (event.pointerId !== pointer.current || round.session.status !== 'playing') return
    const point = pointAt(event)
    if (!point) return
    const last = pending.current[pending.current.length - 1]
    if (last && distance(last, point) < .3) return
    pending.current = [...pending.current, point].slice(-64)
    scene.trail.push(point)
    if (scene.trail.length > 48) scene.trail.shift()
    const traveled = pending.current.slice(1).reduce((sum, value, i) => sum + distance(pending.current[i], value), 0)
    if (traveled >= 3) { slash(pending.current); pending.current = [point] }
  }
  return <div>
    <div className="mg-ninja-mission"><span className="mg-pill">{t('minigames2.ninjaMission')}</span><p className="mg-ninja-request">{t(round.mode === 'reading' ? 'minigames2.ninjaReading' : 'minigames2.ninjaMeaning', { value: ninjaValue(board.request, round.mode) })}</p></div>
    <div ref={root} className={`mg-ninja-arena katana-board${feedback?.lost ? " arc-shake" : ""}`} role="group" aria-label={t('minigames2.ninjaArena')}
      onPointerDown={event => { if (!event.isPrimary || event.button !== 0 || round.session.status !== 'playing') return; const point = pointAt(event); if (!point) return; event.preventDefault(); pointer.current = event.pointerId; gestureHit.current = false; pending.current = [point]; scene.trail.splice(0, scene.trail.length, point); event.currentTarget.setPointerCapture(event.pointerId) }}
      onPointerMove={event => {
        const samples = event.nativeEvent.getCoalescedEvents?.() ?? []
        for (const sample of samples) addPoint(sample)
        addPoint(event.nativeEvent)
      }}
      onPointerUp={event => { if (pointer.current !== event.pointerId) return; addPoint(event.nativeEvent); if (pending.current.length > 1) slash(pending.current); if (!gestureHit.current) setFeedback({ gain: 0, lost: 0, empty: true }); pointer.current = null; pending.current = []; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }}
      onLostPointerCapture={event => { if (event.pointerId === pointer.current) { pointer.current = null; pending.current = [] } }}
      onPointerCancel={() => { pointer.current = null; pending.current = []; scene.trail.length = 0 }}>
      <canvas className="katana-paper" ref={paper} aria-hidden="true"/>
      <div className="sr-only">{board.entities.map(card =>
        <span key={card.id} className="mg-flying-word" role="img" aria-label={card.item.word}>{card.item.word}</span>)}</div>
      <div className={`mg-ninja-feedback${feedback?.lost ? ' mg-ninja-penalty' : ''}`} role="status" aria-live="polite" aria-atomic="true">{feedback && <>{feedback.empty ? t('minigames2.ninjaNoHit') : <>{feedback.gain > 0 && <span>{t('minigames2.ninjaPoints', { count: feedback.gain })}</span>}{feedback.lost > 0 && <span>{t('minigames2.ninjaLostLife', { count: feedback.lost })}</span>}</>}</>}</div>
    </div>
    <p className="mg-muted">{t('minigames2.ninjaProgress', { count: board.hits, total: board.goal, wave: board.wave })}</p>
    <div className="mg-progress" role="progressbar" aria-label={t('minigames2.ninjaMission')} aria-valuemin={0} aria-valuemax={board.goal} aria-valuenow={board.hits}><div style={{ width: `${Math.min(100, board.hits / board.goal * 100)}%` }} /></div>
  </div>
}
