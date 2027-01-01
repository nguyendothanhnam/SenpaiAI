import { allowedLevels } from './level-policy'
import { wordsFor } from './data'
import config from './room-phase-a.json'
import arenaConfig from './room-phase-b.json'
import { memoryPoints } from './memory'
import type { RoomAnswer, RoomCommand, RoomGame, RoomPlayer, RoomQuestion, RoomSearchClue, RoomSnapshot } from './room'
import { LEVELS, type Alphabet, type Difficulty, type Level } from './types'
import { lineCells, type Cell } from './wordsearch'

export const normalizeInviteCode = (value: string) => value.replace(/\s/g, '').toUpperCase()
export const validInviteCode = (value: string) => /^[2-9A-HJ-NP-Z]{6}$/.test(value)

export type RoomSettings = Required<Pick<Extract<RoomCommand, { kind: 'create' }>,
  'game' | 'level' | 'rounds' | 'seconds' | 'max_players'>> & { meaning: boolean; difficulty?: Difficulty; alphabet?: Alphabet }

export const initialRoomSettings: RoomSettings = {
  game: 'falling', level: 'N5', rounds: 5, seconds: 15, max_players: 8, meaning: false,
}

export function availableRoomLevel(level: Level, ceiling?: string) {
  return allowedLevels(ceiling).includes(level)
}

export const roomDifficulties = config.difficulties as Difficulty[]
export const workshopAttempts = config.workshop.attempts
export const roomDefaultDifficulty = config.defaultDifficulty as Difficulty
export function roomLimits(game: RoomGame) {
  if (game === 'wordsearch' || game === 'battle') {
    const limits = arenaConfig[game]
    return { ...limits, minRounds: limits.rounds, maxRounds: limits.rounds }
  }
  return game === 'memory' || game === 'missing' || game === 'workshop' ? config[game] : undefined
}

export function roomSettingsForGame(settings: RoomSettings, game: RoomGame): RoomSettings {
  if (game === 'wordsearch' || game === 'battle') {
    const limits = arenaConfig[game]
    return { ...settings, game, rounds: limits.rounds, seconds: limits.defaultSeconds,
      difficulty: settings.difficulty ?? arenaConfig.defaultDifficulty as Difficulty,
      max_players: Math.min(settings.max_players, limits.maxPlayers) }
  }
  return { ...settings, game }
}

export function createRoomCommand(settings: RoomSettings, ceiling?: string): Extract<RoomCommand, { kind: 'create' }> {
  const { game, level, rounds, seconds, max_players, meaning } = settings
  const limits = roomLimits(game)
  return { kind: 'create', game, level: availableRoomLevel(level, ceiling) ? level : 'N5',
    mode: game === 'falling' ? (meaning ? 'meaning' : 'reading') : game === 'cipher' ? 'kana'
      : game === 'memory' || game === 'wordsearch' ? settings.alphabet ?? 'hiragana' : 'duel',
    rounds: limits ? Math.max(limits.minRounds, Math.min(rounds, limits.maxRounds)) : rounds,
    seconds: limits ? Math.max(limits.minSeconds, Math.min(seconds, limits.maxSeconds)) : seconds,
    max_players: game === 'shiritori' ? 2 : Math.min(max_players, limits?.maxPlayers ?? max_players),
    ...(limits ? { difficulty: settings.difficulty ?? (game === 'wordsearch' || game === 'battle'
      ? arenaConfig.defaultDifficulty as Difficulty : roomDefaultDifficulty) } : {}) }
}

export const canStartRoom = (room: RoomSnapshot) =>
  room.phase === 'lobby' && room.players.length >= 2 && (!room.game || room.players.every(player => player.ready))

export function roomQuestionView(room: RoomSnapshot, serverNow = room.server_time_ms) {
  const question = room.question
  if (!question || !['showing', 'question', 'reveal'].includes(room.phase)) return null
  const { correct, solution, played, verdict, sequence, first_correct, ...fields } = question
  const publicFields = { ...fields, sequence: room.phase === 'showing' && serverNow < (room.deadline_ms ?? 0) ? sequence : undefined }
  return {
    question: publicFields,
    revealed: room.phase === 'reveal' ? {
      answer: solution ?? (correct === undefined ? played : publicFields.options[correct]),
      verdict, correct, firstCorrect: first_correct ?? undefined,
    } : null,
  }
}

export function roomBuildAnswer(game: 'memory' | 'workshop', question: RoomQuestion, selected: number[]): RoomAnswer | undefined {
  const tiles = game === 'memory' ? question.memory_grid : question.cards
  if (!tiles || selected.length !== question.answer_length
    || selected.some(index => !Number.isInteger(index) || index < 0 || index >= tiles.length)) return
  if (game === 'memory') return { sequence: selected.map(index => tiles[index]) }
  if (new Set(selected).size === selected.length) return { cards: selected }
}

export function roomRecipeWords(ids: string[]) {
  const known = new Set(ids)
  return LEVELS.flatMap(level => wordsFor(level)).filter(word => known.has(word.id))
}

export function roomSearchPath(draft: Cell[], cell: Cell) {
  if (draft.length !== 1) return [cell]
  const line = lineCells(draft[0], cell)
  return line.length > 1 ? line : [cell]
}

export function firstCorrectSeat(room: RoomSnapshot, number: number) {
  if (room.phase !== 'finished' || room.game === 'shiritori' || room.game === 'battle' || room.game === 'wordsearch') return undefined
  return room.results?.find(round => round.number === number)?.answers.find(answer => answer.correct)?.seat
}

export function firstCorrectOnReveal(previous: RoomSnapshot | null, reveal: RoomSnapshot) {
  if (previous?.phase !== 'question' || reveal.phase !== 'reveal' || reveal.version === undefined
      || (reveal.game !== 'falling' && reveal.game !== 'cipher')
      || !previous.question || !reveal.question
      || previous.code !== reveal.code || previous.match !== reveal.match
      || previous.question.number !== reveal.question.number) return undefined
  // The authoritative scoring rule credits the first correct answer with the
  // largest increment. Only compare before/after snapshots of the same round.
  let highest = 0
  let leader: number | undefined
  for (const player of reveal.players) {
    const before = previous.players.find(candidate => candidate.seat === player.seat)
    if (!before) continue
    const delta = player.score - before.score
    if (delta > highest) { highest = delta; leader = player.seat }
    else if (delta > 0 && delta === highest) leader = undefined
  }
  return leader
}

export function memoryCue(sequence: readonly string[], deadline: number, now: number, slotMs: number) {
  const elapsed = now - (deadline - sequence.length * slotMs)
  if (elapsed < 0) return { delay: -elapsed }
  if (now >= deadline || !sequence.length) return {}
  const index = Math.floor(elapsed / slotMs)
  const intoSlot = elapsed % slotMs
  const visible = intoSlot < slotMs * .72
  return {
    kana: visible ? sequence[index] : undefined,
    position: index + 1,
    delay: (visible ? slotMs * .72 : slotMs) - intoSlot,
  }
}

export function memoryPlayerStatus(room: RoomSnapshot, player: RoomPlayer) {
  if (room.game !== 'memory' || player.left || room.phase === 'lobby' || room.phase === 'expired') return undefined
  const number = room.question?.number ?? 1
  const settled = room.phase === 'finished' ? room.results?.length ?? 0
    : room.phase === 'reveal' ? number : number - 1
  let survivorScore = 0
  for (let round = 1; round <= settled; round++) survivorScore += memoryPoints(round + 1)
  return player.score >= survivorScore ? 'memoryStillPlaying' : 'memoryOut'
}

export function confirmedSearchClue(clues: readonly RoomSearchClue[], before: readonly string[], seat: number | undefined,
  priorAttempts: number, attempts: number, feedback: 'correct' | 'wrong' | undefined) {
  if (seat === undefined || attempts !== priorAttempts + 1 || feedback !== 'correct') return undefined
  const newlyOwned = clues.filter(clue => clue.claimed && clue.seat === seat && !before.includes(clue.id))
  return newlyOwned.length === 1 ? newlyOwned[0].id : undefined
}

export function keepBattleSlots(previous: readonly (string | undefined)[], incoming: readonly string[], size: number) {
  const available = new Set(incoming)
  const slots = Array.from({ length: size }, (_, index) => {
    const id = previous[index]
    return id && available.delete(id) ? id : undefined
  })
  const fresh = available.values()
  return slots.map(id => id ?? fresh.next().value)
}

export function arenaErrorKey(error: string | null) {
  if (error === 'rate_limited') return 'arenaRateLimit'
  if (error === 'already_answered') return 'arenaTaken'
  return undefined
}
