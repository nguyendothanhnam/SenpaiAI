import { allowedLevels } from './level-policy'
import type { RoomCommand, RoomSnapshot } from './room'
import type { Level } from './types'

export const normalizeInviteCode = (value: string) => value.replace(/\s/g, '').toUpperCase()
export const validInviteCode = (value: string) => /^[2-9A-HJ-NP-Z]{6}$/.test(value)

export type RoomSettings = Required<Pick<Extract<RoomCommand, { kind: 'create' }>,
  'game' | 'level' | 'rounds' | 'seconds' | 'max_players'>> & { meaning: boolean }

export const initialRoomSettings: RoomSettings = {
  game: 'falling', level: 'N5', rounds: 5, seconds: 15, max_players: 8, meaning: false,
}

export function availableRoomLevel(level: Level, ceiling?: string) {
  return allowedLevels(ceiling).includes(level)
}

export function createRoomCommand(settings: RoomSettings, ceiling?: string): Extract<RoomCommand, { kind: 'create' }> {
  const { game, level, rounds, seconds, max_players, meaning } = settings
  return { kind: 'create', game, level: availableRoomLevel(level, ceiling) ? level : 'N5',
    mode: game === 'falling' ? (meaning ? 'meaning' : 'reading') : game === 'cipher' ? 'kana' : 'duel',
    rounds, seconds, max_players: game === 'shiritori' ? 2 : max_players }
}

export const canStartRoom = (room: RoomSnapshot) =>
  room.phase === 'lobby' && room.players.length >= 2 && (!room.game || room.players.every(player => player.ready))

export function roomQuestionView(room: RoomSnapshot) {
  const question = room.question
  if (!question || (room.phase !== 'question' && room.phase !== 'reveal')) return null
  const { correct, solution, played, verdict, ...publicFields } = question
  return {
    question: publicFields,
    revealed: room.phase === 'reveal' ? {
      answer: solution ?? (correct === undefined ? played : publicFields.options[correct]),
      verdict,
    } : null,
  }
}

export function firstCorrectSeat(room: RoomSnapshot, number: number) {
  if (room.phase !== 'finished' || room.game === 'shiritori') return undefined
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
