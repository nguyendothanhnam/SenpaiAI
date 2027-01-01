import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { battleRules } from '../../../../shared-games/battle'
import { confirmedSearchClue, keepBattleSlots, memoryCue, roomBuildAnswer, roomSearchPath, workshopAttempts } from '../../../../shared-games/room-play'
import type { RoomAnswer, RoomBattle, RoomQuestion, RoomSearch, RoomSearchClue, RoomSnapshot } from '../../../../shared-games/room'
import { snappedPath, type Cell } from '../../../../shared-games/wordsearch'
import { roomGridCell, roomOptionShortcut } from '../../features/minigames/roomWeb'

type Submit = (answer: RoomAnswer) => boolean

function useNumbers(count: number, choose: (index: number) => void) {
  useEffect(() => {
    if (!count) return
    const listener = (event: KeyboardEvent) => {
      const index = roomOptionShortcut(event, count)
      if (index === undefined) return
      event.preventDefault()
      choose(index)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [count, choose])
}

export function MemoryRound({ question, showing, disabled, deadline, serverNow, estimateServerNow, slotMs, submit }: {
  question: RoomQuestion; showing: boolean; disabled: boolean; deadline: number | null; serverNow: number
  estimateServerNow?: () => number; slotMs: number; submit: Submit
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [picked, pick] = useState<number[]>([])
  const [, redraw] = useState(0)
  const sent = useRef(false)
  const sequence = showing ? question.sequence : undefined
  const cue = sequence && deadline !== null ? memoryCue(sequence, deadline, Math.max(serverNow, estimateServerNow?.() ?? serverNow), slotMs) : {}
  useEffect(() => {
    if (!estimateServerNow || cue.delay === undefined) return
    const timer = window.setTimeout(() => redraw(value => value + 1), Math.ceil(cue.delay) + 1)
    return () => window.clearTimeout(timer)
  })
  const grid = question.memory_grid ?? []
  const length = question.answer_length ?? 0
  const locked = showing || disabled || !!question.eliminated || !!question.attempts || picked.length >= length
  const choose = useCallback((index: number) => {
    if (!locked) pick(previous => previous.length < length ? [...previous, index] : previous)
  }, [length, locked])
  useNumbers(locked ? 0 : grid.length, choose)
  useEffect(() => {
    if (showing || disabled || question.attempts || question.eliminated || sent.current) return
    const answer = roomBuildAnswer('memory', question, picked)
    if (answer && submit(answer)) sent.current = true
  }, [showing, disabled, question, picked, submit])
  if (question.eliminated) return null
  return <div className="room-battle-tiles">
    {showing ? <p role="status" className="room-battle-cue">{cue.kana && t('memoryCue', { position: cue.position, kana: cue.kana })}</p>
      : <><p aria-live="polite">{question.attempts ? t('submitted') : t('memoryEntry', { entered: picked.length, length })}</p>
        {!!picked.length && <p lang="ja">{picked.map(index => grid[index]).join(' ')}</p>}</>}
    <div className="room-battle-memory-grid" role="group" aria-label={t('searchGrid')}>
      {grid.map((kana, index) => <button key={kana} type="button" lang="ja" disabled={locked}
        aria-pressed={showing && cue.kana === kana} aria-keyshortcuts={String(index + 1)} onClick={() => choose(index)}>
        <span>{kana}</span><kbd aria-hidden="true">{index + 1}</kbd>
      </button>)}
    </div>
    {!showing && !question.attempts && <p>{t('tileShortcutHint')}</p>}
  </div>
}

export function WorkshopRound({ question, disabled, submit }: { question: RoomQuestion; disabled: boolean; submit: Submit }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [picked, pick] = useState<number[]>([])
  const tiles = question.cards ?? []
  const left = Math.max(0, workshopAttempts - (question.attempts ?? 0))
  const length = question.answer_length ?? 0
  const locked = disabled || left === 0
  const choose = useCallback((index: number) => {
    if (!locked) pick(previous => previous.length < length && !previous.includes(index) ? [...previous, index] : previous)
  }, [length, locked])
  const answer = roomBuildAnswer('workshop', question, picked)
  useNumbers(locked || !!answer ? 0 : tiles.length, choose)
  return <div className="room-battle-tiles">
    <p className="room-battle-tray" aria-label={t('wordTray')} aria-live="polite">
      {picked.length ? <span lang="ja">{picked.map(index => tiles[index]).join(' ')}</span> : t('emptySelection')}</p>
    <div className="room-battle-actions">{tiles.map((tile, index) => <button key={index} type="button" lang="ja"
      aria-keyshortcuts={index < 9 ? String(index + 1) : undefined} disabled={locked || !!answer || picked.includes(index)}
      onClick={() => choose(index)}>{tile}{index < 9 && <kbd aria-hidden="true">{index + 1}</kbd>}</button>)}</div>
    <div className="room-battle-actions">
      <button type="button" disabled={locked || !picked.length} onClick={() => pick(previous => previous.slice(0, -1))}>{t('undoTile')}</button>
      <button type="button" disabled={locked || !picked.length} onClick={() => pick([])}>{t('clearTiles')}</button>
      <button type="button" className="room-battle-primary" disabled={locked || !answer}
        onClick={() => { if (answer && submit(answer)) pick([]) }}>{t('submit')}</button>
    </div>
    <p>{t('attempts', { count: left })}</p>
  </div>
}

export function SearchClues({ clues, room }: { clues: RoomSearchClue[]; room: RoomSnapshot }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  return <ul className="room-battle-clues" aria-label={t('searchClues')}>{clues.map(clue => {
    const player = room.players.find(row => row.seat === clue.seat)
    return <li key={clue.id} data-claimed={clue.claimed}>
      <span lang="vi">{clue.meaning}</span> <small>{t('wordLength', { count: clue.length })}</small>
      {clue.claimed && <strong>{clue.seat == null ? t('claimed') : t('claimedBy', { name: player?.name ?? t('player', { number: clue.seat }) })}</strong>}
    </li>
  })}</ul>
}

type Drag = { pointer: number; start: Cell; x: number; y: number; moving: boolean }
const cellKey = ({ row, col }: Cell) => `${row}:${col}`

export function SearchRound({ room, board, question, disabled, pending, submit }: {
  room: RoomSnapshot; board: RoomSearch; question: RoomQuestion; disabled: boolean; pending: boolean; submit: Submit
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [path, select] = useState<Cell[]>([])
  const [confirmed, mark] = useState<Record<string, Cell[]>>({})
  const [waiting, wait] = useState<{ path: Cell[]; prior: string[]; attempts: number }>()
  const surface = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const suppressClick = useRef(false)
  const size = board.grid.length
  const attempts = question.attempts ?? 0
  const own = room.players.find(player => player.you)?.seat
  const send = (cells: Cell[]) => {
    if (disabled || cells.length < 2 || !submit({ path: cells })) return
    wait({ path: cells, prior: board.clues.filter(clue => clue.claimed).map(clue => clue.id), attempts })
    select([])
  }
  const cancel = useCallback(() => {
    const pointer = drag.current?.pointer
    drag.current = null
    if (pointer !== undefined && surface.current?.hasPointerCapture(pointer)) surface.current.releasePointerCapture(pointer)
  }, [])
  useEffect(() => cancel, [cancel])
  useEffect(() => { if (disabled && drag.current) { cancel(); select([]) } }, [cancel, disabled])
  useEffect(() => {
    if (!waiting) return
    const id = confirmedSearchClue(board.clues, waiting.prior, own, waiting.attempts, attempts, question.feedback)
    if (id) mark(previous => ({ ...previous, [id]: waiting.path }))
    if (attempts > waiting.attempts || !pending) wait(undefined)
  }, [attempts, board.clues, own, pending, question.feedback, waiting])
  const cellAt = (event: PointerEvent<HTMLDivElement>, clamp = false) =>
    roomGridCell(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY, size, clamp)
  const marked = new Set((waiting?.path ?? path).map(cellKey))
  const claimed = new Set(Object.values(confirmed).flat().map(cellKey))
  return <div className="room-battle-shared-board room-battle-search">
    <p>{t(board.reverse ? 'searchDragReverse' : 'searchDrag')}</p>
    <div className="room-battle-word-grid" aria-label={t('searchGrid')} role="group" ref={surface}
      style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
      onPointerDown={event => {
        if (disabled || !event.isPrimary || event.button !== 0) return
        suppressClick.current = false
        const start = cellAt(event)
        if (start) drag.current = { pointer: event.pointerId, start, x: event.clientX, y: event.clientY, moving: false }
      }}
      onPointerMove={event => {
        const active = drag.current
        if (disabled || !active || active.pointer !== event.pointerId) return
        if (!active.moving && Math.hypot(event.clientX - active.x, event.clientY - active.y) < 4) return
        if (!active.moving) {
          active.moving = true
          suppressClick.current = true
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        const end = cellAt(event, true)
        if (end) select(snappedPath(active.start, end, size))
      }}
      onPointerUp={event => {
        const active = drag.current
        if (!active || active.pointer !== event.pointerId) return
        const end = active.moving && !disabled ? cellAt(event, true) : undefined
        cancel()
        if (end) {
          const cells = snappedPath(active.start, end, size)
          select([])
          send(cells)
        }
      }}
      onPointerLeave={() => { if (!drag.current?.moving) cancel() }}
      onPointerCancel={() => { cancel(); select([]) }}
      onLostPointerCapture={() => { if (drag.current) { cancel(); select([]) } }}
      onClickCapture={event => {
        if (event.detail && suppressClick.current) { event.preventDefault(); event.stopPropagation() }
        suppressClick.current = false
      }}>
      {board.grid.flatMap((row, r) => row.map((kana, c) => {
        const cell = { row: r, col: c }, key = cellKey(cell)
        return <button key={key} type="button" lang="ja" disabled={disabled} data-claimed={claimed.has(key)}
          aria-label={t('searchCell', { kana, row: r + 1, column: c + 1 })} aria-pressed={marked.has(key)}
          onClick={() => select(previous => roomSearchPath(previous, cell))}>{kana}</button>
      }))}
    </div>
    <button type="button" className="room-battle-primary" disabled={disabled || path.length < 2} onClick={() => send(path)}>{t('submit')}</button>
    <SearchClues clues={board.clues} room={room} />
  </div>
}

export function BattleRound({ room, board, disabled, submit }: { room: RoomSnapshot; board: RoomBattle; disabled: boolean; submit: Submit }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [selected, select] = useState<{ side: 'word' | 'meaning'; id: string }>()
  const size = battleRules(room.level ?? 'N5', room.settings?.difficulty ?? 'normal', 1).pairs
  const previous = useRef<{ words: (string | undefined)[]; meanings: (string | undefined)[] }>({ words: [], meanings: [] })
  const words = keepBattleSlots(previous.current.words, board.words.map(item => item.id), size)
  const meanings = keepBattleSlots(previous.current.meanings, board.meanings.map(item => item.id), size)
  useEffect(() => { previous.current = { words, meanings } }, [words, meanings])
  const current = useRef({ board, selected, disabled, submit })
  current.current = { board, selected, disabled, submit }
  const choose = (side: 'word' | 'meaning', id: string) => {
    const live = current.current
    if (live.disabled || !(side === 'word' ? live.board.words : live.board.meanings).some(tile => tile.id === id)) return
    const other = live.selected
    if (other && other.side !== side && (other.side === 'word' ? live.board.words : live.board.meanings).some(tile => tile.id === other.id)) {
      const pair = side === 'word' ? { word_id: id, meaning_id: other.id } : { word_id: other.id, meaning_id: id }
      if (live.submit({ pair })) { live.disabled = true; select(undefined) }
    } else {
      live.selected = { side, id }
      select(live.selected)
    }
  }
  return <div className="room-battle-pairs">
    <div role="group" aria-label={t('battleWords')}>{words.map((id, index) => {
      const tile = board.words.find(item => item.id === id)
      return <div className="room-battle-slot" key={index}>{tile && <button key={tile.id} type="button" lang="ja"
        disabled={disabled} aria-pressed={selected?.id === tile.id}
        onClick={() => choose('word', tile.id)}><ruby>{tile.word}<rt>{tile.reading}</rt></ruby></button>}</div>
    })}</div>
    <div role="group" aria-label={t('battleMeanings')}>{meanings.map((id, index) => {
      const tile = board.meanings.find(item => item.id === id)
      return <div className="room-battle-slot" key={index}>{tile && <button key={tile.id} type="button" lang="vi"
        disabled={disabled} aria-pressed={selected?.id === tile.id} onClick={() => choose('meaning', tile.id)}>{tile.meaning}</button>}</div>
    })}</div>
  </div>
}
