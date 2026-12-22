import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { battleRules } from '@games/battle'
import type { RoomAnswer, RoomBattle, RoomPlayer, RoomSearch, RoomSearchClue, RoomSnapshot } from '@games/room'
import { roomSearchPath } from '@games/room-play'
import type { Cell } from '@games/wordsearch'
import { cellAt, snappedPath } from '../../features/minigames/gestures'
import { confirmedSearchClue, keepBattleSlots } from '../../features/minigames/roomPhaseB'
import { nativeThemes, useTheme } from '../../theme/ThemeProvider'
import { AppText, Button, Muted } from '../ui'

const palettes = Object.values(nativeThemes)
const seatPalette = (seat: number | null | undefined, mode: 'light' | 'dark') =>
  seat == null ? undefined : palettes[(seat - 1) % palettes.length]?.palettes[mode]
const emptyLock = () => {}
const cellKey = (cell: Cell) => `${cell.row}:${cell.col}`
type Submit = (answer: RoomAnswer) => boolean | void
export type ArenaError = 'arenaRateLimit' | 'arenaTaken'

export function RoomSearchClues({ clues, room }: { clues: RoomSearchClue[]; room: RoomSnapshot }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { colors, resolvedMode } = useTheme()
  return <View style={layout.stack}><AppText accessibilityRole="header">{t('searchClues')}</AppText>
    {clues.map(clue => {
      const player = room.players.find(row => row.seat === clue.seat)
      const palette = seatPalette(clue.seat, resolvedMode)
      return <View key={clue.id} style={clue.claimed && [layout.claim, {
        borderColor: palette?.primary ?? colors.border, backgroundColor: colors.bgElevated,
      }]}>
        <AppText accessibilityLanguage="vi">{clue.meaning} · {t('wordLength', { count: clue.length })}</AppText>
        {clue.claimed && <Muted>{clue.seat == null ? t('claimed')
          : t('claimedBy', { name: player?.name ?? t('player', { number: clue.seat }) })}</Muted>}
      </View>
    })}
  </View>
}

const SearchCell = memo(function SearchCell({ r, c, kana, disabled, marked, claimed, claimedPalette, pick }: {
  r: number; c: number; kana: string; disabled: boolean; marked: boolean; claimed: boolean
  claimedPalette?: ReturnType<typeof seatPalette>
  pick: (row: number, col: number) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { colors } = useTheme()
  return <Pressable accessibilityRole="button" disabled={disabled}
    accessibilityLabel={t('searchCell', { kana, row: r + 1, column: c + 1 })}
    accessibilityState={{ selected: marked || claimed, disabled }} onPress={() => pick(r, c)}
    style={[layout.gridCell, { backgroundColor: marked ? colors.primary : claimed ? claimedPalette?.accent ?? colors.accent : colors.bgElevated,
      borderColor: claimed ? claimedPalette?.primary ?? colors.primary : colors.border }]}>
    <AppText numberOfLines={1} adjustsFontSizeToFit style={marked ? { color: colors.primaryContrast }
      : claimed && claimedPalette ? { color: claimedPalette.text } : undefined}>{kana}</AppText>
  </Pressable>
})

type Point = { x: number; y: number }
type Drag = { start: Point; last: Point; origin?: Point }

export function SearchRound({ room, board, disabled, pending, feedback, attempts, error, submit, lockScroll = emptyLock }: {
  room: RoomSnapshot; board: RoomSearch; disabled: boolean; pending: boolean
  feedback?: 'correct' | 'wrong'; attempts: number; error?: ArenaError; submit: Submit; lockScroll?: (locked: boolean) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { resolvedMode } = useTheme()
  const [path, select] = useState<Cell[]>([])
  const [claimedPaths, remember] = useState<Record<string, Cell[]>>({})
  const [waiting, setWaiting] = useState<{ attempts: number; prior: string[]; path: Cell[] }>()
  const own = room.players.find(player => player.you)?.seat
  const grid = useRef<ComponentRef<typeof View>>(null)
  const fingerStart = useRef<Point | undefined>(undefined)
  const drag = useRef<Drag | null>(null)
  const width = useRef(0)
  const send = (cells: Cell[]) => {
    if (disabled || cells.length < 2 || submit({ path: cells }) === false) return
    setWaiting({ attempts, prior: board.clues.filter(clue => clue.claimed).map(clue => clue.id), path: cells })
    select([])
  }
  const current = useRef({ disabled, size: board.grid.length, lockScroll, send })
  current.current = { disabled, size: board.grid.length, lockScroll, send }
  const cellsAt = useCallback((motion: Drag) => {
    const origin = motion.origin
    if (!origin) return []
    const { size } = current.current
    const start = cellAt({ x: motion.start.x - origin.x, y: motion.start.y - origin.y }, width.current, size)
    if (!start) return []
    const edge = (value: number) => Math.max(0, Math.min(width.current - .01, value))
    const end = cellAt({ x: edge(motion.last.x - origin.x), y: edge(motion.last.y - origin.y) }, width.current, size)
    return end ? snappedPath(start, end, size) : []
  }, [])
  const cancel = useCallback(() => {
    if (!drag.current) return
    drag.current = null
    fingerStart.current = undefined
    current.current.lockScroll(false)
  }, [])
  const finish = useCallback((point?: Point) => {
    const motion = drag.current
    if (!motion) return
    if (point) motion.last = point
    const selected = point && !current.current.disabled ? cellsAt(motion) : []
    cancel()
    select([])
    if (selected.length >= 2) current.current.send(selected)
  }, [cancel, cellsAt])
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      !current.current.disabled && gesture.numberActiveTouches === 1 && Math.hypot(gesture.dx, gesture.dy) >= 4,
    onPanResponderGrant: ({ nativeEvent }, gesture) => {
      const last = { x: nativeEvent.pageX, y: nativeEvent.pageY }
      const motion = { start: fingerStart.current ?? { x: last.x - gesture.dx, y: last.y - gesture.dy }, last }
      drag.current = motion
      current.current.lockScroll(true)
      grid.current?.measure((_x, _y, _w, _h, x, y) => {
        if (drag.current !== motion || current.current.disabled) return
        drag.current.origin = { x, y }
        select(cellsAt(drag.current))
      })
    },
    onPanResponderMove: ({ nativeEvent }, gesture) => {
      if (!drag.current) return
      if (gesture.numberActiveTouches !== 1 || current.current.disabled) { finish(); return }
      drag.current.last = { x: nativeEvent.pageX, y: nativeEvent.pageY }
      const next = cellsAt(drag.current)
      select(old => old.length === next.length && old.every((cell, index) => cellKey(cell) === cellKey(next[index])) ? old : next)
    },
    onPanResponderRelease: ({ nativeEvent }) => finish({ x: nativeEvent.pageX, y: nativeEvent.pageY }),
    onPanResponderTerminate: () => finish(),
    onPanResponderTerminationRequest: () => false,
  }), [cellsAt, finish])
  useEffect(() => cancel, [cancel])
  useEffect(() => {
    if (disabled && drag.current) { cancel(); select([]) }
  }, [cancel, disabled])
  useEffect(() => {
    if (!waiting) return
    const id = confirmedSearchClue(board.clues, waiting.prior, own, waiting.attempts, attempts, feedback)
    if (id) remember(previous => ({ ...previous, [id]: waiting.path }))
    if (attempts > waiting.attempts || error || !pending) setWaiting(undefined)
  }, [attempts, board.clues, error, feedback, own, pending, waiting])
  const pick = useCallback((row: number, col: number) => {
    if (!current.current.disabled) select(previous => roomSearchPath(previous, { row, col }))
  }, [])
  const marked = new Set((waiting?.path ?? path).map(cellKey))
  const claimed = new Set(Object.values(claimedPaths).flat().map(cellKey))
  const claimedPalette = seatPalette(own, resolvedMode)
  return <View style={layout.stack}>
    <Muted>{t(board.reverse ? 'arenaSwipeReverse' : 'arenaSwipe')}</Muted>
    <View ref={grid} collapsable={false} accessibilityLabel={t('searchGrid')} style={layout.grid}
      onLayout={event => {
        const next = event.nativeEvent.layout.width
        if (width.current !== next && drag.current) finish()
        width.current = next
      }}
      onTouchStart={({ nativeEvent }) => {
        if (nativeEvent.touches.length === 1) fingerStart.current = { x: nativeEvent.pageX, y: nativeEvent.pageY }
      }} {...responder.panHandlers}>
      {board.grid.map((row, r) => <View key={r} style={layout.gridRow}>{row.map((kana, c) =>
        <SearchCell key={c} r={r} c={c} kana={kana} disabled={disabled} marked={marked.has(`${r}:${c}`)}
          claimed={claimed.has(`${r}:${c}`)} claimedPalette={claimedPalette} pick={pick} />)}</View>)}
    </View>
    <Button title={t('submit')} disabled={disabled || path.length < 2} onPress={() => send(path)} />
    <RoomSearchClues clues={board.clues} room={room} />
  </View>
}

type Tile = { id: string; label: string }

const BattleTile = memo(function BattleTile({ id, label, selected, disabled, motion, pick }: {
  id?: string; label?: string; selected: boolean; disabled: boolean; motion: boolean; pick: (id: string) => void
}) {
  const [visible, show] = useState({ id, label })
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!motion || !visible.id || visible.id === id) {
      opacity.setValue(1)
      if (visible.id !== id || visible.label !== label) show({ id, label })
      return
    }
    const fade = Animated.timing(opacity, { toValue: 0, duration: 110, useNativeDriver: true })
    fade.start(({ finished }) => { if (finished) show({ id, label }) })
    return () => fade.stop()
  }, [id, label, motion, opacity, visible])
  const stale = visible.id !== id
  const current = motion ? visible : { id, label }
  return <Animated.View style={[layout.tile, { opacity }]} pointerEvents={stale ? 'none' : 'auto'}>
    {current.id && <Button title={current.label ?? ''} selected={selected && !stale} disabled={disabled || stale}
      onPress={() => { if (!stale && !disabled && id) pick(id) }} />}
  </Animated.View>
})

function BattleColumn({ title, tiles, size, selected, disabled, motion, pick }: {
  title: string; tiles: Tile[]; size: number; selected?: string; disabled: boolean; motion: boolean; pick: (id: string) => void
}) {
  const previous = useRef<(string | undefined)[]>([])
  const slots = keepBattleSlots(previous.current, tiles.map(tile => tile.id), size)
  useLayoutEffect(() => { previous.current = slots }, [slots])
  return <View style={layout.pairColumn}><AppText>{title}</AppText>
    {slots.map((id, index) => <BattleTile key={index} id={id} label={tiles.find(tile => tile.id === id)?.label}
      selected={id !== undefined && id === selected} disabled={disabled} motion={motion} pick={pick} />)}
  </View>
}

export function BattleRound({ room, board, disabled, motion, submit }: {
  room: RoomSnapshot; board: RoomBattle; disabled: boolean; motion: boolean; submit: Submit
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [selection, select] = useState<{ column: 'word' | 'meaning'; id: string }>()
  const wordId = selection?.column === 'word' && board.words.some(tile => tile.id === selection.id) ? selection.id : undefined
  const meaningId = selection?.column === 'meaning' && board.meanings.some(tile => tile.id === selection.id) ? selection.id : undefined
  const current = useRef({ board, disabled, submit, wordId, meaningId })
  current.current = { board, disabled, submit, wordId, meaningId }
  const match = useCallback((word_id: string, meaning_id: string) => {
    if (current.current.submit({ pair: { word_id, meaning_id } }) === false) return
    current.current.disabled = true
    select(undefined)
  }, [])
  const pickWord = useCallback((id: string) => {
    const live = current.current
    if (live.disabled || !live.board.words.some(tile => tile.id === id)) return
    if (live.meaningId) match(id, live.meaningId)
    else {
      live.wordId = id
      select({ column: 'word', id })
    }
  }, [match])
  const pickMeaning = useCallback((id: string) => {
    const live = current.current
    if (live.disabled || !live.board.meanings.some(tile => tile.id === id)) return
    if (live.wordId) match(live.wordId, id)
    else {
      live.meaningId = id
      select({ column: 'meaning', id })
    }
  }, [match])
  const size = battleRules(room.level ?? 'N5', room.settings?.difficulty ?? 'normal', 1).pairs
  return <View style={layout.pairBoard}>
    <BattleColumn title={t('battleWords')} tiles={board.words.map(tile => ({ id: tile.id, label: `${tile.word} · ${tile.reading}` }))}
      size={size} selected={wordId} disabled={disabled} motion={motion} pick={pickWord} />
    <BattleColumn title={t('battleMeanings')} tiles={board.meanings.map(tile => ({ id: tile.id, label: tile.meaning }))}
      size={size} selected={meaningId} disabled={disabled} motion={motion} pick={pickMeaning} />
  </View>
}

export const BattleHealth = memo(function BattleHealth({ hp, max, damage, name, motion }: {
  hp: number; max: number; damage: number; name: string; motion: boolean
}) {
  const { colors } = useTheme()
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const previous = useRef(hp)
  const opacity = useRef(new Animated.Value(0)).current
  const [hit, setHit] = useState(0)
  useEffect(() => {
    const loss = previous.current - hp
    previous.current = hp
    if (!motion) { opacity.setValue(0); setHit(0); return }
    if (loss <= 0) return
    setHit(loss)
    opacity.setValue(1)
    const fade = Animated.timing(opacity, { toValue: 0, duration: 400, useNativeDriver: true })
    fade.start(({ finished }) => { if (finished) setHit(0) })
    return () => fade.stop()
  }, [hp, motion, opacity])
  return <View style={layout.vitals}>
    <View accessibilityRole="progressbar" accessibilityLabel={t('healthOf', { name, hp, max })}
      accessibilityValue={{ min: 0, max, now: hp }} style={[layout.hpTrack, { backgroundColor: colors.border }]}>
      <View style={{ width: `${100 * hp / Math.max(1, max)}%`, height: '100%', backgroundColor: colors.primary }} />
    </View>
    <Muted>{t('health', { hp, max })} · {t('damage', { count: damage })}{hp === 0 ? ` · ${t('memoryOut')}` : ''}</Muted>
    <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden style={[layout.hit, { opacity }]}>
      {!!hit && <AppText style={{ backgroundColor: colors.card, color: colors.text }}>{t('battleHit', { count: hit })}</AppText>}
    </Animated.View>
  </View>
})

export const BattleCombo = memo(function BattleCombo({ combo, motion }: { combo: NonNullable<RoomPlayer['combo']>; motion: boolean }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!motion || combo < 2) { opacity.setValue(1); return }
    opacity.setValue(.65)
    const fade = Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true })
    fade.start()
    return () => fade.stop()
  }, [combo, motion, opacity])
  return <Animated.View style={{ opacity }}><Muted>{t('combo', { count: combo })}</Muted></Animated.View>
})

const layout = StyleSheet.create({
  stack: { gap: 8 },
  grid: { gap: 2, width: '100%', maxWidth: 430, alignSelf: 'center' },
  gridRow: { flexDirection: 'row', gap: 2 },
  gridCell: { flex: 1, minWidth: 0, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 4 },
  claim: { borderLeftWidth: 4, borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8 },
  pairBoard: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  pairColumn: { flex: 1, minWidth: 0, gap: 6 },
  tile: { minHeight: 46 },
  vitals: { flexBasis: '100%', gap: 3 },
  hpTrack: { height: 6, borderRadius: 4, overflow: 'hidden' },
  hit: { position: 'absolute', right: 0, bottom: 0 },
})
